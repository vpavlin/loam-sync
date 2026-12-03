// pace.test.mjs — Pacer golden vector (shared with pace.cpp), addressed replies, and the
// message count of an idle and a joining room. Needs dist (npm run build).
import assert from "node:assert";
import fs from "node:fs";
import { Pacer, Recent, buildInitial, respond, isRoot } from "../dist/index.js";

const file = new URL("./golden/pace.json", import.meta.url);
const v = JSON.parse(fs.readFileSync(file));
let r = 0;
const p = new Pacer({}, () => v.rnd[r++ % v.rnd.length]);
const got = [];
for (const [op, a, b, c] of v.ops) {
  if (op === "reset") p.reset(a);
  else if (op === "changed") p.changed(a);
  else if (op === "same") p.heardSame();
  else if (op === "diff") p.heardDifferent({ v: 2, t: "fp", from: b, bounds: [], fps: c }, a);
  else got.push(p.due(a, op === "dueEmpty"));
}
if (process.argv[2] === "--write") {
  const s = fs.readFileSync(file, "utf8").replace(/"expect": \[[^\]]*\]/, `"expect": ${JSON.stringify(got)}`);
  fs.writeFileSync(file, s);
} else assert.deepEqual(got, v.expect);
console.log(`pacer golden vector: ${got.length} due() results`);

const ev = (id) => ({ v: 1, id, type: "t", hlc: { wall: 1, ctr: 0, dev: "d" }, dev: "d", payload: {} });
const evs = (n) => Array.from({ length: n }, (_, i) => ev("e" + String(i).padStart(4, "0")));

// Malformed frames are ignored, not thrown on.
for (const bad of [null, 3, "x", [1], { t: "fp" }, { t: "fp", fps: ["x", "y"], bounds: [] }, { t: "need", ids: "abc" }, { t: "ids", ids: [], to: 4 }])
  assert.deepEqual(respond(evs(3), bad, "B"), { replies: [], serve: [] });

// A room of peers on one broadcast topic; returns messages published per peer.
function room({ sets, seconds, tick = 5, join = [] , addressed = true, pacer = true }) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const peers = sets.map((s, i) => ({ me: "p" + i, log: new Map(s.map((e) => [e.id, e])), sent: 0, pace: new Pacer({}, rnd), ask: new Recent(), give: new Recent(), phase: i * 3 }));
  const queue = [];
  const pub = (q, m) => { q.sent++; queue.push(m); };
  for (let now = 0; now < seconds * 1000; now += tick * 1000) {
    for (const q of peers) {
      const root = pacer ? q.pace.due(now, q.log.size === 0) : now % 15000 === 0;
      if (root) pub(q, buildInitial([...q.log.values()], q.me));
    }
    while (queue.length) {
      const m = queue.shift();
      for (const q of peers) {
        if (m.ev) { if (!q.log.has(m.ev.id)) { q.log.set(m.ev.id, m.ev); q.pace.changed(now); } continue; }
        if (m.from === q.me) continue;
        const { to, ...open } = m;
        const s = respond([...q.log.values()], addressed ? m : open, q.me);
        if (isRoot(m)) s.replies.length || s.serve.length ? q.pace.heardDifferent(m, now) : q.pace.heardSame();
        for (const x of s.replies) {
          if (x.t === "need" && addressed) { x.ids = q.ask.fresh(x.ids, now); if (!x.ids.length) continue; }
          pub(q, x);
        }
        const ids = addressed ? new Set(q.give.fresh(s.serve.map((e) => e.id), now)) : null;
        for (const e of s.serve) if (!ids || ids.has(e.id)) pub(q, { ev: e });
      }
      assert(queue.length < 200000);
    }
  }
  return { sent: peers.map((q) => q.sent), sizes: peers.map((q) => q.log.size) };
}
const max = (x) => Math.max(...x.sent), sum = (x) => x.sent.reduce((a, b) => a + b, 0);
const full = evs(120);
const idleOld = room({ sets: [full, full, full, full], seconds: 3600, pacer: false });
const idleNew = room({ sets: [full, full, full, full], seconds: 3600 });
console.log(`idle hour, 4 peers: busiest peer ${max(idleOld)} -> ${max(idleNew)} messages, room ${sum(idleOld)} -> ${sum(idleNew)}`);
assert(sum(idleNew) <= 15);

const joinOld = room({ sets: [full, full, full, []], seconds: 600, pacer: false, addressed: false });
const joinNew = room({ sets: [full, full, full, []], seconds: 600 });
console.log(`join, 120 events, 3 holders: room ${sum(joinOld)} -> ${sum(joinNew)} messages, busiest ${max(joinOld)} -> ${max(joinNew)}`);
assert(joinNew.sizes.every((n) => n === 120) && joinOld.sizes.every((n) => n === 120));

// Everyone offline-edited: still converges.
const split = room({ sets: [full.slice(0, 60), full.slice(30, 100), full.slice(80), []], seconds: 900 });
assert(split.sizes.every((n) => n === 120), `converged: ${split.sizes}`);
console.log(`four diverged logs converge: room ${sum(split)} messages`);
console.log("pace: ALL PASS");
