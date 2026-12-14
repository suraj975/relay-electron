// The caller resolves the current session in the main process. Never accept
// an arbitrary renderer URL or a permanent permission decision here.
async function openProvider(row, { demo, hasHandler, defer, open }) {
  const link = row?.link;
  if (demo || !link) return false;
  const codex =
    row.provider === "Codex" &&
    /^codex:\/\/threads\/[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(link);
  const claude =
    row.provider === "Claude Code" &&
    /^claude:\/\/claude\.ai\/epitaxy\/local_[\w.-]+$/.test(link);
  if (!codex && !claude) return false;
  try {
    if (!hasHandler(link)) return false;
    if (row.approval && !defer(row.id)) return false;
    await open(link);
    return true;
  } catch {
    return false;
  }
}
// Only the separate, explicit Studio button hands a pending review to its host.
async function activate(row, { details, demo, openProvider, reveal }) {
  if (!row) return false;
  if (details || demo || row.approval || !(await openProvider(row)))
    reveal(row.id);
  return true;
}
module.exports = { openProvider, activate };
