"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "../src/app/reconnect.js"), "utf8");

// A page whose clock only moves when told to, and a server that can be out.
function page({ dataset = {}, controller, stored = {} } = {}) {
  let now = 0,
    timers = [];
  const world = { up: false, scans: false, asked: [], told: [], stored },
    listeners = {},
    listen = (type, then) => (listeners[type] = then);
  const context = {
    navigator: { onLine: true, serviceWorker: { controller } },
    document: {
      hidden: false,
      documentElement: { dataset },
      addEventListener: listen,
      dispatchEvent: ({ detail }) => detail && world.told.push([now / 1000, detail.out]),
    },
    Event: class {},
    CustomEvent: class {
      constructor(type, { detail }) {
        this.detail = detail;
      }
    },
    sessionStorage: {
      getItem: (key) => world.stored[key] ?? null,
      setItem: (key, value) => (world.stored[key] = value),
      removeItem: (key) => delete world.stored[key],
    },
    addEventListener: listen,
    AbortSignal: { timeout() {} },
    Date: { now: () => 1e9 + now },
    setTimeout: (run, ms) => timers.push({ run, at: now + ms, id: timers.length + 1 }),
    clearTimeout: (id) => (timers = timers.map((x, i) => (i + 1 === id ? null : x))),
    fetch: async (url) => {
      const isScan = /scryfall/.test(url),
        isThere = typeof world.scans === "function" ? world.scans(url) : world.scans;
      if (!isScan) world.asked.push(now / 1000);
      if (isScan ? isThere : world.up === "trouble") return { ok: false };
      if (isScan || !world.up) throw new TypeError("Failed to fetch");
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
  return { Reconnect, world, pass, button, listeners, dataset };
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
  for (const error of [
    { code: "offline" },
    { message: "HTTP 502" },
    { message: "Failed to fetch" },
    { message: "Response served by service worker is an error" },
  ])
    assert.equal(Reconnect.isLost(error), true);
  for (const error of [{ code: "not_found" }, { message: "HTTP 404" }, { message: "Bad list" }])
    assert.equal(Reconnect.isLost(error), false);
});

test("a server that is out for a few seconds is not told", async () => {
  const { Reconnect, world, pass } = page();
  world.scans = true;
  Reconnect.doubt();
  await pass(4);
  world.up = true;
  await pass(60);
  assert.deepEqual(world.told, []);
});

test("being out is told once, in every place the page looks, and so is coming back", async () => {
  const { Reconnect, world, pass, dataset } = page();
  Reconnect.doubt();
  await pass(600);
  assert.equal(world.told.length, 1);
  assert.ok(world.told[0][0] >= 6 && world.told[0][0] <= 10, String(world.told[0][0]));
  assert.deepEqual([Reconnect.out, dataset.out, world.stored["proxy-mat-out"]], ["net", "net", "net"]);
  world.up = true;
  await pass(16);
  assert.equal(world.told.length, 2);
  assert.deepEqual([Reconnect.out, "out" in dataset, world.stored], ["", false, {}]);
  const { length } = world.asked;
  await pass(600);
  assert.equal(world.asked.length, length);
});

test("no connection, only our server and only the pictures are three things", async () => {
  for (const [up, scans, says] of [
    [false, false, "net"],
    [false, true, "site"],
    ["trouble", false, "site"],
    [true, false, "scans"],
  ]) {
    const { Reconnect, world, pass } = page();
    Object.assign(world, { up, scans });
    Reconnect.doubtScans();
    await pass(20);
    assert.equal(Reconnect.out, says);
  }
});

test("one picture that does not exist is not Scryfall being out", async () => {
  const { Reconnect, world, pass } = page();
  Object.assign(world, { up: true, scans: true });
  Reconnect.doubtScans();
  await pass(60);
  assert.equal(world.told.length, 0);
});

test("what waits is still tried while only the pictures are out", async () => {
  const { Reconnect, world, pass, button } = page();
  world.up = true;
  Reconnect.doubtScans();
  await pass(20);
  const it = button();
  Reconnect.waits(it);
  await pass(20);
  assert.equal(it.clicks, 1);
});

test("a page opened already without a connection starts from there and looks right away", async () => {
  const { Reconnect, world, pass } = page({ dataset: { out: "net" } });
  assert.equal(Reconnect.out, "net");
  world.up = true;
  await pass(1);
  assert.deepEqual(world.told, [[0, ""]]);
});

test("touching a page left open for long looks at the server, only where the site is kept", async () => {
  for (const [controller, asked] of [[{}, 1], [null, 0]]) {
    const { world, pass, listeners } = page({ controller });
    world.up = true;
    await pass(30);
    listeners.pointerdown();
    await pass(1);
    assert.equal(world.asked.length, 0);
    await pass(60);
    listeners.pointerdown();
    listeners.pointerdown();
    await pass(1);
    assert.equal(world.asked.length, asked);
  }
});

test("whoever touches what is out in the first seconds is told right away", async () => {
  const { Reconnect, world, pass } = page();
  assert.equal(Reconnect.tellNow(), "");
  Reconnect.doubt();
  await pass(1);
  assert.deepEqual(world.told, []);
  assert.equal(Reconnect.tellNow(), "net");
  await pass(60);
  assert.deepEqual(world.told, [[1, "net"]]);
});

test("either half of Scryfall being out is Scryfall being out", async () => {
  for (const half of ["api", "cards"]) {
    const { Reconnect, world, pass } = page();
    Object.assign(world, { up: true, scans: (url) => !url.includes(`//${half}.`) });
    Reconnect.doubtScans();
    await pass(20);
    assert.equal(Reconnect.out, "scans", half);
  }
});

test("a button still held is not pressed, and goes on waiting", async () => {
  const { Reconnect, world, pass, button } = page();
  world.up = true;
  Reconnect.doubtScans();
  await pass(20);
  const it = Object.assign(button(), { dataset: { limited: "" } });
  Reconnect.waits(it);
  await pass(60);
  assert.equal(it.clicks, 0);
  world.scans = true;
  it.dataset = {};
  await pass(20);
  assert.equal(it.clicks, 1);
});

test("only the first page opened without a connection has something new to tell", () => {
  const dataset = { out: "net" };
  assert.equal(page({ dataset }).Reconnect.isNews, true);
  assert.equal(page({ dataset, stored: { "proxy-mat-out": "net" } }).Reconnect.isNews, false);
  assert.equal(page().Reconnect.isNews, false);
});
