const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  C = require("../src/core/core.js"),
  P = require("../src/core/precon-index.js");
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const index = read("data/precons-index.json");
const references = index.decks.map((d) => ({
  ...d,
  ...read(`data/precons/${d.fileName}.json`),
}));
const signatures = P.decode(read("data/precons-signatures.json"));

test("shipped catalog identifies the original Endless Punishment arts", () => {
  const reference = references.find(
    (d) => d.fileName === "EndlessPunishment_DSC",
  );
  assert.equal(
    reference.cards.reduce((n, c) => n + c.qty, 0),
    100,
  );
  assert.deepEqual(
    reference.cards
      .filter((c) => c.name === "Mountain")
      .map((c) => [c.qty, c.set, c.cn]),
    [
      [4, "dsk", "283"],
      [4, "dsk", "284"],
    ],
  );
  assert.equal(C.matchPrecons(reference.cards, references).exact.length, 1);
});

test("index, signatures and files describe the same precons", () => {
  assert.equal(signatures.length, references.length);
  assert.equal(
    fs.readdirSync("data/precons").length,
    references.length,
  );
  for (const [i, d] of references.entries())
    assert.equal(
      index.decks[i].count,
      d.cards.reduce((n, c) => n + c.qty, 0),
      d.fileName,
    );
});

// Matching through the signatures has to give the same result as the whole catalog.
function variants(deck, seed) {
  let state = seed + 1;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const drop = (share) => deck.cards.filter(() => random() >= share);
  const basics = Array.from({ length: 30 }, (_, i) => ({
    name: `Filler ${i}`,
    qty: 1,
    section: "mainboard",
  }));
  return [
    deck.cards,
    drop(0.1),
    drop(0.35),
    drop(0.5),
    [...drop(0.05), ...basics],
    deck.cards.filter((c) => c.section !== "sideboard"),
    [
      ...deck.cards,
      { name: "Sol Ring", qty: 1, section: "sideboard" },
      { name: "Forest", qty: 9, section: "maybeboard" },
    ],
    drop(0.2).map((c) => ({
      ...c,
      name: c.name.toUpperCase(),
      qty: c.qty + (random() < 0.2 ? 1 : 0),
    })),
  ];
}

test("signature matching recognizes the same precons as the whole catalog", () => {
  let queries = 0,
    recognized = 0,
    loaded = 0;
  const summary = (result) => ({
    exact: result.exact.map((c) => c.reference.fileName),
    candidates: result.candidates.map((c) => [
      c.reference.fileName,
      c.score,
      c.differences,
    ]),
  });
  for (let i = 0; i < references.length; i += 61) {
    for (const entries of variants(references[i], i)) {
      const wanted = P.candidates(entries, signatures, index.decks);
      const got = C.matchPrecons(
        entries,
        wanted.map((k) => references[k]),
      );
      assert.deepEqual(
        summary(got),
        summary(C.matchPrecons(entries, references)),
        references[i].fileName,
      );
      queries++;
      recognized += got.candidates.length ? 1 : 0;
      loaded += wanted.length;
    }
  }
  assert.ok(queries >= 200 && recognized > queries / 2);
  assert.ok(loaded / queries < 8, `downloads ${loaded / queries} files`);
});
