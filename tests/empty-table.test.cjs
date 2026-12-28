const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const firstPaint = html.match(/<script>(\s*\{\s*const root = document[\s\S]*?)<\/script>/)[1];

// The page as it is drawn before any other script, with what the last visit kept.
function drawn(hash, kept = {}) {
  const classes = new Set(),
    root = {
      dataset: {},
      classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) },
    };
  vm.runInNewContext(firstPaint, {
    document: { documentElement: root },
    location: { hash },
    localStorage: { getItem: (key) => kept[key] ?? null },
  });
  return { view: root.dataset.view, beside: Number(root.dataset.beside), classes: [...classes].sort() };
}

test("the table opens without decks, with the block that brings one", () => {
  assert.deepEqual(drawn("#table"), { view: "table", beside: 0, classes: ["has-import"] });
  assert.deepEqual(drawn(""), { view: "home", beside: 0, classes: ["has-import"] });
});

test("with decks the table comes without the block, and the start keeps it", () => {
  const kept = { "proxy-mat-has-decks": "2", "proxy-mat-has-saved": "7" };
  assert.deepEqual(drawn("#table", kept).classes, ["has-beside", "has-decks"]);
  assert.deepEqual(drawn("", kept), {
    view: "home",
    beside: 2,
    classes: ["has-beside", "has-decks", "has-import"],
  });
});

test("the saved decks have their place on an empty table before they are read", () => {
  const kept = { "proxy-mat-has-saved": "7" };
  assert.deepEqual(drawn("#table", kept), {
    view: "table",
    beside: 7,
    classes: ["has-beside", "has-import"],
  });
  // The start shows the decks on the table, and there are none.
  assert.equal(drawn("", kept).beside, 0);
});

test("a precon on its way is not taken for an empty table", () => {
  assert.deepEqual(drawn("#precon=Some_Deck"), { view: "table", beside: 0, classes: ["has-decks"] });
});

test("a saved deck, which is a button, looks like the link of a deck on the start page", () => {
  const site = fs.readFileSync(path.join(__dirname, "..", "src/styles/site.css"), "utf8"),
    [, slip] = site.match(/\n\.home-decks li :is\(a, button\) \{([^}]*)\}/);
  for (const rule of ["width: 100%", "padding: 0 14px 0 0", "border: 0", "font: inherit", "text-align: left"])
    assert.ok(slip.includes(rule + ";"), rule);
});
