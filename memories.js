// The memory wall, in its own Memories tab since 2026-12-27 02:08Z (the owner, 2026-12-26 12:43Z: "For anyone deceased without an obituary that can be
// found ... make a function in the tab that allows people to contribute memories, stories and pictures to be used in
// the upcoming obituary. Make this a post type comment feed. Make sure the user adds their first and last name").
// Built into the public site as memories.js by tools/family_site.py; the page of everyone who has died loads it, behind a content security policy that lets it talk only to the family sign-in service.
// The rules are in the database (controller/familyaccount.memories_sql): anyone may post and a post shows at once (the
// owner, 12:51Z: "Appear right away"); the admin or a head of family can take one down; the poster's email is never
// readable here. Plain DOM, no other script, nothing kept in the browser.
(function () {
  "use strict";
  const box = document.getElementById("fm-wall");
  if (!box) return;
  const ds = box.dataset;
  const ref = ds.ref, name = ds.name, base = ds.url, key = ds.key;
  const maxpic = Number(ds.maxpic) || 5000000, maxlen = Number(ds.maxlen) || 5000, maxpics = Number(ds.maxpics) || 4;
  if (!/^[0-9A-Z]{4}-[0-9A-Z]{2,4}$/.test(ref || "") || !/^https:\/\//.test(base || "")) return;
  const DOWN = "The family service is not answering right now. Please try again in a few minutes.";

  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k in n && k !== "list") n[k] = v; else n.setAttribute(k, v === true ? "" : v);
    }
    for (const k of kids.flat(3)) if (k !== null && k !== undefined && k !== false) n.append(k);
    return n;
  }
  async function call(path, opts) {
    opts = opts || {};
    const headers = { apikey: key, ...(opts.raw ? {} : { "Content-Type": "application/json" }), ...(opts.headers || {}) };
    let r;
    try {
      r = await fetch(base + path, { method: opts.method || "GET", headers, credentials: "omit", referrerPolicy: "no-referrer",
        body: opts.raw ? opts.raw : (opts.body === undefined ? undefined : JSON.stringify(opts.body)) });
    } catch (_) { const e = new Error(DOWN); e.down = true; throw e; }
    if (opts.blob) { if (!r.ok) throw new Error(`error ${r.status}`); return r.blob(); }
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
    if (!r.ok) { const e = new Error(r.status >= 500 ? DOWN : ((data && (data.message || data.msg)) || `error ${r.status}`)); throw e; }
    return data;
  }
  const KIND = { memory: "Memory", story: "Story", picture: "Pictures" };
  const when = (t) => { const d = new Date(t); return isNaN(d) ? "" : d.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }); };

  const feed = el("div", { className: "memory-feed", role: "feed", "aria-label": `Memories of ${name}` });
  async function load() {
    feed.replaceChildren(el("p", { className: "muted" }, "Loading memories…"));
    let rows;
    try {
      rows = await call(`/rest/v1/fm_memories?select=id,first_name,last_name,relationship,kind,body,pictures,submitted_at` +
                        `&person_ref=eq.${encodeURIComponent(ref)}&status=eq.approved&order=submitted_at.desc&limit=200`);
    } catch (e) { feed.replaceChildren(el("p", { className: "muted" }, e.message)); return; }
    if (!rows || !rows.length) { feed.replaceChildren(el("p", { className: "muted" }, "No memories shared yet. Be the first.")); return; }
    feed.replaceChildren(...rows.map(post));
  }
  function post(p) {
    const pics = el("div", { className: "memory-pics" });
    for (const path of p.pictures || []) {
      if (!/^memories\/[0-9A-Z]{4}-[0-9A-Z]{2,4}\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$/.test(path)) continue;
      const img = el("img", { alt: `Picture shared by ${p.first_name} ${p.last_name}`, loading: "lazy" });
      pics.append(img);
      call(`/storage/v1/object/authenticated/fm-pictures/${path}`, { blob: true })
        .then((b) => { img.src = URL.createObjectURL(b); }).catch(() => img.remove());
    }
    const text = String(p.body || "").split(/\n{2,}/).filter((x) => x.trim()).map((x) => el("p", {}, x));
    return el("article", { className: "memory" },
      el("p", { className: "memory-who" }, el("b", {}, `${p.first_name} ${p.last_name}`),
        p.relationship ? ` · ${p.relationship}` : "", el("span", { className: "muted" }, ` · ${KIND[p.kind] || "Memory"} · ${when(p.submitted_at)}`)),
      text, pics.childNodes.length ? pics : null);
  }

  // the form: first and last name are required (the database refuses a post without them, too)
  const msg = el("p", { className: "msg", role: "status" });
  const field = (label, input, hint) => el("label", { className: "f" }, el("span", {}, label), input, hint ? el("small", { className: "muted" }, hint) : null);
  const first = el("input", { type: "text", name: "first_name", maxLength: 60, required: true, autocomplete: "given-name" });
  const last = el("input", { type: "text", name: "last_name", maxLength: 60, required: true, autocomplete: "family-name" });
  const rel = el("input", { type: "text", name: "relationship", maxLength: 120, placeholder: "Grandson, friend, neighbour…" });
  const kind = el("select", { name: "kind" }, el("option", { value: "memory" }, "A memory"), el("option", { value: "story" }, "A story"),
    el("option", { value: "picture" }, "Pictures"));
  const body = el("textarea", { name: "body", rows: 5, maxLength: maxlen });
  const files = el("input", { type: "file", name: "pictures", accept: "image/jpeg,image/png,image/webp", multiple: true });
  const send = el("button", { type: "submit" }, "Post");
  const form = el("form", { className: "memory-form", autocomplete: "off" },
    el("div", { className: "memory-names" }, field("First name", first), field("Last name", last)),
    field("How you knew them (optional)", rel), field("This is", kind), field("Your memory or story", body),
    field(`Pictures (optional, up to ${maxpics})`, files, "JPG, PNG or WEBP, up to 5 MB each."),
    el("p", { className: "muted" }, "Your post appears here right away, with your first and last name."),
    el("p", {}, send), msg);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fn = first.value.trim(), ln = last.value.trim(), text = body.value.trim();
    if (!fn || !ln) { msg.textContent = "Please add your first and last name."; msg.className = "msg bad"; (fn ? last : first).focus(); return; }
    const chosen = [...files.files];
    if (!text && !chosen.length) { msg.textContent = "Write a memory or story, or add a picture."; msg.className = "msg bad"; return; }
    if (chosen.length > maxpics) { msg.textContent = `Up to ${maxpics} pictures with one post.`; msg.className = "msg bad"; return; }
    const pictures = [];
    for (const f of chosen) {
      const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[f.type];
      if (!ext) { msg.textContent = `${f.name} is not a picture this page can take. Use a JPG, PNG or WEBP (a HEIC photo needs saving as JPG first).`; msg.className = "msg bad"; return; }
      if (f.size > maxpic) { msg.textContent = `${f.name} is too big. Each picture can be up to 5 MB.`; msg.className = "msg bad"; return; }
      pictures.push({ file: f, path: `memories/${ref}/${crypto.randomUUID()}.${ext}` });
    }
    send.disabled = true; msg.className = "msg"; msg.textContent = "Sending…";
    try {
      await call("/rest/v1/fm_memories", { method: "POST", headers: { Prefer: "return=minimal" },
        body: [{ person_ref: ref, first_name: fn, last_name: ln, relationship: rel.value.trim(), kind: kind.value,
                 body: text, pictures: pictures.map((p) => p.path) }] });
      for (const p of pictures) {
        await call(`/storage/v1/object/fm-pictures/${p.path}`, { method: "POST", raw: p.file, headers: { "Content-Type": p.file.type } });
      }
      form.reset();
      msg.className = "msg good";
      msg.textContent = "Thank you. Your post is up.";
      load();
    } catch (x) {
      msg.className = "msg bad";
      msg.textContent = x.down ? DOWN : `Your post was not sent: ${x.message || "please try again later"}.`;
    } finally { send.disabled = false; }
  });

  box.replaceChildren(feed, el("h3", {}, "Share a memory"), form);
  load();
})();
