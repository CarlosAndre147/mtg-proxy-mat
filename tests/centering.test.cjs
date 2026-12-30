"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path");

/* A number put in the middle of a disc by the line of the font is not in the middle for who
 * looks at it. The rule in src/ui/card-views.css does it by the height of the digit, and a
 * disc that is not in it is refused here. The game has one of its own, as its styles come
 * later than those of the page. */
const root = path.resolve(__dirname, "..");
const files = ["src/styles", "src/ui", "site"].flatMap((dir) =>
  fs
    .readdirSync(path.join(root, dir))
    .filter((name) => name.endsWith(".css"))
    .map((name) => `${dir}/${name}`),
);
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const plain = (selector) => selector.replace(/:where\(\.card-views\)/g, ".card-views").replace(/\s+/g, " ").trim();

test("every disc with a number is in the rule that centers it", () => {
  const rule = read("src/ui/card-views.css").match(/@supports \(text-box: trim-both cap alphabetic\) \{\s*([^{]+)\{/)[1];
  const known = plain(rule).split(/, (?![^(]*\))/);
  const discs = [];
  for (const file of files)
    for (const [, selector, body] of read(file).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const radius = Number(body.match(/border-radius: (\d+)px/)?.[1]),
        height = Number(body.match(/(?:^|[\s;])height: (\d+)px/)?.[1]);
      if (/font-size/.test(body) && height && radius * 2 >= height) discs.push(plain(selector));
    }
  assert.ok(discs.length >= 4, "the discs are found");
  const base = (selector) => selector.replace(/:not\([^)]*\)$/, "");
  assert.deepEqual(
    discs.filter((disc) => !known.some((one) => base(one) === base(disc))),
    [],
  );
});

test("every number over the mats and the cards of the game is in the rule that centers it", () => {
  const styles = files.filter((name) => /\/play[\w-]*\.css$/.test(name)).map(read),
    centered = styles.flatMap((css) =>
      [...css.matchAll(/@supports \(text-box: trim-both cap alphabetic\) \{\s*([^{]+)\{([^}]*)\}/g)].flatMap(
        ([, selector, body]) => (/text-box: trim-both cap alphabetic/.test(body) ? plain(selector).split(", ") : []),
      ),
    ),
    // A number written on a small painted piece.
    pieces = styles.flatMap((css) =>
      [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selector, body]) =>
        /tabular-nums/.test(body) && /border-radius/.test(body) && /background/.test(body) ? plain(selector).split(", ") : [],
      ),
    );
  assert.ok(pieces.length >= 5, "the pieces are found");
  assert.deepEqual(
    pieces.filter((piece) => !centered.includes(piece)),
    [],
  );
});
