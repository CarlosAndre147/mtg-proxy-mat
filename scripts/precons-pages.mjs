// data/precons-pages.json: o que as páginas dos precons de Commander mostram e
// a busca do site não precisa (data, nome da coleção, imagem do comandante).
// data/capas/: a carta dos precons da tela inicial, já no tamanho em que aparece.
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { maisNovos } = createRequire(import.meta.url)("../site/config.cjs");

// A edição de colecionador repete a lista da comum; uma página basta.
export const withPage = (decks) =>
  decks.filter(
    (d) => d.type === "Commander Deck" && !/ Collector's Edition$/.test(d.name),
  );

export async function savePages({ get, base, decks, file }) {
  const known = JSON.parse(await readFile(file, "utf8").catch(() => "{}"));
  const sets = new Map(
    (await get(`${base}SetList.json`)).data.map((s) => [s.code, s.name]),
  );
  const pages = {},
    pending = withPage(decks);
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let deck; (deck = pending.shift()); ) {
        const before = known[deck.fileName];
        const commanders =
          before?.commanders ||
          (await get(`${base}decks/${deck.fileName}.json`)).data.commander
            .filter((c) => c.identifiers?.scryfallId && !c.isOversized)
            .map((c) => ({ name: c.name, id: c.identifiers.scryfallId }));
        pages[deck.fileName] = {
          date: deck.releaseDate,
          set: sets.get(deck.code) || deck.code,
          commanders,
        };
      }
    }),
  );
  const sorted = Object.fromEntries(
    Object.entries(pages).sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  await writeFile(file, JSON.stringify(sorted));
  await saveCovers(
    new URL("../data/capas/", import.meta.url),
    maisNovos(withPage(decks).map((d) => ({ ...d, ...sorted[d.fileName] }))).map(
      (d) => d.commanders[0].id,
    ),
  );
  return Object.keys(sorted).length;
}

async function saveCovers(dir, ids) {
  const { default: sharp } = await import("sharp");
  await mkdir(dir, { recursive: true });
  const have = await readdir(dir);
  for (const id of ids) {
    if (have.includes(`${id}.webp`)) continue;
    const res = await fetch(
      `https://cards.scryfall.io/normal/front/${id[0]}/${id[1]}/${id}.jpg`,
      {
        headers: { "User-Agent": "ProxyTable/1.0", Accept: "image/*" },
        signal: AbortSignal.timeout(20000),
      },
    );
    if (!res.ok) throw Error(`capa ${id}: HTTP ${res.status}`);
    const image = sharp(Buffer.from(await res.arrayBuffer())).resize(292);
    await writeFile(new URL(`${id}.webp`, dir), await image.webp({ quality: 78 }).toBuffer());
  }
  for (const name of have)
    if (!ids.includes(name.replace(/\.webp$/, ""))) await rm(new URL(name, dir));
}
