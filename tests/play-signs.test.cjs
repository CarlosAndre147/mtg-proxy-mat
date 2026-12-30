// Every ability that can be given in the menu has its sign on the card.
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const read = (name) => fs.readFileSync(path.join(__dirname, "../src/play", name), "utf8");

test("each ability that can be given has a sign", () => {
  const words = [...read("words.js").matchAll(/GIVEN = ([\s\S]*?);/g)][0][1].match(/"[^"]+"/g),
    signs = read("signs.js");
  assert.ok(words.length > 10);
  for (const word of words) assert.ok(signs.includes(`${word}: [`), word);
});
