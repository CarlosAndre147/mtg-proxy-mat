// Editions and scans from Scryfall, kept in work/molds (out of git) so that a second run
// asks for nothing. The API takes one search a second; the scans are on another server.
import { mkdir, readFile, rename, rmdir, stat, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { HEIGHT, WIDTH } from "./measure.mjs";

// One thread: this runs for minutes on a computer that is being used for something else.
sharp.concurrency(1);

const CACHE = fileURLToPath(new URL("../../work/molds/", import.meta.url)),
  HEADERS = { "User-Agent": "proxy-mat/2.0", Accept: "*/*" },
  PACE = 1100,
  DAY = 24 * 60 * 60 * 1000;

const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));

// Scryfall or the network, and not something wrong here: another day it works.
export class OutOfReach extends Error {}

// One request at a time and a pause after it, also between runs for several sets at once:
// making a folder is something that only one of them can do.
async function inTurn(work) {
  const turn = `${CACHE}turn`;
  await mkdir(CACHE, { recursive: true });
  while (
    !(await mkdir(turn).then(
      () => true,
      () => false,
    ))
  ) {
    // Of a run that was stopped.
    if (Date.now() - ((await stat(turn).catch(() => null))?.mtimeMs ?? Date.now()) > 3 * 60 * 1000)
      await rmdir(turn).catch(() => {});
    await wait(200);
  }
  try {
    return await work();
  } finally {
    await wait(PACE);
    await rmdir(turn).catch(() => {});
  }
}

async function ask(url) {
  for (let attempt = 0; ; attempt++) {
    let pause = PACE * 5 * (attempt + 1);
    try {
      return await inTurn(async () => {
        const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(45000) });
        // A search with no results.
        if (response.status === 404) return { data: [] };
        if (response.ok) return await response.json();
        // Too many requests: it wants to be left alone for a while.
        if (response.status === 429) pause = 90 * 1000;
        throw Error(`Scryfall answered ${response.status} to ${url}`);
      });
    } catch (error) {
      if (attempt === 2) throw new OutOfReach(error.message, { cause: error });
      await wait(pause);
    }
  }
}

async function save(file, content) {
  await mkdir(new URL(".", `file:///${file.replaceAll("\\", "/")}`), { recursive: true });
  // Under another name first: a run that is stopped leaves no half of a file behind.
  await writeFile(`${file}.part`, content);
  await rename(`${file}.part`, file);
}

// Every edition a search finds, at most `pages` of 175 of them. `keep` is for how long an
// answer is good.
export async function search(query, { pages = 6, keep = DAY } = {}) {
  const file = `${CACHE}searches/${encodeURIComponent(`${query} ${pages}`).replaceAll("*", "_").slice(0, 180)}.json`,
    age = Date.now() - ((await stat(file).catch(() => null))?.mtimeMs ?? 0);
  if (age < keep) return JSON.parse(await readFile(file, "utf8"));
  const prints = [];
  let url = `https://api.scryfall.com/cards/search?unique=prints&order=set&q=${encodeURIComponent(query)}`;
  for (let page = 0; url && page < pages; page++) {
    const answer = await ask(url);
    prints.push(...answer.data);
    url = answer.has_more && answer.next_page;
  }
  if (keep) await save(file, JSON.stringify(prints));
  return prints;
}

// The sides of an edition that have a scan: { print, side, face, url, key }.
export function sidesOf(print) {
  const faces = print.image_uris ? [print] : print.card_faces || [];
  return faces.flatMap((face, side) => {
    const url = face.image_uris?.large;
    return url ? [{ print, side, face, url, key: side ? `${print.id}-back` : print.id }] : [];
  });
}

async function download({ url, key }) {
  const file = `${CACHE}scans/${key}.jpg`;
  if ((await stat(file).catch(() => null))?.size) return file;
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(45000) });
      if (!response.ok) throw Error(`${response.status} for ${url}`);
      await save(file, Buffer.from(await response.arrayBuffer()));
      return file;
    } catch (error) {
      if (attempt === 2) throw new OutOfReach(error.message, { cause: error });
      await wait(2000 * (attempt + 1));
    }
  }
}

// The scan of each side, in the size of the molds, in what core/measure and the site read.
export async function readScans(sides) {
  const out = new Array(sides.length);
  let turn = 0;
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (turn < sides.length) {
        const n = turn++,
          side = sides[n],
          { data } = await sharp(await download(side))
            .resize(WIDTH, HEIGHT, { fit: "fill" })
            .removeAlpha()
            .toColourspace("srgb")
            .raw()
            .toBuffer({ resolveWithObject: true });
        out[n] = {
          ...side,
          rgb: data,
          name: side.print.name,
          colour: (side.face.colors || side.print.colors || []).join(""),
          picture: side.face.illustration_id || side.print.illustration_id,
        };
      }
    }),
  );
  return out;
}
