const test = require("node:test");
const assert = require("node:assert/strict");
const {
  preferences,
  trackUse,
  ordered,
  dockRows,
  arrivals,
  bounds,
  beside,
} = require("../app/dock.cjs");
test("requests lead, fresh work follows and completion never promotes a row", () => {
  const a = { id: "a", status: "Running", time: 30 };
  const b = { id: "b", status: "Running", time: 20 };
  const c = { id: "c", status: "Running", time: 10 };
  const rows = [c, b, a];
  const last = new Map();
  const sample = (now) => {
    for (const r of rows) last.set(r.id, trackUse(last.get(r.id), r, now));
    return ordered(rows, last);
  };
  assert.deepEqual(sample(40), [a, b, c]);
  a.status = "Finished";
  a.time = 50;
  assert.deepEqual(sample(50), [a, b, c]);
  b.time = 60;
  assert.deepEqual(sample(60), [b, a, c]);
  const approval = { id: "permission", status: "Needs you", time: 61 };
  assert.deepEqual(ordered([b, a, approval], last), [approval, b, a]);
  c.status = "Needs you";
  assert.deepEqual(sample(62), [c, b, a]);
  a.status = "Running";
  assert.deepEqual(sample(70), [c, a, b]);
  b.status = "Needs you";
  assert.deepEqual(sample(80), [b, c, a]);
  c.time = 81;
  assert.deepEqual(sample(81), [b, c, a]);
  c.questionId = "new";
  assert.deepEqual(sample(82), [c, b, a]);
  b.status = "Running";
  assert.deepEqual(sample(90), [c, b, a]);
  a.status = "Finished";
  a.time = 100;
  assert.deepEqual(sample(100), [c, b, a]);
  assert.deepEqual(rows, [c, b, a]);
});
const screen = { x: -1600, y: 20, width: 1600, height: 900 };
test("older dock config, malformed inputs and saved monitor selection", () => {
  const prefs = preferences({
    fraction: 1.5,
    right: true,
    on: false,
    display: -32,
    animate: false,
  });
  assert.deepEqual(prefs, {
    fraction: 1,
    right: true,
    on: false,
    display: -32,
    animate: false,
    compact: false,
    autoHide: false,
    filter: "All",
  });
  assert.deepEqual(
    preferences({
      filter: "Bad",
      fraction: NaN,
      display: "bad",
      autoHide: "true",
    }),
    preferences(),
  );
  assert.deepEqual(preferences(null), preferences());
});
test("dock filters retain alerts and expire old completions without mutating Studio", () => {
  const rows = [
    "Running",
    "Needs you",
    "Failed",
    "Idle",
    "Unknown",
    "Finished",
  ].map((status) => ({ status, time: 100 }));
  const visible = (filter, now) =>
    dockRows(rows, filter, now).map((r) => r.status);
  assert.equal(visible("All", 1800099).length, 6);
  assert.equal(visible("All", 1800100).length, 5);
  assert.deepEqual(visible("Active"), ["Running", "Needs you", "Failed"]);
  assert.deepEqual(visible("Alerts"), ["Needs you", "Failed"]);
  assert.equal(rows.length, 6);
});
test("new question in a waiting session reveals the dock once, even with identical text", () => {
  const first = {
    id: "a",
    status: "Needs you",
    question: "Continue?",
    questionId: "one",
  };
  const second = { ...first, questionId: "two" };
  assert.deepEqual(arrivals([first], [second]), {
    changed: ["a"],
    alerts: ["a"],
    reveal: true,
  });
  assert.equal(arrivals([second], [{ ...second, time: 400 }]).reveal, false);
  assert.equal(
    arrivals([first], [{ ...first, choices: ["retry"] }]).reveal,
    true,
  );
  assert.equal(
    arrivals([first], [{ ...first, status: "Finished" }]).reveal,
    false,
  );
  assert.equal(arrivals([], [{ id: "b", status: "Idle" }]).reveal, true);
  assert.equal(arrivals([first], []).reveal, false);
});
test("a resumed session reveals the dock once while streaming", () => {
  const idle = { id: "one", status: "Idle", time: 1 };
  const busy = { ...idle, status: "Running", time: 2 };
  assert.equal(arrivals([idle], [busy]).reveal, true);
  assert.equal(arrivals([busy], [{ ...busy, time: 3 }]).reveal, false);
  assert.deepEqual(dockRows([busy], "Active"), [busy]);
});
test("both edges, compact sizing and preview placement on a secondary display", () => {
  for (const right of [false, true])
    for (const compact of [false, true])
      for (const fraction of [0, 0.5, 1]) {
        const prefs = { right, compact, fraction };
        const rail = bounds(screen, prefs, 12);
        const tab = bounds(screen, prefs, 12, true);
        assert.equal(rail.width, compact ? 54 : 82);
        assert.equal(rail.height, compact ? 367 : 535);
        assert.equal(tab.x, right ? -16 : -1600);
        assert(Math.abs(tab.y + 39 - rail.y - rail.height / 2) <= 1);
        for (const offset of [32, rail.height - 32]) {
          const card = beside(screen, rail, right, offset, 326, 236);
          assert(card.y >= 26 && card.y + card.height <= 914);
          assert(
            right ? card.x + card.width < rail.x : card.x > rail.x + rail.width,
          );
        }
      }
});
