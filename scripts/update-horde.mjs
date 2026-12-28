// The cards of the horde of zombies as the game needs them (data/horde-zombies.json):
//   node scripts/update-horde.mjs
// One request to Scryfall for the editions named in src/play/horde-cards.js. Only what the
// table reads is kept: names, types, numbers, text and where the pictures are.
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url),
  { HORDES } = require("../src/play/horde-cards.js"),
  lines = HORDES.zombies.list;
const answer = await fetch("https://api.scryfall.com/cards/collection", {
  method: "POST",
  headers: { "content-type": "application/json", accept: "application/json", "user-agent": "proxy-mat/2.0" },
  body: JSON.stringify({ identifiers: lines.map(({ set, number }) => ({ set, collector_number: number })) }),
});
if (!answer.ok) throw Error(`Scryfall answered ${answer.status}`);
const { data, not_found: missing } = await answer.json();
if (missing?.length) throw Error(`Not found: ${JSON.stringify(missing)}`);
const KEEP = ["id", "oracle_id", "name", "layout", "set", "collector_number", "type_line", "mana_cost", "cmc"],
  MORE = ["power", "toughness", "color_identity", "oracle_text"];
const cards = lines.map(({ set, number, name }) => {
  const card = data.find((one) => one.set === set && one.collector_number === number);
  if (!card) throw Error(`${name} is missing`);
  const out = {};
  for (const key of [...KEEP, ...MORE]) if (card[key] != null) out[key] = card[key];
  out.image_uris = { normal: card.image_uris.normal, large: card.image_uris.large };
  return out;
});
fs.writeFileSync(
  "data/horde-zombies.json",
  "[\n" + cards.map((card) => "  " + JSON.stringify(card)).join(",\n") + "\n]\n",
);
console.log(`${cards.length} cards, ${fs.statSync("data/horde-zombies.json").size} bytes`);
