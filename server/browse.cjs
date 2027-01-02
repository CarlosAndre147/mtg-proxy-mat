/* Decks that people keep on Archidekt, for the page /decks.
 *   GET /api/decks?commander=&colors=&from=   a page of decks, by the filters below
 *   GET /api/decks/<id>                       the cards of one
 *   GET /api/decks/<id>/similar               decks like it, the most alike first
 * Their answers stay in a file of their own, which can be rebuilt and is not in the
 * backup. An old answer is served while a new one comes, and also when none does.
 * When the line is long (archidekt.cjs) the answer is 202 with how long it should take,
 * and the page asks again. Only names, numbers and the picture of a card leave here:
 * nothing of who is visiting goes to Archidekt, and no address of an author to a page. */
"use strict";
const path = require("node:path"),
  { createHash } = require("node:crypto"),
  { gzipSync, gunzipSync } = require("node:zlib");
const { ApiError, sendJson, clientIp, createLimiter } = require("./http.cjs");
const { FORMATS, OTHER_FORMATS, THEMES, COMPANIONS } = require("./deck-filters.cjs"),
  ArchidektDeck = require("../src/core/archidekt-deck.js"),
  DeckKin = require("./deck-kin.cjs"),
  { slimLead, judge } = require("./deck-leads.cjs"),
  { isRude } = require("./rude.cjs");

const MINUTE = 60000,
  HOUR = 60 * MINUTE,
  DAY = 24 * HOUR;
const PAGE = 24, // decks in each answer
  SOURCE_PAGE = 60, // decks in each of theirs, whatever is asked
  LAST_PAGE = 17, // they count up to a thousand
  SMALLEST = 40; // a list shorter than this is a deck somebody just began
const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;
const UNMODIFIED_PRECON = 315;
// Accounts that only publish the preconstructed decks, which have pages of their own here.
const PRECON_ACCOUNT = /(^|[^a-z])precons?([^a-z]|$)/i;
const formatOf = new Map(FORMATS.map((f) => [f.key, f]));
const formatName = new Map([
  ...FORMATS.map((f) => [f.id, f.name]),
  ...Object.entries(OTHER_FORMATS).map(([id, name]) => [Number(id), name]),
]);

const KNOWN_TAGS = new Set(Object.values(THEMES).map(([id]) => id));

/* ---------- what was asked ---------- */

const refuse = () => {
  throw new ApiError(400, "unsupported");
};
const text = (max) => (value) => {
  const clean = value.normalize("NFC").replace(/\s+/g, " ").trim();
  return clean && clean.length <= max && !/\p{C}/u.test(clean) ? clean : refuse();
};
const range = (min, max) => (value) => {
  const [, low, dash, high] = /^(\d{0,4})(-?)(\d{0,4})$/.exec(value) || refuse();
  const from = low ? Number(low) : min,
    to = dash ? (high ? Number(high) : max) : from;
  return (low || high) && from >= min && to <= max && from <= to ? [from, to] : refuse();
};
const among = (known) => (value) => (Object.hasOwn(known, value) ? value : refuse());
const FIELDS = {
  q: text(80),
  commander: text(150),
  partner: text(150),
  card: text(150),
  author: text(60),
  // In the order of the game, whatever the order they come in.
  colors: (value) =>
    /^(c|[wubrg]{1,5})$/i.test(value) && new Set(value.toLowerCase()).size === value.length
      ? [..."wubrgc"].filter((c) => value.toLowerCase().includes(c)).join("")
      : refuse(),
  format: (value) => (formatOf.has(value) ? value : refuse()),
  theme: among(THEMES),
  companion: among(COMPANIONS),
  bracket: (value) =>
    /^[1-5]{1,5}$/.test(value) && new Set(value).size === value.length ? [...value].map(Number).sort() : refuse(),
  size: range(1, 1000),
  sort: (value) => (value === "views" || value === "updated" ? value : refuse()),
  from: (value) => (/^\d{1,4}(-\d{1,4}){0,4}$/.test(value) ? value.split("-").map(Number) : refuse()),
};
function readFilters(query) {
  const filters = {};
  for (const [name, value] of query) {
    if (!Object.hasOwn(FIELDS, name) || name in filters || value.length > 300) refuse();
    filters[name] = FIELDS[name](value);
  }
  if (filters.partner && !filters.commander) refuse();
  const leads = filters.commander || filters.bracket;
  if (leads && filters.format && !formatOf.get(filters.format).lead) refuse();
  if (filters.author?.includes("@")) refuse();
  return filters;
}

// The usual order, and how an address says it.
const LATEST = "-updatedAt";
/* The lists to read at Archidekt for some filters. More than one is put together by
 * the order of the page: each bracket is a list of its own. `within` is a list
 * where the decks also have to be, and `keep` what only the answer can tell. */
function planOf(filters, identity) {
  const base = {
    orderBy: filters.sort === "views" ? "-viewCount" : LATEST,
    size: String(filters.size?.[0] || SMALLEST),
    sizeLogic: "GTE",
  };
  if (filters.format) base.deckFormat = String(formatOf.get(filters.format).id);
  if (filters.colors) base.colors = filters.colors === "c" ? "" : [...filters.colors.toUpperCase()].join(",");
  if (filters.q) base.name = filters.q.toLowerCase();
  if (filters.commander) base.commanderName = filters.commander;
  if (filters.author) base.ownerUsername = filters.author;
  const tag = filters.companion ? COMPANIONS[filters.companion][0] : filters.theme && THEMES[filters.theme][0];
  if (tag) base.deckTagId = String(tag);

  const keep = [];
  if (filters.size?.[1] < 1000) keep.push((deck) => deck.size <= filters.size[1]);
  if (filters.companion && filters.theme) keep.push((deck) => deck.tags.includes(THEMES[filters.theme][0]));

  // Their search knows one commander. The other one is a card of the deck, and the
  // colors of both together leave out who only plays it as one more card.
  let within = null;
  if (filters.partner) {
    if (!filters.colors && identity) base.colors = identity;
    if (filters.card) within = { ...base, cardName: filters.partner };
  }
  if (filters.card || filters.partner) base.cardName = filters.card || filters.partner;

  const lists = filters.bracket ? filters.bracket.map((n) => ({ ...base, edhBracket: String(n) })) : [base];
  return { lists, within, keep };
}
const pathOf = (list, page) => {
  const query = new URLSearchParams(list);
  query.sort();
  if (page > 1) query.append("page", String(page));
  return `/api/decks/v3/?${query}`;
};

/* ---------- what they answer ---------- */

// Written by strangers: no control characters, and nothing that turns the line around.
const clean = (value, max) =>
  String(value ?? "")
    .replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .replace(/[\ud800-\udbff]$/, "");
// For the lists: a deck opened by its address is shown as its author named it.
const isFit = (deck) => !isRude(deck.name) && !isRude(deck.by);
const whole = (value) => (Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0);
const colorsOf = (counts) =>
  [..."WUBRG"]
    .filter((c) => counts?.[c] > 0)
    .join("")
    .toLowerCase();
// Some people sign up with an email address as their name.
const authorOf = (owner) => {
  const name = clean(owner?.username, 60);
  return name.includes("@") ? { by: name.split("@")[0] } : { by: name, author: true };
};
// The card in the picture of a deck: the one its author chose, or the one Archidekt did.
const cardIn = (...addresses) =>
  addresses
    .filter((address) => /archidekt-card-images\/|card-images\.archidekt\.com\//.test(address || ""))
    .map((address) => UUID.exec(address)?.[0].toLowerCase())
    .find(Boolean) || "";
const artOf = (deck) => cardIn(deck.customFeatured, deck.featured);
const tagIds = (tags) =>
  Array.isArray(tags)
    ? tags
        .map((t) => t?.tag)
        .filter(Number.isInteger)
        .slice(0, 60)
    : [];

function slimPage(data) {
  if (!Array.isArray(data?.results)) throw new ApiError(502, "source_unavailable");
  const items = [];
  data.results.slice(0, 200).forEach((deck, i) => {
    const tags = tagIds(deck?.tags);
    if (
      !Number.isSafeInteger(deck?.id) ||
      deck.id <= 0 ||
      deck.private ||
      deck.unlisted ||
      !(deck.size > 0) ||
      !clean(deck.name, 200) ||
      tags.includes(UNMODIFIED_PRECON) ||
      PRECON_ACCOUNT.test(deck.owner?.username || "")
    )
      return;
    items.push({
      i,
      id: deck.id,
      name: clean(deck.name, 200),
      ...authorOf(deck.owner),
      size: whole(deck.size),
      format: formatName.get(deck.deckFormat) || "",
      bracket: deck.edhBracket >= 1 && deck.edhBracket <= 5 ? whole(deck.edhBracket) : 0,
      colors: colorsOf(deck.colors),
      art: artOf(deck),
      auto: cardIn(deck.featured), // only to know who leads it (deck-leads.cjs)
      views: whole(deck.viewCount),
      updated: Date.parse(deck.updatedAt) || 0,
      tags,
    });
  });
  return { items, length: data.results.length, last: !data.next, count: whole(data.count) };
}

/* One deck, in the same shape Archidekt has and with only what is read of it, so one
 * reader (src/core/archidekt-deck.js) serves the page and the table. */
function slimDeck(data) {
  if (!Array.isArray(data?.cards)) throw new ApiError(502, "source_unavailable");
  const face = (value) => ({
    name: clean(value?.name, 200),
    manaCost: clean(value?.manaCost, 100),
    types: Array.isArray(value?.types) ? value.types.map((t) => clean(t, 40)).slice(0, 10) : [],
    colors: Array.isArray(value?.colors) ? value.colors.map((c) => clean(c, 10)).slice(0, 6) : [],
  });
  const deck = {
    id: whole(data.id),
    name: clean(data.name, 200),
    ...authorOf(data.owner),
    format: formatName.get(data.deckFormat) || "",
    deckFormat: whole(data.deckFormat), // for the game (src/play/formats.js)
    bracket: data.edhBracket >= 1 && data.edhBracket <= 5 ? whole(data.edhBracket) : 0,
    art: artOf(data),
    views: whole(data.viewCount),
    updated: Date.parse(data.updatedAt) || 0,
    hidden: !!(data.private || data.unlisted),
    tags: tagIds(data.deckTags),
    categories: (Array.isArray(data.categories) ? data.categories : []).slice(0, 300).map((c) => ({
      name: clean(c?.name, 100),
      isPremier: !!c?.isPremier,
      includedInDeck: c?.includedInDeck !== false,
    })),
    cards: data.cards.slice(0, 5000).flatMap((item) => {
      const card = item?.card,
        oracle = card?.oracleCard;
      if (!oracle?.name) return [];
      return {
        quantity: Math.min(10000, whole(item.quantity)) || 1,
        categories: (Array.isArray(item.categories) ? item.categories : []).slice(0, 20).map((c) => clean(c, 100)),
        ...(item.companion && { companion: true }),
        card: {
          uid: UUID.exec(card.uid || "")?.[0].toLowerCase() || "",
          collectorNumber: clean(card.collectorNumber, 20),
          edition: { editioncode: clean(card.edition?.editioncode, 10) },
          oracleCard: {
            ...face(oracle),
            cmc: Number(oracle.cmc) || 0,
            layout: clean(oracle.layout, 30),
            faces: (Array.isArray(oracle.faces) ? oracle.faces : []).slice(0, 4).map(face),
          },
        },
      };
    }),
  };
  deck.kin = kinOf(data, deck);
  deck.art ||= faceOf(deck);
  return deck;
}

// A deck with no picture shows its commander, or the card that says most about it: the
// one the plan is about, better if it is somebody and the more copies there are.
function faceOf({ cards, kin }) {
  const value = ({ quantity, card: { oracleCard } }) => {
    if (oracleCard.name === kin.lead) return Infinity;
    const someone = oracleCard.types.some((type) => type === "Creature" || type === "Planeswalker");
    return oracleCard.types.includes("Land")
      ? 0
      : (0.25 + (kin.cards[oracleCard.name] || 0)) * quantity * (someone ? 3 : 1);
  };
  return cards.filter(({ card }) => card.uid).sort((a, b) => value(b) - value(a))[0]?.card.uid || "";
}

// What is needed to find decks like this one. It stays here: the page has no use for it.
const IDENTITY = { White: "w", Blue: "u", Black: "b", Red: "r", Green: "g" };
function kinOf(data, deck) {
  const facts = new Map(data.cards.map((item) => [clean(item?.card?.oracleCard?.name, 200), item?.card?.oracleCard]));
  const cards = ArchidektDeck.read(deck)
    .filter(({ section }) => section === "commander" || section === "mainboard")
    .map(({ name, type, section }) => {
      const { edhrecRank, oTags, colorIdentity } = facts.get(name) || {};
      return {
        name,
        rank: whole(edhrecRank),
        roles: (Array.isArray(oTags) ? oTags : []).slice(0, 60).map((role) => clean(role, 60)),
        land: type === "Land",
        lead: section === "commander",
        colors: (Array.isArray(colorIdentity) ? colorIdentity : []).map((c) => IDENTITY[c] || ""),
      };
    });
  const own = DeckKin.profile(cards),
    colors = new Set(cards.flatMap((card) => card.colors));
  return {
    ...own,
    seek: DeckKin.signatures(cards, own, 3),
    lead: cards.find((card) => card.lead)?.name || "",
    colors: [..."wubrg"].filter((c) => colors.has(c)).join(""),
    format: whole(data.deckFormat),
  };
}

/* ---------- where the answers are kept ---------- */

// The name of an answer says what somebody searched for, so only its hash is kept.
const keyOf = (address) => createHash("sha256").update(address.toLowerCase()).digest("base64url").slice(0, 27);

function createStore({ dataDir, now, maxRows, maxDecks = 30000, inMemory = 200 }) {
  const recent = new Map(); // key -> { packed, at }
  let db = null,
    q = null;
  try {
    const { DatabaseSync } = require("node:sqlite");
    db = new DatabaseSync(path.join(dataDir, "archidekt.db"));
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS answers (
        key TEXT PRIMARY KEY, body BLOB NOT NULL, at INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS answers_at ON answers (at);
      CREATE TABLE IF NOT EXISTS decks (
        id INTEGER PRIMARY KEY, listed INTEGER NOT NULL, seen INTEGER NOT NULL,
        have INTEGER NOT NULL, since INTEGER NOT NULL
      );
    `);
    q = {
      get: db.prepare("SELECT body, at FROM answers WHERE key = ?"),
      put: db.prepare("INSERT OR REPLACE INTO answers (key, body, at) VALUES (?, ?, ?)"),
      drop: db.prepare("DELETE FROM answers WHERE key = ?"),
      old: db.prepare("DELETE FROM answers WHERE at < ?"),
      decks: db.prepare("SELECT * FROM decks ORDER BY max(seen, since)"),
      deck: db.prepare("INSERT OR REPLACE INTO decks (id, listed, seen, have, since) VALUES (?, ?, ?, ?, ?)"),
      gone: db.prepare("DELETE FROM decks WHERE max(seen, since) < ?"),
      over: db.prepare("DELETE FROM answers WHERE key IN (SELECT key FROM answers ORDER BY at DESC LIMIT -1 OFFSET ?)"),
    };
  } catch (error) {
    // The memory goes on alone.
    console.error(`deck answers are not on disk (${error.code || error.name})`);
  }
  const attempt = (run) => {
    try {
      return run();
    } catch (error) {
      console.error(`deck answers unreadable (${error.code || error.name})`);
      return undefined;
    }
  };
  /* What each deck was like when a search last showed it, and which of its versions is
   * kept: { listed, seen, have, since }, the first and the third being the time of its
   * last change. This is how a kept deck is known to be old without asking for it. */
  const decks = new Map();
  for (const { id, ...known } of (q && attempt(() => q.decks.all())) || []) decks.set(id, known);
  function note(id, change) {
    const known = { listed: 0, seen: 0, have: 0, since: 0, ...decks.get(id), ...change };
    decks.delete(id);
    decks.set(id, known);
    if (decks.size > maxDecks) decks.delete(decks.keys().next().value);
    if (q) q.deck.run(id, known.listed, known.seen, known.have, known.since);
  }
  const together = (run) =>
    attempt(() => {
      db?.exec("BEGIN");
      try {
        run();
      } finally {
        db?.exec("COMMIT");
      }
    });
  function remember(key, entry) {
    recent.delete(key);
    recent.set(key, entry);
    if (recent.size > inMemory) recent.delete(recent.keys().next().value);
  }
  return {
    get(address) {
      const key = keyOf(address);
      let entry = recent.get(key);
      if (!entry && q) {
        const row = attempt(() => q.get.get(key));
        if (row) entry = { packed: Buffer.from(row.body), at: row.at };
      }
      if (!entry) return null;
      remember(key, entry);
      const value = attempt(() => JSON.parse(gunzipSync(entry.packed)));
      return value ? { value, at: entry.at } : null;
    },
    age(address) {
      const key = keyOf(address),
        at = recent.get(key)?.at ?? (q && attempt(() => q.get.get(key))?.at);
      return at ? now() - at : Infinity;
    },
    put(address, value) {
      const key = keyOf(address),
        packed = gzipSync(JSON.stringify(value), { level: 6 }),
        at = now();
      remember(key, { packed, at });
      if (q) attempt(() => q.put.run(key, packed, at));
    },
    drop(address) {
      const key = keyOf(address);
      recent.delete(key);
      if (q) attempt(() => q.drop.run(key));
    },
    deck: (id) => decks.get(id),
    // The decks of a page of a search, as they are today.
    listed: (items) =>
      together(() => {
        for (const { id, updated } of items)
          note(id, { listed: Math.max(updated, decks.get(id)?.listed || 0), seen: now() });
      }),
    // The version that is now kept, or that is known to be gone.
    kept: (id, updated) => attempt(() => note(id, { have: updated, since: now() })),
    purge() {
      const old = now() - KEPT;
      for (const [id, known] of decks) if (Math.max(known.seen, known.since) < old) decks.delete(id);
      if (!q) return;
      attempt(() => q.gone.run(old));
      attempt(() => q.old.run(old));
      attempt(() => q.over.run(maxRows));
    },
    close: () => attempt(() => db?.close()),
  };
}

/* ---------- what is worth having ready ---------- */

const PAIRS = ["wu", "wb", "wr", "wg", "ub", "ur", "ug", "br", "bg", "rg"];
const SOUGHT = [
  "The Ur-Dragon",
  "Atraxa, Praetors' Voice",
  "Edgar Markov",
  "Krenko, Mob Boss",
  "Kaalia of the Vast",
  "Yuriko, the Tiger's Shadow",
  "Sauron, the Dark Lord",
  "Y'shtola, Night's Blessed",
  "Giada, Font of Hope",
  "Lathril, Blade of the Elves",
  "Miirym, Sentinel Wyrm",
  "Isshin, Two Heavens as One",
  "Meren of Clan Nel Toth",
  "Muldrotha, the Gravetide",
  "Chatterfang, Squirrel General",
  "Nekusar, the Mindrazer",
  "Pantlaza, Sun-Favored",
  "Teval, the Balanced Scale",
  "Kenrith, the Returned King",
  "Wilhelt, the Rotcleaver",
  "Sephiroth, Fabled SOLDIER",
];
const FIRST = [{ format: "commander" }, { format: "commander", sort: "views" }, {}, { sort: "views" }];
const LIKELY = [
  ...FORMATS.filter((f) => f.key !== "commander").map((f) => ({ format: f.key })),
  ...["w", "u", "b", "r", "g", "c", ...PAIRS, "wubrg"].map((colors) => ({ colors })),
  ...["w", "u", "b", "r", "g", ...PAIRS].map((colors) => ({ colors, format: "commander" })),
  ...Object.keys(THEMES)
    .slice(0, 30)
    .map((theme) => ({ theme })),
  ...SOUGHT.map((commander) => ({ commander })),
  ...[1, 2, 3, 4, 5].map((n) => ({ bracket: [n] })),
];

const KEPT = 30 * DAY;

function createBrowse({
  archidekt,
  dataDir,
  // The cards, when we have them.
  cardNamed = () => null,
  cardWithId = () => null,
  now = Date.now,
  searchFor = 12 * HOUR,
  latestFor = HOUR, // the latest decks are others soon
  unseenFor = 7 * DAY, // how long a deck is trusted with no search showing it
  editingFor = 10 * MINUTE, // somebody changing a deck does not make us ask at every change
  holdMs = 8000,
  perMinute = 120,
  waitingPerIp = 3,
  maxRows = 8000,
  warm = false,
  warmEvery = 30000,
  calmHours = [5, 10], // UTC: night in the Americas, before work in Europe
} = {}) {
  const limiter = createLimiter(perMinute, 60000, now),
    store = createStore({ dataDir, now, maxRows }),
    waiting = new Map(); // ip -> requests held for it

  class Later extends Error {
    constructor(address) {
      super("later");
      this.address = address;
    }
  }

  // Asks and keeps. The answer is kept even when who asked is gone.
  const renewing = new Map();
  function renew(address, slim, turn) {
    const asked = archidekt.ask(address, turn);
    if (!renewing.has(address)) {
      const done = asked.promise
        .then((data) => {
          const value = slim(data);
          store.put(address, value);
          if (value.items) store.listed(value.items);
          else store.kept(value.id, value.updated);
          return value;
        })
        .finally(() => renewing.delete(address));
      // Taken down, or closed by its author: the copy goes too.
      done.catch((error) => {
        if (error.status !== 404) return;
        store.drop(address);
        const id = Number(/^\/api\/decks\/(\d+)\/$/.exec(address)?.[1]);
        if (id) store.kept(id, store.deck(id)?.listed || 0);
      });
      renewing.set(address, done);
    }
    return { promise: renewing.get(address), leave: asked.leave };
  }

  /* The kept answer, or a new one. `visit` is somebody at a screen: how long it can
   * still be held, and whether they are there. */
  async function answer(address, slim, { fresh, turn, visit }) {
    const kept = store.get(address);
    if (kept && fresh(kept)) return kept.value;
    if (kept) {
      renew(address, slim, "renew").leave();
      return kept.value;
    }
    const { promise, leave } = renew(address, slim, turn);
    let timer;
    try {
      return await Promise.race([
        promise,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Later(address)), Math.max(0, visit.until - Date.now()));
          visit.gone.addEventListener("abort", () => reject(new Later(address)), { once: true });
        }),
      ]);
    } finally {
      clearTimeout(timer);
      leave();
    }
  }

  const goodFor = (address) => (address.includes(LATEST) ? latestFor : searchFor),
    freshSearch = (address) => (kept) => now() - kept.at < goodFor(address);
  /* A deck is good until a search shows that it changed. One that no search shows any
   * more may have been closed, so it is looked at again after some days. */
  function freshDeck({ value, at }) {
    const { listed = 0, seen = 0 } = store.deck(value.id) || {};
    if (now() - at < editingFor) return true;
    if (listed > value.updated || (value.hidden && seen > at) || !value.kin) return false;
    return now() - Math.max(at, seen) < unseenFor;
  }

  /* ---- Who leads a deck ---- */

  const faces = new Map(); // id of a printing -> what it says of leading
  function leadWithId(id) {
    if (!id) return null;
    if (!faces.has(id)) {
      const card = cardWithId(id);
      if (!card) return null;
      faces.set(id, slimLead(card));
      if (faces.size > 5000) faces.delete(faces.keys().next().value);
    }
    return faces.get(id);
  }
  // The test for the decks of a search by commander. With no cards of ours, or a name they
  // do not have, the search is trusted.
  function ledBy(...names) {
    const cards = names.filter(Boolean).map((name) => cardNamed(name));
    if (!cards.length || !cards.every(Boolean)) return () => true;
    const wanted = cards.map(slimLead);
    return (deck) => {
      const address = deckPath(deck.id),
        isKept = (store.deck(deck.id)?.have || 0) >= deck.updated;
      const { fits, sure } = judge(wanted, {
        auto: leadWithId(deck.auto),
        chosen: leadWithId(deck.art),
        kept: isKept ? store.get(address)?.value : null,
      });
      // Who looks next is told by the cards.
      if (!sure && !isKept && archidekt.room() >= 5) renew(address, slimDeck, "warm").leave();
      return fits;
    };
  }

  async function collect(filters, visit) {
    const partner = filters.partner && !filters.colors;
    const { lists, within, keep } = planOf(
      filters,
      partner ? unionOf(...[filters.commander, filters.partner].map((name) => cardNamed(name)?.color_identity)) : null,
    );
    const at = filters.from || lists.map(() => 0);
    if (at.length !== lists.length) refuse();
    if (filters.commander) keep.push(ledBy(filters.commander, filters.partner));
    const field = filters.sort === "views" ? "views" : "updated",
      decks = [],
      turn = filters.from ? "more" : "screen";
    const known = new Map();
    const read = (list, page) => {
      const address = pathOf(list, page);
      if (!known.has(address))
        known.set(address, answer(address, slimPage, { fresh: freshSearch(address), turn, visit }));
      return known.get(address);
    };
    let budget = 4; // pages of theirs beyond the first of each list

    // The next deck of a list from a position on, or null at its end.
    async function next(i) {
      for (;;) {
        const page = Math.floor(at[i] / SOURCE_PAGE) + 1;
        if (page > LAST_PAGE) return null;
        const { items, length, last } = await read(lists[i], page),
          inside = at[i] % SOURCE_PAGE,
          deck = items.find((item) => item.i >= inside);
        if (deck) return deck;
        if (last || length < SOURCE_PAGE) return null;
        if (budget-- <= 0) return undefined;
        at[i] = page * SOURCE_PAGE;
      }
    }
    // The decks of the other list as far down as this one.
    const others = new Set();
    let othersPage = 0,
      othersDown = Infinity;
    async function isWithin(deck) {
      while (!others.has(deck.id) && othersDown >= deck[field]) {
        if (othersPage >= LAST_PAGE) return false;
        const { items, last } = await read(within, ++othersPage);
        for (const item of items) others.add(item.id);
        othersDown = last ? -1 : (items.at(-1)?.[field] ?? othersDown);
      }
      return others.has(deck.id);
    }

    let done = false;
    try {
      const heads = await Promise.all(lists.map((_, i) => next(i)));
      while (decks.length < PAGE && !heads.includes(undefined)) {
        let best = -1;
        heads.forEach((deck, i) => {
          if (deck && (best < 0 || deck[field] > heads[best][field])) best = i;
        });
        if (best < 0) {
          done = true;
          break;
        }
        const deck = heads[best];
        if (isFit(deck) && keep.every((test) => test(deck)) && (!within || (await isWithin(deck)))) decks.push(deck);
        at[best] += deck.i - (at[best] % SOURCE_PAGE) + 1;
        heads[best] = await next(best);
      }
      if (heads.every((deck) => deck === null)) done = true;
    } catch (error) {
      // Half a page now is better than a whole one in a minute.
      if (decks.length < PAGE / 2) throw error;
    }

    let total = null;
    const exact = keep.length === (filters.commander ? 1 : 0);
    if (!filters.from && !within && exact) {
      const firsts = lists.map((list) => store.get(pathOf(list, 1))?.value);
      // A thousand is where they stop counting.
      if (firsts.some((page) => page?.count >= 1000)) total = 1000;
      // Some of those found by commander have another one, and how many is not known.
      else if (firsts.every(Boolean) && !filters.commander)
        total = firsts.reduce((n, page) => n + Math.max(0, page.count - (page.length - page.items.length)), 0);
    }
    return {
      decks: decks.map(({ i, auto, tags, ...deck }) => ({
        ...deck,
        art: deck.art || pictureOf(deck.id),
        tags: tags.filter((id) => KNOWN_TAGS.has(id)),
      })),
      from: done ? null : at.join("-"),
      total,
    };
  }
  // A search tells nothing of the cards, so a deck with no picture is read for one, with
  // time to spare. Who looks next sees it.
  function pictureOf(id) {
    if (store.deck(id)?.have) return store.get(deckPath(id))?.value.art || "";
    if (archidekt.room() >= 5) renew(deckPath(id), slimDeck, "warm").leave();
    return "";
  }
  const unionOf = (a, b) => a && b && [..."WUBRG"].filter((c) => a.includes(c) || b.includes(c)).join(",");

  // Holds a request while its turn comes, and says how long it should take when it does not.
  async function hold(req, res, run) {
    const origin = req.headers["sec-fetch-site"];
    if (origin && origin !== "same-origin") throw new ApiError(403, "unsupported");
    const ip = clientIp(req);
    if (!limiter.take(ip)) throw new ApiError(429, "rate_limited");
    if ((waiting.get(ip) || 0) >= waitingPerIp) throw new ApiError(429, "rate_limited");
    waiting.set(ip, (waiting.get(ip) || 0) + 1);
    const gone = new AbortController(),
      left = () => gone.abort();
    res.once("close", left);
    try {
      const value = await run({ until: Date.now() + holdMs, gone: gone.signal });
      if (!res.destroyed)
        sendJson(res, 200, value, { "Cache-Control": "private, max-age=300", "X-Robots-Tag": "noindex" });
    } catch (error) {
      if (!(error instanceof Later)) throw error;
      if (!res.destroyed) sendJson(res, 202, { wait: archidekt.wait(error.address) });
    } finally {
      res.off("close", left);
      const rest = waiting.get(ip) - 1;
      if (rest) waiting.set(ip, rest);
      else waiting.delete(ip);
    }
  }

  const deckPath = (id) => `/api/decks/${id}/`;
  const shown = ({ kin, ...deck }) => deck;
  const list = (req, res, query) => {
    const filters = readFilters(query);
    return hold(req, res, (visit) => collect(filters, visit));
  };
  const open = (req, res, id) => {
    if (!/^[1-9]\d{0,9}$/.test(id)) refuse();
    return hold(req, res, async (visit) => {
      const deck = await answer(deckPath(id), slimDeck, { fresh: freshDeck, turn: "screen", visit });
      // Who has the link can bring it to the table; here only what its author shows.
      if (deck.hidden) throw new ApiError(404, "not_found");
      return shown(deck);
    });
  };

  /* Decks like this one: those of the same commander, and those that also play the cards
   * that say most about it. The order is made here (deck-kin.cjs). These searches can
   * wait for the ones somebody asked for, and are good for a week. */
  const similar = (req, res, id) => {
    if (!/^[1-9]\d{0,9}$/.test(id)) refuse();
    return hold(req, res, async (visit) => {
      const deck = await answer(deckPath(id), slimDeck, { fresh: freshDeck, turn: "more", visit });
      if (deck.hidden) throw new ApiError(404, "not_found");
      const { kin } = deck;
      // Kept from before there was this page.
      if (!kin) {
        renew(deckPath(id), slimDeck, "more").leave();
        throw new Later(deckPath(id));
      }
      const base = {
        orderBy: "-viewCount",
        size: String(SMALLEST),
        sizeLogic: "GTE",
        ...(kin.format && { deckFormat: String(kin.format) }),
      };
      // With a commander the colors say what the deck can play. Without one, a deck of
      // the same plan may well have one color more.
      const colors = { colors: [...kin.colors.toUpperCase()].join(",") };
      const searches = kin.seek.map((name) => [
        { card: name, weight: kin.cards[name] },
        { ...base, cardName: name, ...(kin.lead && colors) },
      ]);
      if (kin.lead) searches.unshift([{ commander: true }, { ...base, commanderName: kin.lead }]);
      const isLed = ledBy(kin.lead);
      const read = async (wanted) => {
        const answers = await Promise.allSettled(
          wanted.map(([, list]) =>
            answer(pathOf(list, 1), slimPage, { fresh: (kept) => now() - kept.at < 7 * DAY, turn: "more", visit }),
          ),
        );
        const late = answers.find(({ reason }) => reason instanceof Later);
        if (late) throw late.reason;
        if (answers.length && !answers.some(({ value }) => value)) throw new ApiError(502, "source_unavailable");
        return answers.flatMap(({ value }, i) =>
          value
            ? [
                {
                  why: wanted[i][0],
                  items: value.items.filter((one) => isFit(one) && (!wanted[i][0].commander || isLed(one))),
                  count: value.count,
                },
              ]
            : [],
        );
      };
      const lists = await read(searches);
      // Cards nobody else plays: at least the same format and colors.
      if (lists.reduce((n, { items }) => n + items.length, 0) < 12)
        lists.push(...(await read([[{}, { ...base, ...colors }]])));

      let opened = 60; // reading one costs, and the first ones of each list matter most
      const profileOf = (other) =>
        store.deck(other)?.have && opened-- > 0 ? store.get(deckPath(other))?.value.kin || null : null;
      const chosen = DeckKin.rank({ ...deck, colors: kin.colors }, lists, { profileOf });
      // With time to spare, the first ones are read: they are the next to be opened, and
      // the order gets better when their cards are known.
      if (archidekt.room() >= 5)
        for (const { item } of chosen.filter(({ item }) => !store.deck(item.id)?.have).slice(0, 3))
          renew(deckPath(item.id), slimDeck, "warm").leave();
      return {
        decks: chosen.map(({ item: { i, auto, tags, ...item }, commander, cards, tags: common }) => ({
          ...item,
          art: item.art || pictureOf(item.id),
          tags: tags.filter((tag) => KNOWN_TAGS.has(tag)),
          why: { commander, cards, tags: common.filter((tag) => KNOWN_TAGS.has(tag)) },
        })),
      };
    });
  };
  /* A deck brought by its link (deck.cjs). Its author may have just changed it, so an
   * answer only counts for a minute, unless there is no other. */
  async function byLink(id) {
    const address = deckPath(id),
      kept = store.get(address);
    if (kept && now() - kept.at < 60000) return shown(kept.value);
    const { promise, leave } = renew(address, slimDeck, "screen");
    let timer;
    try {
      return shown(
        await Promise.race([
          promise,
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new ApiError(429, "rate_limited")), 25000);
          }),
        ]),
      );
    } catch (error) {
      if (kept && error.status !== 404) return shown(kept.value);
      throw error;
    } finally {
      clearTimeout(timer);
      leave();
    }
  }

  /* Slowly, with most of the minute left for visitors. The usual searches wait for the
   * hours when there are fewer of them; what the first screen needs does not. */
  function warmOne() {
    if (archidekt.room() < 5) return;
    const hour = new Date(now()).getUTCHours(),
      calm = hour >= calmHours[0] && hour < calmHours[1];
    const addresses = (all) => all.flatMap((filters) => planOf(filters).lists.map((one) => pathOf(one, 1)));
    // A little before the end, so that nobody meets an old one.
    const due = (good) => (address) => store.age(address) > good(address) * (calm ? 0.6 : 1);
    // The usual searches come once a night: who opens one has it renewed.
    const next = addresses(FIRST).find(due(goodFor)) || (calm && addresses(LIKELY).find(due(() => searchFor)));
    if (next) return void renew(next, slimPage, "warm").leave();
    const id = nextDeck();
    if (id) renew(deckPath(id), slimDeck, "warm").leave();
  }
  /* The decks that the most viewed lists of the first screen show, the first of each and
   * then the second. The latest ones are left out: they are others in an hour. A deck is
   * tried once each time the line is made again. */
  let toWarm = [],
    madeAt = -Infinity;
  function nextDeck() {
    if (now() - madeAt >= HOUR) {
      madeAt = now();
      const lists = FIRST.filter((filters) => filters.sort === "views")
        .flatMap((filters) => planOf(filters).lists)
        .map((one) => store.get(pathOf(one, 1))?.value.items.slice(0, PAGE) || []);
      toWarm = [
        ...new Set(Array.from({ length: PAGE }, (_, i) => lists.flatMap((items) => items[i]?.id || [])).flat()),
      ];
    }
    const i = toWarm.findIndex((id) => {
      const { listed = 0, have = 0, since = 0 } = store.deck(id) || {};
      return !since || listed > have || now() - since > KEPT - 5 * DAY;
    });
    return i < 0 ? null : toWarm.splice(i, 1)[0];
  }
  const timers = [setInterval(() => store.purge(), DAY)];
  if (warm) timers.push(setInterval(warmOne, warmEvery));
  for (const timer of timers) timer.unref();

  return {
    list,
    open,
    similar,
    byLink,
    warmOne,
    purge: store.purge,
    stop() {
      timers.forEach(clearInterval);
      store.close();
    },
  };
}

module.exports = { createBrowse, readFilters, planOf, pathOf, slimPage, slimDeck };
