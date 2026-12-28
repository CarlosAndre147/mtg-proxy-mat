// The kinds of frame that no mold is good for, among recent sets or the given ones. It asks
// for a few pages of a search, and for a few scans of each kind that a mold may fit.
import { readFile } from "node:fs/promises";
import { looksIn, some } from "./frames.mjs";
import { readScans, search, sidesOf } from "./scryfall.mjs";
import { CardMolds, moldOf, needsMold } from "./site.mjs";

export const LEAST_CARDS = 5;

const SAMPLE = 6,
  HOUR = 60 * 60 * 1000,
  // What a frame out of the usual has, for Scryfall.
  FRAMES = "(is:showcase or is:extendedart or border:borderless or is:fullart)";

export const REVIEWED = new URL("./reviewed.json", import.meta.url);
export const readReviewed = async (file = REVIEWED) => JSON.parse(await readFile(file, "utf8"));

// { title, kinds }: what was looked at, and its kinds of frame with how many of the cards of
// each are `without` a mold.
export async function findKinds({ days = 90, sets = [] } = {}) {
  const since = new Date(Date.now() - days * 24 * HOUR).toISOString().slice(0, 10),
    which = sets.length ? `(${sets.map((set) => `e:${set}`).join(" or ")})` : `date>=${since}`,
    prints = await search(`${which} game:paper lang:en ${FRAMES}`, { pages: 16, keep: HOUR }),
    kinds = looksIn(prints.flatMap(sidesOf).filter(needsMold));
  for (const kind of kinds) {
    // Without a mold to try there is nothing to look for on the scans.
    const tried = kind.sides.filter(({ print, side }) => CardMolds.of(print, side).length),
      sample = await readScans(some(tried, SAMPLE));
    let without = 0;
    for (const scan of sample) if (!(await moldOf(scan))) without++;
    // One card alone may have a figure over its frame.
    const share = without > 1 || without === sample.length ? without / Math.max(1, sample.length) : 0;
    kind.without = kind.sides.length - tried.length + Math.round(share * tried.length);
  }
  return {
    title: `${sets.length ? sets.join(", ") : `Sets since ${since}`}: ${prints.length} cards with a frame of their own.`,
    kinds,
  };
}
