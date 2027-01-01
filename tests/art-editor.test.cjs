const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", "src", "ui", file), "utf8");

// Stands for any part of the page or of the card the editor asks something of.
function anything() {
  const own = {};
  return new Proxy(function () {}, {
    get(_, key) {
      if (key === Symbol.iterator) return () => [anything(), anything(), anything()].values();
      if (key === Symbol.toPrimitive) return () => 0;
      if (key === "then") return undefined;
      return (own[key] ??= anything());
    },
    set: (_, key, value) => ((own[key] = value), true),
    deleteProperty: (_, key) => delete own[key],
    apply: () => anything(),
  });
}
function editor() {
  const parts = {},
    classes = new Set(),
    $ = (id) => (parts[id] ||= Object.assign(anything(), { hidden: id === "art-editor" }));
  $("card-dialog").classList = {
    add: (...names) => names.forEach((name) => classes.add(name)),
    remove: (...names) => names.forEach((name) => classes.delete(name)),
    toggle: () => false,
    contains: (name) => classes.has(name),
  };
  const page = { $, console, setTimeout, clearTimeout, requestAnimationFrame() {}, ResizeObserver: class { observe() {} } };
  for (const name of ["document", "Screens", "CustomArt", "HalfWindows", "CardMolds", "CardPlaces", "CardParts", "CardText"])
    page[name] = anything();
  for (const name of ["CardSymbols", "partFields", "symbolPicker", "printOn", "printedTextOf", "artistOf", "releaseImage", "t"])
    page[name] = anything();
  page.sideFrame = () => new Promise(() => {}); // the scan never arrives
  page.window = page;
  vm.createContext(page);
  for (const file of ["art-gestures.js", "custom-art-ui.js"]) vm.runInContext(read(file), page, { filename: file });
  return { ui: page.CustomArtUI, form: $("art-editor"), classes };
}

test("closed, the editor of one card does not stay over the next one", () => {
  const { ui, form, classes } = editor();
  ui.open(anything(), 0, { done: () => true }).catch(() => {});
  assert.equal(ui.isOpen(), true);
  assert.equal(form.hidden, false);
  assert.ok(classes.has("is-editing-art"));
  ui.close();
  assert.equal(ui.isOpen(), false);
  assert.equal(form.hidden, true);
  assert.deepEqual([...classes], []);
});
