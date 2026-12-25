const { test } = require("node:test"),
  assert = require("node:assert/strict");
const S = require("../server/sharpness.cjs");
let sharp = null;
try {
  sharp = require("sharp");
} catch {}
const options = { skip: !sharp && "sharp não instalado" };

// Cartas desenhadas com blocos no lugar das palavras, para não depender de fonte.
const words = (y, widths) => {
  let x = 70;
  return widths
    .map((w) => {
      const rect = `<rect x="${x}" y="${y}" width="${w}" height="18" fill="#000"/>`;
      x += w + 14;
      return rect;
    })
    .join("");
};
const card = (last, blur) => {
  let image = sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="672" height="936">
      <rect width="672" height="936" fill="#eee"/>
      <rect x="56" y="110" width="560" height="400" fill="#567"/>
      <circle cx="300" cy="300" r="120" fill="#dc8"/>
      ${words(60, [90, 60, 120])}${words(542, [110, 40, 80])}
      ${words(610, [60, 120, 40, 90, 70])}${words(640, [100, 50, 130, 60])}
      ${words(825, last)}</svg>`,
    ),
  );
  if (blur) image = image.blur(blur);
  return image.jpeg({ quality: 95 }).toBuffer();
};
const signal = async (buffer) => {
  const bytes = Buffer.from((await S.measure(sharp, buffer)).sinal, "base64");
  return { card: bytes.subarray(0, 816), box: bytes.subarray(816) };
};
const difference = (a, b) =>
  a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;

test("the text box is read as one channel", options, async () => {
  const pixels = Buffer.alloc(672 * 936, 200);
  const box = await S.textBox(sharp, pixels);
  assert.equal(box.length, S.TEXT_BOX.width * S.TEXT_BOX.height);
  const { card: thumb, box: text } = await signal(await card([80, 80]));
  assert.equal(thumb.length, 24 * 34);
  assert.equal(text.length, 48 * 16);
});

test("text that changes only at the end of the box changes the signal", options, async () => {
  const [a, same, b] = await Promise.all(
    [
      [card([200, 60])],
      [card([200, 60], 0.8)],
      [card([60, 40, 90, 110, 80])],
    ].map(([image]) => image.then(signal)),
  );
  const changed = difference(a.box, b.box),
    blurred = difference(a.box, same.box);
  assert.ok(changed > 8 && changed > 3 * blurred, `${changed} x ${blurred}`);
  // A mudança está no terço de baixo do sinal.
  assert.ok(difference(a.box.subarray(512), b.box.subarray(512)) > 20);
  assert.ok(difference(a.box.subarray(0, 256), b.box.subarray(0, 256)) < 2);
});

test("a blurred scan is soft and measures lower than the sharp one", options, async () => {
  const sharpOne = await S.measure(sharp, await card([200, 60]));
  const blurred = await S.measure(sharp, await card([200, 60], 2));
  assert.equal(sharpOne.borrada, false);
  assert.equal(blurred.borrada, true);
  assert.ok(sharpOne.texto > 1.3 * blurred.texto);
  assert.ok(sharpOne.arte > 1.3 * blurred.arte);
});
