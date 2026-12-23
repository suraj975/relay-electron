const {
  app,
  BrowserWindow,
  ipcMain,
  screen,
  nativeTheme,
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
const { isDeepStrictEqual } = require("node:util");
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
const rail = require("./dock.cjs");
const { Receipts } = require("./dock-activity.cjs");
const receiptFile = path.join(app.getPath("userData"), "read-results.json");
let receipts = new Receipts();
if (!demo && !scanCheck) {
  try {
    receipts = new Receipts(JSON.parse(fs.readFileSync(receiptFile, "utf8")));
  } catch {}
}
function saveReceipts() {
  if (!demo && !scanCheck) {
    try {
      fs.writeFileSync(receiptFile, JSON.stringify([...receipts.read]), {
        mode: 0o600,
      });
    } catch {
      console.warn("Unable to save Relay read markers");
    }
  }
}
function markRead(row) {
  if (row && receipts.mark(row)) {
    saveReceipts();
    broadcast();
  }
}
let settings = rail.preferences();
try {
  settings = rail.preferences(
    JSON.parse(fs.readFileSync(settingsFile, "utf8")),
  );
} catch {}
let preferencesWindow,
  preview,
  previewRow,
  tucked = false,
  dragOffset = null;
let hovering = false,
  hoverWide = false,
  previewInside = false,
  previewCenter = 0,
  leaveTimer,
  peekTimer,
  hoverTimer,
  resizeTimer,
  renderedRows = [];
function isWide() {
  return (
    settings.expansion === "always" ||
    (settings.expansion === "hover" && hoverWide)
  );
}
function enterDock() {
  clearTimeout(leaveTimer);
  if (hovering) return;
  hovering = true;
  if (settings.expansion === "hover" && !tucked)
    hoverTimer = setTimeout(() => {
      if (!hovering || dragOffset !== null || tucked) return;
      hoverWide = true;
      position(undefined, true);
      broadcast(true);
    }, settings.hoverDelay);
}
function leaveDock() {
  clearTimeout(leaveTimer);
  leaveTimer = setTimeout(() => {
    if (previewInside || dragOffset !== null) return;
    hovering = false;
    clearTimeout(hoverTimer);
    hidePreview();
    const shrink = hoverWide;
    hoverWide = false;
    if (shrink) position(undefined, true);
    broadcast(true);
    dock?.webContents.send("focus-session", "left");
  }, 240);
}
let previousRows = [],
  arrival = { seq: 0, changed: [], alerts: [] },
  toggleAvailable = true;
function save() {
  if (!demo) fs.writeFileSync(settingsFile, JSON.stringify(settings));
}
let data = { rows: [], warnings: [] },
  events = [],
  last = new Map(),
  nextExpiry = Infinity;
function update(next) {
  const now = Date.now();
  // Continue scanning at full speed, but don't re-sort and send identical
  // snapshots. Events and finished rows can expire without a provider update.
  if (ready && now < nextExpiry && isDeepStrictEqual(next, data)) return;
  const entries = new Map();
  nextExpiry = Infinity;
  for (const row of next.rows) {
    const old = last.get(row.id);
    if (row.status === "Finished" && row.time + 1800000 > now)
      nextExpiry = Math.min(nextExpiry, row.time + 1800000);
    if (old?.status !== row.status)
      events.unshift({
        id: row.id,
        title: row.title,
        project: row.project,
        provider: row.provider,
        status: row.status,
        at: demo ? row.time : now,
      });
    const use = rail.trackUse(old, row, now);
    entries.set(row.id, use);
  }
  last = entries;
  if (receipts.resetRunning(next.rows)) saveReceipts();
  events = events
    .filter((e) => now - e.at < 1800000)
    .sort((a, b) => b.at - a.at)
    .slice(0, 400);
  if (events.length)
    nextExpiry = Math.min(nextExpiry, events.at(-1).at + 1800000);
  data = next;
  ready = true;
  broadcast();
}
function snapshot() {
  return {
    ...data,
    rows: (broker?.rows(data.rows) ?? data.rows).map((r) =>
      receipts.unread(r)
        ? { ...r, unread: true }
        : r.status === "Running"
          ? { ...r, runningSince: last.get(r.id)?.runningSince }
          : r,
    ),
    warnings: data.warnings.concat(broker?.warnings ?? []),
    events,
    demo,
    ready,
    showDock: settings.on,
    animate: settings.animate,
  };
}
function dockState(state) {
  return {
    rows: rail.dockRows(state.rows, settings.filter),
    animate: settings.animate,
    compact: settings.compact,
    wide: isWide(),
    hoverDelay: settings.hoverDelay,
    freezeOrder: settings.freezeOrder,
    autoHide: settings.autoHide,
    tucked,
    arrival,
    showDock: settings.on,
  };
}
function panelState(sender, state) {
  if (sender === dock?.webContents) {
    const view = dockState(state);
    const sorted = rail.ordered(view.rows, last);
    renderedRows =
      hovering && settings.freezeOrder
        ? rail.frozen(sorted, renderedRows).slice(0, renderedRows.length)
        : sorted;
    return {
      ...view,
      rows: renderedRows,
      pendingCount: sorted.filter((r) => r.status === "Needs you").length,
      unreadCount: sorted.filter((r) => r.unread).length,
      held: hovering && settings.freezeOrder,
    };
  }
  if (sender === picker?.webContents) {
    const rows = rail.ordered(state.rows, last);
    return {
      ...state,
      rows,
      recent: rail.dockRows(rows, "All").map((r) => r.id),
    };
  }
  return state;
}
function configState() {
  return {
    settings,
    toggleAvailable,
    displays: screen.getAllDisplays().map((d, i) => ({
      id: d.id,
      name: d.label || "Display " + (i + 1),
    })),
  };
}
// A hidden picker or minimized Studio needs just the latest snapshot when
// restored. Send it before any pending focus/selection command.
const stale = new WeakSet();
function catchUp(w) {
  if (!stale.delete(w)) return;
  w.webContents.send("snapshot", panelState(w.webContents, snapshot()));
}
function broadcast(dockOnly = false) {
  const state = snapshot();
  const delta = rail.arrivals(
    rail.dockRows(previousRows, settings.filter),
    rail.dockRows(state.rows, settings.filter),
  );
  previousRows = state.rows;
  if (delta.changed.length) {
    arrival = { ...delta, seq: arrival.seq + 1 };
    if (delta.reveal) tucked = false;
  }
  if (previewRow) {
    const fresh = dockState(state).rows.find((r) => r.id === previewRow.id);
    if (!fresh) hidePreview();
    else if (JSON.stringify(fresh) !== JSON.stringify(previewRow)) {
      previewRow = fresh;
      placePreview();
      preview.webContents.send("snapshot", fresh);
    }
  }
  if (settings.on && dock && !dock.isDestroyed() && dragOffset === null)
    position(undefined, false, state);
  if (tray && !dockOnly) {
    const rows = state.rows,
      pending = rows.filter((r) => r.status === "Needs you").length;
    tray.setToolTip(
      "Relay · " + pending + " waiting · " + rows.length + " sessions",
    );
  }
  for (const w of windows) {
    if (w.isDestroyed() || w === preview || w === preferencesWindow) continue;
    if (dockOnly && w !== dock) continue;
    if (!w.isVisible() || w.isMinimized()) {
      stale.add(w);
      continue;
    }
    stale.delete(w);
    w.webContents.send("snapshot", panelState(w.webContents, state));
  }
}
function windowFor(mode) {
  const prefs = mode === "preferences",
    peek = mode === "preview";
  const panel = mode !== "studio";
  const compact = mode === "dock";
  const w = new BrowserWindow({
    width: prefs ? 480 : peek ? 340 : compact ? 82 : panel ? 510 : 1260,
    useContentSize: prefs,
    height: prefs
      ? Math.min(756, screen.getPrimaryDisplay().workArea.height - 60)
      : peek
        ? 252
        : compact
          ? 535
          : panel
            ? 542
            : 800,
    minWidth: panel ? 0 : 820,
    minHeight: panel ? 0 : 570,
    title: prefs ? "Floating dock" : "Relay Desktop",
    show: false,
    frame: !panel || prefs,
    focusable: !peek,
    transparent: panel && !prefs,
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
  w.on("show", () => catchUp(w));
  w.on("restore", () => catchUp(w));
  w.on("closed", () => windows.delete(w));
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e) => e.preventDefault());
  w.loadFile(
    path.join(
      __dirname,
      prefs || peek ? "dock-tools.html" : panel ? "panels.html" : "index.html",
    ),
    {
      query: { mode },
    },
  );
  return w;
}
function position(
  display = screen.getAllDisplays().find((d) => d.id === settings.display) ||
    screen.getPrimaryDisplay(),
  animate = false,
  state,
) {
  if (!dock || dock.isDestroyed() || (resizeTimer && !animate)) return;
  const next = rail.bounds(
    display.workArea,
    settings,
    hovering && settings.freezeOrder
      ? renderedRows.length
      : dockState(state ?? snapshot()).rows.length,
    tucked,
    isWide(),
  );
  const current = dock.getBounds();
  if (
    animate &&
    settings.animate &&
    !nativeTheme.prefersReducedMotion &&
    current.width !== next.width
  ) {
    clearInterval(resizeTimer);
    const start = Date.now();
    resizeTimer = setInterval(() => {
      const t = Math.min(1, (Date.now() - start) / 170);
      if (t >= 1 || !dock || dock.isDestroyed() || dragOffset !== null) {
        clearInterval(resizeTimer);
        resizeTimer = null;
        if (dragOffset === null) position();
        placePreview();
        return;
      }
      const width = Math.round(
        next.width + (current.width - next.width) * Math.pow(1 - t, 3),
      );
      if (width === dock.getBounds().width) return;
      dock.setBounds({
        ...next,
        width,
        x: settings.right ? next.x + next.width - width : next.x,
      });
      placePreview();
    }, 16);
    return;
  }
  // Fractional Windows display scales can round the width or height up by one.
  if (Object.keys(next).some((k) => Math.abs(current[k] - next[k]) > 1))
    dock.setBounds(next);
}
function hidePreview() {
  clearTimeout(peekTimer);
  if (previewInside) {
    previewInside = false;
    leaveDock();
  }
  previewRow = null;
  preview?.hide();
}
function showPreview({ id, center } = {}) {
  hidePreview();
  if (
    !dock?.isVisible() ||
    tucked ||
    dragOffset !== null ||
    picker?.isVisible() ||
    !Number.isFinite(center)
  )
    return;
  const row = dockState(snapshot()).rows.find((r) => r.id === id);
  if (!row) return;
  previewCenter = center;
  previewRow = row;
  if (!preview) {
    preview = windowFor("preview");
    if (smoke) preview.setIgnoreMouseEvents(true);
    preview.on("closed", () => {
      preview = null;
      previewRow = null;
    });
  }
  placePreview();
  preview.webContents.send("snapshot", row);
}
function placePreview() {
  if (!dock || !preview || !previewRow) return;
  const rect = dock.getBounds(),
    area = screen.getDisplayMatching(rect).workArea;
  const row = previewRow;
  const height = row.question
    ? 265
    : row.status === "Finished"
      ? 268
      : row.status === "Running"
        ? 274
        : 190;
  const next = rail.beside(
    area,
    rect,
    settings.right,
    previewCenter,
    340,
    height,
  );
  const current = preview.getBounds();
  if (Object.keys(next).some((key) => next[key] !== current[key]))
    preview.setBounds(next);
}
function openSettings() {
  hidePreview();
  if (!preferencesWindow) {
    preferencesWindow = windowFor("preferences");
    preferencesWindow.on("closed", () => {
      preferencesWindow = null;
    });
  }
  preferencesWindow.show();
  preferencesWindow.focus();
}
function notifySettings() {
  preferencesWindow?.webContents.send("snapshot", configState());
}
function switcher(beside = false) {
  hidePreview();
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
  catchUp(picker);
  picker.show();
  picker.focus();
  picker.webContents.send("focus-session", "search");
}
function options() {
  Menu.buildFromTemplate([
    { label: "Dock settings…", click: openSettings },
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
        notifySettings();
        save();
        broadcast();
      },
    },
    {
      label: "Center dock",
      click: () => {
        settings.fraction = 0.5;
        notifySettings();
        position();
        save();
      },
    },
    { type: "separator" },
    { label: "Quit Relay", click: () => app.quit() },
  ]).popup();
}
function toggleDock(on) {
  hovering = hoverWide = previewInside = false;
  clearTimeout(leaveTimer);
  clearTimeout(hoverTimer);
  clearInterval(resizeTimer);
  resizeTimer = null;
  settings.on = on;
  tucked = false;
  dragOffset = null;
  hidePreview();
  notifySettings();
  if (on) {
    if (!dock || dock.isDestroyed()) {
      dock = windowFor("dock");
      // Real pointer events can open a different card before the synthetic hover.
      if (smoke) dock.setIgnoreMouseEvents(true);
      dock.on("closed", () => {
        dock = null;
        if (quitting) return;
        hidePreview();
        settings.on = false;
        notifySettings();
        save();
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
  catchUp(win);
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (id) win.webContents.send("focus-session", id);
}
const navigation = require("./navigation.cjs");
const openSessionLink = require("./restore.cjs").providerOpener(app, shell);
async function openProvider(row) {
  if (
    !demo &&
    process.platform === "win32" &&
    row?.provider === "Terminal" &&
    row.host
  )
    return require("./terminals.cjs").focus(row.id);

  return navigation.openProvider(row, {
    demo,
    hasHandler: (link) =>
      !trayMode || !!app.getApplicationNameForProtocol(link),
    defer: (id) => broker?.decide(id, "defer"),
    open: openSessionLink,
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
ipcMain.handle("read", (e) => {
  if (!trust(e)) return null;
  if (e.sender === preview?.webContents) return previewRow;
  if (e.sender === preferencesWindow?.webContents) return configState();
  return panelState(e.sender, snapshot());
});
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
  if (e.sender === preview?.webContents) {
    if (!previewRow || id !== previewRow.id) return false;
    if (type === "preview-enter") {
      clearTimeout(peekTimer);
      previewInside = true;
      enterDock();
      return true;
    }
    if (type === "preview-leave") {
      previewInside = false;
      leaveDock();
      return true;
    }
    if (type === "mark-read" || type === "preview-open") {
      const row = dockState(snapshot()).rows.find((r) => r.id === id);
      if (!row) return false;
      markRead(row);
      if (type === "mark-read") return true;
      hidePreview();
      return navigation.activate(row, {
        details: false,
        demo,
        openProvider,
        reveal,
      });
    }
    // A newly loaded window can be ready before the asynchronous row arrives.
    // Ignore late renders after the pointer moved off this robot.
    if (type !== "preview-ready") return false;
    if (!preview.isVisible()) preview.showInactive();
    return true;
  }
  if (e.sender === preferencesWindow?.webContents) {
    if (type === "close") {
      preferencesWindow.close();
      return true;
    }
    if (type === "studio") {
      preferencesWindow.close();
      reveal({ scope: "all", query: "" });
      return true;
    }
    if (type === "quit") {
      app.quit();
      return true;
    }
    if (type === "reset") settings = rail.preferences({ on: true });
    else if (type === "configure" && id && typeof id === "object")
      settings = rail.preferences({ ...settings, ...id });
    else return false;
    toggleDock(settings.on);
    return true;
  }
  if (e.sender === dock?.webContents) {
    if (type === "hover-in") {
      enterDock();
      return true;
    }
    if (type === "hover-out") {
      leaveDock();
      return true;
    }
    if (type === "peek") {
      showPreview(id);
      return true;
    }
    if (type === "unpeek") {
      clearTimeout(peekTimer);
      peekTimer = setTimeout(() => {
        if (!previewInside) hidePreview();
      }, 240);
      return true;
    }
    if (type === "tuck" || type === "expand") {
      if (!settings.autoHide || !settings.on || dragOffset !== null)
        return false;
      if (type === "tuck" && previewInside) return false;
      tucked = type === "tuck";
      hoverWide = false;
      hovering = false;
      clearTimeout(hoverTimer);
      if (!tucked) enterDock();
      hidePreview();
      broadcast(true);
      return true;
    }
    if (type === "drag" && Number.isFinite(id)) {
      clearTimeout(hoverTimer);
      hidePreview();
      dragOffset = Math.min(30, Math.max(0, id));
      return true;
    }
  }
  if (
    e.sender === dock?.webContents &&
    (type === "jump" || type === "details")
  ) {
    const row = snapshot().rows.find((r) => r.id === id);
    if (!row) return false;
    markRead(row);
    picker?.hide();
    hidePreview();
    return navigation.activate(row, {
      details: type === "details",
      demo,
      openProvider,
      reveal,
    });
  }
  if (type === "switcher") {
    switcher(true);
    return true;
  }
  if (type === "settings") {
    openSettings();
    return true;
  }
  if (type === "center") {
    hidePreview();
    settings.fraction = 0.5;
    notifySettings();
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
      markRead(row);
      picker.hide();
      return navigation.activate(row, {
        details: !!row.question,
        demo,
        openProvider,
        reveal,
      });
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
        (p.y - a.y - 8 - (dragOffset ?? 15)) /
          Math.max(1, a.height - dock.getBounds().height - 16),
      ),
    );
    position(d);
    return true;
  }
  if (type === "save" && e.sender === dock?.webContents) {
    dragOffset = null;
    const mouse = screen.getCursorScreenPoint(),
      rect = dock.getBounds();
    if (
      mouse.x < rect.x ||
      mouse.x >= rect.x + rect.width ||
      mouse.y < rect.y ||
      mouse.y >= rect.y + rect.height
    )
      leaveDock();
    notifySettings();
    position();
    save();
    return true;
  }
  if (type === "open" && e.sender === win?.webContents) {
    const row = snapshot().rows.find((r) => r.id === id);
    const opened = await openProvider(row);
    if (opened) markRead(row);
    return opened;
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
  async function waitFor(condition, message) {
    for (let i = 0; i < 80; i++) {
      if (await condition()) return;
      await delay(60);
    }
    assert.fail(message);
  }
  const capture = async (panel, name) => {
    if (!process.env.RELAY_SAMPLE_DIR) return;
    await delay(250);
    fs.writeFileSync(
      path.join(process.env.RELAY_SAMPLE_DIR, name + ".png"),
      (await panel.webContents.capturePage()).toPNG(),
    );
  };
  await rail(
    'document.querySelector(".mini").dispatchEvent(new PointerEvent("pointerenter"))',
  );
  await waitFor(
    () =>
      previewRow?.id === data.rows[0].id &&
      preview?.isVisible() &&
      !preview.webContents.isLoading(),
    "hover preview",
  );
  assert.equal(
    await preview.webContents.executeJavaScript(
      'document.querySelector("#question").textContent',
    ),
    data.rows[0].question,
  );
  await capture(preview, "preview");
  const card = (code) => preview.webContents.executeJavaScript(code);
  await rail(
    'document.querySelector("#dock").dispatchEvent(new PointerEvent("pointerenter"))',
  );
  await waitFor(
    () => Math.abs(dock.getBounds().width - 332) <= 1,
    "hover expands",
  );
  await rail(
    'document.querySelector("[data-id=sample-1]").dispatchEvent(new PointerEvent("pointerenter"))',
  );
  await waitFor(
    () => card('document.querySelector("progress")?.value===18'),
    "measured progress",
  );
  await capture(dock, "expanded");
  await capture(preview, "live");
  const beforeHover = data;
  update({
    ...data,
    rows: data.rows.map((r, i) =>
      i === 1
        ? { ...r, preview: { ...r.preview, completed: 21 } }
        : i === 7
          ? { ...r, status: "Needs you" }
          : r,
    ),
  });
  await waitFor(
    () => card('document.querySelector("progress")?.value===21'),
    "progress updates while hovering",
  );
  assert.equal(
    await rail('document.querySelector(".mini").dataset.id'),
    "sample-0",
  );
  update(beforeHover);
  await rail(
    'document.querySelector("[data-id=sample-5]").dispatchEvent(new PointerEvent("pointerenter"))',
  );
  await waitFor(
    () => card('!document.querySelector("#markRead").hidden'),
    "unread preview",
  );
  await rail(
    'document.querySelector("#dock").dispatchEvent(new PointerEvent("pointerleave"))',
  );
  await card(
    'document.querySelector("#preview").dispatchEvent(new PointerEvent("pointerenter"))',
  );
  await delay(320);
  assert(preview.isVisible());
  await capture(preview, "result");
  await card('document.querySelector("#markRead").click()');
  await waitFor(
    () =>
      rail(
        '!document.querySelector("[data-id=sample-5]").classList.contains("unread")',
      ),
    "clear unread",
  );
  await card(
    'document.querySelector("#preview").dispatchEvent(new PointerEvent("pointerleave"))',
  );
  await waitFor(
    () => !preview.isVisible() && Math.abs(dock.getBounds().width - 82) <= 1,
    "collapse after card exit",
  );
  await rail(
    'document.querySelector(".mini").dispatchEvent(new PointerEvent("pointerenter"))',
  );
  await waitFor(
    () => preview?.isVisible() && previewRow?.id === "sample-0",
    "preview again",
  );
  await rail('window.hoveredButton = document.querySelector(".mini"); true');
  update({
    ...data,
    rows: data.rows.map((r, i) =>
      i === 0 ? { ...r, time: r.time + 1000 } : r,
    ),
  });
  await waitFor(
    () => rail("snapshot.rows[0].time === " + data.rows[0].time),
    "live timestamp refresh",
  );
  assert(
    await rail('window.hoveredButton === document.querySelector(".mini")'),
  );
  assert(preview.isVisible());
  await rail('document.querySelector("#gear").click()');
  await waitFor(
    () =>
      preferencesWindow?.isVisible() &&
      !preferencesWindow.webContents.isLoading(),
    "dock settings",
  );
  const prefs = (code) => preferencesWindow.webContents.executeJavaScript(code);
  await waitFor(
    () => prefs('document.querySelector("#on").checked'),
    "enabled dock",
  );
  await capture(preferencesWindow, "dock-settings");
  await prefs(
    'document.querySelector("#expansion").value="always";document.querySelector("#expansion").dispatchEvent(new Event("change"))',
  );
  await waitFor(
    () => Math.abs(dock.getBounds().width - 332) <= 1,
    "always expanded",
  );
  await prefs(
    'document.querySelector("#expansion").value="never";document.querySelector("#expansion").dispatchEvent(new Event("change"))',
  );
  await waitFor(
    () => Math.abs(dock.getBounds().width - 82) <= 1,
    "compact only",
  );
  await prefs('document.querySelector("#freezeOrder").click()');
  await waitFor(() => !settings.freezeOrder, "live reordering");
  await prefs(
    'document.querySelector("#hoverDelay").value=100;document.querySelector("#hoverDelay").dispatchEvent(new Event("change"))',
  );
  await waitFor(() => settings.hoverDelay === 100, "delay settings");
  await prefs('document.querySelector("#right button:last-child").click()');
  await waitFor(() => settings.right, "move to right edge");
  await prefs('document.querySelector("#filter button:nth-child(2)").click()');
  await waitFor(
    () => rail('document.querySelectorAll(".mini").length===5'),
    "active filter",
  );
  await prefs('document.querySelector("#compact button").click()');
  await waitFor(
    () => rail('document.querySelector("#dock").classList.contains("compact")'),
    "compact dock",
  );
  assert(Math.abs(dock.getBounds().width - 54) <= 1);
  await prefs('document.querySelector("#filter button:last-child").click()');
  await waitFor(
    () => rail('document.querySelectorAll(".mini").length===2'),
    "alerts filter",
  );
  await capture(dock, "compact");
  await prefs('document.querySelector("#autoHide").click()');
  await waitFor(() => settings.autoHide, "auto-hide enabled");
  await rail('relay.act("tuck")');
  await waitFor(
    () => rail('!document.querySelector("#handle").hidden'),
    "edge handle",
  );
  assert(
    await rail("animationTimer === undefined"),
    "tucked dock stops drawing",
  );
  // A title may change while the dock is hidden. Reuse those buttons on expand.
  update({
    ...data,
    rows: data.rows.map((r, i) =>
      i === 0 ? { ...r, title: "Renamed while hidden" } : r,
    ),
  });
  await waitFor(
    () =>
      rail(
        'snapshot.tucked && snapshot.rows[0].title==="Renamed while hidden"',
      ),
    "hidden dock refresh",
  );
  await rail('document.querySelector("#handle").click()');
  await waitFor(() => rail("!snapshot.tucked"), "reveal from edge");
  await rail(
    'document.querySelector(".mini").dispatchEvent(new PointerEvent("pointerenter"))',
  );
  await waitFor(
    () => preview?.isVisible() && previewRow?.title === "Renamed while hidden",
    "preview after expanding refreshed dock",
  );
  await rail('relay.act("tuck")');
  await waitFor(() => tucked, "collapse again");
  const original = data;
  update({
    ...data,
    rows: data.rows.map((r, i) =>
      i === 0 ? { ...r, questionId: "second" } : r,
    ),
  });
  await waitFor(
    () =>
      rail(
        'document.querySelector("#handle").hidden && snapshot.rows[0].questionId==="second"',
      ),
    "repeat question reveal",
  );
  assert(!tucked);
  update(original);
  await prefs('document.querySelector("#reset").click()');
  await waitFor(
    () =>
      rail(
        'document.querySelectorAll(".mini").length===9 && !snapshot.compact',
      ),
    "restore dock defaults",
  );
  await prefs('document.querySelector("#close").click()');
  update({
    ...data,
    rows: data.rows.map((r, i) => {
      if (i === 0)
        return {
          ...r,
          status: "Finished",
          question: undefined,
          choices: undefined,
        };
      if (i === 1) return { ...r, status: "Needs you", question: "Continue?" };
      if (i === 2) return { ...r, time: Date.now() };
      return r;
    }),
  });
  await waitFor(
    () =>
      rail(
        'document.querySelector(".mini").dataset.id === "sample-1" && document.querySelector("#count").textContent.includes("?")',
      ),
    "new question moves to the front and lights the counter",
  );
  const readOrder = () =>
    rail('Array.from(document.querySelectorAll(".mini"), b => b.dataset.id)');
  const dockIds = await readOrder();
  assert.deepEqual(
    dockIds,
    [1, 2, 0, 3, 4, 5, 6, 7, 8].map((i) => "sample-" + i),
  );
  update({
    ...data,
    rows: data.rows.map((r, i) =>
      i === 3 ? { ...r, status: "Finished", time: Date.now() } : r,
    ),
  });
  await waitFor(
    () =>
      rail(
        'document.querySelector(".mini[data-id=sample-3]").classList.contains("status5")',
      ),
    "lower session shows its completion in place",
  );
  assert.deepEqual(await readOrder(), dockIds);
  await rail('document.querySelector("#more").click()');
  for (let i = 0; i < 50 && (!picker || picker.webContents.isLoading()); i++)
    await delay(100);
  await delay(350);
  const find = (code) => picker.webContents.executeJavaScript(code);
  assert.deepEqual(
    await find(
      'Array.from(document.querySelectorAll(".result"), b => b.dataset.id)',
    ),
    dockIds,
  );
  await find(
    'document.querySelector("input").value="finished";document.querySelector("input").dispatchEvent(new Event("input"))',
  );
  assert.deepEqual(
    await find(
      'Array.from(document.querySelectorAll(".result"), b => b.dataset.id)',
    ),
    ["sample-0", "sample-3", "sample-5", "sample-8"],
  );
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
  // Unchanged polls are silent. Hidden windows must catch up before a jump.
  await rail("window.polls = 0; relay.observe(() => window.polls++); true");
  await run("window.polls = 0; relay.observe(() => window.polls++); true");
  w.hide();
  update(structuredClone(data));
  const fresh = {
    ...data,
    rows: data.rows.map((row, i) =>
      i === 0 ? { ...row, title: "Updated while hidden" } : row,
    ),
  };
  update(fresh);
  await waitFor(
    () => rail("snapshot.rows.some(r => r.title === 'Updated while hidden')"),
    "visible dock still updates",
  );
  assert.equal(await rail("window.polls"), 1);
  assert.equal(await run("window.polls"), 0);
  reveal(fresh.rows[0].id);
  await waitFor(
    () =>
      run(
        "document.querySelector('#details h2')?.textContent === 'Updated while hidden'",
      ),
    "restored Studio focuses the latest session",
  );
  assert.equal(await run("window.polls"), 1);
  toggleDock(false);
  console.log(
    "PASS rendered 9 samples, navigation, project and text filters, rooms, timeline, details, dock settings, preview and repeated alerts",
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
          broker = require("./permissions.cjs").permissions(os.homedir(), () =>
            broadcast(),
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
      for (const event of [
        "display-metrics-changed",
        "display-added",
        "display-removed",
      ])
        screen.on(event, () => {
          hidePreview();
          position();
          notifySettings();
        });
      if (!demo) {
        globalShortcut.register("CommandOrControl+Shift+J", () => switcher());
        toggleAvailable = globalShortcut.register(
          "CommandOrControl+Shift+D",
          () => toggleDock(!settings.on),
        );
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
