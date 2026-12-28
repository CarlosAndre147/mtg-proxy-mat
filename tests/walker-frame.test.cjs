"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const sharp = require("sharp");
const MoldLayer = require("../src/core/mold-layer.js");
const WalkerFrame = require("../src/core/walker-frame.js");
const WalkerGlass = require("../src/core/walker-glass.js");
const WalkerMolds = require("../src/core/molds-walkers.js");

const { WIDTH, HEIGHT } = MoldLayer,
  PICTURES = path.join(__dirname, "../img/molds");

const layer = async (name) => {
  const { data, info } = await sharp(path.join(PICTURES, `${name}.png`))
    .toColourspace("b-w")
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [WIDTH, HEIGHT], name);
  return Uint8Array.from({ length: WIDTH * HEIGHT }, (_, i) => data[i * info.channels]);
};
const colour = async (name, rows) => {
  const { data, info } = await sharp(path.join(PICTURES, `${name}.webp`))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [WIDTH, rows], name);
  return new Uint8ClampedArray(data);
};
const layersOf = async (kind) => ({
  mask: await layer(`walker-${kind}`),
  glass: await layer(`glass-walker-${kind}`),
  parts: await layer(kind === "old" ? "walker-parts-old" : "walker-parts"),
});
const pixel = (data, x, y, width = WIDTH) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];

// A card in this frame: an art of two tones all over, the frame on it, the glass, and a
// shield with its shadow at each of the `middles`.
function draw(frame, { mask, glass, parts }, rows, { dx = 0, dy = 0, middles = [], over, hides = 0.7 } = {}) {
  const flat = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255),
    first = 284;
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      const i = y * WIDTH + x,
        art = y < 865 && x > 40 && x < 632 ? 60 + 50 * Math.sin(x / 17) * Math.sin(y / 23) : 16;
      for (let k = 0; k < 3; k++) {
        const below = art + k * 12,
          white = (glass[i] / 255) * hides;
        let value = below * (1 - white) + 253 * white;
        // The dark line around the glass.
        if (glass[i] < 128 && y > 580 && y < 862 && x > 76 && x < 625) value = 14;
        if (y < rows && mask[i] < 255) value = frame[i * 4 + k] * (1 - mask[i] / 255) + below * (mask[i] / 255);
        flat[i * 4 + k] = value;
      }
    }
  for (const middle of middles)
    for (let j = 0; j < 88; j++)
      for (let x = 0; x < 110; x++) {
        const from = (first + j) * WIDTH + x,
          to = ((middle + j - 44) * WIDTH + x + 24) * 4,
          own = parts[from] / 255;
        for (let k = 0; k < 3; k++) flat[to + k] = flat[to + k] * (1 - own) + parts[from + 240] * own;
      }
  // The loyalty, black inside.
  for (let y = 826; y < 868; y++)
    for (let x = 556; x < 632; x++) flat.fill(8, (y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3);
  if (over)
    for (let y = over[1]; y < over[3]; y++)
      for (let x = over[0]; x < over[2]; x++) flat.set([30, 60, 210], (y * WIDTH + x) * 4);
  const data = new Uint8ClampedArray(flat.length).fill(255);
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      const from = MoldLayer.clamp(y - dy, 0, HEIGHT - 1) * WIDTH + MoldLayer.clamp(x - dx, 0, WIDTH - 1);
      data.set(flat.subarray(from * 4, from * 4 + 3), (y * WIDTH + x) * 4);
    }
  return data;
}

const print = (more = {}) => ({
  frame: "2015",
  layout: "normal",
  set: "tst",
  border_color: "black",
  type_line: "Legendary Planeswalker — Test",
  released_at: "2022-01-01",
  colors: ["G"],
  ...more,
});

test("only the regular frame of the planeswalkers is one of these", () => {
  const of = (more) => WalkerMolds.of(print(more), print(more));
  assert.deepEqual(of(), [WalkerMolds.NAME]);
  assert.deepEqual(of({ frame_effects: ["legendary"] }), [WalkerMolds.NAME]);
  assert.deepEqual(of({ layout: "transform" }), [WalkerMolds.NAME]);
  assert.deepEqual(of({ frame: "2003" }), [WalkerMolds.NAME]);
  for (const other of [
    { type_line: "Legendary Creature — Test" },
    { border_color: "white" },
    { frame: "1997" },
    { frame: "2003", colors: [] },
    { frame: "2003", frame_effects: ["inverted"] },
    { frame: "2003", set: "ths", collector_number: "209", lang: "pt" },
    { frame_effects: ["showcase"] },
    { frame_effects: ["inverted"] },
    { set: "cmb1" },
    { layout: "split" },
  ])
    assert.deepEqual(of(other), [], JSON.stringify(other));
  // A dark text box hides the art, so a window is enough.
  assert.deepEqual(of({ frame_effects: ["inverted", "etched"] }), ["walker-etched-short", "walker-etched-tall"]);
  assert.deepEqual(of({ set: "otp", frame_effects: ["showcase"] }), ["walker-news"]);
  assert.deepEqual(of({ frame_effects: ["inverted", "etched"], border_color: "borderless" }), []);
  assert.deepEqual(of({ frame_effects: ["inverted", "etched"], type_line: "Legendary Creature — Test" }), []);
  // The other side of a card may be a creature.
  assert.deepEqual(
    WalkerMolds.of(print({ type_line: "Creature // Planeswalker" }), { type_line: "Creature — Elf" }),
    [],
  );
});

test("the type line is the printed one, or is not known", () => {
  const line = "Legendary Planeswalker — Test";
  assert.equal(WalkerMolds.typeOn(print(), 0, line), line);
  assert.equal(WalkerMolds.typeOn(print({ released_at: "2015-07-17" }), 0, line), "Planeswalker — Test");
  assert.equal(WalkerMolds.typeOn(print({ lang: "de" }), 0, line), null);
  assert.equal(
    WalkerMolds.typeOn(print({ lang: "de", printed_type_line: "Legendärer Planeswalker" }), 0, line),
    "Legendärer Planeswalker",
  );
});

test("every colour of the frame has its pictures", async () => {
  for (const [kind, { rows }] of Object.entries(WalkerFrame.KINDS)) {
    await layersOf(kind);
    await layer(`gold-walker-${kind}`);
    // The only one without a colour in the frame of 2003 has no window.
    for (const name of kind === "old" ? "wubrgm" : "wubrgcm") await colour(`walker-${kind}-${name}`, rows);
  }
  await colour("walker-tall-veins", WalkerFrame.KINDS.tall.rows);
  for (const side of ["front", "back"]) await layer(`glass-walker-old-${side}`);
});

test("a frame of two colours goes from one to the other", async () => {
  const { rows } = WalkerFrame.KINDS.short,
    plain = (value) => new Uint8ClampedArray(WIDTH * rows * 4).fill(value),
    both = WalkerFrame.compose(
      { g: plain(40), u: plain(200), m: plain(120) },
      ["g", "u", "m"],
      new Uint8Array(WIDTH * rows),
    );
  assert.equal(pixel(both, 40, 300)[0], 40);
  assert.equal(pixel(both, 630, 300)[0], 200);
  assert.ok(pixel(both, 339, 300)[0] > 90 && pixel(both, 339, 300)[0] < 150);
  assert.deepEqual(WalkerFrame.coloursOf({ colors: ["U", "G"] }), ["u", "g", "m"]);
  assert.deepEqual(WalkerFrame.coloursOf({ colors: ["U", "G", "W"] }), ["m"]);
  assert.deepEqual(WalkerFrame.coloursOf({ colors: [] }), ["c"]);
  // In the frame of 2003 they turn sooner and more slowly, and a back has no gold.
  const old = WalkerFrame.compose({ g: plain(40), u: plain(200) }, ["g", "u"], null, null, "old");
  assert.equal(pixel(old, 180, 300)[0], 40);
  assert.equal(pixel(old, 450, 300)[0], 200);
  assert.ok(Math.abs(pixel(old, 296, 300)[0] - 120) < 10);
  const back = { frame: "2003", card_faces: [{ colors: ["G"] }, { colors: ["B", "G"] }] };
  assert.deepEqual(WalkerFrame.coloursOf(back, 1), ["b", "g"]);
});

test("opens the window of the frame of 2003, in the colours of its scan", async () => {
  const kind = "old",
    { rows } = WalkerFrame.KINDS[kind],
    layers = await layersOf(kind),
    frame = await colour(`walker-${kind}-u`, rows),
    // Printed stronger than most, with a head over the rim and the edge of the bar.
    strong = frame.map((value, i) => (i % 4 === 3 ? 255 : i % 4 === 2 ? value * 1.1 + 6 : value * 0.85)),
    data = draw(strong, layers, rows, { middles: [650, 760], over: [420, 76, 480, 140], hides: 0.57 }),
    place = WalkerFrame.find(data, frame, kind, layers),
    text = "0: Draw a card.\n0: Scry 2.";
  assert.ok(place.score > 0.8, `score ${place.score}`);
  const toned = WalkerFrame.toned(data, frame, kind, layers, place),
    box = WalkerGlass.readBox(data, text, kind, layers, place),
    words = { name: { end: 300, tails: [] }, type: { end: 380, tails: [] }, outline: frame };
  // A rim, a side and the stone beside the window.
  for (const [x, y] of [
    [200, 89],
    [49, 300],
    [33, 420],
  ])
    pixel(toned, x, y)
      .slice(0, 3)
      .forEach((value, k) => {
        const own = pixel(strong, x, y);
        assert.ok(Math.abs(value - own[k]) < 9, `${pixel(toned, x, y)} for ${own}`);
      });
  assert.ok(box, "the glass is not told");
  const cover = WalkerFrame.coverOf(data, toned, kind, layers, place, { ...words, shields: box.shields });
  assert.deepEqual(cover.again, { name: false, type: false });
  WalkerFrame.mend(data, WIDTH, HEIGHT, toned, kind, place, cover);
  for (const y of [79, 83, 86, 89, 91]) {
    const [own, clean] = [pixel(data, 450, y), pixel(strong, 450, y)];
    own.slice(0, 3).forEach((value, k) => assert.ok(Math.abs(value - clean[k]) < 24, `row ${y}: ${own} for ${clean}`));
  }
  WalkerGlass.cut(data, WIDTH, HEIGHT, layers, place, box);
  assert.equal(pixel(data, 330, 300)[3], 0);
  // It hides less of the picture than the one of today.
  const pane = pixel(data, 400, 640);
  assert.ok(pane[3] > 125 && pane[3] < 165, `glass ${pane}`);
});

test("a name known to be whole stays, and art no scan tells from the bar goes", async () => {
  const kind = "old",
    { rows } = WalkerFrame.KINDS[kind],
    layers = await layersOf(kind),
    frame = await colour(`walker-${kind}-u`, rows),
    data = draw(frame, layers, rows, { middles: [650, 760], over: [200, 60, 280, 140] }),
    place = WalkerFrame.find(data, frame, kind, layers),
    words = { name: { end: 300, tails: [] }, type: { end: 380, tails: [] } },
    read = (hidden) => WalkerFrame.coverOf(data, frame, kind, layers, place, { ...words, hidden });
  assert.equal(read({}).again.name, true);
  const kept = read({ name: false });
  assert.equal(kept.again.name, false);
  assert.ok(kept.cover[66 * WIDTH + 240] < 0.05, "a letter is painted over");
  assert.ok(kept.cover[78 * WIDTH + 240] > 0.95, "the art is still there");
  assert.equal(read({ name: true }).again.name, true);
  assert.ok(read({ spots: [[400, 60, 420, 70]] }).cover[65 * WIDTH + 410] > 0.95);
});

test("finds the frame, makes it whole and opens the window behind the glass", async () => {
  const kind = "short",
    { rows, bar } = WalkerFrame.KINDS[kind],
    layers = await layersOf(kind),
    frame = await colour(`walker-${kind}-g`, rows),
    // A head over the title bar and another over the type bar, away from any letter.
    scan = (over) => draw(frame, layers, rows, { dx: 2, dy: -1, middles: [650, 760], over }),
    data = scan([420, 60, 480, 140]),
    place = WalkerFrame.find(data, frame, kind, layers);
  assert.ok(place.score > 0.8, `score ${place.score}`);
  assert.ok(Math.abs(place.dx - 2) < 0.8 && Math.abs(place.dy + 1) < 0.8, `at ${place.dx}, ${place.dy}`);

  const text = "0: Draw a card.\n0: Scry 2.",
    box = WalkerGlass.readBox(data, text, kind, layers, place),
    words = { name: { end: 300, tails: [] }, type: { end: 380, tails: [] } };
  assert.ok(box, "the shields are not found");
  [650, 760].forEach((middle, n) => assert.ok(Math.abs(box.shields[n] - middle) < 3, `shield at ${box.shields[n]}`));
  assert.equal(
    WalkerGlass.readBox(data, "+1: Draw a card.\n−2: Scry 2.\n−7: Win.\n0: Draw.", kind, layers, place),
    null,
  );

  const cover = WalkerFrame.coverOf(data, frame, kind, layers, place, { ...words, shields: box.shields });
  assert.deepEqual(cover.again, { name: false, type: false });
  WalkerFrame.mend(data, WIDTH, HEIGHT, frame, kind, place, cover);
  const [bar1, bar2] = [pixel(data, 452, 74), pixel(frame, 450, 75)];
  bar1.slice(0, 3).forEach((value, k) => assert.ok(Math.abs(value - bar2[k]) < 14, `bar ${bar1} for ${bar2}`));

  WalkerGlass.cut(data, WIDTH, HEIGHT, layers, place, box);
  assert.equal(pixel(data, 330, 300)[3], 0);
  assert.equal(pixel(data, 330, bar + 20)[3], 255);
  assert.equal(pixel(data, 330, 12)[3], 255);
  // White glass, and what is seen through it is the new picture alone.
  const pane = pixel(data, 400, 640);
  assert.ok(pane[3] > 140 && pane[3] < 190, `glass ${pane}`);
  assert.ok(Math.min(...pane.slice(0, 3)) > 245, `glass ${pane}`);

  // Over the letters of the name the bar is cleared, to write them again.
  const hidden = scan([200, 40, 280, 140]),
    again = WalkerFrame.coverOf(
      hidden,
      frame,
      kind,
      layers,
      WalkerFrame.find(hidden, frame, kind, layers),
      words,
    ).again;
  assert.deepEqual(again, { name: true, type: false });
});

test("the letters of the abilities stay as dark as they are printed", async () => {
  const kind = "short",
    { rows } = WalkerFrame.KINDS[kind],
    layers = await layersOf(kind),
    frame = await colour(`walker-${kind}-g`, rows),
    data = draw(frame, layers, rows, { middles: [650, 760] }),
    plain = data.slice();
  // Letters like the ones of a scan: thick strokes, thin ones that are half of a pixel, and
  // between them the soft edge of both.
  const strokes = [];
  for (let y = 612; y < 800; y += 14)
    for (let x = 180; x < 560; x += 9) {
      // No ink is as dark all over.
      const thin = (x / 9) % 3 < 1,
        ink = 2 + ((x / 9) % 4) * 9;
      for (let j = 0; j < 9; j++) {
        const at = (x + (y + j) * WIDTH) * 4;
        for (const [a, part] of thin
          ? [[0, 0.55]]
          : [
              [-1, 0.3],
              [0, 1],
              [1, 0.45],
            ])
          for (let k = 0; k < 3; k++) data[at + a * 4 + k] = ink * part + plain[at + a * 4 + k] * (1 - part);
        strokes.push({ at, thin, ink });
      }
    }
  const printed = data.slice(),
    box = WalkerGlass.readBox(data, "0: Draw a card.\n0: Scry 2.", kind, layers, {
      ...WalkerFrame.find(data, frame, kind, layers),
    });
  assert.ok(box);
  WalkerGlass.cut(data, WIDTH, HEIGHT, layers, box.place, box);
  // Over a light, a usual and a dark picture.
  for (const picture of [225, 120, 25]) {
    const over = (at) => (data[at] * data[at + 3] + picture * (255 - data[at + 3])) / 255,
      thick = strokes.filter(({ thin }) => !thin).map(({ at }) => over(at) - printed[at]);
    assert.ok(Math.max(...thick) <= 3, `a stroke is ${Math.max(...thick)} lighter over ${picture}`);
    // The thin ones are as strong beside the glass around them as they were.
    const part = (light, glass, ink) => (glass - light) / (glass - ink),
      kept = strokes
        .filter(({ thin }) => thin)
        .map(({ at, ink }) => part(over(at), over(at - 16), ink) / part(printed[at], plain[at], ink))
        .sort((a, b) => a - b);
    assert.ok(kept[kept.length >> 1] > 0.92, `thin strokes keep ${kept[kept.length >> 1]} over ${picture}`);
  }
});

test("a glass that shows more of the art than it should is left alone", async () => {
  const kind = "short",
    { rows } = WalkerFrame.KINDS[kind],
    layers = await layersOf(kind),
    frame = await colour(`walker-${kind}-g`, rows),
    data = draw(frame, layers, rows, { middles: [650, 760] }),
    text = "0: Draw a card.\n0: Scry 2.",
    place = WalkerFrame.find(data, frame, kind, layers);
  assert.ok(WalkerGlass.readBox(data, text, kind, layers, place));
  for (let y = 700; y < 740; y++)
    for (let x = 250; x < 500; x++) for (let k = 0; k < 3; k++) data[(y * WIDTH + x) * 4 + k] = 112;
  assert.equal(WalkerGlass.readBox(data, text, kind, layers, place), null);
});
