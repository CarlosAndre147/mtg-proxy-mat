"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path");

const img = path.resolve(__dirname, "../img");
let sharp = null;
try {
  sharp = require("sharp");
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}
const load = () => import("../scripts/card-backs.mjs");

test("the backs in the site are the ones the script draws", async () => {
  for (const [name, svg] of Object.entries((await load()).cardBacks()))
    assert.equal(fs.readFileSync(path.join(img, name), "utf8").replace(/\r\n/g, "\n"), svg, name);
});

/* With the five colours painted in one, a back is the same as its mirror. The program that
 * draws it here is up to a tenth of a pixel out along a curve, so each pixel is the mean of
 * several smaller ones. */
test("every back is the same as its mirror", { skip: !sharp && "sharp is not installed" }, async () => {
  const { cardBacks, colorsOf } = await load();
  const WIDTH = 630,
    HEIGHT = 880,
    FINE = 6;
  for (const [name, svg] of Object.entries(cardBacks())) {
    const grey = colorsOf(name).reduce((text, color) => text.replaceAll(`"${color}"`, '"#808080"'), svg);
    const { data, info: size } = await sharp(Buffer.from(grey), { density: 72 * FINE })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.deepEqual([size.width, size.height], [WIDTH * FINE, HEIGHT * FINE]);
    let worst = 0;
    for (let y = 0; y < HEIGHT; y++)
      for (let x = 0; x < WIDTH / 2; x++) {
        let left = 0,
          right = 0;
        for (let j = 0; j < FINE; j++)
          for (let i = 0; i < FINE; i++) {
            const row = (y * FINE + j) * size.width;
            left += data[(row + x * FINE + i) * 3];
            right += data[(row + size.width - 1 - x * FINE - i) * 3];
          }
        worst = Math.max(worst, Math.abs(left - right) / FINE ** 2);
      }
    assert.ok(worst < 6, `${name}: ${worst.toFixed(1)} of 255`);
  }
});
