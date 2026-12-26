const { test } = require("node:test");
const assert = require("node:assert/strict");
const C = require("../src/core/core.js");
test("shared failed entries cannot supply internal resolved cards or image URLs to retry", () => {
  const input = {
    version: 1,
    decks: [
      {
        title: "Shared",
        cards: [],
        failedEntries: [
          {
            name: "A",
            qty: 1,
            section: "mainboard",
            card: { image_uris: { large: "https://example.invalid/private" } },
            custom: { forceEnglish: true },
            exactPrint: { id: "untrusted" },
          },
        ],
      },
    ],
  };
  const clean = C.validatePortable(input);
  assert.deepEqual(Object.keys(clean.decks[0].failedEntries[0]).sort(), [
    "name",
    "qty",
    "section",
  ]);
  assert.notEqual(clean, input);
});
test("sharing requires an exact printing identity and validates customization flags", () => {
  assert.throws(() =>
    C.validatePortable({
      version: 1,
      decks: [{ title: "A", cards: [{ name: "A", qty: 1 }] }],
    }),
  );
  assert.throws(() =>
    C.validatePortable({
      version: 1,
      decks: [
        {
          title: "A",
          cards: [
            {
              name: "A",
              qty: 1,
              print: { id: "ok", set: "abc", cn: "1", lang: "en" },
              forceEnglish: "false",
            },
          ],
        },
      ],
    }),
  );
});
test("print mapping keeps session numbers when an earlier deck is deselected", () => {
  const entry = {
    name: "A",
    qty: 1,
    faces: ["image"],
    english: { type_line: "Creature" },
  };
  const pages = C.buildPages([
    { id: "a", title: "First", selected: false, cards: [entry] },
    { id: "b", title: "Second", selected: true, cards: [entry] },
  ]);
  assert.equal(pages[0][0].deckNumber, 2);
});
test("undo eligibility changes after quantities or customizations change", () => {
  const c = {
    name: "A",
    qty: 1,
    section: "mainboard",
    prints: [{ id: "p" }],
    printIndex: 0,
    overlayTexts: [{ text: "One" }],
  };
  const before = C.cardEditSignature([c]);
  assert.notEqual(C.cardEditSignature([{ ...c, qty: 2 }]), before);
  assert.notEqual(
    C.cardEditSignature([{ ...c, overlayTexts: [{ text: "Two" }] }]),
    before,
  );
  assert.equal(
    C.cardEditSignature([{ ...c, faces: ["different cached image"] }]),
    before,
  );
});
