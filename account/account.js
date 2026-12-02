// Family Map sign-in: a relative signs in with a one-time emailed code and edits their own private profile; the admin
// edits any profile and adds relatives. Talks only to the backend in data-provider/data-url (see
// controller/familyaccount.py). Nothing here is shown on the public site. Text from the server is only ever set as text.
"use strict";
(() => {
  const root = document.getElementById("fm-acct");
  if (!root) return;
  const ds = root.dataset;
  const KEYS = ds.fields.split(",");
  const $ = (id) => document.getElementById(id);
  const say = (id, text, kind) => { const el = $(id); el.textContent = text || ""; el.className = `msg ${kind || ""}`; };
  const store = window.sessionStorage;           // signed in for this tab only; closing it signs out
  const SKEY = "fm-acct-session";

  // ---- the adapter: one backend, the same few calls -------------------------------------------------------------
  const base = ds.url;
  async function call(path, opts, token) {
    const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
    if (ds.provider === "supabase") headers.apikey = ds.key;
    if (token) headers.Authorization = `Bearer ${token}`;
    const r = await fetch(base + path, { method: opts.method || "GET", headers, credentials: "omit",
      referrerPolicy: "no-referrer", body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
    if (!r.ok) { const e = new Error((data && (data.msg || data.message || data.error_description)) || `error ${r.status}`); e.status = r.status; throw e; }
    return data;
  }
  const enc = encodeURIComponent;
  const api = ds.provider === "supabase" ? {
    // create_user: the database's before-user-created hook lets in only emails the admin has added
    sendCode: (email) => call("/auth/v1/otp", { method: "POST", body: { email, create_user: true } }),
    verify: async (email, code) => {
      const d = await call("/auth/v1/verify", { method: "POST", body: { type: "email", email, token: code } });
      return { token: d.access_token, refresh: d.refresh_token, expires: Date.now() + (d.expires_in || 3600) * 1000, email };
    },
    refresh: async (s) => {
      const d = await call("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: s.refresh } });
      return { ...s, token: d.access_token, refresh: d.refresh_token, expires: Date.now() + (d.expires_in || 3600) * 1000 };
    },
    signOut: (s) => call("/auth/v1/logout", { method: "POST" }, s.token).catch(() => null),
    members: (s) => call("/rest/v1/fm_members?select=email,person_ref,role&order=person_ref", {}, s.token),
    profile: async (s, ref) => (await call(`/rest/v1/fm_profiles?select=person_ref,fields,updated_at,updated_by&person_ref=eq.${enc(ref)}`, {}, s.token))[0] || null,
    save: (s, ref, fields) => call("/rest/v1/fm_profiles", { method: "POST", body: [{ person_ref: ref, fields }],
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" } }, s.token),
    addMember: (s, m) => call("/rest/v1/fm_members", { method: "POST", body: [m],
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" } }, s.token),
  } : {
    sendCode: (email) => call("/v1/auth/code", { method: "POST", body: { email } }),
    verify: async (email, code) => {
      const d = await call("/v1/auth/verify", { method: "POST", body: { email, code } });
      return { token: d.access_token, expires: Date.now() + (d.expires_in || 3600) * 1000, email };
    },
    refresh: async () => { throw new Error("signed out"); },
    signOut: () => Promise.resolve(null),
    members: (s) => call("/v1/members", {}, s.token),
    profile: async (s, ref) => { try { return await call(`/v1/profiles/${enc(ref)}`, {}, s.token); } catch (e) { if (e.status === 404) return null; throw e; } },
    save: (s, ref, fields) => call(`/v1/profiles/${enc(ref)}`, { method: "PUT", body: { fields } }, s.token),
    addMember: (s, m) => call("/v1/members", { method: "POST", body: m }, s.token),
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
    window.addEventListener("DOMContentLoaded", () => say("fm-in-msg", "That sign-in link did not work. It may have expired: ask for a new one.", "bad"));
  }
  async function fresh() {
    if (!session) throw new Error("signed out");
    if (session.expires - Date.now() < 60000) keep(await api.refresh(session));
    return session;
  }

  // ---- sign in --------------------------------------------------------------------------------------------------
  const emailForm = $("fm-email-form"), codeForm = $("fm-code-form");
  const show = (id, on) => { $(id).hidden = !on; };
  emailForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = emailForm.elements.email.value.trim().toLowerCase();
    if (!emailForm.reportValidity()) return;
    say("fm-in-msg", "Sending…");
    try { await api.sendCode(email); } catch (_) { /* the same answer either way: it does not say who is a member */ }
    codeForm.elements.email.value = email;
    show("fm-code-form", true);
    say("fm-in-msg", "If this email belongs to a family member who has been added, a sign-in email is on its way. Click its link, or type its code below. Check the spam folder too.", "good");
    codeForm.elements.code.focus();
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
  let me = null, editing = null;
  async function enter() {
    let rows;
    try { rows = await api.members(await fresh()); } catch (_) { keep(null); show("fm-signin", true); show("fm-in", false); return; }
    me = (rows || []).find((m) => m.email === session.email) || null;
    show("fm-signin", false); show("fm-in", true);
    $("fm-as").textContent = session.email;
    if (!me) { show("fm-none", true); show("fm-edit", false); return; }
    const admin = me.role === "admin";
    show("fm-admin", admin);
    if (admin) {
      const pick = $("fm-pick");
      pick.replaceChildren();
      for (const m of rows) if (m.person_ref) { const o = document.createElement("option"); o.value = m.person_ref; o.textContent = `${m.person_ref} · ${m.email}${m.role === "admin" ? " (admin)" : ""}`; pick.append(o); }
      if (me.person_ref) pick.value = me.person_ref;
    }
    if (me.person_ref) await open(me.person_ref); else show("fm-edit", false);
  }
  async function open(ref) {
    editing = ref;
    say("fm-save-msg", "Loading…");
    show("fm-edit", true);
    $("fm-ref").textContent = ref;
    $("fm-mine").hidden = !(me && me.person_ref === ref);
    try {
      const row = await api.profile(await fresh(), ref);
      const f = (row && row.fields) || {};
      for (const k of KEYS) prof.elements[k].value = typeof f[k] === "string" ? f[k] : "";
      say("fm-save-msg", row && row.updated_at ? `Last saved ${new Date(row.updated_at).toLocaleString()}.` : "Nothing saved yet.");
    } catch (_) { say("fm-save-msg", "This profile could not be loaded.", "bad"); }
  }
  prof.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!editing || !prof.reportValidity()) return;
    const fields = {};
    for (const k of KEYS) { const v = prof.elements[k].value.trim(); if (v) fields[k] = v; }
    for (const k of ds.links.split(",").filter(Boolean)) {
      if (fields[k] && fields[k].split(/\s+/).some((u) => !/^https:\/\/\S+$/i.test(u))) {
        say("fm-save-msg", "Web links must start with https://", "bad"); prof.elements[k].focus(); return;
      }
    }
    say("fm-save-msg", "Saving…");
    try { await api.save(await fresh(), editing, fields); say("fm-save-msg", "Saved. Only you and the family archive can see this.", "good"); }
    catch (_) { say("fm-save-msg", "It could not be saved. Please try again.", "bad"); }
  });
  $("fm-pick-go").addEventListener("click", () => { const v = $("fm-pick").value; if (v) open(v); });
  const addForm = $("fm-add-form");
  addForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!addForm.reportValidity()) return;
    const a = addForm.elements;
    const m = { email: a.email.value.trim().toLowerCase(), person_ref: a.person_ref.value.trim().toUpperCase() || null, role: a.role.value };
    if (m.person_ref && !/^[0-9A-Z]{4}-[0-9A-Z]{2,4}$/.test(m.person_ref)) { say("fm-add-msg", "The reference looks like PUBL-00 or a FamilySearch id.", "bad"); return; }
    if (!m.person_ref && m.role !== "admin") { say("fm-add-msg", "A relative needs a reference.", "bad"); return; }
    try { await api.addMember(await fresh(), m); addForm.reset(); say("fm-add-msg", `Added. ${m.email} can now sign in.`, "good"); await enter(); }
    catch (_) { say("fm-add-msg", "They could not be added.", "bad"); }
  });

  if (session) enter(); else show("fm-signin", true);
})();
