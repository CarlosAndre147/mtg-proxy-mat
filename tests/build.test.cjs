const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  vm = require("node:vm"),
  { gunzipSync } = require("node:zlib");
let builder = null;
try {
  builder = require("../scripts/build.cjs");
} catch {}
const options = { skip: !builder && "esbuild not installed" };
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "proxy-build-"));
const project = path.resolve(__dirname, "..");

test("the build keeps every script of index.html, hashed and deferred", options, () => {
  const out = temp();
  const files = builder.build({ root: project, out });
  const html = fs.readFileSync(path.join(out, "index.html"), "utf8");
  const tags = [...html.matchAll(/<script\b[^>]*\bsrc=[^>]*>/g)].map((m) => m[0]);
  assert.ok(tags.length);
  for (const tag of tags)
    assert.match(tag, /^<script defer src="[^"]+\.[0-9a-f]{10}\.js">$/);
  for (const [, name] of html.matchAll(/(?:src|href)="([^":]+\.(?:js|css))"/g)) {
    const data = fs.readFileSync(path.join(out, name));
    assert.deepEqual(gunzipSync(fs.readFileSync(path.join(out, `${name}.gz`))), data);
    if (name.endsWith(".js")) new vm.Script(data.toString("utf8"));
  }
  assert.ok(files.includes("data/precons-signatures.json"));
  assert.ok(files.includes("data/precons-index.json"));
  // Identifiers survive: the worker and the globals depend on them.
  const code = tags
    .map((tag) => fs.readFileSync(path.join(out, tag.match(/src="([^"]+)"/)[1])))
    .join("\n");
  for (const name of ["ProxyCore", "PreconIndex", "loadDecklist", "SessionUI"])
    assert.ok(code.includes(name), name);
});

test("strictness is kept and lazy vendor addresses get the hashed name", options, () => {
  const root = temp(),
    out = temp();
  const write = (name, data) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), data);
  };
  write(
    "index.html",
    '<head><link rel="stylesheet" href="a.css"><link rel="stylesheet" href="b.css"></head><body><script src="a.js"></script>\n<script src="b.js"></script>\n<script src="c.js"></script>\n</body>',
  );
  write("a.css", ".a { color: red }");
  write("b.css", ".b { color: blue }");
  write("a.js", "var loose = this === globalThis");
  write("b.js", '// note\n"use strict";\nconst fromStrict = 1');
  write("c.js", 'let lazy = "vendor/lib.js"; function keep(longName) { return longName }');
  write("vendor/lib.js", "var lib=1");
  write("data/precons-index.json", "{}");
  write("data/precons-signatures.json", "{}");
  write("data/precons/x.json", "{}");
  const files = builder.build({ root, out });
  const bundles = files.filter((f) => /^app\d\.\w+\.js$/.test(f));
  assert.equal(bundles.length, 3);
  const text = bundles.map((f) => fs.readFileSync(path.join(out, f), "utf8"));
  assert.doesNotMatch(text[0], /use strict/);
  assert.match(text[1], /^"use strict"/);
  assert.doesNotMatch(text[2], /use strict/);
  const lib = files.find((f) => /^vendor\/lib\.\w{10}\.js$/.test(f));
  assert.ok(text[2].includes(lib));
  assert.ok(text[2].includes("keep(longName)"));
  assert.equal(files.filter((f) => f.endsWith(".css")).length, 1);

  write("a.js", "if (typeof later === 'undefined') {}");
  write("b.js", "const later = 1");
  assert.throws(() => builder.build({ root, out }), /typeof later/);
});

test("the test sheet comes ready in each paper, the same in every build", options, () => {
  const [a, b] = [temp(), temp()];
  builder.build({ root: project, out: a });
  builder.build({ root: project, out: b });
  for (const [name, box] of [
    ["a4", "595.28 841.89"],
    ["a3", "1190.55 841.89"],
  ]) {
    const file = path.join("files", `test-sheet-${name}.pdf`);
    const data = fs.readFileSync(path.join(a, file));
    assert.deepEqual(data, fs.readFileSync(path.join(b, file)));
    const text = data.toString("latin1");
    assert.match(text, /\/PrintScaling \/None/, "it prints at the same scale as the decks");
    const [, w, h] = /MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(text);
    assert.deepEqual([w, h].map((v) => Math.round(v)), box.split(" ").map((v) => Math.round(v)));
  }
});
