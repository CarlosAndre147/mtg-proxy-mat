"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const DeckMath = require("../src/core/deck-math.js"),
  CardFacts = require("../src/core/card-facts.js");

const card = (name, type_line, mana_cost, cmc, extra = {}) => ({
  id: name, oracle_id: name, name, type_line, mana_cost, cmc, layout: "normal", rarity: "common", oracle_text: "",
  colors: [...new Set(mana_cost.replace(/[^WUBRG]/g, ""))], color_identity: [...new Set(mana_cost.replace(/[^WUBRG]/g, ""))],
  legalities: { modern: "legal", vintage: "legal", commander: "legal" }, prices: { usd: "1.50" }, ...extra,
});
const entry = (qty, data, section = "mainboard", tags = []) => {
  const fact = CardFacts.of(data);
  return { name: data.name, qty, section, tags, type: DeckMath.typeOf(fact.type), cost: fact.cost, value: fact.value, colors: fact.colors, fact };
};
const bear = card("Bear", "Creature — Bear", "{1}{G}", 2),
  hybrid = card("Guildmage", "Creature — Elf Wizard", "{G/U}{G/U}", 2),
  bolt = card("Bolt", "Instant", "{R}", 1),
  giant = card("Giant", "Artifact Creature — Giant", "{9}", 9),
  rock = card("Rock", "Artifact", "{2}", 2, { produced_mana: ["C"] }),
  forest = card("Forest", "Basic Land — Forest", "", 0, { produced_mana: ["G"], color_identity: ["G"] }),
  dual = card("Dual", "Land", "", 0, { produced_mana: ["G", "R"], color_identity: ["G", "R"] });
const deck = [entry(4, bear), entry(2, hybrid), entry(3, bolt), entry(1, giant), entry(1, rock), entry(9, forest), entry(2, dual)];

test("creatures are apart from the rest in the curve, and lands are out of it", () => {
  const curve = DeckMath.curve(deck);
  assert.deepEqual(curve[1], { creatures: 0, others: 3 });
  assert.deepEqual(curve[2], { creatures: 6, others: 1 });
  assert.deepEqual(curve[7], { creatures: 1, others: 0 });
  assert.equal(curve[0].creatures + curve[0].others, 0);
  const { spells, all } = DeckMath.averages(deck);
  assert.equal(spells, (4 * 2 + 2 * 2 + 3 + 9 + 2) / 11);
  assert.equal(all, 26 / 22);
});

test("the mana a deck asks for and the mana it makes", () => {
  const rows = Object.fromEntries(DeckMath.manaOf(deck).map((row) => [row.color, row]));
  assert.deepEqual(Object.keys(rows), ["u", "r", "g"]);
  assert.equal(rows.g.symbols, 4 + 4);
  assert.equal(rows.g.cards, 6);
  assert.equal(rows.u.symbols, 4);
  assert.equal(rows.g.sources, 11);
  assert.equal(rows.r.sources, 2);
  assert.equal(rows.u.sources, 0);
  assert.ok(Math.abs(rows.u.asked + rows.r.asked + rows.g.asked - 1) < 1e-9);
  assert.deepEqual(DeckMath.symbolsOf("{X}{2/W}{B/P}{C}"), { w: 1, b: 1, c: 1 });
});

test("the chance of a draw is the hypergeometric one", () => {
  // Against the hands counted one by one, with whole numbers.
  const choose = (n, k) => {
    let ways = 1n;
    for (let i = 1; i <= k; i++) ways = (ways * BigInt(n - i + 1)) / BigInt(i);
    return n < k ? 0n : ways;
  };
  const counted = (wanted, { size, hits, seen }) => {
    let good = 0n;
    for (let k = wanted; k <= Math.min(hits, seen); k++) good += choose(hits, k) * choose(size - hits, seen - k);
    return Number((good * 10n ** 12n) / choose(size, seen)) / 1e12;
  };
  for (const [wanted, of] of [
    [1, { size: 60, hits: 24, seen: 7 }],
    [1, { size: 99, hits: 1, seen: 7 }],
    [3, { size: 40, hits: 17, seen: 9 }],
    [3, { size: 99, hits: 37, seen: 11 }],
    [2, { size: 40, hits: 36, seen: 7 }],
  ])
    assert.ok(Math.abs(DeckMath.atLeast(wanted, of) - counted(wanted, of)) < 1e-9, JSON.stringify(of));
  assert.equal(DeckMath.atLeast(0, { size: 60, hits: 0, seen: 7 }), 1);
  assert.equal(DeckMath.atLeast(2, { size: 60, hits: 1, seen: 7 }), 0);
  assert.equal(DeckMath.atLeast(1, { size: 20, hits: 20, seen: 7 }), 1);
  assert.equal(DeckMath.atLeast(1, { size: 6, hits: 1, seen: 9 }), 1);
  assert.equal(DeckMath.seenBy(1, true), 7);
  assert.equal(DeckMath.seenBy(3, false), 10);
});

test("a shuffled deck has every copy", () => {
  const cards = DeckMath.shuffled(deck, () => 0.3);
  assert.equal(cards.length, 22);
  assert.equal(cards.filter((one) => one.name === "Forest").length, 9);
});

test("what each group has, and what fits in none comes last", () => {
  const keys = (by, order = "cost") => DeckMath.group(deck, by, order).map((one) => one.key);
  assert.deepEqual(keys("type"), ["Creature", "Artifact", "Instant", "Land"]);
  assert.deepEqual(keys("cost"), ["1", "2", "7", "Land"]);
  assert.deepEqual(keys("color"), ["r", "g", "multi", "c", "Land"]);
  const tagged = [entry(1, bear, "mainboard", ["Ramp"]), entry(1, bolt, "mainboard", ["Burn"]), entry(1, rock)];
  assert.deepEqual(DeckMath.group(tagged, "tag", "name").map((one) => one.key), ["Burn", "Ramp", ""]);
  assert.deepEqual(DeckMath.group(deck, "type", "name")[0].entries.map((one) => one.name), ["Bear", "Giant", "Guildmage"]);
});

test("filters add up, and the search reads the rules too", () => {
  const reader = entry(1, card("Séance", "Enchantment", "{2}{W}", 3, { oracle_text: "Exile target creature." }));
  const names = (filters) => DeckMath.pick([...deck, reader], filters).map((one) => one.name);
  assert.deepEqual(names({ text: "seance" }), ["Séance"]);
  assert.deepEqual(names({ text: "target exile" }), ["Séance"]);
  assert.deepEqual(names({ type: "Creature", cost: 2 }), ["Bear", "Guildmage"]);
  assert.deepEqual(names({ makes: "r" }), ["Dual"]);
  assert.deepEqual(names({ asks: "u" }), ["Guildmage"]);
  assert.equal(names({}).length, 8);
});

test("the formats a deck can be played in", () => {
  const fill = (n) => entry(n, forest),
    states = (entries) => Object.fromEntries(DeckMath.formats(entries).map((one) => [one.format, one]));
  const sixty = states([entry(4, bear), entry(5, bolt), fill(51)]);
  assert.deepEqual(sixty.modern.out, ["Bolt"]);
  assert.deepEqual(sixty.standard.out, ["Bear", "Bolt", "Forest"]);
  assert.equal("commander" in sixty, false);
  const lead = card("Leader", "Legendary Creature — Elf", "{G}", 1);
  const hundred = states([entry(1, lead, "commander"), entry(1, bear), entry(2, giant), entry(1, dual), fill(95)]);
  assert.deepEqual(hundred.commander.out, ["Giant", "Dual"]);
  assert.equal(hundred.commander.sized, true);
  assert.deepEqual(DeckMath.formats([entry(4, bear), fill(16)]), [], "twenty cards are not a deck of any format");
  assert.deepEqual(DeckMath.formats([{ ...entry(60, forest), fact: null }]), []);
});

test("piles fill the row, keep the order and never mix groups", () => {
  for (const [sizes, across] of [[[15, 22, 10, 5, 17, 14], 10], [[30, 12, 6, 8, 5, 24], 2], [[30, 12, 6, 8, 5, 24], 7], [[1, 2, 1], 9], [[40], 3], [[5, 5, 5, 5, 5, 5, 5, 5], 5]]) {
    const rows = DeckMath.piles(sizes, across);
    assert.deepEqual(rows.flat().map((one) => one.index), sizes.map((_, i) => i));
    for (const row of rows) {
      const used = row.reduce((n, one) => n + one.columns.length, 0);
      assert.ok(used <= across);
      for (const { index, columns } of row) {
        assert.equal(columns.reduce((a, b) => a + b, 0), sizes[index]);
        assert.ok(Math.max(...columns) - Math.min(...columns) <= 1, "the columns of a group are even");
      }
      if (used < across) assert.ok(row.every(({ index, columns }) => columns.length === sizes[index]), "nothing left to spread");
    }
  }
  assert.deepEqual(DeckMath.piles([], 4), []);
});

test("both faces, the marks and the price of a card", () => {
  const fact = CardFacts.of({
    id: "a", oracle_id: "o", name: "Day // Night", layout: "transform", cmc: 3, rarity: "rare", set: "isd", prices: { usd: null, usd_foil: "12.34" },
    card_faces: [
      { name: "Day", type_line: "Creature — Human", mana_cost: "{2}{G}", oracle_text: "a", power: "2", toughness: "2", colors: ["G"] },
      { name: "Night", type_line: "Creature — Werewolf", oracle_text: "b", power: "4", toughness: "4" },
    ],
    all_parts: [{ component: "token", id: "t", type_line: "Token Creature — Wolf" }, { component: "combo_piece", id: "x", type_line: "Instant" }],
  });
  assert.equal(fact.cost, "{2}{G}");
  assert.equal(fact.colors, "g");
  assert.equal(fact.back, true);
  assert.deepEqual(fact.faces.map((face) => face.power), ["2", "4"]);
  assert.deepEqual(fact.tokens, ["t"]);
  assert.equal(fact.usd, 1234);
  assert.equal(fact.eur, null);
  assert.equal(CardFacts.of({ ...bear, legalities: undefined, prices: undefined }, { usd: 5, legal: "x" }).usd, 5);
});

test("plain cards are grouped and put in order with nothing else known of them", () => {
  const plain = (name, typeLine, value, colors, more = {}) => ({ name, typeLine, value, colors, qty: 1, section: "mainboard", ...more });
  const cards = [
    plain("Lead", "Legendary Creature — Elf", 3, "g", { section: "commander", rarity: "mythic", price: 900 }),
    plain("Forest", "Basic Land — Forest", 0, "", { qty: 9 }),
    plain("Bolt", "Instant", 1, "r", { rarity: "common", price: 100 }),
    plain("Bear", "Creature — Bear", 2, "g", { rarity: "rare", price: 300, qty: 2 }),
    plain("Charm", "Instant", 2, "gr"),
  ];
  const names = (groups) => groups.map(({ key, entries }) => `${key}: ${entries.map((one) => one.name).join(" ")}`);
  assert.deepEqual(names(DeckMath.arrange(cards)), ["commander: Lead", "Creature: Bear", "Instant: Bolt Charm", "Land: Forest"]);
  assert.deepEqual(
    DeckMath.arrange(cards).map((one) => one.by),
    ["commander", "type", "type", "type"],
  );
  assert.deepEqual(names(DeckMath.arrange(cards, { by: "color", leaders: false })), ["r: Bolt", "g: Bear", "multi: Charm", "Land: Forest"]);
  assert.deepEqual(names(DeckMath.arrange(cards, { by: "rarity", sort: "name", leaders: false })), ["rare: Bear", "common: Bolt", ": Charm Forest"]);
  const order = (sort) => DeckMath.group(cards, "tag", sort)[0].entries.map((one) => one.name).join(" ");
  assert.equal(order("cost"), "Forest Bolt Bear Charm Lead");
  assert.equal(order("type"), "Bear Lead Bolt Charm Forest");
  assert.equal(order("price"), "Lead Bear Bolt Charm Forest");
  assert.equal(order("quantity"), "Forest Bear Bolt Charm Lead");
  assert.equal(order("rarity"), "Lead Bear Bolt Forest Charm");
  assert.equal(order("color"), "Bolt Bear Lead Charm Forest");
});
