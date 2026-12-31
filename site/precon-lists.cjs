"use strict";
// The lists of the precons that are not for Commander, one page for each mode
// (src/core/precon-modes.js). Their decks have no page of their own: a list with two lines
// about each one is worth finding in a search, a thousand pages with nothing written are
// not. All of them open in the same page, /precons/deck?id=<file>, which reads the file of
// the deck (site/deck-view.js).
const { MODES, typeOf, modeOf } = require("../src/core/precon-modes.js");
const { amongPrecons } = require("../server/deck-kin.cjs");
const { TEXTS, LANGUAGES, fill } = require("./config.cjs");
const WORDS = require("./content/precon-modes.json");

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const words = (lang, key) => WORDS[lang][key];
const ui = (lang, key) => WORDS[lang].ui[key];
const COLORS = ["w", "u", "b", "r", "g", "c"];
// Every mode in one list, which is not indexed: each deck is already in its own.
const ALL = "/precons/all";
// How many decks follow the one of a page.
const OTHERS = 12;
// How many a list shows at a time. The packs of Jumpstart take less room.
const BATCH = 24,
  SMALL_BATCH = 72;

// The product repeated in the name of each of its decks says nothing.
const shortName = (name) =>
  name
    .replace(/ - (Enhanced|Advanced) Deck$/, "")
    .replace(/^(Beginner Box|Spellslinger Starter Kit|.*\bWelcome Deck) - /, "")
    .replace(/ \(\d+\)$/, "");
const variationOf = (name) => / \((\d+)\)$/.exec(name)?.[1] || "";

/* The decks of the other modes. `decks` is data/precons-index.json, `details` is
 * data/precons-modes.json, and `cards` reads the list of one. The same list printed twice
 * is one deck with its versions, and so are the variations of a Jumpstart theme. */
function gather({ decks, details, cards }) {
  const modes = new Map(MODES.map((mode) => [mode.key, []]));
  for (const deck of decks) {
    const mode = modeOf(deck),
      about = details[deck.fileName];
    if (mode && mode !== "commander" && about) modes.get(mode).push({ ...deck, ...about, kind: typeOf(deck), mode });
  }
  for (const [key, all] of modes) {
    const same = Map.groupBy(all, (deck) =>
      variationOf(deck.name)
        ? `${deck.code} ${shortName(deck.name)}`
        : cards(deck.fileName)
            .map((c) => `${c.section} ${c.qty} ${c.name}`)
            .sort()
            .join("\n"),
    );
    modes.set(
      key,
      [...same.values()].map((versions) => {
        versions.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, "en", { numeric: true }));
        const [first] = versions;
        return {
          ...first,
          name: shortName(first.name),
          year: first.date.slice(0, 4),
          versions,
          cards: cards(first.fileName).map((c) => c.name),
        };
      }),
    );
  }
  return modes;
}
// Where the row of modes scrolls, it starts with the one of the page in sight.
const TO_CURRENT = `<script>((nav, at) => (nav.scrollLeft = at.offsetLeft - (nav.clientWidth - at.offsetWidth) / 2))(document.currentScript.previousElementSibling, document.querySelector(".modes [aria-current]"))</script>`;
const byName = (a, b) => a.name.localeCompare(b.name, "en", { numeric: true });
// The product and the size of most decks of a mode, when they are nearly all the same.
function usualOf(decks) {
  const most = (what) => {
    const [[value, inside]] = [...Map.groupBy(decks, what)].sort((a, b) => b[1].length - a[1].length);
    return inside.length > decks.length * 0.75 ? value : undefined;
  };
  return { usual: most((deck) => deck.kind), size: most((deck) => deck.count) };
}
// Newest first. The decks of a product stay together, whatever came out on the same day.
const inOrder = (decks) =>
  [...decks].sort((a, b) => b.date.localeCompare(a.date) || a.set.localeCompare(b.set) || byName(a, b));

module.exports = ({ url, image, FIRST_SCREEN, pips, view, modes, commanders }) => {
  const labelOf = (deck) => (deck.set.includes(deck.year) ? deck.set : `${deck.set}, ${deck.year}`);
  const deckUrl = (lang, deck) => `${url(lang, "/precons/deck")}?id=${encodeURIComponent(deck.fileName)}`;
  const countOf = (key) => (key === "commander" ? commanders.length : modes.get(key).length);
  const live = MODES.filter(({ key }) => countOf(key));

  const total = live.reduce((n, { key }) => n + countOf(key), 0);
  // The first choice of every list. Commander is the usual one, at /precons. page.js puts
  // in each one how many answer a search.
  const tabs = (lang, current) =>
    `<nav class="modes" aria-label="${esc(ui(lang, "modes"))}"><ul>${[...live, { key: "all", path: ALL }]
      .map(
        ({ key, path }) =>
          `<li><a href="${url(lang, path)}" data-mode="${key}"${key === "all" ? ' rel="nofollow"' : ""}${key === current ? ' aria-current="page"' : ""}><span>${esc(words(lang, key).name)}</span><small>${count(lang, key === "all" ? total : countOf(key))}</small></a></li>`,
      )
      .join("")}</ul></nav>${current === "commander" ? "" : TO_CURRENT}`;

  const count = (lang, n) => new Intl.NumberFormat(LANGUAGES[lang].tag).format(n);
  // What a search finds in the other modes when it finds nothing in this one.
  const elsewhere = (lang) =>
    `<section class="precon-year" id="precon-elsewhere" hidden><h2>${esc(ui(lang, "elsewhere"))}</h2><ul class="precon-list"></ul></section>`;

  function item(lang, deck, mode, eager) {
    const years = [...new Set(deck.versions.map((v) => v.date.slice(0, 4)))].join(" "),
      several = deck.versions.length,
      same = variationOf(deck.versions.at(-1).name)
        ? fill(ui(lang, "variations"), { n: several })
        : fill(TEXTS[lang]["precons.versions"], { n: several }),
      // What nearly every deck of the mode is goes without saying.
      about = [
        ...(mode.types.length > 1 && deck.kind !== mode.usual ? [`<span class="precon-cmd">${esc(deck.kind)}</span>`] : []),
        pips(lang, deck.colors),
        ...(several > 1 || deck.count !== mode.size
          ? [`<small>${esc([...(deck.count === mode.size ? [] : [fill(ui(lang, "cards"), { n: deck.count })]), ...(several > 1 ? [same] : [])].join(", "))}</small>`]
          : []),
      ];
    return `<li data-c="${deck.colors || "c"}" data-a="${years}" data-k="${esc(deck.kind)}" data-v="${esc([deck.card, ...new Set(deck.versions.map((v) => v.set)), years].join(" "))}"><a href="${deck.page ? `${url(lang, deck.page)}"` : `${deckUrl(lang, deck)}" rel="nofollow"`}><picture class="slot"><img src="${image(deck.cover, "small")}" width="146" height="204"${eager ? "" : ' loading="lazy"'} decoding="async" alt=""></picture><span class="precon-say"><b>${esc(deck.name)}</b>${about.join("")}</span></a></li>`;
  }

  // A Commander deck as the others are here, for the list with all of them.
  const asOthers = (d) => ({ ...d, cover: d.commanders[0].id, card: d.commanders.map((c) => c.name).join(" "), kind: "Commander Deck", count: 100, page: `/precons/${d.slug}` });
  function index(lang, key) {
    const isAll = key === "all",
      mode = isAll ? { types: [1, 2], by: "year" } : { ...MODES.find((one) => one.key === key), ...usualOf(modes.get(key)) },
      T = TEXTS[lang],
      text = words(lang, key),
      // Of all of them the page brings the newest, and page.js the rest.
      everyone = isAll ? inOrder([...commanders.map(asOthers), ...[...modes.values()].flat()]) : inOrder(modes.get(key)),
      decks = isAll ? everyone.slice(0, BATCH) : everyone,
      batch = mode.small ? SMALL_BATCH : BATCH,
      years = [...new Set(everyone.flatMap((d) => d.versions.map((v) => v.date.slice(0, 4))))].sort().reverse(),
      kinds = isAll ? [] : [...Map.groupBy(decks, (d) => d.kind)].sort((a, b) => b[1].length - a[1].length);
    let place = 0;
    const groups = [...Map.groupBy(decks, (d) => (mode.by === "year" ? d.year : labelOf(d)))].map(([title, inside]) => {
      const starts = place,
        items = inside.map((deck) => item(lang, deck, mode, place++ < 6));
      // Without the script everything shows; with it the list opens a batch at a time.
      return `<section class="precon-year${starts >= batch ? " later" : ""}"><h2>${esc(title)}</h2><ul class="precon-list${mode.small ? " is-small" : ""}">${items.join("\n")}</ul></section>`;
    });
    return `<div class="finder">
<header class="finder-head"><h1>${esc(text.h1)}</h1>${tabs(lang, key)}${text.lead ? `<p class="lead">${esc(text.lead)}</p>` : ""}</header>
<form class="finder-filters" id="precon-form" role="search" onsubmit="return false" data-batch="${batch}" data-list="${key}" data-usual="${url(lang, "/precons")}"${mode.by === "year" ? ' data-by="year"' : ""}>
<input id="precon-filter" type="search" name="q" placeholder="${esc(ui(lang, "placeholder"))}" aria-label="${esc(T.search)}" autocomplete="off">
<details class="finder-more" open><script>
document.currentScript.parentElement.open = !matchMedia("(max-width: 760px)").matches || !!location.search;
if (location.search) document.documentElement.classList.add("is-filtering");
</script><summary>${esc(T["precons.filters"])}</summary>
<fieldset class="finder-colors"><legend>${esc(T["precons.colors"])}</legend>${COLORS.map(
      (c) =>
        `<label class="pip" title="${esc(T[`precons.${c}`])}"><input type="checkbox" name="c" value="${c}" aria-label="${esc(T[`precons.${c}`])}"><i data-c="${c}" aria-hidden="true"></i></label>`,
    ).join("")}</fieldset>
${
  kinds.length > 1
    ? `<fieldset class="finder-level"><legend>${esc(ui(lang, "kind"))}</legend>${kinds
        .map(
          ([kind, inside]) =>
            `<label class="check"><input type="checkbox" name="k" value="${esc(kind)}"><span lang="en">${esc(kind)}</span><small>${inside.length}</small></label>`,
        )
        .join("")}</fieldset>`
    : ""
}
${years.length > 1 ? `<label class="finder-year"><span>${esc(T["precons.year"])}</span><select name="a"><option value="">${esc(T["precons.all"])}</option>${years.map((a) => `<option>${a}</option>`).join("")}</select></label>` : ""}
</details></form>
<div class="finder-results"><p class="finder-count" hidden><b id="precon-count" role="status" data-text="${esc(T["precons.count"])}" data-one="${esc(T["precons.count1"])}"></b><button id="precon-clear" class="quiet" type="button">${esc(T["precons.clear"])}</button></p>
<p id="precon-none" hidden>${esc(T.noPrecons)}</p>
${elsewhere(lang)}
${groups[0]}${FIRST_SCREEN}
${groups.slice(1).join("\n")}
<button id="precon-more" class="keycap" type="button" data-text="${esc(T["precons.more"])}"${everyone.length > batch ? "" : " hidden"}>${esc(fill(T["precons.more"], { n: Math.min(batch, everyone.length - batch) }))}</button></div>
</div>
<noscript><style>#precon-filter,.finder-colors,.finder-level,.finder-year,#precon-more{display:none}.js .later{display:block}</style></noscript>`;
  }

  // The page where any of them opens, filled by precon-deck.js.
  const shell = (lang) => `<article class="deck" data-deck="file" id="deck-open">
<div class="deck-top">
<div class="deck-art"><span class="slot"></span></div>
<div class="deck-say"><nav class="crumbs"><a href="${url(lang, "/precons")}" id="deck-back">${esc(TEXTS[lang]["home.preconLists"])}</a></nav>
<h1 class="deck-title" id="deck-title"></h1>
<p class="deck-cmd" id="deck-leads"></p>
<fieldset class="versions" id="deck-versions" hidden><legend></legend><div></div></fieldset>
${view.ways(lang, `<a class="action" id="deck-to-table" rel="nofollow">${esc(TEXTS[lang].printDeck)}</a>`)}
<p class="tags" id="deck-facts"></p>
<p class="deck-from" id="deck-from"></p></div>
<div class="deck-facts"><h2>${esc(TEXTS[lang]["precons.curve"])}</h2>${view.curve(lang, Array.from({ length: 8 }, () => ({ creatures: 0, others: 0 })))}<p class="deck-from" data-average></p></div>
<div data-more-facts></div>
</div>
<div class="decks-word" id="deck-open-word" role="status" hidden></div>
${FIRST_SCREEN}
${view.room(lang)}
</article>
${view.viewer(lang)}
<script type="application/json" id="precon-words">${JSON.stringify({
    deck: url(lang, "/precons/deck"),
    home: url(lang, "/"),
    modes: Object.fromEntries(live.map(({ key, path }) => [key, [words(lang, key).name, url(lang, path)]])),
    cards: ui(lang, "cards"),
    version: TEXTS[lang]["precons.version"],
    retry: view.say(lang, "retry"),
    gone: view.say(lang, "gone"),
    down: view.say(lang, "down"),
    variation: view.say(lang, "variation"),
  }).replace(/</g, "\\u003c")}</script>`;
  // What follows it. Their tiles are written with the deck.
  const after = (lang) =>
    view.more(lang, {
      title: view.say(lang, "otherDecks"),
      link: `<a href="${url(lang, "/precons")}" id="deck-mode">${esc(view.say(lang, "allPrecons"))}</a>`,
      id: "more-decks",
    });

  /* What the page of a deck needs besides its cards, put in the file of each version: where
   * it is from, its versions, and the others that came with it. */
  function* files() {
    const all = [...modes.values()].flat(),
      time = (deck) => Date.parse(deck.date);
    // Of its mode, the ones that play most of the same cards.
    const kin = new Map(),
      among = new Map();
    for (const [key, decks] of modes) {
      for (const deck of decks)
        kin.set(deck, { deck, code: deck.code, lead: deck.name, colors: deck.colors, themes: [], cards: deck.cards });
      among.set(key, amongPrecons(decks.map((deck) => kin.get(deck))));
    }
    const alike = (deck) => among.get(deck.mode)(kin.get(deck), OTHERS).map((other) => other.deck);
    // A mode with few decks is completed with the ones of its colors and time.
    const nearest = (deck) =>
      all
        .filter((other) => other.code !== deck.code)
        .map((other) => [
          (other.mode === deck.mode ? 0 : 40) +
            (other.kind === deck.kind ? 0 : 8) +
            (other.colors === deck.colors ? 0 : 6) +
            Math.abs(time(other) - time(deck)) / 3e10,
          other,
        ])
        .sort(([a], [b]) => a - b)
        .slice(0, OTHERS)
        .map(([, other]) => other);
    for (const [key, decks] of modes) {
      const mode = MODES.find((one) => one.key === key),
        together = Map.groupBy(decks, (deck) => deck.code);
      for (const deck of decks) {
        const order = [
          // The box it came in, and the ones of its product.
          ...together
            .get(deck.code)
            .filter((other) => other !== deck)
            .sort((a, b) => (b.kind === deck.kind) - (a.kind === deck.kind) || byName(a, b)),
          ...alike(deck),
          ...nearest(deck),
        ];
        const others = [...new Set(order)]
          .slice(0, OTHERS)
          .map((other) => [other.fileName, other.name, other.cover, other.colors, labelOf(other)]);
        for (const [i, version] of deck.versions.entries())
          yield [
            version.fileName,
            {
              name: deck.name,
              mode: key,
              kind: deck.kind,
              set: version.set,
              date: version.date,
              colors: version.colors,
              cover: version.cover,
              ...(deck.versions.length > 1 && {
                version: i,
                versions: deck.versions.map((v) => ({
                  id: v.fileName,
                  ...(variationOf(v.name) ? { n: variationOf(v.name) } : { set: v.set, year: v.date.slice(0, 4) }),
                })),
              }),
              others,
            },
          ];
      }
    }
  }
  // A Commander deck has a page, and this is its place in a list.
  function* commanderFiles() {
    for (const deck of commanders)
      for (const version of deck.versions)
        yield [
          version.fileName,
          { name: deck.name, mode: "commander", slug: deck.slug, cover: deck.commanders[0].id, colors: deck.colors, by: deck.commanders.map((one) => one.name), set: labelOf(deck) },
        ];
  }
  /* Every deck in few letters, for the list with all of them and for a search that looks at
   * the other modes: [where, name, cover, colors, by whom or what, set, date, what is searched]. */
  const catalogue = (plain) =>
    Object.fromEntries(
      live.map(({ key }) => [
        key,
        (key === "commander" ? inOrder(commanders.map(asOthers)) : inOrder(modes.get(key))).map((d) => [
          d.page ? d.slug : `deck?id=${encodeURIComponent(d.fileName)}`,
          d.name,
          d.cover,
          d.colors,
          d.page ? d.commanders.map((c) => c.name).join(" / ") : d.kind,
          labelOf(d),
          d.date,
          plain([d.name, d.card, d.kind, ...new Set(d.versions.flatMap((v) => [v.name, v.set, v.date.slice(0, 4)]))].join(" ")),
        ]),
      ]),
    );
  /* The same list in Markdown, in English only. Each deck leads to the file with its cards,
   * as its page is written by a script. */
  function markdown(key, address) {
    const { h1, lead } = words("en", key),
      { path } = MODES.find((mode) => mode.key === key),
      colorsOf = (deck) => (deck.colors ? deck.colors.toUpperCase() : "colorless");
    const groups = [...Map.groupBy(inOrder(modes.get(key)), labelOf)].map(
      ([title, decks]) =>
        `## ${title}\n\n${decks
          .map((d) => {
            const files = d.versions.map((v, i) => `[${i ? variationOf(v.name) || v.set : d.name}](${address("en", `/data/precons/${v.fileName}.json`)})`);
            return `- ${files.join(", ")}: ${d.kind}, ${d.count} cards, ${colorsOf(d)}`;
          })
          .join("\n")}\n`,
    );
    return `# ${h1}\n\n${lead} The page is ${address("en", path)}, and each deck below links to its cards in JSON.\n\n${groups.join("\n")}`;
  }
  // What a list says, to know when it changed.
  const contentOf = (key) => modes.get(key).map((deck) => deck.fileName + deck.versions.length).join();
  return { tabs, index, contentOf, shell, after, files, commanderFiles, catalogue, elsewhere, countOf, live, words, markdown };
};
module.exports.gather = gather;
