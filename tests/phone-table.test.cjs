"use strict";
// On a phone the page scrolls with the cards. The styles, what watches the pictures and what
// moves the scroll have to agree on which screens those are.
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const PHONE = "(max-width: 479px), (max-width: 700px) and (min-height: 501px)";

test("the styles and the scripts ask for the same screens", () => {
  assert.ok(read("src/styles/phone-table.css").includes(`@media ${PHONE} {`));
  for (const file of ["src/ui/screens.js", "src/app/card-images.js"]) assert.ok(read(file).includes(`matchMedia("${PHONE}")`), file);
});

function screens({ phone, top }) {
  const pane = { scrollTop: 300 },
    page = { scrollTop: 900 },
    moved = [];
  const context = {
    matchMedia: (query) => ({ matches: query === PHONE && phone }),
    innerHeight: 700,
    scrollBy: ({ top }) => moved.push(top),
    document: {
      documentElement: {},
      scrollingElement: page,
      querySelector: () => pane,
      getElementById: () => ({ getBoundingClientRect: () => ({ top }) }),
    },
  };
  context.window = context;
  vm.runInNewContext(read("src/ui/screens.js"), context);
  return { Screens: context.Screens, pane, page, moved };
}
test("back to the first cards, a phone moves the page and only when it is past them", () => {
  const past = screens({ phone: true, top: -480 });
  assert.equal(past.Screens.pane(), past.page);
  past.Screens.toFirst();
  assert.deepEqual(past.moved, [-480]);
  const above = screens({ phone: true, top: 169 });
  above.Screens.toFirst();
  assert.deepEqual(above.moved, []);
});
test("elsewhere the cards have a pane of their own", () => {
  const wide = screens({ phone: false, top: -480 });
  assert.equal(wide.Screens.pane(), wide.pane);
  wide.Screens.toFirst();
  assert.equal(wide.pane.scrollTop, 0);
  assert.deepEqual(wide.moved, []);
});
