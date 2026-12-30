"use strict";
// The precon pages: the filtered list, the same list per theme and one page per
// deck. Deck texts are hand written in content/precons/<lang>.json. A new precon
// without one borrows the text of its theme (scripts/precon-profile.cjs).
const fs = require("node:fs"),
  path = require("node:path");
const { TEXTS, LANGUAGES, fill } = require("./config.cjs");

const dir = path.join(__dirname, "content", "precons");
const load = (name) => {
  const file = path.join(dir, `${name}.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
};
const LANGS = Object.keys(LANGUAGES);
const WRITTEN = Object.fromEntries(LANGS.map((l) => [l, load(l)]));
const THEMES = Object.fromEntries(LANGS.map((l) => [l, load(`themes.${l}`)]));
const DECKS = load("themes");
// How many decks a theme needs to get its own page.
const MIN_DECKS = 3;
const COLORS = ["w", "u", "b", "r", "g"];
// How many decks the list shows at a time (page.js).
const BATCH = 24;
// Goes after what a window shows before any scrolling, so the places of the pictures are
// looked after before the first paint.
const FIRST_SCREEN = '<script data-first-screen>Slots.watch()</script>';

const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const theme = (lang, k) => THEMES[lang][k] || THEMES.en[k];
// Until a language has its translation, the text is English and marked as English.
const englishAttr = (lang, translated) => (translated || lang === "en" ? "" : ' lang="en"');

function complete(deck) {
  const manual = DECKS[deck.fileName],
    themes = manual?.themes || deck.profile.themes;
  return {
    ...deck,
    themes,
    level: manual?.level || null,
    year: deck.date.slice(0, 4),
    colors: deck.profile.colors.toLowerCase(),
  };
}
function describe(lang, deck) {
  const own = WRITTEN[lang][deck.fileName],
    english = WRITTEN.en[deck.fileName];
  if (own || english) return { ...(own || english), attr: englishAttr(lang, own) };
  const k = deck.themes[0];
  return { does: theme(lang, k).text, plays: "", attr: englishAttr(lang, THEMES[lang][k]) };
}

module.exports = ({ decks: all, url, cover, ownCover, image, commanderNames, slug, t: ui, collectors }) => {
  const decks = all.map(complete);
  const themeCounts = new Map();
  for (const d of decks) for (const k of d.themes) themeCounts.set(k, (themeCounts.get(k) || 0) + 1);
  const themePages = [...themeCounts].filter(([, n]) => n >= MIN_DECKS).map(([k]) => k);
  // The address comes from the English name, the same in every language.
  const themePath = (k) => `/precons/theme/${slug(THEMES.en[k].name.replace("+1/+1", "plus-one"))}`;

  const pips = (lang, colors) =>
    `<span class="pips" role="img" aria-label="${(colors || "c")
      .split("")
      .map((c) => TEXTS[lang][`precons.${c}`])
      .join(", ")}">${(colors || "c")
      .split("")
      .map((c) => `<i data-c="${c}"></i>`)
      .join("")}</span>`;
  const themeName = (lang, k, d) =>
    k === "tribal" && d?.profile.tribe
      ? `${theme(lang, k).name} (${d.profile.tribe})`
      : theme(lang, k).name;
  const setLabel = (d) => (d.set.includes(d.year) ? d.set : `${d.set}, ${d.year}`);

  // What tells one printing from another: the set or, within a set, the edition.
  const yearOf = (d) => d.date.slice(0, 4);
  const versionName = (lang, d, v) =>
    collectors.test(v.name)
      ? "Collector's Edition"
      : v !== d.versions[0] || d.versions.some((o) => o.code !== v.code)
        ? setLabel({ ...v, year: yearOf(v) })
        : TEXTS[lang]["precons.regular"];
  // The same card in each printing, in printing order.
  function printings(d) {
    const byVersion = d.versions.map((v) => {
      const ids = new Map();
      for (const [name, , id] of Object.values(v.profile.list).flat())
        ids.set(name, [...(ids.get(name) || []), id]);
      return ids;
    });
    // A repeated name (lands with two arts) follows the order of the list.
    const seen = new Map();
    return {
      next(name) {
        const n = seen.get(name) || 0;
        seen.set(name, n + 1);
        return byVersion.map((ids) => ids.get(name)[n]);
      },
      first: (name, id) => byVersion.map((ids) => ids.get(name)?.[0] || id),
    };
  }

  const listItem = (lang, eager, inYear) => (d, i) => {
    const t = describe(lang, d);
    const several = d.versions.length > 1,
      years = [...new Set(d.versions.map(yearOf))].join(" "),
      // Searchable even though it is not written on screen.
      keywords = [
        ...d.themes.map((k) => themeName(lang, k, d)),
        ...(several ? d.versions.map((v) => `${v.name} ${v.set}`) : []),
        years,
      ].join(" ");
    return `<li${inYear && i >= BATCH ? ' class="later"' : ""} data-c="${d.colors || "c"}" data-n="${d.level || ""}" data-a="${years}"${inYear ? ` data-v="${esc(keywords)}"` : ""}><a href="${url(lang, `/precons/${d.slug}`)}"><picture class="slot"><img src="${cover(d.commanders[0].id)}" width="146" height="204"${i < eager ? "" : ' loading="lazy"'} decoding="async" alt=""></picture><span class="precon-say"><b>${esc(d.name)}</b><span class="precon-cmd">${esc(commanderNames(lang)(d))}</span>${pips(lang, d.colors)}<span class="precon-does"${t.attr}>${esc(t.does)}</span><small>${esc(inYear ? d.set : setLabel(d))}${several ? ` (${esc(fill(TEXTS[lang]["precons.versions"], { n: d.versions.length }))})` : ""}</small></span></a></li>`;
  };
  const deckList = (lang, items) =>
    `<ul class="precon-list">${items.map(listItem(lang, 0)).join("\n")}</ul>`;
  const byYear = (lang, items, eager) => {
    const render = listItem(lang, eager, true);
    return [...Map.groupBy(items.map((d, i) => [d.year, render(d, i)]), ([year]) => year)]
      .map(
        ([year, entries]) =>
          `<section class="precon-year"><h2>${year}</h2><ul class="precon-list">${entries.map(([, html]) => html).join("\n")}</ul></section>`,
      )
      .map((section, i) => (i ? section : section + FIRST_SCREEN))
      .join("\n");
  };

  // The whole list or a single theme, with the same filters.
  function index(lang, k = null) {
    const T = TEXTS[lang],
      items = k ? decks.filter((d) => d.themes.includes(k)) : decks;
    const years = [...new Set(items.flatMap((d) => d.versions.map(yearOf)))].sort().reverse(),
      levels = [1, 2, 3].filter((n) => items.some((d) => d.level === n));
    const themeLinks = themePages
      .map((o) => [theme(lang, o).name, o])
      .sort(([a], [b]) => a.localeCompare(b, LANGUAGES[lang].tag))
      .map(
        ([name, o]) =>
          `<li><a href="${url(lang, themePath(o))}" data-theme-link${o === k ? ' aria-current="page"' : ""}>${esc(name)}<small>${themeCounts.get(o)}</small></a></li>`,
      )
      .join("");
    return `<div class="finder">
<header class="finder-head"><h1${k ? englishAttr(lang, THEMES[lang][k]) : ""}>${esc(k ? theme(lang, k).title : T.preconsH1)}</h1>
${k ? `<p class="lead"${englishAttr(lang, THEMES[lang][k])}>${esc(theme(lang, k).text)}</p>` : ""}</header>
<form class="finder-filters" id="precon-form" role="search" onsubmit="return false">
<input id="precon-filter" type="search" name="q" placeholder="${esc(T["precons.placeholder"])}" aria-label="${esc(T.search)}" autocomplete="off">
<details class="finder-more" open><script>
// On a phone the filters start closed, with the list in view.
document.currentScript.parentElement.open = !matchMedia("(max-width: 760px)").matches || !!location.search;
// With filters in the address the list waits for page.js to pick from it.
if (location.search) document.documentElement.classList.add("is-filtering");
</script><summary>${esc(T["precons.filters"])}</summary>
<fieldset class="finder-colors"><legend>${esc(T["precons.colors"])}</legend>${[...COLORS, "c"]
      .map(
        (c) =>
          `<label class="pip" title="${esc(T[`precons.${c}`])}"><input type="checkbox" name="c" value="${c}" aria-label="${esc(T[`precons.${c}`])}"><i data-c="${c}" aria-hidden="true"></i></label>`,
      )
      .join("")}</fieldset>
<fieldset class="finder-level"><legend>${esc(T["precons.level"])}</legend>${levels
      .map(
        (n) =>
          `<label class="check"><input type="checkbox" name="n" value="${n}">${esc(T[`precons.level${n}`])}</label>`,
      )
      .join("")}</fieldset>
<label class="finder-year"><span>${esc(T["precons.year"])}</span><select name="a"><option value="">${esc(T["precons.all"])}</option>${years.map((a) => `<option>${a}</option>`).join("")}</select></label>
<nav class="finder-themes" aria-label="${esc(T["precons.themes"])}"><h2>${esc(T["precons.themes"])}</h2><ul><li><a href="${url(lang, "/precons")}" data-theme-link${k ? "" : ' aria-current="page"'}>${esc(T["precons.all"])}<small>${decks.length}</small></a></li>${themeLinks}</ul></nav>
</details></form>
<div class="finder-results"><p class="finder-count"><b id="precon-count" role="status" data-text="${esc(T["precons.count"])}" data-one="${esc(T["precons.count1"])}">${esc(fill(T["precons.count"], { n: items.length }))}</b><button id="precon-clear" class="quiet" type="button" hidden>${esc(T["precons.clear"])}</button></p>
<p id="precon-none" hidden>${esc(T.noPrecons)}</p>
${byYear(lang, items, 6)}
<button id="precon-more" type="button" data-text="${esc(T["precons.more"])}"${items.length > BATCH ? "" : " hidden"}>${esc(fill(T["precons.more"], { n: Math.min(BATCH, items.length - BATCH) }))}</button></div>
</div>
<noscript><style>#precon-filter,.finder-colors,.finder-level,.finder-year,#precon-more{display:none}</style></noscript>`;
  }

  // Shared themes and colors rank first. Decks of the same set have their own section.
  function similar(d) {
    const score = (o) =>
      o.themes.reduce((n, k) => n + (k === d.themes[0] ? 3 : d.themes.includes(k) ? 2 : 0), 0) +
      (o.profile.tribe && o.profile.tribe === d.profile.tribe ? 4 : 0) +
      [...o.colors].filter((c) => d.colors.includes(c)).length -
      [...o.colors].filter((c) => !d.colors.includes(c)).length;
    const seen = new Set([d.commanders[0].name]);
    return decks
      .filter((o) => o !== d && o.code !== d.code)
      .map((o) => [score(o), o])
      .sort(([a], [b]) => b - a)
      .filter(([, o]) => !seen.has(o.commanders[0].name) && seen.add(o.commanders[0].name))
      .slice(0, 6)
      .map(([, o]) => o);
  }

  // Each card name is a button that shows the card (page.js).
  const cardButton = (id, back, content, attrs = "", ids = [id]) =>
    `<button type="button"${attrs} data-card="${id}"${back ? " data-back" : ""}${ids.some((o) => o !== id) ? ` data-cards="${ids.join(" ")}"` : ""}>${content}</button>`;
  const viewer = (lang) => {
    const label = (k) => `aria-label="${esc(ui(lang, k))}" title="${esc(ui(lang, k))}"`;
    return `<dialog id="card-view" class="card-view" aria-labelledby="card-view-name" closedby="any">
<header><b id="card-view-name"></b><form method="dialog"><button class="icon-button" ${label("dlg.close")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></form></header>
<div class="card-view-slot slot"></div>
<footer><button class="icon-button" type="button" data-step="-1" ${label("main.previousCard")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><button type="button" data-turn>${esc(ui(lang, "main.flip"))}</button><button class="icon-button" type="button" data-step="1" ${label("main.nextCard")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button></footer>
</dialog>`;
  };

  // How to see the full list. The page comes with the list by type and mana value, and
  // page.js does the rest.
  const listControls = (T) => {
    const choice = (name, keys) =>
      `<label><span>${esc(T[`list.${name}`])}</span><select name="${name}">${keys
        .map((k) => `<option value="${k}">${esc(T[`list.${k}`])}</option>`)
        .join("")}</select></label>`;
    const names = [...COLORS, "c"].map((c) => [c, T[`precons.${c}`]]);
    return `<form class="list-controls" data-names="${esc(JSON.stringify({ ...Object.fromEntries(names), multi: T["list.multi"] }))}">
<div class="segmented" role="group" aria-label="${esc(T["list.view"])}">${["text", "images", "piles"]
      .map((k, i) => `<button type="button" data-view="${k}" aria-pressed="${!i}">${esc(T[`list.${k}`])}</button>`)
      .join("")}</div>
${choice("group", ["type", "cost", "color"])}${choice("sort", ["cost", "name"])}</form><noscript><style>.list-controls{display:none}</style></noscript>`;
  };
  // The mana cost as the symbols of the game, like the ones page.js makes for headings.
  const costIcons = (cost = "") =>
    `<span class="cost" aria-hidden="true">${[...cost.toLowerCase().matchAll(/\{([^}]+)\}/g)]
      .map(([, symbol]) =>
        /^(\d+|x)$/.test(symbol) ? `<i>${symbol.toUpperCase()}</i>` : `<i data-c="${esc(symbol.replace("/", ""))}"></i>`,
      )
      .join("")}</span>`;

  function deck(lang, d, { line, lineFor, covers, neighbors }) {
    const T = TEXTS[lang],
      t = describe(lang, d),
      { curve, average, list, highlights } = d.profile,
      peak = Math.max(...curve),
      printUrl = (v) => `${url(lang, "/")}#precon=${encodeURIComponent(v.fileName)}`,
      ids = printings(d),
      backs = new Set(Object.values(list).flatMap((l) => l.filter((c) => c[3]).map((c) => c[2])));
    const averageText = new Intl.NumberFormat(LANGUAGES[lang].tag, { maximumFractionDigits: 1 }).format(average);
    return `<article class="deck">
<div class="deck-top">
<div class="deck-art">${d.commanders
      .slice(0, 2)
      .map(
        (c, i) =>
          cardButton(
            c.id,
            c.back,
            // Our small copy comes first, often kept from the list, and holds the place of the sharp one.
            `<picture class="slot">${ownCover(c.id) ? `<img class="slot-first" src="${ownCover(c.id)}" width="292" height="407" alt=""${i ? "" : ' fetchpriority="high"'}>` : ""}<img src="${image(c.id)}"${ownCover(c.id) ? ` srcset="${ownCover(c.id)} 292w, ${image(c.id)} 488w" sizes="(max-width: 1000px) 189px, 271px"` : ""} width="488" height="680" alt="${esc(fill(T.deckArtAlt, { card: c.name, name: d.name }))}"></picture>`,
            ` data-name="${esc(c.name)}"`,
            d.versions.map((v) => v.commanders[i]?.id || c.id),
          ),
      )
      .join("")}</div>
<div class="deck-say"><nav class="crumbs"><a href="${url(lang, "/precons")}">${T.preconsH1}</a></nav>
<h1>${esc(d.name)}</h1>
<p class="deck-from deck-line">${esc(line)}</p>
<p class="deck-cmd">${esc(commanderNames(lang)(d))} ${pips(lang, d.colors)}</p>
<p class="deck-does"${t.attr}>${esc(t.does)}</p>
${t.plays ? `<p${t.attr}>${esc(t.plays)}</p>` : ""}
<p class="tags">${d.themes
      .map((k) =>
        themePages.includes(k)
          ? `<a href="${url(lang, themePath(k))}">${esc(themeName(lang, k, d))}</a>`
          : `<span>${esc(themeName(lang, k, d))}</span>`,
      )
      .join("")}</p>
${
  d.versions.length > 1
    ? `<fieldset class="versions"><legend>${esc(T["precons.version"])}</legend>${d.versions
        .map(
          (v, i) =>
            `<label><input type="radio" name="version" value="${v.anchor}" data-href="${esc(printUrl(v))}" data-line="${esc(lineFor(v))}"${i ? "" : " checked"}>${esc(versionName(lang, d, v))}</label>`,
        )
        .join("")}</fieldset><noscript><style>.versions{display:none}</style></noscript>`
    : ""
}
<a class="action" href="${printUrl(d)}">${T.printDeck}</a></div>
<div class="deck-facts">${d.level ? `<h2>${esc(T["precons.level"])}</h2><p class="level" data-n="${d.level}">${esc(T[`precons.level${d.level}`])}<span aria-hidden="true"><i></i><i></i><i></i></span></p>` : ""}
<h2>${esc(T["precons.curve"])}</h2>
<ol class="curve">${curve
      .map(
        (n, i) =>
          `<li style="--n:${peak ? (n / peak).toFixed(2) : 0}"><b>${n}</b><i></i><span>${i === 7 ? "7+" : i}</span></li>`,
      )
      .join("")}</ol>
<p class="deck-from">${esc(fill(T["precons.average"], { n: averageText }))}</p></div>
</div>
${
  highlights.length
    ? `<section class="set deck-moves"><h2>${esc(T["precons.highlights"])}</h2><ul class="covers">${highlights
        .map(
          ([name, id]) =>
            `<li>${cardButton(id, backs.has(id), `<picture class="slot"><img class="slot-first" src="${image(id, "small")}" width="146" height="204" loading="lazy" alt=""><img src="${image(id)}" width="146" height="204" loading="lazy" fetchpriority="low" decoding="async" alt=""></picture><b class="card-name">${esc(name)}</b>`, ' class="cover"', ids.first(name, id))}</li>`,
        )
        .join("")}</ul></section>`
    : ""
}
${FIRST_SCREEN}
<section class="deck-list"><header><h2>${esc(fill(T.deckListHeading, { name: d.name }))}</h2>${listControls(T)}</header><div class="deck-types">${Object.entries(list)
      .map(
        ([k, cards]) =>
          `<div data-type="${k}"><h3>${esc(T[`type.${k}`])} <small>${cards.reduce((n, [, q]) => n + q, 0)}</small></h3><ul class="cards">${cards
            .map(([name, q, id, back, cost, value, colors]) => {
              const label = `${q > 1 ? `<b>${q}</b> ` : ""}<span class="card-name">${esc(name)}</span>${costIcons(cost)}`;
              return {
                name,
                value,
                html: `<li data-v="${value}"${colors ? ` data-colors="${colors.toLowerCase()}"` : ""}>${id ? cardButton(id, back, label, "", ids.next(name)) : label}</li>`,
              };
            })
            .sort((a, b) => a.value - b.value || a.name.localeCompare(b.name, LANGUAGES[lang].tag))
            .map((card) => card.html)
            .join("")}</ul></div>`,
      )
      .join("\n")}</div></section>
<section class="set"><h2>${esc(T["precons.similar"])}</h2>${deckList(lang, similar(d))}</section>
${neighbors.length ? `<section class="set"><h2>${esc(fill(T.sameSet, { set: d.set }))}</h2><ul class="covers">${covers}</ul></section>` : ""}
</article>
${viewer(lang)}`;
  }

  return { decks, themePages, themePath, index, deck, describe, theme, themeName, versionName, viewer, listControls };
};
module.exports.FIRST_SCREEN = FIRST_SCREEN;
