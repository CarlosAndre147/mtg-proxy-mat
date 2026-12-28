"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");
const CardMold = require("../src/core/card-mold.js");
const CardMolds = require("../src/core/card-molds.js");

const { WIDTH, HEIGHT } = CardMold,
  PICTURES = path.join(__dirname, "../img/molds");

const layer = async (name) => {
  const { data, info } = await sharp(path.join(PICTURES, `${name}.png`))
    .toColourspace("b-w")
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [WIDTH, HEIGHT], name);
  return Uint8Array.from({ length: WIDTH * HEIGHT }, (_, i) => data[i * info.channels]);
};
const load = async (name) => {
  const mold = CardMolds.MOLDS[name];
  return { ...mold, mask: await layer(name), glass: mold.glass && (await layer(`glass-${mold.glass}`)) };
};

// A card in the frame of a mold: smooth art, a frame of one colour, and the lines of its
// type bar `drop` lower than on the mold.
function draw(mold, { dx = 0, dy = 0, drop = 0 } = {}) {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255),
    art = CardMold.lay(mold.mask, mold, { dx, dy, drop }, WIDTH, HEIGHT),
    lines = new Set(mold.lines.flatMap(([row]) => [row + dy + drop, row + dy + drop + 1]));
  for (let i = 0; i < art.length; i++) {
    const y = Math.floor(i / WIDTH),
      light = lines.has(y) ? 235 : 40 + art[i] * (90 + 30 * Math.sin((i % WIDTH) / 40));
    data.fill(light, i * 4, i * 4 + 3);
  }
  return data;
}

const edition = (more = {}) => ({
  frame: "2015",
  layout: "normal",
  set: "tst",
  border_color: "black",
  type_line: "Creature — Elf",
  power: "2",
  colors: ["G"],
  ...more,
});

test("finds the extended frame where it lies on the scan", async () => {
  const mold = await load("extended"),
    look = CardMold.edgesOf(draw(mold, { dx: 2, dy: -1, drop: 24 })),
    place = CardMold.find(look, mold);
  for (const [name, value] of Object.entries({ dx: 2, dy: -1, drop: 24 }))
    assert.ok(Math.abs(place[name] - value) <= 1, `${name} at ${place[name]}`);
  assert.ok(CardMold.fits(place, mold, look));
});

test("does not find it on a card that is all art", async () => {
  const mold = await load("extended"),
    data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let i = 0; i < WIDTH * HEIGHT; i++)
    data.fill(120 + 60 * Math.sin((i % WIDTH) / 30) * Math.cos(Math.floor(i / WIDTH) / 40), i * 4, i * 4 + 3);
  const look = CardMold.edgesOf(data);
  assert.equal(CardMold.fits(CardMold.find(look, mold), mold, look), false);
});

test("the picture of an extended card goes from side to side", async () => {
  const mold = await load("extended"),
    area = (drop) => CardMold.areaOf(mold, { dx: 0, dy: 0, drop }),
    [left, top, right, bottom] = area(0);
  assert.deepEqual([left, right], [0, 1]);
  assert.ok(top > 0.05 && top < 0.15, `top at ${top}`);
  assert.ok(bottom > 0.5 && bottom < 0.65, `bottom at ${bottom}`);
  // A lower type bar leaves more room for it.
  assert.ok(area(30)[3] > bottom);
});

test("the picture of a borderless card fills it", async () => {
  const [left, top, right] = CardMold.areaOf(await load("borderless-open"), { dx: 0, dy: 0, drop: 0 });
  assert.deepEqual([left, top, right], [0, 0, 1]);
});

test("the cut takes the art away and keeps the frame", async () => {
  const mold = await load("extended"),
    place = { dx: 0, dy: 0, drop: 0 },
    data = draw(mold, place);
  CardMold.cut(data, WIDTH, HEIGHT, mold, place);
  const opacity = (x, y) => data[(y * WIDTH + x) * 4 + 3];
  assert.equal(opacity(336, 300), 0);
  assert.equal(opacity(336, 925), 255);
});

test("notices art over the title bar", () => {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(90),
    place = { dx: 0, dy: 0 };
  assert.equal(CardMold.isTitleCovered(data, place), false);
  for (let y = 90; y < 112; y++)
    for (let x = 200; x < 420; x += 12) data.fill(230, (y * WIDTH + x) * 4, (y * WIDTH + x + 6) * 4);
  assert.equal(CardMold.isTitleCovered(data, place), true);
});

test("each edition only tries the frames it may have", () => {
  const legend = { type_line: "Legendary Creature — Elf" },
    extended = { frame_effects: ["extendedart"] },
    borderless = { border_color: "borderless" };
  assert.deepEqual(CardMolds.of(edition()), []);
  assert.deepEqual(CardMolds.of(edition(extended)), ["extended"]);
  assert.deepEqual(CardMolds.of(edition({ ...extended, ...legend })), ["extended-crown", "extended"]);
  assert.deepEqual(CardMolds.of(edition(borderless)), ["borderless", "borderless-open"]);
  for (const other of [
    { frame: "2003" },
    { layout: "split" },
    { textless: true },
    { set: "mps", collector_number: "12" },
    { type_line: "Legendary Planeswalker — Jace", frame_effects: ["showcase"] },
  ])
    assert.deepEqual(CardMolds.of(edition({ ...borderless, ...other })), [], JSON.stringify(other));
  // The planeswalkers have a frame of their own.
  assert.deepEqual(CardMolds.of(edition({ ...borderless, type_line: "Legendary Planeswalker — Jace" })), ["walker"]);
});

test("a set with many frames alike goes by the numbers of the cards", () => {
  const { MOLDS, of } = require("../src/core/molds-showcase.js"),
    { sets, only, except } = MOLDS["showcase-deco"],
    has = (collector_number, frame_effects = ["showcase"]) =>
      of({ set: sets[0], collector_number, frame_effects }).includes("showcase-deco");
  // The first and the last of a stretch, and the ones beside it.
  assert.deepEqual(only.snc, ["296-340", "361-405"]);
  assert.deepEqual(
    ["295", "297", "340", "341", "405", "406"].map((number) => has(number)),
    [false, true, true, false, true, false],
  );
  assert.equal(has(except[0]), false);
  assert.equal(has("297", ["showcase", "legendary"]), false);
  // Another set of the same mold has no such list.
  const viking = (set, collector_number) => of({ set, collector_number }).includes("showcase-viking");
  assert.deepEqual([viking("mul", "10"), viking("mul", "11"), viking("khm", "11")], [true, false, true]);
});

test("the Kaladesh Inventions have a mold and no usual frame", () => {
  const invention = { set: "mps", border_color: "borderless", collector_number: "54" };
  assert.deepEqual(CardMolds.of(edition(invention)), ["showcase-inventions"]);
  assert.deepEqual(CardMolds.of(edition({ ...invention, collector_number: "12" })), []);
});

test("the Amonkhet Invocations have a mold and no usual frame", () => {
  const invocation = { set: "mp2", border_color: "borderless", collector_number: "10" };
  assert.deepEqual(CardMolds.of(edition(invocation)), ["showcase-amonkhet"]);
  assert.deepEqual(CardMolds.of(edition({ ...invocation, collector_number: "17" })), []);
});

test("cuts the window a little into the black line around it", () => {
  const cutWith = (wider) => {
    const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255),
      mask = new Uint8Array(WIDTH * HEIGHT);
    for (let y = 200; y < 400; y++) mask.fill(255, y * WIDTH + 100, y * WIDTH + 500);
    CardMold.cut(data, WIDTH, HEIGHT, { mask, wider }, { dx: 0, dy: 0, drop: 0 });
    return [97, 99, 101].map((x) => data[(300 * WIDTH + x) * 4 + 3]);
  };
  assert.deepEqual(cutWith(), [255, 255, 0]);
  assert.deepEqual(cutWith(1), [255, 0, 0]);
});

test("knows what each side has over its text box", () => {
  const faces = [
      { type_line: "Creature — Human", power: "1", colors: ["B"] },
      { type_line: "Creature — Angel", power: "5", colors: ["B"], color_indicator: ["B"] },
    ],
    print = edition({ layout: "transform", card_faces: faces, security_stamp: "oval" });
  assert.deepEqual(CardMolds.shapesOn(print, 0), ["power", "oval", "front", "tab", "tab-power"]);
  assert.deepEqual(CardMolds.shapesOn(print, 1), ["power", "back", "dot"]);
  assert.deepEqual(CardMolds.shapesOn(edition({ power: undefined, colors: ["R", "G"] })), ["pair"]);
  assert.deepEqual(CardMolds.shapesOn(edition({ power: undefined, security_stamp: "triangle" })), ["triangle"]);
});

test("knows the symbols a card has, and the set it is from", () => {
  const print = edition({
    mana_cost: "{2}{G}{G}",
    oracle_text: "{T}, {1}{G}: Put a +1/+1 counter on it.\n{G/U}: It becomes 4/4.",
  });
  assert.deepEqual(CardMolds.signsOn(print), { title: 3, box: 4, runs: [1, 2, 1], colours: "GGU", slashes: 2 });
  assert.deepEqual(CardMolds.signsOn(edition()), { title: 0, box: 0, runs: [], colours: "", slashes: 0 });
  assert.deepEqual(CardMolds.shapesOn(edition({ power: undefined, frame_effects: ["legendary"] })), ["legendary"]);
  assert.deepEqual(CardMolds.setsOn({ set: "sld", collector_number: "1275" }), ["sld 1275", "sld"]);
  assert.deepEqual(CardMolds.setsOn({ set: "plst", collector_number: "ALA-250" }), ["plst ALA-250", "ala"]);
});

test("a size is only given for the cards that have the frame", () => {
  const { MOLDS, of } = require("../src/core/molds-showcase.js"),
    has = (name, set, collector_number, frame_effects = ["showcase", "inverted"]) =>
      of({ set, collector_number, frame_effects }).includes(name);
  for (const [name, { sizes = {} }] of Object.entries(MOLDS))
    for (const [set, [sx, sy, dx, dy]] of Object.entries(sizes)) {
      assert.ok(
        [sx, sy].every((value) => Math.abs(value - 1) < 0.03),
        `${name} ${set}`,
      );
      assert.ok(
        [dx, dy].every((value) => Math.abs(value) < 12),
        `${name} ${set}`,
      );
    }
  // The bonus sheets have the frames of many sets, and The List has the numbers of these.
  assert.deepEqual([has("showcase-neon", "mul", "14"), has("showcase-hedron", "mul", "14")], [true, false]);
  assert.deepEqual([has("showcase-hedron", "sld", "156"), has("showcase-hedron", "sld", "159")], [true, false]);
  assert.deepEqual(
    [has("showcase-hedron", "plst", "ZNR-290"), has("showcase-hedron", "plst", "ZNR-291")],
    [true, false],
  );
  // The numbered foils have their number stamped over the frame.
  assert.deepEqual([has("showcase-guilds", "mul", "165"), has("showcase-guilds", "mul", "165z")], [true, false]);
});

test("picks a clean title bar by the colours of the card", () => {
  const bars = (colors, name = "borderless", more = {}) => CardMolds.barsOf(edition({ colors, ...more }), 0, name);
  assert.deepEqual(bars(["G"]), ["plain-g"]);
  assert.deepEqual(bars(["B", "R"], "borderless-open-crown"), ["crown-b", "crown-r"]);
  assert.deepEqual(bars(["W", "U", "B"], "borderless-crown"), ["crown-m"]);
  assert.deepEqual(bars([], "borderless", { type_line: "Artifact" }), ["plain-a"]);
  // There is none for these.
  assert.deepEqual(bars(["W", "U", "B"]), []);
  assert.deepEqual(bars([], "borderless", { type_line: "Land" }), []);
  assert.deepEqual(bars(["G"], "extended"), []);
});

test("every mold and every bar has its picture", async () => {
  const known = JSON.parse(fs.readFileSync(path.join(PICTURES, "guides.json"), "utf8"));
  for (const [name, { glass, shade, drawn, panes, guides }] of Object.entries(CardMolds.MOLDS)) {
    await layer(name);
    if (glass) await layer(`glass-${glass}`);
    if (shade) await layer(`shade-${shade}`);
    if (drawn) await layer(`drawn-${drawn}`);
    if (panes) await layer(`panes-${panes}`);
    if (guides)
      for (const side of ["left", "right", "top", "bottom"])
        assert.ok(known[guides]?.[side]?.length, `${name} ${side}`);
  }
  for (const kind of ["borderless", "borderless-crown"])
    for (const colors of [["W"], ["U"], ["B"], ["R"], ["G"], ["W", "U", "B"]])
      for (const bar of CardMolds.barsOf(edition({ colors }), 0, kind))
        assert.ok(fs.existsSync(path.join(PICTURES, `${bar}.webp`)), bar);
});
