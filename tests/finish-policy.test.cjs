const { test } = require("node:test");
const assert = require("node:assert/strict");
const C = require("../src/core/core.js");

test("foil and etched exclusive finishes are foil-only, while dual finishes remain eligible", () => {
  for (const [finishes, expected] of [
    [["nonfoil"], false],
    [["nonfoil", "foil"], false],
    [["etched", "nonfoil"], false],
    [["foil"], true],
    [["etched"], true],
    [["foil", "etched"], true],
  ]) {
    assert.equal(C.isFoilOnly({ finishes }), expected, finishes.join(","));
  }
});

test("legacy booleans identify foil-only prints only with explicit nonfoil false", () => {
  assert.equal(C.isFoilOnly({ nonfoil: false, foil: true }), true);
  assert.equal(C.isFoilOnly({ nonfoil: true, foil: true }), false);
  assert.equal(C.isFoilOnly({ nonfoil: true, foil: false }), false);
  assert.equal(C.isFoilOnly({ foil: true }), false);
  assert.equal(C.isFoilOnly({ nonfoil: false }), false);
});

test("modern finish metadata takes precedence over obsolete legacy flags", () => {
  assert.equal(
    C.isFoilOnly({ finishes: ["nonfoil", "foil"], nonfoil: false, foil: true }),
    false,
  );
  assert.equal(
    C.isFoilOnly({ finishes: ["etched"], nonfoil: true, foil: false }),
    true,
  );
});

test("missing and unknown finish metadata is retained conservatively", () => {
  for (const print of [
    {},
    { finishes: [] },
    { finishes: null },
    { finishes: "foil" },
    { finishes: ["future-finish"] },
    { finishes: ["foil", "future-finish"] },
    { nonfoil: false, foil: false },
  ]) {
    assert.equal(C.isFoilOnly(print), false, JSON.stringify(print));
  }
});

test("normal print in any language removes foil-only variants from one oracle pool", () => {
  const prints = [
    { id: "foil-pt", lang: "pt", finishes: ["foil"] },
    { id: "dual-en", lang: "en", finishes: ["foil", "nonfoil"] },
    { id: "etched-en", lang: "en", finishes: ["etched"] },
    { id: "normal-pt", lang: "pt", finishes: ["nonfoil"] },
    { id: "legacy-foil", nonfoil: false, foil: true },
    { id: "unknown" },
  ];
  assert.deepEqual(
    C.preferNonfoilPrints(prints).map((p) => p.id),
    ["dual-en", "normal-pt", "unknown"],
  );
});

test("foil-only cards keep their fallback prints and original order", () => {
  const prints = [
    { id: "etched", finishes: ["etched"] },
    { id: "legacy", nonfoil: false, foil: true },
    { id: "foil", finishes: ["foil"] },
  ];
  assert.deepEqual(
    C.preferNonfoilPrints(prints).map((p) => p.id),
    ["etched", "legacy", "foil"],
  );
  assert.deepEqual(C.preferNonfoilPrints([]), []);
});

test("explicit preserved IDs keep selected foil prints without keeping other foil variants", () => {
  const prints = [
    { id: "selected-foil", finishes: ["foil"] },
    { id: "normal", finishes: ["nonfoil"] },
    { id: "other-foil", finishes: ["foil"] },
    { id: "selected-etched", finishes: ["etched"] },
  ];
  const result = C.preferNonfoilPrints(prints, [
    "selected-foil",
    "selected-etched",
    "missing-id",
  ]);
  assert.deepEqual(
    result.map((p) => p.id),
    ["selected-foil", "normal", "selected-etched"],
  );
  assert.equal(result[0], prints[0]);
  assert.equal(result[2], prints[3]);
});

test("filtering leaves source prints and preserved IDs unchanged", () => {
  const foil = Object.freeze({
    id: "foil",
    finishes: Object.freeze(["foil"]),
  });
  const normal = Object.freeze({
    id: "normal",
    finishes: Object.freeze(["nonfoil"]),
  });
  const prints = Object.freeze([foil, normal]);
  const preserved = Object.freeze(["foil"]);
  assert.deepEqual(C.preferNonfoilPrints(prints), [normal]);
  assert.deepEqual(C.preferNonfoilPrints(prints, preserved), [foil, normal]);
  assert.deepEqual(prints, [foil, normal]);
  assert.deepEqual(preserved, ["foil"]);
});
