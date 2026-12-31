"use strict";
// On an upright phone the piles wait under one another by the hand until the key lays them out.
// The styles hide the row and the script stacks the piles, so both have to mean the same screens.
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const NARROW = "(max-width: 760px) and (min-height: 501px)";

/** The blocks of a media query in the styles, with what is inside them. */
function blocks(css, query) {
  const found = [];
  for (let at = css.indexOf(`@media ${query} {`); at >= 0; at = css.indexOf(`@media ${query} {`, at + 1)) {
    let depth = 0,
      end = css.indexOf("{", at);
    do {
      if (css[end] === "{") depth++;
      if (css[end] === "}") depth--;
      end++;
    } while (depth);
    found.push(css.slice(at, end));
  }
  return found;
}

test("the piles are stacked on the screens where the styles hide their row", () => {
  assert.ok(read("src/play/table.js").includes(`narrow = matchMedia("${NARROW}")`));
  const css = read("src/styles/play.css"),
    hides = ".play:not(.has-tray) .play-places",
    inside = blocks(css, NARROW).join("\n");
  assert.ok(inside.includes(hides));
  assert.equal(css.split(hides).length, inside.split(hides).length, "nowhere else");
});

test("the key of the piles says what it opens and whether it is open", () => {
  const key = read("index.html").match(/<button[^>]*id="play-tray-open"[^>]*>/)?.[0] || "";
  assert.match(key, /aria-expanded="false"/);
  assert.match(key, /data-i18n[^=]*="[^"]*play\.openPiles/);
});
