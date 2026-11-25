const { test } = require("node:test");
const assert = require("node:assert/strict");
const C = require("../core.js");

test("same artwork groups editions without losing exact indices or changing selection", () => {
  const prints = [
    {
      id: "old",
      illustration_id: "art",
      set: "old",
      image_status: "lowres",
      released_at: "2010-01-01",
    },
    {
      id: "new",
      illustration_id: "art",
      set: "new",
      image_status: "highres_scan",
      released_at: "2024-01-01",
    },
    { id: "other", illustration_id: "other-art", image_status: "highres_scan" },
  ];
  const before = JSON.stringify(prints);
  const groups = C.groupPrintingsByArt(prints, 0);
  assert.equal(groups.length, 2);
  assert.deepEqual(
    groups[0].indices,
    [0, 1],
    "selected edition stays the displayed representative",
  );
  assert.deepEqual(
    C.groupPrintingsByArt(prints)[0].indices,
    [1, 0],
    "otherwise prefer high-resolution scans",
  );
  assert.equal(JSON.stringify(prints), before);
  assert.deepEqual(groups.flatMap((g) => g.indices).sort(), [0, 1, 2]);
});

test("unknown art and different backs/layouts are never guessed to be identical", () => {
  const dfc = (back) => ({
    layout: "transform",
    card_faces: [{ illustration_id: "front" }, { illustration_id: back }],
  });
  const prints = [
    { id: "one" },
    { id: "two" },
    dfc("back-a"),
    dfc("back-b"),
    dfc("back-a"),
    {
      layout: "modal_dfc",
      card_faces: [{ illustration_id: "front" }, { illustration_id: "back-a" }],
    },
    { layout: "transform", card_faces: [{ illustration_id: "front" }, {}] },
  ];
  const groups = C.groupPrintingsByArt(prints);
  assert.equal(groups.length, 6);
  assert.ok(groups.some((g) => g.indices.includes(2) && g.indices.includes(4)));
});

test("single-image split cards use their combined top-level artwork identity", () => {
  const room = {
    layout: "split",
    illustration_id: "combined-art",
    image_uris: { normal: "room.jpg" },
    card_faces: [{ illustration_id: "combined-art" }, {}],
  };
  const groups = C.groupPrintingsByArt([
    room,
    { ...room, id: "reprint" },
    { ...room, illustration_id: "alternate" },
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].indices.length, 2);
});
