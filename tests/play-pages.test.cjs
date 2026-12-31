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

test("the table before a game has an address of its own in every language", options, () => {
  const sitemap = page("sitemap.xml");
  for (const lang of langs) {
    const { prefix } = LANGUAGES[lang],
      html = page(`${at(lang)}play.html`),
      text = TEXTS[lang];
    assert.ok(sitemap.includes(`<loc>${SITE}${prefix}/play</loc>`), lang);
    assert.ok(html.includes(`data-page="play" data-home="${prefix || "/"}"`), lang);
    assert.match(html, new RegExp(`<h1 class="pl-title">${text["play.heading"]}</h1>`), lang);
    assert.ok(!html.includes(text["home.title"]), `${lang}: the start page is not repeated`);
    // Nothing is asked for beside the page, which in most languages is inside a folder.
    for (const [all, name] of html.matchAll(/\b(?:src|href)="([^"]*)"/g)) assert.match(name, /^(?:\/|https?:|#|$)/, `${lang}: ${all}`);
    // The game is in the page, and what each way of playing needs still waits.
    assert.ok(!html.includes('data-later="play"') && html.includes('data-later="play-horde"'), lang);
    const marked = (from) => [...from.matchAll(/<a href="([^"]+)" aria-current="(\w+)">/g)].slice(0, 1).map((m) => m.slice(1))[0];
    assert.deepEqual(marked(html.match(/<nav class="site-nav".*?<\/nav>/)[0]), [`${prefix}/play`, "page"], lang);
    for (const { path: p } of WAYS)
      assert.deepEqual(marked(page(`${at(lang)}${p.slice(1)}.html`).match(/<nav class="site-nav".*?<\/nav>/)[0]), [`${prefix}/play`, "true"], lang + p);
    assert.ok(page(`${at(lang)}play.md`).includes(`${prefix}/play/horde-mode`), lang);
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
  assert.match(page("pt/precons/endless-punishment.html"), /<a class="deck-play keycap" data-play href="\/pt#precon=EndlessPunishment_DSC&amp;play" rel="nofollow">Jogar<\/a>/);
  for (const name of ["decks", "precons/deck"]) assert.match(page(`${name}.html`), /<a class="deck-play keycap" data-play rel="nofollow">Play<\/a>/, name);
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

function start({ text = "", works = true, precons = [], recent = [] } = {}) {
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
    get firstElementChild() {
      return this.children[0];
    },
    querySelector(what) {
      return what === "button" ? (this.children[0]?.children[0] ?? null) : null;
    },
    classList: { toggle() {} },
    focus() {
      world.focused = this;
    },
    ...extra,
  });
  const world = { focused: null, waits: false, watchers: [], loads: new Map(), listeners: {} },
    field = element({ value: text }),
    go = element({ hidden: false }),
    parts = Object.fromEntries(["error", "read", "mox", "count", "found"].map((name) => [name, element()]));
  parts.mox.lastElementChild = element();
  const form = element({ dataset: { mode: "horde", home: "/pt" }, querySelector: (what) => ({ ".action": go, textarea: field })[what] || parts[what.slice(6)] }),
    words = {
      one: "one deck", "status.nocard": "no card", "status.loadingdeck": "loading", "err.unknown": "failed", "imp.cards.other": "{n} cards",
      "imp.listCards.other": "{n} in the list", "imp.ignored.one": "1 left out", "imp.unsupportedOnly": "not read", "workbench.preconSearchEmpty": "no precon", "workbench.pastedList": "pasted",
    },
    location = { href: "/pt/play/horde-mode" };
  const line = () => element(),
    classes = new Set(),
    box = element({
      classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)), add: (name) => classes.add(name), remove: (name) => classes.delete(name), contains: (name) => classes.has(name) },
    }),
    kept = Object.fromEntries(
      ["mine", "recent"].map((name) => [name, element({ style: { setProperty() {} }, parentElement: box, children: [element({ lastElementChild: line() }), line()] })]),
    );
  const Loads = {
    toPlay: (ask, play, news) => Loads.add({ ask, play, ...news }),
    addressOf: ({ id, play }) => `#play=${play}&deck=${id}`,
    add(load) {
      const made = { id: `load-${world.loads.size + 1}`, state: "going", ...load };
      world.loads.set(made.id, made);
      return made;
    },
    change(id, news) {
      const load = { ...world.loads.get(id), ...news };
      world.loads.set(id, load);
      for (const watch of [...world.watchers]) watch(load);
      return load;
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
    localStorage: { getItem: () => null },
    PlayDecks: { list: async () => recent },
    Image: class {
      addEventListener() {}
    },
    fetch: async () => ({ ok: true, json: async () => ({ decks: precons, sets: ["Duskmourn"], modes: { en: ["Commander"] }, faces: { EndlessPunishment_DSC: ["abc", "Valgavoth", "br", 0, 0] } }) }),
    addEventListener: (type, then) => (world.listeners[type] = then),
    document: {
      getElementById: (id) =>
        ({ "play-start": form, "play-deck": field, "play-words": { textContent: JSON.stringify({ tag: "en", text: words }) }, loads: { dataset: { worker: "/w.js" } } })[id],
      querySelector: (what) =>
        what === ".play-kept" ? box : what.startsWith("[data-kept") ? kept[/"(\w+)"/.exec(what)[1]] : (what.includes('"src.notFound"') ? { textContent: "not found" } : what.includes('"err.net"') ? { textContent: "no net" } : null),
      createElement: () => element({ classList: { toggle() {} } }),
      documentElement: { lang: "en" },
    },
  };
  context.window = context;
  vm.createContext(context);
  for (const name of ["src/core/card-symbols.js", "src/ui/precon-face.js", "src/core/deck-field.js", "site/play.js"]) vm.runInContext(fs.readFileSync(path.join(root, name), "utf8"), context);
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
  return { world, parts, field, go, location, submit, type, Loads, kept, box };
}

test("an empty field is only lit, and the decks played before are there to choose", async () => {
  const { world, field, submit, box } = start();
  assert.equal(await submit(), undefined);
  assert.equal(world.focused, field);
  assert.equal(box.hidden, true);
  const recent = Array.from({ length: 6 }, (_, i) => ({ id: "play-" + i, title: "Deck " + i, count: 100 })),
    page = start({ recent });
  await settled();
  const [{ lastElementChild: more }, lines] = page.kept.recent.children;
  assert.ok(page.box.classList.contains("is-wide"), "more than two take the whole width");
  assert.deepEqual([page.box.hidden, page.kept.mine.hidden, page.kept.recent.hidden], [false, true, false]);
  assert.equal(lines.children[1].children[0].href, "/pt#play=horde&deck=play-1");
  assert.deepEqual(lines.children.map((one) => one.hidden), [false, false, false, false, true, true]);
  more.onclick();
  assert.ok(lines.children.every((one) => !one.hidden) && more.hidden);
});

test("a list goes to its game, and not to the table, once a card of it is found", async () => {
  const { world, go, location, submit, Loads } = start({ text: "1 Sol Ring\n20 Swamp\nForest" }),
    load = await submit();
  assert.deepEqual([load.ask.type, load.ask.text, load.ask.title, load.play, load.isSeen], ["list", "1 Sol Ring\n20 Swamp\nForest", "pasted", "horde", true]);
  assert.equal(go.disabled, true);
  assert.equal(location.href, "/pt/play/horde-mode", "nothing is known of it yet");
  Loads.change(load.id, { art: "x.jpg" });
  assert.equal(location.href, `/pt#play=horde&deck=${load.id}`);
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
  const [, who, from, mode, signs] = parts.found.children[0].children;
  assert.deepEqual([...who.children, ...from.children, mode].map((one) => one.textContent), ["Endless Punishment", "Valgavoth", "Duskmourn", "100 cards", "Commander"]);
  assert.equal(signs.children.length, 2);
  assert.equal(parts.found.children[1].children[2].children[0].textContent, "XXX", "one that nothing more is known of is still there");
  parts.found.children[1].on.click();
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
  assert.equal(alone.location.href, "/pt#play=horde&deck=load-1");
  const { world, submit } = start({ text: "1 Sol Ring" });
  await submit();
  world.listeners.pagehide();
  assert.equal(world.loads.size, 0);
});
