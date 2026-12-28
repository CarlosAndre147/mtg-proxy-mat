const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "src/ui/workspace-ui.js"), "utf8");
const placeImport = source.match(/\n  function placeImport\(shown\) \{[\s\S]*?\n  \}\n/)[0];

// The block that brings a deck, with only what placeImport touches. A node that is put
// somewhere leaves the page for a moment, and a field inside it loses the focus.
function page({ view, decks }) {
  const moves = [];
  const importer = { hidden: false, parentNode: null },
    importHome = {
      nextSibling: importer,
      after(node) {
        moves.push("page");
        node.parentNode = "page";
        this.nextSibling = node;
      },
    },
    importDialog = {
      open: false,
      append(node) {
        moves.push("dialog");
        node.parentNode = this;
        importHome.nextSibling = null;
      },
      showModal() {
        this.open = true;
      },
      close() {
        this.open = false;
      },
    };
  importer.parentNode = "page";
  const context = { importer, importHome, importDialog, view, SessionUI: { decks: () => decks } };
  vm.runInNewContext(placeImport + "this.placeImport = placeImport;", context);
  return { place: context.placeImport, moves, importer, importDialog };
}

test("the block that is already on the page is not put there again", () => {
  const { place, moves, importer } = page({ view: "home", decks: [] });
  place(true);
  place(true);
  assert.deepEqual(moves, []);
  assert.equal(importer.hidden, false);
});

test("over a table with decks it goes into the dialog once, and comes back once", () => {
  const { place, moves, importDialog } = page({ view: "table", decks: [{}] });
  place(true);
  place(true);
  assert.deepEqual(moves, ["dialog"]);
  assert.equal(importDialog.open, true);
  place(false);
  place(false);
  assert.deepEqual(moves, ["dialog", "page"]);
  assert.equal(importDialog.open, false);
});
