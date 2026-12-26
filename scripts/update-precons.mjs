// Atualiza o catálogo de precons a partir do MTGJSON:
//   data/precons-index.json       lista para a busca (nome, código, tipo…)
//   data/precons-signatures.json  o que a identificação automática compara
//   data/precons/<arquivo>.json   um por precon, baixado só quando é usado
// --refresh baixa de novo os que já existem; sem isso, só os novos.
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { savePages } from "./precons-pages.mjs";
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

// Escreve os três a partir das referências. updated só muda quando algo muda,
// para o workflow semanal não commitar uma data nova sozinha.
export async function save(dir, references, today) {
  const decks = [...references].sort((a, b) => a.name.localeCompare(b.name));
  const names = new Map();
  for (const deck of decks)
    for (const card of deck.cards) {
      const name = ProxyCore.baseName(card.name),
        hash = PreconIndex.hash(name);
      if (names.has(hash) && names.get(hash) !== name)
        throw Error(`hash repetido: ${names.get(hash)} e ${name}`);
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
  // Um DeckList quebrado não pode apagar o catálogo.
  const known = (await readJson("data/precons-index.json"))?.decks || [];
  if (physical.length < known.length * 0.9)
    throw Error(`DeckList veio com ${physical.length} de ${known.length}`);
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
          throw Error("nome de arquivo recusado");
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
  await savePages({
    get,
    base,
    decks: physical.filter((d) => references.has(d.fileName)),
    file: "data/precons-pages.json",
  });
  console.log(
    JSON.stringify({ decks: references.size, new: pending.length, missing }),
  );
}

if (process.argv[1]?.endsWith("update-precons.mjs")) await update();
