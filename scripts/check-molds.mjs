// Says which recent sets have a frame that no mold is good for (docs/card-frames.md):
//   node scripts/check-molds.mjs [--days 90]      what came out since then, or will soon
//   node scripts/check-molds.mjs fin eoe          these sets
// It ends with 1 when there is a new one, with 0 when there is none, and with 2 when it could
// not tell. The ones in scripts/molds/reviewed.json are not new until they have more cards.
import { parseArgs } from "node:util";
import { LEAST_CARDS, findKinds, readReviewed } from "./molds/check.mjs";
import { report } from "./molds/frames.mjs";

async function check() {
  const { values: options, positionals: sets } = parseArgs({
      allowPositionals: true,
      options: { days: { type: "string", default: "90" } },
    }),
    { title, kinds } = await findKinds({ days: Number(options.days), sets }),
    { text, news } = report(kinds, await readReviewed(), LEAST_CARDS);
  console.log(`${title}\n\n${text}`);
  if (news.length)
    console.log("\nnpm run make-mold <set> tries to make them, and docs/card-frames.md says how to go on.");
  return news.length ? 1 : 0;
}

process.exitCode = await check().catch((error) => {
  console.error(error.message);
  return 2;
});
