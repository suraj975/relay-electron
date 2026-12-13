const {
  app,
  BrowserWindow,
  ipcMain,
  screen,
  shell,
  globalShortcut,
  session,
  Menu,
} = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { Worker } = require("node:worker_threads");
const smoke = process.argv.includes("--smoke");
const demo = smoke || process.argv.includes("--demo");
const scanCheck = process.argv.includes("--scan-check");
if (smoke || scanCheck)
  app.setPath(
    "userData",
    fs.mkdtempSync(path.join(os.tmpdir(), "relay-test-")),
  );
app.setName("Relay Desktop");
let win,
  dock,
  worker,
  broker,
  ready = false;
const windows = new Set();
const settingsFile = path.join(app.getPath("userData"), "dock.json");
let settings = { on: false, right: false, fraction: 0.36 };
try {
  const p = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
  settings = {
    on: p.on === true,
    right: p.right === true,
    fraction: Number.isFinite(p.fraction)
      ? Math.max(0, Math.min(1, p.fraction))
      : 0.36,
  };
} catch {}
function save() {
  if (!demo) fs.writeFileSync(settingsFile, JSON.stringify(settings));
}
let data = { rows: [], warnings: [] },
  events = [],
  last = new Map();
function update(next) {
  const now = Date.now(),
    entries = new Map();
  for (const row of next.rows) {
    const old = last.get(row.id);
    if (old?.status !== row.status)
      events.unshift({
        id: row.id,
        title: row.title,
        project: row.project,
        provider: row.provider,
        status: row.status,
        at: demo ? row.time : now,
      });
    entries.set(row.id, { status: row.status });
  }
  last = entries;
  events = events
    .filter((e) => now - e.at < 1800000)
    .sort((a, b) => b.at - a.at)
    .slice(0, 400);
  data = next;
  ready = true;
  broadcast();
}
function snapshot() {
  return {
    ...data,
    rows: broker?.rows(data.rows) ?? data.rows,
    warnings: data.warnings.concat(broker?.warnings ?? []),
    events,
    demo,
    ready,
    showDock: settings.on,
  };
}
function broadcast() {
  for (const w of windows)
    if (!w.isDestroyed()) w.webContents.send("snapshot", snapshot());
}
function windowFor(panel) {
  const w = new BrowserWindow({
    width: panel ? 88 : 1260,
    height: panel ? 504 : 800,
    minWidth: panel ? 88 : 820,
    minHeight: panel ? 150 : 570,
    title: "Relay Desktop",
    show: false,
    frame: !panel,
    transparent: panel,
    alwaysOnTop: panel,
    skipTaskbar: panel,
    resizable: !panel,
    autoHideMenuBar: true,
    backgroundColor: panel ? "#00000000" : "#10141c",
    icon: path.join(__dirname, "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  windows.add(w);
  w.on("closed", () => windows.delete(w));
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e) => e.preventDefault());
  w.loadFile(path.join(__dirname, "index.html"), {
    query: { mode: panel ? "dock" : "studio" },
  });
  return w;
}
function position(display = screen.getPrimaryDisplay()) {
  if (!dock || dock.isDestroyed()) return;
  const a = display.workArea,
    h = Math.min(510, a.height - 16);
  dock.setBounds({
    x: settings.right ? a.x + a.width - 94 : a.x + 6,
    y: a.y + 8 + Math.round(settings.fraction * (a.height - h - 16)),
    width: 88,
    height: h,
  });
}
function toggleDock(on) {
  settings.on = on;
  if (on) {
    if (!dock || dock.isDestroyed()) {
      dock = windowFor(true);
      dock.on("closed", () => {
        dock = null;
        settings.on = false;
        broadcast();
      });
    }
    position();
    dock.showInactive();
  } else dock?.hide();
  save();
  broadcast();
}
function reveal(id) {
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (id) win.webContents.send("focus-session", id);
}
function trust(e) {
  return [...windows].some(
    (w) =>
      !w.isDestroyed() &&
      w.webContents === e.sender &&
      e.senderFrame === w.webContents.mainFrame,
  );
}
ipcMain.handle("read", (e) => (trust(e) ? snapshot() : null));
ipcMain.handle("decision", (e, id, behavior) => {
  if (
    !trust(e) ||
    e.sender !== win?.webContents ||
    demo ||
    !["allow", "deny", "defer"].includes(behavior)
  )
    return false;
  return broker?.decide(id, behavior) ?? false;
});
ipcMain.handle("action", async (e, type, id) => {
  if (!trust(e)) return false;
  if (type === "dock") {
    toggleDock(!settings.on);
    return true;
  }
  if (type === "move" && e.sender === dock?.webContents) {
    const p = screen.getCursorScreenPoint(),
      d = screen.getDisplayNearestPoint(p),
      a = d.workArea;
    settings.right = p.x > a.x + a.width / 2;
    settings.fraction = Math.max(
      0,
      Math.min(
        1,
        (p.y - a.y - 23) / Math.max(1, a.height - dock.getBounds().height - 16),
      ),
    );
    position(d);
    return true;
  }
  if (type === "save") {
    save();
    return true;
  }
  if (type === "show") {
    reveal(id);
    return true;
  }
  const row = snapshot().rows.find((r) => r.id === id);
  if (type === "open" && row?.link && !demo) {
    if (
      row.approval &&
      (e.sender !== win?.webContents || !broker.decide(id, "defer"))
    )
      return false;
    try {
      await shell.openExternal(row.link);
      return true;
    } catch {
      return false;
    }
  }
  return false;
});
async function verify(w) {
  const assert = require("node:assert/strict");
  const run = (s) => w.webContents.executeJavaScript(s);
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await delay(550);
  const snap = async (name) => {
    await delay(380);
    const png = await w.webContents.capturePage();
    assert(!png.isEmpty());
    const out = process.env.RELAY_SAMPLE_DIR;
    if (out) fs.writeFileSync(path.join(out, name + ".png"), png.toPNG());
  };
  assert.equal(await run('document.querySelectorAll(".session").length'), 9);
  await snap("overview");
  await run('document.querySelectorAll(".project")[1].click()');
  assert(await run('document.querySelectorAll(".session").length<9'));
  await run(
    'document.querySelector(".project").click();document.querySelector("#search").value="schema";document.querySelector("#search").dispatchEvent(new Event("input"))',
  );
  assert.equal(await run('document.querySelectorAll(".session").length'), 1);
  await run(
    'document.querySelector("#search").value="";document.querySelector("#search").dispatchEvent(new Event("input"));document.querySelector("#rooms").click()',
  );
  await delay(700);
  assert(await run('!!document.querySelector(".loft .agent")'));
  await snap("rooms");
  await run('document.querySelector("#timeline").click()');
  assert.equal(await run('document.querySelectorAll(".change").length'), 9);
  await snap("timeline");
  await run(
    'document.querySelector("#overview").click();document.querySelector(".session").click()',
  );
  assert(await run('document.querySelector("dialog").open'));
  assert(await run('!document.querySelector(".decisions")'));
  assert.equal(await run('relay.decide("sample-0","allow")'), false);
  toggleDock(true);
  for (let n = 0; n < 50 && dock.webContents.isLoading(); n++) await delay(100);
  await delay(500);
  assert.equal(
    await dock.webContents.executeJavaScript(
      'document.querySelectorAll(".mini").length',
    ),
    9,
  );
  toggleDock(false);
  console.log(
    "PASS rendered 9 samples, navigation, project and text filters, rooms, timeline, details and dock",
  );
}
app
  .whenReady()
  .then(async () => {
    session.defaultSession.setPermissionRequestHandler(
      (_web, _perm, callback) => callback(false),
    );
    session.defaultSession.setPermissionCheckHandler(() => false);
    if (demo) update(require("./demo.cjs")());
    else {
      if (process.platform === "win32" && !scanCheck)
        broker = require("./permissions.cjs").permissions(
          os.homedir(),
          broadcast,
        );
      worker = new Worker(path.join(__dirname, "worker.cjs"), {
        workerData: os.homedir(),
      });
      worker.on("message", (msg) => {
        update(msg);
        if (scanCheck) {
          console.log(
            "Local scan: rows",
            data.rows.length,
            "warnings",
            data.warnings.length,
          );
          app.exit(data.warnings.length ? 1 : 0);
        }
      });
      worker.on("error", () => {
        update({
          rows: [],
          warnings: ["Local scanner stopped. Restart Relay."],
        });
        if (scanCheck) app.exit(1);
      });
    }
    if (scanCheck) return;
    if (process.platform !== "darwin") Menu.setApplicationMenu(null);
    win = windowFor(false);
    win.once("ready-to-show", () => {
      win.show();
      if (settings.on && !demo) toggleDock(true);
    });
    win.on("closed", () => app.quit());
    screen.on("display-metrics-changed", () => position());
    if (!demo)
      globalShortcut.register("CommandOrControl+Shift+J", () =>
        reveal("search"),
      );
    if (smoke) {
      win.webContents.once("did-finish-load", () =>
        verify(win)
          .then(() => app.exit(0))
          .catch((e) => {
            console.error(e);
            app.exit(1);
          }),
      );
    }
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
app.on("will-quit", () => {
  broker?.close();
  globalShortcut.unregisterAll();
  worker?.terminate();
});
if (smoke || scanCheck) setTimeout(() => app.exit(2), 30000).unref();
