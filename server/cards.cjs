/* Scryfall cards answered from here, out of a database rebuilt once a day from
 * the bulk data files they publish. Their API takes two requests per second and
 * blocks whoever goes over for 30 seconds, which importing a few decks already did.
 *   POST /api/cards/collection   { identifiers }                like /cards/collection
 *   POST /api/cards/printings    { ids, lang, nonfoil, limit }  printings by oracle id
 *   POST /api/cards/facts        { cards }                      rules, price and formats
 *   GET  /api/cards/named        ?exact= or ?fuzzy=             like /cards/named
 *   GET  /api/cards/search       ?q=&lang=&kind=&also=          while a name is typed
 * What this database does not know is reported as such, and the browser asks Scryfall.
 * cards.db can be rebuilt, so it is a file of its own, outside the daily backup. */
"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  zlib = require("node:zlib"),
  { spawn } = require("node:child_process");
const {
  ApiError,
  send,
  readJson,
  clientIp,
  createLimiter,
} = require("./http.cjs");
const { nameKey, bytesOf, FORMAT, NEXT, UNCHANGED } = require("./cards-loader.cjs"),
  { createCardNames } = require("./card-names.cjs"),
  CardFacts = require("../src/core/card-facts.js");

// The one before has no prices nor formats and still answers until it is built again.
const READABLE = new Set([FORMAT, "1"]);

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MINUTE = 60000,
  HOUR = 60 * MINUTE;

// Scryfall's search order: newest first and, on the same day, set and number.
const TOKEN_LAYOUTS = new Set(["token", "double_faced_token", "emblem"]);
const isToken = (card) => TOKEN_LAYOUTS.has(card.layout) || /^Dungeon\b/.test(card.type_line || "");
const FOUND_CARDS = 40,
  FOUND_TOKENS = 60;

const digits = (n) => Number(/\d+/.exec(n)?.[0] || 0);
const descending = (a, b) => (a < b ? 1 : a > b ? -1 : 0);
const newestFirst = (a, b) =>
  descending(a.released, b.released) ||
  descending(a.set_code, b.set_code) ||
  digits(b.number) - digits(a.number) ||
  descending(a.number, b.number);

function createCards({
  dataDir,
  update = false,
  source,
  minimum,
  firstLoadDelay = 15000, // the site starts and answers before the first load begins
  perMinute = 600,
  warmDelay = 3000,
} = {}) {
  const file = path.join(dataDir, "cards.db"),
    nextFile = path.join(dataDir, NEXT),
    limiter = createLimiter(perMinute, MINUTE);
  let store = null,
    loader = null,
    timer = null,
    failures = 0,
    damagedAt = 0,
    queue = Promise.resolve(),
    queued = 0,
    stopped = false;

  function open(target) {
    let db;
    try {
      const { DatabaseSync } = require("node:sqlite");
      db = new DatabaseSync(target, { readOnly: true });
      const meta = db.prepare("SELECT value FROM meta WHERE key = ?"),
        format = meta.get("format")?.value;
      if (!READABLE.has(format)) throw new Error("old format");
      const isWhole = format === FORMAT,
        fields = `block, line, set_code, number, released${isWhole ? ", oracle, usd, eur" : ""}`;
      return {
        db,
        names: createCardNames(db),
        isWhole,
        date: meta.get("version")?.value.slice(0, 10) || "",
        legal: isWhole && db.prepare("SELECT formats FROM legal WHERE oracle = ?"),
        id: db.prepare(`SELECT ${fields} FROM cards WHERE id = ?`),
        number: db.prepare(
          `SELECT ${fields}, lang FROM cards WHERE set_code = ? AND number = ?`,
        ),
        standard: db.prepare(
          `SELECT ${fields} FROM cards WHERE oracle = ? AND standard = 1`,
        ),
        oracle: db.prepare("SELECT 1 FROM cards WHERE oracle = ? LIMIT 1"),
        printings: db.prepare(
          `SELECT ${fields}, nonfoil FROM cards WHERE oracle = ? AND lang = ? AND paper = 1`,
        ),
        name: db.prepare(
          "SELECT kind, extra, lang, oracle FROM names WHERE name = ?",
        ),
        block: db.prepare("SELECT body FROM blocks WHERE n = ?"),
      };
    } catch (error) {
      // The one in use may not be there yet, or be an old one. A new one always has to open.
      if (target === nextFile) console.error(`new card database does not open (${error.code || error.message})`);
      db?.close();
      return null;
    }
  }
  function close() {
    try {
      store?.db.close();
    } catch {}
    store = null;
  }

  /* ---------- the daily load ---------- */

  function schedule(ms) {
    clearTimeout(timer);
    if (!update || stopped) return;
    timer = setTimeout(load, ms);
    timer.unref();
  }
  function load() {
    if (loader || stopped) return;
    // A small memory cap: the container has 256 MB for the load and the site together.
    // SQLite temporaries go to the volume, because the container's /tmp is memory.
    loader = spawn(
      process.execPath,
      [
        "--max-old-space-size=64",
        "--max-semi-space-size=2",
        path.join(__dirname, "cards-loader.cjs"),
        dataDir,
      ],
      {
        stdio: ["ignore", "inherit", "inherit"],
        timeout: HOUR,
        killSignal: "SIGKILL",
        windowsHide: true,
        env: {
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          SQLITE_TMPDIR: dataDir,
          ...(source && { CARDS_SOURCE: source }),
          ...(minimum !== undefined && { CARDS_MINIMUM: String(minimum) }),
        },
      },
    );
    const finish = (code) => {
      if (!loader) return;
      loader = null;
      if (stopped) return;
      const done = code === UNCHANGED || (code === 0 && swap());
      failures = done ? 0 : failures + 1;
      schedule(
        !done
          ? Math.min(6 * HOUR, 10 * MINUTE * 2 ** (failures - 1))
          : code === UNCHANGED
            ? 6 * HOUR
            : 24 * HOUR,
      );
    };
    loader.once("exit", finish);
    loader.once("error", () => finish(1));
  }
  // Nothing awaits between closing the old database and opening the new one, so
  // no request gets in between.
  function swap() {
    const check = open(nextFile);
    if (!check) return false;
    check.db.close();
    close();
    try {
      fs.renameSync(nextFile, file);
    } catch (error) {
      console.error(`card database swap failed (${error.code || error.name})`);
    }
    store = open(file);
    if (store) warm();
    return !!store;
  }

  // The names are read once the site is up. The database may be changed for another meanwhile.
  function warm() {
    const mine = store;
    const wait = setTimeout(() => {
      if (mine === store && mine) mine.names.warm().catch((error) => mine === store && console.error(`card names not read (${error.code || error.name})`));
    }, warmDelay);
    wait.unref();
  }

  store = open(file);
  if (store) {
    warm();
    const age = Date.now() - fs.statSync(file).mtimeMs;
    schedule(store.isWhole ? Math.max(firstLoadDelay, 24 * HOUR - age) : firstLoadDelay);
  } else schedule(firstLoadDelay);

  /* ---------- the answers ---------- */

  // A damaged database is removed and rebuilt; until then Scryfall answers.
  function query(run) {
    if (!store) throw new ApiError(503, "source_unavailable");
    try {
      return run(store);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      console.error(`card database unreadable (${error.code || error.name})`);
      close();
      fs.rmSync(file, { force: true });
      // Rebuilt and damaged again within a day: the file is not the problem.
      schedule(Date.now() - damagedAt > 24 * HOUR ? MINUTE : 24 * HOUR);
      damagedAt = Date.now();
      throw new ApiError(503, "source_unavailable");
    }
  }
  // Each card's bytes go out as stored, with no JSON.parse or string in between.
  function reader(s) {
    const opened = new Map();
    return ({ block, line }) => {
      if (!opened.has(block)) {
        const body = zlib.zstdDecompressSync(s.block.get(block).body),
          lines = [];
        for (let start = 0, end; start <= body.length; start = end + 1) {
          end = body.indexOf(10, start);
          if (end === -1) end = body.length;
          lines.push(body.subarray(start, end));
        }
        opened.set(block, lines);
      }
      return opened.get(block)[line];
    };
  }
  const COMMA = Buffer.from(","),
    NONE = Buffer.from("null"),
    END = Buffer.from("}");
  const separated = (parts) => parts.flatMap((part, i) => (i ? [COMMA, part] : [part]));
  const list = (extra, cards) =>
    Buffer.concat([
      Buffer.from(
        `{"object":"list",${JSON.stringify(extra).slice(1, -1)},"data":[`,
      ),
      ...separated(cards),
      Buffer.from("]}"),
    ]);

  // The default printing for a name, or null when it does not point to one card.
  function findByName(s, name, translated) {
    const key = nameKey(name);
    if (!key) return null;
    const rows = s.name.all(key);
    for (const [kind, extra] of [
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 0],
      [1, 1],
      [1, 2],
    ]) {
      const found = rows.filter((r) => r.kind === kind && r.extra === extra);
      if (found.length)
        return found.length === 1 ? s.standard.get(found[0].oracle) : null;
    }
    // A name printed in another language: the newest printing in that language.
    if (!translated || !rows.length) return null;
    const oracle = rows[0].oracle;
    if (rows.some((r) => r.kind !== 2 || Buffer.compare(r.oracle, oracle)))
      return null;
    return (
      rows
        .flatMap((r) => s.printings.all(oracle, r.lang))
        .sort(newestFirst)[0] || null
    );
  }
  // undefined: unknown. null: the card is known but not printed in that language.
  function findByIdentifier(s, identifier) {
    if (!identifier || typeof identifier !== "object") return undefined;
    const { id, name, set, collector_number: n, lang } = identifier;
    if (typeof id === "string")
      return UUID.test(id) ? s.id.get(bytesOf(id)) : undefined;
    if (typeof set === "string" && n !== undefined) {
      const siblings = s.number.all(set.toLowerCase(), String(n));
      const wanted = siblings.find((c) => c.lang === (lang || "en"));
      if (wanted || !siblings.length) return wanted;
      if (lang) return null;
      return siblings.length === 1 ? siblings[0] : undefined;
    }
    if (typeof name === "string" && set === undefined)
      return findByName(s, name.slice(0, 300), false) || undefined;
    return undefined;
  }

  function guard(req) {
    // This serves the pages of this site, it is not an open copy of Scryfall.
    const origin = req.headers["sec-fetch-site"];
    if (origin && origin !== "same-origin") throw new ApiError(403, "unsupported");
    if (!limiter.take(clientIp(req))) throw new ApiError(429, "rate_limited");
  }
  function respond(req, res, body) {
    const headers = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      Vary: "Accept-Encoding",
    };
    if (body.length < 2048 || !/\bgzip\b/.test(req.headers["accept-encoding"]))
      return send(res, 200, headers, body);
    return new Promise((resolve, reject) =>
      zlib.gzip(body, { level: 4 }, (error, compressed) => {
        if (error) return reject(error);
        send(res, 200, { ...headers, "Content-Encoding": "gzip" }, compressed);
        resolve();
      }),
    );
  }

  async function collection(req, res) {
    guard(req);
    const identifiers = (await readJson(req, 65536))?.identifiers;
    if (
      !Array.isArray(identifiers) ||
      !identifiers.length ||
      identifiers.length > 75
    )
      throw new ApiError(400, "unsupported");
    const body = query((s) => {
      const read = reader(s),
        found = [],
        missing = [],
        nonexistent = [];
      for (const identifier of identifiers) {
        const card = findByIdentifier(s, identifier);
        if (card) found.push(read(card));
        else (card === null ? nonexistent : missing).push(identifier);
      }
      return list({ not_found: missing, nonexistent }, found);
    });
    await respond(req, res, body);
  }

  /* The cards of a deck, for its page: only what is shown of each, in the order they were
   * asked for, with null for one that is not here. */
  async function facts(req, res) {
    guard(req);
    const wanted = (await readJson(req, 32768))?.cards;
    if (!Array.isArray(wanted) || !wanted.length || wanted.length > 120) throw new ApiError(400, "unsupported");
    const body = query((s) => {
      const read = reader(s);
      return {
        date: s.isWhole ? s.date : "",
        cards: wanted.map((identifier) => {
          const row = findByIdentifier(s, identifier);
          if (!row) return null;
          const { usd = null, eur = null, oracle } = row,
            legal = (oracle && s.isWhole && s.legal.get(oracle)?.formats) || "";
          return CardFacts.of(JSON.parse(read(row)), { usd, eur, legal });
        }),
      };
    });
    await respond(req, res, Buffer.from(JSON.stringify(body)));
  }

  async function printings(req, res) {
    guard(req);
    const request = (await readJson(req, 8192)) || {};
    const { ids, lang } = request;
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 30 ||
      !ids.every((id) => typeof id === "string" && UUID.test(id)) ||
      typeof lang !== "string"
    )
      throw new ApiError(400, "unsupported");
    // A catalog can pass 5 MB uncompressed. Building one at a time keeps many
    // visitors from filling the memory.
    if (queued >= 60) throw new ApiError(503, "source_unavailable");
    queued++;
    const turn = queue.then(() => sendCatalog(req, res, request));
    queue = turn.catch(() => {}).then(() => void queued--);
    await turn;
  }
  async function sendCatalog(req, res, { ids, lang, nonfoil, limit }) {
    const body = query((s) => {
      const read = reader(s),
        found = [],
        missing = [];
      for (const id of new Set(ids)) {
        const oracle = bytesOf(id);
        if (!s.oracle.get(oracle)) {
          missing.push(id);
          continue;
        }
        const rows = s.printings
          .all(oracle, lang)
          .filter((c) => !nonfoil || c.nonfoil)
          .sort(newestFirst);
        for (const row of rows.slice(0, Number(limit) || undefined))
          found.push(read(row));
      }
      return list({ missing }, found);
    });
    await respond(req, res, body);
  }

  // For the server itself: the card of a name in English, or null.
  function cardNamed(name) {
    try {
      return query((s) => {
        const card = findByName(s, name, false);
        return card ? JSON.parse(reader(s)(card)) : null;
      });
    } catch {
      return null;
    }
  }

  // The same by the id of one of its printings.
  function cardWithId(id) {
    try {
      return query((s) => {
        const card = s.id.get(bytesOf(id));
        return card ? JSON.parse(reader(s)(card)) : null;
      });
    } catch {
      return null;
    }
  }

  async function named(req, res, params) {
    guard(req);
    const exact = params.get("exact"),
      name = (exact ?? params.get("fuzzy") ?? "").slice(0, 300);
    const body = query((s) => {
      const card = findByName(s, name, exact === null);
      return card && reader(s)(card);
    });
    if (!body) throw new ApiError(404, "not_found");
    await respond(req, res, body);
  }

  /* What answers a name while it is typed, in English and in the languages of `lang`. Each
   * card comes as its default printing and, when it was a name in another language that
   * answered, also as the newest one in that language. `also` has the English names of the
   * tokens the page knows by the typed word, as they are hardly ever printed in another
   * language. */
  async function search(req, res, params) {
    guard(req);
    const typed = (params.get("q") || "").trim().slice(0, 100),
      kind = params.get("kind") || "card",
      langs = (params.get("lang") || "").split(",").slice(0, 2),
      also = (params.get("also") || "").slice(0, 1000).split("|").filter(Boolean).slice(0, 24);
    if (typed.length < 2 || !["card", "token", "all"].includes(kind)) throw new ApiError(400, "unsupported");
    const body = query((s) => {
      const read = reader(s),
        hits = s.names.find(typed, langs, { limit: FOUND_CARDS }),
        cards = [],
        tokens = new Map();
      for (const { oracle, lang } of hits) {
        const row = s.standard.get(oracle);
        if (!row) continue;
        const card = read(row);
        if (kind === "token") {
          if (isToken(JSON.parse(card))) tokens.set(oracle.toString("hex"), card);
          continue;
        }
        const own = lang !== "en" && s.printings.all(oracle, lang).sort(newestFirst)[0];
        cards.push(Buffer.concat([Buffer.from('{"card":'), card, Buffer.from(',"own":'), own ? read(own) : NONE, END]));
      }
      if (kind !== "card")
        for (const [name, limit] of [...also.map((one) => [one, 12]), [typed, 3 * FOUND_TOKENS]])
          for (const { oracle } of s.names.find(name, [], { tokens: true, limit })) {
            if (tokens.size >= FOUND_TOKENS) break;
            const key = oracle.toString("hex"),
              row = !tokens.has(key) && s.standard.get(oracle),
              card = row && read(row),
              about = card && JSON.parse(card);
            // The table also has art cards and the like under this kind.
            if (!about || !isToken(about)) continue;
            // Two tokens printed back to back, when the one looked for is here by itself.
            if (tokens.size && /\bToken\b.*\/\/.*\bToken\b/.test(about.type_line || "")) continue;
            tokens.set(key, card);
          }
      return Buffer.concat([
        Buffer.from('{"cards":['),
        ...separated(cards),
        Buffer.from('],"tokens":['),
        ...separated([...tokens.values()]),
        Buffer.from("]}"),
      ]);
    });
    await respond(req, res, body);
  }

  function stop() {
    stopped = true;
    clearTimeout(timer);
    loader?.kill("SIGKILL");
    close();
  }

  return {
    collection,
    facts,
    printings,
    named,
    search,
    cardNamed,
    cardWithId,
    stop,
    ready: () => !!store,
  };
}

module.exports = { createCards };
