// The cards of the horde of zombies as the game needs them (data/horde-zombies.json):
//   node scripts/update-horde.mjs
// A few requests to Scryfall for the editions named in src/play/horde-cards.js. Only what the
// table reads is kept: names, types, numbers and text. Where the pictures are is known from
// the id of each card.
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url),
  { HORDES } = require("../src/play/horde-cards.js"),
  lines = HORDES.zombies.list;
const MOST = 75, // cards in each request
  data = [];
for (let at = 0; at < lines.length; at += MOST) {
  if (at) await new Promise((resolve) => setTimeout(resolve, 600));
  const answer = await fetch("https://api.scryfall.com/cards/collection", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", "user-agent": "card-layout-check/1.0" },
    body: JSON.stringify({
      identifiers: lines.slice(at, at + MOST).map(({ set, number }) => ({ set, collector_number: number })),
    }),
  });
  if (!answer.ok) throw Error(`Scryfall answered ${answer.status}`);
  const { data: some, not_found: missing } = await answer.json();
  if (missing?.length) throw Error(`Not found: ${JSON.stringify(missing)}`);
  data.push(...some);
}
const KEEP = ["id", "oracle_id", "name", "set", "collector_number", "type_line", "mana_cost", "cmc"],
  MORE = ["power", "toughness", "color_identity", "oracle_text"];
const cards = lines.map(({ set, number, name }) => {
  const card = data.find((one) => one.set === set && one.collector_number === number);
  if (card?.name !== name) throw Error(`${name} is missing`);
  // The address of its picture is made from its id (horde.js).
  if (!card.image_uris?.normal.includes(`/front/${card.id[0]}/${card.id[1]}/${card.id}.jpg`))
    throw Error(`${name}: picture`);
  return Object.fromEntries([...KEEP, ...MORE].flatMap((key) => (card[key] ? [[key, card[key]]] : [])));
});
fs.writeFileSync(
  "data/horde-zombies.json",
  "[\n" + cards.map((card) => "  " + JSON.stringify(card)).join(",\n") + "\n]\n",
);
console.log(`${cards.length} cards, ${fs.statSync("data/horde-zombies.json").size} bytes`);
