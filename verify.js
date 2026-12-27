// "Verify this information", the small button at the bottom of each person's page (the owner, 2026-12-27 02:26Z: "add a
// small button on the bottom to verify information and make that show verified if info it confirmed").
// A relative says the page is right, or what is wrong, with their name; it waits until the admin or a head of family
// confirms it on the sign-in page. Then the page shows Verified. The confirmation belongs to the exact information that
// was checked (data-hash): when the page's facts change, it asks to be checked again. The rules are in the database
// (controller/familyaccount.verify_sql), which never gives this page a name or an email. When the admin or a head is
// signed in in this tab, their own word confirms the page at once.
(function () {
  "use strict";
  const box = document.getElementById("fm-verify");
  if (!box) return;
  const { ref, hash, url: base, key } = box.dataset;
  if (!/^[0-9A-Z]{4}-[0-9A-Z]{2,4}$/.test(ref || "") || !/^[0-9a-f]{16}$/.test(hash || "") || !/^https:\/\//.test(base || "")) return;
  const el = (tag, props, ...kids) => { const n = document.createElement(tag); Object.assign(n, props || {}); n.append(...kids.filter(Boolean)); return n; };
  function token() {
    try { const s = JSON.parse(sessionStorage.getItem("fm-acct-session") || "null"); return s && s.token && s.expires > Date.now() + 5000 ? s.token : null; } catch (_) { return null; }
  }
  async function rpc(name, body) {
    const t = token(), headers = { apikey: key, "Content-Type": "application/json" };
    if (t) headers.Authorization = `Bearer ${t}`;
    const r = await fetch(`${base}/rest/v1/rpc/${name}`, { method: "POST", headers, credentials: "omit", referrerPolicy: "no-referrer", body: JSON.stringify(body) });
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
    if (!r.ok) throw new Error(r.status < 500 && data && data.message ? data.message : "the family service is not answering");
    return data;
  }
  const state = el("p", { className: "verify-state", role: "status" });
  const open = el("button", { type: "button", className: "btn", textContent: "Verify this information" });
  const day = (t) => new Date(t).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  function verified(on) {
    box.classList.add("ok");
    state.replaceChildren(el("b", { textContent: "Verified" }), ` The family confirmed this information on ${day(on)}.`);
    open.textContent = "Something is wrong";
  }
  async function load() {
    try {
      const got = await rpc("fm_verified", { ref });
      if (got && got.page_hash === hash) verified(got.confirmed_on);
      else state.textContent = got ? "This page has changed since the family last confirmed it." : "This information has not been verified yet.";
      open.hidden = false;
    } catch (_) { state.textContent = ""; open.hidden = true; }         // the service is away, or not set up yet
  }
  const said = el("p", { className: "msg", role: "status" });
  const text = (name, label, max, required, auto) => el("label", { className: "f" }, el("span", { textContent: label }), el("input", { type: "text", name, maxLength: max, required, autocomplete: auto || "off" }));
  const radio = (value, label) => { const i = el("input", { type: "radio", name: "verdict", value, required: true }); return el("label", { className: "tick" }, i, ` ${label}`); };
  const note = el("label", { className: "f" }, el("span", { textContent: "How do you know, or what should change?" }), el("textarea", { name: "note", rows: 3, maxLength: 2000 }));
  const send = el("button", { type: "submit", className: "btn main", textContent: "Send" });
  const form = el("form", { hidden: true, autocomplete: "off" }, radio("correct", "Everything on this page is right"), radio("problem", "Something is wrong or missing"),
    text("from_name", "Your first and last name", 120, true, "name"), text("relationship", "How you are related (optional)", 120, false), note,
    el("div", { className: "acts" }, send, el("button", { type: "button", className: "btn", textContent: "Cancel", onclick: () => { form.hidden = true; open.hidden = false; open.focus(); } })), said);
  open.addEventListener("click", () => { form.hidden = false; open.hidden = true; said.textContent = ""; form.querySelector("input").focus(); });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = form.elements, verdict = f.verdict.value, words = f.note.value.trim();
    if (f.from_name.value.trim().split(/\s+/).length < 2) { said.className = "msg bad"; said.textContent = "Please give your first and last name."; f.from_name.focus(); return; }
    if (verdict === "problem" && !words) { said.className = "msg bad"; said.textContent = "Please say what should change."; f.note.focus(); return; }
    send.disabled = true; said.className = "msg"; said.textContent = "Sending…";
    try {
      const status = await rpc("fm_verify_send", { ref, page_hash: hash, verdict, from_name: f.from_name.value.trim(), relationship: f.relationship.value.trim(), note: words });
      form.reset(); form.hidden = true; said.textContent = "";
      if (status === "confirmed") verified(new Date().toISOString());
      else state.textContent = verdict === "correct" ? "Thank you. This page will show Verified once the family admin or a head of family confirms it." : "Thank you. The family admin will look at what you wrote.";
      if (status === "confirmed") open.hidden = false;
    } catch (x) { said.className = "msg bad"; said.textContent = `It was not sent: ${x.message}. Please try again in a few minutes.`; }
    finally { send.disabled = false; }
  });
  open.hidden = true;
  box.replaceChildren(state, open, form);
  // from "Can you help?": the address asks for the form itself
  load().then(() => { if (location.hash === "#fm-verify" && !open.hidden) { open.click(); box.scrollIntoView({ block: "center" }); } });
})();
