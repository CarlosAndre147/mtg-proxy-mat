const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { slimLead, goTogether, judge } = require("../server/deck-leads.cjs");

const card = (name, type_line, oracle_text = "") => slimLead({ name, type_line, oracle_text });
const creature = (name, text) => card(name, "Legendary Creature — Human", text);

test("who can lead together", () => {
  const pairs = [
    [
      creature("Tymna the Weaver", "Lifelink\nPartner (You can have two commanders if both have partner.)"),
      creature("Thrasios, Triton Hero", "{4}: Scry 1.\nPartner (You can have two commanders if both have partner.)"),
    ],
    [
      creature("Pir, Imaginative Rascal", "Partner with Toothy, Imaginary Friend (When this creature enters…)"),
      creature("Toothy, Imaginary Friend", "Partner with Pir, Imaginative Rascal (When…)"),
    ],
    [
      creature("Will the Wise", "Friends forever (You can have two commanders if both have friends forever.)"),
      creature("Mike, the Dungeon Master", "Friends forever (You…)"),
    ],
    [
      creature("Karlach, Fury of Avernus", "Choose a Background (You can…)"),
      card("Guild Artisan", "Legendary Enchantment — Background"),
    ],
    [
      creature("Rose Tyler", "Doctor's companion (You can…)"),
      card("The Tenth Doctor", "Legendary Creature — Time Lord Doctor"),
    ],
    [
      creature("Leonardo", "Partner—Character select (You can…)"),
      creature("Raphael", "Partner—Character select (You can…)"),
    ],
  ];
  for (const [a, b] of pairs) {
    assert.ok(goTogether(a, b) && goTogether(b, a), a.key);
    assert.ok(a.leads && b.leads);
  }
  for (const [i, [a]] of pairs.entries())
    for (const [j, [, b]] of pairs.entries()) if (i !== j) assert.ok(!goTogether(a, b), `${a.key} and ${b.key}`);
});

test("half a deck tagged as commander says nothing, so the picture does", () => {
  const karlach = creature("Karlach, Fury of Avernus", "Choose a Background (You can…)"),
    prime = slimLead({
      name: "Optimus Prime, Hero // Optimus Prime, Autobot Leader",
      type_line: "Legendary Artifact Creature — Robot // Legendary Artifact — Vehicle",
      card_faces: [{ oracle_text: "Trample" }, { oracle_text: "Living metal" }],
    });
  const kept = {
    categories: [{ name: "Commander", isPremier: true }],
    cards: ["Karlach, Fury of Avernus", "Sol Ring", "Island", "Counterspell"].map((name) => ({
      categories: ["Creature", "Commander"],
      card: { oracleCard: { name } },
    })),
  };
  assert.equal(prime.key, "optimus prime, hero");
  assert.equal(judge([karlach], { auto: prime, kept }).fits, false);
  assert.equal(judge([prime], { auto: prime, kept }).fits, true);
});

test("with two commanders asked for, the picture has to be one of them", () => {
  const a = creature("Tymna the Weaver", "Partner (You…)"),
    b = creature("Thrasios, Triton Hero", "Partner (You…)"),
    other = creature("Kraum, Ludevic's Opus", "Partner (You…)");
  assert.equal(judge([a, b], { auto: b }).fits, true);
  assert.equal(judge([a, b], { auto: other }).fits, false);
  assert.equal(judge([a], { auto: other }).fits, true, "she may be the other one");
  // With no picture of the author's, both are the same card.
  assert.equal(judge([a], { auto: other, chosen: other }).fits, true);
  assert.equal(judge([a], { auto: other, chosen: b }).fits, false);
});
