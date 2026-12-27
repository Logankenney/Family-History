// Family Map: where each person sits in the drawn tree, worked out in the browser.
//
// The owner, 2026-12-15 13:03Z: "make the map less spread out, condense it and expand it intellgiently ... start by only
// going through that persons direct lineage and then when clicking on braknches open them up".
//
// This is controller/familymap.py tree_layout() line for line (tests/test_family_map.py compares the two), so a click on
// a branch redraws at once with no server: the public site (tools/family_site.py copies this file there as tree.js),
// the Family Map page in Jarvis and the Windows app all draw the same shape. It holds no names and reads nothing but
// the data it is handed: {first, line: [ids], people: [{id, born, gen, parents, spouses, children}]}.
//
//   FamilyTree.layout(data, open)   open: null draws every person; a Set of ids draws the folded tree, where a couple
//                                   on the direct line shows only the child who carries the line on, any other couple
//                                   shows no children, and a couple whose id is in the Set shows all of its children.
//   -> {width, height, card: {w, h}, boxes: {id: {x, y}}, lines: [[x1, y1, x2, y2]], toggles: [{id, x, y, n, open}]}
"use strict";
(function (root) {
  const CARD_W = 128, CARD_H = 58, GAP = 10, SPOUSE_GAP = 12, VGAP = 40;
  // Python's round(): halves go to the even number
  function round(v) {
    const f = Math.floor(v), d = v - f;
    if (d < 0.5) return f;
    if (d > 0.5) return f + 1;
    return f % 2 === 0 ? f : f + 1;
  }
  const half = (n) => Math.floor(n / 2);

  function layout(data, open) {
    const rel = {};
    for (const p of data.people) rel[p.id] = p;
    const line = new Set(data.line || []);
    const taken = new Set();
    const before = (a, b) => {                       // (born or 9999, id), as Python orders the tuples
      const x = rel[a].born || 9999, y = rel[b].born || 9999;
      return x !== y ? x - y : (a < b ? -1 : a > b ? 1 : 0);
    };

    function build(pid) {
      const members = [pid].concat(rel[pid].spouses.filter((s) => !taken.has(s) && !rel[s].parents.length));
      for (const m of members) taken.add(m);
      const kids = [];
      for (const m of members) for (const c of rel[m].children) if (!taken.has(c) && !kids.includes(c)) kids.push(c);
      // a child of only one member (a half sibling) sits on that member's side
      const side = (c) => {
        const mine = members.filter((m) => rel[c].parents.includes(m));
        return members.length < 2 || mine.length !== 1 ? 1 : (mine[0] === members[0] ? 0 : 2);
      };
      kids.sort((a, b) => (side(a) - side(b)) || before(a, b));
      for (const c of kids) taken.add(c);
      const every = kids.map(build);
      const few = every.filter((k) => line.has(k.members[0]));
      const isOpen = open === null || open === undefined || open.has(pid);
      return { members, kids: isOpen ? every : few, folds: every.length - few.length, open: isOpen,
               unit: members.length * CARD_W + (members.length - 1) * SPOUSE_GAP };
    }

    const roots = [build(data.first)];
    const order = data.people.map((p, n) => [p, n]).sort((a, b) => (a[0].gen - b[0].gen) || before(a[0].id, b[0].id) || (a[1] - b[1]));
    for (const [p] of order) if (!taken.has(p.id)) roots.push(build(p.id));

    const gen = (node) => Math.max(rel[node.members[0]].gen, 1);

    function shiftFor(left, right) {
      let best = null;
      for (const [g, r] of right) {
        const l = left.get(g);
        if (!l) continue;
        const v = l[1] + GAP - r[0];
        if (best === null || v > best) best = v;
      }
      return best;
    }

    function lay(node) {
      const cont = new Map(), offs = [];
      for (const k of node.kids) {
        lay(k);
        let off = cont.size ? shiftFor(cont, k.cont) : 0;
        if (off === null) { off = -Infinity; for (const [, r] of cont) off = Math.max(off, r[1]); off += GAP; }
        if (offs.length) off = Math.max(off, offs[offs.length - 1] + CARD_W + GAP);
        offs.push(off);
        for (const [g, [lo, hi]] of k.cont) {
          const c = cont.get(g);
          if (!c) cont.set(g, [lo + off, hi + off]);
          else { c[0] = Math.min(c[0], lo + off); c[1] = Math.max(c[1], hi + off); }
        }
      }
      node.offs = offs;
      let ux = 0;
      const folded = open !== null && open !== undefined;
      if (offs.length === 1 && folded) {
        // a couple with one child in view sits squarely over that child's couple: the direct line runs straight down
        ux = offs[0] + node.kids[0].ux + node.kids[0].unit / 2 - node.unit / 2;
      } else if (offs.length) {
        const first = offs[0] + node.kids[0].cx, last = offs[offs.length - 1] + node.kids[node.kids.length - 1].cx;
        ux = (first + last) / 2 - node.unit / 2;
      }
      node.ux = ux; node.cx = ux + CARD_W / 2;
      cont.set(gen(node), [ux, ux + node.unit]);
      node.cont = cont;
    }

    const boxes = {}, lines = [], toggles = [];

    function place(node, dx) {
      const y = (gen(node) - 1) * (CARD_H + VGAP);
      const ux = node.ux + dx, ms = node.members;
      ms.forEach((m, n) => { boxes[m] = { x: round(ux + n * (CARD_W + SPOUSE_GAP)), y }; });
      for (let n = 0; n + 1 < ms.length; n++) lines.push([boxes[ms[n]].x + CARD_W, y + half(CARD_H), boxes[ms[n + 1]].x, y + half(CARD_H)]);
      if (node.folds) {
        const at = ms.length > 1 ? boxes[ms[0]].x + CARD_W + half(SPOUSE_GAP) : boxes[ms[0]].x + half(CARD_W);
        toggles.push({ id: ms[0], x: at, y: y + CARD_H, n: node.folds, open: node.open });
      }
      const cx = node.kids.map((k, n) => place(k, dx + node.offs[n]));
      const groups = new Map();     // null: the couple's children; else the one parent of a half sibling
      node.kids.forEach((k, n) => {
        const mine = ms.filter((m) => rel[k.members[0]].parents.includes(m));
        const key = ms.length > 1 && mine.length === 1 ? mine[0] : null;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push([k, cx[n]]);
      });
      let n = 0;
      for (const [who, ks] of groups) {
        let top, mid;
        if (who !== null) { top = y + CARD_H; mid = boxes[who].x + half(CARD_W); }
        else if (ms.length > 1) { top = y + half(CARD_H); mid = boxes[ms[0]].x + CARD_W + half(SPOUSE_GAP); }
        else { top = y + CARD_H; mid = boxes[ms[0]].x + half(CARD_W); }
        const bar = y + CARD_H + Math.floor(VGAP * 2 / 3) + (groups.size === 1 ? 0 : 8 * n - 4 * (groups.size - 1));
        const xs = ks.map(([, c]) => c).concat([mid]);
        lines.push([mid, top, mid, bar]);
        lines.push([Math.min(...xs), bar, Math.max(...xs), bar]);
        for (const [k, c] of ks) lines.push([c, bar, c, boxes[k.members[0]].y]);
        n += 1;
      }
      return boxes[ms[0]].x + half(CARD_W);
    }

    let left = 0;
    for (const r of roots) {
      lay(r);
      let lo = Infinity, hi = -Infinity;
      for (const [, c] of r.cont) { lo = Math.min(lo, c[0]); hi = Math.max(hi, c[1]); }
      place(r, left - lo);
      left += hi - lo + GAP * 3;
    }
    let m = Infinity, width = 0, height = 0;
    for (const b of Object.values(boxes)) m = Math.min(m, b.x);
    for (const b of Object.values(boxes)) { b.x -= m; width = Math.max(width, b.x + CARD_W); height = Math.max(height, b.y + CARD_H); }
    for (const ln of lines) { ln[0] -= m; ln[2] -= m; }
    for (const t of toggles) t.x -= m;
    return { width, height, card: { w: CARD_W, h: CARD_H }, boxes, lines, toggles };
  }

  // Which couples start open: none (the direct line only) on a tree too wide for a small window; all of them on a
  // small tree that fits as it is. The same rule as familymap.tree_start().
  const FITS = 760;
  function start(data) {
    return layout(data, null).width <= FITS ? null : new Set();
  }

  // The route: one polyline from each person on a line of descent (ids, the ancestor first) to the next, laid along the
  // tree's own lines. familymap.tree_route is the same, for the page before its script runs.
  function route(L, ids) {
    const out = [];
    for (let i = 1; i < ids.length; i += 1) {
      const p = L.boxes[ids[i - 1]], c = L.boxes[ids[i]];
      if (!p || !c) continue;
      const px = p.x + half(L.card.w), cx = c.x + half(L.card.w), foot = p.y + L.card.h;
      const into = L.lines.find(([x1, , x2, y2]) => x1 === x2 && x2 === cx && y2 === c.y);
      if (!into) continue;
      const bar = into[1];
      // the couple's line down: the upright that reaches the bar from this row, nearest to the parent
      let down = null;
      for (const l of L.lines) if (l[0] === l[2] && l[3] === bar && l[1] < bar && l[1] >= p.y && (!down || Math.abs(l[0] - px) < Math.abs(down[0] - px))) down = l;
      const x = down ? down[0] : px, inside = x >= p.x && x <= p.x + L.card.w;
      const from = inside ? [[x, foot]] : [[x < p.x ? p.x : p.x + L.card.w, down[1]], [x, down[1]]];
      out.push([...from, [x, bar], [cx, bar], [cx, c.y]].map((q) => q.join(",")).join(" "));
    }
    return out;
  }

  root.FamilyTree = { layout, start, route, FITS };
  if (typeof module !== "undefined" && module.exports) module.exports = root.FamilyTree;
})(typeof window !== "undefined" ? window : globalThis);
// ---- the public site's tree: opens folded to the direct line; the button under a couple opens their branch ----------
// (tools/family_site_files/tree.js, after controller/static/family-tree.js). The cards are already in the page, the ones in
// closed branches hidden; this only moves them, redraws the lines and remembers what is open for this visit.
(() => {
  const wrap = document.querySelector(".tree-wrap[data-tree]");
  if (!wrap || !window.FamilyTree) return;
  const data = JSON.parse(wrap.dataset.tree);
  const tree = wrap.querySelector(".tree"), inner = tree.querySelector(".tree-in"), labels = tree.querySelector(".glabels");
  const svg = inner.querySelector("svg.lines"), NS = "http://www.w3.org/2000/svg", GUT = 20;
  const cards = {};
  for (const c of inner.querySelectorAll("[data-n]")) cards[c.dataset.n] = c;
  const every = data.people.filter((p) => p.children.length).map((p) => p.id);
  const KEY = "fm-tree-open:" + location.pathname;
  let open = data.start === null ? null : new Set(data.start);
  try { const kept = JSON.parse(sessionStorage.getItem(KEY) || "0"); if (kept === null || Array.isArray(kept)) open = kept === null ? null : new Set(kept.filter((i) => cards[i])); } catch (_) { /* a private window */ }
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(open === null ? null : [...open])); } catch (_) { /* a private window */ } };
  let last = null, zoom = 1, lit = null;
  const line = new Set(data.line), by = new Map(data.people.map((p) => [p.id, p]));
  const ln = (name, points) => { const p = document.createElementNS(NS, "polyline"); if (name) p.setAttribute("class", name); p.setAttribute("points", points); return p; };
  function draw(anchor) {
    // anchor: the button just pressed, which stays where it is on the screen while the tree grows or shrinks round it
    const before = anchor && last ? last.toggles.find((t) => t.id === anchor) : null;
    const L = window.FamilyTree.layout(data, open);
    tree.style.width = `${L.width + GUT}px`; tree.style.height = `${L.height + 24}px`;
    svg.setAttribute("width", L.width); svg.setAttribute("height", L.height);
    svg.replaceChildren(...L.lines.map(([x1, y1, x2, y2]) => { const ln = document.createElementNS(NS, "line");
      ln.setAttribute("x1", x1); ln.setAttribute("y1", y1); ln.setAttribute("x2", x2); ln.setAttribute("y2", y2); return ln; }));
    for (const points of window.FamilyTree.route(L, data.line)) svg.append(ln("", points));     // the direct line, drawn as the route
    for (const [id, c] of Object.entries(cards)) {
      const at = L.boxes[id];
      c.classList.toggle("fresh", !!at && c.hidden && !!last);
      c.hidden = !at;
      if (at) { c.style.left = `${at.x}px`; c.style.top = `${at.y}px`; }
    }
    for (const old of inner.querySelectorAll(".tg")) old.remove();
    for (const t of L.toggles) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "tg"; b.dataset.t = t.id;
      b.style.left = `${t.x}px`; b.style.top = `${t.y - 3}px`;
      b.setAttribute("aria-expanded", t.open ? "true" : "false");
      const what = t.n === 1 ? "child" : "children";
      b.textContent = t.open ? "− hide" : `+ ${t.n} more`;
      b.title = t.open ? `Hide this branch (${t.n} ${what})` : `Show ${t.n} more ${what} in this family`;
      b.setAttribute("aria-label", b.title);
      b.addEventListener("click", () => {
        if (open === null) open = new Set(every);
        if (open.has(t.id)) open.delete(t.id); else open.add(t.id);
        save(); draw(t.id);
      });
      inner.append(b);
    }
    const ys = [...new Set(Object.values(L.boxes).map((b) => b.y))].sort((a, b) => a - b);
    labels.replaceChildren(...ys.map((y, n) => { const d = document.createElement("div"); d.className = "glabel"; d.style.top = `${y + 2}px`; d.textContent = `Gen ${n + 1}`; d.title = `Generation ${n + 1}`; return d; }));
    const after = anchor ? L.toggles.find((t) => t.id === anchor) : null;
    if (before && after) wrap.scrollLeft += (after.x - before.x) * zoom;
    if (after) { const b = inner.querySelector(`.tg[data-t="${anchor}"]`); if (b) b.focus({ preventScroll: true }); }
    const opened = open === null || every.every((i) => open.has(i)), folded = open !== null && open.size === 0;
    const bar = document.getElementById("fm-treebar");
    if (bar) {
      bar.hidden = false;
      document.getElementById("fm-tree-line").setAttribute("aria-pressed", folded ? "true" : "false");
      document.getElementById("fm-tree-all").setAttribute("aria-pressed", opened ? "true" : "false");
      bar.querySelector(".treehint").firstChild.textContent = (folded ? "This is the direct line, from parent to child. " : opened ? "This is the whole family tree. " : "This is the direct line, with the branches you opened. ") + "Select ";
    }
    last = L;
    trail(lit);
    return L;
  }
  function centre(L) { const top = L.boxes[data.first]; if (top) wrap.scrollLeft = Math.max(0, (GUT + top.x + L.card.w / 2) * zoom - wrap.clientWidth / 2); }

  // the way from a person back to the first ancestor, lit while a card is pointed at or focused
  function up(id) {
    const back = new Map([[id, null]]);
    let row = [id];
    while (row.length && !back.has(data.first)) {
      const next = [];
      for (const i of row) for (const a of by.get(i).parents) if (!back.has(a)) { back.set(a, i); next.push(a); }
      row = next;
    }
    if (!back.has(data.first)) return [];
    const out = [];
    for (let i = data.first; i !== null; i = back.get(i)) out.push(i);
    return out;
  }
  function trail(id) {
    for (const old of svg.querySelectorAll(".trail")) old.remove();
    lit = id;
    if (!id || line.has(id) || !last || !last.boxes[id]) return;
    const way = up(id);
    for (const points of window.FamilyTree.route(last, way.length ? way : [...new Set(by.get(id).spouses.flatMap(up))])) svg.append(ln("trail", points));
  }
  for (const [id, c] of Object.entries(cards)) {
    for (const on of ["pointerenter", "focus"]) c.addEventListener(on, () => trail(id));
    for (const off of ["pointerleave", "blur"]) c.addEventListener(off, () => trail(null));
  }

  // moving around: + and - make the tree larger or smaller, Fit shows all of it, and a mouse can drag it
  function setZoom(z) {
    const x = (wrap.scrollLeft + wrap.clientWidth / 2) / zoom;
    zoom = Math.min(1.8, Math.max(0.2, z));
    tree.style.zoom = zoom;
    wrap.scrollLeft = x * zoom - wrap.clientWidth / 2;
  }
  const zoomer = document.getElementById("fm-tree-zoom");
  if (zoomer) {
    zoomer.hidden = false;
    zoomer.addEventListener("click", (e) => {
      const z = e.target.dataset.zoom;
      if (z === "in") setZoom(zoom * 1.25); else if (z === "out") setZoom(zoom / 1.25);
      else if (z === "fit") { setZoom(Math.min(1, (wrap.clientWidth - 40) / (last.width + GUT))); wrap.scrollLeft = 0; }
    });
  }
  let drag = null, moved = false;
  wrap.classList.add("live");
  wrap.addEventListener("pointerdown", (e) => { if (e.button === 0 && e.pointerType === "mouse") { drag = { x: e.clientX, y: e.clientY, l: wrap.scrollLeft, t: window.scrollY }; moved = false; } });
  window.addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (!moved && Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 6) return;
    moved = true; wrap.classList.add("panning");
    wrap.scrollLeft = drag.l - (e.clientX - drag.x); window.scrollTo(0, drag.t - (e.clientY - drag.y));
  });
  window.addEventListener("pointerup", () => { drag = null; wrap.classList.remove("panning"); });
  wrap.addEventListener("dragstart", (e) => e.preventDefault());
  wrap.addEventListener("click", (e) => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);

  // index.html#show=n12, from "Find a relative" or a person's page: open their branch and bring their card to the middle
  function show() {
    const m = location.hash.match(/^#show=(n\d+)$/), id = m && m[1];
    if (!id || !cards[id]) return false;
    if (!last.boxes[id] && open !== null) {
      const more = new Set(open);
      let row = by.get(id).parents.length ? [id] : by.get(id).spouses.slice();
      const seen = new Set();
      while (row.length) {
        const next = [];
        for (const i of row) {
          if (seen.has(i) || line.has(i)) continue;
          seen.add(i);
          for (const a of by.get(i).parents) { more.add(a); for (const s of by.get(a).spouses) more.add(s); next.push(a); }
        }
        row = next;
      }
      open = more; draw();
      if (!last.boxes[id]) { open = new Set(every); draw(); }
      save();
    }
    const at = last.boxes[id], c = cards[id];
    if (!at) return false;
    wrap.scrollLeft = (GUT + at.x + last.card.w / 2) * zoom - wrap.clientWidth / 2;
    window.scrollTo(0, c.getBoundingClientRect().top + window.scrollY - window.innerHeight / 2);
    c.classList.remove("found"); void c.offsetWidth; c.classList.add("found");
    if (c.href) c.focus({ preventScroll: true });
    return true;
  }
  window.addEventListener("hashchange", show);
  const lineBtn = document.getElementById("fm-tree-line"), allBtn = document.getElementById("fm-tree-all");
  if (lineBtn) lineBtn.addEventListener("click", () => { open = new Set(); save(); centre(draw()); });
  if (allBtn) allBtn.addEventListener("click", () => { open = new Set(every); save(); centre(draw()); });
  centre(draw());
  show();
})();
