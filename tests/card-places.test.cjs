const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  CardPlaces = require("../src/core/card-places.js"),
  CustomArt = require("../src/core/custom-art.js"),
  WalkerScan = require("../src/core/walker-scan.js"),
  TextScan = require("../src/core/text-scan.js");

const card = (own) => ({
  layout: "normal",
  frame: "2015",
  border_color: "black",
  released_at: "2024-01-01",
  type_line: "Creature — Elf",
  oracle_text: "Flying",
  set: "tst",
  collector_number: "1",
  ...own,
});
const viewsOf = (one, texts, side = 0, printed) => CardPlaces.viewsOf(one, one, side, texts, printed);
const boxesOf = (views) => views.flatMap((view) => view.parts.filter((part) => part.kind === "box")),
  barsOf = (views) => views.flatMap((view) => view.parts.filter((part) => part.kind === "bar"));

test("a saga is told apart in how it works, its chapters and the creature under them", () => {
  const text = "(As this Saga enters…)\nI, II — Draw a card.\nIII — Choose one —\n• Scry 1.\n• Mill 1.";
  const pieces = CardPlaces.sagaPieces(text);
  assert.equal(pieces.before.length, 1);
  assert.deepEqual(
    pieces.chapters.map((piece) => piece.text),
    ["Draw a card.", "Choose one —\n• Scry 1.\n• Mill 1."],
  );
  assert.equal(CardPlaces.sagaPieces(text + "\nFlying").after.length, 1);
  // A line the person added has no box of its own on a card without one.
  const added = CardPlaces.sagaPieces("I — Draw.\nFlying", "I — Draw.");
  assert.equal(added.after.length, 0);
  assert.equal(added.chapters[0].text, "Draw.\nFlying");
});

test("levels, charges and prototypes leave out what is a picture on the card", () => {
  assert.deepEqual(CardPlaces.classPieces("(Gain.)\n{1}{G}: Level 2\nTrample"), [
    { text: "(Gain.)" },
    { text: "{1}{G}:", end: "Level 2" },
    { text: "Trample" },
  ]);
  assert.deepEqual(
    CardPlaces.levelPieces("Level up {1}\nLEVEL 1-2\n2/2\nFlying\nLEVEL 3+\n3/3\nFlying\nHaste").map((p) => p.text),
    ["Level up {1}", "Flying", "Flying\nHaste"],
  );
  assert.deepEqual(CardPlaces.stationPieces("Station\n12+ | Flying"), [
    { text: "Station", beside: false },
    { text: "Flying", beside: true },
  ]);
  const { first, rest } = CardPlaces.prototypePieces("Prototype {2}{G} — 1/3 (You may…)\nTrample");
  assert.equal(first[0].text, "Prototype (You may…)");
  assert.equal(rest.length, 1);
});

test("both halves of a card have their own words", () => {
  const half = (name) => ({ name, type_line: "Instant", oracle_text: "Draw a card." }),
    split = card({ layout: "split", type_line: "Instant // Instant", card_faces: [half("Fire"), half("Ice")] }),
    views = viewsOf(split, ["Draw a card.", "Scry 1."]);
  assert.equal(views[0].turn, 90);
  assert.deepEqual(barsOf(views).filter((bar) => bar.what === "name").map((bar) => bar.face), [0, 1]);
  assert.deepEqual(CardPlaces.facesOn(split, 0), [0, 1]);
  assert.deepEqual(CardPlaces.facesOn(card({ layout: "transform", card_faces: [{}, {}] }), 1), [1]);
  // The second half of an aftermath card is turned the other way.
  const after = viewsOf({ ...split, keywords: ["Aftermath"] }, ["Draw a card.", "Scry 1."]);
  assert.deepEqual(after.map((view) => view.turn), [0, 270]);
});

test("the line two rooms share stays in its own strip wherever it is written", () => {
  const text = "Draw a card.\n(You may cast either half.)",
    room = card({
      layout: "split",
      type_line: "Enchantment — Room // Enchantment — Room",
      card_faces: [{ type_line: "Enchantment — Room" }, { type_line: "Enchantment — Room" }],
    }),
    shared = (texts) => boxesOf(viewsOf(room, texts)).find((box) => box.centered).pieces[0].text;
  assert.equal(shared([text, text]), "(You may cast either half.)");
  assert.equal(shared([text + "\nScry 1.", text]), "(You may cast either half.)");
});

test("cards drawn in a way that is not known are left alone", () => {
  assert.equal(viewsOf(card({ type_line: "Dungeon", layout: "normal" }), [""]), null);
  assert.equal(viewsOf(card({ layout: "planar", type_line: "Plane — Ravnica" }), [""]), null);
  assert.equal(viewsOf(card({ layout: "host" }), [""]), null);
});

test("each kind says which texts can be written", () => {
  const fields = (one, texts) => CardPlaces.fieldsOf(one, one, 0, texts);
  assert.deepEqual(fields(card(), ["Flying"]), [{ text: true, flavor: true }]);
  assert.deepEqual(fields(card({ type_line: "Basic Land — Forest" }), [""]), [{ text: false, flavor: false }]);
  assert.deepEqual(fields(card({ layout: "class", type_line: "Enchantment — Class" }), ["a\n{G}: Level 2\nb"]), [
    { text: true, flavor: false },
  ]);
  assert.equal(fields(card({ layout: "planar" }), [""]), null);
  const comic = { layout: "saga", type_line: "Enchantment — Saga", border_color: "borderless", frame_effects: ["showcase"] };
  assert.deepEqual(fields(card(comic), ["I — Draw."]), [{ text: false, flavor: false }]);
});

test("the picture goes beside the text of sagas and classes", () => {
  const saga = card({ layout: "saga", type_line: "Enchantment — Saga", oracle_text: "I — Draw." }),
    [left, , , bottom] = CustomArt.frameOf(saga).art;
  assert.ok(left > 0.49 && bottom > 0.8);
  assert.equal(CustomArt.boxOf(saga), null);
  assert.ok(CustomArt.frameOf(card({ layout: "class", type_line: "Enchantment — Class" })).art[2] < 0.51);
  assert.equal(CustomArt.frameOf(card({ layout: "split", type_line: "Instant // Instant" })), null);
  assert.ok(CustomArt.frameOf(card({ layout: "split", keywords: ["Aftermath"] })).art[3] < 0.35);
  // Where the text hangs over a picture that is not known, only the words change.
  assert.equal(CustomArt.frameOf({ ...saga, power: "3", oracle_text: "I — Draw.\nFlying" }), null);
  assert.equal(CustomArt.frameOf({ ...saga, frame: "2003" }), null);
  // Nothing but its set tells a Kaladesh Invention from any other card.
  assert.equal(CustomArt.frameOf(card({ set: "mps" })), null);
});

test("the other half of a card is kept only with something on it", () => {
  const side = (own) => ({ photo: "", fit: "art", name: "", ...own });
  assert.deepEqual(CustomArt.clean([side({ second: { name: " Rio  Manso " } })])[0].second, { name: "Rio Manso" });
  assert.ok(!("second" in CustomArt.clean([side({ name: "A", second: { name: "" } })])[0]));
  assert.equal(CustomArt.clean([side({ second: { name: "" } })]), undefined);
  assert.equal(CustomArt.clean([side({ second: "x" })]), undefined);
});

test("the abilities of a planeswalker go with their costs", () => {
  assert.deepEqual(WalkerScan.groupsOf("Flying\n+1: Draw a card.\n−3: Choose one —\n• Scry 1."), [
    { cost: "", text: "Flying" },
    { cost: "+1", text: "Draw a card." },
    { cost: "−3", text: "Choose one —\n• Scry 1." },
  ]);
  // Machine translation runs them together.
  assert.equal(WalkerScan.groupsOf("+1: Compre um card. −2: Descarte um card.").length, 2);
});

test("printed paragraphs are told apart by the wider gaps", () => {
  const W = 20,
    lines = [2, 8, 14, 26, 32],
    H = 44,
    mask = new Uint8Array(W * H);
  for (const top of lines)
    for (let y = top; y < top + 4; y++) mask.fill(1, y * W + 2, y * W + 15);
  const found = { mask, small: { W, H } };
  assert.deepEqual(TextScan.paragraphs(found, 2), [
    [4, 34],
    [52, 70],
  ]);
  assert.equal(TextScan.paragraphs(found, 6), null);
});

test("a short line by itself is a paragraph, and a scrap of the frame is not", () => {
  const W = 20,
    H = 90,
    mask = new Uint8Array(W * H),
    row = (top, tall) => {
      for (let y = top; y < top + tall; y++) mask.fill(1, y * W + 2, y * W + 15);
    };
  // Three lines that touch, a scrap between two paragraphs, a heading and one more.
  row(2, 30);
  row(38, 2);
  row(46, 9);
  row(64, 22);
  assert.deepEqual(TextScan.paragraphs({ mask, small: { W, H }, pitch: 24 }, 3), [
    [4, 62],
    [92, 108],
    [128, 170],
  ]);
});

test("the pages of an adventure follow the book it is drawn on", () => {
  const book = (set, effects = []) => ({
    layout: "adventure",
    frame: "2015",
    set,
    collector_number: "1",
    frame_effects: effects,
    card_faces: [
      { name: "One", type_line: "Artifact", oracle_text: "Draw a card." },
      { name: "Two", type_line: "Sorcery — Adventure", oracle_text: "Draw a card." },
    ],
  });
  const partsOf = (card) => CardPlaces.viewsOf(card, card, 0, ["Draw a card.", "Draw a card."])[0].parts;
  const boxes = (card) => partsOf(card).filter((part) => part.kind === "box");
  const [left, right] = boxes(book("woe"));
  assert.ok(left.area[2] < right.area[0], "the pages do not overlap");
  assert.ok(right.fold > 0, "the shade of the fold stays");
  // Vines around the storybook, and a wider page on the scales.
  assert.ok(boxes(book("eld", ["showcase"]))[0].area[3] < left.area[3]);
  assert.ok(boxes(book("hob", ["showcase"]))[1].area[2] > right.area[2]);
  // Without a strength nothing takes the corner.
  assert.ok(right.avoid.every((corner) => corner[2] < 1));
  assert.equal(partsOf(book("eld", ["showcase"])).find((part) => part.what === "type").center, 0.505);
});

test("two adventures back to back stay as printed", () => {
  const face = { name: "One", layout: "adventure", type_line: "Creature — Dragon", oracle_text: "Flying" };
  const card = { layout: "reversible_card", frame: "2015", set: "tdm", collector_number: "381", card_faces: [face, face] };
  assert.equal(CardPlaces.viewsOf(card, card, 0, ["Flying", "Flying"]), null);
  const plain = { ...card, card_faces: [face, face].map((side) => ({ ...side, layout: "normal" })) };
  assert.ok(CardPlaces.viewsOf(plain, plain, 0, ["Flying", "Flying"]));
});
