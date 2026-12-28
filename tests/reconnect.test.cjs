"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "../src/app/reconnect.js"), "utf8");

// A page whose clock only moves when told to, and a server that can be out.
function page() {
  let now = 0,
    timers = [];
  const world = { up: false, asked: [] };
  const context = {
    navigator: { onLine: true },
    document: { hidden: false, addEventListener() {} },
    addEventListener() {},
    AbortSignal: { timeout() {} },
    Date: { now: () => now },
    setTimeout: (run, ms) => timers.push({ run, at: now + ms, id: timers.length + 1 }),
    clearTimeout: (id) => (timers = timers.map((x, i) => (i + 1 === id ? null : x))),
    fetch: async () => {
      world.asked.push(now / 1000);
      if (!world.up) throw new TypeError("Failed to fetch");
      return { ok: true };
    },
  };
  const Reconnect = vm.runInNewContext(`${SOURCE};Reconnect`, context);
  const pass = async (seconds) => {
    const end = now + seconds * 1000;
    for (;;) {
      const next = timers.filter((x) => x && x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      timers[timers.indexOf(next)] = null;
      now = next.at;
      await next.run();
    }
    now = end;
  };
  const button = (click = () => {}) => {
    const it = { isConnected: true, disabled: false, shown: true, clicks: 0, checkVisibility: () => it.shown };
    it.click = () => (it.clicks++, click(it));
    return it;
  };
  return { Reconnect, world, pass, button };
}

test("what waits is tried once, soon after the server is back", async () => {
  const { Reconnect, world, pass, button } = page();
  const it = button();
  Reconnect.waits(it);
  await pass(120);
  assert.equal(it.clicks, 0);
  world.up = true;
  await pass(15);
  assert.equal(it.clicks, 1);
  await pass(300);
  assert.equal(it.clicks, 1);
});

test("a server that is out is asked at most every 15 seconds in the long run", async () => {
  const { Reconnect, world, pass, button } = page();
  Reconnect.waits(button());
  await pass(600);
  assert.ok(world.asked.length < 50, String(world.asked.length));
});

test("a button no longer on the screen, or let go, is not pressed", async () => {
  const { Reconnect, world, pass, button } = page();
  const gone = button(),
    edited = button();
  Reconnect.waits(gone);
  Reconnect.waits(edited);
  gone.shown = false;
  Reconnect.forget(edited);
  world.up = true;
  await pass(60);
  assert.deepEqual([gone.clicks, edited.clicks], [0, 0]);
});

test("what keeps failing with the server up rests longer each time", async () => {
  const { Reconnect, world, pass, button } = page();
  world.up = true;
  Reconnect.waits(button((it) => Reconnect.waits(it)));
  await pass(300);
  assert.ok(world.asked.length <= 8, String(world.asked.length));
  assert.ok(world.asked.at(-1) - world.asked.at(-2) >= 60);
});

test("only a lost connection or a server in trouble is worth trying again", () => {
  const { Reconnect } = page();
  for (const error of [{ code: "offline" }, { message: "HTTP 502" }, { message: "Failed to fetch" }])
    assert.equal(Reconnect.isLost(error), true);
  for (const error of [{ code: "not_found" }, { message: "HTTP 404" }, { message: "Bad list" }])
    assert.equal(Reconnect.isLost(error), false);
});
