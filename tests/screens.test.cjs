const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const asked = Object.fromEntries(
  [...read("src/ui/screens.js").matchAll(/(\w+): matchMedia\("([^"]+)"\)/g)].map((m) => m.slice(1)),
);

test("the scripts and the styles agree on what a phone is", () => {
  const dialog = read("src/styles/responsive.css"),
    editor = read("src/styles/custom-art.css");
  assert.ok(dialog.includes(`@media ${asked.upright} {\n  .card-dialog {`));
  assert.ok(dialog.includes(`@media ${asked.lying} {\n  .card-dialog {`));
  assert.ok(editor.includes(`@media ${asked.phone} {\n  .is-editing-art.card-dialog[open] {`));
  assert.ok(editor.includes(`@media ${asked.lying} {\n  .is-editing-art.card-dialog[open] {`));
});

test("a keyboard makes room for the dialog, and a zoom with two fingers does not", () => {
  const classes = new Set(),
    listeners = {},
    seen = { height: 800, scale: 1, offsetTop: 0, addEventListener: (type, run) => (listeners[type] = run) };
  const page = {
    visualViewport: seen,
    innerHeight: 800,
    matchMedia: () => ({}),
    document: {
      activeElement: null,
      documentElement: {
        style: { setProperty() {} },
        classList: {
          contains: (name) => classes.has(name),
          toggle: (name, on) => (on ? classes.add(name) : classes.delete(name), on),
        },
      },
    },
  };
  page.window = page;
  vm.runInNewContext(read("src/ui/screens.js"), page);
  const typing = (height, scale) => {
    Object.assign(seen, { height, scale });
    listeners.resize();
    return classes.has("has-keyboard");
  };
  assert.equal(typing(450, 1), true);
  assert.equal(typing(800, 1), false);
  assert.equal(typing(400, 2), false);
});

test("the footer is reached from the cards of the table", () => {
  const site = read("src/styles/site.css");
  assert.doesNotMatch(site, /\[data-view="table"\] \.site-footer[^{]*\{\s*display: none/);
  assert.match(site, /\[data-view="table"\] \.review-workspace \{\s*overscroll-behavior-y: auto;/);
});
