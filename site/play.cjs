"use strict";
// The pages of the ways to play. Each one opens on the field that takes a deck, with the
// button that puts the person in that game (site/play.js), and says under it how it is
// played. Only what already has a screen in the game has a page here.
const fs = require("node:fs"),
  path = require("node:path");
const { LEVELS } = require("../src/play/horde.js");
const { TEXTS, LANGUAGES, SITE, fill } = require("./config.cjs");

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// `mode` is what the address of the table takes in `play=` (src/ui/play-door.js).
const WAYS = [
  { name: "horde-mode", path: "/play/horde-mode", mode: "horde" },
  { name: "solo-playtest", path: "/play/solo-playtest", mode: "solo" },
];
// Newest precons to play with no list at hand. Each width shows whole rows (play.css).
const COVERS = 12;
// The game on a computer and on a phone, taken from it in each language.
const SHOTS = { wide: [1280, 800], tall: [780, 1240] };

// The levels as they are in the rules, for the page never to say another number.
function levels(lang, t) {
  const T = TEXTS[lang],
    cell = (set) => fill(t(lang, "horde.levelN"), set),
    rows = Object.keys(LEVELS.commander).map(
      (key) => `| ${t(lang, `horde.level.${key}`)} | ${cell(LEVELS.commander[key])} | ${cell(LEVELS.plain[key])} |`,
    );
  return [`| ${T["levels.level"]} | ${T["levels.commander"]} | ${T["levels.plain"]} |`, "| --- | --- | --- |", ...rows].join("\n");
}

// What the script says, with the words the table already has for the same things.
const SAID =
  /^(precons\.more|imp\.(placeholder|moxPlaceholder|moxText|moxOpen|unsupported|unsupportedOnly|asCards|(cards|listCards|links|ignored)\.\w+|linksAndCards)|workbench\.(preconSearchEmpty|pastedList)|status\.(loadingdeck|nocard)|err\.unknown)$/;

module.exports = ({ root, hashed, url, t, strings }) => {
  const words = (lang) => {
    const own = strings(lang);
    return {
      tag: LANGUAGES[lang].tag,
      text: {
        ...Object.fromEntries(Object.entries(own).filter(([key]) => SAID.test(key))),
        one: TEXTS[lang]["play.one"],
      },
    };
  };

  function shot(lang, mode) {
    const file = (shape) => `img/play/${mode}-${lang}-${shape}.webp`;
    if (!Object.keys(SHOTS).every((shape) => fs.existsSync(path.join(root, file(shape))))) return "";
    const [wide, tall] = Object.keys(SHOTS).map((shape) => `/${hashed(file(shape), fs.readFileSync(path.join(root, file(shape))))}`);
    return `<figure class="play-shot"><picture><source media="(max-width: 760px)" srcset="${tall}" width="${SHOTS.tall[0]}" height="${SHOTS.tall[1]}"><img src="${wide}" width="${SHOTS.wide[0]}" height="${SHOTS.wide[1]}" decoding="async" alt="${esc(TEXTS[lang][`${mode}Alt`])}"></picture></figure>`;
  }

  // The field of the table, with what is needed to leave from here.
  function start(lang, mode) {
    const T = TEXTS[lang],
      home = url(lang, "/");
    return `<form class="play-start deck-field" id="play-start" data-mode="${mode}" data-home="${home}" action="${home}" novalidate>
<label class="sr-only" for="play-deck">${esc(t(lang, "imp.fieldLabel"))}</label>
<textarea id="play-deck" class="imp-field" rows="3" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(t(lang, "imp.placeholder"))}"></textarea>
<p class="play-error" role="alert" hidden></p>
<p class="play-read" role="status"></p>
<div class="play-mox" hidden><p>${esc(t(lang, "imp.moxText"))}</p><a target="_blank" rel="noopener">${esc(t(lang, "imp.moxOpen"))}</a></div>
<button type="button" class="play-count keycap" hidden>${esc(t(lang, "imp.asCards"))}</button>
<section class="play-found imp-results" hidden></section>
<div class="play-go"><button class="action" data-needs="net">${esc(T[`${mode}Action`])}</button></div>
</form>
<div class="play-kept" hidden>${["mine", "recent"].map((name) => `<section data-kept="${name}" hidden><header><h2>${esc(T[`play.${name}`])}</h2><button type="button" hidden></button></header><ul></ul></section>`).join("")}</div>
<script type="application/json" id="play-words">${JSON.stringify(words(lang)).replace(/</g, "\\u003c")}</script>`;
  }

  // `article` has the opening and the sections already written; `covers`, the tiles.
  const body = (lang, { mode }, { opening, sections, covers, firstScreen }) => {
    const T = TEXTS[lang];
    return `<article class="play-page">
<div class="play-top"><header class="finder-head">${opening}</header>
${start(lang, mode)}
${shot(lang, mode)}</div>
<section class="play-precons"><header><h2>${esc(T["play.precon"])}</h2><a href="${url(lang, "/precons")}">${esc(T["home.allPrecons"])}</a></header><ul class="covers">${covers}</ul></section>${firstScreen}
<div class="topics">
${sections}</div></article>`;
  };

  const data = (lang, { name, path: p, mode }) => ({
    "@context": "https://schema.org",
    // A game that a search engine may show also has to be an application.
    "@type": mode === "horde" ? ["VideoGame", "WebApplication"] : "WebApplication",
    name: TEXTS[lang][`home.${mode}`],
    url: SITE + url(lang, p),
    description: TEXTS[lang][`${mode}Description`],
    inLanguage: LANGUAGES[lang].tag,
    applicationCategory: "GameApplication",
    operatingSystem: "Any",
    browserRequirements: "Requires JavaScript",
    ...(mode === "horde" && { gamePlatform: "Web browser", playMode: "https://schema.org/SinglePlayer" }),
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
    image: `${SITE}/preview${mode === "horde" ? "-horde" : "-play"}.png`,
    isPartOf: { "@id": `${SITE}/#site` },
  });

  return { body, data, levels: (lang) => levels(lang, t) };
};
module.exports.WAYS = WAYS;
module.exports.COVERS = COVERS;
