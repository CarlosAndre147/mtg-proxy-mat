"use strict";
// The pages of the ways to play: what they say in each language, the addresses that open
// the game, and what the field does with what is written in it.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  { builtSite } = require("./built-site.cjs");
let out = null;
try {
  require("esbuild");
  require("marked");
  out = builtSite();
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}
const options = { skip: !out && "build dependencies not installed" };
const root = path.join(__dirname, ".."),
  { SITE, LANGUAGES, TEXTS } = require("../site/config.cjs"),
  { WAYS } = require("../site/play.cjs"),
  { LEVELS } = require("../src/play/horde.js"),
  ImportDetect = require("../src/core/import-detect.js");
const page = (name) => fs.readFileSync(path.join(out, name), "utf8"),
  langs = Object.keys(LANGUAGES),
  at = (lang) => (lang === "en" ? "" : `${lang}/`),
  settled = () => new Promise((resolve) => setTimeout(resolve, 5));

test("each way to play has its page in every language, with its field and its picture", options, () => {
  const sitemap = page("sitemap.xml");
  for (const lang of langs)
    for (const { path: p, mode } of WAYS) {
      const { prefix, tag } = LANGUAGES[lang],
        html = page(`${at(lang)}${p.slice(1)}.html`),
        name = `${lang} ${p}`;
      assert.ok(sitemap.includes(`<loc>${SITE}${prefix}${p}</loc>`), name);
      assert.ok(html.includes(`<html lang="${tag}">`), name);
      assert.ok(html.includes(TEXTS[lang][`${mode}Title`]), name);
      assert.match(html, new RegExp(`<form [^>]*data-mode="${mode}" data-home="${prefix || "/"}"`), name);
      assert.match(html, /<button class="action" data-needs="net">/, name);
      assert.doesNotMatch(html, /undefined|<!-- levels -->/, name);
      const picture = html.match(/<figure class="play-shot">.*?<\/figure>/)[0];
      for (const [, file] of picture.matchAll(/(?:src|srcset)="\/([^"]+)"/g)) assert.ok(fs.existsSync(path.join(out, file)), file);
      assert.match(picture, / alt="[^"]{20,}"/, name);
      const words = JSON.parse(html.match(/id="play-words">(.*?)<\/script>/)[1]).text;
      for (const key of ["imp.unsupportedOnly", "imp.moxText", "imp.listCards.other", "status.nocard", "status.loadingdeck", "err.unknown", "one"])
        assert.ok(words[key], `${name}: ${key}`);
    }
});

test("a precon on these pages, and the page of each deck, open the game with it", options, () => {
  for (const { path: p, mode } of WAYS) {
    const tiles = [...page(`pt${p}.html`).matchAll(/href="\/pt#precon=(\w+)&amp;play=(\w+)" rel="nofollow"/g)];
    assert.equal(tiles.length, 12, p);
    for (const [, file, way] of tiles) {
      assert.equal(way, mode);
      assert.ok(fs.existsSync(path.join(out, `data/precons/${file}.json`)), file);
    }
  }
  assert.match(page("pt/precons/endless-punishment.html"), /<a data-play href="\/pt#precon=EndlessPunishment_DSC&amp;play" rel="nofollow">Jogar<\/a>/);
  for (const name of ["decks", "precons/deck"]) assert.match(page(`${name}.html`), /<a data-play rel="nofollow">Play<\/a>/, name);
});

test("the page of the horde gives the levels as the rules have them", options, () => {
  for (const file of ["play/horde-mode.html", "play/horde-mode.md"]) {
    const text = page(file).replace(/<[^>]+>/g, " ");
    for (const set of Object.values(LEVELS))
      for (const { prep, cards } of Object.values(set)) assert.ok(text.includes(`${prep} turns to prepare, ${cards} cards`), `${file}: ${prep}, ${cards}`);
  }
});

test("what the pages say they are is what they are", options, () => {
  for (const { path: p, mode } of WAYS) {
    const data = [...page(`ja${p}.html`).matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1])),
      app = data.find((one) => one.applicationCategory);
    assert.equal(app.url, `${SITE}/ja${p}`);
    assert.equal(app.inLanguage, "ja");
    assert.equal(app.offers.price, 0);
    assert.equal([].concat(app["@type"]).includes("VideoGame"), mode === "horde");
    assert.doesNotMatch(JSON.stringify(data), /MultiPlayer|aggregateRating/);
    assert.ok(data.some((one) => one["@type"] === "BreadcrumbList"));
  }
});

/* ---- What is written in the field ---- */

function start({ text = "", works = true, precons = [], hasDecks = false } = {}) {
  const element = (extra = {}) => ({
    hidden: true,
    textContent: "",
    children: [],
    on: {},
    addEventListener(type, then) {
      this.on[type] = then;
    },
    append(...parts) {
      this.children.push(...parts);
    },
    replaceChildren(...parts) {
      this.children = parts;
    },
    querySelector(what) {
      return what === "button" ? (this.children[0]?.children[0] ?? null) : null;
    },
    focus() {
      world.focused = this;
    },
    ...extra,
  });
  const world = { focused: null, waits: false, watchers: [], loads: new Map(), listeners: {} },
    field = element({ value: text }),
    go = element({ hidden: false }),
    parts = Object.fromEntries(["error", "read", "mox", "count", "found", "mine"].map((name) => [name, element()]));
  parts.mox.lastElementChild = element();
  const form = element({ dataset: { mode: "horde", home: "/pt" }, querySelector: (what) => (what === ".action" ? go : parts[what.slice(6)]) }),
    words = {
      one: "one deck", "status.nocard": "no card", "status.loadingdeck": "loading", "err.unknown": "failed", "imp.cards.other": "{n} cards",
      "imp.listCards.other": "{n} in the list", "imp.ignored.one": "1 left out", "imp.unsupportedOnly": "not read", "workbench.preconSearchEmpty": "no precon", "workbench.pastedList": "pasted",
    },
    location = { href: "/pt/play/horde-mode" };
  const Loads = {
    add(load) {
      const made = { id: `load-${world.loads.size + 1}`, state: "going", ...load };
      world.loads.set(made.id, made);
      return made;
    },
    change(id, news) {
      const load = { ...world.loads.get(id), ...news };
      world.loads.set(id, load);
      for (const watch of [...world.watchers]) watch(load);
    },
    end: (id) => world.loads.delete(id),
    watch(then) {
      world.watchers.push(then);
      return () => (world.watchers = world.watchers.filter((one) => one !== then));
    },
  };
  const context = {
    ImportDetect, Loads, location, Intl, JSON, Error,
    Reconnect: { waits: () => (world.waits = true), forget: () => (world.waits = false), isLost: (error) => !!error?.isLost },
    CSS: { escape: (value) => value },
    Worker: works ? class {} : undefined,
    navigator: { locks: {} },
    localStorage: { getItem: () => (hasDecks ? "2" : null) },
    fetch: async () => ({ ok: true, json: async () => ({ decks: precons }) }),
    addEventListener: (type, then) => (world.listeners[type] = then),
    document: {
      getElementById: (id) =>
        ({ "play-start": form, "play-deck": field, "play-words": { textContent: JSON.stringify({ tag: "en", text: words }) }, loads: { dataset: { worker: "/w.js" } } })[id],
      querySelector: (what) => (what.includes('"src.notFound"') ? { textContent: "not found" } : what.includes('"err.net"') ? { textContent: "no net" } : null),
      createElement: () => element(),
    },
  };
  context.window = context;
  vm.runInNewContext(fs.readFileSync(path.join(root, "site/play.js"), "utf8"), context);
  const submit = async () => {
    form.on.submit({ preventDefault() {} });
    await settled();
    return [...world.loads.values()].at(-1);
  };
  const type = async (value) => {
    field.value = value;
    field.on.input();
    await settled();
  };
  return { world, parts, field, go, location, submit, type, Loads };
}

test("an empty field is only lit, and who has decks is offered them", async () => {
  const { world, field, parts, submit } = start();
  assert.equal(await submit(), undefined);
  assert.equal(world.focused, field);
  assert.equal(parts.mine.hidden, true);
  assert.equal(start({ hasDecks: true }).parts.mine.hidden, false);
});

test("a list goes to the table with its way of playing once a card of it is found", async () => {
  const { world, go, location, submit, Loads } = start({ text: "1 Sol Ring\n20 Swamp\nForest" }),
    load = await submit();
  assert.deepEqual([load.ask.type, load.ask.text, load.ask.title, load.play, load.isSeen], ["list", "1 Sol Ring\n20 Swamp\nForest", "pasted", "horde", true]);
  assert.equal(go.disabled, true);
  assert.equal(location.href, "/pt/play/horde-mode", "nothing is known of it yet");
  Loads.change(load.id, { art: "x.jpg" });
  assert.equal(location.href, "/pt#table");
  assert.equal(world.loads.get(load.id).isSeen, false, "from there it shows as any other deck");
});

test("a list with no card in it is told here, and leaves nothing behind", async () => {
  const { world, parts, go, location, submit, Loads } = start({ text: "1 Nothing Like This" });
  Loads.change((await submit()).id, { state: "ready" });
  assert.equal(parts.error.textContent, "no card");
  assert.equal(world.loads.size, 0);
  assert.equal(go.disabled, false);
  assert.equal(location.href, "/pt/play/horde-mode");
});

test("a private or wrong link is told here, and one lost for want of internet waits for it", async () => {
  const link = "https://archidekt.com/decks/123",
    { world, parts, submit, type, Loads } = start({ text: link });
  const load = await submit();
  assert.deepEqual([load.ask.type, load.ask.url, load.ask.text], ["link", link, ""]);
  Loads.change(load.id, { state: "failed", error: { key: "src.notFound" } });
  assert.equal(parts.error.textContent, "not found");
  assert.equal(world.waits, false);
  Loads.change((await submit()).id, { state: "failed", error: { key: "err.net", isLost: true } });
  assert.equal(parts.error.textContent, "no net");
  assert.equal(world.waits, true);
  await type("1 Sol Ring");
  assert.deepEqual([parts.error.hidden, world.waits], [true, false], "another text takes it back");
});

test("one deck at a time, and links nobody reads say so", async () => {
  const { parts, world, submit, type } = start({ text: "https://archidekt.com/decks/1\nhttps://archidekt.com/decks/2" });
  await submit();
  assert.equal(parts.error.textContent, "one deck");
  await type("https://example.com/deck/1");
  assert.deepEqual(parts.read.children.map((line) => line.textContent), ["not read"]);
  await submit();
  assert.equal(world.loads.size, 0);
  // Moxfield asks for the exported list, which keeps the address it came from.
  await type("https://moxfield.com/decks/abc");
  assert.deepEqual([parts.mox.hidden, parts.mox.lastElementChild.href], [false, "https://moxfield.com/decks/abc"]);
  await type("1 Sol Ring");
  assert.equal((await submit()).ask.url, "https://moxfield.com/decks/abc");
});

test("the name of a precon finds it, and only one with that name is played at once", async () => {
  const precons = [
    { name: "Endless Punishment", code: "DSC", count: 100, fileName: "EndlessPunishment_DSC" },
    { name: "Endless March", code: "XXX", count: 100, fileName: "EndlessMarch_XXX" },
  ];
  const { parts, world, field, submit, type } = start({ precons });
  await type("endless");
  assert.equal(parts.found.children.length, 2);
  assert.equal(await submit(), undefined, "two of them: the person says which");
  parts.found.children[1].children[0].on.click();
  assert.equal(field.value, "Endless March");
  assert.deepEqual({ ...(await submit()).ask }, { type: "precon", fileName: "EndlessMarch_XXX" });
  await type("Púnishment");
  assert.equal((await submit()).ask.fileName, "EndlessPunishment_DSC");
  world.loads.clear();
  await type("nothing with this name");
  assert.deepEqual(parts.read.children.map((line) => line.textContent), ["no precon"]);
  assert.equal(await submit(), undefined);
});

test("without a worker the table brings the deck, and who leaves gives up on it", async () => {
  const alone = start({ text: "1 Sol Ring", works: false });
  await alone.submit();
  assert.equal(alone.location.href, "/pt#table");
  const { world, submit } = start({ text: "1 Sol Ring" });
  await submit();
  world.listeners.pagehide();
  assert.equal(world.loads.size, 0);
});
