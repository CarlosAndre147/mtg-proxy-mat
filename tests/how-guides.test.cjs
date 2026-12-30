"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  { builtSite } = require("./built-site.cjs");
const how = require("../site/how.cjs");
let out = null;
try {
  require("esbuild");
  require("marked");
  out = builtSite();
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}
const options = { skip: !out && "build dependencies not installed" };
const ids = Object.keys(how.guides);
const page = (file) => fs.readFileSync(path.join(out, file), "utf8");
const cardsOf = (paragraphs) => new Set(paragraphs.flatMap(how.pieces).flatMap((part) => part.card || []));

test("a guide says the same in both languages", () => {
  assert.ok(ids.length > 30);
  for (const id of ids) {
    const { en, pt } = how.guides[id];
    assert.equal(en.length, pt.length, id);
    assert.deepEqual([...cardsOf(en)].sort(), [...cardsOf(pt)].sort(), id);
  }
});

test("every guide is on the page of its deck, and each card it names opens", options, () => {
  for (const folder of ["precons", "pt/precons"]) {
    const found = new Set();
    for (const file of fs.readdirSync(path.join(out, folder)).filter((name) => name.endsWith(".html"))) {
      const html = page(`${folder}/${file}`),
        guide = html.match(/<section class="set how">.*?<\/section>/s)?.[0];
      if (!guide) continue;
      const id = ids.find((one) => html.includes(`#precon=${encodeURIComponent(one)}"`));
      assert.ok(id && !found.has(id), file);
      found.add(id);
      // A name in bold is one the list of the deck does not have.
      assert.doesNotMatch(guide, /<b>|\[\[|\]\]/, `${folder}/${file}`);
      const buttons = new Set([...guide.matchAll(/data-name="([^"]+)"/g)].map((m) => m[1]));
      assert.equal(buttons.size, cardsOf(how.guides[id].en).size, `${folder}/${file}`);
    }
    assert.deepEqual([...found].sort(), [...ids].sort(), folder);
  }
});

test("the guide is in the Markdown, and in no other language", options, () => {
  assert.match(page("precons/timey-wimey.md"), /## How this deck plays\n\nThe deck plays with time counters\./);
  assert.doesNotMatch(page("precons/timey-wimey.md"), /\[\[/);
  for (const lang of ["de", "es", "fr", "it", "ja", "ru"])
    assert.doesNotMatch(page(`${lang}/precons/timey-wimey.html`), /class="set how"/, lang);
});