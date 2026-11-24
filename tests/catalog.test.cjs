const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  { gunzipSync } = require("node:zlib"),
  C = require("../core.js");
test("shipped compact catalog decodes and identifies the original Endless Punishment arts", () => {
  const pack = JSON.parse(fs.readFileSync("data/precons.pack.json"));
  const catalog = JSON.parse(gunzipSync(Buffer.from(pack.data, "base64")));
  const reference = catalog.decks.find(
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
  assert.equal(C.matchPrecons(reference.cards, catalog.decks).exact.length, 1);
});
