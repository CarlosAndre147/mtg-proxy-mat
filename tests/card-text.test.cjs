const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  CardText = require("../src/core/card-text.js");

const EDGAR = {
  name: "Edgar Markov",
  about: { type: "Legendary Creature — Vampire Knight", keywords: ["Eminence", "Haste"] },
  released: "2017-08-25",
};

test("the text follows a new name every time it says the old one", () => {
  const rules = "If Edgar Markov is on the battlefield, draw.\nWhenever Edgar attacks, Edgar's owner wins.";
  assert.equal(
    CardText.follow({ ...EDGAR, rules }, "DIO, Vampire Overlord"),
    "If DIO is on the battlefield, draw.\nWhenever DIO attacks, DIO's owner wins.",
  );
  const japanese = "エドガー・マルコフが戦場にある場合\nエドガー・マルコフが攻撃するたび";
  assert.equal(
    CardText.follow({ ...EDGAR, name: "エドガー・マルコフ", rules: japanese }, "DIO"),
    "DIOが戦場にある場合\nDIOが攻撃するたび",
  );
});

test("the text follows even when the edition has another name", () => {
  const meiko = {
    name: "Chandra, Flamecaller",
    alias: "MEIKO, Explosive Entertainer",
    about: { type: "Legendary Planeswalker — Chandra", keywords: [] },
    released: "2024-01-01",
    rules: "−X: MEIKO, Explosive Entertainer deals X damage to each creature.",
  };
  assert.equal(CardText.follow(meiko, "Aurora"), "−X: Aurora deals X damage to each creature.");
});

test("a printed text without the name stays as it is", () => {
  const rules = "Flying, haste";
  assert.equal(CardText.follow({ ...EDGAR, rules }, "DIO"), null);
  assert.equal(CardText.follow({ ...EDGAR, rules: "Edgar flies." }, ""), null);
  assert.equal(CardText.follow({ ...EDGAR, rules: "Edgar flies." }, "Edgar Markov"), null);
  // "This creature" replaced the name in texts since the end of 2024.
  const now = "When this creature enters, draw a card.";
  assert.equal(CardText.follow({ ...EDGAR, rules: now }, "DIO"), now);
  assert.equal(CardText.follow({ ...EDGAR, rules: now, released: "2025-02-14" }, "DIO"), null);
  const follows = (rules, released, type = "Creature — Human") =>
    CardText.follow({ rules, name: "Edgar Markov", about: { type }, released }, "DIO") !== null;
  // Printed with the name, though the rules of today do not have it.
  assert.ok(follows("This land enters tapped.", "2024-01-12", "Land — Gate"));
  assert.ok(follows("If an effect causes you to discard this card, draw a card.", "2023-01-13"));
  assert.ok(follows("This spell can't be countered.", "2012-10-05", "Instant"));
  // Printed as they are.
  assert.ok(!follows("This spell can't be countered.", "2020-01-24", "Instant"));
  assert.ok(!follows("Cycling {2} ({2}, Discard this card: Draw a card.)", "2020-04-24"));
  assert.ok(!follows('Create a token with "When this creature dies, draw a card."', "2020-04-24", "Sorcery"));
  assert.ok(!follows("{T}, Sacrifice this artifact: Add {G}.", "2021-04-23", "Token Artifact — Treasure"));
});

test("a first name that is also a word of the rules is not a name", () => {
  const flash = {
    name: "Flash Thompson, Spider-Fan",
    about: { type: "Legendary Creature — Human", keywords: ["Flash"] },
    released: "2025-09-26",
    rules: "Flash\nWhen Flash Thompson enters, tap target creature.",
  };
  assert.equal(CardText.follow(flash, "Zé"), "Flash\nWhen Zé enters, tap target creature.");
});

test("reminders and ability words are in italics, costs and choices are not", () => {
  const italic = (text, flavor) =>
    CardText.pieces(text, flavor)
      .filter((piece) => piece.italic)
      .map((piece) => piece.text)
      .join("");
  assert.equal(italic("Eminence — Whenever you cast a spell, draw."), "Eminence");
  assert.equal(italic("Flying (It can't be blocked.)"), "(It can't be blocked.)");
  assert.equal(italic("Choose one — Draw a card."), "");
  assert.equal(italic("I don't *think* so.", true), "I don't  so.");
});

test("letters shrink a little rather than leave one word alone on the last line", () => {
  const box = {
    size: 40,
    leading: 1,
    left: 0,
    top: 0,
    right: 600,
    bottom: 400,
    measure: (part, size) => part.text.length * size * 0.5,
  };
  // 31 letters of 20 are a little wider than the box.
  const spared = CardText.fit("Exile that token at end of it a", "", box);
  assert.equal(spared.lines.length, 1);
  assert.ok(spared.size < 40 && spared.size > 40 * 0.94);
  // Here no small change helps, so the size stays.
  const kept = CardText.fit("Exile that token at end of turn, you", "", box);
  assert.equal(kept.lines.length, 2);
  assert.equal(kept.size, 40);
});

test("a long text gets smaller until it fits, around the corners it must avoid", () => {
  const box = {
    size: 40,
    leading: 1,
    left: 0,
    top: 0,
    right: 600,
    bottom: 400,
    measure: (part, size) => (part.symbol ? size * 0.8 : part.text.length * size * 0.5),
  };
  const short = CardText.fit("{T}: Add {G}.", "", box);
  assert.equal(short.size, 40);
  assert.equal(short.lines.length, 1);
  const avoid = [[400, 300, 600, 400]],
    long = CardText.fit("Draw a card. ".repeat(60), "The end.", { ...box, avoid });
  assert.ok(long.size < 40);
  assert.ok(long.top + long.height <= 401);
  assert.ok(long.rule > 0);
  for (const line of long.lines)
    if (line.y + long.pitch > 300) assert.ok(line.width <= 400, String(line.width));
});
