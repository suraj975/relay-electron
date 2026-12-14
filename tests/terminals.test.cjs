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

test("terminal focus only accepts numeric catalog identities and explicit success", async (t) => {
  const { focus } = require("../app/terminals.cjs");
  const original = process.env.SystemRoot;
  if (!original) {
    process.env.SystemRoot = "C:\\Windows";
    t.after(() => delete process.env.SystemRoot);
  }
  let count = 0;
  const run = async (exe, args, options) => {
    count++;
    const code = Buffer.from(args.at(-1), "base64").toString("utf16le");
    assert.ok(code.startsWith("$targetPid=3; $targetStart=20\n"));
    assert.ok(options.timeout <= 6000);
    return { stdout: "focused\r\n" };
  };
  for (const id of [
    "Terminal:win-3-20; echo x",
    "Terminal:win-3-20\n",
    "Terminal:win-0-20",
    "Custom:win-3-20",
    null,
  ])
    assert.equal(await focus(id, run), false);
  assert.equal(count, 0);
  assert.equal(await focus("Terminal:win-3-20", run), true);
  assert.equal(count, 1);
  assert.equal(
    await focus("Terminal:win-3-20", async () => ({ stdout: "" })),
    false,
  );
  assert.equal(
    await focus("Terminal:win-3-20", async () => {
      throw Error("timeout");
    }),
    false,
  );
});

test("Windows shell helper compiles and ignores a stale process", async (t) => {
  if (process.platform !== "win32") return t.skip("Windows only");
  const { execFile } = require("node:child_process");
  const { promisify } = require("node:util");
  const { focus } = require("../app/terminals.cjs");
  let completed = false;
  const result = await focus("Terminal:win-1-1", async (exe, args, options) => {
    const output = await promisify(execFile)(exe, args, {
      ...options,
      timeout: 15000,
    });
    completed = true;
    return output;
  });
  assert.equal(completed, true);
  assert.equal(result, false);
});
