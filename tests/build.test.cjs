const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  vm = require("node:vm"),
  { gunzipSync } = require("node:zlib"),
  { builtSite } = require("./built-site.cjs");
let builder = null;
try {
  builder = require("../scripts/build.cjs");
} catch {}
const options = { skip: !builder && "esbuild not installed" };
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "proxy-build-"));
const project = path.resolve(__dirname, "..");

test("the build keeps every script of index.html, hashed and deferred", options, () => {
  const out = builtSite();
  const html = fs.readFileSync(path.join(out, "index.html"), "utf8");
  const tags = [...html.matchAll(/<script\b[^>]*\bsrc=[^>]*>/g)].map((m) => m[0]);
  assert.ok(tags.length);
  for (const tag of tags) assert.match(tag, /^<script defer src="[^"]+\.[0-9a-f]{10}\.js">$/);
  for (const [, name] of html.matchAll(/(?:src|href)="([^":]+\.(?:js|css))"/g)) {
    const data = fs.readFileSync(path.join(out, name));
    assert.deepEqual(gunzipSync(fs.readFileSync(path.join(out, `${name}.gz`))), data);
    if (name.endsWith(".js")) new vm.Script(data.toString("utf8"));
  }
  assert.ok(fs.existsSync(path.join(out, "data/precons-signatures.json")));
  assert.ok(fs.existsSync(path.join(out, "data/precons-index.json")));
  // Identifiers survive: the worker and the globals depend on them.
  const code = tags.map((tag) => fs.readFileSync(path.join(out, tag.match(/src="([^"]+)"/)[1]))).join("\n");
  for (const name of ["ProxyCore", "PreconIndex", "loadDecklist", "SessionUI"]) assert.ok(code.includes(name), name);
});

test("the game is two files of its own that the table does not load", options, () => {
  const out = builtSite();
  const html = fs.readFileSync(path.join(out, "index.html"), "utf8");
  const [, later] = html.match(/<template data-later="play">([\s\S]*?)<\/template>/);
  const [, js] = later.match(/<script defer src="(play\.[0-9a-f]{10}\.js)"><\/script>/),
    [, css] = later.match(/<link rel="stylesheet" href="(play\.[0-9a-f]{10}\.css)">/);
  assert.equal(later.match(/<script\b[^>]*\bsrc=/g).length, 1);
  const outside = html.replace(later, "");
  assert.ok(!outside.includes(js) && !outside.includes(css));
  assert.ok(!outside.includes("src/play/"));
  const game = fs.readFileSync(path.join(out, js), "utf8");
  for (const name of ["PlayUI", "PlayGame", "PlayTable"]) assert.ok(game.includes(name), name);
  for (const [, name] of outside.matchAll(/<script defer src="([^"]+)"/g))
    assert.ok(!fs.readFileSync(path.join(out, name), "utf8").includes("window.PlayTable"), name);
});

test("each way of playing comes only when somebody asks for it", options, () => {
  const out = builtSite();
  const html = fs.readFileSync(path.join(out, "index.html"), "utf8");
  const read = (name) => fs.readFileSync(path.join(out, name), "utf8"),
    template = (name) => html.match(new RegExp(`<template data-later="${name}">([\\s\\S]*?)</template>`))[0],
    file = (name, end) => template(name).match(new RegExp(`(?:src|href)="(${name}\\.[0-9a-f]{10}\\.${end})"`))?.[1];
  const marks = { "play-horde": "window.PlayHordeUI", "play-race": "window.PlayRaceUI" },
    parts = ["play-modes", ...Object.keys(marks)];
  assert.ok(file("play-modes", "css") && file("play-race", "css"));
  assert.ok(!fs.readdirSync(out).some((name) => /^play-horde\..*css$/.test(name)), "a part with no style has no file for it");
  for (const [name, mark] of Object.entries(marks)) {
    assert.ok(read(file(name, "js")).includes(mark), name);
    for (const other of parts) if (other !== name) assert.ok(!read(file(other, "js")).includes(mark), `${name} in ${other}`);
  }
  // The ghost has a test of its own.
  const outside = [...parts, "play-ghost"].reduce((left, name) => left.replace(template(name), ""), html);
  assert.ok(!/play-(?:modes|horde|race)\.[0-9a-f]/.test(outside) && !outside.includes("img/modes/"));
  for (const [, name] of outside.matchAll(/(?:src|href)="([\w.-]+\.(?:js|css))"/g))
    for (const mark of [...Object.values(marks), "img/modes/"]) assert.ok(!read(name).includes(mark), `${mark} in ${name}`);
  assert.equal(JSON.parse(read("data/horde-zombies.json")).length, 258);
});

test("the ghost comes only when somebody turns it on", options, () => {
  const out = builtSite();
  const html = fs.readFileSync(path.join(out, "index.html"), "utf8");
  const [template, later] = html.match(/<template data-later="play-ghost">([\s\S]*?)<\/template>/);
  const [, js] = later.match(/<script defer src="(play-ghost\.[0-9a-f]{10}\.js)"><\/script>/),
    [, css] = later.match(/<link rel="stylesheet" href="(play-ghost\.[0-9a-f]{10}\.css)">/);
  assert.ok(!html.replace(template, "").includes(js) && !html.replace(template, "").includes(css));
  assert.ok(fs.readFileSync(path.join(out, js), "utf8").includes("PlayGhostPlace"));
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

test("the search by name has the card, the colors and what each precon is for", options, () => {
  const out = builtSite(),
    { decks } = JSON.parse(fs.readFileSync(path.join(out, "data/precons-index.json"), "utf8")),
    { sets, modes, faces } = JSON.parse(fs.readFileSync(path.join(out, "data/precons-faces.json"), "utf8")),
    kindOf = (name, lang = "en") => modes[lang][faces[decks.find((deck) => deck.name === name).fileName][4]];
  for (const { fileName } of decks) {
    const [cover, card, colors, set, kind] = faces[fileName] || [];
    assert.match(cover || "", /^[0-9a-f-]{36}$/, fileName);
    assert.match(colors, /^[wubrg]*c?$/, fileName);
    assert.ok(card && sets[set] && modes.en[kind], fileName);
  }
  assert.equal(kindOf("Endless Punishment", "ja"), "統率者戦");
  assert.equal(kindOf("Endless March"), "Theme Deck");
});

test("the test sheet comes ready in each paper, the same in every build", options, () => {
  const out = builtSite(),
    again = new Map(builder.testSheets(project));
  for (const [name, box] of [
    ["a4", "595.28 841.89"],
    ["a3", "1190.55 841.89"],
  ]) {
    const data = fs.readFileSync(path.join(out, "files", `test-sheet-${name}.pdf`));
    assert.deepEqual(data, again.get(name));
    const text = data.toString("latin1");
    assert.match(text, /\/PrintScaling \/None/, "it prints at the same scale as the decks");
    const [, w, h] = /MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(text);
    assert.deepEqual(
      [w, h].map((v) => Math.round(v)),
      box.split(" ").map((v) => Math.round(v)),
    );
  }
});
