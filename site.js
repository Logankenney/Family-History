// The Family Map site's own small script, on every page (tools/family_site.py). It keeps the reader's display choices
// (text size, light or dark) in their browser, runs "Find a relative", opens the tab an address names, and filters the
// lists. The pages work without it. It loads nothing but the site's own find.json, sends nothing anywhere, and never
// writes HTML: text nodes only.
"use strict";
(() => {
  const root = document.documentElement, KEY = "fm-display";
  root.classList.add("js");
  // an account page inside the sign-in pop-up leaves out the bar the page around it already has
  try { if (window.top !== window.self) root.classList.add("framed"); } catch (_) { root.classList.add("framed"); }
  let look = { theme: "auto", text: "normal" };
  try { look = { ...look, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch (_) { /* a private window */ }
  const night = window.matchMedia("(prefers-color-scheme: dark)");
  function apply() {
    root.dataset.theme = look.theme === "dark" || (look.theme === "auto" && night.matches) ? "dark" : "light";
    root.dataset.text = look.text;
  }
  apply();
  night.addEventListener("change", apply);
  window.addEventListener("storage", (e) => { if (e.key === KEY) { try { look = { ...look, ...JSON.parse(e.newValue || "{}") }; apply(); } catch (_) { /* not ours */ } } });

  const el = (tag, props, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else if (k in n) n[k] = v; else n.setAttribute(k, v === true ? "" : v);
    }
    n.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
    return n;
  };
  // "Jérôme" and "jerome" are the same to someone typing a name
  const plain = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 ]/g, "").toLowerCase();

  function display(box) {
    const panel = el("div", { className: "display-panel", hidden: true });
    const btn = el("button", { type: "button", "aria-expanded": "false", title: "Text size and colors", onclick: () => open(panel.hidden) }, "Aa", el("span", { className: "long" }, " Display"));
    function open(on) { panel.hidden = !on; btn.setAttribute("aria-expanded", String(on)); }
    const group = (title, key, choices) => {
      const all = choices.map(([v, t]) => el("button", { type: "button", "aria-pressed": String(look[key] === v), onclick: (e) => {
        look[key] = v; apply();
        try { localStorage.setItem(KEY, JSON.stringify(look)); } catch (_) { /* kept for this page only */ }
        for (const b of all) b.setAttribute("aria-pressed", String(b === e.currentTarget));
      } }, t));
      return el("fieldset", {}, el("legend", {}, title), el("div", { className: "pick" }, all));
    };
    panel.append(group("Text size", "text", [["normal", "Normal"], ["large", "Large"], ["largest", "Largest"]]),
      group("Colors", "theme", [["auto", "Automatic"], ["light", "Light"], ["dark", "Dark"]]));
    document.addEventListener("click", (e) => { if (!box.contains(e.target)) open(false); });
    box.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) { open(false); btn.focus(); } });
    box.append(btn, panel);
    box.hidden = false;
  }

  // find a relative, from any page: the "Find a relative" button, or the / key
  let finder = null, everyone = null;
  function find(site) {
    if (!finder) {
      const input = el("input", { type: "search", placeholder: "Type a name", "aria-label": "Find a relative", autocomplete: "off", role: "combobox", "aria-expanded": "true", "aria-controls": "fm-find-list" });
      const list = el("ul", { id: "fm-find-list", role: "listbox" }), note = el("p", { className: "muted", role: "status" });
      finder = el("dialog", { className: "find", "aria-label": "Find a relative" },
        el("div", { className: "find-top" }, input, el("button", { type: "button", onclick: () => finder.close() }, "Close")), note, list);
      let on = 0;
      const mark = () => [...list.children].forEach((li, i) => { li.classList.toggle("on", i === on); li.setAttribute("aria-selected", String(i === on)); if (i === on) li.scrollIntoView({ block: "nearest" }); });
      const draw = () => {
        if (!everyone) return;
        const words = plain(input.value).split(/\s+/).filter(Boolean);
        const score = (p) => { const names = p.key.split(" "); return words.every((w) => p.key.includes(w)) ? words.filter((w) => names.some((n) => n.startsWith(w))).length + 1 : 0; };
        const hits = words.length ? everyone.map((p) => [score(p), p]).filter(([s]) => s).sort((a, b) => b[0] - a[0] || (b[1].page ? 1 : 0) - (a[1].page ? 1 : 0)).map(([, p]) => p) : everyone.filter((p) => p.line);
        note.textContent = words.length ? (hits.length ? `${hits.length} ${hits.length === 1 ? "relative" : "relatives"}` : "No one by that name. Try only a first name or a last name.") : "The direct line";
        on = 0;
        list.replaceChildren(...hits.slice(0, 40).map((p) => el("li", { role: "option" },
          el("a", { className: "who-link", href: site + (p.page || p.tree) }, el("b", {}, p.name), el("span", {}, [p.years, p.maps].filter(Boolean).join(", "))),
          p.page ? el("a", { href: site + p.tree, title: `Show ${p.name} in the tree` }, "In the tree") : null)));
        mark();
      };
      input.addEventListener("input", draw);
      input.addEventListener("keydown", (e) => {
        const n = list.children.length;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (n) { on = (on + (e.key === "ArrowDown" ? 1 : n - 1)) % n; mark(); } }
        else if (e.key === "Enter" && list.children[on]) { e.preventDefault(); list.children[on].querySelector("a").click(); }
      });
      finder.addEventListener("click", (e) => { if (e.target === finder || e.target.closest("a")) finder.close(); });
      document.body.append(finder);
      note.textContent = "Loading names…";
      fetch(`${site}find.json`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
        .then((rows) => { everyone = rows.map((p) => ({ ...p, key: plain(`${p.name} ${p.also || ""} ${p.years}`) })); draw(); })
        .catch(() => { note.textContent = "The list of names did not load. Check your connection, then close this and try again."; finder.addEventListener("close", () => { finder.remove(); finder = null; }, { once: true }); });
    }
    finder.showModal();
    const i = finder.querySelector("input"); i.focus(); i.select();
  }

  // the address of a person's page can name a tab (#pictures): open it, and keep the address in step
  function tabs() {
    const main = [...document.querySelectorAll('.tabs.main > input[name="tab"]')];
    if (!main.length) return;
    const show = () => { const t = document.getElementById(`t-${location.hash.slice(1)}`); if (t && main.includes(t)) t.checked = true; };
    for (const t of main) t.addEventListener("change", () => history.replaceState(null, "", t === main[0] ? location.pathname : `#${t.id.slice(2)}`));
    window.addEventListener("hashchange", show);
    show();
  }

  function actions() {
    for (const b of document.querySelectorAll("[data-do=print]")) { b.hidden = false; b.addEventListener("click", () => window.print()); }
    for (const b of document.querySelectorAll("[data-do=share]")) {
      b.hidden = false;
      const label = b.textContent;
      b.addEventListener("click", async () => {
        const url = location.href.split("#")[0];
        try {
          if (navigator.share) await navigator.share({ title: document.title, url });
          else { await navigator.clipboard.writeText(url); b.textContent = "Link copied"; setTimeout(() => { b.textContent = label; }, 2500); }
        } catch (e) { if (e.name !== "AbortError") { b.textContent = "Copy the address at the top of your browser"; } }
      });
    }
  }

  // a list with a search box and buttons ([data-list]): each row carries data-key (its words) and data-tags
  function lists() {
    for (const box of document.querySelectorAll("[data-list]")) {
      const tools = document.querySelector(`[data-for="${box.id}"]`);
      if (!tools) continue;
      const q = tools.querySelector("input[type=search]"), rows = [...box.querySelectorAll("[data-key]")];
      const buttons = [...tools.querySelectorAll("button[data-tag]")], sort = tools.querySelector("select[data-sort]");
      const none = el("p", { className: "none-here", hidden: true }, "Nothing matches. Clear the search, or choose another button.");
      box.after(none);
      let tag = "";
      const draw = () => {
        const words = plain(q ? q.value : "").split(/\s+/).filter(Boolean);
        let shown = 0;
        for (const r of rows) {
          const yes = (!tag || (r.dataset.tags || "").split(" ").includes(tag)) && words.every((w) => plain(r.dataset.key).includes(w));
          r.hidden = !yes; shown += yes ? 1 : 0;
        }
        for (const g of box.querySelectorAll("[data-group]")) g.hidden = ![...g.querySelectorAll("[data-key]")].some((r) => !r.hidden);
        none.hidden = shown > 0;
        const count = tools.querySelector("[data-count]");
        if (count) count.textContent = `${shown} of ${rows.length}`;
      };
      if (q) q.addEventListener("input", draw);
      for (const b of buttons) b.addEventListener("click", () => { tag = b.dataset.tag; for (const x of buttons) x.setAttribute("aria-pressed", String(x === b)); draw(); });
      if (sort) sort.addEventListener("change", () => {
        const k = sort.value;
        box.append(...rows.slice().sort((a, b) => k === "born" ? (Number(a.dataset.born) || 9999) - (Number(b.dataset.born) || 9999) : a.dataset.last.localeCompare(b.dataset.last)));
      });
      tools.hidden = false;
      draw();
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const bar = document.querySelector(".topbar");
    if (bar) {
      const site = bar.dataset.site;
      const menu = bar.querySelector(".bar-menu");
      if (menu) menu.addEventListener("click", () => menu.setAttribute("aria-expanded", String(bar.classList.toggle("open"))));
      const f = bar.querySelector(".fm-find");
      if (f) {
        f.hidden = false; f.addEventListener("click", () => find(site));
        document.addEventListener("keydown", (e) => { if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !document.querySelector("dialog[open]")) { e.preventDefault(); find(site); } });
      }
      const d = bar.querySelector(".display");
      if (d) display(d);
    }
    tabs(); actions(); lists();
  });
})();
