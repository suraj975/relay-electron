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
function draw() {
  if (document.hidden) return;
  const animate = snapshot?.animate !== false && !reduced.matches;
  const t = animate ? performance.now() / 1000 : 0;
  for (const { canvas, b, row, seed } of tiles) {
    if (
      b.offsetTop + b.offsetHeight < $(".rail").scrollTop ||
      b.offsetTop > $(".rail").scrollTop + $(".rail").clientHeight
    )
      continue;
    paintRobot(canvas, row, t + seed, b.matches(":hover"));
  }
}
function rail(rows) {
  const area = $(".rail"),
    offset = area.scrollTop;
  const waiting = rows.filter((r) => r.status === "Needs you").length;
  const slots = Math.round((innerHeight - 103) / 72);
  panel.classList.toggle("waiting", waiting > 0);
  $(".grid").hidden = waiting > 0;
  $("#count").textContent = waiting
    ? (rows[0].question ? "?  " : "!  ") + waiting
    : rows.length > slots
      ? "+" + (rows.length - slots)
      : "All";
  const counts = new Map();
  for (const r of rows) counts.set(r.project, (counts.get(r.project) || 0) + 1);
  const focused = document.activeElement?.dataset.id;
  area.replaceChildren();
  tiles = rows.map((r, i) => {
    const b = element("button", "mini status" + colors.indexOf(r.status));
    b.dataset.id = r.id;
    const caption =
      !r.project ||
      counts.get(r.project) > 1 ||
      /-[0-9a-f]{6,}$/i.test(r.project)
        ? r.title
        : r.project;
    const canvas = document.createElement("canvas");
    const label = element("small", "", caption);
    b.append(canvas, label);
    b.title = [r.provider, r.title, r.status, r.question]
      .filter(Boolean)
      .join(" · ");
    b.setAttribute("aria-label", b.title);
    b.title += "\nRight-click for details";
    b.oncontextmenu = (event) => {
      event.preventDefault();
      relay.act("details", r.id);
    };
    b.onclick = async () => {
      const opened = await relay.act("jump", r.id);
      if (opened) return;
      label.textContent = r.link ? "Can't open" : "No link";
      setTimeout(() => {
        label.textContent = caption;
      }, 2200);
    };
    area.append(b);
    if (focused === r.id) b.focus({ preventScroll: true });
    return { canvas, b, row: r, seed: i * 1.27 };
  });
  area.scrollTop = offset;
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
      : r.status !== "Finished",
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
  const rows = snapshot.rows
    .slice()
    .sort(
      (a, b) =>
        colors.indexOf(a.status) - colors.indexOf(b.status) || b.time - a.time,
    );
  if (dock) rail(rows);
  else list(rows, reset);
}
if (dock) {
  const grip = $(".grip");
  grip.onpointerdown = (e) => grip.setPointerCapture(e.pointerId);
  grip.onpointermove = (e) => {
    if (grip.hasPointerCapture(e.pointerId)) relay.act("move");
  };
  grip.onlostpointercapture = () => relay.act("save");
  grip.ondblclick = () => relay.act("center");
  $("#gear").append(icon("gear"));
  $("#gear").onclick = () => relay.act("settings");
  $("#more").onclick = () => relay.act("switcher");
  window.onresize = () => render();
  $(".rail").onscroll = draw;
  setInterval(() => {
    if (snapshot?.animate && !reduced.matches) draw();
  }, 1000 / 16);
  $(".rail").onpointerover = $(".rail").onpointerout = draw;
  document.onvisibilitychange = draw;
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
  const incoming = next.rows.some(
    (r) =>
      r.status === "Needs you" &&
      !snapshot?.rows.some((p) => p.id === r.id && p.status === r.status),
  );
  snapshot = next;
  render();
  if (incoming && dock) $(".rail").scrollTop = 0;
}
relay.observe(receive);
relay.read().then(receive);
