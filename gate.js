// Family Map Ai: the sign-in door (tools/family_site_gate.py, Mentis AL-66). The family pages are not on this website:
// after an invited member signs in, each page is read from the sign-in database (fm_site_pages, members only) and
// shown here. Pages are Jarvis's own build; scripts and outside frames are dropped all the same. Shares its session
// with the account page (account/), so signing in on either signs in both, for this tab only.
"use strict";
(() => {
  const root = document.getElementById("gate");
  if (!root) return;
  const ds = root.dataset;
  const $ = (id) => document.getElementById(id);
  const say = (text, kind) => { const m = $("gate-msg"); m.textContent = text || ""; m.className = `msg ${kind || ""}`; };
  const show = (id, on) => { const e = $(id); if (e) e.hidden = !on; };
  const store = window.sessionStorage;
  const SKEY = "fm-acct-session";             // the same key as account/account.js
  const PAGE = /^([a-z0-9-]+\/)?(index\.html|people\/[A-Z0-9-]+\.html)$/;
  const FRAMES = /^https:\/\/(maps|www)\.google\.com\/maps\?/;
  const FAKE = "https://family-map.invalid/";

  async function call(path, opts, token) {
    const headers = { "Content-Type": "application/json", apikey: ds.key, ...(opts.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const r = await fetch(ds.url + path, { method: opts.method || "GET", headers, credentials: "omit", referrerPolicy: "no-referrer",
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
    if (!r.ok) { const e = new Error((data && (data.msg || data.message)) || `error ${r.status}`); e.status = r.status; throw e; }
    return data;
  }

  // ---- session (the same shape as account.js) ---------------------------------------------------------------------
  let session = null;
  try { session = JSON.parse(store.getItem(SKEY) || "null"); } catch (_) { session = null; }
  const keep = (s) => { session = s; if (s) store.setItem(SKEY, JSON.stringify(s)); else store.removeItem(SKEY); };
  const frag = new URLSearchParams(location.hash.replace(/^#/, ""));
  if (frag.get("access_token")) {               // the emailed sign-in link came back here
    try {
      const claims = JSON.parse(atob(frag.get("access_token").split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      keep({ token: frag.get("access_token"), refresh: frag.get("refresh_token") || "", email: String(claims.email || "").toLowerCase(),
             expires: Date.now() + Number(frag.get("expires_in") || 3600) * 1000 });
    } catch (_) { keep(null); }
    history.replaceState(null, "", location.pathname + location.search);
  } else if (frag.get("error_description")) {
    history.replaceState(null, "", location.pathname + location.search);
    say("That sign-in link did not work. It may have expired: ask for a new one.", "bad");
  }
  async function fresh() {
    if (!session) throw new Error("signed out");
    if (session.expires - Date.now() < 60000) {
      const d = await call("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: session.refresh } });
      keep({ ...session, token: d.access_token, refresh: d.refresh_token, expires: Date.now() + (d.expires_in || 3600) * 1000 });
    }
    return session;
  }

  // ---- sign in ----------------------------------------------------------------------------------------------------
  const emailForm = $("gate-email-form"), codeForm = $("gate-code-form");
  emailForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!emailForm.reportValidity()) return;
    const email = emailForm.elements.email.value.trim().toLowerCase();
    say("Sending…");
    // create_user: the database lets in only emails that have been invited; the answer is the same either way
    try { await call("/auth/v1/otp", { method: "POST", body: { email, create_user: true } }); } catch (_) { /* same answer */ }
    codeForm.elements.email.value = email;
    show("gate-code-form", true);
    say("If this email has been invited, a sign-in email is on its way. Click its link, or type its code below. Check the spam folder too.", "good");
  });
  codeForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = codeForm.elements.email.value, code = codeForm.elements.code.value.replace(/\s+/g, "");
    if (!/^[0-9]{6,10}$/.test(code)) { say("The code is the number in the email.", "bad"); return; }
    say("Checking…");
    try {
      const d = await call("/auth/v1/verify", { method: "POST", body: { type: "email", email, token: code } });
      keep({ token: d.access_token, refresh: d.refresh_token, expires: Date.now() + (d.expires_in || 3600) * 1000, email });
      codeForm.reset(); say("");
      await route();
    } catch (_) { say("That code did not work. It may have expired: ask for a new one.", "bad"); }
  });
  $("gate-out").addEventListener("click", async () => {
    if (session) await call("/auth/v1/logout", { method: "POST" }, session.token).catch(() => null);
    keep(null); location.hash = ""; location.reload();
  });

  // ---- pages ------------------------------------------------------------------------------------------------------
  const wanted = () => {
    const h = location.hash.startsWith("#/") ? decodeURIComponent(location.hash.slice(2)) : "index.html";
    return PAGE.test(h) ? h : "index.html";
  };
  function signedOut(text, kind) {
    document.body.classList.remove("gate-open");
    show("gate-signin", true); show("gate-who", false); show("gate-page", false);
    document.title = `${ds.title} · Sign in`;
    if (text) say(text, kind);
  }
  function link(a, path) {
    const href = a.getAttribute("href") || "";
    if (href === "#family-sign-in" || href === "#add-yourself") {      // the pop-ups the pages carry: open the page itself
      a.setAttribute("href", href === "#add-yourself" ? "sign/" : "account/"); return;
    }
    if (href.startsWith("#")) return;
    let u;
    try { u = new URL(href, FAKE + path); } catch (_) { a.removeAttribute("href"); return; }
    if (u.origin + "/" === FAKE) {
      const p = u.pathname.slice(1);
      if (PAGE.test(p)) a.setAttribute("href", `#/${p}`);
      else if (/^(account|sign)\//.test(p)) a.setAttribute("href", p);
      else a.removeAttribute("href");
    } else if (u.protocol === "https:" || u.protocol === "http:") {
      a.target = "_blank"; a.rel = "noopener noreferrer";
    } else a.removeAttribute("href");
  }
  function render(html, path) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll("script, link, meta, base, object, embed, form, .pop, a.fm-add, a.fm-profile-btn").forEach((n) => n.remove());
    doc.querySelectorAll("iframe").forEach((f) => { if (!FRAMES.test(f.getAttribute("src") || "")) f.remove(); });
    doc.querySelectorAll("*").forEach((n) => { for (const at of [...n.attributes]) if (/^on/i.test(at.name)) n.removeAttribute(at.name); });
    doc.querySelectorAll("a[href]").forEach((a) => link(a, path));
    const box = $("gate-page");
    box.replaceChildren(...[...doc.body.childNodes].map((n) => document.adoptNode(n)));
    document.title = `${doc.title || ds.title} · ${ds.title}`;
    show("gate-signin", false); show("gate-page", true); show("gate-who", true);
    document.body.classList.add("gate-open");
    $("gate-as").textContent = session.email;
    window.scrollTo(0, 0);
    const snap = box.querySelector(".snap");                             // centre a wide tree on its first person
    if (snap && snap.scrollIntoView) snap.scrollIntoView({ block: "nearest", inline: "center" });
  }
  async function route() {
    if (!session) { signedOut(); return; }
    const path = wanted();
    let rows;
    try {
      const s = await fresh();
      rows = await call(`/rest/v1/fm_site_pages?select=html&path=eq.${encodeURIComponent(path)}`, {}, s.token);
    } catch (e) {
      keep(null);
      signedOut(e.status === 401 ? "You were signed out. Sign in again." : "Family Map Ai could not be reached. Try again in a minute.", "bad");
      return;
    }
    if (rows && rows.length) { say(""); render(rows[0].html, path); return; }
    if (path !== "index.html") { location.hash = "#/index.html"; return; }
    try {    // not in the Kelly tree: open the first tree this member is in
      const mine = await call("/rest/v1/fm_site_pages?select=path&path=like.*index.html&order=path", {}, session.token);
      if (mine && mine.length) { location.hash = `#/${mine[0].path}`; return; }
    } catch (_) { /* fall through */ }
    show("gate-signin", false); show("gate-who", true); show("gate-page", false);
    $("gate-as").textContent = session.email;
    say("This email has not been invited to Family Map Ai yet. Ask the family member who invited you.", "bad");
  }
  window.addEventListener("hashchange", () => { if (location.hash.startsWith("#/") || location.hash === "") route(); });
  route();
})();
