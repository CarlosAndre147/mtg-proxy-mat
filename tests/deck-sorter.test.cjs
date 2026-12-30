const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

// Only the sums: what the pointer does is seen in a browser.
const node = { addEventListener() {}, parentElement: {} },
  context = vm.createContext({ window: {}, $: () => node, matchMedia: () => ({}), addEventListener() {} });
vm.runInContext(fs.readFileSync(path.join(__dirname, "../src/ui/deck-sorter.js"), "utf8"), context);
const { placeOver, wayTo, makesRoom } = context.window.DeckSorter;

// Three boxes, the middle one taller, 8 apart.
const places = [
  { start: 0, size: 100 },
  { start: 108, size: 200 },
  { start: 316, size: 100 },
];

test("a box takes the place of another once its edge is past the middle of it", () => {
  assert.equal(placeOver(places, 0, 107), 0);
  assert.equal(placeOver(places, 0, 109), 1);
  assert.equal(placeOver(places, 0, 400), 2);
  assert.equal(placeOver(places, 2, -107), 2);
  assert.equal(placeOver(places, 2, -109), 1);
  assert.equal(placeOver(places, 2, -400), 0);
});

test("the box and the ones that made room end up side by side, without a hole", () => {
  for (const [from, to] of [[0, 2], [2, 0], [0, 1], [1, 2], [1, 0]]) {
    const ends = places
      .map(({ start, size }, i) => ({ size, start: start + (i === from ? wayTo(places, from, to) : makesRoom(places, from, to, i)) }))
      .sort((a, b) => a.start - b.start);
    assert.equal(ends[0].start, 0);
    for (let i = 1; i < ends.length; i++) assert.equal(ends[i].start, ends[i - 1].start + ends[i - 1].size + 8);
  }
});
