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
  // CAPTCHA (2026-12-06): with a Turnstile site key on the page, sign-up, sign-in and Forgot password each carry a fresh
  // one-use check token, which the sign-in service verifies (Supabase Attack Protection) before it does anything
  const CAPTCHA = ds.captcha || "";
  const $ = (id) => document.getElementById(id);
  const say = (id, text, kind) => { const el = $(id); if (!el) return; el.textContent = text || ""; el.className = `msg ${kind || ""}`; };
  const show = (id, on) => { const el = $(id); if (el) el.hidden = !on; };
  const el = (tag, props, ...kids) => { const n = document.createElement(tag); Object.assign(n, props || {}); for (const k of kids) if (k != null) n.append(k); return n; };
  const store = window.sessionStorage;            // the working session of this tab
  const SKEY = "fm-acct-session";
  // "use cookies to keep people signed in" (2026-12-02 08:18Z): a cookie on this device holds only what renews the
  // sign-in (never the password): Secure, SameSite=Strict, this page's folder only, 30 days, renewed at each visit and
  // cleared by Sign out. A page script sets it, so it cannot be HttpOnly; the page's CSP allows no other script.
  const CKEY = "fm_keep", CDAYS = 30;
  const cpath = location.pathname.replace(/[^/]*$/, "");
  const cookie = {
    get: () => { const m = document.cookie.split("; ").find((c) => c.startsWith(CKEY + "=")); if (!m) return null;
                 try { return JSON.parse(decodeURIComponent(m.slice(CKEY.length + 1))); } catch (_) { return null; } },
    set: (v) => { document.cookie = `${CKEY}=${encodeURIComponent(JSON.stringify(v))}; Max-Age=${CDAYS * 86400}; Path=${cpath}; Secure; SameSite=Strict`; },
    clear: () => { document.cookie = `${CKEY}=; Max-Age=0; Path=${cpath}; Secure; SameSite=Strict`; },
  };

  // ---- the adapter: one backend, the same few calls -------------------------------------------------------------
  const base = ds.url;
  async function call(path, opts, token) {
    const headers = { ...(opts.raw ? {} : { "Content-Type": "application/json" }), ...(opts.headers || {}) };
    if (ds.provider === "supabase") headers.apikey = ds.key;
    if (token) headers.Authorization = `Bearer ${token}`;
    let r;
    try {
      r = await fetch(base + path, { method: opts.method || "GET", headers, credentials: "omit", referrerPolicy: "no-referrer",
        body: opts.raw ? opts.raw : (opts.body === undefined ? undefined : JSON.stringify(opts.body)) });
    } catch (_) { const e = new Error("the sign-in service did not answer"); e.down = true; throw e; }   // no connection, or the service is off
    if (opts.blob) { if (!r.ok) throw new Error(`error ${r.status}`); return r.blob(); }
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
    if (!r.ok) { const e = new Error((data && (data.msg || data.message || data.error_description)) || `error ${r.status}`); e.status = r.status; e.code = data && data.code; e.down = r.status >= 500; throw e; }
    return data;
  }
  // 2026-12-15: when the sign-in service is off or unreachable, say so. It used to read as a wrong password, or as
  // "picture not available", which sent relatives round in circles.
  const DOWN = "We cannot reach the family sign-in right now. Your account and password are fine. Please try again in a few minutes.";
  const enc = encodeURIComponent;
  const gotrue = (captcha) => (captcha ? { gotrue_meta_security: { captcha_token: captcha } } : {});
  const minimal = { Prefer: "return=minimal" };
  const api = ds.provider === "supabase" ? {
    // create_user: the database's before-user-created hook lets in only emails that have been invited
    // "sign up and do not email a link" (2026-12-02 08:36Z): the account is made here with its password and signed in at
    // once. Only invited emails get one (the database refuses the rest). data: kept on the account (the consent tick box).
    // The password goes to the sign-in service only, which keeps a salted hash; it is never stored by this page.
    signUp: async (email, password, captcha) => {
      const d = await call("/auth/v1/signup", { method: "POST", body: { email, password, data: { consent: CONSENT, consent_at: new Date().toISOString() }, ...gotrue(captcha) } });
      return d && d.access_token ? { token: d.access_token, refresh: d.refresh_token, expires: Date.now() + (d.expires_in || 3600) * 1000, email } : null;
    },
    refresh: async (s) => {
      const d = await call("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: s.refresh } });
      return { ...s, token: d.access_token, refresh: d.refresh_token, expires: Date.now() + (d.expires_in || 3600) * 1000 };
    },
    signOut: (s) => call("/auth/v1/logout", { method: "POST" }, s.token).catch(() => null),
    // a password is an extra way in for an account that already exists; it never creates one
    password: async (email, password, captcha) => {
      const d = await call("/auth/v1/token?grant_type=password", { method: "POST", body: { email, password, ...gotrue(captcha) } });
      return { token: d.access_token, refresh: d.refresh_token, expires: Date.now() + (d.expires_in || 3600) * 1000, email };
    },
    setPassword: (s, password) => call("/auth/v1/user", { method: "PUT", body: { password } }, s.token),
    recover: (email, captcha) => call("/auth/v1/recover", { method: "POST", body: { email, ...gotrue(captcha) } }),
    members: (s) => call("/rest/v1/fm_members?select=email,person_ref,role&order=email", {}, s.token),
    people: (s) => call("/rest/v1/fm_people?select=person_ref,name,living&order=name", {}, s.token),
    profile: async (s, ref) => (await call(`/rest/v1/fm_profiles?select=person_ref,fields,updated_at,updated_by&person_ref=eq.${enc(ref)}`, {}, s.token))[0] || null,
    edits: (s, q) => call(`/rest/v1/fm_edits?select=*&order=id.desc&limit=200${q.ref ? `&person_ref=eq.${enc(q.ref)}` : ""}${q.open ? "&status=in.(pending,checked)" : ""}${q.mine ? `&submitted_by=eq.${enc(q.mine)}` : ""}`, {}, s.token),
    suggest: (s, e) => call("/rest/v1/fm_edits", { method: "POST", body: [e], headers: minimal }, s.token),
    review: (s, id, decision, note, target) => call("/rest/v1/rpc/fm_review", { method: "POST", body: { edit_id: id, decision, note, target_ref: target || null } }, s.token),
    invite: (s, email) => call("/rest/v1/fm_members", { method: "POST", body: [{ email }], headers: minimal }, s.token),
    link: (s, m) => call("/rest/v1/fm_members", { method: "POST", body: [m], headers: { Prefer: "resolution=merge-duplicates,return=minimal" } }, s.token),
    upload: (s, path, file) => call(`/storage/v1/object/fm-pictures/${path}`, { method: "POST", raw: file, headers: { "Content-Type": file.type } }, s.token),
    // the picture inbox: anyone, signed in or a guest (token null), sends a picture; held until approved
    inboxSend: (token, row, file) => call("/rest/v1/fm_picture_inbox", { method: "POST", body: [row], headers: minimal }, token)
      .then(() => call(`/storage/v1/object/fm-pictures/${row.path}`, { method: "POST", raw: file, headers: { "Content-Type": file.type } }, token)),
    inbox: (s) => call("/rest/v1/fm_picture_inbox?select=*&status=eq.pending&order=id&limit=100", {}, s.token),
    inboxReview: (s, id, decision) => call("/rest/v1/rpc/fm_picture_review", { method: "POST", body: { inbox_id: id, decision } }, s.token),
    // the memory wall on the Obituary tab (2026-12-26): posts waiting for the admin or a head of family
    memInbox: (s) => call("/rest/v1/rpc/fm_memory_inbox", { method: "POST", body: {} }, s.token),
    // "Verify this information" at the bottom of a person's page (2026-12-27): waiting for the admin or a head of family
    verInbox: (s) => call("/rest/v1/rpc/fm_verify_inbox", { method: "POST", body: {} }, s.token),
    verReview: (s, id, decision) => call("/rest/v1/rpc/fm_verify_review", { method: "POST", body: { verify_id: id, decision } }, s.token),
    memReview: (s, id, decision) => call("/rest/v1/rpc/fm_memory_review", { method: "POST", body: { memory_id: id, decision } }, s.token),
    picture: (s, path) => call(`/storage/v1/object/authenticated/fm-pictures/${path}`, { blob: true }, s.token),
    myTrees: (s) => call("/rest/v1/rpc/fm_my_trees", { method: "POST", body: {} }, s.token),
    treeDocs: (s, slugs) => call(`/rest/v1/fm_tree_docs?select=tree,doc&tree=in.(${slugs.map(enc).join(",")})`, {}, s.token),
    askTree: (s, t) => call("/rest/v1/fm_trees", { method: "POST", body: [t], headers: minimal }, s.token),
    askJoin: (s, j) => call("/rest/v1/fm_tree_members", { method: "POST", body: [j], headers: minimal }, s.token),
    askBranch: (s, b) => call("/rest/v1/fm_branches", { method: "POST", body: [b], headers: minimal }, s.token),
    treeAsks: async (s) => ({
      trees: await call("/rest/v1/fm_trees?select=slug,title,status,requested_by&status=eq.pending&order=created_at", {}, s.token),
      joins: await call("/rest/v1/fm_tree_members?select=tree,email,role,status,added_by&status=eq.pending&order=created_at", {}, s.token),
      branches: await call("/rest/v1/fm_branches?select=id,tree_a,tree_b,person_ref,note,status,requested_by&status=eq.pending&order=id", {}, s.token),
    }),
    treeReview: (s, kind, ref, decision) => call("/rest/v1/rpc/fm_tree_review", { method: "POST", body: { kind, ref: String(ref), decision } }, s.token),
    families: (s) => call("/rest/v1/rpc/fm_families", { method: "POST", body: {} }, s.token),
    agentApproval: async (s) => { const r = await call("/rest/v1/fm_settings?select=value&key=eq.agent_approval", {}, s.token); return !!(r && r[0] && r[0].value === true); },
    // the pre-launch preview link: read only, no sign-in (the token is checked against its hash in the database)
    preview: (token) => call("/rest/v1/rpc/fm_preview", { method: "POST", body: { token } }),
    previewStatus: (s) => call("/rest/v1/rpc/fm_preview_status", { method: "POST", body: {} }, s.token),
    setLiveReady: (s) => call("/rest/v1/fm_settings?key=eq.live_ready", { method: "PATCH", body: { value: true }, headers: minimal }, s.token),
    setAgentApproval: (s, on) => call("/rest/v1/fm_settings?key=eq.agent_approval", { method: "PATCH", body: { value: !!on }, headers: minimal }, s.token),
    guestPictures: async (s) => { const r = await call("/rest/v1/fm_settings?select=value&key=eq.guest_pictures", {}, s.token); return !(r && r[0] && r[0].value === false); },
    setGuestPictures: (s, on) => call("/rest/v1/fm_settings?key=eq.guest_pictures", { method: "PATCH", body: { value: !!on }, headers: minimal }, s.token),
  } : {
    signUp: async (email, password, captcha) => {
      const d = await call("/v1/auth/signup", { method: "POST", body: { email, password, consent: CONSENT, ...(captcha ? { captcha_token: captcha } : {}) } });
      return d && d.access_token ? { token: d.access_token, refresh: d.refresh_token || "", expires: Date.now() + (d.expires_in || 3600) * 1000, email } : null;
    },
    refresh: async (s) => {
      const d = await call("/v1/auth/refresh", { method: "POST", body: { refresh_token: s.refresh } });
      return { ...s, token: d.access_token, refresh: d.refresh_token || s.refresh, expires: Date.now() + (d.expires_in || 3600) * 1000 };
    },
    signOut: () => Promise.resolve(null),
    password: async (email, password, captcha) => {
      const d = await call("/v1/auth/password", { method: "POST", body: { email, password, ...(captcha ? { captcha_token: captcha } : {}) } });
      return { token: d.access_token, refresh: d.refresh_token || "", expires: Date.now() + (d.expires_in || 3600) * 1000, email };
    },
    setPassword: (s, password) => call("/v1/auth/password", { method: "PUT", body: { password } }, s.token),
    recover: (email, captcha) => call("/v1/auth/recover", { method: "POST", body: { email, ...(captcha ? { captcha_token: captcha } : {}) } }),
    members: (s) => call("/v1/members", {}, s.token),
    people: (s) => call("/v1/people", {}, s.token),
    profile: async (s, ref) => { try { return await call(`/v1/profiles/${enc(ref)}`, {}, s.token); } catch (e) { if (e.status === 404) return null; throw e; } },
    edits: (s, q) => call(`/v1/edits?${q.ref ? `person_ref=${enc(q.ref)}&` : ""}${q.open ? "open=1&" : ""}${q.mine ? `mine=1` : ""}`, {}, s.token),
    suggest: (s, e) => call("/v1/edits", { method: "POST", body: e }, s.token),
    review: (s, id, decision, note, target) => call(`/v1/edits/${enc(id)}/review`, { method: "POST", body: { decision, note, target_ref: target || null } }, s.token),
    invite: (s, email) => call("/v1/members", { method: "POST", body: { email } }, s.token),
    link: (s, m) => call("/v1/members", { method: "POST", body: m }, s.token),
    upload: (s, path, file) => call(`/v1/pictures/${path}`, { method: "PUT", raw: file, headers: { "Content-Type": file.type } }, s.token),
    inboxSend: (token, row, file) => call(`/v1/inbox/${row.path.split("/").slice(1).join("/")}?${new URLSearchParams({ from_name: row.from_name, relationship: row.relationship, caption: row.caption })}`,
      { method: "PUT", raw: file, headers: { "Content-Type": file.type } }, token),
    inbox: (s) => call("/v1/inbox", {}, s.token),
    inboxReview: (s, id, decision) => call(`/v1/inbox/${enc(id)}/review`, { method: "POST", body: { decision } }, s.token),
    verInbox: (s) => call("/v1/verifications/inbox", {}, s.token),
    verReview: (s, id, decision) => call(`/v1/verifications/${enc(id)}/review`, { method: "POST", body: { decision } }, s.token),
    memInbox: (s) => call("/v1/memories/inbox", {}, s.token),
    memReview: (s, id, decision) => call(`/v1/memories/${enc(id)}/review`, { method: "POST", body: { decision } }, s.token),
    picture: (s, path) => call(`/v1/pictures/${path}`, { blob: true }, s.token),
    myTrees: (s) => call("/v1/trees", {}, s.token),
    treeDocs: (s, slugs) => call(`/v1/trees/docs?trees=${slugs.map(enc).join(",")}`, {}, s.token),
    askTree: (s, t) => call("/v1/trees", { method: "POST", body: t }, s.token),
    askJoin: (s, j) => call(`/v1/trees/${enc(j.tree)}/members`, { method: "POST", body: j }, s.token),
    askBranch: (s, b) => call("/v1/branches", { method: "POST", body: b }, s.token),
    treeAsks: (s) => call("/v1/trees/asks", {}, s.token),
    treeReview: (s, kind, ref, decision) => call(`/v1/trees/review`, { method: "POST", body: { kind, ref: String(ref), decision } }, s.token),
    families: (s) => call("/v1/families", {}, s.token),
    agentApproval: async (s) => !!(await call("/v1/settings/agent_approval", {}, s.token)).value,
    preview: (token) => call("/v1/preview", { method: "POST", body: { token } }),
    previewStatus: (s) => call("/v1/preview/status", {}, s.token),
    setLiveReady: (s) => call("/v1/settings/live_ready", { method: "PUT", body: { value: true } }, s.token),
    setAgentApproval: (s, on) => call("/v1/settings/agent_approval", { method: "PUT", body: { value: !!on } }, s.token),
    guestPictures: async (s) => (await call("/v1/settings/guest_pictures", {}, s.token)).value !== false,
    setGuestPictures: (s, on) => call("/v1/settings/guest_pictures", { method: "PUT", body: { value: !!on } }, s.token),
  };

  // ---- session --------------------------------------------------------------------------------------------------
  let session = null;
  try { session = JSON.parse(store.getItem(SKEY) || "null"); } catch (_) { session = null; }
  let remember = !!cookie.get();
  const keep = (s) => {
    session = s;
    if (s) store.setItem(SKEY, JSON.stringify(s)); else store.removeItem(SKEY);
    if (s && remember && s.refresh) cookie.set({ r: s.refresh, e: s.email }); else if (!s || !remember) cookie.clear();
  };
  let recovering = false;      // came back from a "reset my password" email: choose the new password first
  // the emailed sign-in link comes back to this page with the session in the address's #fragment (never sent to a
  // server); take it and clear it from the address bar
  const frag = new URLSearchParams(location.hash.replace(/^#/, ""));
  // the pre-launch preview link (#preview=<token>): kept for this tab only and taken out of the address bar
  const PKEY = "fm-preview";
  if (frag.get("preview")) {
    store.setItem(PKEY, frag.get("preview").slice(0, 200));
    frag.delete("preview");
    history.replaceState(null, "", location.pathname + location.search);
  }
  // "Add Pictures" on a person page (2026-12-07) comes here as #pictures=<person id>: kept for this tab
  // until the person signs in, then that profile's pictures open (admin, or the person's own profile)
  const XKEY = "fm-add-pictures";
  if (REF_RE.test(String(frag.get("pictures") || "").toUpperCase())) {
    store.setItem(XKEY, String(frag.get("pictures")).toUpperCase());
    store.setItem(XKEY + "-name", String(frag.get("name") || "").slice(0, 120));
    frag.delete("pictures");
    history.replaceState(null, "", location.pathname + location.search);
  }
  if (frag.get("access_token")) {
    try {
      recovering = frag.get("type") === "recovery";
      if (store.getItem("fm-remember") !== "0") remember = true;     // the choice made on the sign-in form of this tab
      const claims = JSON.parse(atob(frag.get("access_token").split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      keep({ token: frag.get("access_token"), refresh: frag.get("refresh_token") || "", email: String(claims.email || "").toLowerCase(),
             expires: Date.now() + Number(frag.get("expires_in") || 3600) * 1000 });
    } catch (_) { keep(null); }
    history.replaceState(null, "", location.pathname + location.search);
  } else if (frag.get("error_description")) {
    history.replaceState(null, "", location.pathname + location.search);
    say("fm-in-msg", "That sign-in link did not work. It may have expired, so please ask for a new one.", "bad");
  }
  async function fresh() {
    if (!session) throw new Error("signed out");
    if (session.expires - Date.now() < 60000) keep(await api.refresh(session));
    return session;
  }

  // ---- sign in --------------------------------------------------------------------------------------------------
  const emailForm = $("fm-email-form");
  const pwForm = $("fm-pw-form");
  // "require high security password requirements" (2026-12-02 08:35Z): every rule must hold before a password is taken
  const MINPW = 12;
  const COMMON = ["password", "qwerty", "letmein", "welcome", "iloveyou", "abc123", "123456", "111111", "admin", "family", "monkey", "dragon", "football", "baseball", "sunshine", "princess"];
  const RULES = [
    ["len", `At least ${MINPW} characters`, (p) => p.length >= MINPW],
    ["upper", "A capital letter", (p) => /[A-Z]/.test(p)],
    ["lower", "A lowercase letter", (p) => /[a-z]/.test(p)],
    ["digit", "A number", (p) => /[0-9]/.test(p)],
    ["symbol", "A symbol such as ! ? # or &", (p) => /[^A-Za-z0-9\s]/.test(p)],
    ["plain", "Not a common password, a repeated pattern, or your email name", (p, email) => {
      const low = p.toLowerCase(), name = String(email || "").split("@")[0].toLowerCase();
      if (!p || COMMON.some((w) => low.includes(w))) return false;
      if (name.length >= 4 && low.includes(name)) return false;
      return !/(.)\1{3,}/.test(p) && !/(0123|1234|2345|3456|4567|5678|6789|abcd|qwer|asdf)/.test(low);
    }],
  ];
  const failing = (p, email) => RULES.filter((r) => !r[2](p, email)).map((r) => r[1]);
  // wires a "new password" + "the same again" pair: live rule list, strength bar, and the button stays off until
  // every rule holds, both values are the same and (when there is one) the consent box is ticked
  function passwordPair(form, button, emailOf) {
    const f = form.elements, list = form.querySelector(".pw-rules"), bar = form.querySelector("meter"), word = form.querySelector(".pw-word");
    for (const [key, text] of RULES) list.append(el("li", { textContent: text, id: `${form.id}-${key}` }));
    const check = () => {
      const p = f.password.value, email = emailOf();
      let met = 0;
      for (const [key, , test] of RULES) { const ok = test(p, email); met += ok ? 1 : 0; document.getElementById(`${form.id}-${key}`).classList.toggle("ok", ok); }
      const score = !p ? 0 : met < RULES.length ? Math.min(met, 3) : p.length >= 16 ? 5 : 4;
      bar.value = score;
      word.textContent = !p ? "" : ["", "Too weak", "Too weak", "Not strong enough yet", "Strong", "Very strong"][score];
      const same = p !== "" && p === f.again.value;
      f.again.setCustomValidity(f.again.value && !same ? "The two passwords do not match." : "");
      form.querySelector(".pw-match").textContent = !f.again.value ? "" : same ? "The two passwords match." : "The two passwords do not match yet.";
      button.disabled = !(met === RULES.length && same && (!f.consent || f.consent.checked) && (!f.email || f.email.checkValidity()));
    };
    form.addEventListener("input", check); form.addEventListener("change", check); form.addEventListener("reset", () => setTimeout(check, 0));
    check();
  }
  // ---- CAPTCHA: one Cloudflare Turnstile widget in each form; a token is used once, then the widget is reset ---------
  const checks = { in: { id: null, token: "" }, up: { id: null, token: "" } };
  function startCaptcha(tries) {
    if (!CAPTCHA) return;
    if (!window.turnstile) { if (tries < 100) setTimeout(() => startCaptcha(tries + 1), 200); return; }
    for (const [k, box] of [["in", "fm-captcha-in"], ["up", "fm-captcha-up"]]) {
      const c = checks[k], el = $(box);
      if (!el || c.id !== null) continue;
      el.hidden = false;
      c.id = window.turnstile.render(el, { sitekey: CAPTCHA, action: k === "up" ? "signup" : "signin",
        callback: (t) => { c.token = t; }, "expired-callback": () => { c.token = ""; }, "error-callback": () => { c.token = ""; } });
    }
  }
  // the token for one call (or "" when the page has no CAPTCHA); null: the check is not done yet
  function captchaToken(k) { if (!CAPTCHA) return ""; return checks[k].token || null; }
  function captchaUsed(k) { const c = checks[k]; c.token = ""; if (CAPTCHA && window.turnstile && c.id !== null) window.turnstile.reset(c.id); }
  startCaptcha(0);
  // 2026-12-15: one form at a time ("I have an account" / "I'm new here") instead of two long forms on one page
  function choose(which) {
    for (const k of ["in", "up"]) {
      $(`fm-tab-${k}`).setAttribute("aria-selected", k === which ? "true" : "false");
      show(k === "in" ? "fm-pw-form" : "fm-email-form", k === which);
    }
    say("fm-in-msg", ""); say("fm-up-msg", "");
  }
  $("fm-tab-in").addEventListener("click", () => choose("in"));
  $("fm-tab-up").addEventListener("click", () => choose("up"));
  choose(/(^|[#&])new\b/.test(location.hash) ? "up" : "in");
  for (const box of root.querySelectorAll("input.fm-showpw")) box.addEventListener("change", () => {
    for (const i of box.form.querySelectorAll("input[name=password], input[name=again]")) i.type = box.checked ? "text" : "password";
  });
  const wantsKeep = () => { const on = $("fm-remember").checked; remember = on; store.setItem("fm-remember", on ? "1" : "0"); return on; };
  pwForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!pwForm.reportValidity()) return;
    const email = pwForm.elements.email.value.trim().toLowerCase();
    const human = captchaToken("in");
    if (human === null) { say("fm-in-msg", "Please finish the check above first.", "bad"); return; }
    wantsKeep();
    say("fm-in-msg", "Checking…");
    try { keep(await api.password(email, pwForm.elements.password.value, human)); pwForm.reset(); say("fm-in-msg", ""); await enter(); }
    catch (x) {
      if (x.down) { say("fm-in-msg", DOWN, "bad"); return; }
      pwForm.elements.password.value = "";
      say("fm-in-msg", x.status === 429 ? "There have been too many tries. Please wait a few minutes, then try again."
        : "That email and password do not match. Check both and try again, or press Forgot password. New here? Press \u201cI\u2019m new here\u201d above.", "bad");
    }
    finally { captchaUsed("in"); }
  });
  $("fm-forgot").addEventListener("click", async () => {
    const email = pwForm.elements.email.value.trim().toLowerCase();
    if (!email || !pwForm.elements.email.checkValidity()) { say("fm-in-msg", "Enter your email first, then press Forgot password.", "bad"); pwForm.elements.email.focus(); return; }
    const human = captchaToken("in");
    if (human === null) { say("fm-in-msg", "Please finish the check above first, then press Forgot password.", "bad"); return; }
    wantsKeep();
    let down = false;
    try { await api.recover(email, human); } catch (x) { down = !!x.down; /* otherwise the same answer either way */ } finally { captchaUsed("in"); }
    if (down) { say("fm-in-msg", DOWN, "bad"); return; }
    say("fm-in-msg", "If this email has an account, a link to choose a new password is on its way. It can take a few minutes. If you do not see it, check your spam folder.", "good");
  });
  $("fm-setpw-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const bad = failing(f.password.value, session && session.email);
    if (bad.length) { say("fm-setpw-msg", `The password still needs: ${bad.join("; ")}.`, "bad"); return; }
    if (f.password.value !== f.again.value) { say("fm-setpw-msg", "The two passwords do not match.", "bad"); return; }
    try { await api.setPassword(await fresh(), f.password.value); e.target.reset(); recovering = false; say("fm-setpw-msg", "Your password is saved. You can sign in with it next time.", "good"); }
    catch (x) { say("fm-setpw-msg", x.down ? DOWN : (x.message || "It could not be saved. Please try again."), "bad"); }
  });
  passwordPair($("fm-setpw-form"), $("fm-setpw-go"), () => (session && session.email) || "");
  passwordPair(emailForm, $("fm-signup-go"), () => emailForm.elements.email.value);
  emailForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = emailForm.elements, email = f.email.value.trim().toLowerCase();
    if (!emailForm.reportValidity()) return;
    // checked again here, whatever the button shows: strong, the same twice, and the consent ticked
    const bad = failing(f.password.value, email);
    if (bad.length) { say("fm-up-msg", `The password still needs: ${bad.join("; ")}.`, "bad"); return; }
    if (f.password.value !== f.again.value) { say("fm-up-msg", "The two passwords do not match.", "bad"); return; }
    if (!f.consent.checked) { say("fm-up-msg", "Please tick the box to agree first.", "bad"); return; }
    const human = captchaToken("up");
    if (human === null) { say("fm-up-msg", "Please finish the check above the Sign up button first.", "bad"); return; }
    wantsKeep();
    say("fm-up-msg", "Creating your account…");
    let made = null;
    try { made = await api.signUp(email, f.password.value, human); }
    catch (x) {
      captchaUsed("up");
      if (x.down) { say("fm-up-msg", DOWN, "bad"); return; }
      f.password.value = ""; f.again.value = ""; emailForm.dispatchEvent(new Event("input"));
      const weak = /weak|password/i.test(`${x.code || ""} ${x.message || ""}`);
      if (x.status === 429) { say("fm-up-msg", "There have been too many tries. Please wait a few minutes, then try again.", "bad"); return; }
      say("fm-up-msg", weak ? "That password was not accepted. Please choose a stronger one."
        : "We could not create this account. You can only sign up with an email a relative has invited. Check that you typed the same address, or ask them to invite this one. Already have an account? Press \u201cI have an account\u201d above.", "bad");
      return;
    }
    captchaUsed("up");
    emailForm.reset();
    // signed in straight away, then on to the Family Map view (2026-12-02 08:36Z "push the family map page after authentication")
    if (made) { keep(made); say("fm-up-msg", ""); await enter(); $("fm-trees").scrollIntoView({ block: "start" }); return; }
    // no session came back: the account already exists, or the sign-in service still wants the email confirmed
    say("fm-up-msg", "You are nearly there. If this email already has an account, press \u201cI have an account\u201d above and sign in, or use Forgot password. If not, check your inbox for an email to confirm your address, then sign in.", "good");
  });
  $("fm-out").addEventListener("click", async () => { if (session) await api.signOut(session); remember = false; keep(null); cookie.clear(); store.removeItem("fm-remember"); location.reload(); });

  // ---- signed in ------------------------------------------------------------------------------------------------
  const prof = $("fm-profile");
  let me = null, people = [], editing = null, approved = {};
  const isAdmin = () => me && me.role === "admin";
  const isReviewer = () => me && (me.role === "admin" || me.role === "head");
  const newRef = () => { const a = "0123456789ABCDEFGHJKLMNPQRSTUVWXYZ"; let r = ""; const b = crypto.getRandomValues(new Uint8Array(4)); for (const x of b) r += a[x % a.length]; return `FMAP-${r}`; };
  const nameOf = (ref) => { const p = people.find((x) => x.person_ref === ref); return p ? p.name : ""; };

  async function enter() {
    let rows;
    show("fm-down", false);
    try { rows = await api.members(await fresh()); }
    catch (x) {
      if (x.down) { show("fm-signin", false); show("fm-in", false); show("fm-down", true); return; }   // still signed in: try again shortly
      keep(null); show("fm-signin", true); show("fm-in", false); return;
    }
    me = (rows || []).find((m) => m.email === session.email) || null;
    show("fm-signin", false); show("fm-in", true);
    $("fm-as").textContent = session.email;
    if (!me) { show("fm-none", true); return; }
    $("fm-role").textContent = me.role === "admin" ? " (admin)" : me.role === "head" ? " (head of family)" : "";
    show("fm-invite", true);
    show("fm-admin", isAdmin());
    show("fm-review", isReviewer());
    if (isAdmin()) await loadPeople(rows);
    if (isReviewer()) { await loadQueue(); await loadInbox(); await loadVerify(); await loadMemories(); }
    await loadTrees();
    if (me.person_ref) await openEditor(me.person_ref, "mine");
    else await registration();
    const mine = await loadMine();
    drawSteps(mine); drawTodo();
    // "once profile is built, only on the first open then load the family map page with the approved families"
    // (2026-12-02 08:22Z): the profile builder leads only until a profile exists; after that the families lead and
    // the profile waits behind "Edit my profile"
    const built = !!me.person_ref && (Object.keys(approved).length > 0 || mine.some((r) => r.kind !== "claim"));
    if (!recovering && await addPictures()) return;
    if (recovering) { $("fm-setpw").open = true; say("fm-setpw-msg", "Choose your new password.", "good"); $("fm-setpw").scrollIntoView({ block: "start" }); }
    else if (built) {
      familiesFirst();
      // an approver with something waiting starts on that, not on the trees
      if (isReviewer() && waiting.asks + waiting.edits + waiting.claims + waiting.pics > 0) $("fm-todo").scrollIntoView({ block: "start" });
    }
  }
  // ---- where you are (2026-12-15): three plain steps, each showing done, waiting or to do ---------------------------
  // "make this ... more user friendly and family vertification process freindly": a relative always sees what they
  // have done, what is waiting on someone else, and the one thing to do next. Nothing here grants anything; it only
  // reads what the page already loaded.
  let famRows = [], waiting = { asks: 0, edits: 0, claims: 0, pics: 0, checks: 0 };
  const jump = (id) => { const t = $(id); if (!t) return; if (t.tagName === "DETAILS") t.open = true; t.scrollIntoView({ behavior: "smooth", block: "start" }); };
  function drawSteps(mine) {
    const box = $("fm-steps");
    if (!me || isAdmin()) { box.hidden = true; return; }
    const claim = (mine || []).find((r) => r.kind === "claim" && (r.status === "pending" || r.status === "checked"));
    const refused = !me.person_ref && !claim && (mine || []).find((r) => r.kind === "claim" && r.status === "rejected");
    const asked = famRows.filter((f) => f.my_status === "pending").map((f) => f.title);
    const openTo = myTrees.map((t) => t.title);
    const built = !!me.person_ref && (Object.keys(approved).length > 0 || (mine || []).some((r) => r.kind !== "claim"));
    const names = (a) => a.join(", ");
    const steps = [
      me.person_ref ? ["done", "You are confirmed", "The family admin has matched this email to you."]
        : claim ? ["wait", "Waiting for the family admin to confirm you", "We have your details, and there is nothing more for you to do. This usually takes a few days, so you can close this page and come back later."]
        : ["now", "Tell us who you are", refused ? "We could not confirm your last request. Check your details and send it again, or ask the relative who invited you." : "Fill in the short form below so the family can confirm that it is really you.", "fm-start"],
      openTo.length ? ["done", `Your families are open: ${names(openTo)}`, asked.length ? `Still waiting for approval: ${names(asked)}.` : "Find them below, under Your families."]
        : asked.length ? ["wait", `Waiting for approval: ${names(asked)}`, "The head of each family, or the family admin, approves who can see it."]
        : ["now", "Ask to see your families", "Tick the families you belong to.", me.person_ref || claim ? "fm-join" : "fm-start"],
      built ? ["done", "Your profile is started", "Press Edit my profile to add more whenever you like.", "fm-edit-open"]
        : me.person_ref ? ["now", "Build your profile", "Tell the family about yourself. It stays private.", "fm-edit"]
        : ["", "Build your profile", "You can do this once you are confirmed."],
    ];
    // only one step is "the next thing to do"
    let lit = false;
    box.replaceChildren(...steps.map(([state, title, text, target]) => {
      const now = state === "now" && !lit; if (now) lit = true;
      const li = el("li", { className: state === "now" && !now ? "" : state }, el("b", { textContent: title }), el("span", { textContent: text }));
      if (target && state !== "wait" && $(target) && !$(target).hidden) {
        const go = el("button", { type: "button", className: "link", textContent: state === "done" ? "Open" : "Go to this step" });
        go.addEventListener("click", () => jump(target));
        li.append(go);
      }
      return li;
    }));
    box.hidden = steps.every(([state]) => state === "done");
  }
  // for the admin and heads of family: everything waiting on them, in one line at the top
  function drawTodo() {
    const box = $("fm-todo");
    if (!isReviewer()) { box.hidden = true; return; }
    const items = [[waiting.claims, "new relative to confirm", "new relatives to confirm", "fm-review"],
                   [waiting.asks, "family request", "family requests", "fm-tree-review"],
                   [waiting.edits, "profile change", "profile changes", "fm-review"],
                   [waiting.pics, "picture", "pictures", "fm-inbox-head"],
                   [waiting.checks || 0, "page to verify", "pages to verify", "fm-ver-head"]].filter(([n]) => n > 0);
    const list = el("div", { className: "todo" });
    for (const [n, one, many, target] of items) {
      const b = el("button", { type: "button" }, el("b", { textContent: String(n) }), n === 1 ? one : many);
      b.addEventListener("click", () => jump(target));
      list.append(b);
    }
    box.className = `notice ${items.length ? "" : "good"}`;
    box.replaceChildren(el("b", { textContent: items.length ? "Waiting for you" : "Nothing is waiting for you." }), items.length ? list : "");
    box.hidden = false;
  }

  // "Add Pictures" from a person page: the admin adds pictures to anyone's profile, a relative to their own; each
  // picture still counts only once the change is approved (the storage rules allow nothing more)
  async function addPictures() {
    const ref = store.getItem(XKEY);
    if (!ref) return false;
    if (ref === me.person_ref || isAdmin()) {
      store.removeItem(XKEY);
      await openEditor(ref, ref === me.person_ref ? "mine" : "modify");
    } else {   // any other family member: the picture inbox, approved by the admin or a head of family
      guestPictures(true);
      return true;
    }
    $("fm-pics-set").scrollIntoView({ block: "start" });
    $("fm-upload").focus();
    return true;
  }
  // ---- the picture inbox: "Add Pictures" from a person page, by any family member or a guest (2026-12-07) ------------
  // Everything sent here waits, private, until the admin or a head of family approves it.
  function guestPictures(signedIn) {
    const ref = store.getItem(XKEY);
    if (!ref) return false;
    $("fm-gp-name").textContent = store.getItem(XKEY + "-name") || ref;
    $("fm-gp-ref").textContent = ` · ${ref}`;
    show("fm-gp-guest", !signedIn);
    $("fm-gp-form").elements.from_name.required = !signedIn;
    show("fm-guest-pics", true);
    $("fm-guest-pics").scrollIntoView({ block: "start" });
    return true;
  }
  $("fm-gp-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.elements, ref = store.getItem(XKEY);
    if (!ref || !e.target.reportValidity()) return;
    const files = [...f.files.files];
    if (!files.length) { say("fm-gp-msg", "Choose at least one picture.", "bad"); return; }
    let sent = 0;
    for (const file of files) {
      const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[file.type];
      if (!ext) { say("fm-gp-msg", `${file.name} cannot be used here. Please choose a JPG, PNG or WEBP picture. If it is a HEIC photo from an iPhone, save it as a JPG first.`, "bad"); continue; }
      if (file.size > Number(ds.maxpic)) { say("fm-gp-msg", `${file.name} is too big. Each picture can be up to 5 MB, so please send a smaller copy.`, "bad"); continue; }
      say("fm-gp-msg", `Sending ${file.name}…`);
      const row = { person_ref: ref, path: `inbox/${ref}/${crypto.randomUUID()}.${ext}`, from_name: f.from_name.value.trim(),
                    relationship: f.relationship.value.trim(), caption: f.caption.value.trim() };
      try { await api.inboxSend(session ? await fresh() : null, row, file); sent++; }
      catch (x) { say("fm-gp-msg", x.down ? DOWN : `${file.name} was not sent: ${x.message || "please try again later"}.`, "bad"); return; }
    }
    if (sent) {
      e.target.reset();
      say("fm-gp-msg", `Thank you. ${sent === 1 ? "Your picture was" : `${sent} pictures were`} sent. They stay private until the family approves them.`, "good");
    }
  });
  $("fm-gp-done").addEventListener("click", () => { store.removeItem(XKEY); store.removeItem(XKEY + "-name"); show("fm-guest-pics", false); });

  async function loadInbox() {
    const box = $("fm-inbox");
    let rows = [];
    try { rows = (await api.inbox(await fresh())) || []; } catch (_) { rows = []; }
    waiting.pics = rows.length;
    box.replaceChildren(el("p", { className: "msg", textContent: rows.length ? `${rows.length} waiting.` : "No pictures waiting." }));
    for (const r of rows) {
      const img = el("img", { alt: r.caption || "Picture" });
      const out = el("span", { className: "msg" });
      const yes = el("button", { type: "button", textContent: "Approve" }), no = el("button", { type: "button", className: "plain", textContent: "Reject" });
      const go = async (d) => { try { await api.inboxReview(await fresh(), r.id, d); out.textContent = d === "approved" ? "Approved: added to their pictures." : "Rejected."; out.className = "msg good"; yes.disabled = no.disabled = true; waiting.pics = Math.max(0, waiting.pics - 1); drawTodo(); }
                               catch (x) { out.textContent = x.message || "It could not be saved."; out.className = "msg bad"; } };
      yes.addEventListener("click", () => go("approved"));
      no.addEventListener("click", () => go("rejected"));
      const who = r.guest ? `Guest: ${r.from_name || "no name given"}` : (r.from_name ? `${r.from_name} (${r.submitted_by})` : r.submitted_by);
      box.append(el("div", { className: "card inbox" }, el("div", { className: "pic" }, img),
        el("div", {}, el("p", {}, el("b", { textContent: `${nameOf(r.person_ref) || r.person_ref} · ${r.person_ref}` })),
          el("p", { textContent: `From ${who}${r.relationship ? `, ${r.relationship}` : ""} · ${new Date(r.submitted_at).toLocaleString()}` }),
          r.caption ? el("p", { textContent: r.caption }) : null, el("div", { className: "row" }, yes, no, out))));
      showPicture(r.path, img);
    }
  }

  // ---- "Verify this information" from the bottom of a person's page (2026-12-27): confirm it, and the page shows Verified
  async function loadVerify() {
    const box = $("fm-ver");
    let rows = [];
    try { rows = (await api.verInbox(await fresh())) || []; } catch (_) { rows = []; }
    waiting.checks = rows.length; drawTodo();
    box.replaceChildren(el("p", { className: "msg", textContent: rows.length ? "" : "No pages are waiting to be verified." }));
    for (const r of rows) {
      const right = r.verdict === "correct", out = el("span", { className: "msg" });
      const yes = el("button", { type: "button", textContent: right ? "Confirm: show Verified" : "Mark as dealt with" });
      const no = el("button", { type: "button", className: "plain", textContent: right ? "Do not confirm" : "Dismiss" });
      const go = async (d) => {
        try { await api.verReview(await fresh(), r.id, d); yes.disabled = no.disabled = true; waiting.checks = Math.max(0, waiting.checks - 1); drawTodo();
          out.className = "msg good"; out.textContent = d !== "confirmed" ? "Set aside." : right ? "Confirmed: their page now shows Verified." : "Done. Their page no longer shows Verified."; }
        catch (x) { out.textContent = x.message || "It could not be saved."; out.className = "msg bad"; }
      };
      yes.addEventListener("click", () => go("confirmed")); no.addEventListener("click", () => go("declined"));
      box.append(el("div", { className: "card" }, el("p", {}, el("b", { textContent: `${nameOf(r.person_ref) || r.person_ref}: ${right ? "everything is right" : "something is wrong"}` })),
        el("p", { textContent: `From ${r.from_name}${r.relationship ? `, ${r.relationship}` : ""} (${r.submitted_by || "guest"}), ${new Date(r.submitted_at).toLocaleDateString()}` }),
        r.note ? el("p", { className: "mem-body", textContent: r.note }) : null, el("div", { className: "row" }, yes, no, out)));
    }
  }

  // ---- the memory wall: memories, stories and pictures for an obituary still to be written (2026-12-26) -------------
  // posted by anyone with their first and last name on the Obituary tab of someone who has died. They show at once
  // ("Appear right away", 12:51Z); here the admin or a head of family takes one down, or puts it back. Jarvis keeps the
  // posts that are up in the person's Burial and Obituary folder for the obituary.
  async function loadMemories() {
    const box = $("fm-mem");
    let rows = [];
    try { rows = (await api.memInbox(await fresh())) || []; } catch (_) { rows = []; }
    box.replaceChildren(el("p", { className: "msg", textContent: rows.length ? `The latest ${rows.length} posts, newest first.` : "No memory posts yet." }));
    for (const r of rows) {
      const out = el("span", { className: "msg", textContent: r.status === "rejected" ? "Taken down." : "" });
      const btn = el("button", { type: "button", className: "plain" });
      const label = () => { btn.textContent = r.status === "rejected" ? "Put back" : "Take down"; };
      label();
      btn.addEventListener("click", async () => {
        const d = r.status === "rejected" ? "approved" : "rejected";
        try { await api.memReview(await fresh(), r.id, d); r.status = d; out.textContent = d === "rejected" ? "Taken down: it no longer shows." : "Put back: it shows again."; out.className = "msg good"; label(); }
        catch (x) { out.textContent = x.message || "It could not be saved."; out.className = "msg bad"; }
      });
      const pics = el("div", { className: "row" });
      for (const path of r.pictures || []) { const img = el("img", { alt: "Picture with the post", className: "mem-pic" }); pics.append(img); showPicture(path, img); }
      const who = `${r.first_name} ${r.last_name}${r.relationship ? `, ${r.relationship}` : ""} · ${r.guest ? "guest" : r.submitted_by}`;
      box.append(el("div", { className: "card inbox" },
        el("div", {}, el("p", {}, el("b", { textContent: `${nameOf(r.person_ref) || r.person_ref} · ${r.person_ref} · ${r.kind}` })),
          el("p", { textContent: `From ${who} · ${new Date(r.submitted_at).toLocaleString()}` }),
          r.body ? el("p", { className: "mem-body", textContent: r.body }) : null, pics, el("div", { className: "row" }, btn, out))));
    }
  }

  function familiesFirst() {
    show("fm-edit", false); show("fm-edit-open", true);
    $("fm-trees").scrollIntoView({ block: "start" });
  }
  $("fm-edit-open").addEventListener("click", async () => { await openEditor(me.person_ref, "mine"); $("fm-edit").scrollIntoView({ block: "start" }); });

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
    box.append(row ? dl : el("p", { className: "muted", textContent: "This person has no approved profile yet." }));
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
    catch (x) { if (!(x.status === 409 || x.code === "23505")) { say("fm-invite-msg", x.down ? DOWN : "We could not add that invitation. Check the email address and try again.", "bad"); return; } }
    inviteForm.reset();
    say("fm-invite-msg", `${email} is invited and can now create an account. Send them the address of this page, and ask them to press \u201cI\u2019m new here\u201d and use that exact email.`, "good");
  });

  // ---- my profile / modify / add ----------------------------------------------------------------------------------
  const confirmedText = (v) => v.split(",").filter(Boolean).map((k) => (JSON.parse(ds.confirm)[k] || k)).join(", ");
  let mode = "mine", pics = [], photo = "";
  async function openEditor(ref, how) {
    editing = ref; mode = how;
    show("fm-start", false); show("fm-edit", true); show("fm-edit-open", false);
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
    say("fm-save-msg", how === "add" ? "" : (Object.keys(approved).length ? "This is the approved version." : "Nothing has been approved yet."));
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
    say("fm-reg-msg", open ? "Thank you. The family admin has your details, and there is nothing more for you to do. Once you are confirmed, your profile opens on this page. You can close it and come back any time." : "", open ? "good" : "");
    // the families to ask for, in the same step (each still opens only when its head or the admin approves it)
    const box = $("fm-reg-families");
    const free = famRows.filter((f) => !f.my_status);
    box.replaceChildren(...free.map((f) => el("label", { className: "tick" }, el("input", { type: "checkbox", name: "family", value: f.slug }), ` ${f.title}`)));
    show("fm-reg-fam", free.length > 0);
    // a first visit shows one thing to do: the rest of the page waits until this short form is sent
    show("fm-trees", !!open || myTrees.length > 0); show("fm-invite", !!open);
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
      // the families ticked on the same form: one request each, decided by that family's head or the admin
      const wanted = [...regForm.querySelectorAll("input[name=family]:checked")].map((b) => b.value);
      for (const tree of wanted) { try { await api.askJoin(await fresh(), { tree, email: session.email }); } catch (_) { /* already asked */ } }
      regForm.hidden = true;
      say("fm-reg-msg", `Thank you, your details are sent. The family admin will confirm you${wanted.length ? ", and each family you ticked opens once it is approved" : ""}. This usually takes a few days. You can close this page and sign in later to see where things stand.`, "good");
      show("fm-trees", true); show("fm-invite", true);
      if (wanted.length) await loadFamilies();
      drawSteps(await loadMine());
      $("fm-steps").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (x) { say("fm-reg-msg", x.down ? DOWN : "We could not send this. Please check your connection and try again.", "bad"); }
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
    try { img.src = URL.createObjectURL(await api.picture(await fresh(), path)); }
    catch (x) {
      // one more try after a moment (a slow connection), then say which it is: the service, or this one picture
      try { await new Promise((ok) => setTimeout(ok, 1500)); img.src = URL.createObjectURL(await api.picture(await fresh(), path)); }
      catch (y) { img.alt = y.down ? "Pictures are not loading right now. Please try again in a few minutes." : "This picture could not be opened."; img.classList.add("missing"); }
    }
  }
  $("fm-upload").addEventListener("change", async (e) => {
    const files = [...e.target.files];
    e.target.value = "";
    for (const file of files) {
      const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[file.type];
      if (!ext) { say("fm-save-msg", `${file.name} cannot be used here. Please choose a JPG, PNG or WEBP picture. If it is a HEIC photo from an iPhone, save it as a JPG first.`, "bad"); continue; }
      if (file.size > Number(ds.maxpic)) { say("fm-save-msg", `${file.name} is too big. Each picture can be up to 5 MB, so please send a smaller copy.`, "bad"); continue; }
      const path = `${editing}/${crypto.randomUUID()}.${ext}`;
      say("fm-save-msg", "Uploading…");
      try { await api.upload(await fresh(), path, file); pics.push(path); if (!photo) photo = path; drawPictures(); say("fm-save-msg", "Your picture is uploaded and private. Press Send for approval to add it to your profile.", "good"); }
      catch (x) { say("fm-save-msg", x.down ? DOWN : `${file.name} could not be uploaded. Please try again.`, "bad"); }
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
    if (!Object.keys(changes).length) { say("fm-save-msg", "You have not changed anything yet."); return; }
    if (mode === "add" && !fields.full_name) { say("fm-save-msg", "Please enter a name for this person.", "bad"); prof.elements.full_name.focus(); return; }
    say("fm-save-msg", "Sending…");
    try {
      await api.suggest(await fresh(), { person_ref: editing, kind: mode === "add" ? "add" : "modify", fields: changes, reference: prof.elements.reference.value.trim() });
      say("fm-save-msg", "Thank you, your changes are sent for approval. The family admin or a head of family will review them. Until then, your profile stays as it was. You can follow them under Your changes.", "good");
      if (mode === "add") mode = "modify";
      drawSteps(await loadMine()); if (isReviewer()) { await loadQueue(); drawTodo(); }
      backToSite("fm-save-msg");
    } catch (x) { say("fm-save-msg", x.down ? DOWN : "We could not send this. Please check your connection and try again.", "bad"); }
  });

  // after a save, the families again (2026-12-02 06:32Z "log and send updates to jarvis and load the family map"):
  // the families open on this page, so the profile folds away after a moment, unless "Stay here" is pressed
  function backToSite(msgId) {
    const box = document.getElementById(msgId);
    if (!box || !me || !me.person_ref) return;
    const stay = el("button", { type: "button", textContent: "Stay here" });
    const note = el("span", { textContent: " Opening your families… " });
    box.append(note, stay);
    const timer = setTimeout(() => { note.remove(); stay.remove(); familiesFirst(); }, 3000);
    stay.addEventListener("click", () => { clearTimeout(timer); note.remove(); stay.remove(); });
  }

  // ---- my suggestions ---------------------------------------------------------------------------------------------
  const STATUS = { pending: "Waiting to be checked", checked: "Checked, waiting for approval", approved: "Approved", rejected: "Not approved" };
  async function loadMine() {
    let rows = [];
    try { rows = await api.edits(await fresh(), { mine: session.email }); } catch (_) { rows = []; }
    const box = $("fm-mine-list");
    box.replaceChildren();
    show("fm-mine", rows.length > 0);
    for (const r of rows.slice(0, 20)) {
      box.append(el("div", { className: "card" },
        el("span", { className: `pill ${r.status}`, textContent: `${STATUS[r.status] || r.status}` }),
        el("span", { className: "muted", textContent: ` ${new Date(r.submitted_at).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })} · ${r.kind === "claim" ? "who you are" : r.kind === "add" ? "a new person" : (r.person_ref === me.person_ref ? "your profile" : r.person_ref)}: ${Object.keys(r.fields || {}).map((k) => LABELS[k] || k).join(", ")}` }),
        r.review_note ? el("p", {}, el("b", { textContent: "Note from the reviewer: " }), r.review_note) : null));
    }
    return rows;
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
    waiting.claims = rows.filter((r) => r.kind === "claim").length; waiting.edits = rows.length - waiting.claims;
    say("fm-review-msg", rows.length ? `${rows.length} waiting.` : "Nothing waiting.");
    for (const r of rows.reverse()) {
      let cur = {};
      try { const p = await api.profile(await fresh(), r.person_ref); cur = (p && p.fields) || {}; } catch (_) { cur = {}; }
      const note = el("input", { type: "text", maxLength: 500, placeholder: "Note to them (optional)", ariaLabel: "Note to them (optional)" });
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
      const why = claim && !isAdmin() ? "Only the admin confirms a new relative." : (!claim && r.status !== "checked" ? "Jarvis is still checking this one. It can be approved in a few minutes: press Refresh." : "");
      const no = el("button", { type: "button", className: "plain", textContent: "Reject" });
      const out = el("p", { className: "msg" });
      const act = async (decision) => {
        try { await api.review(await fresh(), r.id, decision, note.value.trim(), target && target.value); out.textContent = decision === "approved" ? (claim ? "Confirmed. They can build their profile the next time they sign in." : "Approved.") : "Rejected."; out.className = "msg good"; yes.disabled = no.disabled = true;
              if (claim) waiting.claims = Math.max(0, waiting.claims - 1); else waiting.edits = Math.max(0, waiting.edits - 1); drawTodo(); }
        catch (x) { out.textContent = x.message || "It could not be saved."; out.className = "msg bad"; }
      };
      yes.addEventListener("click", () => act("approved"));
      no.addEventListener("click", () => act("rejected"));
      box.append(editCard(r, cur, el("div", {}, why ? el("p", { className: "muted", textContent: why }) : null, el("div", { className: "row" }, target, note, yes, no, out))));
    }
  }
  $("fm-queue-reload").addEventListener("click", async () => { await loadQueue(); await loadInbox(); await loadTreeAsks(); drawTodo(); });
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

  // ---- family trees: each only for the people in it (2026-12-02) ------------------------------------------------
  // pick one or several of your trees; ask for a new tree, to join one, or for a branch joining two trees
  const TREE_SLUG = /^[a-z]{2,20}$/;
  const TKEY = "fm-trees";
  let myTrees = [], treeDocs = {};
  const chosen = () => { try { return JSON.parse(store.getItem(TKEY) || "[]"); } catch (_) { return []; } };
  function lines(doc) {
    // lines of descent from the tree's first ancestor, as nested lists (a living person is "Living")
    const byId = Object.fromEntries(doc.people.map((x) => [x.id, x]));
    const label = (id) => { const x = byId[id]; if (!x) return id; const y = x.living ? "" : [x.born, x.died].filter((v) => v != null).join("–"); return y ? `${x.name} (${y})` : x.name; };
    const kids = {}, spouses = {};
    for (const f of doc.families || []) for (const a of f.parents) {
      kids[a] = (kids[a] || []).concat(f.children);
      spouses[a] = (spouses[a] || []).concat(f.parents.filter((b) => b !== a));
    }
    const seen = new Set();
    const line = new Set(doc.direct_line || []), fold = doc.people.length > 15;   // a small family opens whole
    const node = (id, depth) => {
      seen.add(id);
      const sp = [...new Set(spouses[id] || [])].map(label).join(", ");
      const x = byId[id];
      const name = x && !x.living ? el("button", { type: "button", className: "link", textContent: label(id) }) : el("b", { textContent: label(id) });
      if (x && !x.living) name.addEventListener("click", () => personView(doc, id));
      const li = el("li", {}, name, sp ? ` · married ${sp}` : "");
      const cs = [...new Set(kids[id] || [])].filter((c) => !seen.has(c));
      if (cs.length && depth < 30) {
        // 2026-12-15, as on the family map: the direct line shows first; a branch opens when its button is pressed
        const ul = el("ul"), side = [];
        for (const c of cs) { const k = node(c, depth + 1); if (fold && !line.has(c)) { k.hidden = true; side.push(k); } ul.append(k); }
        if (side.length) {
          const more = el("button", { type: "button", className: "more" });
          const set = (open) => { for (const k of side) k.hidden = !open; more.setAttribute("aria-expanded", open ? "true" : "false");
            more.textContent = open ? "\u2212 fold" : `+ ${side.length} more`; ul.hidden = !open && side.length === cs.length; };
          more.addEventListener("click", () => set(more.getAttribute("aria-expanded") !== "true"));
          set(false);
          li.append(" ", more);
        }
        li.append(ul);
      }
      return li;
    };
    return el("ul", { className: "tree-lines" }, node(doc.first_ancestor, 0));
  }
  const SAFE_URL = /^https?:\/\/[^\s]+$/i;
  const FINDING_LABELS = [["full_name", "Full name"], ["birthday", "Born"], ["birth_place", "Birth place"],
    ["death_date", "Died"], ["death_place", "Place of death"], ["burial", "Burial"], ["confidence", "Confidence"]];
  const STORIES = [["history", "Full history"], ["growing_up", "Growing up"], ["family_life", "Family life"],
    ["professional_life", "Working life"], ["fun_facts", "Fun facts"], ["conflicts", "Records that disagree"]];
  const asText = (v) => Array.isArray(v) ? v.map((i) => (i && typeof i === "object") ? Object.values(i).filter(Boolean).join(", ") : String(i)).join("\n") : (v && typeof v === "object") ? Object.values(v).filter(Boolean).join(", ") : String(v);
  function personView(doc, id) {
    // one person who has died: what their page on the site used to show, as text only
    const x = doc.people.find((p) => p.id === id), f = (doc.findings || {})[id] || {};
    const box = $("fm-person");
    const dl = el("dl", { className: "view" });
    const years = [x.born, x.died].filter((v) => v != null).join("–");
    for (const [k, lbl] of FINDING_LABELS) if (f[k]) dl.append(el("dt", { textContent: lbl }), el("dd", { textContent: asText(f[k]) }));
    for (const [k, lbl] of [["occupations", "Work"], ["residences", "Lived in"]]) if (f[k] && f[k].length) dl.append(el("dt", { textContent: lbl }), el("dd", { textContent: asText(f[k]) }));
    const parts = [el("h3", { textContent: years ? `${x.name} (${years})` : x.name }), el("p", { className: "muted", textContent: doc.title }), dl];
    for (const [k, lbl] of STORIES) if (f[k]) parts.push(el("h4", { textContent: lbl }), el("p", { textContent: asText(f[k]) }));
    if (f.news && f.news.length) parts.push(el("h4", { textContent: "News" }), el("p", { textContent: asText(f.news) }));
    if (f.sources && f.sources.length) {
      const ul = el("ul");
      for (const src of f.sources) {
        const cite = (src && src.citation) || String(src);
        const url = src && src.url && SAFE_URL.test(src.url) ? src.url : "";
        ul.append(el("li", {}, url ? el("a", { href: url, rel: "noopener noreferrer", target: "_blank", textContent: cite }) : cite));
      }
      parts.push(el("h4", { textContent: "Sources" }), ul);
    }
    if (!Object.keys(f).length) parts.push(el("p", { className: "muted", textContent: "We have no research notes for this person yet." }));
    box.replaceChildren(el("div", { className: "card" }, ...parts));
    box.hidden = false;
    box.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  async function showTrees() {
    const pick = chosen().filter((t) => myTrees.some((x) => x.slug === t));
    const box = $("fm-tree-view");
    box.replaceChildren();
    if (!pick.length) { box.append(el("p", { className: "muted", textContent: "Tick one or more families above to open them." })); return; }
    const need = pick.filter((t) => !treeDocs[t]);
    if (need.length) {
      try { for (const r of (await api.treeDocs(await fresh(), need)) || []) treeDocs[r.tree] = r.doc; }
      catch (_) { box.append(el("p", { className: "msg bad", textContent: "We could not load the family trees. Please try again." })); return; }
    }
    for (const t of pick) {
      const doc = treeDocs[t];
      if (!doc) continue;
      const shared = pick.filter((o) => o !== t && treeDocs[o]).map((o) => {
        const ids = new Set(treeDocs[o].people.map((x) => x.id));
        return [o, doc.people.filter((x) => ids.has(x.id)).length];
      }).filter(([, n]) => n);
      box.append(el("div", { className: "card" }, el("h3", { textContent: doc.title }),
        shared.length ? el("p", { className: "muted", textContent: `Shares ${shared.map(([o, n]) => `${n} ${n === 1 ? "person" : "people"} with ${treeDocs[o].title}`).join(", ")}.` }) : null,
        lines(doc)));
    }
  }
  async function loadTrees() {
    show("fm-trees", true);
    try { myTrees = (await api.myTrees(await fresh())) || []; } catch (_) { myTrees = []; }
    if (store.getItem(TKEY) === null && myTrees.length) store.setItem(TKEY, JSON.stringify(myTrees.map((t) => t.slug)));   // first look: all of them open
    const list = $("fm-tree-list"), sel = chosen();
    list.replaceChildren();
    if (!myTrees.length) list.append(el("p", { className: "muted", textContent: "You cannot see any families yet. Ask to see yours below, and each one opens once it is approved." }));
    for (const t of myTrees) {
      const box = el("input", { type: "checkbox", value: t.slug, checked: sel.includes(t.slug) });
      box.addEventListener("change", () => {
        const now = [...list.querySelectorAll("input:checked")].map((x) => x.value);
        store.setItem(TKEY, JSON.stringify(now));
        showTrees();
      });
      list.append(el("label", { className: "tick" }, box, ` ${t.title}`));
    }
    const from = $("fm-branch-from");
    from.replaceChildren(...myTrees.map((t) => el("option", { value: t.slug, textContent: t.title })));
    let all = [];
    try { all = (await api.families(await fresh())) || []; } catch (_) { all = []; }
    $("fm-branch-to").replaceChildren(el("option", { value: "", textContent: "Choose a family…" }), ...all.map((t) => el("option", { value: t.slug, textContent: t.title })));
    show("fm-branch", myTrees.length > 0);
    await branchPeople();
    await showTrees();
    await loadFamilies();
    await loadTreeAsks();
    if (isAdmin()) await loadAgentAccess();
  }
  async function branchPeople() {
    const t = $("fm-branch-from").value, who = $("fm-branch-person");
    who.replaceChildren();
    if (!t) return;
    if (!treeDocs[t]) { try { for (const r of (await api.treeDocs(await fresh(), [t])) || []) treeDocs[r.tree] = r.doc; } catch (_) { return; } }
    for (const x of (treeDocs[t] ? treeDocs[t].people : [])) who.append(el("option", { value: x.id, textContent: x.name }));
  }
  $("fm-branch-from").addEventListener("change", branchPeople);
  const asked = (id, text, ok) => say(id, text, ok ? "good" : "bad");
  $("fm-newtree-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, title = f.elements.title.value.trim();
    const slug = title.toLowerCase().replace(/[^a-z]/g, "").slice(0, 20);
    if (!TREE_SLUG.test(slug)) { asked("fm-newtree-msg", "Enter a family name of at least two letters.", false); return; }
    try { await api.askTree(await fresh(), { slug, title }); f.reset(); asked("fm-newtree-msg", "Your request is sent. If the admin approves it, the family is added and you become its head.", true); }
    catch (x) { asked("fm-newtree-msg", x.code === "23505" ? "There is already a family with that name. Ask to see it instead." : (x.message || "It could not be sent."), false); }
  });
  async function loadFamilies() {
    // every family's name (nothing else) and where my own request stands; tick and ask for access
    let fams = [];
    try { fams = (await api.families(await fresh())) || []; } catch (_) { fams = []; }
    famRows = fams;
    const box = $("fm-family-list");
    box.replaceChildren();
    const open = fams.filter((f) => f.my_status !== "approved");
    show("fm-join", open.length > 0);
    for (const f of open) {
      const state = f.my_status === "pending" ? " (waiting for approval)" : f.my_status === "rejected" ? " (not approved; ask the relative who invited you)" : "";
      const tick = el("input", { type: "checkbox", value: f.slug, disabled: !!f.my_status });
      box.append(el("label", { className: "tick" }, tick, ` ${f.title}${state}`));
    }
  }
  $("fm-join-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const picked = [...$("fm-family-list").querySelectorAll("input:checked")].map((x) => x.value);
    if (!picked.length) { asked("fm-join-msg", "Tick at least one family first.", false); return; }
    let sent = 0;
    for (const tree of picked) {
      try { await api.askJoin(await fresh(), { tree, email: session.email }); sent += 1; } catch (_) { /* already asked */ }
    }
    asked("fm-join-msg", sent ? "Your request is sent. Each family opens here once it is approved. There is nothing more for you to do." : "You have already asked to see these families. They are waiting for approval.", sent > 0);
    await loadFamilies();
    drawSteps(await loadMine());
  });
  $("fm-branch-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, tree_b = f.elements.to.value;
    const b = { tree_a: $("fm-branch-from").value, tree_b, person_ref: $("fm-branch-person").value, note: f.elements.note.value.trim() };
    if (!b.tree_a || !b.person_ref) { asked("fm-branch-msg", "Choose one of your families and the person who joins the two.", false); return; }
    if (!TREE_SLUG.test(tree_b) || tree_b === b.tree_a) { asked("fm-branch-msg", "Choose the other family.", false); return; }
    try { await api.askBranch(await fresh(), b); f.reset(); asked("fm-branch-msg", "Your request is sent. The two families are connected once the head of the other family approves it.", true); }
    catch (x) { asked("fm-branch-msg", x.code === "23505" ? "Someone has already asked to connect these families." : "We could not send this. Please check the other family and try again.", false); }
  });
  async function loadAgentAccess() {
    // agent access permissions (admin only): agents may not approve family requests unless this is switched on
    const box = $("fm-agent-approval");
    show("fm-agents", true);
    try { box.checked = await api.agentApproval(await fresh()); } catch (_) { box.checked = false; }
    try { $("fm-guest-pictures").checked = await api.guestPictures(await fresh()); } catch (_) { $("fm-guest-pictures").checked = true; }
    await loadPreviewStatus();
  }
  async function loadPreviewStatus() {
    let st = null;
    try { st = await api.previewStatus(await fresh()); } catch (_) { st = null; }
    const go = $("fm-live-ready");
    if (!st) { $("fm-preview-state").textContent = "The preview link's state could not be read."; go.hidden = true; return; }
    const when = (t) => new Date(t).toLocaleString();
    $("fm-preview-state").textContent = st.live_ready ? "Live and ready: the preview link is ended."
      : !st.set ? "No preview link is set."
      : `The preview link works until ${when(st.expires_at)}. Used ${st.uses} time${st.uses === 1 ? "" : "s"}${st.last_use ? `, last ${when(st.last_use)}` : ""}.`;
    go.hidden = !!st.live_ready || !st.set;
  }
  // one way: confirming "live and ready" deletes the preview link for good (two clicks, so it is never by accident)
  $("fm-live-ready").addEventListener("click", async (e) => {
    const b = e.target;
    if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Click again to confirm: the preview link stops working for good"; return; }
    try { await api.setLiveReady(await fresh()); say("fm-agents-msg", "Live and ready. The preview link no longer works.", "good"); }
    catch (x) { say("fm-agents-msg", x.message || "It could not be saved.", "bad"); }
    b.dataset.sure = ""; b.textContent = "Confirm live and ready";
    await loadPreviewStatus();
  });
  $("fm-guest-pictures").addEventListener("change", async (e) => {
    try { await api.setGuestPictures(await fresh(), e.target.checked); say("fm-agents-msg", e.target.checked ? "Guests can send pictures again (held for approval)." : "Only signed-in family members can send pictures now.", "good"); }
    catch (x) { e.target.checked = !e.target.checked; say("fm-agents-msg", x.message || "It could not be saved.", "bad"); }
  });
  $("fm-agent-approval").addEventListener("change", async (e) => {
    try { await api.setAgentApproval(await fresh(), e.target.checked); say("fm-agents-msg", e.target.checked ? "Agents may now approve family requests." : "Only a person approves family requests.", "good"); }
    catch (x) { e.target.checked = !e.target.checked; say("fm-agents-msg", x.message || "It could not be saved.", "bad"); }
  });
  async function loadTreeAsks() {
    const box = $("fm-tree-asks");
    box.replaceChildren();
    let a;
    try { a = await api.treeAsks(await fresh()); } catch (_) { return; }
    const rows = [];
    for (const t of a.trees || []) if (isAdmin()) rows.push([`New family: ${t.title} (${t.slug}), asked by ${t.requested_by}`, (d) => api.treeReview(session, "tree", t.slug, d)]);
    const famName = (slug) => { const f = famRows.find((x) => x.slug === slug); return f ? f.title : slug; };
    for (const j of a.joins || []) if (j.email !== session.email) rows.push([`${j.email} asks to see the ${famName(j.tree)} family`, (d) => api.treeReview(session, "join", `${j.tree}/${j.email}`, d)]);
    for (const b of a.branches || []) if (b.requested_by !== session.email) rows.push([`Branch from ${b.tree_a} to ${b.tree_b} through ${b.person_ref}${b.note ? `: ${b.note}` : ""} (asked by ${b.requested_by})`, (d) => api.treeReview(session, "branch", b.id, d)]);
    show("fm-tree-review", rows.length > 0);
    waiting.asks = rows.length;
    for (const [text, act] of rows) {
      const out = el("span", { className: "msg" });
      const yes = el("button", { type: "button", textContent: "Approve" }), no = el("button", { type: "button", className: "plain", textContent: "Reject" });
      const go = async (d) => { try { await fresh(); await act(d); out.textContent = d === "approved" ? "Approved. They will see it the next time they sign in." : "Rejected."; out.className = "msg good"; yes.disabled = no.disabled = true; waiting.asks = Math.max(0, waiting.asks - 1); drawTodo(); }
                               catch (x) { out.textContent = x.message || "It could not be saved."; out.className = "msg bad"; } };
      yes.addEventListener("click", () => go("approved"));
      no.addEventListener("click", () => go("rejected"));
      box.append(el("div", { className: "card" }, el("p", { textContent: text }), el("div", { className: "row" }, yes, no, out)));
    }
  }

  // a new visit on a device that was asked to keep the sign-in: renew it from the cookie, no email or password needed
  async function resume() {
    const c = cookie.get();
    if (!session && c && c.r) {
      try { keep(await api.refresh({ refresh: c.r, email: String(c.e || "").toLowerCase(), token: "", expires: 0 })); }
      catch (_) { remember = false; keep(null); cookie.clear(); }
    }
    if (session) await enter();
    else if (store.getItem(PKEY)) await previewMode(store.getItem(PKEY));
    else { show("fm-signin", true); guestPictures(false); }
  }
  $("fm-retry").addEventListener("click", () => { $("fm-retry").disabled = true; resume().finally(() => { $("fm-retry").disabled = false; }); });
  // owner 2026-12-02 09:14Z: until the owner confirms "live and ready", the preview link opens every family, read only,
  // with no sign-in (for the owner and the AI agents testing the site). Nothing here can save or approve anything.
  async function previewMode(token) {
    let d;
    try { d = await api.preview(token); }
    catch (_) {
      store.removeItem(PKEY);
      show("fm-signin", true);
      say("fm-in-msg", "This preview link no longer works: the Family Map is live, so please sign in or sign up.", "bad");
      return;
    }
    show("fm-signin", false); show("fm-preview", true);
    const until = d.expires_at ? new Date(d.expires_at) : null;
    $("fm-preview-until").textContent = until ? until.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "";
    const trees = d.trees || [], docs = d.docs || {};
    const list = $("fm-preview-list"), view = $("fm-preview-view");
    const draw = () => {
      view.replaceChildren();
      for (const t of trees) {
        if (!list.querySelector(`input[value="${t.slug}"]`).checked || !docs[t.slug]) continue;
        view.append(el("div", { className: "card" }, el("h3", { textContent: docs[t.slug].title || t.title }), lines(docs[t.slug])));
      }
      if (!view.children.length) view.append(el("p", { className: "muted", textContent: "Tick one or more families above to open them." }));
    };
    list.replaceChildren(...trees.map((t) => {
      const box = el("input", { type: "checkbox", value: t.slug, checked: true });
      box.addEventListener("change", draw);
      return el("label", { className: "tick" }, box, ` ${t.title}`);
    }));
    draw();
  }
  $("fm-preview-end").addEventListener("click", () => { store.removeItem(PKEY); location.reload(); });
  resume();
})();
