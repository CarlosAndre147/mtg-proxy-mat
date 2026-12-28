const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  CardParts = require("../src/core/card-parts.js"),
  CardPlaces = require("../src/core/card-places.js");

const SAGA =
    "(As this Saga enters and after your draw step, add a lore counter. Sacrifice after III.)\nI, II — Draw a card.\nIII — Choose one —\n• Scry 1.\n• Mill 1.",
  SUMMON = "(As this Saga enters…)\nI — Draw a card.\nII, III — Scry 1.\nFlying",
  WALKER = "Flying\n+1: Draw a card.\n−3: Choose one —\n• Scry 1.\n• Mill 1.\n0: Untap it.\nIt can be your commander.",
  CLASS = "(Gain the next level as a sorcery to add its ability.)\nLandfall — Scry 1.\n{1}{G}: Level 2\nTrample\n{4}{B/G}: Level 3\nHaste\nFlying",
  CASE = "When this Case enters, draw a card.\nTo solve — You have no cards in hand. (If unsolved, solve later.)\nSolved — {2}{U}, Sacrifice this Case: Scry 1.",
  LEVELER = "Level up {1} ({1}: Put a level counter on this.)\nLEVEL 1-3\n4/4\nLEVEL 4+\n6/6\nFlying\nHaste",
  STATION = "When it enters, draw a card.\nStation (Tap another creature.)\n3+ | Scry 1.\n8+ | Flying\n{1}{R}: It gets +2/+0.",
  PROTOTYPE = "Prototype {1}{U}{U} — 2/1 (You may cast this spell with different mana cost.)\nFlying\nWard {2}",
  ROOM = "When you unlock this door, scry 1.\n(You may cast either half.)",
  ALL = { saga: SAGA, walker: WALKER, class: CLASS, case: CASE, leveler: LEVELER, station: STATION, prototype: PROTOTYPE, room: ROOM };
const read = (kind, text, printed = ALL[kind]) => CardParts.read(kind, text, printed),
  marksOf = (parts) => parts.map((part) => part.mark),
  textsOf = (parts) => parts.map((part) => part.text);
// The text after somebody wrote on some of its parts.
const edited = (kind, changes, printed = ALL[kind]) => {
  const parts = read(kind, printed, printed);
  for (const [i, change] of Object.entries(changes)) Object.assign(parts[i], change);
  return { parts, text: CardParts.write(kind, parts, printed) };
};

test("each part of a text comes with its sign", () => {
  assert.deepEqual(marksOf(read("saga", SAGA)), ["", "I, II", "III"]);
  assert.equal(read("saga", SAGA)[2].text, "Choose one —\n• Scry 1.\n• Mill 1.");
  assert.deepEqual(read("saga", SUMMON, SUMMON).map((part) => part.type), ["top", "chapter", "chapter", "after"]);
  assert.deepEqual(marksOf(read("walker", WALKER)), ["", "+1", "−3", "0", ""]);
  assert.equal(textsOf(read("walker", WALKER))[4], "It can be your commander.");
  assert.deepEqual(read("class", CLASS).map(({ type, cost, word }) => [type, cost, word]), [
    ["top", undefined, undefined],
    ["first", undefined, undefined],
    ["level", "{1}{G}", "Level 2"],
    ["level", "{4}{B/G}", "Level 3"],
  ]);
  assert.deepEqual(read("case", CASE).map((part) => part.word), [undefined, "To solve", "Solved"]);
  assert.deepEqual(marksOf(read("leveler", LEVELER)), ["", "1-3", "4+"]);
  assert.deepEqual(marksOf(read("station", STATION)), ["", "3+", "8+"]);
  const [own, rest] = read("prototype", PROTOTYPE);
  assert.deepEqual([own.cost, own.mark, own.text], ["{1}{U}{U}", "2/1", "Prototype (You may cast this spell with different mana cost.)"]);
  assert.equal(rest.text, "Flying\nWard {2}");
  assert.deepEqual(read("room", ROOM).map((part) => part.type), ["top", "shared"]);
});

test("other languages are told apart the same way", () => {
  const saga = "(Conforme esta Saga entra…)\nI — Exile a criatura alvo.\nII, III — Compre um card.";
  assert.deepEqual(marksOf(read("saga", saga, saga)), ["", "I", "II, III"]);
  const japanese = "（この英雄譚が出る際…）\nI、II ― カードを1枚引く。\nIII ― 占術1を行う。";
  assert.deepEqual(marksOf(read("saga", japanese, japanese)), ["", "I、II", "III"]);
  // The abilities ran together in the text of some editions.
  const walker = "+1: Compre um card.\n-3: Descarte um card.-8: Compre sete cards.";
  assert.deepEqual(marksOf(read("walker", walker, walker)), ["+1", "-3", "-8"]);
});

test("a text put together again is the one it was", () => {
  for (const [kind, text] of [...Object.entries(ALL), ["saga", SUMMON]])
    assert.equal(CardParts.write(kind, read(kind, text, text), text), text, kind);
});

test("whatever is written on the parts comes back in the same ones", () => {
  const said = ["", "New.", "One.\nTwo.", "One.\n• Two.", "(In brackets.)", "+2 of them: a lot", "I", "One.\n\nTwo.\n"];
  for (const [kind, printed] of [...Object.entries(ALL), ["saga", SUMMON]]) {
    const count = read(kind, printed, printed).length;
    for (let i = 0; i < count; i++)
      for (const text of said) {
        const { parts, text: whole } = edited(kind, { [i]: { text } }, printed);
        assert.ok(CardParts.sameParts(read(kind, whole, printed), parts), `${kind} ${i} ${JSON.stringify(text)} → ${JSON.stringify(whole)}`);
      }
    const none = edited(kind, Object.fromEntries(Array.from({ length: count }, (_, i) => [i, { text: "" }])), printed);
    assert.ok(textsOf(read(kind, none.text, printed)).every((text) => !text), kind + " without anything");
  }
});

test("a text stays as cards have it while that says where each part ends", () => {
  assert.equal(edited("saga", { 1: { text: "Scry 1.\nMill 1." } }).text.split("\n")[1], "I, II — Scry 1.");
  assert.ok(!/[\u2028\u2060]/.test(edited("saga", { 0: { text: "" }, 1: { text: "One.\nTwo." } }).text));
  // Under the last chapter of a creature there is another box.
  const two = edited("saga", { 2: { text: "One.\nTwo." } }, SUMMON).text;
  assert.match(two, /One\.\u2028Two\.\nFlying$/);
  assert.equal(CardParts.plain(two).split("\n").at(-2), "Two.");
});

test("costs and headings can change, and the sign of a cost cannot", () => {
  const { text } = edited("walker", { 1: { mark: "+2" } });
  assert.match(text, /\n\+2: Draw a card\./);
  assert.deepEqual(marksOf(read("walker", text)), ["", "+2", "−3", "0", ""]);
  // Its shield points up on the card.
  assert.equal(read("walker", text.replace("+2", "−2"))[1].mark, "+1");
  const level = edited("class", { 2: { cost: "{3}", word: "Nível 2" } }).text;
  assert.match(level, /\n\{3\}: Nível 2\n/);
  assert.equal(read("class", level)[2].word, "Nível 2");
  assert.equal(read("case", edited("case", { 1: { word: "Para resolver" } }).text)[1].word, "Para resolver");
});

test("a deck from before is read as it was painted", () => {
  // Fewer or more paragraphs than the card has places.
  assert.deepEqual(textsOf(read("saga", "Only this.")), ["Only this.", "", ""]);
  assert.deepEqual(textsOf(read("saga", "One.\nTwo.\nThree.\nFour.")), ["One.", "Two.", "Three.\nFour."]);
  assert.deepEqual(textsOf(read("saga", "I, II — One.\nIII — Two.")), ["", "One.", "Two."]);
  assert.deepEqual(textsOf(read("saga", "III — Two.")), ["", "", "Two."]);
  assert.deepEqual(textsOf(read("walker", "Draw.\nScry.", "+1: A.\n−2: B.")), ["Draw.", "Scry."]);
  assert.deepEqual(read("saga", "Whatever.", "A text without chapters."), []);
  assert.deepEqual(read(null, "a", "a"), []);
});

test("the painter gets as many paragraphs as there are places on the card", () => {
  const card = (own) => ({ frame: "2015", border_color: "black", type_line: "", ...own }),
    piecesOf = (one, text, printed) =>
      CardPlaces.viewsOf(one, one, 0, [text], [printed]).flatMap((view) =>
        view.parts.filter((part) => part.kind === "box").map((part) => part.pieces.map((piece) => piece.text)),
      ),
    saga = card({ layout: "saga", type_line: "Enchantment — Saga" }),
    level = card({ layout: "class", type_line: "Enchantment — Class" });
  // Without its reminder the chapters stay beside their numerals.
  assert.deepEqual(piecesOf(saga, "I, II — One.\nMore.\nIII — ", SAGA), [["", "One.\nMore.", ""]]);
  const pieces = CardPlaces.viewsOf(level, level, 0, [edited("class", { 3: { text: "Reach" } }).text], [CLASS])[0].parts.at(-1).pieces;
  assert.deepEqual(pieces.map((piece) => piece.text), [
    "(Gain the next level as a sorcery to add its ability.)",
    "Landfall — Scry 1.",
    "{1}{G}:",
    "Trample",
    "{4}{B/G}:",
    "Reach",
    "",
  ]);
  assert.equal(pieces[4].end, "Level 3");
  // An empty level keeps its box, and the others theirs.
  const leveler = card({ layout: "leveler", type_line: "Creature — Elf" });
  assert.deepEqual(
    piecesOf(leveler, edited("leveler", { 2: { text: "" } }).text, LEVELER).map((box) => box.length),
    piecesOf(leveler, LEVELER, LEVELER).map((box) => (box[0].startsWith("Flying") ? 0 : box.length)),
  );
});

test("parts without a place on this edition are not offered", () => {
  const shown = (kind, text, about) => CardParts.shown(read(kind, text, text), about);
  assert.deepEqual(shown("room", ROOM, { side: 1 }), [true, false]);
  assert.deepEqual(shown("leveler", LEVELER, {}), [true, false, true]);
  assert.deepEqual(shown("saga", SUMMON, { print: { border_color: "borderless" } }), [false, true, true, true]);
  assert.deepEqual(shown("saga", SAGA, { print: { border_color: "borderless", frame_effects: ["showcase"] } }), [true, true, true]);
});

test("chapters written together leave the others in their place", () => {
  const printed = "I — Draw a card.\nII — Scry 1.\nIII — Mill 1.";
  assert.deepEqual(textsOf(read("saga", "I, II — Hello.\nIII — Bye.", printed)), ["Hello.", "", "Bye."]);
});

test("the marks of a translated class are in no part", () => {
  const printed = CLASS.replace("Level 2\n", "Level 2\n//Level_2//\n").replace("Level 3\n", "Level 3\n//Level_3//\n");
  assert.deepEqual(textsOf(read("class", printed, printed)), textsOf(read("class", CLASS)));
});

test("ordinary cards keep a text in one piece", () => {
  assert.equal(CardParts.kindOf({ layout: "normal", type_line: "Creature — Elf" }), null);
  assert.equal(CardParts.kindOf({ layout: "split", type_line: "Instant // Instant" }), null);
  assert.equal(CardParts.kindOf({ layout: "split", type_line: "Instant // Instant", keywords: ["Fuse"] }), "fuse");
  assert.equal(CardParts.kindOf({ layout: "transform", card_faces: [{ type_line: "Enchantment — Saga" }, { type_line: "Creature — Elf" }] }, 1), null);
});
