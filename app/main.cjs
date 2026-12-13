const {
  app,
  BrowserWindow,
  ipcMain,
  screen,
  shell,
  globalShortcut,
  session,
  Menu,
  Tray,
  nativeImage,
} = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { Worker } = require("node:worker_threads");
const smoke = process.argv.includes("--smoke");
const demo = smoke || process.argv.includes("--demo");
const scanCheck = process.argv.includes("--scan-check");
const trayMode = process.platform === "win32" && !demo && !scanCheck;
let quitting = false;
if (smoke || scanCheck)
  app.setPath(
    "userData",
    fs.mkdtempSync(path.join(os.tmpdir(), "relay-test-")),
  );
app.setName("Relay Desktop");
let win,
  dock,
  picker,
  tray,
  worker,
  broker,
  ready = false;
const windows = new Set();
const settingsFile = path.join(app.getPath("userData"), "dock.json");
let settings = {
  on: process.platform === "win32",
  right: false,
  fraction: 0.5,
  animate: true,
};
try {
  const p = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
  settings = {
    animate: p.animate !== false,
    display: p.display,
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
    animate: settings.animate,
  };
}
function broadcast() {
  const state = snapshot();
  if (settings.on && dock && !dock.isDestroyed())
    position(undefined, state.rows.length);
  if (tray) {
    const rows = state.rows,
      pending = rows.filter((r) => r.status === "Needs you").length;
    tray.setToolTip(
      "Relay · " + pending + " waiting · " + rows.length + " sessions",
    );
  }
  for (const w of windows)
    if (!w.isDestroyed()) w.webContents.send("snapshot", state);
}
function windowFor(mode) {
  const panel = mode !== "studio";
  const compact = mode === "dock";
  const w = new BrowserWindow({
    width: compact ? 82 : panel ? 510 : 1260,
    height: compact ? 535 : panel ? 542 : 800,
    minWidth: panel ? 0 : 820,
    minHeight: panel ? 0 : 570,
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
  w.loadFile(path.join(__dirname, panel ? "panels.html" : "index.html"), {
    query: { mode },
  });
  return w;
}
function position(
  display = screen.getAllDisplays().find((d) => d.id === settings.display) ||
    screen.getPrimaryDisplay(),
  count = snapshot().rows.length,
) {
  if (!dock || dock.isDestroyed()) return;
  const a = display.workArea,
    slots = Math.min(count, 6, Math.max(1, Math.floor((a.height - 132) / 72))),
    h = slots * 72 + 103;
  const next = {
    x: settings.right ? a.x + a.width - 88 : a.x + 6,
    y: a.y + 8 + Math.round(settings.fraction * (a.height - h - 16)),
    width: 82,
    height: h,
  };
  const current = dock.getBounds();
  // Fractional Windows display scales can round the width or height up by one.
  if (Object.keys(next).some((k) => Math.abs(current[k] - next[k]) > 1))
    dock.setBounds(next);
}
function switcher(beside = false) {
  if (picker?.isVisible()) {
    picker.hide();
    return;
  }
  if (!picker) {
    picker = windowFor("picker");
    picker.on("closed", () => {
      picker = null;
    });
    picker.on("blur", () => {
      if (!smoke) picker?.hide();
    });
  }
  const rail = beside && dock?.isVisible() ? dock.getBounds() : null;
  const area = (
    rail
      ? screen.getDisplayMatching(rail)
      : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  ).workArea;
  const width = Math.min(510, area.width - 16),
    height = Math.min(542, area.height - 16);
  const x = rail
    ? settings.right
      ? rail.x - width - 9
      : rail.x + rail.width + 9
    : area.x + (area.width - width) / 2;
  const y = rail
    ? rail.y + (rail.height - height) / 2
    : area.y + (area.height - height) / 2;
  const clamp = (v, start, travel) =>
    Math.round(Math.max(start + 6, Math.min(start + travel - 6, v)));
  picker.setBounds({
    x: clamp(x, area.x, area.width - width),
    y: clamp(y, area.y, area.height - height),
    width,
    height,
  });
  picker.show();
  picker.focus();
  picker.webContents.send("focus-session", "search");
}
function options() {
  Menu.buildFromTemplate([
    { label: "Find a session", click: () => switcher(true) },
    { label: "All sessions", click: () => reveal({ scope: "all", query: "" }) },
    { type: "separator" },
    {
      label: "Show dock",
      type: "checkbox",
      checked: settings.on,
      click: () => toggleDock(!settings.on),
    },
    {
      label: "Animate robots",
      type: "checkbox",
      checked: settings.animate,
      click: () => {
        settings.animate = !settings.animate;
        save();
        broadcast();
      },
    },
    {
      label: "Center dock",
      click: () => {
        settings.fraction = 0.5;
        position();
        save();
      },
    },
    { type: "separator" },
    { label: "Quit Relay", click: () => app.quit() },
  ]).popup();
}
function toggleDock(on) {
  settings.on = on;
  if (on) {
    if (!dock || dock.isDestroyed()) {
      dock = windowFor("dock");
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
function createStudio() {
  const studio = windowFor("studio");
  if (trayMode) {
    studio.on("minimize", () => studio.hide());
    studio.on("close", (e) => {
      if (quitting) return;
      e.preventDefault();
      studio.hide();
    });
  }
  studio.on("closed", () => {
    win = null;
    if (!trayMode) app.quit();
  });
  return studio;
}
function reveal(id) {
  picker?.hide();
  if (!win) {
    win = createStudio();
    // The first dock action can arrive before Studio has registered its IPC listeners.
    win.once("ready-to-show", () => reveal(id));
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (id) win.webContents.send("focus-session", id);
}
const navigation = require("./navigation.cjs");
function openProvider(row) {
  return navigation.openProvider(row, {
    demo,
    hasHandler: (link) =>
      !trayMode || !!app.getApplicationNameForProtocol(link),
    defer: (id) => broker?.decide(id, "defer"),
    open: (link) => shell.openExternal(link),
  });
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
  if (
    e.sender === dock?.webContents &&
    (type === "jump" || type === "details")
  ) {
    const row = snapshot().rows.find((r) => r.id === id);
    if (!row) return false;
    picker?.hide();
    if (type === "details" || demo) {
      reveal(row.id);
      return true;
    }
    return openProvider(row);
  }
  if (type === "switcher") {
    switcher(true);
    return true;
  }
  if (type === "settings") {
    options();
    return true;
  }
  if (type === "center") {
    settings.fraction = 0.5;
    position();
    save();
    return true;
  }
  if (e.sender === picker?.webContents) {
    if (type === "dismiss") {
      picker.hide();
      return true;
    }
    if (type === "quit") {
      app.quit();
      return true;
    }
    if (["all", "inbox", "history"].includes(type)) {
      reveal({
        scope: type,
        query: typeof id === "string" ? id.slice(0, 512) : "",
      });
      return true;
    }
    if (type === "pick") {
      const row = snapshot().rows.find((r) => r.id === id);
      if (!row) return false;
      picker.hide();
      if (!row.approval && !row.question && (await openProvider(row)))
        return true;
      reveal(row.id);
      return true;
    }
  }
  if (type === "dock") {
    toggleDock(!settings.on);
    return true;
  }
  if (type === "move" && e.sender === dock?.webContents) {
    const p = screen.getCursorScreenPoint(),
      d = screen.getDisplayNearestPoint(p),
      a = d.workArea;
    settings.right = p.x > a.x + a.width / 2;
    settings.display = d.id;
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
  if (type === "open" && e.sender === win?.webContents) {
    return openProvider(snapshot().rows.find((r) => r.id === id));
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
  const rail = (code) => dock.webContents.executeJavaScript(code);
  assert.equal(
    await rail('document.querySelectorAll(".mini canvas").length'),
    9,
  );
  await rail('document.querySelector("#more").click()');
  for (let i = 0; i < 50 && (!picker || picker.webContents.isLoading()); i++)
    await delay(100);
  await delay(350);
  const find = (code) => picker.webContents.executeJavaScript(code);
  assert.equal(await find('document.querySelectorAll(".result").length'), 7);
  assert.equal(
    await find('document.querySelector("#inbox span").textContent'),
    "1",
  );
  await find(
    'document.querySelector("input").value="schema";document.querySelector("input").dispatchEvent(new Event("input"))',
  );
  assert.equal(await find('document.querySelectorAll(".result").length'), 1);
  await find(
    'document.querySelector("input").value="";document.querySelector("input").dispatchEvent(new Event("input"));document.querySelector("input").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true}))',
  );
  assert.equal(
    await find('document.querySelector("[aria-selected=true]").id'),
    "result-1",
  );
  picker.hide();
  toggleDock(false);
  console.log(
    "PASS rendered 9 samples, navigation, project and text filters, rooms, timeline, details and dock",
  );
}
if (trayMode && !app.requestSingleInstanceLock()) app.quit();
else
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
      const quick = !smoke && process.argv.includes("--switcher");
      if ((!trayMode && !quick) || process.argv.includes("--studio")) {
        win = createStudio();
        win.once("ready-to-show", () => win.show());
      }
      if ((settings.on && !demo) || quick) toggleDock(true);
      if (quick) switcher(true);
      screen.on("display-metrics-changed", () => position());
      if (!demo) {
        globalShortcut.register("CommandOrControl+Shift+J", () => switcher());
        if (process.platform === "win32") {
          tray = new Tray(
            nativeImage
              .createFromPath(path.join(__dirname, "icon.png"))
              .resize({ width: 24, height: 24 }),
          );
          tray.setToolTip("Relay");
          tray.on("click", () => switcher());
          tray.on("right-click", options);
          app.on("second-instance", () => reveal({ scope: "all", query: "" }));
        }
      }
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
app.on("before-quit", () => {
  quitting = true;
});
app.on("window-all-closed", () => {
  if (!trayMode) app.quit();
});
app.on("will-quit", () => {
  tray?.destroy();
  tray = null;
  broker?.close();
  globalShortcut.unregisterAll();
  worker?.terminate();
});
if (smoke || scanCheck) setTimeout(() => app.exit(2), 30000).unref();
