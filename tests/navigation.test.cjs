const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openProvider } = require("../app/navigation.cjs");
const codex = {
  id: "test",
  provider: "Codex",
  link: "codex://threads/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
};
const claude = {
  id: "other",
  provider: "Claude Code",
  link: "claude://claude.ai/epitaxy/local_sample",
};
function handlers(calls) {
  return {
    demo: false,
    hasHandler: () => true,
    defer: (id) => {
      calls.push(["defer", id]);
      return true;
    },
    open: (url) => calls.push(["open", url]),
  };
}
test("dock jumps directly to provider sessions, including questions", async () => {
  const calls = [];
  for (const row of [claude, { ...codex, question: "Choose" }])
    assert.equal(await openProvider(row, handlers(calls)), true);
  assert.deepEqual(calls, [
    ["open", claude.link],
    ["open", codex.link],
  ]);
});
test("permission navigation only hands off a live request, without granting it", async () => {
  const calls = [];
  const pending = { ...codex, approval: {} };
  assert.equal(
    await openProvider(pending, { ...handlers(calls), defer: () => false }),
    false,
  );
  assert.equal(
    await openProvider(pending, {
      ...handlers(calls),
      hasHandler: () => false,
    }),
    false,
  );
  assert.equal(await openProvider(pending, handlers(calls)), true);
  assert.deepEqual(calls, [
    ["defer", codex.id],
    ["open", codex.link],
  ]);
});
test("unsupported, stale, forged and demo rows never open a link", async () => {
  const calls = [];
  for (const row of [
    undefined,
    {},
    { ...codex, provider: "Terminal" },
    { ...claude, link: codex.link },
    { ...codex, link: "file:///dummy" },
    { ...claude, link: claude.link + "?arg=1" },
  ])
    assert.equal(await openProvider(row, handlers(calls)), false);
  assert.equal(
    await openProvider(codex, { ...handlers(calls), demo: true }),
    false,
  );
  assert.deepEqual(calls, []);
  assert.equal(
    await openProvider(claude, {
      ...handlers(calls),
      open: async () => {
        throw Error("unavailable");
      },
    }),
    false,
  );
});

test("primary dock clicks review approvals in Relay and fall back for ambiguous tabs", async () => {
  const { activate } = require("../app/navigation.cjs");
  const calls = [];
  const handlers = {
    openProvider: (r) => {
      calls.push("open " + r.id);
      return !!r.link;
    },
    reveal: (id) => calls.push("review " + id),
  };
  await activate({ ...codex, approval: {} }, handlers);
  await activate(claude, handlers);
  await activate({ id: "tab" }, handlers);
  await activate(codex, { ...handlers, details: true });
  assert.deepEqual(calls, [
    "review test",
    "open other",
    "open tab",
    "review tab",
    "review test",
  ]);
});

test("restore uses the registered handler path and opens each approved link once", async () => {
  const { providerOpener, restore } = require("../app/restore.cjs");
  const calls = [];
  const handler = "/Applications/Test Agent.app";
  const app = {
    getApplicationInfoForProtocol: async () => ({ path: handler }),
  };
  const shell = {
    openExternal: async (link, opts) => calls.push([link, opts.activate]),
  };
  const raise = async (path, platform) => {
    calls.push([path, platform]);
    throw Error("unavailable");
  };
  const open = providerOpener(app, shell, "darwin", raise);
  assert.equal(await openProvider(claude, { ...handlers([]), open }), true);
  assert.deepEqual(calls, [
    [claude.link, true],
    [handler, "darwin"],
  ]);
  const launched = [];
  for (const [path, platform] of [
    [handler, "darwin"],
    ["C:\\Apps\\Test Agent.exe", "win32"],
    ["bad", "win32"],
    [handler, "linux"],
  ]) {
    await restore(path, platform, async (exe, args, opts) =>
      launched.push({ exe, args, opts }),
    );
  }
  assert.equal(launched.length, 2);
  assert.equal(launched[0].args.at(-1), handler);
  assert.equal(launched[1].opts.env.RELAY_HANDLER, "C:\\Apps\\Test Agent.exe");
  for (const { args, opts } of launched) {
    assert.ok(opts.timeout);
    assert.ok(!args.join(" ").includes(claude.link));
  }
});
