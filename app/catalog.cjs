const fs = require("node:fs");
const { activity: previewInfo, observe } = require("./dock-activity.cjs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { StringDecoder } = require("node:string_decoder");
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const key = /^[a-z0-9_.-]{1,128}$/i;
const clean = (v, limit = 140) =>
  typeof v === "string"
    ? v
        .replace(/[\x00-\x1f]/g, " ")
        .trim()
        .slice(0, limit)
    : "";
function parse(v) {
  try {
    return typeof v === "string" ? JSON.parse(v) : v;
  } catch {
    return null;
  }
}
function files(dir) {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}
function safeFile(root, f) {
  try {
    const relative = path.relative(fs.realpathSync(root), fs.realpathSync(f));
    return (
      relative &&
      !relative.startsWith("..") &&
      !path.isAbsolute(relative) &&
      fs.lstatSync(f).isFile()
    );
  } catch {
    return false;
  }
}
function json(dir, name) {
  const f = path.join(dir, name);
  try {
    if (safeFile(dir, f) && fs.statSync(f).size < 262144)
      return parse(fs.readFileSync(f, "utf8"));
  } catch {}
}
function alive(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}
const active = [
  "Running",
  "Idle",
  "Needs you",
  "Failed",
  "Finished",
  "Unknown",
];
function phase(input) {
  const p = String(input).toLowerCase();
  if (
    [
      "working",
      "running",
      "busy",
      "in_progress",
      "thinking",
      "streaming",
      "active",
    ].includes(p)
  )
    return "Running";
  if (
    [
      "needs_input",
      "waiting",
      "needs you",
      "waiting_for_input",
      "blocked",
      "permission",
      "awaiting_input",
      "needs_permission",
      "awaiting_approval",
    ].includes(p)
  )
    return "Needs you";
  if (["done", "completed", "finished"].includes(p)) return "Finished";
  if (["error", "failed"].includes(p)) return "Failed";
  return "Idle";
}
function event(state, row) {
  const p = row?.payload;
  if (!p) return;
  const type = p.type;
  if (row.type === "event_msg" || row.type === "response_item")
    observe(state, p, Date.parse(row.timestamp));
  // Windows may leave LastWriteTime unchanged until the rollout writer closes.
  // Only count activity within a turn, not a thread rename or settings update.
  if (
    row.type === "response_item" ||
    row.type === "token_usage_record" ||
    (row.type === "event_msg" &&
      type !== "thread_settings_applied" &&
      type !== "thread_name_updated")
  ) {
    const at = Date.parse(row.timestamp);
    if (Number.isFinite(at)) {
      state.activityAt = at;
      if (
        row.type === "response_item" ||
        (row.type === "event_msg" &&
          ![
            "token_count",
            "task_complete",
            "turn_complete",
            "turn_aborted",
            "task_failed",
          ].includes(type))
      ) {
        state.workAt = at;
      }
    }
  }
  if (row.type === "event_msg") {
    if (
      [
        "task_started",
        "turn_started",
        "turn_aborted",
        "task_failed",
        "user_message",
      ].includes(type)
    ) {
      state.request = null;
      state.status =
        type === "task_failed"
          ? "Failed"
          : type === "turn_aborted"
            ? "Idle"
            : "Running";
    }
    if (["task_complete", "turn_complete"].includes(type)) {
      state.status = "Finished";
      if (!state.request?.async) state.request = null;
    }
    if (
      [
        "user_input_response",
        "user_input_answered",
        "user_input_dismissed",
        "request_user_input_cancelled",
      ].includes(type) &&
      state.request?.id === (p.call_id || p.id)
    )
      state.request = null;
  }
  if (row.type === "response_item") {
    if (type === "message" && p.role === "user") {
      state.request = null;
      state.status = "Running";
    }
    if (
      type === "function_call_output" &&
      state.request &&
      p.call_id === state.request.id
    ) {
      const out = parse(p.output);
      if (
        !(
          state.request.async &&
          out?.accepted === true &&
          !out.answers &&
          !out.answer &&
          !out.cancelled
        )
      )
        state.request = null;
    }
  }
  const call =
    row.type === "response_item" &&
    type === "function_call" &&
    ["request_user_input", "request_user_input_async"].includes(p.name);
  const item =
    row.type === "event_msg" &&
    type === "item_completed" &&
    p.item?.type === "AgentMessage" &&
    p.item.delivery === "async";
  const direct =
    row.type === "event_msg" &&
    ["request_user_input", "request_user_input_async"].includes(type);
  if (!call && !item && !direct) return;
  const payload = call ? parse(p.arguments) : item ? p.item : p;
  const q = payload?.questions?.[0] || (direct ? payload : null);
  const id = item ? p.item.id : p.call_id || p.id;
  const title = clean(q?.question || q?.title, 1000);
  if (title && id)
    state.request = {
      id,
      title,
      async: item || (p.name || type).endsWith("_async"),
      options: Array.isArray(q.options)
        ? q.options
            .map((o) => clean(o?.label || o))
            .filter(Boolean)
            .slice(0, 8)
        : [],
    };
}
function follow(file, cache) {
  const { size, ino, mtimeMs } = fs.statSync(file);
  let s = cache.get(file);
  if (
    !s ||
    s.ino !== ino ||
    s.pos > size ||
    (size === s.pos && s.mtimeMs !== mtimeMs)
  ) {
    const pos = Math.max(0, size - 4 * 1024 * 1024);
    s = {
      ino,
      pos,
      skip: pos > 0,
      decoder: new StringDecoder("utf8"),
      part: "",
      status: "Running",
    };
    cache.set(file, s);
  }
  s.mtimeMs = mtimeMs;
  if (size === s.pos) return s;
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.alloc(Math.min(size - s.pos, 8 * 1024 * 1024));
    const n = fs.readSync(fd, buf, 0, buf.length, s.pos);
    s.pos += n;
    const lines = (s.part + s.decoder.write(buf.subarray(0, n))).split("\n");
    s.part = lines.pop();
    for (const line of lines) {
      if (s.skip) {
        s.skip = false;
        continue;
      }
      if (line.length < 262144) event(s, parse(line));
    }
    if (s.part.length > 262144) {
      s.part = "";
      s.skip = true;
    }
  } finally {
    fs.closeSync(fd);
  }
  return s;
}
function scan(home, cache = new Map(), now = Date.now(), terminals = []) {
  const result = new Map(),
    warnings = [],
    seen = new Set();
  const add = (provider, id, name, cwd, status, time, extra = {}) => {
    if (!key.test(id) || !active.includes(status)) return;
    const project = path.basename(clean(cwd, 2048)) || provider;
    const row = {
      id: provider + ":" + id,
      provider,
      title: clean(name) || project,
      project,
      status,
      time,
      ...extra,
    };
    result.set(row.id, row);
  };
  const claude = path.join(home, ".claude", "sessions");
  for (const name of files(claude).filter((n) => n.endsWith(".json"))) {
    const v = json(claude, name);
    if (!v?.sessionId || !alive(Number(v.pid))) continue;
    const desktop = String(v.hostSessionId || "");
    add(
      "Claude Code",
      String(v.sessionId),
      v.name,
      v.cwd,
      v.waitingFor ? "Needs you" : phase(v.status),
      Math.max(Number(v.updatedAt) || 0, Number(v.statusUpdatedAt) || 0) ||
        fs.statSync(path.join(claude, name), { throwIfNoEntry: false })
          ?.mtimeMs ||
        0,
      {
        preview: previewInfo({
          ...v,
          activity: v.activity || (v.status === "thinking" ? "Thinking" : ""),
        }),
        link: /^local_[\w.-]+$/.test(desktop)
          ? "claude://claude.ai/epitaxy/" + desktop
          : null,
      },
    );
  }
  const codex = path.join(home, ".codex"),
    sessions = path.join(codex, "sessions");
  const database = files(codex)
    .filter((f) => /^state_\d+\.sqlite$/.test(f))
    .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))[0];
  if (database && safeFile(codex, path.join(codex, database))) {
    let db;
    try {
      db = new DatabaseSync(path.join(codex, database), { readOnly: true });
      db.exec("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF");
      const fields = db.prepare("PRAGMA table_info(threads)").all();
      const title = fields.some((f) => f.name === "name")
        ? "coalesce(nullif(name,''),title)"
        : "title";
      const rows = db
        .prepare(
          "SELECT id," +
            title +
            " AS label,cwd,rollout_path,updated_at FROM threads WHERE archived=0 AND source!='exec' AND source NOT LIKE '%subagent%' AND updated_at>? ORDER BY updated_at DESC LIMIT 100",
        )
        .all(Math.floor(now / 1000) - 21600);
      for (const r of rows) {
        if (
          !uuid.test(r.id) ||
          !r.rollout_path?.endsWith(".jsonl") ||
          !safeFile(sessions, r.rollout_path)
        )
          continue;
        const f = r.rollout_path;
        let state;
        try {
          state = follow(f, cache);
          seen.add(f);
        } catch {
          continue;
        }
        let status = state.request ? "Needs you" : state.status;
        const activity =
          state.activityAt && state.activityAt <= now + 60000
            ? state.activityAt
            : Math.max(state.mtimeMs, r.updated_at * 1000);
        const age = now - activity;
        if (status === "Finished" && age > 1800000) continue;
        if (status === "Running" && age > 300000) status = "Idle";
        add("Codex", r.id, r.label, r.cwd, status, activity, {
          preview: state.preview,
          workAt:
            state.workAt && state.workAt <= now + 60000
              ? state.workAt
              : undefined,
          link: "codex://threads/" + r.id,
          workingWhileWaiting: Boolean(
            state.request?.async && state.status === "Running" && age <= 300000,
          ),
          question: state.request?.title,
          questionId: state.request?.id,
          choices: state.request?.options,
        });
      }
    } catch {
      warnings.push("Codex index unavailable. Retrying…");
    } finally {
      db?.close();
    }
  }
  for (const file of cache.keys()) if (!seen.has(file)) cache.delete(file);
  // A matching manual feed supplies richer, explicit job metadata.
  for (const t of terminals)
    add("Terminal", t.id, t.title, "", "Unknown", t.started, {
      host: t.host,
    });
  const dir = path.join(home, ".relay", "providers");
  for (const f of files(dir).filter((n) => n.endsWith(".json"))) {
    const v = json(dir, f);
    if (
      !v?.id ||
      !Number.isFinite(v.updatedAt) ||
      Math.abs(now / 1000 - v.updatedAt) >
        Math.min(3600, Math.max(10, Number(v.ttl) || 120))
    )
      continue;
    add(
      v.provider === "Terminal" ? "Terminal" : "Custom",
      String(v.id),
      v.title,
      v.cwd,
      phase(v.status),
      v.updatedAt * 1000,
      { preview: previewInfo(v) },
    );
  }
  return { rows: [...result.values()], warnings };
}
module.exports = { scan, event, follow, phase };
