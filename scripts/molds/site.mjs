// What the site does with an edition, asked of its own code: whether it needs a mold, which
// ones it may have and which one fits its scan.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { HEIGHT, SIZE, WIDTH } from "./measure.mjs";

const require = createRequire(import.meta.url);
export const CardMold = require("../../src/core/card-mold.js");
export const CardMolds = require("../../src/core/card-molds.js");
const WalkerMolds = require("../../src/core/molds-walkers.js");
export const ShowcaseMolds = require("../../src/core/molds-showcase.js");
const CustomArt = require("../../src/core/custom-art.js");

export const PICTURES = fileURLToPath(new URL("../../img/molds/", import.meta.url));

// A showcase the site has, as the edition of a set of it: with these in place of its own,
// any other says whether it is a kind of card that molds are for.
const [KNOWN_SET] = ShowcaseMolds.MOLDS["showcase-news"].sets;

// Whether only a mold can open a window on this side. The planeswalkers have a way of their own.
export const needsMold = ({ print, side }) =>
  !CustomArt.frameOf(print, side) &&
  !CardMolds.of(print, side).includes(WalkerMolds.NAME) &&
  (CardMolds.of(print, side).length > 0 ||
    CardMolds.of({ ...print, set: KNOWN_SET, frame_effects: ["showcase"] }, side).length > 0);

const layer = async (name) => {
  const { data, info } = await sharp(`${PICTURES}${name}.png`)
    .toColourspace("b-w")
    .raw()
    .toBuffer({ resolveWithObject: true });
  return Uint8Array.from({ length: SIZE }, (_, i) => data[i * info.channels]);
};
const loaded = new Map();
export function loadMold(name) {
  if (!loaded.has(name))
    loaded.set(
      name,
      (async () => {
        const mold = CardMolds.MOLDS[name];
        return {
          ...mold,
          mask: await layer(name),
          glass: mold.glass && (await layer(`glass-${mold.glass}`)),
          shade: mold.shade && (await layer(`shade-${mold.shade}`)),
          panes: mold.panes && (await layer(`panes-${mold.panes}`)),
          drawn: mold.drawn && (await layer(`drawn-${mold.drawn}`)),
          guides: mold.guides && JSON.parse(readFileSync(`${PICTURES}guides.json`, "utf8"))[mold.guides],
        };
      })(),
    );
  return loaded.get(name);
}

export function withAlpha(rgb) {
  const out = new Uint8ClampedArray((rgb.length / 3) * 4).fill(255);
  for (let i = 0, p = 0; p < rgb.length; i += 4, p += 3) {
    out[i] = rgb[p];
    out[i + 1] = rgb[p + 1];
    out[i + 2] = rgb[p + 2];
  }
  return out;
}

// The mold the site takes for a scan, as { name, score }, or null.
export async function moldOf(scan) {
  const look = CardMold.edgesOf(withAlpha(scan.rgb));
  let best = null;
  for (const name of CardMolds.of(scan.print, scan.side)) {
    const mold = await loadMold(name),
      place = CardMold.find(look, mold, scan.print);
    if (!CardMold.fits(place, mold, look)) continue;
    if (!(best?.score >= place.score)) best = { name, score: place.score };
    if (mold.first) break;
  }
  return best;
}

export { HEIGHT, WIDTH };
