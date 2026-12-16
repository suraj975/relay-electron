const defaults = {
  on: process.platform === "win32",
  right: false,
  fraction: 0.5,
  display: null,
  animate: true,
  autoHide: false,
  compact: false,
  expansion: "hover",
  hoverDelay: 300,
  freezeOrder: true,
  filter: "All",
};

function preferences(input = {}) {
  const clean = { ...defaults };
  for (const k of [
    "on",
    "right",
    "animate",
    "autoHide",
    "compact",
    "freezeOrder",
  ])
    if (typeof input?.[k] === "boolean") clean[k] = input[k];
  if (["hover", "always", "never"].includes(input?.expansion))
    clean.expansion = input.expansion;
  if (Number.isFinite(input?.hoverDelay))
    clean.hoverDelay = Math.max(
      0,
      Math.min(1500, Math.round(input.hoverDelay)),
    );
  if (Number.isSafeInteger(input?.display)) clean.display = input.display;
  if (Number.isFinite(input?.fraction))
    clean.fraction = Math.min(1, Math.max(0, input.fraction));
  if (["All", "Active", "Alerts"].includes(input?.filter))
    clean.filter = input.filter;
  return clean;
}
// Keep request priority separate from work recency. A completion timestamp
// should never promote a session, even after a late provider refresh.
function trackUse(old, row, now) {
  const { status, questionId, question } = row;
  const progress = row.workAt ?? row.time;
  const initial = row.time || now;
  let usedAt = old?.usedAt ?? initial;
  if (old && status === "Running") {
    if (old.status !== "Running") usedAt = now;
    else if (progress > old.progress) usedAt = Math.max(usedAt, progress);
  }
  const sameRequest =
    old?.status === "Needs you" &&
    old.questionId === questionId &&
    old.question === question;
  const requestedAt = sameRequest ? old.requestedAt : old ? now : initial;
  const runningSince =
    status === "Running" ? (old?.runningSince ?? now) : undefined;
  return {
    status,
    progress,
    usedAt,
    requestedAt,
    questionId,
    question,
    runningSince,
  };
}
function ordered(rows, last) {
  const rank = (r) => {
    // Permission rows have their own request time and a temporary id.
    const entry = last.get(r.id);
    return (
      (r.status === "Needs you" ? entry?.requestedAt : entry?.usedAt) ?? r.time
    );
  };
  return [...rows].sort(
    (a, b) =>
      Number(b.status === "Needs you") - Number(a.status === "Needs you") ||
      rank(b) - rank(a) ||
      a.id.localeCompare(b.id),
  );
}
function dockRows(rows, filter, now = Date.now()) {
  return rows.filter((r) => {
    if (r.status === "Needs you" || r.status === "Failed") return true;
    if (filter === "Alerts") return false;
    if (filter === "Active") return r.status === "Running";
    return r.status !== "Finished" || r.time > now - 1800000;
  });
}
function arrivals(before, rows) {
  const old = new Map(before.map((r) => [r.id, r]));
  const changed = [],
    alerts = [];
  let added = false;
  let resumed = false;
  for (const r of rows) {
    const p = old.get(r.id);
    if (!p) added = true;
    if (r.status === "Running" && p?.status !== "Running") resumed = true;
    if (
      p?.status !== r.status ||
      (r.status === "Needs you" &&
        (r.questionId !== p.questionId ||
          r.question !== p.question ||
          JSON.stringify(r.choices) !== JSON.stringify(p.choices)))
    ) {
      changed.push(r.id);
      if (r.status === "Needs you" || r.status === "Failed") alerts.push(r.id);
    }
  }
  return { changed, alerts, reveal: added || resumed || alerts.length > 0 };
}
function frozen(rows, previous) {
  const current = new Map(rows.map((r) => [r.id, r]));
  const ids = new Set(previous.map((r) => r.id));
  return [
    ...previous.map((r) => current.get(r.id) ?? { ...r, gone: true }),
    ...rows.filter((r) => !ids.has(r.id)),
  ];
}
function bounds(
  a,
  prefs,
  count,
  tucked = false,
  wide = prefs.expansion === "always",
) {
  const size = prefs.compact ? 44 : 72;
  const slots = Math.min(
    count,
    6,
    Math.max(1, Math.floor((a.height - 132) / size)),
  );
  const h = slots * size + 103;
  const width = tucked ? 16 : wide ? Math.min(332, a.width - 12) : size + 10;
  const height = tucked ? 78 : h;
  const inset = tucked ? 0 : 6;
  return {
    x: prefs.right ? a.x + a.width - width - inset : a.x + inset,
    y:
      a.y +
      8 +
      Math.round(
        prefs.fraction * Math.max(0, a.height - h - 16) + (h - height) / 2,
      ),
    width,
    height,
  };
}
function beside(a, rail, right, center, width, height) {
  const cap = (v, start, travel) =>
    Math.round(Math.max(start + 6, Math.min(start + travel - 6, v)));
  return {
    x: cap(
      right ? rail.x - width - 9 : rail.x + rail.width + 9,
      a.x,
      a.width - width,
    ),
    y: cap(rail.y + center - height / 2, a.y, a.height - height),
    width,
    height,
  };
}
module.exports = {
  preferences,
  trackUse,
  ordered,
  frozen,
  dockRows,
  arrivals,
  bounds,
  beside,
};
