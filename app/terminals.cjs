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

async function powershell(code, execute) {
  const exe = path.join(
    process.env.SystemRoot,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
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
  return stdout.trim();
}
// External PowerShell cannot open paths inside the packaged ASAR.
function scanner() {
  return fs.readFileSync(path.join(__dirname, "terminals.ps1"), "utf8");
}
async function discover(execute = run) {
  return terminals(JSON.parse((await powershell(scanner(), execute)) || "[]"));
}
async function focus(id, execute = run) {
  // Only main-process catalog IDs can select a target. Recheck the live owner,
  // session, PID and creation time in PowerShell immediately before activation.
  const match = /^Terminal:win-([1-9]\d{0,9})-([1-9]\d{0,14})$/.exec(id);
  if (!match) return false;
  try {
    const activation = fs.readFileSync(
      path.join(__dirname, "focus.ps1"),
      "utf8",
    );
    const code =
      "$targetPid=" +
      Number(match[1]) +
      "; $targetStart=" +
      Number(match[2]) +
      "\n" +
      scanner() +
      "\n" +
      activation;
    return (await powershell(code, execute)) === "focused";
  } catch {
    return false;
  }
}
module.exports = { terminals, discover, focus };
