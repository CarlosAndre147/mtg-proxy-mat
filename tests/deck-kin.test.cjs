"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { profile, signatures, rank, amongPrecons } = require("../server/deck-kin.cjs");

const card = (name, roles, rank = 1500, extra = {}) => ({ name, roles, rank, land: false, lead: false, ...extra });
const staples = Array.from({ length: 20 }, (_, i) =>
  card(`Staple ${i}`, [["mana rock", "tutor-card", "counterspell", "pure draw", "evasion"][i % 5]], 5 + i),
);
const outlets = Array.from({ length: 6 }, (_, i) => card(`Outlet ${i}`, ["sacrifice outlet-land"], 2000 + i));

test("the plan is what this deck does more than others, not what every deck does", () => {
  const own = profile([...staples, ...outlets, card("Forest", [], 1, { land: true }), card("Pet", ["draw engine"])]);
  assert.equal(Object.keys(own.roles)[0], "sacrifice outlet-land");
  assert.match(Object.keys(own.cards)[0], /^Outlet/);
  assert.ok(!own.cards.Forest);
  assert.ok((own.cards["Staple 0"] || 0) < 0.1);
});

test("what is searched for serves the plan, is played by enough people and is no commander nor land", () => {
  const deck = [
    ...staples,
    ...outlets,
    card("Unknown Outlet", ["sacrifice outlet-land"], 25000),
    card("Leader", ["sacrifice outlet-land"], 900, { lead: true }),
    card("Land Outlet", ["sacrifice outlet-land"], 900, { land: true }),
  ];
  const chosen = signatures(deck, profile(deck), 3);
  assert.equal(chosen.length, 3);
  for (const name of chosen) assert.match(name, /^Outlet \d$/);
});

const item = (id, extra = {}) => ({
  id,
  name: `Deck ${id}`,
  by: `person ${id}`,
  colors: "bg",
  bracket: 3,
  views: 100,
  tags: [],
  art: `art ${id}`,
  ...extra,
});
const deck = {
  id: 1,
  name: "Mine",
  by: "me",
  colors: "bg",
  bracket: 3,
  tags: [33],
  art: "leader",
  kin: { roles: { a: 1 }, cards: { X: 1, Y: 0.8, Z: 0.5 }, lead: "Leader" },
};
const ids = (chosen) => chosen.map((entry) => entry.item.id);

test("a deck that plays several of the cards comes before one that plays one", () => {
  const both = item(2),
    chosen = rank(deck, [
      { why: { card: "X", weight: 1 }, items: [item(3), both] },
      { why: { card: "Y", weight: 1 }, items: [item(4), both] },
    ]);
  assert.equal(chosen[0].item.id, 2);
  assert.deepEqual(chosen[0].cards, ["X", "Y"]);
});

test("neither the deck itself, nor its copy, nor two of the same person", () => {
  const chosen = rank(
    deck,
    [
      {
        why: { card: "X", weight: 1 },
        items: [item(1), item(2), item(3, { by: "me" }), item(4, { by: "ana" }), item(5, { by: "ana" })],
      },
    ],
    { profileOf: (id) => (id === 2 ? { roles: { a: 1 }, cards: { X: 1, Y: 0.8, Z: 0.5 }, lead: "Leader" } : null) },
  );
  assert.deepEqual(ids(chosen), [4]);
});

test("other commanders have a place even when those of the same one are more alike", () => {
  const same = Array.from({ length: 10 }, (_, i) => item(10 + i, { tags: [33], art: "leader" })),
    others = Array.from({ length: 10 }, (_, i) => item(30 + i));
  const chosen = rank(
    deck,
    [
      { why: { commander: true }, items: same },
      { why: { card: "X", weight: 0.5 }, items: [...others, item(50, { art: "leader" })] },
    ],
    { limit: 8 },
  );
  const alike = chosen.filter((entry) => entry.commander).length;
  assert.equal(chosen.length, 8);
  assert.ok(alike >= 3 && alike <= 6, String(alike));
  assert.equal(chosen[0].commander, true);
});

test("the cards of a deck already opened change its place", () => {
  const lists = [{ why: { card: "X", weight: 1 }, items: [item(2), item(3)] }];
  const known = { roles: { a: 1 }, cards: { X: 1, Y: 0.4, W: 0.5 }, lead: "Other" };
  assert.deepEqual(ids(rank(deck, lists, { profileOf: (id) => (id === 3 ? known : null) })), [3, 2]);
});

test("precons with the same uncommon cards are the most alike, one for each commander", () => {
  const precon = (key, cards, extra = {}) => ({
    key,
    code: key,
    lead: `Leader ${key}`,
    colors: "BG",
    themes: ["tokens"],
    tribe: "",
    cards: ["Sol Ring", ...cards],
    ...extra,
  });
  const mine = precon("A", ["Rare 1", "Rare 2"]),
    all = [
      mine,
      precon("B", ["Rare 3"]),
      precon("C", ["Rare 1", "Rare 2"]),
      precon("D", ["Rare 1"], { lead: "Leader C" }),
      precon("E", ["Rare 1"], { code: "A" }),
    ];
  assert.deepEqual(
    amongPrecons(all)(mine).map((p) => p.key),
    ["C", "B"],
  );
});
