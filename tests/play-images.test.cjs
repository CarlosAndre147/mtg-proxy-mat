"use strict";
// The pictures of a game: those of the hand are asked for before any other, and ahead of
// the rest in the line of the browser.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

test("the hand is asked for first, the cards still to be drawn with what is left", () => {
  const asked = [],
    context = {
      addEventListener() {},
      Image: class {
        set src(url) {
          asked.push([url, this.fetchPriority]);
        }
      },
      CustomArt: { mark: () => "" },
    };
  context.window = context;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../src/play/images.js"), "utf8"), context);
  const def = (key) => ({ key, faces: [{ art: { normal: key + ".jpg" } }] });
  context.PlayImages.first([def("a")]);
  context.PlayImages.ahead([def("a"), def("b")]);
  assert.deepEqual(asked, [
    ["a.jpg", "high"],
    ["b.jpg", "low"],
  ]);
});
