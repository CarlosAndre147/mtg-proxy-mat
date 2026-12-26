// data/precons-pages.json: o que as páginas dos precons de Commander mostram e
// a busca do site não precisa (data, coleção, imagem do comandante e o perfil
// de precons-perfil.cjs: cores, curva, temas e a lista por tipo).
// data/capas/: a carta do comandante de cada precon, no tamanho em que aparece.
// data/folha.webp: a folha A4 da tela inicial, com nove precons, os
// que vêm logo depois dos seis que a tela já mostra.
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { porData } = require("../site/config.cjs");
const { perfil, temVerso } = require("./precons-perfil.cjs");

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
        const data =
          !before?.perfil || process.argv.includes("--refresh")
            ? (await get(`${base}decks/${deck.fileName}.json`)).data
            : null;
        const commanders = data
          ? data.commander
              .filter((c) => c.identifiers?.scryfallId && !c.isOversized)
              .map((c) => ({
                name: c.name,
                id: c.identifiers.scryfallId,
                ...(temVerso(c) ? { verso: 1 } : {}),
              }))
          : before.commanders;
        pages[deck.fileName] = {
          date: deck.releaseDate,
          set: sets.get(deck.code) || deck.code,
          commanders,
          perfil: data ? perfil(data) : before.perfil,
        };
      }
    }),
  );
  const sorted = Object.fromEntries(
    Object.entries(pages).sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  await writeFile(file, JSON.stringify(sorted));
  const ids = porData(
    withPage(decks).map((d) => ({ ...d, ...sorted[d.fileName] })),
  ).map((d) => d.commanders[0].id);
  await saveCovers(new URL("../data/capas/", import.meta.url), [...new Set(ids)]);
  await saveSheet(new URL("../data/", import.meta.url), [...new Set(ids)].slice(6, 15));
  return Object.keys(sorted).length;
}

async function cardImage(id, size) {
  const res = await fetch(
    `https://cards.scryfall.io/${size}/front/${id[0]}/${id[1]}/${id}.jpg`,
    {
      headers: { "User-Agent": "ProxyTable/1.0", Accept: "image/*" },
      signal: AbortSignal.timeout(20000),
    },
  );
  if (!res.ok) throw Error(`carta ${id}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function saveCovers(dir, ids) {
  const { default: sharp } = await import("sharp");
  await mkdir(dir, { recursive: true });
  const have = await readdir(dir),
    missing = ids.filter((id) => !have.includes(`${id}.webp`));
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let id; (id = missing.shift()); )
        await writeFile(
          new URL(`${id}.webp`, dir),
          await sharp(await cardImage(id, "normal"))
            .resize(292)
            .webp({ quality: 74, effort: 6 })
            .toBuffer(),
        );
    }),
  );
  for (const name of have)
    if (!ids.includes(name.replace(/\.webp$/, ""))) await rm(new URL(name, dir));
}

// As mesmas medidas do PDF: A4, nove cartas de 63 × 88 mm encostadas e as
// marcas de corte de 6 mm em volta.
async function saveSheet(dir, ids) {
  const which = new URL("folha.json", dir);
  if ((await readFile(which, "utf8").catch(() => "")) === JSON.stringify(ids)) return;
  const { default: sharp } = await import("sharp");
  const mm = 4,
    left = 10.5,
    top = 16.5;
  const cards = await Promise.all(
    ids.map(async (id, i) => ({
      input: await sharp(await cardImage(id, "border_crop"))
        .resize(63 * mm, 88 * mm, { fit: "fill" })
        .toBuffer(),
      left: (left + 63 * (i % 3)) * mm,
      top: (top + 88 * Math.floor(i / 3)) * mm,
    })),
  );
  const line = (x1, y1, x2, y2) => `M${x1 * mm} ${y1 * mm}L${x2 * mm} ${y2 * mm}`;
  let d = "";
  for (let i = 0; i < 4; i++) {
    const x = left + 63 * i,
      y = top + 88 * i;
    d += line(x, top - 6, x, top) + line(x, 297 - top, x, 297 - top + 6);
    d += line(left - 6, y, left, y) + line(210 - left, y, 210 - left + 6, y);
  }
  const marks = `<svg xmlns="http://www.w3.org/2000/svg" width="840" height="1188"><path d="${d}" stroke="#969696" stroke-width="1.5"/></svg>`;
  const sheet = await sharp({
    create: { width: 840, height: 1188, channels: 3, background: "#fff" },
  })
    .composite([...cards, { input: Buffer.from(marks) }])
    .png()
    .toBuffer();
  for (const [name, width] of [["folha", 760], ["folha-380", 380]])
    await writeFile(
      new URL(`${name}.webp`, dir),
      await sharp(sheet).resize(width).webp({ quality: 76, effort: 6 }).toBuffer(),
    );
  await writeFile(which, JSON.stringify(ids));
}
