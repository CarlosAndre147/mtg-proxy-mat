const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { SETS, layout } = require("../src/core/number-shapes.js"),
  { statOf } = require("../src/core/custom-art.js");

test("every lettering has all the figures a number may take", () => {
  const signs = "0123456789/*+-½X∞";
  // Those are all the ones the field lets through.
  assert.equal([...signs, "a", "?", " "].map(statOf).join(""), signs.replace("/", ""));
  for (const set of SETS)
    for (const sign of signs) {
      const one = layout(sign, set);
      assert.equal(one?.line.length, 1, `${set} ${sign}`);
      assert.ok(one.width > 0.2 && one.width < 1.6, `${set} ${sign} is ${one.width} capitals long`);
      assert.match(one.line[0].path, /^M[-\d. a-z]+z$/i);
    }
});

test("the figures go one after the other, from the ink of the first", () => {
  const { line, width } = layout("13/13", "modern");
  assert.equal(line[0].x, 0);
  assert.ok(line.every(({ x }, i) => !i || x > line[i - 1].x));
  assert.ok(width > layout("3/3", "modern").width);
  // The same figure is the same outline.
  assert.equal(line[0].path, line[3].path);
});

test("what no card prints is not written", () => {
  assert.equal(layout("?", "modern"), null);
  assert.equal(layout("2 2", "modern"), null);
  assert.equal(layout("", "modern"), null);
  assert.equal(layout("5", "unknown"), null);
});
