// Updates the precon catalog from MTGJSON:
//   data/precons-index.json       the list for search (name, code, type…)
//   data/precons-signatures.json  what automatic identification compares
//   data/precons/<file>.json      one per precon, downloaded only when used
// and what the pages about them show (precons-pages.mjs).
// --refresh downloads the existing ones again, otherwise only new ones.
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readSets, saveModes, savePages } from "./precons-pages.mjs";
const require = createRequire(import.meta.url);
const PreconIndex = require("../src/core/precon-index.js");
const ProxyCore = require("../src/core/core.js");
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
const readJson = async (file) => {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
};

export const slim = (d, meta, fileName) => {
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
  return {
    name: d.name,
    code: d.code,
    fileName,
    type: d.type,
    source: meta.source || base + "decks/" + fileName + ".json",
    cards,
    tokens: (d.tokens || [])
      .filter((c) => !c.side || c.side === "a")
      .map((c) => ({
        name: c.name,
        qty: c.count || 1,
        set: c.setCode.toLowerCase(),
        cn: c.number,
        ...(c.identifiers?.scryfallId ? { id: c.identifiers.scryfallId } : {}),
      })),
  };
};

// Writes all three from the references. `updated` only changes with the content,
// so the weekly workflow does not commit a new date on its own.
export async function save(dir, references, today) {
  const decks = [...references].sort((a, b) => a.name.localeCompare(b.name));
  const names = new Map();
  for (const deck of decks)
    for (const card of deck.cards) {
      const name = ProxyCore.baseName(card.name),
        hash = PreconIndex.hash(name);
      if (names.has(hash) && names.get(hash) !== name)
        throw Error(`hash collision: ${names.get(hash)} and ${name}`);
      names.set(hash, name);
    }
  await mkdir(`${dir}/precons`, { recursive: true });
  const digest = createHash("sha256");
  const wanted = new Set();
  for (const deck of decks) {
    const text = JSON.stringify(deck);
    digest.update(text);
    wanted.add(`${deck.fileName}.json`);
    const file = `${dir}/precons/${deck.fileName}.json`;
    if ((await readFile(file, "utf8").catch(() => "")) !== text)
      await writeFile(file, text);
  }
  for (const file of await readdir(`${dir}/precons`))
    if (!wanted.has(file)) await rm(`${dir}/precons/${file}`);
  const version = digest.digest("hex").slice(0, 16);
  const previous = await readJson(`${dir}/precons-index.json`);
  const updated = previous?.version === version ? previous.updated : today;
  await writeFile(
    `${dir}/precons-index.json`,
    JSON.stringify({
      updated,
      version,
      decks: decks.map((d) => ({
        name: d.name,
        code: d.code,
        type: d.type,
        count: d.cards.reduce((n, c) => n + c.qty, 0),
        fileName: d.fileName,
      })),
    }),
  );
  await writeFile(
    `${dir}/precons-signatures.json`,
    JSON.stringify({ version, ...PreconIndex.encode(decks) }),
  );
}

async function update() {
  const index = await get(base + "DeckList.json");
  // Physical decks only: omit digital products, land bundles and promotional card packs.
  const physical = index.data.filter(
    (d) =>
      !/(Arena|MTGO|Historic Brawl|Shandalar|Addon|Bundle Land|Toolkit|Welcome Booster|Secret Lair|Promos|Booster Battle)/i.test(
        d.type,
      ),
  );
  // A broken DeckList must not wipe the catalog.
  const known = (await readJson("data/precons-index.json"))?.decks || [];
  if (physical.length < known.length * 0.9)
    throw Error(`DeckList returned ${physical.length} of ${known.length}`);
  const references = new Map();
  for (const deck of known) {
    const saved = await readJson(`data/precons/${deck.fileName}.json`);
    if (saved) references.set(deck.fileName, saved);
  }
  const pending = physical.filter(
    (d) => process.argv.includes("--refresh") || !references.has(d.fileName),
  );
  let cursor = 0,
    done = 0,
    missing = 0;
  async function worker() {
    while (cursor < pending.length) {
      const meta = pending[cursor++];
      try {
        const { data } = await get(base + "decks/" + meta.fileName + ".json");
        const deck = slim(data, meta, meta.fileName);
        if (!/^[^/\\:*?"<>|.][^/\\:*?"<>|]*$/.test(meta.fileName))
          throw Error("file name refused");
        if (deck.cards.length) references.set(meta.fileName, deck);
      } catch (e) {
        missing++;
        console.error(meta.fileName, e.message);
      }
      if (++done % 100 === 0) console.log(`${done}/${pending.length}`);
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  await save(
    "data",
    references.values(),
    new Date().toISOString().slice(0, 10),
  );
  const kept = physical
      .filter((d) => references.has(d.fileName))
      .map((d) => ({ ...d, count: references.get(d.fileName).cards.reduce((n, c) => n + c.qty, 0) })),
    sets = await readSets({ get, base });
  await savePages({ get, base, decks: kept, sets, file: "data/precons-pages.json" });
  await saveModes({ get, base, decks: kept, sets, file: "data/precons-modes.json" });
  console.log(
    JSON.stringify({ decks: references.size, new: pending.length, missing }),
  );
}

if (process.argv[1]?.endsWith("update-precons.mjs")) await update();
