// Says which recent sets have a frame that no mold is good for (docs/card-frames.md):
//   node scripts/check-molds.mjs [--days 90]      what came out since then, or will soon
//   node scripts/check-molds.mjs fin eoe          these sets
// It ends with 1 when there is a new one, with 0 when there is none, and with 2 when it could
// not tell. The ones in scripts/molds/reviewed.json are not new. It asks Scryfall for a few
// pages of a search, and for a few scans of each kind of frame that a mold may fit.
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { looksIn, report, some } from "./molds/frames.mjs";
import { readScans, search, sidesOf } from "./molds/scryfall.mjs";
import { CardMolds, moldOf, needsMold } from "./molds/site.mjs";

const SAMPLE = 6,
  LEAST_CARDS = 5,
  HOUR = 60 * 60 * 1000,
  // What a frame out of the usual has, for Scryfall.
  FRAMES = "(is:showcase or is:extendedart or border:borderless or is:fullart)";

async function check() {
  const { values: options, positionals } = parseArgs({
      allowPositionals: true,
      options: { days: { type: "string", default: "90" } },
    }),
    since = new Date(Date.now() - Number(options.days) * 24 * HOUR).toISOString().slice(0, 10),
    which = positionals.length ? `(${positionals.map((set) => `e:${set}`).join(" or ")})` : `date>=${since}`,
    reviewed = JSON.parse(await readFile(new URL("./molds/reviewed.json", import.meta.url), "utf8")),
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
  const { text, news } = report(kinds, reviewed, LEAST_CARDS);
  console.log(
    `${positionals.length ? positionals.join(", ") : `Sets since ${since}`}: ${prints.length} cards with a frame of their own.\n\n${text}`,
  );
  if (news) console.log("\nnpm run make-mold <set> tries to make them, and docs/card-frames.md says how to go on.");
  return news ? 1 : 0;
}

process.exitCode = await check().catch((error) => {
  console.error(error.message);
  return 2;
});
