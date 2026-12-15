const net = require("node:net");
const path = require("node:path");
const fs = require("node:fs");
const {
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
} = require("./hook.cjs");

function permissions(home, changed, lifetime = 45000) {
  const dir = path.join(home, ".relay", "permissions");
  const servers = [],
    clients = new Set(),
    pending = new Map();
  const warnings = [];
  function remove(id) {
    const entry = pending.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(id);
    changed();
  }
  function accept(socket, provider, key) {
    clients.add(socket);
    let client, id;
    const server = nonce();
    const handshake = setTimeout(() => socket.destroy(), 2000);
    socket.on("error", () => socket.destroy());
    socket.on("end", () => remove(id));
    socket.on("close", () => {
      clearTimeout(handshake);
      clients.delete(socket);
      remove(id);
    });
    receive(socket, (msg) => {
      if (!client) {
        if (!hex(msg.client)) return false;
        client = msg.client;
        send(socket, { server, mac: sign(key, "server", client, server) });
        return true;
      }
      const { request, mac } = msg;
      if (
        id ||
        pending.size >= 32 ||
        !matches(mac, key, "request", client, server, provider, request) ||
        !valid(provider, request)
      )
        return false;
      const live = () => {
        try {
          return (
            readKey(dir, provider) === key &&
            (provider !== "codex" ||
              humanTurn(request, path.join(home, ".codex")))
          );
        } catch {
          return false;
        }
      };
      if (!live()) return false;
      clearTimeout(handshake);
      id = "permission:" + nonce();
      const expires = Date.now() + lifetime;
      const timer = setTimeout(() => {
        remove(id);
        socket.destroy();
      }, lifetime);
      pending.set(id, {
        provider,
        request,
        socket,
        expires,
        timer,
        live,
        mac,
        key,
      });
      changed();
      return true;
    });
  }
  for (const provider of ["claude", "codex"]) {
    if (!fs.existsSync(path.join(dir, provider + ".key"))) continue;
    const failed = () => {
      warnings.push(
        "Relay could not connect " +
          provider +
          " permissions. Use the provider.",
      );
      changed();
    };
    try {
      const key = readKey(dir, provider);
      const server = net.createServer((socket) =>
        accept(socket, provider, key),
      );
      server.maxConnections = 48;
      server.on("error", failed);
      server.listen(endpoint(key));
      servers.push(server);
    } catch {
      failed();
    }
  }
  return {
    rows(base) {
      const visible = new Map(base.map((r) => [r.id, r]));
      for (const [id, { provider, request: r, expires }] of pending) {
        const name = provider === "codex" ? "Codex" : "Claude Code";
        const source = name + ":" + r.session_id;
        const row = base.find((row) => row.id === source);
        if (!row?.question) visible.delete(source);
        visible.set(id, {
          id,
          sourceId: source,
          provider: name,
          status: "Needs you",
          title: "Review " + r.tool_name,
          project: path.basename(r.cwd) || r.cwd,
          time: expires - lifetime,
          link:
            row?.link ||
            (provider === "codex" ? "codex://threads/" + r.session_id : null),
          approval: {
            cwd: r.cwd,
            tool: r.tool_name,
            input: JSON.stringify(r.tool_input, null, 2),
            expires,
          },
        });
      }
      return [...visible.values()];
    },
    warnings,
    decide(id, behavior) {
      const entry = pending.get(id);
      if (!entry || !["allow", "deny", "defer"].includes(behavior))
        return false;
      const { socket, expires, key, mac, live } = entry;
      remove(id);
      if (
        !socket.writable ||
        socket.readableEnded ||
        !live() ||
        Date.now() >= expires
      ) {
        socket.destroy();
        return false;
      }
      if (behavior === "defer") socket.end();
      else {
        send(socket, { behavior, mac: sign(key, "response", mac, behavior) });
        socket.end();
      }
      return true;
    },
    close() {
      for (const server of servers) server.close();
      for (const socket of clients) socket.destroy();
      for (const { timer } of pending.values()) clearTimeout(timer);
      pending.clear();
    },
  };
}
module.exports = { permissions };
