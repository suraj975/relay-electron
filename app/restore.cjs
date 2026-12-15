// Only the OS-registered handler's install path goes to the window helpers.
// Never send session links, request text or command lines to them.
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const path = require("node:path");
const run = promisify(execFile);

const mac = `
ObjC.import("AppKit");
ObjC.import("CoreGraphics");
function run(argv) {
  const ws = $.NSWorkspace.sharedWorkspace;
  const apps = ws.runningApplications.js.filter(a => ObjC.unwrap(a.bundleURL.path) === argv[0]);
  if (apps.length !== 1) return;
  const app = apps[0];
  if (!app.finishedLaunching) return;
  if (app.hidden) { app.unhide; app.activateWithOptions(0); return; }
  const info = $.CGWindowListCopyWindowInfo(17, 0);
  const windows = ObjC.deepUnwrap(ObjC.castRefToObject(info));
  if (!windows.some(w => w.kCGWindowOwnerPID === app.processIdentifier &&
      w.kCGWindowLayer === 0 && w.kCGWindowBounds.Width > 160 && w.kCGWindowBounds.Height > 100))
    ws.openURL(app.bundleURL);
}
`;

const windows = `
$ErrorActionPreference = 'Stop'
$session = [Diagnostics.Process]::GetCurrentProcess().SessionId
$name = [IO.Path]::GetFileNameWithoutExtension($env:RELAY_HANDLER)
$apps = @(Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object {
  $_.SessionId -eq $session -and $_.MainWindowHandle -ne 0 -and $_.Path -eq $env:RELAY_HANDLER
})
if ($apps.Count -ne 1) { return }
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class RelayRestore {
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr hwnd,int cmd);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
  public static void Restore(IntPtr hwnd,uint owner) {
    uint pid;
    if (GetWindowThreadProcessId(hwnd,out pid)==0 || pid!=owner || !IsIconic(hwnd)) return;
    ShowWindowAsync(hwnd,9);
    SetForegroundWindow(hwnd);
  }
}
'@
$apps[0].Refresh()
[RelayRestore]::Restore($apps[0].MainWindowHandle, $apps[0].Id)
`;

async function restore(handler, platform = process.platform, execute = run) {
  if (!handler || typeof handler !== "string") return;
  const options = { timeout: 3000, windowsHide: true, maxBuffer: 4096 };
  if (
    platform === "darwin" &&
    path.posix.isAbsolute(handler) &&
    handler.endsWith(".app")
  ) {
    await execute(
      "/usr/bin/osascript",
      ["-l", "JavaScript", "-e", mac, handler],
      options,
    );
  } else if (
    platform === "win32" &&
    path.win32.isAbsolute(handler) &&
    /\.exe$/i.test(handler)
  ) {
    const exe = path.win32.join(
      process.env.SystemRoot || "C:\\Windows",
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    );
    await execute(
      exe,
      [
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(windows, "utf16le").toString("base64"),
      ],
      { ...options, env: { ...process.env, RELAY_HANDLER: handler } },
    );
  }
}

function providerOpener(
  app,
  shell,
  platform = process.platform,
  raise = restore,
) {
  let previous = 0;
  return async (link) => {
    const token = ++previous;
    await shell.openExternal(link, { activate: true });
    if (!["darwin", "win32"].includes(platform)) return;
    try {
      const { path } = await app.getApplicationInfoForProtocol(link);
      if (token === previous) await raise(path, platform);
    } catch {
      // The session link was already delivered. Never send it a second time.
    }
  };
}
module.exports = { providerOpener, restore };
