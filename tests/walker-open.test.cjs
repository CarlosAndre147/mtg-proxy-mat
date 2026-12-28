"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const sharp = require("sharp");
const MoldLayer = require("../src/core/mold-layer.js");
const WalkerFrame = require("../src/core/walker-frame.js");
const WalkerGlass = require("../src/core/walker-glass.js");
const WalkerOpen = require("../src/core/walker-open.js");
const WalkerMolds = require("../src/core/molds-walkers.js");

const { WIDTH, HEIGHT } = MoldLayer,
  PICTURES = path.join(__dirname, "../img/molds"),
  TEXT = "0: Draw a card.\n0: Scry 2.";

const gray = async (name, height = HEIGHT) => {
  const { data, info } = await sharp(path.join(PICTURES, `${name}.png`))
    .toColourspace("b-w")
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [WIDTH, height], name);
  return Uint8Array.from({ length: WIDTH * height }, (_, i) => data[i * info.channels]);
};
const layersOf = async (kind) => {
  const shape = await gray(`walker-open-${kind}`);
  return {
    mask: WalkerOpen.maskOf({ shape }),
    glass: await gray(`glass-walker-${kind}`),
    parts: await gray("walker-parts"),
    shape,
    feet: await gray("walker-open-feet", 1000),
  };
};
const greenFrame = async (kind) => {
  const { data } = await sharp(path.join(PICTURES, `walker-${kind}-g.webp`))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return new Uint8ClampedArray(data);
};
const pixel = (data, x, y) => [...data.subarray((y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 4)];

// Letters of a kind, thick and apart, on a strip as the app draws the ones of a line.
function letters(from, to) {
  const drawn = new Uint8Array(WIDTH * 50);
  for (let n = 0, x = from; x + 9 < to; n++, x += 13 + ((n * 5) % 4))
    for (let y = 14; y < 34; y++)
      for (let a = 0; a < 9; a++)
        // An upright and one arm, higher or lower on each.
        if (a < 4 || Math.abs(y - 16 - ((n * 7) % 16)) < 2) drawn[y * WIDTH + x + a] = 255;
  return drawn;
}

// A card without a border: the art all over it, the frame on the art, the glass and the shields.
// `over` paints a part of the art over all of it.
function draw(frame, { shape, glass, parts, feet }, kind, words, { over, middles = [650, 760] } = {}) {
  const { rows, bar } = WalkerFrame.KINDS[kind],
    data = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255),
    // The foot that has a stamp.
    body = Uint8Array.from(shape);
  body.set(feet.subarray(0, 100 * WIDTH), 795 * WIDTH);
  body.fill(255, 895 * WIDTH);
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      const i = y * WIDTH + x,
        art = (y < 850 ? 70 : 20) + 35 * Math.sin(x / 47) * Math.sin(y / 53),
        // The frame is around the glass too.
        part = MoldLayer.clamp(0.5 - (body[i] - 128) / 14, 0, 1) * (1 - glass[i] / 255),
        white = (glass[i] / 255) * 0.7,
        row = Math.min(y, rows - 8) * WIDTH + (y < rows - 8 ? x : x < 339 ? 60 : 627);
      for (let k = 0; k < 3; k++) {
        const under = art + k * 10;
        let value = under * (1 - white) + 253 * white;
        value += (frame[row * 4 + k] * 0.87 + under * 0.13 - value) * part;
        // The dark line around the glass.
        if (glass[i] < 128 && y > bar + 56 && [-2, 2, 2 * WIDTH, -2 * WIDTH].some((step) => glass[i + step] > 128))
          value = 14;
        data[i * 4 + k] = value;
      }
    }
  for (const [drawn, top] of words)
    for (let i = 0; i < drawn.length; i++)
      if (drawn[i]) data.fill(18, (i + top * WIDTH) * 4, (i + top * WIDTH) * 4 + 3);
  for (const middle of middles)
    for (let j = 0; j < 88; j++)
      for (let x = 0; x < 110; x++) {
        const from = (284 + j) * WIDTH + x,
          to = ((middle + j - 44) * WIDTH + x + 24) * 4,
          own = parts[from] / 255;
        for (let k = 0; k < 3; k++) data[to + k] = data[to + k] * (1 - own) + parts[from + 240] * own;
      }
  for (let y = 826; y < 868; y++)
    for (let x = 556; x < 632; x++) data.fill(8, (y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3);
  if (over)
    for (let y = over[1]; y < over[3]; y++)
      for (let x = over[0]; x < over[2]; x++) data.set([40, 70, 215], (y * WIDTH + x) * 4);
  return data;
}

async function card(kind, more) {
  const { bar } = WalkerFrame.KINDS[kind],
    layers = await layersOf(kind),
    frame = await greenFrame(kind),
    name = letters(57, 300),
    type = letters(57, 400),
    data = draw(
      frame,
      layers,
      kind,
      [
        [name, 36],
        [type, bar + 3],
      ],
      more,
    ),
    place = WalkerFrame.find(data, frame, kind, layers),
    box = WalkerGlass.readBox(data, TEXT, kind, layers, place),
    said = {
      name: { end: 300, tails: [], drawn: name },
      type: { end: 400, tails: [], drawn: type },
      starts: { name: 57, type: 57 },
      mana: [],
      drawings: {},
      signs: {},
      dotted: false,
    };
  assert.ok(box, "the shields are not found");
  return { data, frame, kind, layers, place, box, said, bar };
}
const read = ({ data, frame, kind, layers, place, box, said }, more) =>
  WalkerOpen.read(data, frame, kind, layers, place, box, ["g"], { ...said, ...more });

const print = (more = {}) => ({
  frame: "2015",
  layout: "normal",
  set: "tst",
  collector_number: "1",
  border_color: "borderless",
  type_line: "Legendary Planeswalker — Test",
  ...more,
});

test("the borderless planeswalkers in the usual frame have a window", () => {
  const of = (more) => WalkerMolds.of(print(more), print(more));
  for (const usual of [{}, { frame_effects: ["inverted"] }, { layout: "transform" }, { layout: "reversible_card" }])
    assert.deepEqual(of(usual), [WalkerMolds.NAME], JSON.stringify(usual));
  for (const other of [
    { type_line: "Legendary Creature — Test" },
    { frame: "2003" },
    { full_art: true },
    { layout: "modal_dfc" },
    { frame_effects: ["showcase"] },
    { set: "one" },
    { security_stamp: "triangle" },
    { flavor_name: "Other" },
    { set: "unf", collector_number: "527" },
  ])
    assert.deepEqual(of(other), [], JSON.stringify(other));
  // One with the art over the abilities on one of its sides only.
  const faces = [{ type_line: "Legendary Planeswalker — Ugin" }, { type_line: "Legendary Planeswalker — Ugin" }],
    both = print({ set: "tdm", collector_number: "382", layout: "reversible_card", card_faces: faces });
  assert.deepEqual(
    faces.map((face) => WalkerMolds.of(both, face).length),
    [0, 1],
  );
});

test("the lines the art hides are known for some editions, in English", () => {
  assert.deepEqual(WalkerMolds.hiddenOn({ set: "neo", collector_number: "306" }), { name: true });
  assert.deepEqual(WalkerMolds.hiddenOn({ set: "blc", collector_number: "73", lang: "en" }), { name: false });
  assert.deepEqual(WalkerMolds.hiddenOn({ set: "neo", collector_number: "306", lang: "fr" }), {});
  assert.deepEqual(WalkerMolds.hiddenOn(print()), {});
  assert.deepEqual(WalkerMolds.hiddenOn({ set: "isd", collector_number: "181" }), { name: false });
  assert.ok(WalkerMolds.hiddenOn({ set: "isd", collector_number: "181" }, 1).spots.length);
});

for (const kind of ["short", "tall"])
  test(`opens the window of a borderless one, ${kind}`, async () => {
    const one = await card(kind),
      { data, bar } = one,
      printed = data.slice();
    assert.ok(one.place.score > 0.7, `score ${one.place.score}`);
    const cover = read(one);
    assert.ok(cover, "taken for one with art over its abilities");
    assert.deepEqual(cover.again, { name: false, type: false });

    WalkerOpen.mend(data, WIDTH, HEIGHT, cover);
    WalkerOpen.cut(data, WIDTH, HEIGHT, cover);
    // The picture goes to the edges of the card and between the bars.
    for (const [x, y] of [
      [4, 4],
      [668, 300],
      [330, 300],
      [12, 700],
    ])
      assert.equal(pixel(data, x, y)[3], 0, `at ${x}, ${y}`);
    // The frame hides most of it, and the bars a little less.
    assert.ok(pixel(data, 339, 87)[3] > 205, `stroke ${pixel(data, 339, 87)}`);
    const plain = pixel(data, 480, 58);
    assert.ok(plain[3] > 150 && plain[3] < 250, `bar ${plain}`);
    const pane = pixel(data, 400, 640);
    assert.ok(pane[3] > 140 && pane[3] < 190 && Math.min(...pane.slice(0, 3)) > 245, `glass ${pane}`);
    // The letters are as they were, over a light picture and over a dark one.
    let count = 0;
    for (const [drawn, top] of [
      [one.said.name.drawn, 36],
      [one.said.type.drawn, bar + 3],
    ])
      for (let i = 0; i < drawn.length; i++) {
        const inside = [0, -1, 1, -WIDTH, WIDTH].every((step) => drawn[i + step]),
          at = (i + top * WIDTH) * 4;
        if (!inside) continue;
        count++;
        for (const picture of [220, 20]) {
          const seen = (data[at] * data[at + 3] + picture * (255 - data[at + 3])) / 255;
          assert.ok(Math.abs(seen - printed[at]) < 26, `a letter is ${seen} for ${printed[at]} over ${picture}`);
        }
      }
    assert.ok(count > 100);
  });

test("a line the art goes over is written again, and only that one", async () => {
  const hidden = await card("short", { over: [150, 20, 230, 100] }),
    cover = read(hidden);
  assert.deepEqual(cover.again, { name: true, type: false });
  // Where it was there is the clean bar now, as it is beside it.
  WalkerOpen.mend(hidden.data, WIDTH, HEIGHT, cover);
  const [was, beside] = [pixel(hidden.data, 190, 60), pixel(hidden.data, 480, 60)];
  was.forEach((value, k) => assert.ok(Math.abs(value - beside[k]) < 16, `${was} beside ${beside}`));
  // What is known of an edition goes before what its scan says.
  assert.deepEqual(read(await card("short"), { hidden: { name: true } }).again, { name: true, type: false });
});

test("art over the abilities is not opened", async () => {
  assert.equal(read(await card("short", { over: [300, 690, 360, 730] })), null);
});
