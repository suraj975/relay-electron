"use strict";
const $ = (q) => document.querySelector(q);
const states = [
  "Needs you",
  "Failed",
  "Running",
  "Finished",
  "Idle",
  "Unknown",
];
const dock = new URLSearchParams(location.search).get("mode") === "dock";
let snapshot,
  view = "overview",
  project = "",
  status = "",
  query = "",
  selected = "",
  page = 0;
function el(tag, cls, txt) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt != null) e.textContent = txt;
  return e;
}
function btn(label, cls, fn) {
  const b = el("button", cls, label);
  b.onclick = fn;
  return b;
}
function tone(r) {
  return "tone" + states.indexOf(r.status);
}
function bot(r) {
  const b = el("span", "bot " + tone(r));
  b.setAttribute("aria-hidden", "true");
  b.append(
    el("i", "face"),
    el("i", "feet"),
    el("i", "badge", ["?", "!", "≋", "✓", "z", "–"][states.indexOf(r.status)]),
  );
  return b;
}
function age(time) {
  const d = Math.max(0, (Date.now() - time) / 1000);
  return d < 60
    ? "now"
    : d < 3600
      ? Math.floor(d / 60) + "m"
      : Math.floor(d / 3600) + "h";
}
function permissionPanel(panel, r) {
  const { cwd, tool, input } = r.approval;
  const actions = el("div", "decisions");
  // Capture this request's immutable ID, never the current selection.
  function action(label, cls, behavior) {
    return btn(label, cls, async () => {
      for (const b of actions.children) b.disabled = true;
      const ok =
        behavior === "open"
          ? await relay.act("open", r.id)
          : await relay.decide(r.id, behavior);
      if (!ok)
        $("#notice").textContent =
          "Request unavailable. Check the original provider.";
    });
  }
  actions.append(
    action("Deny", "deny", "deny"),
    action("Allow once", "primary", "allow"),
    action(
      r.link ? "↗ Open in provider" : "Review in provider",
      "",
      r.link ? "open" : "defer",
    ),
  );
  panel.append(
    el("h4", "", "Working directory"),
    el("pre", "folder", cwd),
    el("h4", "", "Requested action · " + tool),
    el("pre", "payload", input),
    el(
      "p",
      "muted",
      "Returns to the provider at " +
        new Date(r.approval.expires).toLocaleTimeString(),
    ),
    actions,
  );
}
function detail(id) {
  selected = id;
  const r = snapshot.rows.find((r) => r.id === id);
  const panel = $("#details");
  if (!r) {
    panel.replaceChildren();
    $("dialog").close();
    return;
  }
  panel.replaceChildren(
    bot(r),
    el("h2", "", r.title),
    el("p", "muted", r.project + "   /   " + r.provider + "   /   " + r.status),
  );
  if (r.host)
    panel.append(
      el(
        "p",
        "muted",
        r.host +
          " · Activity unknown · Started " +
          new Date(r.time).toLocaleString(),
      ),
    );
  if (r.question) {
    panel.append(el("h3", "", r.question));
    for (const option of r.choices || [])
      panel.append(el("p", "option", option));
  }
  if (r.approval && !snapshot.demo) permissionPanel(panel, r);
  else if (r.link) {
    panel.append(
      btn("Open in " + r.provider + "  ↗", "primary", async () => {
        if (!(await relay.act("open", r.id)))
          panel.append(
            el("p", "", "Unable to open the session. Check the provider app."),
          );
      }),
    );
  } else
    panel.append(
      el(
        "p",
        "muted",
        snapshot.demo
          ? "Fictional session for demonstration."
          : "Return to the source session to continue.",
      ),
    );
  if (!$("dialog").open) $("dialog").showModal();
}
function show(id) {
  if (dock) relay.act("show", id);
  else detail(id);
}
function mini(rows) {
  const area = $(".rail");
  const offset = area.scrollTop;
  area.replaceChildren();
  for (const r of rows) {
    const b = btn("", "mini " + tone(r), () => show(r.id));
    b.append(bot(r), el("small", "", r.project));
    b.title = [r.provider, r.title, r.status, r.question]
      .filter(Boolean)
      .join(" · ");
    area.append(b);
  }
  if (!rows.length) area.append(el("small", "muted", "No sessions"));
  area.scrollTop = offset;
}
function render() {
  if (!snapshot) return;
  const rows = snapshot.rows
    .slice()
    .sort(
      (a, b) =>
        states.indexOf(a.status) - states.indexOf(b.status) || b.time - a.time,
    );
  if (dock) return mini(rows);
  const list = view === "timeline" ? snapshot.events : rows;
  const projects = [...new Set(list.map((r) => r.project))].sort();
  if (!projects.includes(project)) project = "";
  const visible = list.filter(
    (r) =>
      (!project || r.project === project) &&
      [r.title, r.project, r.provider, r.question]
        .join(" ")
        .toLowerCase()
        .includes(query),
  );
  const filtered = visible.filter((r) => !status || r.status === status);
  $("#mode").textContent = snapshot.demo ? "Demo" : "Local";
  $("#toggle").textContent = snapshot.showDock ? "Hide dock" : "Show dock";
  document
    .querySelectorAll("nav button")
    .forEach((b) => b.classList.toggle("on", b.id === view));
  const side = $("aside");
  side.replaceChildren(el("h4", "", "Workspace"));
  for (const p of ["", ...projects]) {
    const matches = list.filter((r) => !p || r.project === p);
    const b = btn("", "project " + (project === p ? "on" : ""), () => {
      project = p;
      page = 0;
      status = "";
      render();
    });
    b.append(
      el("span", "", p || "All projects"),
      el(
        "small",
        matches.some((r) => r.status === states[0]) ? "attention" : "",
        matches.length,
      ),
    );
    side.append(b);
    if (!p) side.append(el("h4", "", "Projects"));
  }
  const head = $("#heading");
  head.replaceChildren(
    el(
      "h1",
      "",
      view === "rooms"
        ? "Shared loft"
        : view === "timeline"
          ? "Activity timeline"
          : project || "All projects",
    ),
    el(
      "span",
      "muted",
      filtered.length +
        (view === "timeline" ? " changes · Last 30 min" : " sessions") +
        "   ·   " +
        (project || projects.length + " projects"),
    ),
  );
  const filters = $("#filters");
  filters.replaceChildren();
  for (const p of ["", ...states]) {
    const n = visible.filter((r) => !p || r.status === p).length;
    const b = btn(
      "",
      "chip " + (p ? tone({ status: p }) : "") + (p === status ? " on" : ""),
      () => {
        status = p;
        page = 0;
        render();
      },
    );
    b.append(el("span", "", p || "All"), el("small", "", n));
    filters.append(b);
  }
  $("#notice").textContent = snapshot.warnings.join("  ");
  const body = $("#content");
  const offset = body.scrollTop;
  body.replaceChildren();
  if (!filtered.length) {
    body.append(
      el(
        "h2",
        "empty",
        !snapshot.ready
          ? "Scanning local sessions…"
          : list.length
            ? "No matching sessions"
            : "No recent sessions",
      ),
      el(
        "p",
        "muted center",
        list.length
          ? "Try another project or status."
          : "Start a session in Codex or Claude Code. Relay refreshes automatically.",
      ),
    );
    return;
  }
  if (view === "rooms") {
    const hour = new Date().getHours();
    const theme = snapshot.demo
      ? "night"
      : hour < 6 || hour >= 20
        ? "night"
        : hour < 12
          ? "morning"
          : hour < 17
            ? "afternoon"
            : "sunset";
    const loft = el("div", "loft " + theme);
    const pages = Math.ceil(filtered.length / 6);
    page = Math.min(page, pages - 1);
    for (const r of filtered.slice(page * 6, page * 6 + 6)) {
      const b = btn("", "agent " + tone(r), () => detail(r.id));
      b.append(
        bot(r),
        el("span", "agentName", r.title),
        el("small", "", r.status + " · " + r.project),
      );
      b.title = r.title;
      loft.append(b);
    }
    body.append(loft);
    if (pages > 1) {
      const pager = el("div", "pager");
      pager.append(
        btn("←", "", () => {
          page = (page + pages - 1) % pages;
          render();
        }),
        el("span", "", page + 1 + " / " + pages),
        btn("→", "", () => {
          page = (page + 1) % pages;
          render();
        }),
      );
      body.append(pager);
    }
  } else if (view === "timeline") {
    for (const r of filtered) {
      const b = btn("", "change " + tone(r), () => detail(r.id));
      b.disabled = !rows.some((row) => row.id === r.id);
      b.append(
        el("time", "", new Date(r.at).toLocaleTimeString()),
        el("b", "status", r.status),
        el("span", "", r.title),
        el("small", "", r.project),
      );
      body.append(b);
    }
  } else {
    for (const s of states) {
      const group = filtered.filter((x) => x.status === s);
      if (!group.length) continue;
      const title = el("h3", tone(group[0]), s);
      title.append(el("small", "", group.length));
      body.append(title);
      for (const r of group) {
        const b = btn("", "session " + tone(r), () => detail(r.id));
        const info = el("span", "info");
        info.append(
          el("b", "", r.title),
          el("small", "", r.question || r.host || r.project),
        );
        b.append(
          bot(r),
          info,
          el("span", "provider", r.provider),
          el("span", "status", r.status),
          el("small", "age", r.host ? "—" : age(r.time)),
          el("span", "arrow", "›"),
        );
        body.append(b);
      }
    }
  }
  body.scrollTop = offset;
}
if (dock) {
  document.body.className = "dock";
  const grip = el("div", "grip", "⠿");
  grip.title = "Drag to either edge";
  grip.onpointerdown = (e) => grip.setPointerCapture(e.pointerId);
  grip.onpointermove = (e) => {
    if (grip.hasPointerCapture(e.pointerId)) relay.act("move");
  };
  grip.onlostpointercapture = () => relay.act("save");
  document.body.replaceChildren(
    grip,
    el("div", "rail"),
    btn("Studio", "dockHome", () => relay.act("show")),
    btn("Hide", "dockHide", () => relay.act("dock")),
  );
} else {
  for (const b of document.querySelectorAll("nav button"))
    b.onclick = () => {
      view = b.id;
      page = 0;
      render();
    };
  $("#search").oninput = (e) => {
    query = e.target.value.trim().toLowerCase();
    page = 0;
    render();
  };
  $("#toggle").onclick = () => relay.act("dock");
  $("#close").onclick = () => $("dialog").close();
  $("dialog").onclose = () => {
    $("#details").replaceChildren();
    selected = "";
  };
  relay.focus((id) => {
    if (id === "search") $("#search").focus();
    else if (id) detail(id);
  });
  window.onkeydown = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "f") $("#search").focus();
  };
}
function receive(next) {
  if (!next) return;
  const old = snapshot;
  snapshot = next;
  if (!old || JSON.stringify(old) !== JSON.stringify(next)) {
    const incoming = next.rows.some(
      (r) => r.approval && !old?.rows.some((prev) => prev.id === r.id),
    );
    render();
    if (incoming && (dock || view === "overview"))
      $(dock ? ".rail" : "#content").scrollTop = 0;
    if (
      selected &&
      JSON.stringify(old?.rows.find((r) => r.id === selected)) !==
        JSON.stringify(next.rows.find((r) => r.id === selected))
    )
      detail(selected);
  }
}
relay.observe(receive);
relay.read().then(receive);
setInterval(render, 60000);
