const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const { configure } = require("../connect.cjs");
const { permissions } = require("../app/permissions.cjs");
const {
  nonce,
  endpoint,
  readKey,
  exchange,
  valid,
  humanTurn,
  send,
} = require("../app/hook.cjs");
const request = {
  session_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  turn_id: "first",
  cwd: "/studio/demo",
  hook_event_name: "PermissionRequest",
  tool_name: "Bash",
  tool_input: { command: "echo demo" },
};
function temp(t) {
  const home = fs.mkdtempSync(path.resolve("relay-test-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}
function fixture(t, provider = "claude", lifetime = 4000) {
  const home = temp(t);
  const dir = path.join(home, ".relay", "permissions");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, provider + ".key"), nonce());
  const key = readKey(dir, provider);
  const broker = permissions(home, () => {}, lifetime);
  t.after(() => broker.close());
  const ask = (r = request, ms) =>
    exchange(provider, r, key, () => true, ms ?? 5000);
  return { broker, ask, key, home };
}
async function waitFor(broker, n) {
  for (let i = 0; i < 100; i++) {
    const rows = broker.rows([]);
    if (rows.length === n) return rows;
    await delay(10);
  }
  assert.fail("Unexpected number of pending requests");
}

test("opt-in preserves other hooks, is idempotent and revokes each key separately", (t) => {
  const home = temp(t);
  const original = {
    theme: "dark",
    hooks: {
      Stop: [],
      PermissionRequest: [{ hooks: [{ type: "command", command: "example" }] }],
    },
  };
  const file = path.join(home, ".claude", "settings.json");
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify(original));
  const read = () => JSON.parse(fs.readFileSync(file));
  configure(home, "claude", true);
  configure(home, "claude", true);
  configure(home, "codex", true);
  assert.equal(read().hooks.PermissionRequest.length, 2);
  configure(home, "claude", false);
  assert.deepEqual(read(), original);
  const dir = path.join(home, ".relay", "permissions");
  assert.throws(() => readKey(dir, "claude"));
  assert.ok(readKey(dir, "codex"));
  configure(home, "codex", false);
  fs.writeFileSync(file, "{");
  assert.throws(() => configure(home, "claude", true));
  assert.equal(fs.readFileSync(file, "utf8"), "{");
});
test("questions, status, malformed actions and automatic reviewers defer", () => {
  for (const update of [
    { tool_name: "AskUserQuestion" },
    { hook_event_name: "PreToolUse" },
    { session_id: "" },
    { tool_input: {} },
    { cwd: null },
  ])
    assert.equal(valid("claude", { ...request, ...update }), false);
  for (const approvals_reviewer of [null, "auto_review", "guardian", "unknown"])
    assert.equal(valid("codex", { ...request, approvals_reviewer }), false);
});
test("Codex requires the latest matching human turn and rechecks on click", async (t) => {
  const { broker, home, ask } = fixture(t, "codex");
  const root = path.join(home, ".codex");
  const file = path.join(root, "sessions", request.session_id + ".jsonl");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const req = { ...request, transcript_path: file };
  const context = (turn_id, approvals_reviewer) =>
    JSON.stringify({
      type: "turn_context",
      payload: { turn_id, approvals_reviewer },
    }) + "\n";
  const manual = context("first", "user");
  for (const text of [
    "",
    manual + "{",
    manual + context("second", "user"),
    context("first"),
    context("first", "auto_review") + manual,
  ]) {
    fs.writeFileSync(file, text);
    assert.equal(humanTurn(req, root), false);
  }
  fs.writeFileSync(file, manual);
  assert.equal(humanTurn({ ...req, session_id: "other" }, root), false);
  assert.equal(humanTurn(req, home), false);
  const first = ask(req);
  const [row] = await waitFor(broker, 1);
  assert.match(row.link, /^codex:/);
  const base = { id: "Codex:" + req.session_id, question: "Which color?" };
  assert.equal(broker.rows([base]).length, 2);
  assert.equal(broker.decide(row.id, "deny"), true);
  assert.equal((await first).hookSpecificOutput.decision.behavior, "deny");
  const second = ask(req);
  const [later] = await waitFor(broker, 1);
  fs.appendFileSync(file, context("first", "auto_review"));
  assert.equal(broker.decide(later.id, "allow"), false);
  assert.deepEqual(await second, {});
});
test("concurrent callbacks are single-use, distinct, and independent of a host handoff", async (t) => {
  const { broker, ask } = fixture(t);
  const first = ask();
  const [a] = await waitFor(broker, 1);
  const second = ask();
  const [, b] = await waitFor(broker, 2);
  assert.notEqual(a.id, b.id);
  assert.equal(broker.decide(b.id, "always"), false);
  assert.equal(broker.decide(a.id, "allow"), true);
  assert.equal(broker.decide(a.id, "deny"), false);
  assert.equal(broker.decide(b.id, "defer"), true);
  assert.deepEqual(await first, {
    hookSpecificOutput: {
      hookEventName: "PermissionRequest",
      decision: { behavior: "allow" },
    },
  });
  assert.deepEqual(await second, {});
  assert.deepEqual(broker.rows([]), []);
});
test("disconnected, expired and shutdown clients receive no grant", async (t) => {
  const { broker, ask } = fixture(t, "claude", 350);
  const timeout = ask();
  const [a] = await waitFor(broker, 1);
  assert.deepEqual(await timeout, {});
  assert.equal(broker.decide(a.id, "allow"), false);
  const cancelled = ask(request, 100);
  await waitFor(broker, 1);
  assert.deepEqual(await cancelled, {});
  await waitFor(broker, 0);
  const last = ask();
  await waitFor(broker, 1);
  broker.close();
  assert.deepEqual(await last, {});
  assert.deepEqual(await ask(), {});
});
test("an unauthenticated client cannot publish a request", async (t) => {
  const { broker, key } = fixture(t);
  const socket = net.createConnection(endpoint(key));
  socket.on("error", () => {});
  send(socket, { client: nonce() });
  await once(socket, "data");
  send(socket, { request, mac: nonce() });
  await once(socket, "close");
  assert.deepEqual(broker.rows([]), []);
});
