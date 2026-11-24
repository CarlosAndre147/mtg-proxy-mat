import { mkdir, readFile, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
const base = "https://mtgjson.com/api/v5/";
const get = async (url) => {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(45000) });
      if (!r.ok) throw Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      if (attempt === 2) throw e;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
};
await mkdir("data", { recursive: true });
const index = await get(base + "DeckList.json");
// Physical decks only: omit digital products, land bundles and promotional card packs.
const physical = index.data.filter(
  (d) =>
    !/(Arena|MTGO|Historic Brawl|Shandalar|Addon|Bundle Land|Toolkit|Welcome Booster|Secret Lair|Promos|Booster Battle)/i.test(
      d.type,
    ),
);
let previous;
try {
  previous = JSON.parse(await readFile("data/precons.json", "utf8"));
} catch {}
const completed = new Map((previous?.decks || []).map((d) => [d.fileName, d]));
const pending = physical.filter(
  (d) => process.argv.includes("--refresh") || !completed.has(d.fileName),
);
let cursor = 0,
  done = 0;
const failures = [];
async function worker() {
  while (cursor < pending.length) {
    const meta = pending[cursor++];
    try {
      const { data: d } = await get(base + "decks/" + meta.fileName + ".json");
      const cards = [];
      for (const [board, section] of [
        [d.commander, "commander"],
        [d.mainBoard, "mainboard"],
        [d.sideBoard, "sideboard"],
      ])
        for (const c of board || []) {
          if (c.side && c.side !== "a") continue;
          if (c.isOversized || c.isOnlineOnly) continue;
          cards.push({
            name: c.name,
            qty: c.count,
            section,
            set: c.setCode.toLowerCase(),
            cn: c.number,
          });
        }
      if (cards.length)
        completed.set(meta.fileName, {
          name: d.name,
          code: d.code,
          fileName: meta.fileName,
          type: d.type,
          source: meta.source || base + "decks/" + meta.fileName + ".json",
          cards,
          tokens: (d.tokens || [])
            .filter((c) => !c.side || c.side === "a")
            .map((c) => ({
              name: c.name,
              qty: c.count || 1,
              set: c.setCode.toLowerCase(),
              cn: c.number,
              ...(c.identifiers?.scryfallId
                ? { id: c.identifiers.scryfallId }
                : {}),
            })),
        });
    } catch (e) {
      failures.push(meta.fileName);
      console.error(meta.fileName, e.message);
    }
    if (++done % 100 === 0) {
      console.log(`${done}/${pending.length}`);
      await save();
    }
  }
}
async function save() {
  await writeFile(
    "data/precons.json",
    JSON.stringify({
      updated: new Date().toISOString().slice(0, 10),
      source: base + "DeckList.json",
      decks: [...completed.values()].sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
      missing: failures,
    }),
  );
  await writeFile(
    "data/precons.pack.json",
    JSON.stringify({
      compression: "gzip",
      data: gzipSync(await readFile("data/precons.json")).toString("base64"),
    }),
  );
}
await Promise.all(Array.from({ length: 6 }, worker));
await save();
console.log(
  JSON.stringify({ decks: completed.size, missing: failures.length }),
);
