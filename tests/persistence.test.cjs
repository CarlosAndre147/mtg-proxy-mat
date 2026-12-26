const { test } = require("node:test");
const assert = require("node:assert/strict");
let persistence = {};
try {
  persistence = require("../src/core/persistence.js");
} catch {}
const fixture = {
  version: 1,
  settings: { paper: "a3" },
  decks: [
    {
      title: "João & amigos",
      selected: true,
      cards: [
        {
          name: "Lightning Bolt",
          qty: 3,
          section: "mainboard",
          lang: "pt",
          print: { id: "abc", set: "m11", cn: "146", lang: "en" },
          overlayTexts: [
            {
              name: "Raio",
              type: "Mágica instantânea",
              text: "Texto personalizado <sem HTML>",
            },
          ],
        },
      ],
    },
  ],
};
test("compressed share round-trip preserves unicode and customizations", async () => {
  const encoded = await persistence.encode(fixture);
  assert.ok(!encoded.includes("<"));
  assert.deepEqual(await persistence.decode(encoded), fixture);
});
test("invalid compressed input is rejected without touching session state", async () => {
  await assert.rejects(() => persistence.decode("!bad"));
  await assert.rejects(() => persistence.decode("x".repeat(40000)));
});
test("rejects a decompression bomb before parsing it as session JSON", async () => {
  const stream = new Blob(["x".repeat(5000000)])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  const text = Buffer.from(bytes).toString("base64url");
  await assert.rejects(() => persistence.decode(text));
});
test("snapshot scrub removes pending promises instead of breaking IndexedDB", () => {
  const out = persistence.snapshot({
    cards: [{ name: "A", _overlayStatus: Promise.resolve(), faces: ["image"] }],
  });
  assert.deepEqual(out, { cards: [{ name: "A", faces: ["image"] }] });
});
