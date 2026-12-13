const { test } = require("node:test");
const assert = require("node:assert/strict");
const { terminals, discover } = require("../app/terminals.cjs");
const terminal = { name: "windowsterminal.exe", pid: 2, started: 10 };
const ps = {
  name: "pwsh.exe",
  pid: 3,
  parent: 2,
  started: 20,
  console: "hidden",
};
const cmd = {
  name: "cmd.exe",
  pid: 4,
  parent: 2,
  started: 30,
  console: "hidden",
};
test("tabs, classic consoles, nested shells, helpers, closure and PID reuse", () => {
  const classic = {
    name: "powershell.exe",
    pid: 5,
    started: 40,
    console: "321",
  };
  const records = [
    terminal,
    ps,
    cmd,
    classic,
    { ...cmd, parent: 5, console: "321", pid: 6, started: 50 },
    { ...cmd, parent: 98, pid: 7 },
    { ...cmd, parent: 98, pid: 8, console: null },
  ];
  const rows = terminals(records);
  assert.deepEqual(
    rows.map((r) => r.id),
    ["win-3-20", "win-4-30", "win-5-40"],
  );
  assert.deepEqual(terminals(records.reverse()), rows);
  assert.deepEqual(terminals([terminal, cmd]), [rows[1]]);
  assert.deepEqual(terminals([{ ...terminal, started: 25 }, ps]), []);
  assert.deepEqual(terminals([terminal, { ...ps, console: null }]), []);
  assert.notEqual(
    terminals([terminal, { ...ps, started: 28 }])[0].id,
    rows[0].id,
  );
  assert.deepEqual(terminals([]), []);
});
test("bounded scanner fails independently and recovers", async (t) => {
  if (process.platform !== "win32") return t.skip("Windows only");
  await assert.rejects(
    discover(async () => {
      throw Error("CIM unavailable");
    }),
  );
  const result = await discover(async (exe, args, options) => {
    assert.ok(options.timeout && options.maxBuffer && options.windowsHide);
    assert.ok(args.includes("-NoProfile"));
    return { stdout: JSON.stringify([terminal, ps]) };
  });
  assert.deepEqual(result, terminals([terminal, ps]));
});
