const { execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { promisify } = require("node:util");
const run = promisify(execFile);
const shells = new Map([
  ["cmd.exe", "Command Prompt"],
  ["powershell.exe", "Windows PowerShell"],
  ["pwsh.exe", "PowerShell"],
]);

function terminals(records) {
  const processes = new Map(records.map((p) => [p.pid, p]));
  function parent(p) {
    const candidate = processes.get(p.parent);
    if (candidate?.started <= p.started) return candidate;
  }
  const seen = new Set(),
    rows = [];
  for (const p of records.slice().sort((a, b) => a.started - b.started)) {
    if (
      !shells.has(p.name) ||
      !Number.isSafeInteger(p.pid) ||
      p.pid <= 0 ||
      !Number.isSafeInteger(p.started) ||
      p.started <= 0
    )
      continue;
    let host = parent(p);
    if (host?.name === "openconsole.exe") host = parent(host);
    const tab = host?.name === "windowsterminal.exe";
    if (!p.console || (!tab && !/^[1-9]\d*$/.test(p.console))) continue;
    // One row per visible console, or per root process in a Terminal tab.
    const identity =
      p.console && p.console !== "hidden" ? p.console : "tab-" + p.pid;
    if (seen.has(identity)) continue;
    seen.add(identity);
    rows.push({
      id: "win-" + p.pid + "-" + p.started,
      title: shells.get(p.name) + " · " + p.pid,
      host: tab ? "Windows Terminal" : "Windows console",
      started: p.started,
    });
  }
  return rows;
}

async function discover(execute = run) {
  const exe = path.join(
    process.env.SystemRoot,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  // Read from ASAR here. External PowerShell cannot open a path inside it.
  const code = fs.readFileSync(path.join(__dirname, "terminals.ps1"), "utf8");
  const { stdout } = await execute(
    exe,
    [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      Buffer.from(code, "utf16le").toString("base64"),
    ],
    { windowsHide: true, timeout: 6000, maxBuffer: 128 * 1024 },
  );
  return terminals(JSON.parse(stdout.trim() || "[]"));
}
module.exports = { terminals, discover };
