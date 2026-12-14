const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { nonce } = require("./app/hook.cjs");

function secureDirectory(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (
    fs.lstatSync(dir).isSymbolicLink() ||
    fs.lstatSync(path.dirname(dir)).isSymbolicLink()
  )
    throw Error("Unexpected link");
  if (process.platform !== "win32") return;
  const system = path.join(process.env.SystemRoot, "System32");
  const owner = execFileSync(
    path.join(system, "whoami.exe"),
    ["/user", "/fo", "csv", "/nh"],
    { encoding: "utf8" },
  ).match(/S-1-[0-9-]+/i);
  if (!owner) throw Error("Cannot identify user");
  execFileSync(
    path.join(system, "icacls.exe"),
    [dir, "/inheritance:r", "/grant:r", "*" + owner[0] + ":(OI)(CI)F"],
    { windowsHide: true },
  );
}
function replace(file, data) {
  const tmp = file + "." + nonce();
  fs.writeFileSync(tmp, data, { flag: "wx", mode: 0o600 });
  try {
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
function configure(home, provider, enable) {
  if (!["claude", "codex"].includes(provider)) throw Error("Unknown provider");
  const dir = path.join(home, ".relay", "permissions");
  const file = path.join(
    home,
    "." + provider,
    provider === "claude" ? "settings.json" : "hooks.json",
  );
  const key = path.join(dir, provider + ".key");
  const exists = fs.existsSync(file);
  if (exists && !fs.lstatSync(file).isFile())
    throw Error("Unexpected settings file");
  const original = exists ? fs.readFileSync(file, "utf8") : "{}";
  const settings = JSON.parse(original.replace(/^\uFEFF/, ""));
  const object = (v) => v && typeof v === "object" && !Array.isArray(v);
  if (!object(settings) || ("hooks" in settings && !object(settings.hooks)))
    throw Error("Invalid settings");
  const hooks = settings.hooks ?? {};
  const groups =
    hooks.PermissionRequest === undefined ? [] : hooks.PermissionRequest;
  if (!Array.isArray(groups))
    throw Error("Unexpected PermissionRequest settings");
  const slash = (p) => p.replaceAll("\\", "/");
  const suffix = '"' + slash(dir) + "/relay-hook-";
  const next = groups.filter((g) => {
    const h = g?.hooks?.length === 1 && g.hooks[0];
    if (h?.type !== "command" || typeof h.command !== "string") return true;
    return (
      !h.command.includes(suffix) || !h.command.endsWith('.cjs" ' + provider)
    );
  });
  if (enable) {
    const script = fs.readFileSync(path.join(__dirname, "app", "hook.cjs"));
    const version = createHash("sha256")
      .update(script)
      .digest("hex")
      .slice(0, 16);
    const client = path.join(dir, "relay-hook-" + version + ".cjs");
    if (/[%"!$&\x60\r\n]/.test(client + process.execPath))
      throw Error("Unsupported characters in hook path");
    secureDirectory(dir);
    replace(client, script);
    if (!fs.existsSync(key))
      fs.writeFileSync(key, nonce(), { mode: 0o600, flag: "wx" });
    const command =
      '"' + slash(process.execPath) + '" "' + slash(client) + '" ' + provider;
    next.push({
      matcher:
        provider === "codex"
          ? "^(Bash|apply_patch)$"
          : "^(Bash|Write|Edit|PowerShell)$",
      hooks: [{ type: "command", command, timeout: 55 }],
    });
  } else {
    if (fs.existsSync(key)) {
      secureDirectory(dir);
      fs.unlinkSync(key);
    }
    if (next.length === groups.length) return;
  }
  if (next.length) hooks.PermissionRequest = next;
  else delete hooks.PermissionRequest;
  if (Object.keys(hooks).length) settings.hooks = hooks;
  else delete settings.hooks;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (exists ? fs.readFileSync(file, "utf8") !== original : fs.existsSync(file))
    throw Error("Settings changed. Retry.");
  replace(file, JSON.stringify(settings, null, 2) + "\n");
}
if (require.main === module) {
  const [provider, operation] = process.argv.slice(2);
  if (
    process.platform !== "win32" ||
    !["enable", "disable"].includes(operation) ||
    !["claude", "codex"].includes(provider)
  ) {
    console.error(
      "On Windows run npm run permissions -- <claude|codex> <enable|disable>",
    );
    process.exitCode = 1;
  } else if (
    (provider === "codex"
      ? process.env.CODEX_HOME
      : process.env.CLAUDE_CONFIG_DIR) &&
    path.resolve(
      provider === "codex"
        ? process.env.CODEX_HOME
        : process.env.CLAUDE_CONFIG_DIR,
    ) !== path.join(os.homedir(), "." + provider)
  ) {
    console.error("Only default provider home directories are supported.");
    process.exitCode = 1;
  } else {
    try {
      configure(os.homedir(), provider, operation === "enable");
      console.log(
        "Restart Relay and the provider. Review new hooks in the provider before use.",
      );
    } catch {
      console.error(
        "Setup failed. Check file permissions and provider settings JSON.",
      );
      process.exitCode = 1;
    }
  }
}
module.exports = { configure };
