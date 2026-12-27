const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  CardSuggestions = require("../src/core/card-suggestions.js");

const row = (name, english = name) => ({ key: english.toLowerCase(), name, english });
const names = (rows) => rows.map((one) => one.name);

test("names are matched without accents, capitals or apostrophes", () => {
  assert.equal(CardSuggestions.closeness("Solução", "solucao"), 0);
  assert.equal(CardSuggestions.closeness("Urza's Saga", "urzas"), 1);
  assert.equal(CardSuggestions.closeness("Garrafa de Elkin", "ELKIN"), 2);
  assert.equal(CardSuggestions.closeness("Bottle Gnomes", "golem"), 3);
});

test("the name itself comes first, then the ones that start with the text", () => {
  const rows = [row("Elkin Bottle"), row("Bottled Cloister"), row("Bottle"), row("Bottle Gnomes")];
  assert.deepEqual(names(CardSuggestions.order(rows, "bottle")), [
    "Bottle",
    "Bottled Cloister",
    "Bottle Gnomes",
    "Elkin Bottle",
  ]);
});

test("the other language only adds rows below what was shown", () => {
  const english = [row("Bottle Gnomes"), row("Elkin Bottle")],
    localized = [row("Gnomos de Garrafa", "Bottle Gnomes"), row("Bottlefly", "Other")];
  const before = CardSuggestions.merge(english, [], "bottle", 30),
    after = CardSuggestions.merge(english, localized, "bottle", 30);
  assert.deepEqual(after.slice(0, before.length), before);
  assert.deepEqual(names(after), ["Bottle Gnomes", "Elkin Bottle", "Bottlefly"]);
});

test("a guess at a typo is shown only when nothing has the text", () => {
  const guess = [row("Samurai of the Pale Curtain")];
  assert.deepEqual(names(CardSuggestions.merge(guess, [], "raio", 30)), names(guess));
  assert.deepEqual(
    names(CardSuggestions.merge(guess, [row("Raio", "Lightning Bolt")], "raio", 30)),
    ["Raio"],
  );
});

test("a row tells of the side it shows", () => {
  const scan = (name) => ({ small: `${name}.jpg` });
  assert.deepEqual(
    CardSuggestions.facts({
      image_status: "highres_scan",
      type_line: "Creature — Human Wizard // Creature — Human Insect",
      card_faces: [
        { mana_cost: "{U}", type_line: "Creature — Human Wizard", image_uris: scan("front") },
        { mana_cost: "", type_line: "Creature — Human Insect", image_uris: scan("back") },
      ],
    }),
    { type: "Creature — Human Wizard", cost: "{U}", image: "front.jpg" },
  );
  assert.deepEqual(
    CardSuggestions.facts({
      image_status: "placeholder",
      mana_cost: "{1}{R} // {1}{U}",
      type_line: "Instant // Instant",
      image_uris: scan("none"),
      card_faces: [{}, {}],
    }),
    { type: "Instant", cost: "{1}{R} // {1}{U}", image: "" },
  );
});

test("tokens of the same name differ by size, colors and rules", () => {
  const token = (more) =>
    CardSuggestions.facts(
      { image_status: "lowres", image_uris: {}, type_line: "Token Creature — Soldier", ...more },
      { token: true },
    );
  assert.deepEqual(
    token({
      power: "1",
      toughness: "1",
      colors: ["W"],
      oracle_text: "Lifelink (Damage dealt also gains life.)\nHaste",
    }),
    {
      type: "Creature — Soldier",
      cost: "",
      image: "",
      stats: "1/1",
      colors: ["W"],
      rules: "Lifelink Haste",
    },
  );
  assert.deepEqual(token({ power: "*", toughness: "*", colors: [] }).colors, ["C"]);
  const treasure = token({ type_line: "Token Artifact — Treasure", colors: [] });
  assert.equal(treasure.stats, "");
  assert.deepEqual(treasure.colors, []);
  assert.equal(token({ type_line: "Card" }).type, "");
});
