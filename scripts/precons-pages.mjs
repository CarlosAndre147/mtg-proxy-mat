// data/precons-pages.json: what the Commander precon pages show and the search
// does not need (date, set, commander image and the profile from
// precon-profile.cjs: colors, curve, themes and the list by type).
// data/precons-modes.json: what the lists of the other modes show of each deck.
// data/covers/: each precon's commander cards, at the size it is shown.
// data/sheet.webp: an A4 sheet with nine well-known cards, for the picture that
// shared links show (site/img/preview.html).
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { byDate } = require("../site/config.cjs");
const { profile, hasBack, typeOf, outline } = require("./precon-profile.cjs");
const { modeOf } = require("../src/core/precon-modes.js");

// The cards of the sheet, row by row. They are chosen by hand: the ones people know
// Magic by, in a recent printing. Black Lotus only has the old one.
const SHEET = [
  "b8c5e74c-96e7-4a1f-93b7-14d776fe4b2d", // Serra Angel, Foundations
  "77c6fa74-5543-42ac-9ead-0e890b188e99", // Lightning Bolt, Ravnica: Clue Edition
  "9ca8c7a0-d7c5-414f-8ca9-80e3daf49a5e", // Birds of Paradise, Ravnica Remastered
  "c8817585-0d32-4d56-9142-0d29512e86a9", // Jace, the Mind Sculptor, Double Masters
  "b0faa7f2-b547-42c4-a810-839da50dadfe", // Black Lotus, Alpha
  "f76d1d4f-4911-46cd-8adb-af4b5eba48bb", // Shivan Dragon, 30th Anniversary History Promos
  "16a5f644-771f-4c31-a595-0881003e7676", // Liliana of the Veil, Pro Tour Promos
  "2c358d75-01ad-4487-8104-425124b96aae", // Counterspell, Modern Horizons 2
  "870ec754-a76c-40ea-9b81-81b3dca1f62c", // Sol Ring, Secrets of Strixhaven Commander
];

// The collector's edition repeats the regular list, so one page is enough.
export const withPage = (decks) =>
  decks.filter(
    (d) => d.type === "Commander Deck" && !/ Collector's Edition$/.test(d.name),
  );

export const readSets = async ({ get, base }) =>
  new Map((await get(`${base}SetList.json`)).data.map((s) => [s.code, s.name]));

export async function savePages({ get, base, decks, file, sets }) {
  const known = JSON.parse(await readFile(file, "utf8").catch(() => "{}"));
  const pages = {},
    pending = withPage(decks);
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let deck; (deck = pending.shift()); ) {
        const before = known[deck.fileName];
        const data =
          !before?.commanders.every((c) => c.type) || process.argv.includes("--refresh")
            ? (await get(`${base}decks/${deck.fileName}.json`)).data
            : null;
        const commanders = data
          ? data.commander
              .filter((c) => c.identifiers?.scryfallId && !c.isOversized)
              .map((c) => ({
                name: c.name,
                id: c.identifiers.scryfallId,
                ...(hasBack(c) ? { back: 1 } : {}),
                type: typeOf(c),
                cost: c.manaCost || "",
                value: c.manaValue ?? c.faceManaValue ?? 0,
                colors: (c.colors || []).join(""),
              }))
          : before.commanders;
        pages[deck.fileName] = {
          date: deck.releaseDate,
          set: sets.get(deck.code) || deck.code,
          commanders,
          profile: data ? profile(data) : before.profile,
        };
      }
    }),
  );
  const sorted = Object.fromEntries(
    Object.entries(pages).sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  await writeFile(file, JSON.stringify(sorted));
  const ids = byDate(
    withPage(decks).map((d) => ({ ...d, ...sorted[d.fileName] })),
  ).map((d) => d.commanders[0].id);
  // The page of a deck with two commanders shows both.
  const second = withPage(decks).flatMap((d) => sorted[d.fileName].commanders.slice(1, 2).map((c) => c.id));
  await saveCovers(new URL("../data/covers", import.meta.url), [...new Set([...ids, ...second])]);
  await saveSheet(new URL("../data/", import.meta.url));
  return Object.keys(sorted).length;
}

// The decks of the other modes have no page of their own, only a line in a list and the
// page that opens any of them (site/precon-lists.cjs). A box or a pack is of no mode: it is
// only in the search by name, which shows its card too.
export async function saveModes({ get, base, decks, file, sets }) {
  const known = JSON.parse(await readFile(file, "utf8").catch(() => "{}"));
  const found = {},
    pending = decks.filter((d) => modeOf(d) !== "commander");
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let deck; (deck = pending.shift()); ) {
        const before = !process.argv.includes("--refresh") && known[deck.fileName];
        found[deck.fileName] = {
          ...(before || outline((await get(`${base}decks/${deck.fileName}.json`)).data)),
          date: deck.releaseDate,
          set: sets.get(deck.code) || deck.code,
        };
      }
    }),
  );
  const sorted = Object.fromEntries(Object.entries(found).sort(([a], [b]) => (a < b ? -1 : 1)));
  await writeFile(file, JSON.stringify(sorted));
  return Object.keys(sorted).length;
}

async function cardImage(id, size) {
  const res = await fetch(
    `https://cards.scryfall.io/${size}/front/${id[0]}/${id[1]}/${id}.jpg`,
    {
      headers: { "User-Agent": "ProxyMat/1.0", Accept: "image/*" },
      signal: AbortSignal.timeout(20000),
    },
  );
  if (!res.ok) throw Error(`card ${id}: HTTP ${res.status}`);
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

// Same measures as the PDF: A4, nine 63 × 88 mm cards edge to edge and 6 mm
// cut marks around them.
export async function saveSheet(dir, ids = SHEET) {
  const which = new URL("sheet.json", dir);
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
  await writeFile(
    new URL("sheet.webp", dir),
    await sharp(sheet).resize(760).webp({ quality: 76, effort: 6 }).toBuffer(),
  );
  await writeFile(which, JSON.stringify(ids));
}
