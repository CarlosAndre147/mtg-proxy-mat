const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const app = fs.readFileSync(require.resolve("../app.js"), "utf8");
const cut = (from, to) => {
  const start = app.indexOf(from),
    end = app.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return app.slice(start, end);
};
const ctx = vm.createContext({});
vm.runInContext(
  cut("const TWO_IMAGE_LAYOUTS", "\n]);") +
    "\n]);" +
    cut("function faceImageUrls(", "// Native scan memory runtime") +
    cut("const TOKEN_LAYOUTS", "async function buildCardEntry(") +
    cut("function computeStatus(", "// T or MT:") +
    ";globalThis.api = { isAftermath, canOverlayLayout, uprightAftermath };",
  ctx,
);
const { isAftermath, canOverlayLayout, uprightAftermath } = ctx.api;

const split = (id, second, extra = {}) => ({
  id,
  layout: "split",
  lang: "en",
  image_uris: { large: id + ".jpg" },
  card_faces: [{ oracle_text: "First." }, { oracle_text: second }],
  ...extra,
});
const DUSK = split(
  "dusk",
  "Aftermath (Cast this spell only from your graveyard.)",
  {
    keywords: ["Aftermath"],
  },
);
const FIRE = split("fire", "Tap target permanent.\nDraw a card.", {
  keywords: [],
});
const saved = (print, extra = {}) => ({
  english: print,
  lang: "en",
  prints: [print],
  printIndex: 0,
  rotated: true,
  nativeFaces: false,
  faces: ["data:image/jpeg;base64,deitada"],
  ...extra,
});

test("only Aftermath stands up among the split cards", () => {
  assert.equal(isAftermath(DUSK), true);
  assert.equal(isAftermath({ ...DUSK, keywords: undefined }), true);
  assert.equal(isAftermath(FIRE), false);
  assert.equal(
    isAftermath({ layout: "normal", keywords: ["Aftermath"] }),
    false,
  );
  assert.equal(canOverlayLayout(DUSK), false);
  assert.equal(canOverlayLayout(FIRE), true);
  assert.match(app, /rotated: englishCard\.layout === "split" && !isAftermath/);
});

test("a card saved lying down goes back to its own scan", () => {
  const card = saved(DUSK, { lang: "pt", overlayTexts: [{ name: "x" }] });
  uprightAftermath(card);
  assert.equal(card.rotated, false);
  assert.equal(card.nativeFaces, true);
  assert.deepEqual([...card.faces], ["dusk.jpg"]);
  assert.equal(card.status, "english");
});

test("saved Fire // Ice and cards without a printing stay as they are", () => {
  for (const card of [saved(FIRE), saved(DUSK, { prints: [] })]) {
    const before = structuredClone(card);
    uprightAftermath(card);
    assert.deepEqual(card, before);
  }
});
