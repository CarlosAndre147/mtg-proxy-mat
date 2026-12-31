const { test, before, after } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { builtSite } = require("./built-site.cjs");
let out = null;
try {
  require("esbuild");
  require("marked");
  out = builtSite();
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}
const { SITE, INDEXNOW, LANGUAGES, TEXTS } = require("../site/config.cjs");
const { MODES } = require("../src/core/precon-modes.js");
const PRECON_MODES = require("../site/content/precon-modes.json");
const { createApp } = require("../server/app.cjs");
const { notifySearchEngines } = require("../server/indexnow.cjs");
const { createPageDates } = require("../server/page-dates.cjs");
const options = { skip: !out && "build dependencies not installed" };
let app, base;
const page = (name) => fs.readFileSync(path.join(out, name), "utf8");
const urls = () => [...page("sitemap.xml").matchAll(/<loc>([^<]+)</g)].map((m) => m[1]);

before(async () => {
  if (!out) return;
  app = createApp({ root: out, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "seo-data-")) });
  await new Promise((ok) => app.server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(() => app?.close());

test("every address of the sitemap opens, points to itself and has its own title", options, async () => {
  const seen = { title: new Map(), description: new Map() };
  const all = urls();
  assert.ok(all.length > 300 * 4);
  assert.equal(new Set(all).size, all.length);
  for (const url of all) {
    const res = await fetch(base + url.slice(SITE.length), { redirect: "manual" });
    assert.equal(res.status, 200, url);
    const html = await res.text();
    assert.equal(html.match(/<link rel="canonical" href="([^"]+)"/)[1], url);
    assert.equal(html.match(/<h1\b/g)?.length, 1, `${url}: one h1`);
    assert.doesNotMatch(html, /noindex/);
    for (const data of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g))
      JSON.parse(data[1]);
    for (const [name, re] of [
      ["title", /<title>([^<]+)</],
      ["description", /<meta name="description" content="([^"]+)"/],
    ]) {
      const value = html.match(re)[1];
      assert.ok(!seen[name].has(value), `repeated ${name}: ${url} and ${seen[name].get(value)}`);
      seen[name].set(value, url);
    }
  }
});

const modePaths = MODES.map((mode) => mode.path).filter((p) => p !== "/precons");
const isMode = (url) => modePaths.some((p) => url.endsWith(p));

test("each page names its versions in the other languages, and they name it back", options, () => {
  const file = (url) => {
    const p = url.slice(SITE.length);
    return p === "/" || p === "" ? "index.html" : `${p.slice(1)}.html`;
  };
  const alternates = (url) =>
    [...page(file(url)).matchAll(/hreflang="([^"]+)" href="(https[^"]+)"/g)].map((m) => m.slice(1).join(" "));
  for (const url of urls()) {
    const own = alternates(url);
    // The modes of the precons come out in the languages that have their texts.
    const languages = isMode(url) ? PRECON_MODES : LANGUAGES;
    assert.equal(own.length, Object.keys(languages).length + 1, url);
    for (const other of own) assert.deepEqual(alternates(other.split(" ")[1]), own);
  }
});

test("links inside the pages lead somewhere", options, () => {
  const known = new Set(urls().map((u) => u.slice(SITE.length) || "/"));
  for (const name of ["index", "pt", "guide", "pt/guide", "a4-or-a3", "pt/a4-or-a3", "about", "ja/about", "custom-cards", "pt/custom-cards", "ja/custom-cards", "play/horde-mode", "ja/play/horde-mode", "de/play/solo-playtest", "decks", "ja/decks", "pt/precons", "precons", "ja/precons", "pt/precons/jumpstart", "precons/set-decks", "pt/precons/all", "pt/precons/deck", "pt/precons/theme/graveyard", "ru/precons/endless-punishment", "404", "es/404"])
    for (const [, href] of page(`${name}.html`).matchAll(/<a\b[^>]*\shref="(\/[^"#]*)/g))
      assert.ok(
        known.has(href) ||
          href.startsWith("/api/account/sign-in") ||
          // Both open, and are not for search engines.
          /\/precons\/(all|deck(\?id=[^"]+)?)$/.test(href) ||
          // A ready-made file, such as the test sheet, has to exist.
          (href.startsWith("/files/") && fs.existsSync(path.join(out, href))),
        `${name}: ${href}`,
      );
});

test("a list that came out twice is one deck, and its old addresses lead to it", options, async () => {
  const list = page("precons.html");
  assert.doesNotMatch(list.replace(/data-v="[^"]*"/g, ""), /Collector.{1,6}s Edition/);
  const slugs = [...list.matchAll(/href="\/precons\/([^"/]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const [old, now] of [
    ["/pt/precons/limit-break-collectors-edition-final-fantasy-vii", "/pt/precons/limit-break-final-fantasy-vii#collectors-edition"],
    ["/precons/breed-lethality-cm2", "/precons/breed-lethality#cm2"],
    ["/precons/breed-lethality-c16", "/precons/breed-lethality"],
    ["/precons/breed-lethality-cm2.md", "/precons/breed-lethality.md"],
  ]) {
    const res = await fetch(base + old, { redirect: "manual" });
    assert.equal(res.status, 301, old);
    assert.equal(res.headers.get("location"), now);
    assert.equal((await fetch(base + now.split("#")[0])).status, 200, now);
  }
  // Each printing brings its own file and its own cards.
  const html = page("precons/breed-lethality.html");
  assert.deepEqual(
    [...html.matchAll(/data-href="[^"]*#precon=([^"]+)"/g)].map((m) => m[1]),
    ["BreedLethality_C16", "BreedLethality_CM2"],
  );
  for (const [, ids] of html.matchAll(/data-cards="([^"]+)"/g))
    assert.match(ids, /^[0-9a-f-]{36} [0-9a-f-]{36}$/);
  assert.doesNotMatch(page("precons/endless-punishment.html"), /class="versions"/);
});

test("the button of a precon names a file the app can open", options, () => {
  const files = new Set(
    JSON.parse(page("data/precons-index.json")).decks.map((d) => d.fileName),
  );
  for (const url of urls().filter((u) => /\/precons\/(?!theme\/)/.test(u) && !isMode(u))) {
    const html = page(`${url.slice(SITE.length + 1)}.html`);
    assert.ok(files.has(decodeURIComponent(html.match(/#precon=([^"]+)"/)[1])), url);
  }
});

test("the start page arrives translated, in the language of the address", options, () => {
  for (const [lang, { tag }] of Object.entries(LANGUAGES)) {
    const html = page(lang === "en" ? "index.html" : `${lang}.html`);
    assert.ok(html.includes(`<html lang="${tag}" data-page-lang="${lang}">`), lang);
    assert.ok(html.includes(`>${TEXTS[lang]["home.title"]}</h1>`), lang);
    assert.equal(html.match(/id="home-precons"[^>]*>(.*?)<\/ul>/s)[1].match(/<li>/g).length, 28);
    // On an empty table each cover brings its own deck, and there is one main title.
    const covers = [...html.matchAll(/\/precons\/([^"/]+)" data-precon="([^"]+)"/g)];
    assert.equal(covers.length, 28, lang);
    for (const [, slug, file] of covers)
      assert.ok(page(`precons/${slug}.html`).includes(`#precon=${file}"`), file);
    assert.equal(html.match(/<h1\b/g).length, 1, lang);
    assert.doesNotMatch(html, /data-site|data-choose-language|id="site-footer"/);
    // Only the address without a language sends visitors to their own.
    assert.equal(/location\.replace/.test(html), lang === "en");
    // The page's locale arrives with it, before the app code.
    const own = html.match(/locales\/(\w+)\.\w+\.js/g) || [];
    assert.equal(own.length, ["en", "pt"].includes(lang) ? 0 : 1, lang);
  }
});

test("every page has the same header and footer, and the texts are complete", options, () => {
  const frame = (html) => [
    html.match(/<nav class="site-nav"[^>]*>(.*?)<\/nav>/s)[1].replace(/ aria-current="\w+"/g, ""),
    html.match(/<footer[^>]*>\s*(<p>.*?<\/p>)/s)[1],
  ];
  for (const lang of Object.keys(LANGUAGES)) {
    assert.deepEqual(Object.keys(TEXTS[lang]).sort(), Object.keys(TEXTS.en).sort(), lang);
    const p = lang === "en" ? "" : `${lang}/`;
    const home = frame(page(p ? `${lang}.html` : "index.html"));
    for (const name of ["guide", "a4-or-a3", "custom-cards", "play", "play/horde-mode", "about", "decks", "precons", "precons/endless-punishment", "404"]) {
      const html = page(`${p}${name}.html`);
      assert.deepEqual(frame(html), home, `${lang} ${name}`);
      // The list count and the price calculator carry gaps for the browser to fill,
      // and mana costs are written with braces.
      const visible = html.replace(/<script[\s\S]*?<\/script>|\sdata-(?:text|math|cost)="[^"]*"/g, "");
      assert.doesNotMatch(visible, /\{\w+\}|undefined/, `${lang} ${name}`);
    }
  }
});

test("the page of community decks has its words in every language and offers what the server takes", options, () => {
  const { FORMATS, THEMES, COMPANIONS } = require("../server/deck-filters.cjs");
  const script = fs.readFileSync(path.join(__dirname, "../site/decks.js"), "utf8");
  const used = [...script.matchAll(/\bt\(\s*"([\w.]+)"/g)].map((m) => m[1]);
  used.push(...[...script.matchAll(/"((?:decks|precons|src|main)\.\w+)"/g)].map((m) => m[1]).filter((k) => k !== "main.cards"));
  assert.ok(used.length > 40);
  for (const lang of Object.keys(LANGUAGES)) {
    const at = lang === "en" ? "" : `${lang}/`,
      html = page(`${at}decks.html`),
      words = JSON.parse(html.match(/id="deck-words">([\s\S]*?)<\/script>/)[1]);
    for (const key of used) assert.ok(words.text[key], `${lang} ${key}`);
    for (const name of ["one", "other"]) assert.ok(words.text[`main.cards.${name}`] || name === "one", lang);
    // Filters live in the address, and all of them are this one page for a search engine.
    assert.ok(html.includes(`<link rel="canonical" href="${SITE}/${at}decks"`), lang);
    const values = (from) => [...from.matchAll(/ value="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(values(html.match(/<select id="deck-format">.*?<\/select>/s)[0]), ["any", ...FORMATS.map((f) => f.key)]);
    assert.deepEqual(values(html.match(/<select id="deck-companion">.*?<\/select>/s)[0]), Object.keys(COMPANIONS));
    assert.deepEqual(values(html.match(/<div class="deck-choices">.*?<\/div>/s)[0]), Object.keys(THEMES));
    assert.ok(page(at ? `${lang}.html` : "index.html").includes(`id="imp-find" class="imp-find" href="/${at}decks"`), lang);
  }
});

test("the custom cards page is reached from each start page and leads to the tool", options, () => {
  const llms = page("llms.txt");
  assert.ok(llms.includes(`${SITE}/custom-cards.md`));
  assert.match(page("llms-full.txt"), /^# Custom MTG proxies/m);
  for (const lang of Object.keys(LANGUAGES)) {
    const { prefix } = LANGUAGES[lang],
      at = lang === "en" ? "" : `${lang}/`,
      home = page(lang === "en" ? "index.html" : `${lang}.html`),
      html = page(`${at}custom-cards.html`);
    assert.ok(urls().includes(`${SITE}${prefix}/custom-cards`), lang);
    assert.ok(home.includes(`<a href="${prefix}/custom-cards">${TEXTS[lang]["home.custom-cards"]}</a>`), lang);
    assert.ok(html.includes(`<a class="action" href="${prefix || "/"}">${TEXTS[lang].customAction}</a>`), lang);
    assert.equal(html.match(/<h2/g).length, 6, `${lang}: translation up to date`);
    assert.doesNotMatch(html, /<article[^>]* lang="en"/);
    assert.ok(html.includes('"@type":"BreadcrumbList"'), lang);
    assert.ok(page(`${at}custom-cards.md`).includes("750 × 1040"), lang);
    assert.ok(page(`${at}guide.html`).includes(`href="${prefix}/custom-cards"`), lang);
  }
});

test("one address per page, Markdown on request, and a real 404", options, async () => {
  const get = (p, headers = {}) => fetch(base + p, { headers, redirect: "manual" });
  for (const [from, to] of [["/guide/", "/guide"], ["/guide.html", "/guide"], ["/index.html", "/"], ["/pt/", "/pt"]]) {
    const res = await get(from);
    assert.equal(res.status, 301, from);
    assert.equal(res.headers.get("location"), to);
  }
  const md = await get("/guide", { accept: "text/markdown, text/html;q=0.8" });
  assert.match(md.headers.get("content-type"), /^text\/markdown/);
  assert.match(md.headers.get("vary"), /Accept(,|$)/);
  assert.match(await md.text(), /^# How to print/);
  assert.match((await get("/guide", { accept: "text/html" })).headers.get("content-type"), /^text\/html/);
  assert.match(await (await get("/es/nothing")).text(), /<html lang="es">/);
  const missing = await get("/nothing-here");
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /noindex/);
  assert.equal((await get("/.pages.json")).status, 404);
  assert.equal((await get("//example.com/")).status, 404);
});

test("robots, llms.txt and the crawler key are served", options, async () => {
  const text = async (p) => (await fetch(base + p)).text();
  assert.match(await text("/robots.txt"), /Sitemap: https:.*\/sitemap\.xml/);
  const llms = await text("/llms.txt");
  assert.match(llms, /^# Proxy Mat\n\n> /);
  for (const [, url] of llms.matchAll(/\]\((https[^)]+)\)/g))
    assert.equal((await fetch(base + url.slice(SITE.length))).status, 200, url);
  assert.equal(await text(`/${INDEXNOW}.txt`), INDEXNOW);
});

test("search engines hear only about pages that changed", options, async () => {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(":memory:"),
    root = fs.mkdtempSync(path.join(os.tmpdir(), "seo-ping-")),
    calls = [];
  const write = (pages) =>
    fs.writeFileSync(path.join(root, ".pages.json"), JSON.stringify({ site: "https://x.dev", key: "k", pages }));
  let ok = false;
  const run = () =>
    notifySearchEngines({ root, db, fetch: async (_, o) => (calls.push(JSON.parse(o.body).urlList), { ok, status: 500 }) });
  write([["https://x.dev/a", "1"], ["https://x.dev/b", "1"]]);
  assert.equal(await run(), 0, "a refused ping does not count");
  ok = true;
  assert.equal(await run(), 2);
  assert.equal(await run(), 0);
  write([["https://x.dev/a", "1"], ["https://x.dev/b", "2"]]);
  await run();
  assert.deepEqual(calls.at(-1), ["https://x.dev/b"]);
  assert.equal(calls.length, 3);
});

test("every page carries the privacy notice, and each language has its privacy page", options, () => {
  let sections = 0;
  for (const lang of Object.keys(LANGUAGES)) {
    const at = lang === "en" ? "" : `${lang}/`;
    for (const name of ["precons", "decks", "guide", "custom-cards", "play", "play/horde-mode", "play/solo-playtest", "about", "privacy"]) {
      const html = page(`${at}${name}.html`);
      assert.equal(html.match(/data-choose="(yes|no)"/g).length, 2, `${lang} ${name}`);
      assert.match(html, /<section [^>]*id="privacy-notice"[^>]* hidden>/);
      assert.match(html, /data-privacy-choice/);
      assert.ok(html.includes(`href="/${at}privacy"`), `${lang} ${name}`);
    }
    const html = page(`${at}privacy.html`),
      count = html.match(/<h2/g).length;
    assert.equal(count, (sections ||= count), lang);
    assert.ok(html.includes(`href="/${at}about"`), lang);
    assert.match(page(lang === "en" ? "index.html" : `${lang}.html`), /data-privacy-choice/);
  }
});

test("every card of a list says its cost, value and colors, and the views have texts", options, () => {
  const html = page("pt/precons/endless-punishment.html");
  assert.match(html, /<li data-v="2" data-colors="b" data-cost="\{1\}\{B\}"><button[^>]*><span class="card-name">Blood Artist<\/span><span class="cost" aria-hidden="true"><i>1<\/i><i data-c="b"><\/i><\/span></);
  assert.match(html, /<li data-v="0"><button[^>]*><b>8<\/b> <span class="card-name">Mountain</);
  for (const lang of Object.keys(LANGUAGES)) {
    const at = lang === "en" ? "" : lang + "/";
    for (const name of ["precons/endless-punishment", "precons/deck", "decks"]) {
      const room = page(`${at}${name}.html`).match(/<section[^>]* id="room"[\s\S]*?<\/section>/)[0];
      assert.equal(room.match(/<(?!section)[^>]* data-view=/g).length, 4, `${lang} ${name}`);
      assert.doesNotMatch(room, />undefined<|"undefined"|list\./, lang);
    }
  }
});

test("every precon of a mode is in its list and opens, whatever its page", options, async () => {
  const files = JSON.parse(page("data/precons-index.json")).decks.map((d) => d.fileName),
    catalogue = JSON.parse(page("data/precon-list.json"));
  assert.deepEqual(Object.keys(catalogue), MODES.map((mode) => mode.key));
  let decks = 0;
  for (const { key, path: address } of MODES) {
    const html = page(`${address.slice(1)}.html`);
    decks += catalogue[key].length;
    for (const [to, name] of catalogue[key]) {
      assert.ok(html.includes(`href="/precons/${to}"`), `${key}: ${name}`);
      if (to.startsWith("deck?id=")) assert.ok(files.includes(decodeURIComponent(to.slice(8))), to);
    }
    // One address for each mode, in the page as it comes, and the one of the page marked.
    for (const mode of MODES) assert.ok(html.includes(`href="${mode.path}" data-mode="${mode.key}"`), key);
    assert.match(html, new RegExp(`data-mode="${key}" aria-current="page"`));
  }
  assert.match(page("precons.html"), new RegExp(`data-mode="all"[^>]*>.*?<small>${decks.toLocaleString("en-US")}</small>`));
  for (const name of ["precons/all", "precons/deck"]) assert.match(page(`${name}.html`), /noindex/);
  // What the page of a deck without its own reads.
  const { page: about } = JSON.parse(page("data/precons/AboveTheClouds2_JMP.json"));
  assert.equal(about.name, "Above the Clouds");
  assert.equal(about.versions[about.version].id, "AboveTheClouds2_JMP");
  assert.equal(about.others.length, 12);
  assert.equal(new Set(about.others.map(([file]) => file)).size, 12);
  assert.equal(JSON.parse(page("data/precons/EndlessPunishment_DSC.json")).page.slug, "endless-punishment");
});

test("a precon page says in each language what people type to print it", options, () => {
  // The word for the deck and the one for printing it.
  const words = {
    en: ["precon", /Print/], pt: ["precon", /Imprimir/], es: ["precon", /Imprimir/], de: ["Precon", /drucken/],
    fr: ["précon", /Imprimer/], it: ["precon", /Stampare/], ru: ["прекон", /Распечатать/], ja: [null, /印刷/],
  };
  const slugs = urls()
    .flatMap((u) => u.match(new RegExp(`^${SITE}/precons/([^/]+)$`))?.[1] || [])
    // The lists of the other modes are beside the decks.
    .filter((slug) => !MODES.some((mode) => mode.path === `/precons/${slug}`));
  assert.ok(slugs.length > 150);
  for (const [lang, [noun, print]] of Object.entries(words))
    for (const slug of slugs) {
      const html = page(`${lang === "en" ? "" : `${lang}/`}precons/${slug}.html`),
        title = html.match(/<title>([^<]+)</)[1],
        description = html.match(/<meta name="description" content="([^"]+)"/)[1],
        name = html.match(/<h1>([^<]+)</)[1];
      assert.ok(title.includes(name), `${lang} ${slug}: ${title}`);
      assert.match(title, print, `${lang} ${slug}: ${title}`);
      if (noun) assert.ok(title.includes(noun), `${lang} ${slug}: ${title}`);
      assert.ok(description.includes(name) && description.includes("PDF"), `${lang} ${slug}: ${description}`);
      // What the deck is comes under its name, and the button that prints it follows.
      assert.match(html, /<\/h1>\n<p class="deck-from deck-line">[^<]*(precon|Precon|Précon|Прекон|構築済みデッキ)/, `${lang} ${slug}`);
      assert.match(html, /<a class="action" href="[^"]*#precon=/, `${lang} ${slug}`);
      assert.doesNotMatch(html, /\{(name|from|total|commanders|card)\}/, `${lang} ${slug}`);
    }
});

test("the texts of a precon with two commanders, and of a name too long for its title", options, () => {
  const read = (name) => {
    const html = page(`${name}.html`);
    return {
      html,
      title: html.match(/<title>([^<]+)</)[1],
      description: html.match(/<meta name="description" content="([^"]+)"/)[1],
    };
  };
  const two = read("pt/precons/timey-wimey");
  assert.match(two.title, /^Imprimir o precon Timey-Wimey .*em proxy/);
  assert.match(two.description, /Doctor Who, 2023.*The Tenth Doctor e Rose Tyler/);
  assert.match(two.html, /alt="Rose Tyler, comandante do precon Timey-Wimey"/);
  assert.match(two.html, /data-name="Rose Tyler"/);
  assert.match(two.html, /<h2 class="list-title">Lista do precon Timey-Wimey<\/h2>/);
  const long = read("precons/angels-theyre-just-like-us-but-cooler-and-with-wings");
  assert.match(long.title, /^Print the Angels: .* precon$/);
  assert.match(page("precons/timey-wimey.md"), /^# Timey-Wimey precon decklist\n[\s\S]*\]\(https:[^)]*\/#precon=TimeyWimey_WHO\)/);
});

test("the sitemap has the day each page changed, and none before a page is seen to change", options, () => {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(":memory:"),
    root = fs.mkdtempSync(path.join(os.tmpdir(), "seo-dates-")),
    sitemap = "<url><loc>https://x.dev/a</loc></url><url><loc>https://x.dev/b</loc></url>";
  const start = (a, b, day) => {
    fs.writeFileSync(path.join(root, ".pages.json"), JSON.stringify({ pages: [["https://x.dev/a", a], ["https://x.dev/b", b]] }));
    const text = createPageDates({ root, db, now: () => new Date(`${day}T09:00:00Z`) }).write(sitemap);
    return ["a", "b"].map((name) => text.match(new RegExp(`/${name}</loc>(?:<lastmod>([^<]+)</lastmod>)?`))[1]);
  };
  // What the search engines were told before there were dates is where they start from.
  db.exec("CREATE TABLE announced (url TEXT PRIMARY KEY, digest TEXT NOT NULL) WITHOUT ROWID");
  db.exec("INSERT INTO announced VALUES ('https://x.dev/a', '1'), ('https://x.dev/b', '1')");
  assert.deepEqual(start("1", "2", "2026-01-01"), [undefined, "2026-01-01"]);
  assert.deepEqual(start("1", "2", "2026-01-02"), [undefined, "2026-01-01"]);
  assert.deepEqual(start("2", "2", "2026-01-03"), ["2026-01-03", "2026-01-01"]);
});

test("a link to the game is shown with a picture of it", options, async () => {
  for (const [p, name] of [["/", "preview"], ["/play", "preview-play"], ["/pt/play/solo-playtest", "preview-play"], ["/play/horde-mode", "preview-horde"]]) {
    const html = await (await fetch(base + p)).text();
    assert.equal(html.match(/og:image" content="([^"]+)"/)[1], `${SITE}/${name}.png`, p);
    assert.equal((await fetch(`${base}/${name}.png`)).status, 200);
  }
});
