"use strict";
const $ = (q) => document.querySelector(q);
const dock = new URLSearchParams(location.search).get("mode") === "dock";
const panel = $(dock ? "#dock" : "#picker");
panel.hidden = false;
const input = $("input"),
  results = $("#results");
const colors = [
  "Needs you",
  "Failed",
  "Running",
  "Idle",
  "Unknown",
  "Finished",
];
const shapes = {
  sun: "M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10 M12 1v3 M12 20v3 M1 12h3 M20 12h3 M4 4l2 2 M18 18l2 2 M4 20l2-2 M18 6l2-2",
  hex: "M12 1 22 7v10l-10 6-10-6V7Z",
  terminal: "M2 4h20v16H2Z M6 9l3 3-3 3M12 15h5",
  tray: "M2 12 6 5h12l4 7v7H2Z M4 12h5l1.5 2h3l1.5-2h5l-3-5H7Z",
  gear: "M10 2h4l.6 2.5 2 .9 2.3-1.3 2.9 3-1.4 2.3.8 2 2.1.6v3l-2.7.7-.9 1.8 1 2.2-2.8 2.3-2.1-1.3-2 .6-.8 2.2H10l-.8-2.4-2-.8-2 1.1-2.7-2.9 1.3-2.1-.8-2L.8 14v-3.6l2.5-.7.9-2-1-2.1 2.9-2.5 2 1.4 1.4-.5Z M12 9a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 1 0 0-7.2",
  Idle: "M21 15A10 10 0 0 1 9 3a10 10 0 1 0 12 12Z",
  Running: "M2 10v4m5-9v14m5-18v22m5-17v12m5-8v4",
  Finished: "M3 12l6 6L21 5",
  Failed: "M5 5l14 14M5 19 19 5",
  "Needs you":
    "M12 5v8 M12 18v.5 M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 1 0 0-21",
  Unknown: "M4 12h16",
};
function icon(name) {
  const ns = "http://www.w3.org/2000/svg",
    svg = document.createElementNS(ns, "svg"),
    p = document.createElementNS(ns, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  p.setAttribute("d", shapes[name]);
  p.setAttribute("fill-rule", "evenodd");
  svg.classList.add(name.replace(" ", "-"));
  svg.append(p);
  return svg;
}
function element(tag, cls, text) {
  const e = document.createElement(tag);
  e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
let snapshot,
  matches = [],
  picked = "",
  tiles = [];
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const railArea = $(".rail");
let animationTimer;
function drawingEnabled() {
  return snapshot?.showDock && !snapshot.tucked && !document.hidden;
}
function draw(frame = false) {
  // When tucked, every button has zero geometry. Testing its position
  // would incorrectly treat every hidden session as visible.
  if (!drawingEnabled()) return;
  const animate = snapshot.animate && !reduced.matches;
  const now = performance.now();
  const t = animate ? now / 1000 : 0;
  const height = snapshot.compact ? 44 : 72;
  const top = Math.max(0, railArea.scrollTop);
  const start = Math.floor(top / height);
  const end = Math.min(
    tiles.length,
    Math.ceil((top + railArea.clientHeight) / height),
  );
  for (let i = start; i < end; i++) {
    const tile = tiles[i];
    const { canvas, b, row, seed } = tile;
    const over = b.matches(":hover");
    if (
      frame === true &&
      !over &&
      (row.status === "Idle" || row.status === "Unknown") &&
      now - tile.paintedAt < 190
    )
      continue;
    paintRobot(canvas, row, t + seed, over);
    tile.paintedAt = now;
  }
}
function syncAnimation() {
  const active = drawingEnabled() && snapshot.animate && !reduced.matches;
  if (active && !animationTimer)
    animationTimer = setInterval(() => draw(true), 1000 / 16);
  if (!active && animationTimer) {
    clearInterval(animationTimer);
    animationTimer = undefined;
  }
}
let hideTimer,
  previewTimer,
  holdUntil = 0,
  arriving;
function unpeek() {
  clearTimeout(previewTimer);
  relay.act("unpeek");
}
function scheduleHide() {
  clearTimeout(hideTimer);
  if (!snapshot?.autoHide || snapshot.tucked || !snapshot.showDock) return;
  hideTimer = setTimeout(
    () => {
      if (!panel.matches(":hover") && !document.hidden) relay.act("tuck");
    },
    Math.max(1250, holdUntil - performance.now()),
  );
}
function activityLabel(r) {
  if (r.status === "Needs you")
    return r.approval
      ? "Approval needed"
      : r.question
        ? "Question"
        : "Needs you";
  if (r.status === "Running") return r.preview?.label || "Running";
  return r.status;
}
function age(time) {
  if (!time) return "";
  const m = Math.floor((Date.now() - time) / 60000);
  return m < 1 ? "Now" : m < 60 ? m + "m" : Math.floor(m / 60) + "h";
}
function counter(rows) {
  const { compact } = snapshot;
  const pending = rows.filter((r) => r.status === "Needs you");
  const waiting = snapshot.pendingCount ?? pending.length;
  const unread =
    snapshot.unreadCount ?? rows.filter((r) => r.unread && !r.gone).length;
  if (snapshot.wide) {
    panel.classList.toggle("waiting", waiting > 0);
    $(".grid").hidden = true;
    $("#count").textContent = [
      unread ? "●  " + unread + " unread" : "",
      waiting ? waiting + " waiting" : "",
      rows.length + " sessions",
    ]
      .filter(Boolean)
      .join("   ·   ");
    $("#count").classList.toggle("has-unread", !!unread);
    return;
  }
  $("#count").classList.remove("has-unread");
  const slots = Math.round((innerHeight - 103) / (compact ? 44 : 72));
  panel.classList.toggle("waiting", waiting > 0);
  $(".grid").hidden = waiting > 0 || compact;
  $("#count").textContent = waiting
    ? (pending[0]?.question ? "?  " : "!  ") + waiting
    : rows.length > slots
      ? "+" + (rows.length - slots)
      : "All";
}
function createTile(id) {
  const b = element("button", "mini");
  const canvas = document.createElement("canvas");
  const label = element("small", "");
  const summary = element("span", "summary");
  const time = element("span", "time");
  b.dataset.id = id;
  b.append(
    canvas,
    label,
    summary,
    time,
    element("span", "open", "↗"),
    element("i", "dot"),
  );
  const peek = () => {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      if (!b.isConnected || b.disabled || !drawingEnabled()) return;
      const rect = b.getBoundingClientRect();
      relay.act("peek", { id: id, center: rect.y + rect.height / 2 });
    }, snapshot.hoverDelay);
  };
  b.onpointerenter = peek;
  b.onfocus = () => {
    if (b.matches(":focus-visible")) peek();
  };
  b.onblur = b.onpointerleave = unpeek;
  b.oncontextmenu = (event) => {
    event.preventDefault();
    clearTimeout(previewTimer);
    relay.act("details", id);
  };
  b.onclick = () => {
    clearTimeout(previewTimer);
    relay.act("jump", id);
  };
  return { b, canvas, label, summary, time };
}
function setText(node, value) {
  if (node.textContent !== value) node.textContent = value;
}
function rail(rows) {
  const { tucked, compact } = snapshot;
  if (tucked || !snapshot.showDock) clearTimeout(previewTimer);
  panel.classList.toggle("compact", compact);
  panel.classList.toggle("wide", snapshot.wide);
  panel.classList.toggle("tucked", tucked);
  $("#handle").hidden = !tucked;

  const area = railArea,
    offset = area.scrollTop;
  counter(rows);
  if (tucked || !snapshot.showDock) {
    arriving = null;
    syncAnimation();
    return;
  }
  // Preserve pointer capture, focus and the active card while fields change.
  const existing = new Map(tiles.map((t) => [t.row.id, t]));
  const reordered = rows.some((r, i) => tiles[i]?.row.id !== r.id);
  if (reordered && !snapshot.held) unpeek();
  const counts = new Map();
  for (const r of rows) counts.set(r.project, (counts.get(r.project) || 0) + 1);
  const focused = document.activeElement?.dataset.id;
  const ids = new Set(rows.map((r) => r.id));
  for (const tile of tiles) if (!ids.has(tile.row.id)) tile.b.remove();
  tiles = rows.map((r, i) => {
    const tile = existing.get(r.id) ?? createTile(r.id);
    const { b } = tile;
    const className =
      "mini status" + colors.indexOf(r.status) + (r.unread ? " unread" : "");
    if (b.className !== className) b.className = className;
    if (b.disabled !== !!r.gone) b.disabled = !!r.gone;
    const showProject =
      (snapshot.wide || r.provider !== "Codex") &&
      r.project &&
      counts.get(r.project) === 1 &&
      !/-[0-9a-f]{6,}$/i.test(r.project);
    const activity = activityLabel(r);
    setText(tile.label, showProject ? r.project : r.title);
    setText(tile.summary, activity);
    setText(tile.time, age(r.time));
    const description = [
      r.provider,
      r.title,
      r.project,
      activity,
      r.unread ? "Unread" : "",
      r.workingWhileWaiting ? "Running" : "",
      r.question,
      "Right-click for details",
    ]
      .filter(Boolean)
      .join(" · ");
    if (b.getAttribute("aria-label") !== description)
      b.setAttribute("aria-label", description);
    if (
      arriving?.changed.includes(r.id) &&
      snapshot.animate &&
      !reduced.matches
    )
      b.classList.add("arriving");
    if (area.children[i] !== b) area.insertBefore(b, area.children[i] ?? null);
    if (focused === r.id) b.focus({ preventScroll: true });
    tile.row = r;
    tile.seed = i * 1.27;
    return tile;
  });
  area.scrollTop = offset;
  const target =
    tiles.find(({ row }) => arriving?.alerts.includes(row.id)) ||
    tiles.find(
      ({ row }) =>
        row.status === "Running" && arriving?.changed.includes(row.id),
    );
  if (
    !snapshot.held &&
    (target || (reordered && rows[0]?.status === "Needs you"))
  )
    area.scrollTop = 0;
  arriving = null;
  syncAnimation();
  draw();
}
function choose(id, scroll) {
  picked = id;
  for (const b of results.querySelectorAll(".result")) {
    const current = b.dataset.id === picked;
    b.setAttribute("aria-selected", current);
    if (current) {
      input.setAttribute("aria-activedescendant", b.id);
      if (scroll) b.scrollIntoView({ block: "nearest" });
    }
  }
}
function pick(r) {
  if (!r) return;
  if (r.history) relay.act("history", r.title);
  else relay.act("pick", r.id);
}
function list(rows, reset) {
  const term = input.value.trim().toLowerCase();
  const visible = new Set(snapshot.recent);
  const recent = new Map(rows.map((r) => [r.id, r]));
  if (term)
    for (const e of snapshot.events)
      if (!recent.has(e.id)) recent.set(e.id, { ...e, history: true });
  matches = [...recent.values()].filter((r) =>
    term
      ? [r.title, r.provider, r.project, r.question, r.status]
          .join(" ")
          .toLowerCase()
          .includes(term)
      : visible.has(r.id),
  );
  $("#inbox span").textContent = rows.filter(
    (r) => r.status === "Needs you",
  ).length;
  const top = results.scrollTop;
  results.replaceChildren();
  input.removeAttribute("aria-activedescendant");
  if (!matches.length)
    results.append(
      element(
        "div",
        "empty",
        snapshot.ready ? "No matching sessions" : "Connecting…",
      ),
    );
  matches.forEach((r, i) => {
    const b = element("button", "result");
    b.dataset.id = r.id;
    b.id = "result-" + i;
    b.tabIndex = -1;
    b.setAttribute("role", "option");
    const glyph =
      r.provider === "Claude Code"
        ? "sun"
        : r.provider === "Codex"
          ? "hex"
          : "terminal";
    const provider = element("span", "provider " + glyph);
    provider.append(icon(glyph));
    const info = element("span", "info");
    info.append(
      element("b", "", r.title),
      element("small", "", r.provider + "  ·  " + r.project),
    );
    const status = element("span", "state status" + colors.indexOf(r.status));
    status.append(icon(r.status), r.history ? "History" : r.status);
    if (r.unread) status.prepend(element("i", "dot"));
    b.append(provider, info, status);
    b.title = r.title;
    b.onclick = () => pick(r);
    results.append(b);
  });
  results.scrollTop = reset ? 0 : top;
  choose(
    !reset && matches.some((r) => r.id === picked) ? picked : matches[0]?.id,
    false,
  );
}
function render(reset = false) {
  if (!snapshot) return;
  if (dock) rail(snapshot.rows);
  else list(snapshot.rows, reset);
}
if (dock) {
  const grip = $(".grip");
  grip.onpointerdown = (e) => {
    grip.setPointerCapture(e.pointerId);
    clearTimeout(hideTimer);
    relay.act("drag", e.clientY);
  };
  panel.onpointerenter = () => {
    clearTimeout(hideTimer);
    relay.act("hover-in");
  };
  relay.focus((action) => {
    if (action === "left") scheduleHide();
  });
  $("#searchDock").onclick = () => relay.act("switcher");
  setInterval(() => {
    if (drawingEnabled() && snapshot.wide)
      for (const tile of tiles) setText(tile.time, age(tile.row.time));
  }, 10000);
  panel.onpointerleave = () => {
    relay.act("hover-out");
    unpeek();
    scheduleHide();
  };
  $("#handle").onpointerenter = $("#handle").onclick = () =>
    relay.act("expand");
  grip.onpointermove = (e) => {
    if (grip.hasPointerCapture(e.pointerId)) relay.act("move");
  };
  grip.onlostpointercapture = () => {
    relay.act("save");
    scheduleHide();
  };
  grip.ondblclick = () => relay.act("center");
  $("#gear").append(icon("gear"));
  $("#gear").onclick = () => relay.act("settings");
  $("#more").onclick = () => relay.act("switcher");
  let lastHeight = innerHeight;
  window.onresize = () => {
    // Expansion changes width only. Robot canvases and slot counts stay fixed.
    if (lastHeight === innerHeight) return;
    lastHeight = innerHeight;
    if (snapshot) counter(snapshot.rows);
    draw();
  };
  $(".rail").onscroll = () => {
    unpeek();
    draw();
  };
  railArea.onpointerover = railArea.onpointerout = draw;
  reduced.onchange = document.onvisibilitychange = () => {
    syncAnimation();
    draw();
    scheduleHide();
  };
} else {
  $("#inbox").prepend(icon("tray"));
  $("#inbox").onclick = () => relay.act("inbox");
  $("#all").onclick = () => relay.act("all", input.value);
  $("#quit").onclick = () => relay.act("quit");
  input.oninput = () => render(true);
  window.onkeydown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      relay.act("dismiss");
    }
    if (e.target !== input || e.isComposing) return;
    if (e.key === "Enter") pick(matches.find((r) => r.id === picked));
    if (!["ArrowUp", "ArrowDown"].includes(e.key) || !matches.length) return;
    e.preventDefault();
    const idx =
      matches.findIndex((r) => r.id === picked) +
      (e.key === "ArrowUp" ? -1 : 1);
    choose(matches[Math.max(0, Math.min(matches.length - 1, idx))].id, true);
  };
  relay.focus(() => {
    input.value = "";
    render(true);
    input.focus();
  });
  input.focus();
}
function receive(next) {
  if (!next || JSON.stringify(next) === JSON.stringify(snapshot)) return;
  const reschedule =
    dock &&
    (!snapshot ||
      snapshot.autoHide !== next.autoHide ||
      snapshot.tucked !== next.tucked ||
      snapshot.showDock !== next.showDock ||
      (snapshot.arrival.seq !== next.arrival.seq && next.arrival.reveal));
  if (dock) {
    if (snapshot && snapshot.arrival.seq !== next.arrival.seq) {
      arriving = next.arrival;
      if (arriving.reveal) holdUntil = performance.now() + 4250;
    }
  }
  snapshot = next;
  render();
  if (reschedule) scheduleHide();
}
relay.observe(receive);
relay.read().then(receive);
