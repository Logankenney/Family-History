// Family Map sign-in and My profile (see controller/familyaccount.py and tools/family_account_page.py).
// Every change is a suggestion: Jarvis checks it, then the admin or a head of family approves it. Text from the server
// is only ever set as text. Talks only to the backend in data-provider/data-url.
"use strict";
(() => {
  const root = document.getElementById("fm-acct");
  if (!root) return;
  const ds = root.dataset;
  const KEYS = ds.fields.split(",");
  const LINKS = ds.links.split(",").filter(Boolean);
  const LABELS = JSON.parse(ds.labels);
  const REF_RE = /^[0-9A-Z]{4}-[0-9A-Z]{2,4}$/;
  const CONSENT = ds.consent || "FM-CONSENT Rev 1";   // the consent agreed to with the required tick box
  const $ = (id) => document.getElementById(id);
  const say = (id, text, kind) => { const el = $(id); if (!el) return; el.textContent = text || ""; el.className = `msg ${kind || ""}`; };
  const show = (id, on) => { const el = $(id); if (el) el.hidden = !on; };
  const el = (tag, props, ...kids) => { const n = document.createElement(tag); Object.assign(n, props || {}); for (const k of kids) if (k != null) n.append(k); return n; };
  const store = window.sessionStorage;            // signed in for this tab only; closing it signs out
  const SKEY = "fm-acct-session";

  // ---- the adapter: one backend, the same few calls -------------------------------------------------------------
  const base = ds.url;
  async function call(path, opts, token) {
    const headers = { ...(opts.raw ? {} : { "Content-Type": "application/json" }), ...(opts.headers || {}) };
    if (ds.provider === "supabase") headers.apikey = ds.key;
    if (token) headers.Authorization = `Bearer ${token}`;
    const r = await fetch(base + path, { method: opts.method || "GET", headers, credentials: "omit", referrerPolicy: "no-referrer",
      body: opts.raw ? opts.raw : (opts.body === undefined ? undefined : JSON.stringify(opts.body)) });
    if (opts.blob) { if (!r.ok) throw new Error(`error ${r.status}`); return r.blob(); }
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
    if (!r.ok) { const e = new Error((data && (data.msg || data.message || data.error_description)) || `error ${r.status}`); e.status = r.status; e.code = data && data.code; throw e; }
    return data;
  }
  const enc = encodeURIComponent;
  const minimal = { Prefer: "return=minimal" };
  const api = ds.provider === "supabase" ? {
    // create_user: the database's before-user-created hook lets in only emails that have been invited
    // data: kept on the account when it is created (the consent tick box on the sign-in form)
    sendCode: (email) => call("/auth/v1/otp", { method: "POST", body: { email, create_user: true, data: { consent: CONSENT, consent_at: new Date().toISOString() } } }),
    verify: async (email, code) => {
      const d = await call("/auth/v1/verify", { method: "POST", body: { type: "email", email, token: code } });
      return { token: d.access_token, refresh: d.refresh_token, expires: Date.now() + (d.expires_in || 3600) * 1000, email };
    },
    refresh: async (s) => {
      const d = await call("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: s.refresh } });
      return { ...s, token: d.access_token, refresh: d.refresh_token, expires: Date.now() + (d.expires_in || 3600) * 1000 };
    },
    signOut: (s) => call("/auth/v1/logout", { method: "POST" }, s.token).catch(() => null),
    members: (s) => call("/rest/v1/fm_members?select=email,person_ref,role&order=email", {}, s.token),
    people: (s) => call("/rest/v1/fm_people?select=person_ref,name,living&order=name", {}, s.token),
    profile: async (s, ref) => (await call(`/rest/v1/fm_profiles?select=person_ref,fields,updated_at,updated_by&person_ref=eq.${enc(ref)}`, {}, s.token))[0] || null,
    edits: (s, q) => call(`/rest/v1/fm_edits?select=*&order=id.desc&limit=200${q.ref ? `&person_ref=eq.${enc(q.ref)}` : ""}${q.open ? "&status=in.(pending,checked)" : ""}${q.mine ? `&submitted_by=eq.${enc(q.mine)}` : ""}`, {}, s.token),
    suggest: (s, e) => call("/rest/v1/fm_edits", { method: "POST", body: [e], headers: minimal }, s.token),
    review: (s, id, decision, note, target) => call("/rest/v1/rpc/fm_review", { method: "POST", body: { edit_id: id, decision, note, target_ref: target || null } }, s.token),
    invite: (s, email) => call("/rest/v1/fm_members", { method: "POST", body: [{ email }], headers: minimal }, s.token),
    link: (s, m) => call("/rest/v1/fm_members", { method: "POST", body: [m], headers: { Prefer: "resolution=merge-duplicates,return=minimal" } }, s.token),
    upload: (s, path, file) => call(`/storage/v1/object/fm-pictures/${path}`, { method: "POST", raw: file, headers: { "Content-Type": file.type } }, s.token),
    picture: (s, path) => call(`/storage/v1/object/authenticated/fm-pictures/${path}`, { blob: true }, s.token),
  } : {
    sendCode: (email) => call("/v1/auth/code", { method: "POST", body: { email, consent: CONSENT } }),
    verify: async (email, code) => {
      const d = await call("/v1/auth/verify", { method: "POST", body: { email, code } });
      return { token: d.access_token, expires: Date.now() + (d.expires_in || 3600) * 1000, email };
    },
    refresh: async () => { throw new Error("signed out"); },
    signOut: () => Promise.resolve(null),
    members: (s) => call("/v1/members", {}, s.token),
    people: (s) => call("/v1/people", {}, s.token),
    profile: async (s, ref) => { try { return await call(`/v1/profiles/${enc(ref)}`, {}, s.token); } catch (e) { if (e.status === 404) return null; throw e; } },
    edits: (s, q) => call(`/v1/edits?${q.ref ? `person_ref=${enc(q.ref)}&` : ""}${q.open ? "open=1&" : ""}${q.mine ? `mine=1` : ""}`, {}, s.token),
    suggest: (s, e) => call("/v1/edits", { method: "POST", body: e }, s.token),
    review: (s, id, decision, note, target) => call(`/v1/edits/${enc(id)}/review`, { method: "POST", body: { decision, note, target_ref: target || null } }, s.token),
    invite: (s, email) => call("/v1/members", { method: "POST", body: { email } }, s.token),
    link: (s, m) => call("/v1/members", { method: "POST", body: m }, s.token),
    upload: (s, path, file) => call(`/v1/pictures/${path}`, { method: "PUT", raw: file, headers: { "Content-Type": file.type } }, s.token),
    picture: (s, path) => call(`/v1/pictures/${path}`, { blob: true }, s.token),
  };

  // ---- session --------------------------------------------------------------------------------------------------
  let session = null;
  try { session = JSON.parse(store.getItem(SKEY) || "null"); } catch (_) { session = null; }
  const keep = (s) => { session = s; if (s) store.setItem(SKEY, JSON.stringify(s)); else store.removeItem(SKEY); };
  // the emailed sign-in link comes back to this page with the session in the address's #fragment (never sent to a
  // server); take it and clear it from the address bar
  const frag = new URLSearchParams(location.hash.replace(/^#/, ""));
  if (frag.get("access_token")) {
    try {
      const claims = JSON.parse(atob(frag.get("access_token").split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      keep({ token: frag.get("access_token"), refresh: frag.get("refresh_token") || "", email: String(claims.email || "").toLowerCase(),
             expires: Date.now() + Number(frag.get("expires_in") || 3600) * 1000 });
    } catch (_) { keep(null); }
    history.replaceState(null, "", location.pathname + location.search);
  } else if (frag.get("error_description")) {
    history.replaceState(null, "", location.pathname + location.search);
    say("fm-in-msg", "That sign-in link did not work. It may have expired: ask for a new one.", "bad");
  }
  async function fresh() {
    if (!session) throw new Error("signed out");
    if (session.expires - Date.now() < 60000) keep(await api.refresh(session));
    return session;
  }

  // ---- sign in --------------------------------------------------------------------------------------------------
  const emailForm = $("fm-email-form"), codeForm = $("fm-code-form");
  emailForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = emailForm.elements.email.value.trim().toLowerCase();
    if (!emailForm.reportValidity()) return;
    say("fm-in-msg", "Sending…");
    try { await api.sendCode(email); } catch (_) { /* the same answer either way: it does not say who is a member */ }
    codeForm.elements.email.value = email;
    show("fm-code-form", true);
    say("fm-in-msg", "If this email has been invited, a sign-in email is on its way. Click its link, or type its code below. Check the spam folder too.", "good");
  });
  codeForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = codeForm.elements.email.value, code = codeForm.elements.code.value.replace(/\s+/g, "");
    if (!/^[0-9]{6,10}$/.test(code)) { say("fm-in-msg", "The code is the number in the email.", "bad"); return; }
    say("fm-in-msg", "Checking…");
    try { keep(await api.verify(email, code)); codeForm.reset(); await enter(); }
    catch (_) { say("fm-in-msg", "That code did not work. It may have expired: ask for a new one.", "bad"); }
  });
  $("fm-out").addEventListener("click", async () => { if (session) await api.signOut(session); keep(null); location.reload(); });

  // ---- signed in ------------------------------------------------------------------------------------------------
  const prof = $("fm-profile");
  let me = null, people = [], editing = null, approved = {};
  const isAdmin = () => me && me.role === "admin";
  const isReviewer = () => me && (me.role === "admin" || me.role === "head");
  const newRef = () => { const a = "0123456789ABCDEFGHJKLMNPQRSTUVWXYZ"; let r = ""; const b = crypto.getRandomValues(new Uint8Array(4)); for (const x of b) r += a[x % a.length]; return `FMAP-${r}`; };
  const nameOf = (ref) => { const p = people.find((x) => x.person_ref === ref); return p ? p.name : ""; };

  async function enter() {
    let rows;
    try { rows = await api.members(await fresh()); } catch (_) { keep(null); show("fm-signin", true); show("fm-in", false); return; }
    me = (rows || []).find((m) => m.email === session.email) || null;
    show("fm-signin", false); show("fm-in", true);
    $("fm-as").textContent = session.email;
    if (!me) { show("fm-none", true); return; }
    $("fm-role").textContent = me.role === "admin" ? " (admin)" : me.role === "head" ? " (head of family)" : "";
    show("fm-invite", true);
    show("fm-admin", isAdmin());
    show("fm-review", isReviewer());
    if (isAdmin()) await loadPeople(rows);
    if (isReviewer()) await loadQueue();
    if (me.person_ref) await openEditor(me.person_ref, "mine");
    else await registration();
    await loadMine();
  }

  // ---- admin: every profile (red box) ---------------------------------------------------------------------------
  async function loadPeople(members) {
    try { people = (await api.people(await fresh())) || []; } catch (_) { people = []; }
    const pick = $("fm-pick");
    pick.replaceChildren(el("option", { value: "", textContent: `Choose one of ${people.length} people…` }));
    const living = people.filter((p) => p.living), dead = people.filter((p) => !p.living);
    for (const [label, list] of [["Living", living], ["Ancestors", dead]]) {
      if (!list.length) continue;
      const g = el("optgroup", { label });
      for (const p of list) {
        const m = (members || []).find((x) => x.person_ref === p.person_ref);
        g.append(el("option", { value: p.person_ref, textContent: `${p.name || p.person_ref} · ${p.person_ref}${m ? " · signs in" : ""}` }));
      }
      pick.append(g);
    }
  }
  const picked = () => { const v = $("fm-pick").value; if (!v) say("fm-admin-msg", "Choose a person first.", "bad"); return v; };
  $("fm-open").addEventListener("click", async () => { const v = picked(); if (v) await openView(v); });
  $("fm-modify").addEventListener("click", async () => { const v = picked(); if (v) await openEditor(v, "modify"); });
  $("fm-add").addEventListener("click", async () => { await openEditor(newRef(), "add"); });

  async function openView(ref) {
    say("fm-admin-msg", "");
    const box = $("fm-view");
    box.replaceChildren(el("h3", { textContent: `${nameOf(ref) || ref} · ${ref}` }));
    show("fm-view", true);
    let row = null;
    try { row = await api.profile(await fresh(), ref); } catch (_) { row = null; }
    const f = (row && row.fields) || {};
    if (f.photo) { const img = el("img", { className: "avatar", alt: "Profile picture" }); box.append(img); showPicture(f.photo, img); }
    const dl = el("dl", { className: "view" });
    for (const k of KEYS) if (f[k] && k !== "photo" && k !== "pictures") dl.append(el("dt", { textContent: LABELS[k] || k }), el("dd", { textContent: k === "confirmed" ? confirmedText(f[k]) : f[k] }));
    box.append(row ? dl : el("p", { className: "muted", textContent: "No approved profile yet." }));
    if (row) box.append(el("p", { className: "muted", textContent: `Last approved ${new Date(row.updated_at).toLocaleString()} by ${row.updated_by}.` }));
    // the admin links a sign-in email to this person, and may make them a head of family
    const link = el("form", { className: "card" });
    link.append(el("h3", { textContent: "Sign-in for this person" }),
      el("label", { className: "f" }, el("span", { textContent: "Their sign-in email" }), el("input", { type: "email", name: "email", maxLength: 200, required: true })),
      el("label", { className: "tick" }, el("input", { type: "checkbox", name: "head" }), " Head of family (approves edits)"),
      el("button", { type: "submit", textContent: "Save sign-in" }), el("p", { className: "msg", id: "fm-link-msg" }));
    link.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!link.reportValidity()) return;
      try { await api.link(await fresh(), { email: link.elements.email.value.trim().toLowerCase(), person_ref: ref, role: link.elements.head.checked ? "head" : "relative" }); say("fm-link-msg", "Saved.", "good"); }
      catch (_) { say("fm-link-msg", "It could not be saved.", "bad"); }
    });
    box.append(link);
    box.append(el("h3", { textContent: "Edit history" }));
    await showHistory(ref, box);
  }

  // ---- invite (blue box): anyone signed in -----------------------------------------------------------------------
  const inviteForm = $("fm-invite-form");
  inviteForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!inviteForm.reportValidity()) return;
    const email = inviteForm.elements.email.value.trim().toLowerCase();
    try { await api.invite(await fresh(), email); }
    catch (x) { if (!(x.status === 409 || x.code === "23505")) { say("fm-invite-msg", "That invitation could not be added.", "bad"); return; } }
    inviteForm.reset();
    say("fm-invite-msg", `Invited. ${email} can now sign in on this page and add or suggest changes; each change is checked and approved before it counts.`, "good");
  });

  // ---- my profile / modify / add ----------------------------------------------------------------------------------
  const confirmedText = (v) => v.split(",").filter(Boolean).map((k) => (JSON.parse(ds.confirm)[k] || k)).join(", ");
  let mode = "mine", pics = [], photo = "";
  async function openEditor(ref, how) {
    editing = ref; mode = how;
    show("fm-start", false); show("fm-edit", true);
    const title = how === "add" ? "Add a new person" : how === "modify" ? `Suggest changes for ${nameOf(ref) || ref}` : "My profile";
    $("fm-edit-title").textContent = title;
    $("fm-ref").textContent = how === "add" ? "" : ` · ${ref}`;
    show("fm-ref-row", how !== "mine");
    say("fm-save-msg", how === "add" ? "" : "Loading…");
    approved = {};
    if (how !== "add") {
      try { const row = await api.profile(await fresh(), ref); approved = (row && row.fields) || {}; } catch (_) { approved = {}; }
    }
    for (const k of KEYS) if (prof.elements[k]) prof.elements[k].value = typeof approved[k] === "string" ? approved[k] : "";
    const conf = (approved.confirmed || "").split(",");
    for (const box of prof.querySelectorAll("input[name=confirm]")) box.checked = conf.includes(box.value);
    pics = (approved.pictures || "").split(/\s+/).filter(Boolean); photo = approved.photo || "";
    drawPictures();
    prof.elements.reference.value = "";
    say("fm-save-msg", how === "add" ? "" : (Object.keys(approved).length ? "Showing the approved version." : "Nothing approved yet."));
    if (how !== "mine") $("fm-edit").scrollIntoView();
  }
  // ---- registering an email to a profile, confirmed by the admin (see controller/familyaccount.py) -----------------
  const regForm = $("fm-register");
  async function registration() {
    show("fm-start", true);
    let rows = [];
    try { rows = await api.edits(await fresh(), { mine: session.email }); } catch (_) { rows = []; }
    const open = rows.find((r) => r.kind === "claim" && (r.status === "pending" || r.status === "checked"));
    regForm.hidden = !!open;
    say("fm-reg-msg", open ? "Your registration is waiting for confirmation. You will be able to build your profile here once it is confirmed." : "");
  }
  regForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!regForm.reportValidity()) return;
    const f = regForm.elements;
    const given = f.consent_ref.value.trim().toUpperCase().replace(/^FM-CONSENT-/, "");
    if (given && !REF_RE.test(given)) { say("fm-reg-msg", "The reference from your consent link looks like PUBL-00.", "bad"); return; }
    const fields = { full_name: f.full_name.value.trim(), relationship: f.relationship.value.trim() };
    if (f.birth.value.trim()) fields.birth = f.birth.value.trim();
    try {
      // the consent tick box (required): kept with the registration, for the admin who confirms it
      await api.suggest(await fresh(), { person_ref: given || newRef(), kind: "claim", fields,
        reference: `Agreed to the Family Map consent (${CONSENT}) on the sign-in page, ${new Date().toISOString()}` });
      regForm.hidden = true;
      say("fm-reg-msg", "Sent to Jarvis. Once it is confirmed, you can build your profile here.", "good");
      await loadMine();
      backToSite("fm-reg-msg");
    } catch (_) { say("fm-reg-msg", "It could not be sent. Please try again.", "bad"); }
  });

  function drawPictures() {
    const box = $("fm-pics");
    box.replaceChildren();
    for (const p of pics) {
      const img = el("img", { alt: "Picture" });
      const pick = el("input", { type: "radio", name: "photo_pick", value: p, checked: p === photo });
      pick.addEventListener("change", () => { photo = p; });
      const drop = el("button", { type: "button", className: "plain", textContent: "Remove" });
      drop.addEventListener("click", () => { pics = pics.filter((x) => x !== p); if (photo === p) photo = ""; drawPictures(); });
      box.append(el("div", { className: "pic" }, img, el("label", {}, pick, " Profile picture"), drop));
      showPicture(p, img);
    }
  }
  async function showPicture(path, img) {
    try { img.src = URL.createObjectURL(await api.picture(await fresh(), path)); } catch (_) { img.alt = "Picture not available"; }
  }
  $("fm-upload").addEventListener("change", async (e) => {
    const files = [...e.target.files];
    e.target.value = "";
    for (const file of files) {
      const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[file.type];
      if (!ext) { say("fm-save-msg", "Pictures must be JPG, PNG or WEBP.", "bad"); continue; }
      if (file.size > Number(ds.maxpic)) { say("fm-save-msg", "Each picture can be up to 5 MB.", "bad"); continue; }
      const path = `${editing}/${crypto.randomUUID()}.${ext}`;
      say("fm-save-msg", "Uploading…");
      try { await api.upload(await fresh(), path, file); pics.push(path); if (!photo) photo = path; drawPictures(); say("fm-save-msg", "Picture added. It is private, and it counts once your changes are approved.", "good"); }
      catch (_) { say("fm-save-msg", "That picture could not be uploaded.", "bad"); }
    }
  });

  prof.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!editing || !prof.reportValidity()) return;
    const fields = {};
    for (const k of KEYS) if (prof.elements[k]) fields[k] = prof.elements[k].value.trim();
    fields.confirmed = [...prof.querySelectorAll("input[name=confirm]:checked")].map((b) => b.value).join(",");
    fields.pictures = pics.join("\n");
    fields.photo = photo;
    for (const k of LINKS) {
      if (fields[k] && fields[k].split(/\s+/).some((u) => !/^https:\/\/\S+$/i.test(u))) {
        say("fm-save-msg", "Web links must start with https://", "bad"); prof.elements[k].focus(); return;
      }
    }
    // only what changed from the approved version is sent (a blank field clears it once approved)
    const changes = {};
    for (const [k, v] of Object.entries(fields)) if ((approved[k] || "") !== v) changes[k] = v;
    if (!Object.keys(changes).length) { say("fm-save-msg", "Nothing has changed."); return; }
    if (mode === "add" && !fields.full_name) { say("fm-save-msg", "A new person needs a name.", "bad"); prof.elements.full_name.focus(); return; }
    say("fm-save-msg", "Sending…");
    try {
      await api.suggest(await fresh(), { person_ref: editing, kind: mode === "add" ? "add" : "modify", fields: changes, reference: prof.elements.reference.value.trim() });
      say("fm-save-msg", "Saved and sent to Jarvis, which logs and checks it before it is approved. Until then the approved version stays.", "good");
      if (mode === "add") mode = "modify";
      await loadMine(); if (isReviewer()) await loadQueue();
      backToSite("fm-save-msg");
    } catch (_) { say("fm-save-msg", "It could not be sent. Please try again.", "bad"); }
  });

  // after a save, back to the Family Map (2026-12-02 06:32Z "log and send updates to jarvis and load the family map
  // site"): the whole page (out of the pop-up too) goes to the map's home after a moment, unless "Stay here" is pressed
  function backToSite(msgId) {
    const box = document.getElementById(msgId);
    if (!box) return;
    const stay = el("button", { type: "button", textContent: "Stay here" });
    const note = el("span", { textContent: " Opening the Family Map… " });
    box.append(note, stay);
    const timer = setTimeout(() => {
      const home = new URL("../index.html", location.href).href;
      try { (window.top || window).location.href = home; } catch (_) { location.href = home; }
    }, 3000);
    stay.addEventListener("click", () => { clearTimeout(timer); note.remove(); stay.remove(); });
  }

  // ---- my suggestions ---------------------------------------------------------------------------------------------
  const STATUS = { pending: "Waiting", checked: "Checked, waiting for approval", approved: "Approved", rejected: "Not approved" };
  async function loadMine() {
    let rows = [];
    try { rows = await api.edits(await fresh(), { mine: session.email }); } catch (_) { rows = []; }
    const box = $("fm-mine-list");
    box.replaceChildren();
    show("fm-mine", rows.length > 0);
    for (const r of rows.slice(0, 20)) {
      box.append(el("div", { className: "card" },
        el("b", { textContent: `${STATUS[r.status] || r.status}` }),
        el("span", { className: "muted", textContent: ` · ${new Date(r.submitted_at).toLocaleString()} · ${r.kind === "claim" ? "registration" : r.kind === "add" ? "new person" : r.person_ref} · ${Object.keys(r.fields || {}).map((k) => LABELS[k] || k).join(", ")}` }),
        r.review_note ? el("p", { textContent: r.review_note }) : null));
    }
  }

  // ---- approvals and history (admin and heads of family) ---------------------------------------------------------
  function editCard(r, cur, actions) {
    const card = el("div", { className: "card" });
    card.append(el("h3", { textContent: r.kind === "claim" ? `Registration: ${r.submitted_by} says they are ${(r.fields || {}).full_name || "?"}` : `${r.kind === "add" ? "New person" : (nameOf(r.person_ref) || r.person_ref)} · ${r.person_ref}` }));
    const tags = el("p", {});
    tags.append(el("span", { className: "tag", textContent: STATUS[r.status] || r.status }));
    if (r.confidence) tags.append(el("span", { className: `tag ${r.confidence}`, textContent: `${r.confidence} confidence` }));
    if (r.own_profile) tags.append(el("span", { className: "tag high", textContent: "own profile, verified email" }));
    tags.append(el("span", { className: "muted", textContent: ` by ${r.submitted_by}, ${new Date(r.submitted_at).toLocaleString()}` }));
    card.append(tags);
    if (r.reference) card.append(el("p", {}, el("b", { textContent: "Reference: " }), r.reference));
    const t = el("table", { className: "diff" });
    for (const [k, v] of Object.entries(r.fields || {})) {
      const was = (cur || {})[k] || "";
      t.append(el("tr", {}, el("td", { textContent: LABELS[k] || k }), el("td", { textContent: was || "—" }), el("td", { textContent: v === "" ? "(cleared)" : (k === "confirmed" ? confirmedText(v) : v) })));
    }
    card.append(t);
    const checks = (r.jarvis_check && r.jarvis_check.checks) || [];
    if (checks.length) {
      const ul = el("ul", { className: "checks" });
      for (const c of checks) ul.append(el("li", { textContent: `${c.result === "ok" ? "✓" : c.result === "conflict" ? "✗" : "•"} ${c.check}: ${c.detail}` }));
      card.append(el("b", { textContent: "Jarvis' check" }), ul);
    }
    if (r.reviewed_by) card.append(el("p", { className: "muted", textContent: `${STATUS[r.status]} by ${r.reviewed_by}, ${new Date(r.reviewed_at).toLocaleString()}${r.review_note ? `: ${r.review_note}` : ""}` }));
    if (actions) card.append(actions);
    return card;
  }
  async function loadQueue() {
    let rows = [];
    try { rows = await api.edits(await fresh(), { open: true }); } catch (_) { rows = []; }
    const box = $("fm-queue");
    box.replaceChildren();
    say("fm-review-msg", rows.length ? `${rows.length} waiting.` : "Nothing waiting.");
    for (const r of rows.reverse()) {
      let cur = {};
      try { const p = await api.profile(await fresh(), r.person_ref); cur = (p && p.fields) || {}; } catch (_) { cur = {}; }
      const note = el("input", { type: "text", maxLength: 500, placeholder: "Note (optional)" });
      const claim = r.kind === "claim";
      let target = null;
      if (claim) {
        target = el("select", { title: "Link to profile" });
        target.append(el("option", { value: r.person_ref, textContent: `${nameOf(r.person_ref) || "New profile"} · ${r.person_ref}` }));
        for (const p of people) if (p.living && p.person_ref !== r.person_ref) target.append(el("option", { value: p.person_ref, textContent: `${p.name} · ${p.person_ref}` }));
      }
      const yes = el("button", { type: "button", textContent: claim ? "Confirm" : "Approve",
        disabled: claim ? !isAdmin() : r.status !== "checked",
        title: claim ? (isAdmin() ? "" : "The admin confirms registrations") : (r.status !== "checked" ? "Jarvis checks it first" : "") });
      const no = el("button", { type: "button", className: "plain", textContent: "Reject" });
      const out = el("p", { className: "msg" });
      const act = async (decision) => {
        try { await api.review(await fresh(), r.id, decision, note.value.trim(), target && target.value); out.textContent = decision === "approved" ? (claim ? "Confirmed." : "Approved.") : "Rejected."; out.className = "msg good"; yes.disabled = no.disabled = true; }
        catch (x) { out.textContent = x.message || "It could not be saved."; out.className = "msg bad"; }
      };
      yes.addEventListener("click", () => act("approved"));
      no.addEventListener("click", () => act("rejected"));
      box.append(editCard(r, cur, el("div", { className: "row" }, target, note, yes, no, out)));
    }
  }
  $("fm-queue-reload").addEventListener("click", loadQueue);
  async function showHistory(ref, box) {
    let rows = [];
    try { rows = await api.edits(await fresh(), { ref }); } catch (_) { rows = []; }
    if (!rows.length) { box.append(el("p", { className: "muted", textContent: "No edits yet." })); return; }
    for (const r of rows) box.append(editCard(r, {}, null));
  }
  $("fm-history-go").addEventListener("click", async () => {
    const ref = $("fm-history-ref").value.trim().toUpperCase();
    const box = $("fm-history");
    box.replaceChildren();
    if (ref && !REF_RE.test(ref)) { box.append(el("p", { className: "msg bad", textContent: "A reference looks like PUBL-00 or a FamilySearch id." })); return; }
    let rows = [];
    try { rows = await api.edits(await fresh(), ref ? { ref } : {}); } catch (_) { rows = []; }
    if (!rows.length) box.append(el("p", { className: "muted", textContent: "No edits yet." }));
    for (const r of rows) box.append(editCard(r, {}, null));
  });

  if (session) enter(); else show("fm-signin", true);
})();
