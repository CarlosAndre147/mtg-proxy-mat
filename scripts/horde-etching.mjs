// One of the prints of the mat of the horde (img/modes/horde-ink-a*.webp), from two etchings
// of a churchyard that are in the public domain:
//   node scripts/horde-etching.mjs [folder where the two scans are kept]
// Henry Farrer, "The Cooke Monument in St. Paul's Churchyard" (1876) and "St. Paul's Chapel,
// New York" (1877), both from "Scenes of Old New York", The Metropolitan Museum of Art, The
// Edward W. C. Arnold Collection, Bequest of Edward W. C. Arnold, 1954 (objects 380991 and
// 380993, marked as public domain in the museum's open access record). The scans are asked
// from the museum once and kept. The paper is taken away, what is left is one ink, and each
// plate stands at one end of a wide frieze and thins out towards the middle, where the cards lie.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

const kept = process.argv[2] || path.join(os.tmpdir(), "horde-etching");
fs.mkdirSync(kept, { recursive: true });
const PLATES = {
  monument: "https://images.metmuseum.org/CRDImages/dp/original/DP818548.jpg",
  chapel: "https://images.metmuseum.org/CRDImages/dp/original/DP818547.jpg",
};
async function scan(name) {
  const file = path.join(kept, name + ".jpg");
  if (!fs.existsSync(file)) {
    const answer = await fetch(PLATES[name], { headers: { "user-agent": "Mozilla/5.0 print-maker" } });
    if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
    fs.writeFileSync(file, Buffer.from(await answer.arrayBuffer()));
  }
  return file;
}

// The ink of a part of a plate, 0 to 1, at the size asked: the paper is its own blurred
// self, so stains and the tone of the plate go with it.
async function inkOf(name, { left, top, width, height }, tall) {
  const wide = Math.round((width / height) * tall),
    cut = sharp(await scan(name))
      .extract({ left, top, width, height })
      .greyscale(),
    lines = await cut.clone().resize(wide, tall, { kernel: "lanczos3" }).raw().toBuffer(),
    paper = await cut
      .clone()
      .resize(Math.round(wide / 4), Math.round(tall / 4))
      .blur(24)
      .resize(wide, tall)
      .raw()
      .toBuffer(),
    ink = new Float32Array(wide * tall);
  for (let at = 0; at < ink.length; at++) ink[at] = Math.max(0, 1 - lines[at] / Math.max(1, paper[at]));
  return { ink, wide, tall };
}
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// `blocks` are plates laid on the cloth; each fades from `from` to `to`, in pixels of the frieze.
async function frieze(file, WIDE, TALL, blocks) {
  const alpha = new Float32Array(WIDE * TALL);
  for (const block of blocks) {
    const { ink, wide, tall } = await inkOf(block.plate, block.cut, block.tall || TALL);
    for (let y = 0; y < tall; y++)
      for (let x = 0; x < wide; x++) {
        const px = block.x + x,
          py = (block.y || 0) + y;
        if (px < 0 || px >= WIDE || py < 0 || py >= TALL) continue;
        // Towards the middle the lines get thinner until only the darkest are left.
        const keep =
            smooth(block.to, block.from, px) *
            (block.start == null ? 1 : smooth(block.start, block.start + 220, px)) *
            smooth(TALL, TALL - block.foot, py),
          value = ink[y * wide + x] * (0.35 + 0.65 * keep) - (1 - keep) * 0.3;
        alpha[py * WIDE + px] = Math.max(alpha[py * WIDE + px], smooth(0.07, 0.32, value));
      }
  }
  const out = Buffer.alloc(WIDE * TALL * 4);
  for (let at = 0; at < alpha.length; at++) out[at * 4 + 3] = Math.round(alpha[at] * 15) * 17;
  await sharp(out, { raw: { width: WIDE, height: TALL, channels: 4 } })
    .webp({ lossless: true, effort: 6 })
    .toFile(file);
  console.log(file, fs.statSync(file).size);
}

// The table of a desk: the monument and its tree at the left end, the chapel among its
// trees further on, before the two piles of the horde.
await frieze("img/modes/horde-ink-a.webp", 3840, 690, [
  { plate: "monument", cut: { left: 170, top: 330, width: 2300, height: 1900 }, x: 0, from: 600, to: 840, foot: 60 },
  {
    plate: "chapel",
    cut: { left: 290, top: 230, width: 2270, height: 1900 },
    x: 2180,
    start: 2180,
    from: 2800,
    to: 3000,
    foot: 60,
  },
]);
// A phone held upright: the chapel alone, behind where the first cards come to lie.
await frieze("img/modes/horde-ink-a-phone.webp", 1170, 555, [
  { plate: "chapel", cut: { left: 290, top: 230, width: 2270, height: 1900 }, x: 30, from: 520, to: 690, foot: 50 },
]);
