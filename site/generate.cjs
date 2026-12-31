"use strict";
// Writes what search engines and AI crawlers read: the start page in every
// language, guide, about, Commander precons, Markdown versions, sitemap, robots
// and llms.txt.
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const { createHash } = require("node:crypto");
const { marked } = require("marked");
const { byDate, SITE, NAME, LANGUAGES, INDEXNOW, TEXTS, fill } = require("./config.cjs");
const FIGURES = require("./figures.cjs");
const PAPER_MATH = require("./content/a4-or-a3.json");
const preconPages = require("./precons.cjs"),
  { FIRST_SCREEN } = preconPages;
const preconLists = require("./precon-lists.cjs");
const deckPage = require("./decks.cjs");
const how = require("./how.cjs");
const { wordsFor } = require("./deck-view.cjs");
const { plain } = require("../src/core/deck-math.js");
const { MODES } = require("../src/core/precon-modes.js");
const playPages = require("./play.cjs");

const LANGS = Object.keys(LANGUAGES);
const BASICS = /^(Snow-Covered )?(Plains|Island|Swamp|Mountain|Forest|Wastes)$/;
const COLLECTORS = / Collector['’]s Edition/i;
const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const slug = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’.]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const url = (lang, p) => {
  const full = LANGUAGES[lang].prefix + (p === "/" ? "" : p);
  return full || "/";
};
const abs = (lang, p) => SITE + url(lang, p).replace(/^\/$/, "/");
// The file name an address is served from, without the extension.
const fileFor = (lang, p) => (p === "/" ? (lang === "en" ? "index" : lang) : url(lang, p).slice(1));
const jsonLd = (data) =>
  `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
const scryfallImage = (id, size = "normal") =>
  `https://cards.scryfall.io/${size}/front/${id[0]}/${id[1]}/${id}.jpg`;
const commanderNames = (lang) => (d) => d.commanders.map((c) => c.name).join(TEXTS[lang].and);
const readContent = (name, lang) =>
  fs.readFileSync(path.join(__dirname, "content", `${name}.${lang}.md`), "utf8").replace(/\r\n/g, "\n");
const stripComments = (md) => md.replace(/<!--[\s\S]*?-->\s*/g, "");
const absoluteLinks = (md) => stripComments(md).replace(/\]\(\//g, `](${SITE}/`);

// The interface strings live in the site's scripts, and an empty DOM is enough to read them.
function loadStrings(root) {
  const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
  const html = read("index.html");
  const files = [...html.matchAll(/<script src="([\w/-]*i18n\.js)"/g)].map((m) => m[1]);
  const context = {
    document: {
      getElementById: () => null,
      querySelectorAll: () => [],
      documentElement: { dataset: {} },
      dispatchEvent() {},
      addEventListener() {},
    },
    navigator: { languages: ["en"] },
    CustomEvent: class {},
    Intl,
  };
  context.window = context;
  const localeFiles = fs.readdirSync(path.join(root, "src/i18n/locales")).map((f) => read(`src/i18n/locales/${f}`));
  vm.runInNewContext(
    [...localeFiles, ...files.map(read)].join("\n;\n") +
      "\n;globalThis.loaded = { ...STRINGS, ...LOCALES };",
    context,
  );
  return context.loaded;
}

// The same translation the browser does, already in the HTML.
function translate(html, lang, STRINGS) {
  const t = (key) => STRINGS[lang]?.[key] ?? STRINGS.en[key];
  // Text only the site pages have, which the browser leaves alone.
  html = html.replace(
    /(<[a-z0-9]+\b[^>]*?)\sdata-site="([^"]+)"([^>]*>)[^<]*/g,
    (_, a, key, b) => a + b + esc(TEXTS[lang][key]),
  );
  html = html.replace(
    /\salt=""\s+data-site-alt="([^"]+)"/g,
    (_, key) => ` alt="${esc(TEXTS[lang][key])}"`,
  );
  html = html.replace(
    /<([a-z][a-z0-9]*)\b((?:"[^"]*"|[^">])*?\sdata-i18n="([^"]+)"(?:"[^"]*"|[^">])*)>([^<]*)<\/\1(\s*)>/g,
    (all, tag, attrs, key, _text, space) => {
      const text = t(key);
      // Sentences with a gap and the translators' note are left for the browser.
      if (text == null || /\{\w+\}/.test(text) || /data-stars/.test(attrs)) return all;
      return `<${tag}${attrs}>${esc(text)}</${tag}${space}>`;
    },
  );
  return html.replace(/<[a-z][a-z0-9]*\b(?:"[^"]*"|[^">])*>/g, (tag) => {
    for (const [data, attr] of [
      ["placeholder", "placeholder"],
      ["title", "title"],
      ["aria", "aria-label"],
      ["label", "label"],
    ]) {
      const key = tag.match(new RegExp(`\\sdata-i18n-${data}="([^"]+)"`))?.[1];
      const text = key && t(key);
      if (!text || /\{\w+\}/.test(text)) continue;
      const bare = tag.replace(new RegExp(`\\s${attr}="[^"]*"`), "");
      tag = bare.replace(/^<[a-z0-9]+/, (m) => `${m} ${attr}="${esc(text)}"`);
    }
    return tag;
  });
}

// The picture a link is shown with: the ways to play have theirs (scripts/lobby-scenes.cjs).
const pictureOf = (p) => `${SITE}/preview${p === "/play/horde-mode" ? "-horde" : /^\/play\b/.test(p) ? "-play" : ""}.png`;

function headTags({ lang, p, title, description, md, extra = "" }) {
  const alternates = LANGS.map(
    (l) => `<link rel="alternate" hreflang="${l}" href="${abs(l, p)}">`,
  );
  return [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}">`,
    `<link rel="canonical" href="${abs(lang, p)}">`,
    ...alternates,
    `<link rel="alternate" hreflang="x-default" href="${abs("en", p)}">`,
    md ? `<link rel="alternate" type="text/markdown" href="${md}">` : "",
    `<meta name="robots" content="max-image-preview:large">`,
    `<meta name="theme-color" media="(prefers-color-scheme: light)" content="#184753">`,
    `<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0d252b">`,
    `<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">`,
    `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`,
    `<link rel="manifest" href="/site.webmanifest">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${NAME}">`,
    `<meta property="og:title" content="${esc(title.replace(` | ${NAME}`, ""))}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:url" content="${abs(lang, p)}">`,
    `<meta property="og:locale" content="${LANGUAGES[lang].og}">`,
    ...LANGS.filter((l) => l !== lang).map(
      (l) => `<meta property="og:locale:alternate" content="${LANGUAGES[l].og}">`,
    ),
    `<meta property="og:image" content="${pictureOf(p)}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${NAME}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    extra,
  ]
    .filter(Boolean)
    .map((line) => `    ${line}\n`)
    .join("");
}

// The table is the start page at another spot. The browser fills in how many
// decks are on it.
const NAV = { "/": "home", "/#table": "home.table", "/play": "home.play", "/precons": "home.preconLists", "/decks": "home.decks", "/guide": "home.guide", "/about": "home.about" };
// The other lists of precons are in the same place of the site, and so are the pages of the
// ways to play.
const PLACE = Object.fromEntries([
  ...[...MODES.map((mode) => mode.path), "/precons/all"].map((p) => [p, "/precons"]),
  ...playPages.WAYS.map((way) => [way.path, "/play"]),
]);
const navLinks = (lang, p) =>
  Object.entries(NAV)
    .map(([to, key]) =>
      to === "/#table"
        ? `<a href="${url(lang, "/")}#table" data-table>${esc(TEXTS[lang][key])}<b data-table-count></b></a>`
        : `<a href="${url(lang, to)}"${p === to ? ' aria-current="page"' : to === PLACE[p] ? ' aria-current="true"' : ""}>${esc(TEXTS[lang][key])}</a>`,
    )
    .join("");
const footer = (lang, p) => `<footer class="site-footer">
      <p>${esc(TEXTS[lang].legal)}</p>
      <div class="notice-footer"><nav aria-label="${esc(TEXTS[lang]["home.languages"])}">${LANGS.map(
        (l) =>
          `<a href="${url(l, p)}" hreflang="${l}" lang="${LANGUAGES[l].tag}"${l === lang ? ' aria-current="true"' : ""}>${LANGUAGES[l].name}</a>`,
      ).join("")}</nav>
      <nav aria-label="${esc(TEXTS[lang]["home.guide"])}"><a href="${url(lang, "/a4-or-a3")}"${p === "/a4-or-a3" ? ' aria-current="page"' : ""}>${esc(PAPER_MATH[lang].more)}</a><a href="${url(lang, "/custom-cards")}"${p === "/custom-cards" ? ' aria-current="page"' : ""}>${esc(TEXTS[lang]["home.custom-cards"])}</a>${playPages.WAYS.map(
        (way) => `<a href="${url(lang, way.path)}"${p === way.path ? ' aria-current="page"' : ""}>${esc(TEXTS[lang][`home.${way.mode}`])}</a>`,
      ).join("")}</nav>
      <nav aria-label="${esc(TEXTS[lang]["home.privacy"])}"><a href="${url(lang, "/privacy")}"${p === "/privacy" ? ' aria-current="page"' : ""}>${esc(TEXTS[lang]["home.privacy"])}</a><button type="button" data-privacy-choice>${esc(TEXTS[lang]["home.cookies"])}</button></nav></div>
    </footer>`;

// The app's own header, taken from index.html, with links where the app depends
// on the open decks.
function headerFrom(html, STRINGS) {
  const brand = html.match(/<a class="app-brand"[\s\S]*?<\/a\s*>/)[0];
  const connection = html.match(/<div id="connection"[\s\S]*?<p id="connection-said"[\s\S]*?<\/p>/)[0].replace(/>\s+</g, "><");
  const scale = html.match(/<div class="mat-scale"[\s\S]*?<\/div>/)[0];
  const theme = html.match(/<button\s+class="icon-button theme-toggle"[\s\S]*?<\/button>/)[0].replace(/\s+/g, " ");
  const google = html.match(/<svg viewBox="0 0 18 18"[\s\S]*?<\/svg>/)[0].replace(/\s+/g, " ");
  const globe = html.match(/class="lang-pick"[\s\S]*?(<svg[\s\S]*?<\/svg>)/)[1];
  const person = html.match(/class="account-enter[^"]*"[\s\S]*?(<svg[\s\S]*?<\/svg>)/)[1];
  return (lang, p) => {
    const t = (key) => esc(STRINGS[lang][key]),
      home = url(lang, "/");
    return `<header class="app-header">
      ${brand.replace('href="#"', `href="${home}"`)}
      ${translate(connection, lang, STRINGS)}
      <nav class="site-nav" aria-label="${NAME}">${navLinks(lang, p)}</nav>
      ${scale}
      <div class="app-actions">
        <a rel="nofollow" href="${home}#library">${t("workspace.library")}</a>
        <label class="lang-pick" title="${t("main.language")}">${globe}<span>${lang.toUpperCase()}</span><select data-languages aria-label="${t("main.language")}">${LANGS.map(
          (l) => `<option value="${l}" data-href="${url(l, p)}"${l === lang ? " selected" : ""}>${LANGUAGES[l].name}</option>`,
        ).join("")}</select></label>
        ${theme.replace(/data-i18n-aria="[^"]*" data-i18n-title="[^"]*"/, `aria-label="${t("main.theme")}" title="${t("main.theme")}"`)}
        <button class="account-enter keycap" type="button" popovertarget="sign-in" data-account="enter" data-needs="site">${person}<span>${t("account.signin")}</span></button>
        <a class="icon-button" data-account="home" href="${home}" aria-label="${t("account.menu")}" hidden><span class="account-initial"></span></a>
      </div>
    </header>
    <script>
      // Who signed in and how many decks are on the table, in the header before it is drawn.
      document.documentElement.classList.add("js");
      try {
        const [enter, home] = document.querySelectorAll("[data-account]"),
          initial = localStorage.getItem("proxy-mat-account"),
          decks = Number(localStorage.getItem("proxy-mat-has-decks"));
        if (initial) {
          enter.hidden = true;
          home.hidden = false;
          home.firstElementChild.textContent = initial;
        }
        if (decks) document.querySelector("[data-table-count]").textContent = decks;
      } catch {}
    </script>
    <div id="sign-in" class="workspace-menu sign-in" popover="auto">
      <p>${t("account.why")}</p>
      <a class="keycap" rel="nofollow" href="/api/account/sign-in?return=${encodeURIComponent(home)}">${google}<span>${t("account.enter")}</span></a>
    </div>`;
  };
}

// The same precon tile on the start page and in the lists.
const coverItems = (decks, { cover, lang, eager = 0 }) =>
  decks
    .map(
      (d, i) =>
        `<li><a href="${url(lang, `/precons/${d.slug}`)}"><picture class="slot"><img src="${cover(d.commanders[0].id)}" width="146" height="204"${i < eager ? "" : ' loading="lazy"'} decoding="async" alt=""></picture><b>${esc(d.name)}</b><span>${esc(commanderNames(lang)(d))}</span></a></li>`,
    )
    .join("");

// Search results cut what does not fit. A Japanese letter takes twice the width of a Latin one.
const width = (text) => text.length + (text.match(/[\u3000-\u9fff\uff00-\uffef]/g) || []).length;
const limits = (lang) => (lang === "ja" ? { title: 66, description: 164 } : { title: 62, description: 160 });
// Texts written from the longest to the shortest: the first that fits, filled in.
const longestThatFits = (lang, kind, texts, values) => {
  const filled = texts.map((text) => fill(text, values));
  return filled.find((text) => width(text) <= limits(lang)[kind]) || filled.at(-1);
};
// The description of a list of one mode drops its last sentence when it is too long.
const toFit = (lang, text) =>
  width(text) > limits(lang).description ? text.replace(/(?<=[.。])\s*[^.。]+[.。]$/, "") : text;
// A long title drops the site name, which search results already show above it.
const withName = (lang, title) =>
  width(`${title} | ${NAME}`) > limits(lang).title ? title : `${title} | ${NAME}`;

// The letters of the first paint. Russian needs a second file.
function fontPreloads(html, fonts, lang) {
  const latin = html.match(/<link\s+rel="preload"[^>]*as="font"[^>]*>/)[0],
    cyrillic = lang === "ru" && fonts["fonts/overpass-cyrillic.woff2"];
  return cyrillic ? [latin, latin.replace(/href="[^"]*"/, `href="/${cyrillic}"`)] : [latin];
}

// Every page outside the app, around its own body. One without an address has none in the
// menus: they lead to the start pages and mark none as the current one. `after` goes
// under the sheet, on the mat.
// The scripts the first paint needs come inside the page, so it is drawn once and
// waits for no other file but the styles and the font.
function pageRenderer({ html, css, js: shared, inline, fonts, STRINGS }) {
  const header = headerFrom(html, STRINGS);
  const unmarked = (part) => part.replaceAll(' aria-current="page"', "");
  // The app's privacy notice is on these pages too, already translated.
  const noticeHtml = html.match(/<section id="privacy-notice"[\s\S]*?<\/section>/)[0];
  const notice = (lang) =>
    translate(noticeHtml, lang, STRINGS).replace('href="/privacy"', `href="${url(lang, "/privacy")}"`);
  // And the slip with what is loading, which knows here where the table is.
  const loadsHtml = html.match(/<section id="loads"[\s\S]*?<\/section>/)[0];
  const loads = (lang) =>
    translate(loadsHtml, lang, STRINGS)
      .replace('id="loads"', `id="loads" data-home="${url(lang, "/")}"`)
      .replace(/ data-i18n-aria="[^"]*"/, "")
      .replace(/>\s+</g, "><");
  // Fonts and the light or dark choice load with the styles, as on the start page.
  const early = (lang) =>
    [
      html.match(/<meta name="color-scheme"[^>]*>/)[0],
      html.match(/<script data-theme-first>[\s\S]*?<\/script>/)[0],
      ...fontPreloads(html, fonts, lang),
    ]
      .map((tag) => tag.replace(/\s+/g, " "))
      .join("\n    ");

  return ({ lang, p, title, description, body, after = "", md, data = [], extra, indexed = true, styles = [], scripts = [] }) => {
    const head = indexed
      ? headTags({ lang, p, title: withName(lang, title), description, md, extra })
      : `    <title>${esc(title)} | ${NAME}</title>\n    <meta name="robots" content="noindex">\n    <link rel="icon" href="/icon.svg" type="image/svg+xml">\n`;
    return `<!doctype html>
<html lang="${LANGUAGES[lang].tag}">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
${head}    ${early(lang)}\n    <script>${inline.slots}</script>\n${[...css, ...styles].map((f) => `    <link rel="stylesheet" href="/${f}">\n`).join("")}${[shared, ...scripts].map((f) => `    <script defer src="/${f}"></script>\n`).join("")}${data.map((d) => `    ${jsonLd(d)}\n`).join("")}    <script type="speculationrules">{"prefetch":[{"where":{"and":[{"href_matches":"/*"},{"not":{"href_matches":"/api/*"}}]},"eagerness":"moderate"}]}</script>
  </head>
  <body class="page">
    ${p ? header(lang, p) : unmarked(header(lang, "/"))}
    ${loads(lang)}
    <script>${inline.loads}</script>
    <main class="page-main${after ? " has-more" : ""}"><div class="page-sheet">
${body.includes(FIRST_SCREEN) ? body : body + FIRST_SCREEN}
    </div>${after}</main>
    ${p ? footer(lang, p) : unmarked(footer(lang, "/"))}
    ${notice(lang)}
    <script>${inline.privacy}</script>
  </body>
</html>
`;
  };
}

const breadcrumbs = (lang, items) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [[TEXTS[lang].home, "/"], ...items].map(([name, p], i) => ({
    "@type": "ListItem",
    position: i + 1,
    name,
    item: abs(lang, p),
  })),
});

// One guide topic: the text on one side and, on the other, what you look at while
// doing it (drawing, table, note for the print shop). Subheadings become columns.
function topicSection(part, id) {
  const splitFigure = (html) => {
    const figure = html.match(/<!-- figure: (\w+) -->/)?.[1];
    return [figure ? `<div class="figure">${FIGURES[figure]}</div>` : "", stripComments(html)];
  };
  const [intro, ...ways] = part.replace("<h2>", `<h2 id="${id}">`).split(/(?=<h3>)/);
  if (ways.length)
    return `<section class="ways-section">${intro}<div class="ways">${ways
      .map((way) => `<div>${splitFigure(way).join("")}</div>`)
      .join("")}</div></section>`;
  let [aside, text] = splitFigure(intro);
  // Next to a drawing, a table stays with the text.
  const hasFigure = !!aside;
  text = text.replace(/<table>[\s\S]*?<\/table>|<blockquote>[\s\S]*?<\/blockquote>/g, (block) => {
    // Paper thickness is also drawn to size.
    const done = block.startsWith("<table>")
      ? `<div class="table">${block.replace(/<td>(\d)[.,](\d+) mm<\/td>/g, (td, a, b) => td.replace("<td>", `<td class="thick" style="--t:${a}.${b}">`))}</table></div>`.replace("</table></table>", "</table>")
      : block;
    if (hasFigure) return done;
    aside += done;
    return "";
  });
  const heading = text.match(/<h2[\s\S]*?<\/h2>/)[0];
  const rest = text.replace(heading, "").trim();
  return `<section>${heading}${rest ? `<div class="body">${rest}</div>` : ""}${aside ? `<div class="show">${aside}</div>` : ""}</section>`;
}

// The price calculator for the two sheets. It ships computed for 100 cards with
// no price, and the browser redoes it with the visitor's numbers (page.js).
function paperMath(lang, STRINGS) {
  const t = PAPER_MATH[lang],
    forms = Object.fromEntries(
      Object.entries(STRINGS[lang])
        .filter(([k]) => k.startsWith("main.sheets."))
        .map(([k, v]) => [k.slice(12), v]),
    ),
    sheets = (n) =>
      (forms[new Intl.PluralRules(LANGUAGES[lang].tag).select(n)] || forms.other).replace("{n}", n),
    field = (name, label, attrs) =>
      `<label><span>${esc(label)}</span><input name="${name}" type="text" autocomplete="off" ${attrs}></label>`,
    paper = (name, figure, n) =>
      `<div class="math-paper" data-paper="${name}"><div class="figure">${figure}</div><b>${name.toUpperCase()}</b><span data-sheets>${esc(sheets(n))}</span><span data-total></span><span data-each></span></div>`;
  return `<div class="paper-math" data-math="${esc(JSON.stringify({ tag: LANGUAGES[lang].tag, brl: lang === "pt", sheets: forms, ...t, title: undefined, description: undefined }))}">
<form class="math-in">${field("cards", t.cards, 'inputmode="numeric" maxlength="5" value="100"')}${field("a4", t.a4, 'inputmode="decimal" maxlength="10"')}${field("a3", t.a3, 'inputmode="decimal" maxlength="10"')}</form>
<div class="math-say"><p role="status">${esc(fill(t.times, { x: 2 }))}</p><a class="action" href="${url(lang, "/")}#table&amp;paper=a3" rel="nofollow">${esc(fill(t.make, { paper: "A3" }))}</a></div>
<div class="math-out">${paper("a4", FIGURES.sheetA4, 12)}${paper("a3", FIGURES.sheetA3, 6)}</div>
</div>`;
}

// A deck can be released more than once: as a collector's edition or, years later,
// in Commander Anthology. With the same list it is one deck with printings to
// choose from. The first one leads, and the regular one beats the collector's.
function mergeReprints(decks) {
  const groups = new Map();
  for (const d of decks) {
    const list = Object.values(d.profile.list)
      .flat()
      .map(([name, n]) => `${n} ${name}`)
      .sort()
      .join("\n");
    if (!groups.has(list)) groups.set(list, []);
    groups.get(list).push(d);
  }
  return [...groups.values()].map((versions) => {
    versions.sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        COLLECTORS.test(a.name) - COLLECTORS.test(b.name) ||
        a.name.localeCompare(b.name),
    );
    return { ...versions[0], versions };
  });
}

// Some names came back years later with another list, and those carry the set code.
function slugger(decks) {
  const counts = new Map();
  for (const d of decks) counts.set(slug(d.name), (counts.get(slug(d.name)) || 0) + 1);
  return (d) => {
    const base = slug(d.name),
      repeated = counts.get(base) > 1;
    return { repeated, slug: repeated ? `${base}-${d.code.toLowerCase()}` : base };
  };
}

function loadPrecons(root) {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(root, "data", f), "utf8"));
  const details = read("precons-pages.json");
  const listed = read("precons-index.json").decks.filter((d) => details[d.fileName]);
  const merged = mergeReprints(listed.map((d) => ({ ...d, ...details[d.fileName] }))),
    slugBefore = slugger(listed),
    slugNow = slugger(merged);
  return byDate(merged).map((d) => {
    const { cards } = read(`precons/${d.fileName}.json`);
    const { repeated, slug: address } = slugNow(d);
    const total = cards
      .filter((c) => c.section !== "sideboard")
      .reduce((n, c) => n + c.qty, 0);
    return {
      ...d,
      total,
      title: repeated ? `${d.name} (${d.set})` : d.name,
      slug: address,
      versions: d.versions.map((v) => ({
        ...v,
        anchor: COLLECTORS.test(v.name) ? "collectors-edition" : v.code.toLowerCase(),
        // The address it had while it was a page of its own.
        oldSlug: slugBefore(v).slug,
      })),
      groups: {
        commanders: cards.filter((c) => c.section === "commander"),
        deck: cards.filter((c) => c.section === "mainboard" && !BASICS.test(c.name)),
        basics: cards.filter((c) => c.section === "mainboard" && BASICS.test(c.name)),
      },
    };
  });
}

// Commander covers come from our copies. Without a copy (null) Scryfall's is used.
function coverSource(root, emit) {
  const dir = path.join(root, "data", "covers");
  const copies = new Set(fs.readdirSync(dir)),
    emitted = new Set();
  return (id) => {
    if (!copies.has(`${id}.webp`)) return null;
    const name = `covers/${id}.webp`;
    if (!emitted.has(name)) emit(name, fs.readFileSync(path.join(dir, `${id}.webp`)));
    emitted.add(name);
    return `/${name}`;
  };
}

// What the table says before its decks are read (src/ui/table-sketch.js).
function tableWords(STRINGS, lang) {
  const isWord = /^(main\.(section|cards|sheets)\.\w+|workbench\.filter\.\w+|workspace\.inPdf|sheets\.caption)$/;
  return JSON.stringify(
    Object.fromEntries(
      Object.keys({ ...STRINGS.en, ...STRINGS[lang] })
        .filter((key) => isWord.test(key))
        .map((key) => [key, STRINGS[lang][key] ?? STRINGS.en[key]]),
    ),
  ).replaceAll("<", "\\u003c");
}

// The start page is the app itself, already in the language, with the new precons below.
// The page of the app at one of its addresses, in one language.
const appPage = (html, { STRINGS, locales }, lang, { p, title, description, md, data }) =>
  translate(html, lang, STRINGS)
    .replace(/<html\b[^>]*>/, `<html lang="${LANGUAGES[lang].tag}" data-page-lang="${lang}">`)
    .replace(/[ \t]*<title>[^<]*<\/title>\r?\n/, () => headTags({ lang, p, title, description, md, extra: jsonLd(data) }))
    .replace(/[ \t]*<link\s+rel="icon"[^>]*data:[^>]*>\r?\n/, "")
    .replace("TableSketch.open({})", () => `TableSketch.open(${tableWords(STRINGS, lang)})`)
    // Only English, the address without a language, sends visitors to their own.
    .replace(/[ \t]*<script data-choose-language>[\s\S]*?<\/script>\r?\n/, (tag) =>
      lang === "en" && p === "/"
        ? tag.replace(" data-choose-language", "").replace("[]", JSON.stringify(LANGS.slice(1)))
        : "",
    )
    .replace(/(<(nav|div)\b[^>]*data-site-links[^>]*>)\s*(<\/\2>)/g, (_, a, _t, b) =>
      a.replace(" data-site-links", "") + navLinks(lang, p) + b,
    )
    .replace(/<footer id="site-footer"[^>]*><\/footer>/, footer(lang, p).replace("<footer ", "<footer data-home "))
    .replace('href="/privacy" data-i18n', `href="${url(lang, "/privacy")}" data-i18n`)
    .replace('href="/a4-or-a3"', `href="${url(lang, "/a4-or-a3")}"`)
    .replace(/href="\/precons" data-all/, `href="${url(lang, "/precons")}"`)
    .replace(/href="\/decks" data-decks/, `href="${url(lang, "/decks")}"`)
    .replace(/[ \t]*<script defer src/, (tag) =>
      locales[lang] ? `    <script defer src="${locales[lang]}"></script>\n${tag}` : tag,
    );

function emitStartPages({ emit, html, STRINGS, decks, cover, locales, record }) {
  for (const lang of LANGS) {
    const T = TEXTS[lang];
    // Two rows of the widest window. The second is only drawn where there is the height
    // for it (site.css), and its pictures are not asked for anywhere else.
    const newest = coverItems(decks.slice(0, 28), { cover, lang });
    // On a table without decks a cover brings its deck (workspace-ui.js).
    const covers = decks.slice(0, 28).reduce((list, d) => {
      const href = `href="${url(lang, `/precons/${d.slug}`)}"`;
      return list.replace(href, () => `${href} data-precon="${esc(d.fileName)}"`);
    }, newest);
    const data = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "WebSite",
          "@id": `${SITE}/#site`,
          name: NAME,
          url: `${SITE}/`,
          inLanguage: LANGS.map((l) => LANGUAGES[l].tag),
        },
        {
          "@type": "WebApplication",
          name: NAME,
          url: abs(lang, "/"),
          description: T.homeDescription,
          inLanguage: LANGUAGES[lang].tag,
          applicationCategory: "UtilitiesApplication",
          operatingSystem: "Any",
          browserRequirements: "Requires JavaScript",
          isAccessibleForFree: true,
          offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
          image: `${SITE}/preview.png`,
          isPartOf: { "@id": `${SITE}/#site` },
        },
      ],
    };
    const title = `${T.homeTitle} | ${NAME}`;
    const startPage = appPage(html, { STRINGS, locales }, lang, { p: "/", title, description: T.homeDescription, md: "/index.md", data })
      .replace(/(<ul id="home-precons"[^>]*>)\s*(<\/ul>)/, (_, a, b) => a + covers + b);
    emit(`${fileFor(lang, "/")}.html`, startPage);
    record(lang, "/", title + T.homeDescription + newest);
  }
}

// A4 or A3 keeps its own title and description next to the calculator's strings.
const articleTexts = (name, lang) =>
  name === "a4-or-a3"
    ? {
        ...TEXTS[lang],
        [`${name}Title`]: PAPER_MATH[lang].title,
        [`${name}Description`]: PAPER_MATH[lang].description,
        [`home.${name}`]: PAPER_MATH[lang].more,
      }
    : TEXTS[lang];

// What follows the opening of the custom cards page: the way into the tool and,
// once it exists, a picture of a card before and after.
function customStart(lang, picture) {
  const T = TEXTS[lang];
  return (
    `<a class="action" href="${url(lang, "/")}">${esc(T.customAction)}</a>` +
    (picture
      ? `<figure class="before-after"><img src="/${picture}" width="1200" height="810" alt="${esc(T.customAlt)}"></figure>`
      : "")
  );
}

const headingShape = (md) => [...md.matchAll(/^(##+) /gm)].map((m) => m[1]).join();
// The opening of an article and its topics, with the anchors of the English headings, the
// same in every language.
function articleParts(md, english) {
  const anchors = [...english.matchAll(/^## (.*)/gm)].map((m) => slug(m[1])),
    [opening, ...parts] = marked.parse(md).split(/(?=<h2>)/);
  return { anchors, parts, opening: opening.replace("<p>", '<p class="lead">') };
}

// Guide, about, A4 or A3, custom cards and privacy, from Markdown.
function emitArticles({ root, emit, STRINGS, render, record }) {
  let picture = "img/custom-cards.webp";
  if (fs.existsSync(path.join(root, picture))) emit(picture, fs.readFileSync(path.join(root, picture)));
  else picture = "";
  for (const name of ["guide", "about", "a4-or-a3", "custom-cards", "privacy"])
    for (const lang of LANGS) {
      const T = articleTexts(name, lang),
        p = `/${name}`,
        english = readContent(name, "en"),
        // A translation that has not caught up with the text gives way to English.
        upToDate = headingShape(readContent(name, lang)) === headingShape(english),
        md = upToDate ? readContent(name, lang) : english;
      const { anchors, parts, opening } = articleParts(md, english);
      const headings = parts.map((part) => part.match(/<h2>([\s\S]*?)<\/h2>/)[1]);
      const sections = parts.map((part, i) => topicSection(part, anchors[i]) + (i === 1 ? FIRST_SCREEN : "")).join("\n");
      const toc =
        name === "guide"
          ? `<nav class="toc" aria-label="${esc(T["home.guide"])}"><ul>${headings.map((t, i) => `<li><a href="#${anchors[i]}">${t}</a></li>`).join("")}</ul></nav>`
          : "";
      const after = opening.includes("<!-- math -->")
        ? paperMath(lang, STRINGS)
        : name === "custom-cards"
          ? customStart(lang, picture)
          : "";
      emit(`${fileFor(lang, p)}.md`, absoluteLinks(md));
      emit(
        `${fileFor(lang, p)}.html`,
        render({
          lang,
          p,
          title: T[`${name}Title`],
          description: T[`${name}Description`],
          md: `${url(lang, p)}.md`,
          body: `<article class="${name === "privacy" ? "about" : name === "custom-cards" ? "about custom-cards" : name}"${upToDate ? "" : ' lang="en"'}>\n<header class="finder-head">${opening.replace("<!-- math -->", "")}</header>${after}\n${toc}<div class="topics">\n${sections}</div></article>`,
          data: [breadcrumbs(lang, [[T[`home.${name}`], p]])],
        }),
      );
      record(lang, p, md);
    }
}

// The ways to play, each on a page that takes a deck and opens the game with it.
// The table before a game, at an address of its own: the page of the app with that table
// already open (src/ui/play-door.js) and nothing of the start page to be read behind it.
function emitPlayDoor({ emit, html, STRINGS, locales, record }) {
  const p = "/play",
    // A name of a file is not beside this page in every language.
    fromRoot = (page) => page.replace(/\b(src|href|data-worker)="(?=[\w-]+(?:\/[\w-]+)*\.[\w.]+")/g, '$1="/'),
    take = (page, what, put) => {
      if (!what.test(page)) throw Error(`The page at /play has no ${what}`);
      return page.replace(what, put);
    };
  for (const lang of LANGS) {
    const T = TEXTS[lang],
      home = url(lang, "/"),
      links = playPages.WAYS.map((way) => `- [${T[`home.${way.mode}`]}](${url(lang, way.path)})`),
      md = `# ${T["play.heading"]}\n\n${T["play.text"]}\n\n${links.join("\n")}\n`,
      data = {
        "@context": "https://schema.org",
        "@graph": [
          breadcrumbs(lang, [[T["home.play"], p]]),
          {
            "@type": "WebApplication",
            name: T["play.heading"],
            url: abs(lang, p),
            description: T.playDescription,
            inLanguage: LANGUAGES[lang].tag,
            applicationCategory: "GameApplication",
            operatingSystem: "Any",
            browserRequirements: "Requires JavaScript",
            isAccessibleForFree: true,
            offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
            image: pictureOf(p),
            isPartOf: { "@id": `${SITE}/#site` },
          },
        ],
      };
    let page = appPage(html, { STRINGS, locales }, lang, {
      p,
      title: withName(lang, T.playTitle),
      description: T.playDescription,
      md: `${url(lang, p)}.md`,
      data,
    });
    page = take(page, /<html /, `<html data-page="play" data-home="${home}" `);
    page = take(page, / id="loads"/, `$& data-home="${home}"`);
    page = take(page, /(class="app-brand"[^>]*?)href="#"/, `$1href="${home}"`);
    page = take(page, /<header class="home-only home-head">[\s\S]*?<\/header>\s*/, "");
    // The game is part of the page, and not something to be brought to it.
    page = take(page, /<template data-later="play">([\s\S]*?)<\/template>\s*/, "$1");
    page = take(page, /<script>\s*if \(\/\^#play\\b[\s\S]*?<\/script>\s*/, "");
    page = take(page, /<h2( class="pl-title"[^>]*?) role="heading" aria-level="1"([^>]*>[^<]*)<\/h2>/, "<h1$1$2</h1>");
    // Before a game the places of the site are beside the arrow.
    page = take(page, /<h2 id="play-title">/, `<nav class="site-nav" aria-label="${NAME}">${navLinks(lang, p)}</nav>$&`);
    emit(`${fileFor(lang, p)}.html`, fromRoot(page));
    emit(`${fileFor(lang, p)}.md`, absoluteLinks(md));
    record(lang, p, T.playTitle + T.playDescription + md);
  }
}

function emitPlayPages({ root, emit, hashed, STRINGS, decks, cover, render, record, play }) {
  const pages = playPages({ root, hashed, url, t: (lang, key) => STRINGS[lang][key], strings: (lang) => STRINGS[lang] });
  for (const way of playPages.WAYS)
    for (const lang of LANGS) {
      const T = TEXTS[lang],
        { name, path: p, mode } = way,
        read = (l) => readContent(name, l).replace("<!-- levels -->", () => pages.levels(l)),
        md = read(lang),
        { anchors, parts, opening } = articleParts(md, read("en")),
        newest = decks.slice(0, playPages.COVERS),
        // A cover here opens the game with its deck, and its page is one of the list.
        covers = newest.reduce(
          (list, d) =>
            list.replace(
              `href="${url(lang, `/precons/${d.slug}`)}"`,
              () => `href="${url(lang, "/")}#precon=${encodeURIComponent(d.fileName)}&amp;play=${mode}" rel="nofollow"`,
            ),
          coverItems(newest, { cover, lang }),
        );
      emit(`${fileFor(lang, p)}.md`, absoluteLinks(md));
      emit(
        `${fileFor(lang, p)}.html`,
        render({
          lang,
          p,
          title: T[`${mode}Title`],
          description: T[`${mode}Description`],
          md: `${url(lang, p)}.md`,
          body: pages.body(lang, way, { opening, covers, firstScreen: FIRST_SCREEN, sections: parts.map((part, i) => topicSection(part, anchors[i])).join("\n") }),
          data: [breadcrumbs(lang, [[T["home.play"], "/play"], [T[`home.${mode}`], p]]), pages.data(lang, way)],
          styles: [play.css],
          scripts: [play.js],
        }),
      );
      record(lang, p, md);
    }
}

function emitPreconList({ emit, decks, pages, render, record }, lang) {
  const T = TEXTS[lang];
  emit(
    `${fileFor(lang, "/precons")}.html`,
    render({
      lang,
      p: "/precons",
      title: T.preconsTitle,
      description: fill(T.preconsDescription, { n: decks.length }),
      body: pages.index(lang),
      data: [breadcrumbs(lang, [[T["home.preconLists"], "/precons"]])],
    }),
  );
  const decksSaid = pages.decks.map((d) => d.slug + pages.describe(lang, d).does).join();
  record(lang, "/precons", T.preconsTitle + T.preconsDescription + decksSaid);
}

// The precons of the other modes, and the page where one of their decks opens. That page
// has nothing of its own to be found by, so it is not indexed.
function emitModeLists({ emit, lists, render, record, viewFiles }, lang) {
  const T = TEXTS[lang],
    words = (key) => lists.words(lang, key),
    withCount = (key, text) => fill(text, { n: lists.countOf(key) });
  for (const { key, path: p } of lists.live.filter((mode) => mode.key !== "commander")) {
    const { title, description, name } = words(key);
    if (lang === "en") emit(`${p.slice(1)}.md`, lists.markdown(key, abs));
    emit(
      `${fileFor(lang, p)}.html`,
      render({
        lang,
        p,
        title,
        description: toFit(lang, withCount(key, description)),
        md: `${p}.md`,
        body: lists.index(lang, key),
        data: [breadcrumbs(lang, [[T["home.preconLists"], "/precons"], [name, p]])],
      }),
    );
    record(lang, p, title + lists.contentOf(key));
  }
  emit(
    `${fileFor(lang, "/precons/all")}.html`,
    render({ lang, p: "/precons/all", title: words("all").h1, indexed: false, body: lists.index(lang, "all") }),
  );
  emit(
    `${fileFor(lang, "/precons/deck")}.html`,
    render({ lang, p: "/precons/deck", title: T["home.preconLists"], indexed: false, body: lists.shell(lang), after: lists.after(lang), ...viewFiles(lang, "precon") }),
  );
}
// The cards of every precon, with what its page says besides them, and all of the precons
// in one file.
function emitPreconFiles({ root, emit, lists }) {
  const about = new Map([...lists.files(), ...lists.commanderFiles()]);
  for (const file of fs.readdirSync(path.join(root, "data", "precons"))) {
    const text = fs.readFileSync(path.join(root, "data", "precons", file), "utf8"),
      page = about.get(file.replace(/\.json$/, ""));
    emit(`data/precons/${file}`, page ? JSON.stringify({ ...JSON.parse(text), page }) : text);
  }
  emit("data/precon-list.json", JSON.stringify(lists.catalogue(plain)));
}

// The decks people keep on Archidekt. They are not ours to publish: only this page is
// indexed, and not one per deck or per search.
function emitDecks({ emit, pages, render, record, finder, viewFiles, STRINGS }, lang) {
  const T = TEXTS[lang];
  const { body, after } = deckPage({ url, FIRST_SCREEN, view: pages.view, t: (l, k) => STRINGS[l][k] }),
    { styles, scripts } = viewFiles(lang);
  emit(
    `${fileFor(lang, "/decks")}.html`,
    render({
      lang,
      p: "/decks",
      title: T.decksTitle,
      description: T.decksDescription,
      body: body(lang),
      after: after(lang),
      data: [breadcrumbs(lang, [[T.decksH1, "/decks"]])],
      styles: [...styles, finder.css],
      scripts: [...scripts, finder.js],
    }),
  );
  record(lang, "/decks", T.decksTitle + T.decksDescription);
}

function emitThemePages({ emit, pages, render, record }, lang) {
  const T = TEXTS[lang];
  for (const k of pages.themePages) {
    const p = pages.themePath(k),
      t = pages.theme(lang, k),
      inTheme = pages.decks.filter((d) => d.themes.includes(k));
    emit(
      `${fileFor(lang, p)}.html`,
      render({
        lang,
        p,
        title: t.title,
        description: t.text,
        body: pages.index(lang, k),
        data: [breadcrumbs(lang, [[T.preconsH1, "/precons"], [t.name, p]])],
      }),
    );
    record(lang, p, t.text + inTheme.map((d) => d.slug).join());
  }
}

// The Markdown version of a deck page, in English only.
function deckMarkdown(pages, d, { line, description, groups }) {
  const also =
    d.versions.length > 1
      ? `The same list came out as: ${d.versions.map((v) => pages.versionName("en", d, v)).join("; ")}\n\n`
      : "";
  const lists = groups
    .map(([heading, cards]) => `## ${heading}\n\n${cards.map((c) => `- ${c.qty} ${c.name} (${c.set.toUpperCase()}) ${c.cn}`).join("\n")}\n`)
    .join("\n");
  const guide = how.markdown("en", d.fileName);
  return `# ${d.name} precon decklist\n\n${line} ${d.total} cards, led by ${commanderNames("en")(d)}. [Print it as proxies](${SITE}/#precon=${encodeURIComponent(d.fileName)}) or see it at ${abs("en", `/precons/${d.slug}`)}\n\n${also}${[description.does, description.plays].filter(Boolean).join(" ")}\n\nThemes: ${d.themes.map((k) => pages.themeName("en", k, d)).join(", ")}\n\n${guide && `${guide}\n\n`}${lists}`;
}

const longDate = (lang, iso) => {
  const { tag } = LANGUAGES[lang];
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString(tag === "en" ? "en-US" : tag, {
    dateStyle: "long",
    timeZone: "UTC",
  });
};

function emitDeckPage({ emit, pages, render, record, viewFiles }, lang, d) {
  const T = TEXTS[lang],
    p = `/precons/${d.slug}`;
  const info = {
    name: d.name,
    total: d.total,
    commanders: commanderNames(lang)(d),
    set: d.set,
    year: d.date.slice(0, 4),
    date: longDate(lang, d.date),
  };
  const groups = [
    [d.groups.commanders.length > 1 ? T.commanders : T.commander, d.groups.commanders],
    [T.deck, d.groups.deck],
    [T.basics, d.groups.basics],
  ].filter(([, cards]) => cards.length);
  const description = pages.describe(lang, d);
  // In Russian the date already ends with a period.
  const lineFor = (v) =>
    fill(T.deckLine, { ...info, set: v.set, date: longDate(lang, v.date) }).replace(/\.\.$/, ".");
  const line = lineFor(d);
  if (lang === "en") emit(`precons/${d.slug}.md`, deckMarkdown(pages, d, { line, description, groups }));
  // The set and its year, which tell apart the releases of a name.
  const set = d.set.replace(/ Commander$/, ""),
    from = set.includes(info.year) ? set : lang === "ja" ? `${set}、${info.year}年` : `${set}, ${info.year}`;
  const title = longestThatFits(lang, "title", T.deckTitle, { name: d.title }),
    summary = longestThatFits(lang, "description", T.deckDescription, { ...info, from });
  emit(
    `${fileFor(lang, p)}.html`,
    render({
      lang,
      p,
      title,
      description: summary,
      md: `/precons/${d.slug}.md`,
      extra: '<link rel="preconnect" href="https://cards.scryfall.io">',
      body: pages.deck(lang, d, { line, lineFor }),
      after: pages.after(lang, d),
      ...viewFiles(lang, "precon"),
      data: [breadcrumbs(lang, [[T.preconsH1, "/precons"], [d.name, p]])],
    }),
  );
  record(lang, p, title + summary + line + description.does + description.plays + JSON.stringify(d.groups));
}

// The address a printing once had leads to the deck with it selected (server/app.cjs).
function emitMoved({ emit, decks }) {
  const moved = {};
  for (const d of decks)
    for (const [i, v] of d.versions.entries()) {
      if (v.oldSlug === d.slug) continue;
      const hash = i ? `#${v.anchor}` : "";
      for (const lang of LANGS)
        moved[url(lang, `/precons/${v.oldSlug}`)] = url(lang, `/precons/${d.slug}`) + hash;
      moved[`/precons/${v.oldSlug}.md`] = `/precons/${d.slug}.md`;
    }
  // The other modes are at /precons/<mode>, and the ones for Commander at /precons.
  for (const lang of LANGS) moved[url(lang, "/precons/commander")] = url(lang, "/precons");
  emit(".moved.json", JSON.stringify(moved));
}

function emitNotFound({ emit, render }) {
  for (const lang of LANGS) {
    const T = TEXTS[lang];
    emit(
      `${LANGUAGES[lang].prefix.slice(1)}${lang === "en" ? "" : "/"}404.html`,
      render({
        lang,
        p: "",
        title: T.notFound,
        indexed: false,
        body: `<h1>${esc(T.notFound)}</h1><a class="action" href="${url(lang, "/")}">${esc(T["home.print"])}</a>`,
      }),
    );
  }
}

// What the service worker opens in the place of a page that is not in the browser when the
// network fails (src/offline/worker.js). It tries again by itself (page.js).
function emitNotOpened({ emit, render, STRINGS }) {
  for (const lang of LANGS) {
    const T = TEXTS[lang];
    emit(
      `${fileFor(lang, "/offline")}.html`,
      render({
        lang,
        p: "",
        title: T.notOpened,
        indexed: false,
        body: `<h1>${esc(T.notOpened)}</h1><button class="action" type="button" data-again>${esc(STRINGS[lang]["main.tryAgain"])}</button>`,
      }),
    );
  }
}

// The numbers of the site, only for its owner. A hidden file, which the server gives to
// nobody else (server/stats.cjs). In Portuguese, the owner's language.
function emitStats({ emit, render, stats }) {
  emit(
    ".stats.html",
    render({
      lang: "pt",
      p: "",
      title: "Números do site",
      indexed: false,
      styles: [stats.css],
      // The script comes with the page, so its lines are there from the first frame.
      body: `<div id="stats"><noscript><h1>Números do site</h1><p>Esta página precisa de JavaScript.</p></noscript></div>
      <script src="/${stats.js}"></script>`,
    }),
  );
}

function emitLlms({ emit, decks, pages, lists }) {
  const llms = `# ${NAME}

> ${NAME} is a free website that turns Magic: The Gathering decks into a PDF of playtest cards at real card size (63 × 88 mm). The deck can also be played in the browser, alone, against a horde of Zombies that plays itself or in a race. The site needs no account. Signing in with Google is optional and keeps the decks in sync between devices. People can also put their own picture and a new name on a card, and the picture stays in their browser.

People paste a card list, a deck link from Archidekt, MTGTop8 or CubeCobra, or the name of a preconstructed deck. They check the cards, pick editions and quantities, and download a PDF with nine cards per A4 sheet or eighteen per A3 sheet. The A4 PDF also prints whole on US Letter paper at 100%. Several decks can share the same sheets. When an edition has a blurry scan, the site uses a sharper scan of the same card. Cards can be in 11 languages. The site is in ${LANGS.map((l) => new Intl.DisplayNames("en", { type: "language" }).of(l)).join(", ")}.

The cards are for personal playtesting. They are not valid in sanctioned events and must not be sold as real cards. The site is not affiliated with Wizards of the Coast.

## Pages

- [Print a deck](${abs("en", "/")}): the tool itself
- [How to print at the right size](${SITE}/guide.md): printer settings, paper, sleeves, cutting and sheets per deck
- [A4 or A3](${SITE}/a4-or-a3.md): which sheet is cheaper for proxies, with a calculator for sheets and price
- [Custom cards](${SITE}/custom-cards.md): putting your own picture or a new name on a card, picture sizes and how to give the deck to a friend
- [Commander precons](${abs("en", "/precons")}): ${decks.length} preconstructed Commander decks, with what each one does, how it plays, colors, difficulty and the full decklist, ready to print as proxies
${lists.live
  .filter(({ key }) => key !== "commander")
  .map(({ key, path: p }) => `- [${lists.words("en", key).h1}](${SITE}${p}.md): ${fill(lists.words("en", key).description, { n: lists.countOf(key) })}`)
  .join("\n")}
- [Community decks](${abs("en", "/decks")}): search the decks people keep on Archidekt by commander, colors, format, theme, card or bracket, see the list and take it to the table
- [Play](${abs("en", "/play")}): the table before a game, where a deck is chosen and played alone, against a horde of Zombies or in a race, with or without a ghost opponent who answers now and then
- [Zombie horde](${SITE}/play/horde-mode.md): playing Magic alone against a horde of Zombies that plays itself, with your own deck, in the browser
- [Playtest a deck](${SITE}/play/solo-playtest.md): trying a Commander or 60-card deck alone in the browser, with opening hands, mulligans, any token, copies of cards, mana counting and undo
- [About, credits and privacy](${SITE}/about.md): data sources, accounts, relation to Wizards of the Coast
- [Privacy](${SITE}/privacy.md): everything that is stored, why, for how long and how to erase it

## How to link to it

- A precon opens ready to print at \`${SITE}/#precon=FILE\`. The link is on the page of each deck.
- The same address with \`&play=solo\`, \`&play=ghost\`, \`&play=horde\` or \`&play=race\` at the end opens the table before a game with that precon, with that way of playing already chosen.
- The cards of any precon are at \`${SITE}/data/precons/FILE.json\`, and its page at \`${SITE}/precons/deck?id=FILE\`
- Every page of text has a Markdown version at the same address plus \`.md\`, for example ${SITE}/precons/${decks[0].slug}.md
- The other languages start with their code, for example ${abs("pt", "/guide")} or ${abs("es", "/guide")}

## Optional

- [Full text](${SITE}/llms-full.txt): the guide, A4 or A3, custom cards, the horde, playtesting, the about page and the index of every Commander precon
`;
  emit("llms.txt", llms);
  emit("index.md", llms);
  emit(
    "llms-full.txt",
    `${llms}\n${["guide", "a4-or-a3", "custom-cards", "horde-mode", "solo-playtest", "about", "privacy"].map((n) => absoluteLinks(readContent(n, "en"))).join("\n")}\n# Commander precons\n\n${pages.decks
      .map((d) => `- [${d.name}](${SITE}/precons/${d.slug}.md): ${d.set}, ${d.date}, ${d.commanders.map((c) => c.name).join(" and ")}. ${pages.describe("en", d).does}`)
      .join("\n")}\n`,
  );
}

function emitCrawlerFiles({ emit }, urls) {
  // The day each page changed is told by the server, which knows what it showed before
  // (server/page-dates.cjs).
  emit(
    "sitemap.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls
  .map(
    ({ lang, p }) =>
      `<url><loc>${abs(lang, p)}</loc>${LANGS.map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${abs(l, p)}"/>`).join("")}<xhtml:link rel="alternate" hreflang="x-default" href="${abs("en", p)}"/></url>`,
  )
  .join("\n")}
</urlset>
`,
  );
  // The page of community decks shows its first ones from there.
  // Crawlers that answer questions on someone's behalf are allowed by name.
  const bots = [
    "OAI-SearchBot", "ChatGPT-User", "GPTBot", "Claude-SearchBot", "Claude-User", "ClaudeBot",
    "PerplexityBot", "Perplexity-User", "Google-Extended", "Applebot", "Applebot-Extended",
    "MistralAI-User", "DuckAssistBot", "Amazonbot", "meta-externalagent", "CCBot",
  ];
  emit(
    "robots.txt",
    `User-agent: *\nAllow: /api/decks?format=commander$\nDisallow: /api/\n\n${bots.map((bot) => `User-agent: ${bot}`).join("\n")}\nAllow: /\nAllow: /api/decks?format=commander$\nDisallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\n`,
  );
  emit(`${INDEXNOW}.txt`, INDEXNOW);
  // Lets the server tell what changed and ping search engines (server/indexnow.cjs).
  emit(
    ".pages.json",
    JSON.stringify({
      site: SITE,
      key: INDEXNOW,
      pages: urls.map((u) => [abs(u.lang, u.p), u.hash]),
    }),
  );
}

// Gives the usage numbers a name and themes for each precon (server/usage-queries.cjs).
function emitPreconNames({ emit, pages }) {
  emit(
    ".precons.json",
    JSON.stringify(
      Object.fromEntries(
        pages.decks.flatMap((d) =>
          d.versions.map((v) => [
            v.fileName,
            { name: v.name, slug: d.slug, colors: d.colors, themes: d.themes, commanders: d.commanders.map((c) => c.name) },
          ]),
        ),
      ),
    ),
  );
}

function emitManifest({ emit }) {
  emit(
    "site.webmanifest",
    JSON.stringify({
      name: NAME,
      short_name: NAME,
      description: TEXTS.en.homeDescription,
      start_url: "/",
      display: "minimal-ui",
      background_color: "#1c5563",
      theme_color: "#1c5563",
      icons: [
        { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
        { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    }),
  );
  for (const file of fs.readdirSync(path.join(__dirname, "img")))
    if (/\.(png|ico|svg)$/.test(file)) emit(file, fs.readFileSync(path.join(__dirname, "img", file)));
}

function generate({ root, emit, hashed, html, css, js, inline, fonts, stats, finder, deckView, play, locales }) {
  const STRINGS = loadStrings(root);
  const decks = loadPrecons(root);
  const render = pageRenderer({ html, css, js, inline, fonts, STRINGS });
  // The other ruler densities, which the page only names in a srcset, and
  // the long rule of the figures.
  for (const f of ["img/ruler-2x.webp", "img/ruler-3x.webp", "img/rule-30cm.webp"])
    emit(f, fs.readFileSync(path.join(root, f)));

  const urls = [];
  // Hashes what a page says, without hashed asset names, so only real changes count.
  const record = (lang, p, content) =>
    urls.push({ lang, p, hash: createHash("sha256").update(content).digest("hex").slice(0, 16) });
  const ownCover = coverSource(root, emit),
    cover = (id) => ownCover(id) || scryfallImage(id);
  // What the page of a deck wears and runs, and the words it writes with.
  const deckWords = {};
  const viewFiles = (lang, page) => ({
    styles: [deckView.css],
    scripts: [
      (deckWords[lang] ||= hashed(`deck-words-${lang}.js`, `window.DECK_VIEW=${JSON.stringify(wordsFor(lang, {}))}`)),
      deckView.js,
      ...(page === "precon" ? [deckView.precon] : []),
    ],
  });
  let lists = null; // needs the pages, and they show its tabs
  const pages = preconPages({
    decks,
    url,
    cover,
    ownCover,
    image: scryfallImage,
    commanderNames,
    slug,
    t: (lang, k) => STRINGS[lang][k],
    collectors: COLLECTORS,
    modeTabs: (lang) => lists.tabs(lang, "commander"),
    elsewhere: (lang) => lists.elsewhere(lang),
  });
  const read = (file) => JSON.parse(fs.readFileSync(path.join(root, "data", file), "utf8"));
  lists = preconLists({
    url,
    image: scryfallImage,
    FIRST_SCREEN,
    pips: pages.pips,
    view: pages.view,
    modes: preconLists.gather({
      decks: read("precons-index.json").decks,
      details: read("precons-modes.json"),
      cards: (file) => read(`precons/${file}.json`).cards,
    }),
    commanders: pages.decks,
  });
  const site = { root, emit, html, STRINGS, decks, pages, lists, render, viewFiles, cover, stats, finder, play, hashed, locales, record };

  emitStartPages(site);
  emitPlayDoor(site);
  emitArticles(site);
  emitPlayPages(site);
  for (const lang of LANGS) {
    emitPreconList(site, lang);
    emitModeLists(site, lang);
    emitDecks(site, lang);
    emitThemePages(site, lang);
    for (const d of pages.decks) emitDeckPage(site, lang, d);
  }
  emitPreconFiles(site);
  emitMoved(site);
  emitNotFound(site);
  emitNotOpened(site);
  emitStats(site);
  emitLlms(site);
  emitCrawlerFiles(site, urls);
  emitPreconNames(site);
  emitManifest(site);
}

module.exports = { generate, translate, slug };
