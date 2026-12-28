// The table drawn from the last visit: numbers only, the words of the page, and each part
// drawn before the next one is read.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

function sketch() {
  const kept = {},
    window = {},
    localStorage = {
      getItem: (key) => kept[key] ?? null,
      setItem: (key, value) => (kept[key] = value),
      removeItem: (key) => delete kept[key],
    };
  vm.runInNewContext(read("src/ui/table-sketch.js"), { window, localStorage, document: { documentElement: {} } });
  return { ...window.TableSketch, kept: () => JSON.parse(kept["proxy-mat-table"] ?? "null") };
}
const table = (more = {}) => ({
  paper: "a4",
  a4: 12,
  a3: 6,
  twoFaced: false,
  decks: [{ n: [100, 98], lines: 2, active: true, off: false }],
  kinds: [["all", 100, 100]],
  groups: [["commander", 1, 1, 0], ["main", 61, 61, 2]],
  sheets: null,
  ...more,
});

test("an empty table leaves nothing behind", () => {
  const it = sketch();
  it.keep(table());
  assert.equal(it.kept().decks.length, 1);
  it.keep(table({ decks: [] }));
  assert.equal(it.kept(), null);
  it.keep(table());
  it.keep(null);
  assert.equal(it.kept(), null);
});

test("no more is kept than a window can show", () => {
  const it = sketch();
  it.keep(
    table({
      decks: Array.from({ length: 200 }, () => ({ n: [1, 1], lines: 1 })),
      groups: [["main", 90, 90, 0], ["basicLands", 400, 400, 400], ["tokens", 9, 9, 0]],
      sheets: { layout: [], filled: Array(50).fill(9), total: 50 },
    }),
  );
  const { decks, groups, sheets } = it.kept();
  assert.equal(decks.length, 30);
  assert.deepEqual(groups, [["main", 90, 90, 0], ["basicLands", 400, 30, 30]]);
  assert.equal(sheets.filled.length, 6);
  assert.equal(sheets.total, 50);
});

test("the lines of a name out of sight stay as they were last seen", () => {
  const it = sketch();
  it.keep(table());
  it.keep(table({ decks: [{ n: [100, 98], lines: 0 }, { n: [1, 1], lines: 0 }] }));
  assert.deepEqual(it.kept().decks.map((d) => d.lines), [2, 1]);
});

test("what is kept says how much and where, never what", () => {
  const source = read("src/ui/workspace-ui.js").match(/TableSketch\.keep\(\{[\s\S]*?\n      \}\);/)[0];
  assert.doesNotMatch(source, /\.title\b|\.name\b|libraryId|\bid:/);
  const outline = read("src/ui/workbench-ui.js").match(/function outline\(deck\) \{[\s\S]*?\n  \}/)[0];
  assert.doesNotMatch(outline, /title|name|text/);
});

test("each part of the table is drawn right after it, and before the scripts of the app", () => {
  const html = read("index.html"),
    at = (text) => {
      const i = html.indexOf(text);
      assert.ok(i > 0, text);
      return i;
    };
  const order = [
    'src="src/ui/table-sketch.js"',
    "TableSketch.open({})",
    'id="session-decks"',
    "TableSketch.drawDecks()",
    'id="ghost-grid"',
    "TableSketch.drawCards()",
    'id="bar-sheets"',
    "TableSketch.drawPaper()",
  ];
  assert.deepEqual(order.map(at), order.map(at).sort((a, b) => a - b));
  assert.ok(at("TableSketch.drawPaper()") < at('src="src/app/state.js"'));
});
