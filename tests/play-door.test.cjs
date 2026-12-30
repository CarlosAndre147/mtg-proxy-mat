"use strict";
// What opens the game, and who is on the other side of it, says that it needs the site only
// while its files are neither on the page nor kept in the browser.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

const root = path.join(__dirname, ".."),
  SOURCE = fs.readFileSync(path.join(root, "src/ui/play-door.js"), "utf8"),
  FILES = { play: ["/play.js", "/play.css"], "play-horde": ["/play-horde.js"] },
  settled = () => new Promise((resolve) => setTimeout(resolve, 5));

function page({ kept = [], up = true, isHere = false } = {}) {
  const listeners = {},
    said = [],
    world = { up, kept: new Set(kept), entered: 0, asked: 0 },
    door = { dataset: { needs: "site" }, on: {}, addEventListener: (type, then) => (door.on[type] = then) };
  // The tags of a part answer as soon as they are in the page.
  const partOf = (name) => {
    const files = FILES[name].map((src) => ({ src, remove() {} }));
    return { files, children: files, querySelectorAll: () => files };
  };
  const context = {
    caches: { match: async (url) => (world.kept.has(url) ? {} : undefined) },
    Loads: { list: () => [], get: () => null },
    location: { hash: "" },
    addEventListener() {},
    Reconnect: { doubt: () => (world.doubted = true) },
    PlayUI: isHere ? { enter() {} } : undefined,
    hideStatus() {},
    setStatus: (...line) => said.push(line),
    t: (key) => key,
    console: { error() {} },
    document: {
      documentElement: { dataset: {} },
      addEventListener: (type, then) => (listeners[type] = then),
      querySelector: (selector) => ({ content: partOf(/"([\w-]+)"/.exec(selector)[1]) }),
      querySelectorAll: () => [door],
      importNode: (part) => part,
      body: {
        append: (part) =>
          ++world.asked &&
          setTimeout(() => {
            for (const file of part.files) world.up ? file.onload() : file.onerror();
            if (world.up) context.PlayUI = { enter: () => world.entered++ };
          }),
      },
    },
  };
  context.window = context;
  vm.runInNewContext(SOURCE, context);
  return { world, door, said, api: context.PlayDoor, change: () => listeners.connectionchange() };
}

test("the button of the game waits for the site until the game is here", async () => {
  const { world, door, said, change } = page({ up: false });
  await settled();
  assert.equal(door.dataset.needs, "site");
  await door.on.click();
  assert.deepEqual(said[0].slice(0, 3), ["main.playFailed", null, true]);
  assert.ok(world.doubted, "what failed makes the page look at its connection");
  world.up = true;
  await said[0][3]();
  assert.equal(world.entered, 1);
  assert.equal(door.dataset.needs, "");
  change();
  await settled();
  assert.equal(door.dataset.needs, "", "nor is it asked for again");
});

test("a game kept in the browser needs nothing", async () => {
  const { door, api } = page({ kept: FILES.play, up: false });
  await settled();
  assert.equal(door.dataset.needs, "");
  const horde = { dataset: { needs: "site" } };
  api.opens("play-horde", [horde]);
  await settled();
  assert.equal(horde.dataset.needs, "site", "each part has files of its own");
});

test("what failed says which server it waits for, and is tried again when that is back", () => {
  const network = fs.readFileSync(path.join(root, "src/app/network.js"), "utf8"),
    html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.match(network, /"main\.playFailed": "site"/);
  for (const [tag] of html.matchAll(/<button[^>]*data-play-open[^>]*>/g))
    assert.match(tag, /data-needs="site"/, tag);
});

test("a game that came with the page is not brought a second time", async () => {
  const { world, api } = page();
  await api.bring("play");
  const again = page({ up: false, isHere: true });
  await again.api.bring("play");
  assert.equal(again.world.asked, 0);
  assert.equal(world.asked, 1);
});
