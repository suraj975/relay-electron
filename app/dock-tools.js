"use strict";
const $ = (id) => document.getElementById(id);
const isPreview =
  new URLSearchParams(location.search).get("mode") === "preview";
let clock, tick;
function syncClock() {
  clearInterval(clock);
  clock = undefined;
  if (!document.hidden && tick) {
    tick();
    clock = setInterval(tick, 1000);
  }
}
if (isPreview) document.onvisibilitychange = syncClock;
function preview(row) {
  if (!row) return;
  const card = $("preview");
  card.hidden = false;
  card.onpointerenter = () => relay.act("preview-enter", row.id);
  card.onpointerleave = () => relay.act("preview-leave", row.id);
  $("action").onclick = () => relay.act("preview-open", row.id);
  $("markRead").onclick = () => relay.act("mark-read", row.id);
  $("markRead").hidden = !row.unread;
  $("age").hidden = !!row.unread;
  $("provider").textContent = row.provider;
  $("status").textContent = row.approval
    ? "Approval"
    : row.question
      ? row.workingWhileWaiting
        ? "Running · Question"
        : "Question"
      : row.status;
  $("status").className =
    { "Needs you": "waiting", Failed: "failed", Running: "running" }[
      row.status
    ] || "";
  if (row.unread) {
    $("status").textContent = "●  Unread";
    $("status").className = "unread";
  }
  $("title").textContent = row.title;
  const info = row.preview || {};
  const section = $("activity");
  section.replaceChildren();
  section.hidden =
    !!row.question || !["Running", "Finished"].includes(row.status);
  const line = (cls, value) => {
    const el = document.createElement("div");
    el.className = cls;
    el.textContent = value;
    section.append(el);
    return el;
  };
  if (row.status === "Running") {
    for (const s of info.steps || []) line("step", s);
    const current = line("live", info.label || "Running");
    if (info.total > 0) {
      const counts = document.createElement("span");
      counts.textContent = info.completed + " / " + info.total;
      current.append(counts);
      const bar = document.createElement("progress");
      bar.max = info.total;
      bar.value = info.completed;
      section.append(bar);
    }
  } else if (row.status === "Finished") {
    line("done", "✓  Finished");
    if (info.result) line("result", info.result);
    const stats = [
      info.filesChanged != null ? info.filesChanged + " files changed" : "",
      info.testsPassed != null ? info.testsPassed + " tests passed" : "",
    ].filter(Boolean);
    if (stats.length) line("stats", stats.join("    ·    "));
  }
  $("project").textContent = [row.project, row.host]
    .filter(Boolean)
    .join(" · ");
  $("question").textContent = row.question || "";
  $("choices").textContent = (row.choices || []).join("   /   ");
  $("action").textContent = row.approval
    ? "Review request →"
    : row.question
      ? "Answer in Codex ↗"
      : row.host
        ? "Focus terminal ↗"
        : row.link
          ? row.status === "Finished"
            ? "Open result ↗"
            : "Open session ↗"
          : "Session details →";
  const minutes = Math.max(0, Math.floor((Date.now() - row.time) / 60000));
  $("age").textContent =
    minutes < 1
      ? "Just now"
      : minutes < 60
        ? minutes + "m ago"
        : Math.floor(minutes / 60) + "h ago";
  tick = undefined;
  $("age").title = "";
  if (row.runningSince) {
    $("age").title = "Time observed running in Relay";
    tick = () => {
      const seconds = Math.max(
        0,
        Math.floor((Date.now() - row.runningSince) / 1000),
      );
      $("age").textContent =
        Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
    };
  }
  syncClock();
  relay.act("preview-ready", row.id);
}
const groups = {
  right: [false, true],
  compact: [true, false],
  filter: ["All", "Active", "Alerts"],
};
function paint({ settings: s, displays, toggleAvailable }) {
  $("prefs").hidden = false;
  $("options").disabled = !s.on;
  for (const k of ["on", "autoHide", "animate", "freezeOrder"])
    $(k).checked = s[k];
  for (const [k, values] of Object.entries(groups))
    values.forEach((v, i) =>
      $(k).children[i].setAttribute("aria-pressed", v === s[k]),
    );
  $("expansion").value = s.expansion;
  $("hoverDelay").value = s.hoverDelay;
  $("delayLabel").textContent = (s.hoverDelay / 1000).toFixed(1) + " s";
  const display = $("display");
  display.replaceChildren(new Option("Main display", ""));
  for (const d of displays) display.add(new Option(d.name, String(d.id)));
  if (s.display !== null && !displays.some((d) => d.id === s.display))
    display.add(new Option("Disconnected · using main", String(s.display)));
  display.value = String(s.display ?? "");
  $("hint").textContent = {
    All: "Show live sessions and the last 30 minutes of completions.",
    Active: "Show running, waiting and failed sessions.",
    Alerts: "Only show sessions waiting for you or reporting a failure.",
  }[s.filter];
  $("shortcut").textContent = toggleAvailable
    ? (navigator.platform.includes("Mac") ? "⌘ ⇧ D" : "Ctrl + Shift + D") +
      "   ·   Toggle dock"
    : "Shortcut unavailable";
}
if (!isPreview) {
  const change = (key, v) => relay.act("configure", { [key]: v });
  for (const k of ["on", "autoHide", "animate", "freezeOrder"])
    $(k).onchange = () => change(k, $(k).checked);
  for (const [k, values] of Object.entries(groups))
    values.forEach((v, i) => ($(k).children[i].onclick = () => change(k, v)));
  $("expansion").onchange = () => change("expansion", $("expansion").value);
  $("hoverDelay").oninput = () => {
    $("delayLabel").textContent =
      ($("hoverDelay").value / 1000).toFixed(1) + " s";
  };
  $("hoverDelay").onchange = () =>
    change("hoverDelay", Number($("hoverDelay").value));
  $("display").onchange = () =>
    change(
      "display",
      $("display").value === "" ? null : Number($("display").value),
    );
  for (const action of ["reset", "studio", "quit", "close"])
    $(action).onclick = () => relay.act(action);
  document.onkeydown = (e) => {
    if (e.key === "Escape") relay.act("close");
  };
}
const render = isPreview ? preview : paint;
let received = false;
relay.observe((state) => {
  received = true;
  render(state);
});
relay.read().then((state) => {
  if (!received) render(state);
});
