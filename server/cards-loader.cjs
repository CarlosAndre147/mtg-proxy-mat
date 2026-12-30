/* Builds the card database from Scryfall's daily bulk data files. Runs in its
 * own process, started by cards.cjs, so the site keeps answering meanwhile.
 *   node server/cards-loader.cjs <dir>
 * Writes <dir>/cards-next.db and exits with 0, or with 3 when today's file is
 * the one already in use. cards.cjs puts the new database in place. */
"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  zlib = require("node:zlib"),
  { Readable, pipeline } = require("node:stream");
const { slimScryfall } = require("../src/core/core.js"),
  { legalOf, pricesOf } = require("../src/core/card-facts.js");

// Changes when the shape of what is stored changes: the old database is rebuilt.
const FORMAT = "2",
  NEXT = "cards-next.db",
  UNCHANGED = 3;
const API = "https://api.scryfall.com",
  HEADERS = { "User-Agent": "proxy-mat/2.0", Accept: "*/*" },
  MB = 1048576,
  BLOCK_SIZE = 40;

const bytesOf = (id) => Buffer.from(String(id).replaceAll("-", ""), "hex");

// Case, accents and punctuation do not tell names apart, as in Scryfall's search.
const nameKey = (name) =>
  String(name)
    .normalize("NFKD")
    .toLowerCase()
    .replace(/æ/g, "ae")
    .replace(/œ/g, "oe")
    .replace(/ß/g, "ss")
    .replace(/[^\p{L}\p{N}]+/gu, "");

// Layouts that do not go in a deck. They answer to a name only when no card has
// it; joke cards, which sometimes repeat a real name, rank in between.
const EXTRAS = new Set([
  "token",
  "double_faced_token",
  "emblem",
  "art_series",
  "front_card",
  "planar",
  "scheme",
  "vanguard",
]);

const SCHEMA = `
  PRAGMA journal_mode = OFF;
  PRAGMA synchronous = OFF;
  PRAGMA cache_size = -8000;
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID;
  CREATE TABLE blocks (n INTEGER PRIMARY KEY, body BLOB NOT NULL);
  -- paper: exists in print. nonfoil: exists without foil. usd, eur: the price in cents.
  CREATE TABLE cards (
    id BLOB NOT NULL, oracle BLOB, lang TEXT NOT NULL, set_code TEXT NOT NULL,
    number TEXT NOT NULL, released TEXT NOT NULL, paper INTEGER NOT NULL,
    nonfoil INTEGER NOT NULL, standard INTEGER NOT NULL, block INTEGER NOT NULL,
    line INTEGER NOT NULL, usd INTEGER, eur INTEGER
  );
  -- A letter for each format of card-facts.js.
  CREATE TABLE legal (oracle BLOB PRIMARY KEY, formats TEXT NOT NULL) WITHOUT ROWID;
  -- kind: 0 full name, 1 name of one face, 2 name printed in another language.
  -- extra: 1 joke card, 2 token, emblem and the like.
  CREATE TABLE names (
    name TEXT NOT NULL, kind INTEGER NOT NULL, extra INTEGER NOT NULL,
    lang TEXT NOT NULL, oracle BLOB NOT NULL,
    PRIMARY KEY (name, kind, extra, lang, oracle)
  ) WITHOUT ROWID;
`;
const INDEXES = `
  CREATE UNIQUE INDEX cards_id ON cards (id);
  CREATE INDEX cards_number ON cards (set_code, number, lang);
  CREATE INDEX cards_oracle ON cards (oracle, lang);
  CREATE INDEX cards_standard ON cards (oracle) WHERE standard = 1;
`;

async function* readLines(fetcher, url, source) {
  const { hostname, origin } = new URL(url);
  if (!hostname.endsWith(".scryfall.io") && origin !== new URL(source).origin)
    throw new Error("unexpected address");
  const response = await fetcher(url, { headers: HEADERS });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  // pipeline forwards the source's error, so a truncated file does not pass as whole.
  const text = pipeline(
    Readable.fromWeb(response.body),
    zlib.createGunzip(),
    () => {},
  ).setEncoding("utf8");
  let rest = "";
  for await (const chunk of text) {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop();
    for (const line of lines) if (line) yield JSON.parse(line);
  }
  if (rest) yield JSON.parse(rest);
}

function readMeta(file) {
  let db;
  try {
    const { DatabaseSync } = require("node:sqlite");
    db = new DatabaseSync(file, { readOnly: true });
    return Object.fromEntries(
      db
        .prepare("SELECT key, value FROM meta")
        .all()
        .map((m) => [m.key, m.value]),
    );
  } catch {
    return {};
  } finally {
    db?.close();
  }
}

// The printings of a card come together in the file and look much alike:
// stored in one block they take a fraction of the space.
function createBlockWriter(db) {
  const insertBlock = db.prepare("INSERT INTO blocks (n, body) VALUES (?, ?)"),
    insertCard = db.prepare(
      "INSERT INTO cards VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
  let blocks = 0,
    current = null;

  const write = (group) => {
    const n = ++blocks;
    insertBlock.run(
      n,
      zlib.zstdCompressSync(group.map((c) => c.json).join("\n")),
    );
    group.forEach((c, line) => insertCard.run(...c.values, n, line, c.usd, c.eur));
  };
  // English goes first, being the most requested.
  const flush = () => {
    if (!current) return;
    const rest = [...current.langs.entries()]
      .sort(([a], [b]) => (b === "en") - (a === "en"))
      .flatMap(([, group]) => group);
    for (let i = 0; i < rest.length; i += BLOCK_SIZE)
      write(rest.slice(i, i + BLOCK_SIZE));
    current = null;
  };
  const add = (key, lang, row) => {
    if (current?.key !== key) {
      flush();
      current = { key, langs: new Map() };
    }
    if (!current.langs.has(lang)) current.langs.set(lang, []);
    const group = current.langs.get(lang);
    group.push(row);
    if (group.length === BLOCK_SIZE) write(group.splice(0));
  };
  return { add, flush, count: () => blocks };
}

// Every name a card answers to.
function insertNames(insertName, card, oracle, isStandard) {
  const extra = EXTRAS.has(card.layout)
      ? 2
      : Number(card.set_type === "funny"),
    faces = card.card_faces || [];
  if (isStandard) {
    insertName.run(nameKey(card.name), 0, extra, "en", oracle);
    for (const face of faces)
      insertName.run(nameKey(face.name), 1, extra, "en", oracle);
  }
  if (card.lang !== "en" && extra < 2)
    for (const printed of new Set([
      card.printed_name,
      ...faces.map((face) => face.printed_name),
      faces.map((face) => face.printed_name || "").join(""),
    ]))
      if (printed)
        insertName.run(nameKey(printed), 2, 0, card.lang, oracle);
}

async function loadCards({
  dir,
  fetch: fetcher = fetch,
  source = API,
  minimum = 300000, // cards; fewer than that is a broken file
  free = 1024 * MB, // disk space that has to be left before starting
} = {}) {
  const { DatabaseSync } = require("node:sqlite");
  const file = path.join(dir, NEXT);
  for (const leftover of [file, file + "-journal"])
    fs.rmSync(leftover, { force: true });
  const index = await fetcher(`${source}/bulk-data`, { headers: HEADERS });
  if (!index.ok) throw new Error(`HTTP ${index.status}`);
  const byType = Object.fromEntries(
    (await index.json()).data.map((item) => [item.type, item]),
  );
  const { all_cards: all, oracle_cards: standards } = byType;
  const built = readMeta(path.join(dir, "cards.db"));
  if (built.format === FORMAT && built.version === all.updated_at)
    return { unchanged: true };
  const disk = fs.statfsSync(dir);
  if (disk.bavail * disk.bsize < free) throw new Error("disk full");

  // The printing Scryfall returns for a name is the one in oracle_cards.
  const standard = new Set();
  for await (const card of readLines(fetcher, standards.jsonl_download_uri, source))
    standard.add(card.id);

  const db = new DatabaseSync(file);
  try {
    db.exec(`${SCHEMA} BEGIN;`);
    const writer = createBlockWriter(db),
      insertName = db.prepare(
        "INSERT OR IGNORE INTO names VALUES (?, ?, ?, ?, ?)",
      ),
      insertLegal = db.prepare("INSERT OR IGNORE INTO legal VALUES (?, ?)");
    let cards = 0;
    const languages = new Map();

    for await (const card of readLines(fetcher, all.jsonl_download_uri, source)) {
      if (card.object !== "card") continue;
      const prices = pricesOf(card.prices),
        legal = legalOf(card.legalities);
      slimScryfall(card);
      const oracle = card.oracle_id ? bytesOf(card.oracle_id) : null;
      writer.add(card.oracle_id || card.id, card.lang, {
        json: JSON.stringify(card),
        ...prices,
        values: [
          bytesOf(card.id),
          oracle,
          card.lang,
          card.set,
          card.collector_number,
          card.released_at || "",
          Number(!!card.games?.includes("paper")),
          Number(!!card.nonfoil),
          Number(standard.has(card.id)),
        ],
      });
      if (oracle) insertNames(insertName, card, oracle, standard.has(card.id));
      if (oracle && standard.has(card.id)) insertLegal.run(oracle, legal);
      cards++;
      languages.set(card.lang, (languages.get(card.lang) || 0) + 1);
    }
    writer.flush();
    if (cards < Math.max(minimum, Number(built.cards || 0) * 0.9))
      throw new Error(`only ${cards} cards`);
    db.exec(INDEXES);
    const meta = db.prepare("INSERT INTO meta VALUES (?, ?)");
    meta.run("format", FORMAT);
    meta.run("version", all.updated_at);
    meta.run("cards", String(cards));
    db.exec("COMMIT");
    return {
      cards,
      blocks: writer.count(),
      languages: Object.fromEntries(languages),
    };
  } finally {
    db.close();
  }
}

module.exports = { loadCards, nameKey, bytesOf, FORMAT, NEXT, UNCHANGED };

if (require.main === module) {
  // When the container runs out of memory, the system kills this load, not the site.
  try {
    fs.writeFileSync("/proc/self/oom_score_adj", "1000");
  } catch {}
  try {
    require("node:os").setPriority(19);
  } catch {}
  loadCards({
    dir: process.argv[2],
    source: process.env.CARDS_SOURCE || API,
    minimum: process.env.CARDS_MINIMUM ? Number(process.env.CARDS_MINIMUM) : undefined,
  }).then(
    (result) => {
      if (!result.unchanged) console.log(`cards updated: ${result.cards}`);
      process.exit(result.unchanged ? UNCHANGED : 0);
    },
    (error) => {
      fs.rmSync(path.join(process.argv[2], NEXT), { force: true });
      console.error(`card load failed (${error.message})`);
      process.exit(1);
    },
  );
}
