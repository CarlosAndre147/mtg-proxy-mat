"use strict";
/* A picture that did not come for want of a connection, once the connection is back. */
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

const ROOT = path.join(__dirname, ".."),
  SOURCE = fs.readFileSync(path.join(ROOT, "src/app/reconnect.js"), "utf8"),
  SCAN = "https://cards.scryfall.io/normal/front/a/b/ab.jpg";

// A page with a clock of its own, and pictures that come only while Scryfall answers.
function page() {
  const world = { site: true, scans: true, gone: new Set(), asked: [] },
    listeners = {},
    images = [];
  let now = 0,
    timers = [];
  const listen = (type, then) => (listeners[type] ||= []).push(then),
    fire = (type, event = {}) => (listeners[type] || []).forEach((then) => then(event));
  function picture(src, isInPage = true) {
    const own = {},
      names = new Set();
    let address = null;
    const img = {
      complete: true,
      naturalWidth: 0,
      hidden: false,
      classList: { add: (name) => names.add(name), remove: (name) => names.delete(name), contains: (name) => names.has(name) },
      getAttribute: () => address,
      removeAttribute: () => (address = null),
      addEventListener: (type, then) => (own[type] ||= []).push(then),
      get src() {
        return address || "";
      },
      set src(value) {
        address = value;
        world.asked.push(value);
        const isThere = world.scans && !world.gone.has(value);
        img.naturalWidth = isThere ? 488 : 0;
        if (!isThere) names.add("is-failed");
        for (const then of own[isThere ? "load" : "error"] || []) then();
        if (!isThere && isInPage) fire("error", { target: img });
      },
    };
    if (isInPage) images.push(img);
    img.start = () => (img.src = src);
    return img;
  }
  const context = {
    navigator: { onLine: true, serviceWorker: {} },
    document: {
      hidden: false,
      images,
      documentElement: { dataset: {} },
      addEventListener: listen,
      dispatchEvent: (event) => fire(event.type, event),
    },
    Event: class {
      constructor(type) {
        this.type = type;
      }
    },
    CustomEvent: class {
      constructor(type, { detail }) {
        Object.assign(this, { type, detail });
      }
    },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener: listen,
    AbortSignal: { timeout() {} },
    Date: { now: () => 1e9 + now },
    setTimeout: (run, ms) => timers.push({ run, at: now + ms }),
    clearTimeout: (id) => id && (timers[id - 1] = null),
    fetch: async (url) => {
      if (!(/scryfall/.test(url) ? world.scans : world.site)) throw new TypeError("Failed to fetch");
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
  const net = (is) => {
    world.site = world.scans = is;
    fire(is ? "online" : "offline");
  };
  return { Reconnect, world, pass, picture, net, listen };
}

test("a picture that failed without a connection comes when it is back", async () => {
  const { net, picture, pass, world } = page(),
    img = picture(SCAN);
  net(false);
  img.start();
  await pass(30);
  assert.equal(img.naturalWidth, 0);
  net(true);
  await pass(20);
  assert.ok(img.naturalWidth && !img.classList.contains("is-failed"));
  // Asked for once more, and not again.
  await pass(600);
  assert.equal(world.asked.length, 2);
});

test("it comes too when the page never got to say that it was out", async () => {
  const { Reconnect, net, picture, pass } = page(),
    img = picture(SCAN);
  net(false);
  img.start();
  await pass(1);
  net(true);
  await pass(10);
  assert.equal(Reconnect.out, "");
  assert.ok(img.naturalWidth);
});

test("and when only our server stays out, as the pictures are not of it", async () => {
  const { Reconnect, world, net, picture, pass } = page(),
    img = picture(SCAN);
  net(false);
  img.start();
  await pass(30);
  world.scans = true;
  await pass(20);
  assert.equal(Reconnect.out, "site");
  assert.ok(img.naturalWidth);
});

test("a second failure right after the first one is looked into as well", async () => {
  const { world, picture, pass } = page(),
    one = picture(SCAN),
    two = picture(SCAN.replace("ab", "cd"));
  world.scans = false;
  one.start();
  await pass(10);
  world.scans = true;
  await pass(16);
  assert.ok(one.naturalWidth);
  world.scans = false;
  two.start();
  await pass(5);
  world.scans = true;
  await pass(16);
  assert.ok(two.naturalWidth);
});

test("a picture Scryfall does not have is not asked for without end", async () => {
  const { world, net, picture, pass } = page(),
    img = picture(SCAN);
  world.gone.add(SCAN);
  net(false);
  img.start();
  await pass(30);
  net(true);
  await pass(3600);
  assert.ok(world.asked.length <= 4, String(world.asked.length));
});

test("a hidden picture comes back to its place", async () => {
  const { Reconnect, net, picture, pass } = page(),
    img = picture(SCAN);
  Reconnect.hideMissing(img);
  net(false);
  img.start();
  assert.equal(img.hidden, true);
  await pass(30);
  net(true);
  await pass(20);
  assert.ok(img.naturalWidth && !img.hidden);
});

test("whoever keeps pictures out of the page asks for them again", async () => {
  const { Reconnect, listen, net, picture, pass } = page(),
    aside = picture(SCAN, false);
  listen("picturesback", () => Reconnect.askPictures([aside]));
  net(false);
  aside.start();
  await pass(30);
  net(true);
  await pass(20);
  assert.ok(aside.naturalWidth);
});

// Thrown away, there would be nothing left to ask for.
test("no picture is taken out of the page for not coming", () => {
  const found = [];
  for (const folder of ["src", "site"])
    for (const name of fs.readdirSync(path.join(ROOT, folder), { recursive: true }))
      if (name.endsWith(".js") && /"error",\s*\(\)\s*=>\s*\w+\.remove\(\)/.test(fs.readFileSync(path.join(ROOT, folder, name), "utf8")))
        found.push(name);
  assert.deepEqual(found, []);
});
