"use strict";
// The page of a deck, the same for a precon and for one of the community: its cards seen in
// four ways, its numbers and a hand to try. What is here is the first screen; the rest is
// drawn by site/deck-view.js when somebody asks for it.
const { TEXTS, LANGUAGES } = require("./config.cjs");
const WORDS = require("./content/deck-view.json");

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const say = (lang, key) => WORDS[lang][key];
const VIEWS = ["text", "rules", "images", "piles"],
  GROUPS = ["type", "cost", "color", "rarity", "tag"],
  ORDERS = ["cost", "name", "color", "rarity", "price"];
const CROSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

// Everything the script writes, with the names of types and colors the pages already have.
function wordsFor(lang, { main }) {
  const T = TEXTS[lang],
    shared = Object.fromEntries(Object.entries(T).filter(([key]) => /^(type\.|precons\.([wubrgc]|curve)$|list\.)/.test(key)));
  return {
    tag: LANGUAGES[lang].tag,
    // Cardmarket sells in Europe and TCGplayer in the Americas.
    coin: ["de", "es", "fr", "it"].includes(lang) ? "eur" : "usd",
    text: { ...WORDS[lang], ...shared, ...main },
  };
}

module.exports = ({ url, t: ui }) => {
  const label = (text) => `aria-label="${esc(text)}" title="${esc(text)}"`;

  /* Mana value by mana value, creatures under the other spells. Each column is a button that
   * leaves only its cards in the list. The script fills the same places in other decks. */
  function curve(lang, steps) {
    const peak = Math.max(1, ...steps.map((one) => one.creatures + one.others));
    return `<ol class="curve" data-curve>${steps
      .map(({ creatures, others }, i) => {
        const n = creatures + others;
        return `<li style="--a:${(creatures / peak).toFixed(3)};--b:${(others / peak).toFixed(3)}"><button type="button" data-cost="${i}" aria-pressed="false"${n ? "" : " disabled"}><b>${n || ""}</b><i></i><i></i><span>${i === 7 ? "7+" : i}</span></button></li>`;
      })
      .join("")}</ol><p class="key"><span>${esc(say(lang, "creatures"))}</span><span>${esc(say(lang, "others"))}</span></p>`;
  }

  function controls(lang) {
    const T = TEXTS[lang],
      choice = (name, keys) =>
        `<label><span>${esc(T[`list.${name}`])}</span><select name="${name}">${keys
          .map(
            (key) =>
              `<option value="${key}"${key === "tag" ? " hidden disabled" : ""}>${esc(T[`list.${key}`] ?? say(lang, key))}</option>`,
          )
          .join("")}</select></label>`;
    return `<form class="list-controls" onsubmit="return false">
<div class="segmented" role="group" aria-label="${esc(T["list.view"])}">${VIEWS.map((key, i) => `<button type="button" data-view="${key}" aria-pressed="${!i}">${esc(say(lang, key))}</button>`).join("")}</div>
${choice("group", GROUPS)}${choice("sort", ORDERS)}
<label class="card-zoom" title="${esc(say(lang, "zoom"))}"><svg viewBox="0 0 24 24" class="line" aria-hidden="true"><path d="M4 4h6v7H4zM14 4h6v7h-6zM4 14h6v7H4zM14 14h6v7h-6z"/></svg><input type="range" name="zoom" min="0" max="4" step="1" value="2" aria-label="${esc(say(lang, "zoom"))}"><svg viewBox="0 0 24 24" class="line" aria-hidden="true"><path d="M6 4h12v17H6z"/></svg></label>
<input type="search" name="find" placeholder="${esc(say(lang, "find"))}" aria-label="${esc(say(lang, "find"))}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></form>
<script>
// A list that was left as images or piles is not first shown as text.
try {
  const kept = JSON.parse(localStorage.getItem("proxy-mat-list-view") || "{}");
  document.documentElement.classList.toggle("has-own-list", [kept.view || "text", kept.group || "type", kept.sort || "cost"].join() !== "text,type,cost");
  if (${JSON.stringify(VIEWS)}.includes(kept.view)) document.getElementById("room").dataset.view = kept.view;
} catch {}
</script>`;
  }

  // `list` is the first view already written, for a deck known when the site is built.
  function room(lang, { list = "" } = {}) {
    const tab = (key, i) =>
      `<button type="button" role="tab" id="room-tab-${key}" aria-controls="room-${key}" aria-selected="${!i}"${i ? ' tabindex="-1"' : ""}>${esc(say(lang, key))}</button>`;
    return `<section class="room deck-list" id="room" data-view="text">
<div class="room-tabs" role="tablist" aria-label="${esc(say(lang, "tabs"))}">${["cards", "stats", "hand"].map(tab).join("")}</div>
<div class="room-part" id="room-cards" role="tabpanel" aria-labelledby="room-tab-cards">
${controls(lang)}
<div class="list-on" hidden><b role="status"></b><span></span></div>
<div class="room-list"><aside class="card-pane"></aside><div class="deck-parts card-views">${list || `<div class="deck-lines" aria-hidden="true">${`<div>${"<i></i>".repeat(12)}</div>`.repeat(3)}</div>`}</div></div>
<p class="room-none" hidden>${esc(say(lang, "none"))}</p>
</div>
<div class="room-part stats" id="room-stats" role="tabpanel" aria-labelledby="room-tab-stats" hidden></div>
<div class="room-part hand" id="room-hand" role="tabpanel" aria-labelledby="room-tab-hand" hidden></div>
</section>
<noscript><style>.room-tabs,.list-controls,.card-pane{display:none}</style></noscript>`;
  }

  // One card large, with its rules beside it or, on a phone, under it.
  const viewer = (lang) => `<dialog id="card-view" class="card-view" aria-labelledby="card-view-name" closedby="any">
<header><b id="card-view-name"></b><form method="dialog"><button class="icon-button" ${label(ui(lang, "dlg.close"))}>${CROSS}</button></form></header>
<div class="card-view-slot slot"></div>
<div class="card-view-say" tabindex="-1"></div>
<footer><button class="icon-button" type="button" data-step="-1" ${label(ui(lang, "main.previousCard"))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><button class="keycap" type="button" data-turn>${esc(ui(lang, "main.flip"))}</button><button class="icon-button" type="button" data-step="1" ${label(ui(lang, "main.nextCard"))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button></footer>
</dialog>`;

  /* What can be done with a deck. `play` is the address that opens the game with it, which
   * the pages filled by a script write later. */
  const ways = (lang, action, { more = "", play = "" } = {}) =>
    `<p class="deck-ways">${action}<a class="deck-play keycap" data-play${play && ` href="${esc(play)}"`} rel="nofollow">${esc(ui(lang, "main.play"))}</a><button type="button" class="deck-copy" data-copy data-done="${esc(say(lang, "copied"))}"><span>${esc(say(lang, "copy"))}</span></button>${more}</p>`;

  /* The other decks, on the mat under the sheet of this one, so that nobody takes them for
   * cards of it. Twelve of them fill every row, whatever fits in one (deck-view.css). */
  const more = (lang, { title, tiles = "", link = "", id = "" }) =>
    `<section class="more-decks"${id ? ` id="${id}" hidden` : ""} aria-labelledby="more-decks-title"><header><h2 id="more-decks-title">${esc(title)}</h2>${link}</header><ul class="decks-tiles">${tiles}</ul></section>`;

  return { curve, room, viewer, ways, more, say };
};
module.exports.wordsFor = wordsFor;
