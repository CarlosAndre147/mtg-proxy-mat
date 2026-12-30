"use strict";
// The page of community decks. The decks come from the server while the page is open
// (site/decks.js); what is written here is the form, their places and the words. What
// the filters offer is what the server takes (server/deck-filters.cjs).
const { TEXTS, LANGUAGES } = require("./config.cjs");
const { FORMATS, OTHER_FORMATS, THEMES, COMPANIONS } = require("../server/deck-filters.cjs");
const WORDS = require("./content/deck-words.json");

const LANGS = Object.keys(LANGUAGES);
const PRECON_THEMES = Object.fromEntries(LANGS.map((l) => [l, require(`./content/precons/themes.${l}.json`)]));
// The themes that the precon pages already name in every language.
const SAME = {
  counters: "counters", clones: "copy", lifedrain: "lifeloss", "minus-counters": "minus", "x-spells": "xspells",
  ...Object.fromEntries(
    ["tokens", "artifacts", "graveyard", "lifegain", "draw", "blink", "sacrifice", "mill", "treasure", "planeswalkers",
      "equipment", "enchantments", "theft", "auras", "vehicles", "energy", "food", "poison", "legends", "lands"].map((k) => [k, k]),
  ),
};
const COLORS = ["w", "u", "b", "r", "g", "c"];
const BRACKETS = ["Exhibition", "Core", "Upgraded", "Optimized", "cEDH"];
const AT_HAND = 14; // themes in sight before anything is typed
const PLACES = 24;

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// What players call something in every language stays in English, as on the tables.
const themeName = (lang, key) =>
  (SAME[key] && lang !== "en" && PRECON_THEMES[lang][SAME[key]]?.name) ||
  WORDS.creatures[lang]?.[key] ||
  THEMES[key][1];
const formatName = (lang, key, name) => WORDS.formats[lang]?.[key] || name;

module.exports = ({ url, FIRST_SCREEN, viewer, listControls, t: ui }) => {
  function words(lang) {
    const T = TEXTS[lang],
      own = Object.fromEntries(
        Object.entries(T).filter(([k]) => /^(decks\.|type\.|precons\.([wubrgc]|more|count1?|average|filters|clear)$)/.test(k)),
      ),
      shared = Object.fromEntries(
        ["main.cards.one", "main.cards.few", "main.cards.many", "main.cards.other", "main.tryAgain", "main.section.sideboard",
          "src.offline", "workbench.noSuggestions", "workbench.searchingCards"]
          .map((k) => [k, ui(lang, k)])
          .filter(([, v]) => v !== undefined),
      );
    return {
      lang,
      tag: LANGUAGES[lang].tag,
      text: { ...shared, ...own },
      home: url(lang, "/"),
      precons: url(lang, "/precons"),
      formats: Object.fromEntries(FORMATS.map((f) => [f.key, [formatName(lang, f.key, f.name), f.lead ? 1 : 0, f.name]])),
      otherFormats: Object.values(OTHER_FORMATS),
      themes: Object.fromEntries(Object.entries(THEMES).map(([k, [id, name]]) => [k, [themeName(lang, k), id, name]])),
      companions: Object.fromEntries(Object.entries(COMPANIONS).map(([k, [, name]]) => [k, name])),
    };
  }
  // A place has the size of the deck that goes in it.
  const place = `<li class="deck-tile is-place" aria-hidden="true"><span class="slot"></span><span class="precon-say"><i></i><i></i><i></i><i></i></span></li>`;

  function body(lang) {
    const T = TEXTS[lang],
      field = (key, inside, extra = "") => `<div class="deck-field"${extra}><label for="deck-${key}">${esc(T[`decks.${key}`])}</label>${inside}</div>`,
      search = (key, attrs = "") =>
        `<input id="deck-${key}" type="search" maxlength="150" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"${attrs}>`;
    return `<div class="community" id="decks">
<script>
// The first decks are asked for before anything else. A link to one deck opens on it, and
// with filters in the address the page waits for decks.js to say which.
if (/[?&]deck=\\d/.test(location.search)) document.currentScript.parentElement.classList.add("is-open");
else if (location.search) document.documentElement.classList.add("is-filtering");
else window.firstDecks = fetch("/api/decks?format=commander");
</script>
<form class="decks-list" id="deck-form" role="search" novalidate>
<h1>${esc(T.decksH1)}</h1>
<div class="decks-bar">
<div class="decks-who"><label class="sr-only" for="deck-who">${esc(T["decks.who"])}</label>${search("who", ` placeholder="${esc(T["decks.who"])}"`)}<span class="decks-chosen" hidden></span></div>
<fieldset class="finder-colors"><legend class="sr-only">${esc(T["decks.identity"])}</legend>${COLORS.map(
      (c) =>
        `<label class="pip" title="${esc(T[`precons.${c}`])}"><input type="checkbox" name="colors" value="${c}" aria-label="${esc(T[`precons.${c}`])}"><i data-c="${c}" aria-hidden="true"></i></label>`,
    ).join("")}</fieldset>
<label class="decks-format"><span class="sr-only">${esc(T["decks.format"])}</span><select id="deck-format"><option value="any">${esc(T["decks.anyFormat"])}</option>${FORMATS.map(
      (f) => `<option value="${f.key}"${f.key === "commander" ? " selected" : ""}>${esc(formatName(lang, f.key, f.name))}</option>`,
    ).join("")}</select></label>
<button type="button" id="deck-more-filters" aria-expanded="false" aria-controls="deck-filters">${esc(T["precons.filters"])}<b hidden></b></button>
<button class="action" data-needs="site">${esc(T["decks.search"])}</button>
</div>
<div class="decks-body">
<dialog class="decks-filters" id="deck-filters" aria-labelledby="deck-filters-title">
<header><h2 id="deck-filters-title">${esc(T["precons.filters"])}</h2><button type="button" class="icon-button" id="deck-filters-close" aria-label="${esc(ui(lang, "dlg.close"))}" title="${esc(ui(lang, "dlg.close"))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></header>
<div class="decks-filters-in">
${field("commander", search("commander"), ' id="deck-commander-field"')}
${field("partner", search("partner"), ' id="deck-partner-field" hidden')}
<fieldset class="deck-field deck-themes"><legend>${esc(T["decks.theme"])}</legend>
<input id="deck-theme-find" type="search" placeholder="${esc(T["decks.themeFind"])}" aria-label="${esc(T["decks.themeFind"])}" autocomplete="off" enterkeyhint="done">
<div class="deck-choices">${Object.keys(THEMES)
      .map(
        (k, i) =>
          `<label${i < AT_HAND ? " data-first" : " hidden"}><input type="radio" name="theme" value="${k}">${esc(themeName(lang, k))}</label>`,
      )
      .join("")}</div><p id="deck-theme-none" role="status" hidden>${esc(T["decks.themeNone"])}</p></fieldset>
${field("card", search("card"))}
<fieldset class="deck-field deck-brackets" id="deck-brackets"><legend>${esc(T["decks.bracket"])}</legend><div>${BRACKETS.map(
      (name, i) => `<button type="button" value="${i + 1}" aria-pressed="false"><b>${i + 1}</b><span>${name}</span></button>`,
    ).join("")}</div></fieldset>
${field(
  "companion",
  `<select id="deck-companion"><option value="">${esc(T["decks.any"])}</option>${Object.entries(COMPANIONS)
    .map(([k, [, name]]) => `<option value="${k}">${esc(name)}</option>`)
    .join("")}</select>`,
)}
${field("author", search("author").replace('maxlength="150"', 'maxlength="60"'))}
<fieldset class="deck-field deck-size"><legend>${esc(T["decks.size"])}</legend><label><span>${esc(T["decks.sizeFrom"])}</span><input id="deck-size-from" type="text" inputmode="numeric" maxlength="4" autocomplete="off"></label><label><span>${esc(T["decks.sizeTo"])}</span><input id="deck-size-to" type="text" inputmode="numeric" maxlength="4" autocomplete="off"></label></fieldset>
</div>
<footer><button type="button" class="quiet" data-clear>${esc(T["precons.clear"])}</button><button class="action" data-needs="site">${esc(T["decks.show"])}</button></footer>
</dialog>
<div class="decks-results">
<div class="decks-on" id="deck-tags" hidden></div>
<div class="decks-head" id="deck-head"><b id="deck-count" role="status"></b><div class="segmented" role="group" aria-label="${esc(T["decks.sort"])}"><button type="button" data-sort="views" data-needs="site" aria-pressed="true">${esc(T["decks.views"])}</button><button type="button" data-sort="updated" data-needs="site" aria-pressed="false">${esc(T["decks.updated"])}</button></div></div>
<div class="decks-late" id="deck-late" role="status" hidden><p></p><button type="button">${esc(T["decks.cancel"])}</button></div>
<div class="decks-word" id="deck-word" role="status" hidden></div>
<ul class="decks-tiles" id="deck-tiles">${Array(PLACES).fill(place).join("")}</ul>
${FIRST_SCREEN}
<div class="decks-word" id="deck-next-word" role="status" hidden></div>
<button type="button" id="deck-next" data-needs="site" hidden>${esc(T["precons.more"].replace("{n}", PLACES))}</button>
</div>
</div>
</form>
<article class="deck" id="deck-open">
<div class="deck-top">
<div class="deck-art"></div>
<div class="deck-say"><nav class="crumbs"><a href="${url(lang, "/decks")}" id="deck-back">${esc(T.decksH1)}</a></nav>
<h2 class="deck-title" id="deck-title" role="heading" aria-level="1" tabindex="-1" dir="auto"></h2>
<p class="deck-by"><button type="button" class="tile-by" id="deck-by"></button></p>
<p class="deck-cmd" id="deck-leads"></p>
<p class="deck-ways"><a class="action" id="deck-to-table" rel="nofollow">${esc(T["decks.open"])}</a><a id="deck-original" target="_blank" rel="noopener nofollow ugc">${esc(T["decks.original"])}</a></p>
<p class="tags" id="deck-facts"></p>
<p class="deck-from" id="deck-from"></p></div>
<div class="deck-facts"><h3>${esc(T["precons.curve"])}</h3><ol class="curve" id="deck-curve">${Array.from({ length: 8 }, (_, i) => `<li style="--n:0"><b></b><i></i><span>${i === 7 ? "7+" : i}</span></li>`).join("")}</ol><p class="deck-from" id="deck-average"></p><p id="deck-open-late" role="status" hidden></p></div>
</div>
<div class="decks-word" id="deck-open-word" role="status" hidden></div>
<div class="deck-lines" id="deck-lines" aria-hidden="true">${Array(3).fill(`<div>${"<i></i>".repeat(12)}</div>`).join("")}</div>
<section class="deck-list" id="deck-cards" hidden><header><h2>${esc(T["precons.list"])}</h2>${listControls(T)}</header><div class="deck-types"></div></section>
<section class="deck-list deck-side" id="deck-side" hidden><h2>${esc(ui(lang, "main.section.sideboard"))}</h2><ul class="cards"></ul></section>
</article>
</div>
${viewer(lang)}
<script type="application/json" id="deck-words">${JSON.stringify(words(lang)).replace(/</g, "\\u003c")}</script>
<noscript><style>.decks-bar,.decks-body,#deck-open{display:none}</style><p><a href="${url(lang, "/precons")}">${esc(T["decks.toPrecons"])}</a></p></noscript>`;
  }
  return { body };
};
module.exports.themeName = themeName;
