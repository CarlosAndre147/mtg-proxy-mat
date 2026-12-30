"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { isRude } = require("../server/rude.cjs");

const wrong = (names, expected) => names.filter((name) => isRude(name) !== expected);

test("a dirty word is known in the languages of the site, and disguised", () => {
  const names = [
    ...["Jace is fucking dead", "FUCK blue", "Fuuuuck this", "f u c k", "F.U.C.K. control", "f*ck", "sh1t deck"],
    ...["$hit happens", "b!tch please", "Motherfuckers", "Bullshit combo", "Kick Ass"],
    ...["deck do caralho", "Que porra é essa", "Merda", "PUTA QUE PARIU", "vai se foder", "cuzão"],
    ...["Mono coño", "Mierda negra", "Che cazzo", "Putain de merde", "Scheiße!", "Arschloch Tribal"],
    ...["Иди нахуй", "Блять", "ебать", "クソデッキ", "ちんこ"],
  ];
  assert.deepEqual(wrong(names, true), []);
});

test("a clean name that looks like one stays", () => {
  const names = [
    ...["Cockatrice", "Assassins", "Scunthorpe", "Bass Tribal", "Classy", "Shiitake", "Shitake Fungus", "Dickens"],
    ...["Grass Hits", "Analysis", "Sexton", "Circumvent", "Document", "Cumulative Upkeep", "Con Air", "Hellbent"],
    ...["Mono Black", "Mono Negro", "Pinto", "Troia", "Corno", "Damn", "Titania", "Peacock", "Hancock", "Therapist"],
    ...["Grape", "Swank", "Computa", "Disputa", "Reputação", "Deputado", "Cubo de Commander", "Curva", "Cono"],
    ...["Pachinko パチンコ", "たくそう", "Требовать", "Небо", "Сукно", "Хутор"],
    ...["U/B Tempo 2-1-4", "A B C D", "W U B R G", "4C 60 cards", "Atraxa, Praetors' Voice", "Niv-Mizzet", ""],
    ...["The Ur-Dragon", "Chandra", "Ching Shih", "Sushi", "Horde of Notions", "Uvilda", "Kumena"],
  ];
  assert.deepEqual(wrong(names, false), []);
  assert.equal(isRude(undefined), false);
});

// Decks are often named by a card or a precon.
test("no precon and no card of the precons has a name that is refused", () => {
  const { decks } = require("../data/precons-index.json"),
    names = new Set(decks.map((deck) => deck.name));
  const walk = (value, key) => {
    if (typeof value === "string") /^[\da-f-]{36}$/.test(value) || names.add(value);
    else if (value && typeof value === "object") for (const [k, one] of Object.entries(value)) (names.add(k), walk(one, k));
  };
  walk(require("../data/precons-pages.json"));
  assert.ok(names.size > 5000);
  assert.deepEqual(wrong([...names], false), []);
});
