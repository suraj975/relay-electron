// Standalone Node client copied into the user's private directory at opt-in.
// Only authenticated, live PermissionRequest callbacks enter the broker.
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const os = require("node:os");
const { randomBytes, createHmac, timingSafeEqual } = require("node:crypto");
const limit = 256 * 1024;
const nonce = () => randomBytes(32).toString("hex");
const hex = (x) => typeof x === "string" && /^[0-9a-f]{64}$/.test(x);
const sign = (key, ...parts) =>
  createHmac("sha256", key).update(JSON.stringify(parts)).digest("hex");
function matches(mac, ...args) {
  return (
    hex(mac) && timingSafeEqual(Buffer.from(mac), Buffer.from(sign(...args)))
  );
}
function endpoint(key) {
  const name = "relay-" + sign(key, "pipe").slice(0, 40);
  return process.platform === "win32"
    ? "\\\\.\\pipe\\" + name
    : path.join(os.tmpdir(), name);
}
function readKey(dir, provider) {
  const key = fs.readFileSync(path.join(dir, provider + ".key"), "utf8");
  if (!hex(key)) throw Error("Invalid key");
  return key;
}
function receive(socket, callback) {
  let buffer = "";
  socket.setEncoding("utf8");
  socket.on("data", (chunk) => {
    buffer += chunk;
    if (Buffer.byteLength(buffer) > limit * 2) return socket.destroy();
    const end = buffer.indexOf("\n");
    if (end === -1) return;
    const line = buffer.slice(0, end);
    buffer = buffer.slice(end + 1);
    try {
      // Each protocol step requires the other side's reply.
      if (buffer || !callback(JSON.parse(line))) socket.destroy();
    } catch {
      socket.destroy();
    }
  });
}
function send(socket, value) {
  socket.write(JSON.stringify(value) + "\n");
}
function valid(provider, req) {
  if (
    req?.hook_event_name !== "PermissionRequest" ||
    typeof req.session_id !== "string" ||
    !/^[\w.-]{1,128}$/.test(req.session_id) ||
    typeof req.cwd !== "string" ||
    !req.cwd.trim() ||
    !req.tool_input ||
    typeof req.tool_input !== "object" ||
    Array.isArray(req.tool_input)
  )
    return false;
  const input = req.tool_input;
  if (provider === "codex") {
    if (
      !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(req.session_id) ||
      typeof req.turn_id !== "string" ||
      !req.turn_id.trim() ||
      ("approvals_reviewer" in req && req.approvals_reviewer !== "user") ||
      !["Bash", "apply_patch"].includes(req.tool_name)
    )
      return false;
  } else if (provider !== "claude") return false;
  if (["Bash", "apply_patch", "PowerShell"].includes(req.tool_name))
    return typeof input.command === "string" && !!input.command.trim();
  if (typeof input.file_path !== "string" || !input.file_path.trim())
    return false;
  return (
    (req.tool_name === "Write" && typeof input.content === "string") ||
    (req.tool_name === "Edit" &&
      typeof input.old_string === "string" &&
      typeof input.new_string === "string")
  );
}

// Fail closed on a stale turn, missing reviewer, partial record or ambiguous
// history. Never infer policy from command text or a previous turn.
function humanTurn(req, root) {
  let fd;
  try {
    if (
      typeof req.transcript_path !== "string" ||
      !path.isAbsolute(req.transcript_path)
    )
      return false;
    const location = path.relative(
      path.join(root, "sessions"),
      req.transcript_path,
    );
    if (location.startsWith("..") || path.isAbsolute(location)) return false;
    const sessions = fs.realpathSync(path.join(root, "sessions"));
    const file = fs.realpathSync(req.transcript_path);
    const rel = path.relative(sessions, file);
    if (
      rel.startsWith("..") ||
      path.isAbsolute(rel) ||
      !path.basename(file).endsWith(req.session_id + ".jsonl") ||
      !fs.statSync(file).isFile()
    )
      return false;
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const buf = Buffer.alloc(Math.min(size, 4 * 1024 * 1024));
    if (
      fs.readSync(fd, buf, 0, buf.length, size - buf.length) !== buf.length ||
      buf.at(-1) !== 10
    )
      return false;
    const lines = buf.toString().split("\n");
    if (size > buf.length) lines.shift();
    let found = false;
    for (const line of lines.reverse()) {
      if (!line) continue;
      const { type, payload } = JSON.parse(line);
      if (type === "session_meta" && payload.id !== req.session_id)
        return false;
      if (
        type === "event_msg" &&
        [
          "task_complete",
          "turn_complete",
          "turn_aborted",
          "task_failed",
        ].includes(payload.type)
      )
        return false;
      if (
        type === "event_msg" &&
        ["task_started", "turn_started"].includes(payload.type)
      )
        return found && payload.turn_id === req.turn_id;
      if (type === "turn_context") {
        if (payload.turn_id !== req.turn_id) return found;
        if (payload.approvals_reviewer !== "user") return false;
        found = true;
      }
    }
    return found;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function exchange(provider, request, key, stillLive, timeout = 49000) {
  return new Promise((resolve) => {
    const socket = net.createConnection(endpoint(key));
    const client = nonce();
    let server, mac;
    const timer = setTimeout(() => socket.destroy(), timeout);
    const check = setInterval(() => {
      if (!stillLive()) socket.destroy();
    }, 1000);
    socket.on("error", () => socket.destroy());
    socket.once("close", () => {
      clearInterval(check);
      clearTimeout(timer);
      resolve({});
    });
    socket.once("connect", () => send(socket, { client }));
    receive(socket, (msg) => {
      if (!server) {
        if (
          !hex(msg.server) ||
          !matches(msg.mac, key, "server", client, msg.server)
        )
          return false;
        server = msg.server;
        mac = sign(key, "request", client, server, provider, request);
        send(socket, { request, mac });
        return true;
      }
      const behavior = msg.behavior;
      if (
        ["allow", "deny"].includes(behavior) &&
        matches(msg.mac, key, "response", mac, behavior) &&
        stillLive()
      ) {
        resolve({
          hookSpecificOutput: {
            hookEventName: "PermissionRequest",
            decision: { behavior },
          },
        });
      }
      return false;
    });
  });
}
async function main(provider) {
  if (!["claude", "codex"].includes(provider)) return {};
  const key = readKey(__dirname, provider);
  let raw = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    raw += chunk;
    if (Buffer.byteLength(raw) > limit) return {};
  }
  const request = JSON.parse(raw);
  if (!valid(provider, request)) return {};
  const parent = process.ppid;
  const stillLive = () => {
    try {
      process.kill(parent, 0);
      return (
        readKey(__dirname, provider) === key &&
        (provider === "claude" ||
          humanTurn(request, path.join(os.homedir(), ".codex")))
      );
    } catch {
      return false;
    }
  };
  return stillLive() ? exchange(provider, request, key, stillLive) : {};
}
if (require.main === module)
  main(process.argv[2])
    .catch(() => ({}))
    .then((result) => process.stdout.write(JSON.stringify(result) + "\n"));
module.exports = {
  nonce,
  hex,
  sign,
  matches,
  endpoint,
  readKey,
  send,
  receive,
  valid,
  humanTurn,
  exchange,
};
