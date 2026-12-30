// Draws the paper of the sheets: img/paper.webp and img/paper-dark.webp. Uncoated paper
// has no pattern, only the fibres of the pulp lying in every direction. They are written
// in black and white with transparency, so the color of the sheet stays in the CSS
// (--paper), and those that leave by one side come in by the other.
import { writeFile } from "node:fs/promises";
import sharp from "sharp";

const SIZE = 512,
  STEP = 4; // fewer tones make a lighter file, and nobody sees the difference

function fibres(seed, strength) {
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tones = new Float32Array(SIZE * SIZE);
  const draw = (length, tone, curl) => {
    const bend = (random() - 0.5) * curl;
    let x = random() * SIZE,
      y = random() * SIZE,
      angle = random() * 2 * Math.PI;
    for (let i = 0; i < length; i++) {
      x += Math.cos(angle);
      y += Math.sin(angle);
      angle += bend;
      const left = Math.floor(x),
        top = Math.floor(y),
        ink = tone * Math.sin((Math.PI * (i + 0.5)) / length); // thin ends
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ]) {
        const part = Math.abs(1 - dx - (x - left)) * Math.abs(1 - dy - (y - top));
        tones[((top + dy + SIZE) % SIZE) * SIZE + ((left + dx + SIZE) % SIZE)] += ink * part;
      }
    }
  };
  const tone = (from, more) => (random() < 0.6 ? -1 : 1) * strength * (from + random() * more);
  for (let i = 0; i < 7000; i++) draw(3 + random() * 6, tone(4, 5), 0.5);
  for (let i = 0; i < 900; i++) draw(9 + random() * 28, tone(5, 9), 0.16);
  return tones;
}

for (const [file, seed, strength] of [
  ["img/paper.webp", 11, 1],
  ["img/paper-dark.webp", 23, 0.85],
]) {
  const pixels = Buffer.alloc(SIZE * SIZE * 4);
  fibres(seed, strength).forEach((tone, i) => {
    pixels.fill(tone > 0 ? 255 : 0, i * 4, i * 4 + 3);
    pixels[i * 4 + 3] = Math.min(255, Math.round(Math.abs(tone) / STEP) * STEP);
  });
  const image = sharp(pixels, { raw: { width: SIZE, height: SIZE, channels: 4 } });
  await writeFile(file, await image.webp({ lossless: true, effort: 6 }).toBuffer());
}
