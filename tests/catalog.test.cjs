const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { scan, event } = require("../app/catalog.cjs");
test("automatic terminals report unknown activity and yield to a matching feed", (t) => {
  const h = home(t);
  const shell = {
    id: "win-55-900000",
    title: "Command Prompt",
    host: "Windows Terminal",
    started: 900000,
  };
  const read = () => scan(h, new Map(), 1000000, [shell]).rows;
  const [row] = read();
  assert.equal(row.status, "Unknown");
  assert.equal(row.project, "Terminal");
  assert.equal(row.link, undefined);
  fs.writeFileSync(
    path.join(h, ".relay/providers/job.json"),
    JSON.stringify({
      provider: "Terminal",
      id: shell.id,
      title: "Build",
      status: "running",
      updatedAt: 1000,
    }),
  );
  assert.equal(read().length, 1);
  assert.equal(read()[0].title, "Build");
  assert.equal(scan(h, new Map(), 1000000, []).rows[0].status, "Running");
});
function home(t, beforeCleanup) {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), "relay-catalog-"));
  for (const d of [".claude/sessions", ".codex/sessions", ".relay/providers"])
    fs.mkdirSync(path.join(h, d), { recursive: true });
  t.after(() => {
    // Windows keeps the SQLite file locked until the writer closes.
    beforeCleanup?.();
    fs.rmSync(h, { force: true, recursive: true });
  });
  return h;
}
test("empty home, active Claude, waiting, terminal and expired event", (t) => {
  const h = home(t);
  assert.deepEqual(scan(h).rows, []);
  const f = path.join(h, ".claude/sessions/1.json");
  const record = {
    sessionId: "sample",
    name: "Sample",
    hostSessionId: "local_sample",
    pid: process.pid,
    status: "working",
  };
  fs.writeFileSync(f, JSON.stringify(record));
  assert.equal(scan(h).rows[0].status, "Running");
  const firstSeen = scan(h).rows[0].time;
  assert.equal(scan(h, new Map(), Date.now() + 10000).rows[0].time, firstSeen);
  fs.writeFileSync(f, JSON.stringify({ ...record, waitingFor: "choice" }));
  assert.equal(scan(h).rows[0].status, "Needs you");
  assert.match(scan(h).rows[0].link, /^claude:/);
  fs.writeFileSync(f, "{");
  const job = {
    provider: "Terminal",
    id: "watch",
    cwd: "/dev/Demo",
    status: "running",
    updatedAt: 1000,
    ttl: 30,
  };
  fs.writeFileSync(
    path.join(h, ".relay/providers/1.json"),
    JSON.stringify(job),
  );
  assert.equal(scan(h, new Map(), 1001000).rows[0].provider, "Terminal");
  assert.equal(scan(h, new Map(), 1032000).rows.length, 0);
});
test("Codex SQLite discovery, partial writes, questions, completion, reply and archive", (t) => {
  let db;
  const h = home(t, () => db?.close()),
    cache = new Map();
  const id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const f = path.join(h, ".codex/sessions", id + ".jsonl");
  db = new DatabaseSync(path.join(h, ".codex/state_5.sqlite"));
  db.exec(
    "CREATE TABLE threads (id text,title text,cwd text,rollout_path text,updated_at integer,source text,archived integer)",
  );
  db.prepare("insert into threads values (?,?,?,?,?,?,0)").run(
    id,
    "Compile",
    "/project",
    f,
    Math.floor(Date.now() / 1000),
    "cli",
  );
  const get = () => scan(h, cache).rows[0];
  function line(type, payload) {
    return JSON.stringify({ type, payload }) + "\n";
  }
  fs.writeFileSync(f, line("event_msg", { type: "task_started" }));
  assert.equal(get().status, "Running");
  const ask = line("response_item", {
    type: "function_call",
    name: "request_user_input_async",
    call_id: "a",
    arguments: JSON.stringify({
      questions: [{ title: "Pick a color", options: ["Teal", "Gold"] }],
    }),
  });
  fs.appendFileSync(f, ask.slice(0, 43));
  assert.equal(get().status, "Running");
  fs.appendFileSync(f, ask.slice(43));
  assert.deepEqual(get().choices, ["Teal", "Gold"]);
  fs.appendFileSync(
    f,
    line("response_item", {
      type: "function_call_output",
      call_id: "a",
      output: '{"accepted":true}',
    }) + line("event_msg", { type: "task_complete" }),
  );
  assert.equal(get().status, "Needs you");
  fs.appendFileSync(
    f,
    line("response_item", { type: "message", role: "user" }),
  );
  assert.equal(get().status, "Running");
  fs.appendFileSync(f, line("event_msg", { type: "task_complete" }));
  assert.equal(get().status, "Finished");
  assert.equal(get().link, "codex://threads/" + id);
  db.exec("update threads set archived=1");
  assert.equal(get(), undefined);
  assert.equal(cache.size, 0);
});
test("fresh events keep a Windows rollout active even when its open file has a stale modification time", (t) => {
  let db;
  const h = home(t, () => db?.close()),
    cache = new Map();
  const id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const f = path.join(h, ".codex/sessions", id + ".jsonl");
  const now = Date.now(),
    old = now - 13 * 3600000;
  db = new DatabaseSync(path.join(h, ".codex/state_5.sqlite"));
  db.exec(
    "CREATE TABLE threads (id text,title text,cwd text,rollout_path text,updated_at integer,source text,archived integer)",
  );
  db.prepare("INSERT INTO threads VALUES (?,?,?,?,?,?,0)").run(
    id,
    "Test",
    "/demo",
    f,
    Math.floor(now / 1000),
    "vscode",
  );
  const get = (at) => scan(h, cache, at).rows[0];
  function write(at, type, fields = {}) {
    fs.appendFileSync(
      f,
      JSON.stringify({
        timestamp: new Date(at).toISOString(),
        type: "event_msg",
        payload: { type, ...fields },
      }) + "\n",
    );
    fs.utimesSync(f, new Date(old), new Date(old));
  }
  write(now - 1000, "task_started");
  assert.equal(get(now).status, "Running");
  assert.equal(get(now + 301000).status, "Idle");
  write(now + 302000, "item_completed");
  assert.equal(get(now + 303000).status, "Running");
  write(now + 303100, "token_count");
  assert.equal(get(now + 303200).workAt, now + 302000);
  write(now + 304000, "request_user_input_async", {
    call_id: "one",
    questions: [{ title: "Choose" }],
  });
  assert.equal(get(now + 305000).workingWhileWaiting, true);
  assert.equal(get(now + 305000).status, "Needs you");
  write(now + 306000, "user_input_response", { call_id: "one" });
  assert.equal(get(now + 307000).status, "Running");
  write(now + 308000, "task_complete");
  assert.equal(get(now + 309000).status, "Finished");
  write(now + 2200000, "thread_settings_applied");
  assert.equal(get(now + 2200000), undefined);
});
test("plain messages cannot raise approvals and cancelled requests clear", () => {
  const s = {};
  event(s, {
    type: "response_item",
    payload: { type: "message", role: "assistant", content: "Approve?" },
  });
  assert(!s.request);
  event(s, {
    type: "event_msg",
    payload: {
      type: "request_user_input",
      call_id: "b",
      questions: [{ question: "Enter a title" }],
    },
  });
  assert.equal(s.request.title, "Enter a title");
  event(s, { type: "event_msg", payload: { type: "turn_aborted" } });
  assert.equal(s.request, null);
});

test("terminal feed cannot impersonate a provider or supply approval controls", (t) => {
  const h = home(t);
  const file = path.join(h, ".relay/providers/build.json");
  const feed = {
    id: "demo",
    title: "Build",
    status: "awaiting_approval",
    updatedAt: 1000,
    link: "file:///demo",
    approval: { id: "fake" },
    choices: ["Allow", "Deny"],
  };
  for (const provider of ["Codex", "Claude Code", "Terminal"]) {
    fs.writeFileSync(file, JSON.stringify({ ...feed, provider }));
    const [row] = scan(h, new Map(), 1001000).rows;
    assert.equal(row.provider, provider === "Terminal" ? "Terminal" : "Custom");
    assert.equal(row.status, "Needs you");
    assert.equal(row.link, undefined);
    assert.equal(row.approval, undefined);
    assert.equal(row.choices, undefined);
  }
});

test("a logged Codex command under automatic review is never an input request", () => {
  const state = { status: "Running" };
  event(state, {
    type: "turn_context",
    payload: { turn_id: "demo", approvals_reviewer: "auto_review" },
  });
  event(state, {
    type: "response_item",
    payload: {
      type: "function_call",
      name: "exec_command",
      call_id: "demo",
      arguments: JSON.stringify({
        cmd: "echo demo",
        sandbox_permissions: "require_escalated",
        justification: "Allow this command?",
      }),
    },
  });
  assert.equal(state.status, "Running");
  assert.equal(state.request, undefined);
});
