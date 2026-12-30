// What keeps a page from being put together before the visitor's eyes: every picture has
// its size, what the first paint needs comes in the page or is asked for early, and what
// page.js would only repeat is already written.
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
const page = (name) => fs.readFileSync(path.join(out, `${name}.html`), "utf8");
const PAGES = ["guide", "about", "privacy", "a4-or-a3", "custom-cards", "play/horde-mode", "play/solo-playtest", "precons", "precons/theme/graveyard", "precons/heavenly-inferno", "precons/endless-punishment"];
const asset = (kind) => fs.readdirSync(out).find((f) => new RegExp(`^${kind}\\.[0-9a-f]{10}\\.css$`).test(f));

test("every picture has its size, and the ones of cards their place", options, () => {
  for (const name of ["index", "pt", ...PAGES, ...PAGES.map((p) => `ja/${p}`)]) {
    const html = page(name);
    for (const [img] of html.replace(/\s+/g, " ").matchAll(/<img\b[^>]*\bsrc=[^>]*>/g)) assert.match(img, / width="\d+" height="\d+"/, `${name}: ${img}`);
    const cards = html.match(/<img\b[^>]*\bsrc="(?:\/covers\/|https:\/\/cards\.scryfall)[^>]*>/g) || [];
    const placed = [...html.matchAll(/<picture class="slot">((?:<img\b[^>]*>)+)<\/picture>/g)].flatMap((m) => m[1].match(/<img/g));
    assert.equal(cards.length, placed.length, name);
  }
});

test("the first paint has its scripts in the page and asks for the fonts of its language", options, () => {
  const css = fs.readFileSync(path.join(out, asset("style")), "utf8");
  for (const name of PAGES) {
    const html = page(name);
    assert.equal(html.match(/<script data-first-screen>/g).length, 1, name);
    assert.ok(html.indexOf("window.Slots=") < html.indexOf("<body"), name);
    assert.ok(html.indexOf("window.Privacy=") > html.indexOf('id="privacy-notice"'), name);
    for (const [, code] of html.matchAll(/<script(?: data-first-screen)?>([\s\S]*?)<\/script>/g)) new vm.Script(code);
    for (const [lang, fonts] of [["pt", ["latin"]], ["ru", ["latin", "cyrillic"]]]) {
      const asked = [...page(`${lang}/${name}`).matchAll(/<link rel="preload" href="([^"]+)" as="font"/g)].map((m) => m[1]);
      assert.deepEqual(asked.map((f) => f.match(/overpass-(\w+)\./)[1]), fonts, `${lang}/${name}`);
      for (const font of asked) assert.ok(css.includes(`url(${font})`) && fs.existsSync(path.join(out, font)), font);
    }
  }
});

test("the grid of the mat and the mana symbols come inside the styles", options, () => {
  assert.doesNotMatch(fs.readFileSync(path.join(out, asset("style")), "utf8"), /url\([^)]*mat-grid/);
  const css = fs.readFileSync(path.join(out, asset("pages")), "utf8");
  assert.equal(css.match(/data:image\/svg/g).length, 6);
  assert.doesNotMatch(css, /url\([^)]*mana-[wubrgc]\./);
});

test("the header knows the visitor before it is drawn", options, () => {
  for (const name of PAGES) {
    const script = page(name).match(/<\/header>\s*<script>([\s\S]*?)<\/script>/)[1];
    for (const key of ["proxy-mat-account", "proxy-mat-has-decks"]) assert.ok(script.includes(key), name);
  }
});

test("the lists come written the way page.js would leave them", options, () => {
  const list = page("pt/precons").match(/<li\b[^>]*data-v="[^>]*>/g);
  assert.ok(list.length > 24);
  assert.ok(list.every((li, i) => li.includes('class="later"') === i >= 24));
  assert.match(page("pt/precons"), /<button id="precon-more"[^>]*>[^<{]*24[^<{]*<\/button>/);
  for (const [, cards] of page("pt/precons/heavenly-inferno").matchAll(/<ul class="cards">([\s\S]*?)<\/ul>/g)) {
    const rows = [...cards.matchAll(/data-v="([\d.]+)"[\s\S]*?class="card-name">([^<]+)</g)].map((m) => [Number(m[1]), m[2]]);
    const sorted = [...rows].sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1], "pt-BR"));
    assert.deepEqual(rows, sorted);
  }
});

test("the passage between pages is only asked of Chromium", () => {
  // WebKit 27.2 crashed on it, together with the prefetch rules of the pages.
  const css = fs.readFileSync(path.join(__dirname, "../src/styles/passage.css"), "utf8");
  assert.match(css, /@supports \(-webkit-app-region: drag\) \{\s*@view-transition/);
  assert.equal(css.match(/@view-transition/g).length, 1);
});

test("the page is read before the styles come, and the start is lit from the first paint", options, () => {
  for (const name of ["index", "pt", ...PAGES]) {
    const head = page(name).split("</head>")[0],
      styles = head.indexOf('rel="stylesheet"');
    // A script after the styles would wait for them, and hold everything below it.
    assert.ok(head.indexOf("window.Slots=") > 0 && head.indexOf("window.Slots=") < styles, name);
    if (name !== "index") assert.doesNotMatch(head.slice(styles).replace(/<script type="[^"]*"/g, ""), /<script>/, name);
  }
  for (const name of ["index", "pt"]) {
    const html = page(name);
    assert.ok(html.indexOf("<script data-first-screen>") > html.indexOf('id="home-precons"'), name);
    assert.equal(html.match(/window\.Privacy=/g).length, 1, name);
    assert.ok(html.indexOf('id="open-session-menu"') < html.indexOf('class="lang-pick"'), name);
  }
  const css = fs.readFileSync(path.join(out, asset("style")), "utf8");
  assert.match(css, /body:not\(\.is-started\) #load-btn:disabled\{opacity:1/);
});

test("the table has its words in the page, in its language", options, () => {
  const words = (name) => JSON.parse(page(name).match(/TableSketch\.open\((\{.*?\})\)/)[1]);
  assert.equal(words("pt")["main.sheets.other"], "{n} folhas");
  assert.equal(words("index")["main.section.commander"], "Commander");
  assert.ok(words("ru")["main.cards.few"]);
  for (const name of ["index", "pt", "ru", "ja", "de"])
    for (const key of ["main.section.main", "workbench.filter.all", "workspace.inPdf", "sheets.caption"])
      assert.ok(words(name)[key], `${name}: ${key}`);
});
