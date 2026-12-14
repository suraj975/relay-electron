"use strict";
const $ = (id) => document.getElementById(id);
const isPreview =
  new URLSearchParams(location.search).get("mode") === "preview";
function preview(row) {
  if (!row) return;
  $("preview").hidden = false;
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
  $("title").textContent = row.title;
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
          ? "Open session ↗"
          : "Session details →";
  const minutes = Math.max(0, Math.floor((Date.now() - row.time) / 60000));
  $("age").textContent =
    minutes < 1
      ? "Just now"
      : minutes < 60
        ? minutes + "m ago"
        : Math.floor(minutes / 60) + "h ago";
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
  for (const k of ["on", "autoHide", "animate"]) $(k).checked = s[k];
  for (const [k, values] of Object.entries(groups))
    values.forEach((v, i) =>
      $(k).children[i].setAttribute("aria-pressed", v === s[k]),
    );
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
  for (const k of ["on", "autoHide", "animate"])
    $(k).onchange = () => change(k, $(k).checked);
  for (const [k, values] of Object.entries(groups))
    values.forEach((v, i) => ($(k).children[i].onclick = () => change(k, v)));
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
