const line = (value) =>
  typeof value === "string"
    ? value.slice(0, 160).replace(/\s+/g, " ").trim()
    : "";
function activity(fields) {
  const count = (v) => Number.isSafeInteger(v) && v >= 0 && v <= 1000000;
  const { completed, total, filesChanged, testsPassed } = fields;
  const info = {
    label: line(fields.activity),
    result: line(fields.result),
    steps: Array.isArray(fields.steps)
      ? fields.steps.slice(-2).map(line).filter(Boolean)
      : [],
  };
  if (count(completed) && count(total) && total && completed <= total)
    Object.assign(info, { completed, total });
  if (count(filesChanged)) info.filesChanged = filesChanged;
  if (count(testsPassed)) info.testsPassed = testsPassed;
  return info;
}
// Extract bounded labels. No raw command, arguments or tool output in a preview.
function observe(state, p, at) {
  const kind = p.type;
  if (["task_started", "turn_started", "user_message"].includes(kind)) {
    state.preview = { label: "Starting work" };
    return;
  }
  if (["task_complete", "turn_complete"].includes(kind)) {
    state.preview = {
      result: line(p.last_agent_message),
      completedAt: Number.isFinite(at) ? at : undefined,
    };
    return;
  }
  const labels = new Map([
    ["agent_message", "Writing a response"],
    ["agent_reasoning", "Thinking"],
    ["reasoning", "Thinking"],
    ["web_search_call", "Searching the web"],
    ["web_search_begin", "Searching the web"],
    ["exec_command_begin", "Running a command"],
    ["patch_apply_begin", "Editing files"],
  ]);
  let label = labels.get(kind);
  if (["function_call", "custom_tool_call"].includes(kind)) {
    if (p.name === "update_plan") {
      try {
        const plan = JSON.parse(p.arguments).plan;
        if (
          Array.isArray(plan) &&
          plan.length &&
          plan.every((item) => item && typeof item.step === "string")
        ) {
          const done = plan.filter((item) => item.status === "completed");
          state.preview = activity({
            activity:
              plan.find((item) => item.status === "in_progress")?.step ||
              "Updating plan",
            completed: done.length,
            total: plan.length,
            steps: done.map((item) => item.step),
          });
          return;
        }
      } catch {}
    }
    label = "Using a tool";
    if (p.name === "apply_patch") label = "Editing files";
    if (p.name === "web_search") label = "Searching the web";
    if (["exec_command", "shell", "shell_command"].includes(p.name)) {
      let cmd = "";
      try {
        cmd = JSON.parse(p.arguments).cmd;
      } catch {}
      label = /\b(pytest|jest|vitest|test)\b/i.test(cmd)
        ? "Running tests"
        : "Running a command";
    }
  }
  if (label && state.status !== "Finished")
    state.preview = { ...state.preview, label };
}
function receiptTime(row) {
  return row.preview?.completedAt ?? row.time;
}
class Receipts {
  constructor(saved = []) {
    this.read = new Map(
      Array.isArray(saved)
        ? saved
            .filter(
              (v) =>
                Array.isArray(v) &&
                typeof v[0] === "string" &&
                Number.isFinite(v[1]),
            )
            .slice(-400)
        : [],
    );
  }
  unread(row) {
    return (
      row.status === "Finished" && this.read.get(row.id) !== receiptTime(row)
    );
  }
  mark(row) {
    if (!this.unread(row)) return false;
    this.read.delete(row.id);
    this.read.set(row.id, receiptTime(row));
    if (this.read.size > 400) this.read.delete(this.read.keys().next().value);
    return true;
  }
  resetRunning(rows) {
    const count = this.read.size;
    for (const row of rows)
      if (row.status === "Running") this.read.delete(row.id);
    return this.read.size !== count;
  }
}
module.exports = { activity, observe, Receipts };
