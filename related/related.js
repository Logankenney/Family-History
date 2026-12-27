// Family Map: how two people are related, worked out in the browser.
//
// The owner, 2026-12-27 02:18Z, asked for add-on features on the family site; this is the "How are we related?" page's
// arithmetic (tools/family_pages.py builds the page). Like family-tree.js it holds no names and reads only what it is
// handed: people [{id, sex, parents, spouses, children}]. tests/test_family_explore.py runs it with node.
//
//   FamilyKin.relate(people, a, b) -> {
//     kind: "same" | "blood" | "marriage" | "far" | "none",
//     word: what a is to b ("great-uncle", "second cousin once removed", "father-in-law"), null when there is no word,
//     via:  for "marriage" with no word of its own, {who: the husband or wife between them, word, of: "a" | "b"},
//     common: the ancestors they share (blood only),
//     path: [{id, step}] from a to b, step being what that person is to the one before ("parent", "child", "spouse") }
"use strict";
(function (root) {
  const ORD = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
  const TIMES = ["", "once", "twice", "three times", "four times", "five times", "six times", "seven times", "eight times"];
  const WORD = { child: ["son", "daughter", "child"], parent: ["father", "mother", "parent"], sibling: ["brother", "sister", "sibling"],
    grandchild: ["grandson", "granddaughter", "grandchild"], grandparent: ["grandfather", "grandmother", "grandparent"],
    aunt: ["uncle", "aunt", "aunt or uncle"], niece: ["nephew", "niece", "niece or nephew"], spouse: ["husband or partner", "wife or partner", "spouse or partner"] };
  const say = (k, sex) => WORD[k][sex === "M" ? 0 : sex === "F" ? 1 : 2];
  const great = (n, w) => "great-".repeat(Math.max(0, n)) + w;

  function relate(list, a, b) {
    const by = {};
    for (const p of list) by[p.id] = p;
    if (!by[a] || !by[b]) return { kind: "none", word: null, path: [], common: [] };
    if (a === b) return { kind: "same", word: null, path: [{ id: a, step: null }], common: [] };

    // every ancestor of a person with how many generations up, and the child each was reached through
    const up = (id) => {
      const at = new Map([[id, { d: 0, from: null }]]);
      let row = [id];
      while (row.length) {
        const next = [];
        for (const i of row) for (const p of by[i].parents) if (by[p] && !at.has(p)) { at.set(p, { d: at.get(i).d + 1, from: i }); next.push(p); }
        row = next;
      }
      return at;
    };
    const blood = (x, y) => {
      const ux = up(x), uy = up(y);
      let best = null, common = [];
      for (const [i, e] of ux) {
        if (!uy.has(i)) continue;
        const s = e.d + uy.get(i).d;
        if (best === null || s < best) { best = s; common = [i]; } else if (s === best) common.push(i);
      }
      if (best === null) return null;
      const da = ux.get(common[0]).d, db = uy.get(common[0]).d, sex = by[x].sex;   // x is da below, y is db below
      common = common.filter((i) => ux.get(i).d === da);
      const path = [];
      let at = x;
      const chainY = [];
      for (let i = common[0]; i !== y; i = uy.get(i).from) chainY.push(uy.get(i).from);
      const chainX = [];
      for (let i = common[0]; i !== null; i = ux.get(i).from) chainX.unshift(i);
      for (const i of chainX) { path.push({ id: i, step: i === x ? null : "parent" }); at = i; }
      for (const i of chainY) path.push({ id: i, step: "child" });
      void at;
      let word;
      if (da === 0) word = db === 1 ? say("parent", sex) : great(db - 2, say("grandparent", sex));
      else if (db === 0) word = da === 1 ? say("child", sex) : great(da - 2, say("grandchild", sex));
      else if (da === 1 && db === 1) {
        // half: both have two parents on the chart and share only one of them
        const half = common.length === 1 && by[x].parents.length === 2 && by[y].parents.length === 2;
        word = (half ? "half-" : "") + say("sibling", sex);
      } else if (da === 1) word = great(db - 2, say("aunt", sex));
      else if (db === 1) word = great(da - 2, say("niece", sex));
      else {
        const n = Math.min(da, db) - 1, gap = Math.abs(da - db);
        word = `${ORD[n] || `${n}th`} cousin${gap ? ` ${TIMES[gap] || `${gap} times`} removed` : ""}`;
      }
      return { kind: "blood", word, common, path };
    };

    const direct = blood(a, b);
    if (direct) return direct;
    const sexA = by[a].sex;
    if (by[a].spouses.includes(b)) return { kind: "marriage", word: say("spouse", sexA), common: [], path: [{ id: a, step: null }, { id: b, step: "spouse" }] };

    // one marriage between them: a married into b's family, or b into a's. The closest one wins.
    let best = null;
    const keep = (r) => { if (!best || r.path.length < best.path.length) best = r; };
    for (const s of by[a].spouses) {
      const k = by[s] && blood(s, b);
      if (!k) continue;
      const up1 = k.word, close = /^(half-)?(brother|sister|sibling)$/.test(up1) ? say("sibling", sexA) + "-in-law"
        : /^(son|daughter|child)$/.test(up1) ? say("child", sexA) + "-in-law"
        : /^(great-)*(uncle|aunt|aunt or uncle)$/.test(up1) ? up1.replace(/(uncle|aunt or uncle|aunt)$/, say("aunt", sexA)) + " by marriage" : null;
      keep({ kind: "marriage", word: close, via: { who: s, word: k.word, of: "a" }, common: [],
        path: [{ id: a, step: null }, { ...k.path[0], step: "spouse" }, ...k.path.slice(1)] });
    }
    for (const s of by[b].spouses) {
      const k = by[s] && blood(a, s);
      if (!k) continue;
      const close = /^(half-)?(brother|sister|sibling)$/.test(k.word) ? say("sibling", sexA) + "-in-law"
        : /^(father|mother|parent)$/.test(k.word) ? say("parent", sexA) + "-in-law" : null;
      keep({ kind: "marriage", word: close, via: { who: s, word: k.word, of: "b" }, common: [], path: [...k.path, { id: b, step: "spouse" }] });
    }
    if (best) return best;

    // further apart than one marriage: the shortest way through the family
    const back = new Map([[a, null]]);
    let row = [a];
    while (row.length && !back.has(b)) {
      const next = [];
      for (const i of row) for (const [step, ids] of [["parent", by[i].parents], ["child", by[i].children], ["spouse", by[i].spouses]])
        for (const j of ids) if (by[j] && !back.has(j)) { back.set(j, { from: i, step }); next.push(j); }
      row = next;
    }
    if (!back.has(b)) return { kind: "none", word: null, path: [], common: [] };
    const path = [];
    for (let i = b; i !== null; i = back.get(i) && back.get(i).from) { path.unshift({ id: i, step: back.get(i) ? back.get(i).step : null }); if (i === a) break; }
    return { kind: "far", word: null, common: [], path };
  }
  const api = { relate, say };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.FamilyKin = api;
})(typeof window !== "undefined" ? window : globalThis);
// "How are we related?" (tools/family_pages.py related; after controller/static/family-kin.js): two relatives in, what
// they are to each other and the way between them out. The people are in the page's data-kin attribute; a living relative
// is known there by a token, never an id. Nothing is sent anywhere.
"use strict";
(() => {
  const box = document.getElementById("fm-kin");
  if (!box || !window.FamilyKin) return;
  const data = JSON.parse(box.dataset.kin), by = new Map(data.map((p) => [p.id, p]));
  const a = document.getElementById("fm-kin-a"), b = document.getElementById("fm-kin-b"), out = document.getElementById("fm-kin-out");
  const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids.filter((k) => k !== null)); return n; };
  const name = (id) => by.get(id).name, link = (id) => { const p = by.get(id); if (!p.page) return el("b", "", p.name); const l = el("a", "", p.name); l.href = `../${p.page}`; return l; };
  const s = (n) => `${n}${/s$/.test(n) ? "’" : "’s"}`;
  const and = (xs) => xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
  function answer() {
    out.replaceChildren();
    if (!by.has(a.value) || !by.has(b.value)) return;
    const x = a.value, y = b.value;
    const r = window.FamilyKin.relate(data, x, y);
    let title, more = "";
    if (r.kind === "same") { title = `That is ${name(x)} twice.`; more = "Choose two different relatives."; }
    else if (r.kind === "none") { title = `We cannot connect ${name(x)} and ${name(y)} yet.`; more = "Our family trees do not show a link between them."; }
    else if (r.word) title = `${name(x)} is ${s(name(y))} ${r.word}.`;
    else if (r.via && r.via.of === "a") title = `${name(x)} is the ${window.FamilyKin.say("spouse", by.get(x).sex)} of ${name(r.via.who)}, who is ${s(name(y))} ${r.via.word}.`;
    else if (r.via) title = `${name(x)} is the ${r.via.word} of ${name(r.via.who)}, ${s(name(y))} ${window.FamilyKin.say("spouse", by.get(r.via.who).sex)}.`;
    else { title = `${name(x)} and ${name(y)} are connected through marriage.`; more = "They do not share an ancestor on our trees. This is the shortest way between them."; }
    if (r.kind === "blood" && !r.common.includes(x) && !r.common.includes(y)) more = `They both descend from ${and(r.common.map(name))}.`;
    out.append(el("h2", "", title));
    if (more) out.append(el("p", "", more));
    if (r.path.length > 1) {
      const top = new Set(r.common);
      out.append(el("ol", "way", ...r.path.map((p, i) => el("li", i === 0 || i === r.path.length - 1 ? "end" : top.has(p.id) ? "top" : "", link(p.id),
        i ? el("span", "", `${window.FamilyKin.say(p.step, by.get(p.id).sex)} of ${name(r.path[i - 1].id)}`) : null))));
    }
    history.replaceState(null, "", `#a=${by.get(x).ref || x}&b=${by.get(y).ref || y}`);
  }
  const start = new URLSearchParams(location.hash.slice(1));
  const pick = (v) => { const p = data.find((q) => q.id === v || (q.ref && q.ref === v)); return p && p.name !== "Living" ? p.id : ""; };
  a.value = pick(start.get("a")) || a.value; b.value = pick(start.get("b")) || b.value;
  a.addEventListener("change", answer); b.addEventListener("change", answer);
  document.getElementById("fm-kin-swap").addEventListener("click", () => { [a.value, b.value] = [b.value, a.value]; answer(); });
  box.hidden = false;
  answer();
})();
