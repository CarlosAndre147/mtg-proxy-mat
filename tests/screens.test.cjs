const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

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
