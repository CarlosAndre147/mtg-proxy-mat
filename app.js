"use strict";

/* ============================================================
 * MtG Proxy Printer
 * - Load a decklist from Moxfield, Archidekt, MTGTop8 or CubeCobra
 *   (or pasted text)
 * - Fetch card images from Scryfall in a chosen language
 * - Fallback: English image + official translated text overlay
 * - Generate an A4 or US Letter PDF, 9 cards per page, 62 x 87 or 63 x 88 mm each
 * ============================================================ */

const SCRYFALL = "https://api.scryfall.com";

// Proxies tried in order (Moxfield / MTGTop8 / CubeCobra deck exports do
// not send CORS headers).
// - corsproxy.io works for MTGTop8 but is blocked by Moxfield's Cloudflare.
// - r.jina.ai reaches Moxfield too; it wraps the response in a markdown
//   preamble ("Markdown Content:") that gets stripped by `post`.
const PROXIES = [
  { wrap: (u) => u },
  { wrap: (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}` },
  { wrap: (u) => `https://r.jina.ai/${u}`, post: stripJinaPreamble },
  {
    wrap: (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
  },
  {
    wrap: (u) =>
      `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(u)}`,
  },
];

function stripJinaPreamble(text) {
  const marker = "Markdown Content:";
  const i = text.indexOf(marker);
  return i === -1 ? text : text.slice(i + marker.length).trimStart();
}

// Layouts whose faces have separate images (both faces get printed as proxies).
const TWO_IMAGE_LAYOUTS = new Set([
  "transform",
  "modal_dfc",
  "double_faced_token",
  "reversible_card",
  "meld",
]);

// State: list of {name, qty, section, status, faces: [dataURL], printedName}
let cards = [];
let emptyDeck = false; // "start empty and add cards one by one" mode
let deckTitle = "";

const $ = (id) => document.getElementById(id);

// Native name of the currently selected CARD language ("Français"…), as
// written in the dropdown — used in the status line while searching prints.
const cardLangName = () =>
  $("language").selectedOptions[0]?.textContent || $("language").value;

/* ------------------------------------------------------------
 * Small utilities
 * ---------------------------------------------------------- */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Let input and progress run between chunks of work. Unlike setTimeout(0),
// a message is not held back to one per second when the tab is hidden.
const yieldToUI = () =>
  globalThis.scheduler?.yield
    ? globalThis.scheduler.yield()
    : typeof MessageChannel === "function"
      ? new Promise((resolve) => {
          const channel = new MessageChannel();
          channel.port1.onmessage = () => {
            channel.port1.close();
            resolve();
          };
          channel.port2.postMessage(0);
        })
      : sleep(0);

// Scryfall asks for 50–100 ms between requests, and searches are limited
// further: about 25 searches in 15 s got the browser blocked for a while.
// Starts are spaced here: 100 ms between any two requests, one second
// between two searches. Imports avoid most searches altogether. Callers need
// no fixed pause after each response (pauses that a hidden tab would stretch
// to a full second).
let scryfallNextStart = 0,
  scryfallNextSearch = 0;
async function scryfallTurn(url) {
  const now = performance.now();
  const search = /\/cards\/search/.test(String(url));
  const start = Math.max(
    now,
    scryfallNextStart,
    search ? scryfallNextSearch : 0,
  );
  scryfallNextStart = start + 100;
  if (search) scryfallNextSearch = start + 1000;
  if (start > now) await sleep(start - now);
}

// Fetch with retry + exponential backoff. Scryfall throttling can surface
// either as HTTP 429 or as a CORS/network failure (Cloudflare error responses
// carry no CORS headers, so fetch throws), and the block can last several
// seconds — back off up to ~16 s before giving up.
async function fetchRetry(url, opts = undefined, tries = 6) {
  let lastError = null;
  for (let i = 0; i < tries; i++) {
    try {
      const scryfall = String(url).startsWith("https://api.scryfall.com/");
      if (scryfall) await scryfallTurn(url);
      const resp = await fetch(url, opts);
      if (resp.status === 429 || resp.status >= 500) {
        lastError = new Error(`HTTP ${resp.status}`);
      } else {
        if (scryfall) {
          const json = resp.json.bind(resp);
          resp.json = async () => ProxyCore.slimScryfall(await json());
        }
        return resp; // includes 404 etc. — the caller decides
      }
    } catch (e) {
      lastError = e;
    }
    const wait = Math.min(30000, 1000 * 2 ** i);
    // A refused burst can last a while; say so instead of looking stuck.
    if (i >= 1 && String(url).startsWith("https://api.scryfall.com/"))
      setStatus(t("status.scryfallWait", { s: Math.round(wait / 1000) }));
    await sleep(wait);
  }
  throw lastError || new Error("Request failed");
}

// While several decks import, every status line names which one it is, and
// the bar covers the whole batch rather than restarting for each deck.
let importBatchLabel = "",
  importBatchStep = null; // { i, n }, 1-based
function setStatus(text, frac = null, isError = false) {
  $("status").classList.remove("hidden");
  const st = $("status-text");
  const line = importBatchLabel ? `${importBatchLabel} · ${text}` : text;
  st.textContent = line;
  st.classList.toggle("error", isError);
  const overall =
    frac !== null && importBatchStep
      ? (importBatchStep.i - 1 + frac) / importBatchStep.n
      : frac;
  if (overall !== null) {
    $("progress-bar").style.width = `${Math.round(overall * 100)}%`;
  }
  // The import dialog covers the page; it shows the same progress inside.
  if ($("session-import-dialog")?.open && !isError) {
    $("import-progress").hidden = false;
    $("import-progress-text").textContent = line;
    if (overall !== null)
      $("import-progress-bar").style.width = `${Math.round(overall * 100)}%`;
  }
}

function hideStatus() {
  $("status").classList.add("hidden");
  $("progress-bar").style.width = "0%";
  if ($("import-progress")) $("import-progress").hidden = true;
}

async function fetchWithProxies(url, { json = false } = {}) {
  let lastError = null;
  for (const { wrap, post } of PROXIES) {
    try {
      const resp = await fetch(wrap(url), {
        signal: AbortSignal.timeout(45000),
      });
      if (!resp.ok) {
        lastError = new Error(`HTTP ${resp.status}`);
        continue;
      }
      let text = await resp.text();
      if (post) text = post(text);
      if (!json) return text;
      // Be tolerant of proxies that add wrappers around the JSON body
      const start = text.indexOf("{");
      if (start === -1) {
        lastError = new Error("No JSON in response");
        continue;
      }
      return JSON.parse(text.slice(start, text.lastIndexOf("}") + 1));
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError || new Error("All fetch attempts failed");
}

/* ------------------------------------------------------------
 * Decklist loading (Moxfield / MTGTop8 / pasted text)
 * Returns { title, entries: [{name, qty, section}] }
 * ---------------------------------------------------------- */

function parseDeckText(text) {
  return { title: t("deck.pasted"), entries: ProxyCore.parseList(text) };
}

async function loadMoxfield(url) {
  const m = url.match(/moxfield\.com\/decks\/([A-Za-z0-9_-]+)/i);
  if (!m) throw new Error(t("err.moxfieldid"));
  const api = `https://api2.moxfield.com/v2/decks/all/${m[1]}`;
  const data = await fetchWithProxies(api, { json: true });

  const entries = [];
  const addBoard = (board, section) => {
    if (!board) return;
    for (const [name, info] of Object.entries(board)) {
      // Remember the exact printing chosen on the Moxfield page
      const print = info.card?.set
        ? {
            set: String(info.card.set).toLowerCase(),
            cn: String(info.card.cn ?? ""),
          }
        : null;
      entries.push({ name, qty: info.quantity || 1, section, print });
    }
  };
  addBoard(data.commanders, "commander");
  addBoard(data.companions, "commander");
  addBoard(data.mainboard, "mainboard");
  addBoard(data.sideboard, "sideboard");
  addBoard(data.maybeboard, "maybeboard"); // "Considering" in the Moxfield UI
  if (entries.length === 0) throw new Error(t("err.moxfieldempty"));
  return { title: data.name || t("deck.moxfield"), entries, sortByType: true };
}

// Archidekt exposes the whole deck as JSON (no CORS headers for us, so it
// goes through the proxies like Moxfield). Boards are expressed as card
// "categories": the deck lists them with an `includedInDeck` flag, the
// premier one is the commander category, and the built-in "Sideboard" /
// "Maybeboard" names map to our sideboard / considering boards. Categories
// are also used as plain tags (a user category with includedInDeck: false
// such as "owned" sits on regular deck cards), so only the built-in
// Maybeboard actually pulls a card out of the deck.
async function loadArchidekt(url) {
  const m = url.match(/archidekt\.com\/(?:decks|api\/decks)\/(\d+)/i);
  if (!m) throw new Error(t("err.archidektid"));
  const data = await fetchWithProxies(
    `https://archidekt.com/api/decks/${m[1]}/`,
    { json: true },
  );

  const premier = new Set(
    (data.categories || []).filter((c) => c.isPremier).map((c) => c.name),
  );
  const sectionOf = (names) => {
    if (names.some((n) => premier.has(n))) return "commander";
    if (names.some((n) => /^maybeboard$/i.test(n))) return "maybeboard";
    if (names.some((n) => /^sideboard$/i.test(n))) return "sideboard";
    return "mainboard";
  };

  const entries = [];
  for (const item of data.cards || []) {
    const card = item.card || {};
    const name = card.oracleCard?.name;
    if (!name) continue;
    // Remember the exact printing chosen on the Archidekt page
    const set = card.edition?.editioncode;
    const print = set
      ? {
          set: String(set).toLowerCase(),
          cn: String(card.collectorNumber ?? ""),
        }
      : null;
    entries.push({
      name,
      qty: item.quantity || 1,
      section: sectionOf(item.categories || []),
      print,
    });
  }
  if (entries.length === 0) throw new Error(t("err.archidektempty"));
  return { title: data.name || t("deck.archidekt"), entries, sortByType: true };
}

// CubeCobra hosts both cubes and the decks drafted out of them, so a
// CubeCobra address is one or the other:
// - a cube (/cube/overview/…, /cube/list/… and friends) comes from the
//   site's public JSON API, the one CubeCobra endpoint that sends CORS
//   headers, so it is read directly; its cards carry the printing picked in
//   the cube and the cube's own maybeboard maps to our "Considering" board,
// - a deck (/cube/deck/…) belongs to a draft holding one seat per drafter.
//   The deck page shows the first seat (the drafter); `?seat=N` picks
//   another. Of the deck's export formats only XMage carries everything we
//   need in a few lines — deck name, quantities, printings, sideboard — and
//   like Moxfield it has to go through the proxies.
const CUBECOBRA_DECK =
  /cubecobra\.com\/cube\/deck\/(?:download\/[a-z]+\/)?([A-Za-z0-9_-]+)(?:\/(\d+))?/i;
const CUBECOBRA_CUBE =
  /cubecobra\.com\/cube\/(?:api\/cubeJSON|[a-z]+)\/([^/?#]+)/i;

async function loadCubeCobra(url) {
  const deck = url.match(CUBECOBRA_DECK);
  if (deck) {
    const seat = deck[2] || url.match(/[?&]seat=(\d+)/)?.[1] || "0";
    return loadCubeCobraDeck(deck[1], seat);
  }
  const cube = url.match(CUBECOBRA_CUBE);
  if (cube) return loadCubeCobraCube(cube[1]);
  throw new Error(t("err.cubecobraid"));
}

async function loadCubeCobraCube(id) {
  const api = `https://cubecobra.com/cube/api/cubeJSON/${encodeURIComponent(id)}`;
  const data = await fetchWithProxies(api, { json: true });

  const entries = [];
  const addBoard = (board, section) => {
    // One entry per copy: a cube can hold the same card twice, and duplicates
    // are merged into a quantity later on.
    for (const item of board || []) {
      const details = item.details || {};
      if (!details.name) continue;
      const print = details.set
        ? {
            set: String(details.set).toLowerCase(),
            cn: String(details.collector_number ?? ""),
          }
        : null;
      entries.push({ name: details.name, qty: 1, section, print });
    }
  };
  addBoard(data.cards?.mainboard, "mainboard");
  addBoard(data.cards?.maybeboard, "maybeboard");
  if (entries.length === 0) throw new Error(t("err.cubecobraempty"));
  return {
    title: data.name || t("deck.cubecobracube"),
    entries,
    sortByType: true,
  };
}

// XMage export: "NAME:<deck name>", then "1 [SET:123] Card Name" per line,
// with "SB: " in front of the sideboard ones.
async function loadCubeCobraDeck(id, seat) {
  const url = `https://cubecobra.com/cube/deck/download/xmage/${encodeURIComponent(id)}/${seat}`;
  const text = await fetchWithProxies(url);

  let title = "";
  const entries = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    const named = line.match(/^NAME:\s*(.+)$/i);
    if (named) {
      title = named[1].trim();
      continue;
    }
    const m = line.match(/^(SB:\s*)?(\d+)\s+\[([^\]:]*):([^\]]*)\]\s+(.+)$/);
    if (!m) continue;
    entries.push({
      name: m[5].trim(),
      qty: parseInt(m[2], 10),
      section: m[1] ? "sideboard" : "mainboard",
      // Remember the exact printing the drafter picked from the cube
      print: m[3] ? { set: m[3].toLowerCase(), cn: m[4].trim() } : null,
    });
  }
  if (entries.length === 0) throw new Error(t("err.cubecobraempty"));
  return { title: title || t("deck.cubecobra"), entries, sortByType: true };
}

// The event page's document title is "Archetype - Player @ mtgtop8.com";
// the archetype (the entry selected in the left listing) is what we want.
async function fetchMtgTop8Title(eventUrl) {
  try {
    const md = await fetch(`https://r.jina.ai/${eventUrl}`, {
      signal: AbortSignal.timeout(45000),
    }).then((r) => (r.ok ? r.text() : ""));
    const line = md.match(/^Title:\s*(.+)$/m)?.[1] || "";
    const name = line.replace(/\s*@\s*mtgtop8\.com\s*$/i, "").trim();
    if (!name) return null;
    // Drop the trailing " - Player" segment, keep the archetype
    const parts = name.split(" - ");
    return parts.length > 1 ? parts.slice(0, -1).join(" - ") : name;
  } catch {
    return null;
  }
}

async function loadMtgTop8(url) {
  const m = url.match(/[?&]d=(\d+)/);
  if (!m) throw new Error(t("err.mtgtop8id"));
  const [text, title] = await Promise.all([
    fetchWithProxies(`https://mtgtop8.com/mtgo?d=${m[1]}`),
    fetchMtgTop8Title(url),
  ]);
  const parsed = parseDeckText(text);
  if (parsed.entries.length === 0) throw new Error(t("err.mtgtop8empty"));
  parsed.title = title || t("deck.mtgtop8");
  parsed.sortByType = true;
  return parsed;
}

// Identity of what is currently typed in: the deck behind it is fetched once
// and shared between the board-filter preview and "Load Cards".
const deckSourceKey = () =>
  `${$("deck-url").value.trim()}\u0000${$("deck-text").value.trim()}`;

let deckCache = null; // { key, promise }

// Returns the combined deck (URL and/or pasted list — both load when both
// are given), or null when neither input is filled. Repeated calls for the
// same inputs share a single fetch; a failed one is not remembered.
function loadDecklist() {
  const key = deckSourceKey();
  if (!deckCache || deckCache.key !== key) {
    deckCache = { key, promise: fetchDecklist() };
    deckCache.promise.catch(() => {
      if (deckCache?.key === key) deckCache = null;
    });
  }
  return deckCache.promise;
}

async function fetchDecklist() {
  const url = $("deck-url").value.trim();
  const pasted = $("deck-text").value.trim();

  let deck = null;
  if (url) {
    if (/moxfield\.com/i.test(url)) deck = await loadMoxfield(url);
    else if (/archidekt\.com/i.test(url)) deck = await loadArchidekt(url);
    else if (/mtgtop8\.com/i.test(url)) deck = await loadMtgTop8(url);
    else if (/cubecobra\.com/i.test(url)) deck = await loadCubeCobra(url);
    else throw new Error(t("err.url"));
  }
  if (pasted) {
    const parsed = parseDeckText(pasted);
    if (parsed.entries.length === 0 && !deck) {
      throw new Error(t("err.parse"));
    }
    if (deck) deck.entries = deck.entries.concat(parsed.entries);
    else deck = parsed;
  }
  return deck;
}

/* ------------------------------------------------------------
 * Scryfall lookups
 * ---------------------------------------------------------- */

// Resolve unique names to canonical (English) cards, 75 per request.
// Cards and catalogs already fetched this session. Importing several decks
// (precons of one set share many cards) then asks Scryfall only for what is
// new. Entries are capped; the oldest leave first.
const resolvedNames = new Map(),
  catalogCache = new Map();
function rememberLookup(cache, key, value, limit) {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > limit) cache.delete(cache.keys().next().value);
}

async function resolveCards(allNames) {
  const found = new Map(); // lowercased requested name -> card object
  const notFound = [];
  for (const name of allNames) {
    const known = resolvedNames.get(name.toLowerCase());
    if (known) found.set(name.toLowerCase(), known);
  }
  const names = allNames.filter((name) => !found.has(name.toLowerCase()));
  const chunks = [];
  for (let i = 0; i < names.length; i += 75)
    chunks.push(names.slice(i, i + 75));
  // Chunks are requested together (paced by scryfallTurn) and matched in
  // order, so the first match for a name still wins.
  const responses = await Promise.all(
    chunks.map(async (chunk) => {
      const resp = await fetchRetry(`${SCRYFALL}/cards/collection`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifiers: chunk.map((name) => ({ name })) }),
      });
      if (!resp.ok) throw new Error(`Scryfall error (HTTP ${resp.status})`);
      return resp.json();
    }),
  );
  for (const [index, chunk] of chunks.entries()) {
    const data = responses[index];
    for (const card of data.data || []) {
      // Match returned card back to the requested name (front-face names count too)
      const keys = [card.name, ...(card.card_faces || []).map((f) => f.name)];
      for (const req of chunk) {
        const reqLower = req.toLowerCase();
        if (
          keys.some(
            (k) =>
              k.toLowerCase() === reqLower ||
              card.name.toLowerCase() === reqLower,
          )
        ) {
          if (!found.has(reqLower)) found.set(reqLower, card);
        }
      }
    }
  }
  // The bulk endpoint can't resolve some names (notably "Front // Back"
  // double-faced cards); retry those one at a time via the named endpoint.
  for (const name of names) {
    if (found.has(name.toLowerCase())) continue;
    const front = name.split("//")[0].trim();
    try {
      const resp = await fetchRetry(
        `${SCRYFALL}/cards/named?fuzzy=${encodeURIComponent(front)}`,
      );
      if (resp.ok) {
        found.set(name.toLowerCase(), await resp.json());
      } else {
        notFound.push(name);
      }
    } catch {
      notFound.push(name);
    }
  }
  for (const name of names) {
    const card = found.get(name.toLowerCase());
    if (card) rememberLookup(resolvedNames, name.toLowerCase(), card, 3000);
  }
  return { found, notFound };
}

const hasGoodImage = (c) =>
  (c.image_status === "highres_scan" || c.image_status === "lowres") &&
  (c.image_uris || (c.card_faces && c.card_faces[0].image_uris));
const hasPrintedText = (c) =>
  c.printed_text || (c.card_faces || []).some((f) => f.printed_text);

// Among usable prints, prefer plain classic-frame versions over promos,
// showcase / borderless treatments and Universes Beyond crossovers.
// Ties keep the released-desc order from the search.
const printScore = (c) => {
  let s = 0;
  if (c.promo || c.promo_types) s += 2;
  if (c.full_art) s += 2;
  if (c.border_color !== "black") s += 2;
  if ((c.frame_effects || []).length) s += 1;
  if (c.frame !== "2015" && c.frame !== "2003") s += 1;
  if (c.security_stamp === "triangle") s += 1; // Universes Beyond
  if (["funny", "memorabilia", "masterpiece", "promo"].includes(c.set_type))
    s += 2;
  if (c.image_status !== "highres_scan") s += 0.5;
  return s;
};

// Identity of a specific printing (language + set + collector number), used
// to tell whether two grid entries of the same card use the same version.
const printKey = (p) => `${p.lang}|${p.set}|${p.collector_number}`;

// Find printings of many cards in the requested language with as few API
// calls as possible: Scryfall's search accepts (oracleid:A or oracleid:B …),
// so ~18 cards fit in one request instead of one request per card (which
// used to trip Scryfall's rate limiting on big decks).
// Returns Map<oracle_id, { prints, fields }>:
// - prints: usable prints (good image), best-looking first
// - fields: per-face official translations merged across ALL prints of that
//   language — old prints often carry printed_name but no printed_text.
async function findLocalizedBatch(oracleIds, lang, options = {}) {
  const { normalElsewhere = new Set(), maxPages = Infinity } = options;
  // Results already fetched this session are reused per card; callers get
  // their own prints array, since they may append exact editions to it.
  const cacheKey = (id) =>
    `${lang}|${id}|${maxPages}|${normalElsewhere.has(id) ? 1 : 0}`;
  const result = new Map(),
    pending = [];
  for (const id of new Set(oracleIds)) {
    const key = cacheKey(id);
    if (!catalogCache.has(key)) pending.push(id);
    else {
      const known = catalogCache.get(key);
      if (known) result.set(id, { ...known, prints: known.prints.slice() });
    }
  }
  if (pending.length) {
    const fresh = await fetchLocalizedBatch(pending, lang, options);
    for (const id of pending) {
      const group = fresh.get(id) || null;
      rememberLookup(catalogCache, cacheKey(id), group, 4000);
      if (group) result.set(id, { ...group, prints: group.prints.slice() });
    }
    // Cards returned beside the requested ones (none are expected) still
    // reach the caller as before.
    for (const [id, group] of fresh) if (!result.has(id)) result.set(id, group);
  }
  return result;
}

async function fetchLocalizedBatch(
  oracleIds,
  lang,
  { normalElsewhere = new Set(), chunk = 18, maxPages = Infinity } = {},
) {
  const printsById = new Map();
  const CHUNK = chunk;
  const idsToFind = [...new Set(oracleIds)];
  // Search pages are large (about 1 MB) and slow to arrive one by one. Up to
  // three chunks run at once, each paging in order, staggered and paced to
  // stay well inside Scryfall's request rate.
  const fetchPrints = async (requested, normalOnly) => {
    const chunks = [];
    for (let i = 0; i < requested.length; i += CHUNK)
      chunks.push(requested.slice(i, i + CHUNK));
    let next = 0;
    const worker = async () => {
      while (next < chunks.length) await fetchChunk(chunks[next++], normalOnly);
    };
    await Promise.all(
      Array.from({ length: Math.min(3, chunks.length) }, worker),
    );
  };
  const fetchChunk = async (ids, normalOnly) => {
    {
      const q = `(${ids.map((id) => `oracleid:${id}`).join(" or ")}) lang:${lang} game:paper${normalOnly ? " is:nonfoil" : ""}`;
      let url =
        `${SCRYFALL}/cards/search?q=${encodeURIComponent(q)}` +
        `&unique=prints&order=released&include_multilingual=true`;
      let pages = 0;
      while (url && pages++ < maxPages) {
        const resp = await fetchRetry(url);
        if (resp.status === 404) break; // none of this chunk exists in that language
        if (!resp.ok) throw new Error(`Scryfall error (HTTP ${resp.status})`);
        const data = await resp.json();
        for (const c of data.data || []) {
          if (c.lang !== lang) continue;
          if (!printsById.has(c.oracle_id)) printsById.set(c.oracle_id, []);
          printsById.get(c.oracle_id).push(c);
        }
        url = data.has_more ? data.next_page : null;
      }
    }
  };
  await fetchPrints(idsToFind, true);
  // A missing language does not justify downloading foil alternatives when
  // an English normal printing is already available. Errors above propagate.
  const missing = idsToFind.filter(
    (id) =>
      !(printsById.get(id) || []).some(hasGoodImage) &&
      !normalElsewhere.has(id),
  );
  if (missing.length) await fetchPrints(missing, false);

  const result = new Map();
  for (const [oracleId, prints] of printsById) {
    const usable = prints
      .filter(hasGoodImage)
      .sort((a, b) => printScore(a) - printScore(b));
    const fields = [];
    for (const p of prints) {
      // newest first: prefer current wording
      const pFaces = p.card_faces?.length ? p.card_faces : [p];
      pFaces.forEach((f, i) => {
        fields[i] = fields[i] || {};
        const s = sanitizePrintedFields({
          name: f.printed_name || (i === 0 ? p.printed_name : null),
          type: f.printed_type_line || (i === 0 ? p.printed_type_line : null),
          text: f.printed_text || (i === 0 ? p.printed_text : null),
          artist: f.artist || p.artist,
        });
        fields[i].name = fields[i].name || s.name;
        fields[i].type = fields[i].type || s.type;
        fields[i].text = fields[i].text || s.text;
      });
    }
    result.set(oracleId, { prints: usable, fields });
  }
  return result;
}

// Load the full version catalog of cards imported with only their exact
// edition (or a basic land's newest page). Cards are grouped by language and
// searched together, 18 per request; findLocalizedBatch caches each result,
// so copies across decks cost nothing more. Each card keeps its selection.
async function completePrintCatalogs(list, onProgress = null) {
  const partial = list.filter((c) => c?.catalogPartial && c.english?.oracle_id);
  const byLang = new Map();
  for (const card of partial) {
    const lang = card.lang || "en";
    if (!byLang.has(lang)) byLang.set(lang, new Set());
    byLang.get(lang).add(card.english.oracle_id);
  }
  const found = new Map();
  const total = [...byLang.values()].reduce((n, ids) => n + ids.size, 0);
  let done = 0;
  for (const [lang, ids] of byLang) {
    // Blocks of 54 cards (three searches) report progress as they finish.
    const all = [...ids];
    for (let start = 0; start < all.length; start += 54) {
      const oracles = all.slice(start, start + 54);
      const english = await findLocalizedBatch(oracles, "en");
      const localized =
        lang === "en"
          ? new Map()
          : await findLocalizedBatch(oracles, lang, {
              normalElsewhere: new Set(
                oracles.filter((id) => english.get(id)?.prints.length),
              ),
            });
      for (const id of oracles)
        found.set(`${id}|${lang}`, [
          ...(localized.get(id)?.prints || []),
          ...(english.get(id)?.prints || []),
        ]);
      done += oracles.length;
      onProgress?.(done, total);
    }
  }
  for (const card of partial) {
    if (!card.catalogPartial) continue;
    const fresh =
      found.get(`${card.english.oracle_id}|${card.lang || "en"}`) || [];
    const selected = card.prints[card.printIndex];
    const known = new Set(card.prints.map((p) => p.id));
    const merged = ProxyCore.preferNonfoilPrints(
      [...card.prints, ...fresh.filter((p) => !known.has(p.id))],
      selected ? [selected.id] : [],
    ).sort((a, b) => (a.released_at || "").localeCompare(b.released_at || ""));
    card.prints = merged;
    card.printIndex = Math.max(0, merged.indexOf(selected));
    delete card.catalogPartial;
  }
  return list;
}
async function completePrintCatalog(card) {
  await completePrintCatalogs([card]);
  return card;
}

// Scryfall's printed_* fields are sometimes mis-segmented OCR (notably on
// split-card faces): the artist credit leaks into the rules text, and the
// "type line" contains the first rules sentence. Repair what we can.
function sanitizePrintedFields({ name, type, text, artist }) {
  const artists = (artist || "")
    .split(/\s*&\s*/)
    .map((a) => a.trim())
    .filter(Boolean);
  if (text && artists.length) {
    text =
      text
        .split("\n")
        .filter((line) => !artists.includes(line.trim()))
        .join("\n")
        .trim() || null;
  }
  // A real type line never ends with sentence punctuation — this is a rules
  // sentence that slipped into the wrong field: move it back to the text.
  if (type && /[.!?…]\s*$/.test(type)) {
    text = text ? `${type.trim()}\n${text}` : type.trim();
    type = null;
  }
  return { name, type, text };
}

/* ------------------------------------------------------------
 * Translation fallback chain (for cards with no localized scan):
 * Scryfall printed fields -> magicthegathering.io (Gatherer data)
 * -> Google Translate (machine translation, flagged "MT")
 * ---------------------------------------------------------- */

const MTGIO_LANG = {
  fr: "French",
  de: "German",
  it: "Italian",
  es: "Spanish",
  pt: "Portuguese (Brazil)",
  ja: "Japanese",
  ko: "Korean",
  ru: "Russian",
  zhs: "Chinese Simplified",
  zht: "Chinese Traditional",
};
/* Machine-translation providers (all free and CORS-enabled). The one chosen
 * in the "Translator" dropdown is tried first; the others act as fallback. */

const GOOGLE_LANG = {
  fr: "fr",
  de: "de",
  it: "it",
  es: "es",
  pt: "pt",
  ja: "ja",
  ko: "ko",
  ru: "ru",
  zhs: "zh-CN",
  zht: "zh-TW",
};
const BING_LANG = {
  fr: "fr",
  de: "de",
  it: "it",
  es: "es",
  pt: "pt",
  ja: "ja",
  ko: "ko",
  ru: "ru",
  zhs: "zh-Hans",
  zht: "zh-Hant",
};
const MYMEMORY_LANG = {
  fr: "fr",
  de: "de",
  it: "it",
  es: "es",
  pt: "pt-BR",
  ja: "ja",
  ko: "ko",
  ru: "ru",
  zhs: "zh-CN",
  zht: "zh-TW",
};

async function googleTranslateImpl(text, lang) {
  const url =
    "https://translate.googleapis.com/translate_a/single" +
    `?client=gtx&sl=en&tl=${GOOGLE_LANG[lang]}&dt=t&q=${encodeURIComponent(text)}`;
  const resp = await fetchRetry(url, undefined, 3);
  if (!resp.ok) throw new Error(`Google Translate error (HTTP ${resp.status})`);
  const data = await resp.json();
  return (data[0] || []).map((seg) => seg[0]).join("");
}

// Microsoft Translator, via the token endpoint used by the Edge browser
let bingToken = null;
let bingTokenTime = 0;
async function bingTranslateImpl(text, lang) {
  if (!bingToken || Date.now() - bingTokenTime > 8 * 60 * 1000) {
    const auth = await fetchRetry(
      "https://edge.microsoft.com/translate/auth",
      undefined,
      2,
    );
    if (!auth.ok) throw new Error("Microsoft Translator auth failed");
    bingToken = await auth.text();
    bingTokenTime = Date.now();
  }
  const url =
    "https://api-edge.cognitive.microsofttranslator.com/translate" +
    `?api-version=3.0&from=en&to=${BING_LANG[lang]}`;
  const resp = await fetchRetry(
    url,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${bingToken}`,
      },
      body: JSON.stringify([{ Text: text }]),
    },
    2,
  );
  if (!resp.ok)
    throw new Error(`Microsoft Translator error (HTTP ${resp.status})`);
  const data = await resp.json();
  const out = data?.[0]?.translations?.[0]?.text;
  if (!out) throw new Error("Microsoft Translator: empty result");
  return out;
}

function decodeHtmlEntities(s) {
  const el = document.createElement("textarea");
  el.innerHTML = s;
  return el.value;
}

async function myMemoryTranslateImpl(text, lang) {
  // MyMemory rejects long queries: translate in <=450-char line groups
  const chunks = [];
  let current = "";
  for (const line of text.split("\n")) {
    if (current && current.length + line.length + 1 > 450) {
      chunks.push(current);
      current = line;
    } else {
      current = current ? `${current}\n${line}` : line;
    }
  }
  if (current) chunks.push(current);

  const out = [];
  for (const chunk of chunks) {
    const url =
      "https://api.mymemory.translated.net/get" +
      `?q=${encodeURIComponent(chunk)}&langpair=en|${MYMEMORY_LANG[lang]}`;
    const resp = await fetchRetry(url, undefined, 2);
    if (!resp.ok) throw new Error(`MyMemory error (HTTP ${resp.status})`);
    const data = await resp.json();
    const t = data.responseData?.translatedText;
    if (!t || data.responseStatus !== 200)
      throw new Error("MyMemory: no translation");
    out.push(decodeHtmlEntities(t));
    await sleep(150);
  }
  return out.join("\n");
}

// LLM-based translator (Pollinations, free and CORS-open): unlike generic
// MT engines it can be contextualized, so the prompt teaches it the official
// MtG vocabulary of the target language.
const LANG_NAME = {
  fr: "French",
  de: "German",
  it: "Italian",
  es: "Spanish",
  pt: "Brazilian Portuguese",
  ja: "Japanese",
  ko: "Korean",
  ru: "Russian",
  zhs: "Simplified Chinese",
  zht: "Traditional Chinese",
};

const MTG_GLOSSARY = {
  fr:
    "Official French MTG vocabulary (use these exact terms): " +
    'land = terrain (NEVER "terre"), play a land = jouer un terrain, ' +
    "this land = ce terrain, basic land = terrain de base, " +
    'tap = engager ("{T} :"), untap = dégager, tapped = engagé, ' +
    "target = ciblé(e) (after the noun: 'la créature ciblée'), " +
    "any target = n'importe quelle cible, " +
    "deals N damage = inflige N blessures (damage = blessures, NEVER " +
    '"dégâts"), prevent damage = prévenir les blessures, ' +
    "battlefield = champ de bataille, graveyard = cimetière, " +
    "library = bibliothèque, hand = main, exile = exiler, " +
    "cast = lancer, spell = sort, ability = capacité, " +
    "counter target spell = contrecarrez le sort ciblé, " +
    "+1/+1 counter = marqueur +1/+1, age counter = marqueur « âge », " +
    "draw a card = piochez une carte, discard = se défausser de, " +
    "sacrifice = sacrifier, destroy = détruire, return = renvoyer, " +
    "search your library = cherchez dans votre bibliothèque, " +
    "shuffle = mélanger, reveal = révéler, upkeep = entretien, " +
    "cumulative upkeep = entretien cumulatif, end step = étape de fin, " +
    "at the beginning of = au début de, combat = combat, " +
    "attacking creature = créature attaquante, block = bloquer, " +
    "controller = contrôleur, owner = propriétaire, " +
    "opponent = adversaire, player = joueur, " +
    "gain N life = gagnez N points de vie, lose N life = perdez N " +
    "points de vie, pay N life = payez N points de vie, " +
    "token = jeton, copy = copie, permanent = permanent, " +
    "enters = arrive sur le champ de bataille, leaves = quitte, " +
    "dies = meurt, until end of turn = jusqu'à la fin du tour, " +
    "at end of turn = à la fin du tour, add {C} = ajoutez {C}, " +
    "flying = vol, first strike = initiative, deathtouch = contact " +
    "mortel, trample = piétinement, haste = célérité, " +
    "vigilance = vigilance, lifelink = lien de vie, reach = portée, " +
    "menace = menace, defender = défenseur, flash = flash, " +
    "hexproof = défense talismanique, scry = regard, mill = meuler. " +
    'Creature types: goblin = gobelin (NEVER "gobelins" for the type), ' +
    "elf = elfe, dwarf = nain, wizard = sorcier, rogue = gredin, " +
    "wurm = guivre, drake = drakôn.",
  de:
    "Official German MTG vocabulary (use these exact terms): " +
    "land = Land, tap = tappen, untap = enttappen, tapped = getappt, " +
    "target creature = Kreatur deiner Wahl, battlefield = Schlachtfeld, " +
    "enters = kommt aufs Schlachtfeld, graveyard = Friedhof, " +
    "library = Bibliothek, hand = Hand, exile = ins Exil schicken, " +
    "cast = wirken, spell = Zauberspruch, ability = Fähigkeit, " +
    "counter target spell = neutralisiere den Zauberspruch deiner Wahl, " +
    "deals N damage = fügt N Schadenspunkte zu (damage = Schadenspunkte), " +
    "draw a card = ziehe eine Karte, discard = abwerfen, " +
    "sacrifice = opfern, destroy = zerstören, token = Spielstein, " +
    "creature = Kreatur, sorcery = Hexerei, instant = Spontanzauber, " +
    "enchantment = Verzauberung, artifact = Artefakt, " +
    "upkeep = Versorgungssegment, end step = Endsegment, " +
    "gain N life = erhältst N Lebenspunkte dazu, opponent = Gegner, " +
    "+1/+1 counter = +1/+1-Marke, controller = Beherrscher.",
  es:
    "Official Spanish MTG vocabulary (use these exact terms): " +
    "land = tierra, tap = girar, untap = enderezar, tapped = girada, " +
    "target creature = la criatura objetivo, " +
    "battlefield = campo de batalla, graveyard = cementerio, " +
    "library = biblioteca, hand = mano, exile = exiliar, " +
    "cast = lanzar, spell = hechizo, ability = habilidad, " +
    "counter target spell = contrarresta el hechizo objetivo, " +
    "deals N damage = hace N puntos de daño, " +
    "draw a card = roba una carta, discard = descartar, " +
    "sacrifice = sacrificar, destroy = destruir, token = ficha, " +
    "creature = criatura, sorcery = conjuro, instant = instantáneo, " +
    "enchantment = encantamiento, artifact = artefacto, " +
    "upkeep = mantenimiento, end step = paso final, " +
    "gain N life = ganas N vidas, opponent = oponente, " +
    "+1/+1 counter = contador +1/+1, controller = controlador.",
  it:
    "Official Italian MTG vocabulary (use these exact terms): " +
    "land = terra, tap = TAPpare, untap = STAPpare, tapped = TAPpata, " +
    "target creature = la creatura bersaglio, " +
    "battlefield = campo di battaglia, graveyard = cimitero, " +
    "library = grimorio, hand = mano, exile = esiliare, " +
    "cast = lanciare, spell = magia, ability = abilità, " +
    "counter target spell = neutralizza una magia bersaglio, " +
    "deals N damage = infligge N danni, draw a card = pesca una carta, " +
    "discard = scartare, sacrifice = sacrificare, destroy = distruggere, " +
    "token = pedina, creature = creatura, sorcery = stregoneria, " +
    "instant = istantaneo, enchantment = incantesimo, " +
    "artifact = artefatto, upkeep = mantenimento, " +
    "end step = sottofase finale, gain N life = guadagni N punti vita, " +
    "opponent = avversario, +1/+1 counter = segnalino +1/+1, " +
    "controller = controllore.",
  pt:
    "Official Portuguese MTG vocabulary (use these exact terms): " +
    "land = terreno, tap = virar, untap = desvirar, tapped = virado, " +
    "target creature = a criatura alvo, battlefield = campo de batalha, " +
    "graveyard = cemitério, library = grimório, hand = mão, " +
    "exile = exilar, cast = conjurar, spell = mágica, " +
    "ability = habilidade, counter target spell = anule a mágica alvo, " +
    "deals N damage = causa N pontos de dano, " +
    "draw a card = compre um card, card = card, discard = descartar, " +
    "sacrifice = sacrificar, destroy = destruir, token = ficha, " +
    "creature = criatura, sorcery = feitiço, " +
    "instant = mágica instantânea, enchantment = encantamento, " +
    "artifact = artefato, upkeep = manutenção, end step = etapa final, " +
    "gain N life = ganhe N pontos de vida, opponent = oponente, " +
    "+1/+1 counter = marcador +1/+1, controller = controlador.",
  ja:
    "Official Japanese MTG vocabulary (use these exact terms): " +
    "land = 土地, tap = タップ, untap = アンタップ, target = 対象, " +
    "battlefield = 戦場, graveyard = 墓地, library = ライブラリー, " +
    "hand = 手札, exile = 追放, cast = 唱える, spell = 呪文, " +
    "ability = 能力, counter target spell = 対象の呪文を打ち消す, " +
    "deals N damage = N点のダメージを与える, draw a card = カードを1枚引く, " +
    "discard = 捨てる, sacrifice = 生け贄に捧げる, destroy = 破壊する, " +
    "token = トークン, creature = クリーチャー, sorcery = ソーサリー, " +
    "instant = インスタント, enchantment = エンチャント, " +
    "artifact = アーティファクト, upkeep = アップキープ, " +
    "end step = 終了ステップ, gain N life = N点のライフを得る, " +
    "opponent = 対戦相手, +1/+1 counter = +1/+1カウンター.",
};

async function aiTranslateImpl(text, lang, opts = {}) {
  const system = opts.isName
    ? "You are an expert Magic: The Gathering translator. The user gives you " +
      `the NAME (title) of a single MTG card. Translate ONLY that name into ` +
      `${LANG_NAME[lang]}, matching the official localized ${LANG_NAME[lang]} ` +
      "card name. It is a short title, NOT rules text: never output an ability, " +
      "reminder text, mana cost or explanation — only the translated name, on " +
      "one line, with nothing added."
    : "You are an expert Magic: The Gathering card translator. Translate the " +
      `English MTG card text given by the user into ${LANG_NAME[lang]}, using ` +
      "EXACTLY the official game terminology printed on localized " +
      `${LANG_NAME[lang]} MTG cards. ${MTG_GLOSSARY[lang] || ""} ` +
      "Preserve line breaks and symbols in braces like {T}, {2}, {W/U} exactly. " +
      'ALL-CAPS tokens like "CARDNAME" or "DUNGEONNAME0" are placeholders for ' +
      "names: keep them EXACTLY as-is in your output, never drop or replace them. " +
      "Output ONLY the translation, nothing else.";
  const resp = await fetchRetry(
    "https://text.pollinations.ai/openai",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openai",
        messages: [
          { role: "system", content: system },
          { role: "user", content: text },
        ],
      }),
    },
    2,
  );
  if (!resp.ok) throw new Error(`AI translator error (HTTP ${resp.status})`);
  const data = await resp.json();
  let out = data?.choices?.[0]?.message?.content?.trim();
  if (!out) throw new Error("AI translator: empty result");
  out = out.replace(/^["«\s]+|["»\s]+$/g, "");
  if (opts.isName) {
    // A name must stay a short single line — reject the model spilling into
    // rules text (a common failure on famous cards like Ancestral Recall).
    if (out.includes("\n") || out.length > text.length * 2 + 20) {
      throw new Error("AI translator: name looks like rules text");
    }
  } else if (out.length > text.length * 4 + 200) {
    throw new Error("AI translator: implausible output"); // guard against chatting
  }
  return out;
}

const MT_PROVIDERS = {
  ai: { label: "AI (MtG-aware)", fn: aiTranslateImpl },
  google: { label: "Google Translate", fn: googleTranslateImpl },
  bing: { label: "Microsoft Translator", fn: bingTranslateImpl },
  mymemory: { label: "MyMemory", fn: myMemoryTranslateImpl },
};

// Cached per face and language: the version picker's badge prediction and
// the actual translation both ask for it.
const mtgioCache = new Map();
function mtgioLookup(faceName, lang) {
  const key = `${lang}|${faceName}`;
  if (!mtgioCache.has(key)) mtgioCache.set(key, mtgioFetch(faceName, lang));
  return mtgioCache.get(key);
}

async function mtgioFetch(faceName, lang) {
  try {
    const url =
      "https://api.magicthegathering.io/v1/cards?name=" +
      encodeURIComponent(`"${faceName}"`);
    const resp = await fetchRetry(url, undefined, 2);
    if (!resp.ok) return null;
    const data = await resp.json();
    const target = MTGIO_LANG[lang];
    const best = {};
    for (const c of data.cards || []) {
      if (c.name.toLowerCase() !== faceName.toLowerCase()) continue;
      for (const f of c.foreignNames || []) {
        if (f.language !== target) continue;
        best.name = best.name || f.name;
        best.type = best.type || f.type;
        best.text = best.text || f.text;
      }
    }
    return best.name || best.type || best.text ? best : null;
  } catch {
    return null;
  }
}

// Official translations of common type lines — Google mistranslates game
// vocabulary badly ("Land" becomes the verb "to land"). Keyed by the part
// before the em-dash; subtypes are still machine-translated.
const TYPE_DICT = {
  fr: {
    Land: "Terrain",
    Creature: "Créature",
    Artifact: "Artefact",
    Enchantment: "Enchantement",
    Instant: "Éphémère",
    Sorcery: "Rituel",
    Planeswalker: "Planeswalker",
    "Basic Land": "Terrain de base",
    "Legendary Creature": "Créature légendaire",
    "Legendary Land": "Terrain légendaire",
    "Legendary Artifact": "Artefact légendaire",
    "Legendary Enchantment": "Enchantement légendaire",
    "Legendary Planeswalker": "Planeswalker légendaire",
    "Artifact Creature": "Créature-artefact",
    "Enchantment Creature": "Créature-enchantement",
    "Artifact Land": "Terrain-artefact",
    "Snow Land": "Terrain neigeux",
    "Legendary Artifact Creature": "Créature-artefact légendaire",
    "World Enchantment": "Enchantement de monde",
    "Token Creature": "Créature-jeton",
    "Token Artifact": "Artefact-jeton",
    "Token Enchantment": "Enchantement-jeton",
    "Token Artifact Creature": "Créature-artefact-jeton",
    "Token Enchantment Creature": "Créature-enchantement-jeton",
    "Token Legendary Creature": "Créature-jeton légendaire",
    "Legendary Token Creature": "Créature-jeton légendaire",
    Emblem: "Emblème",
  },
  de: {
    Emblem: "Emblem",
    "Token Creature": "Spielstein-Kreatur",
    "Token Artifact": "Spielstein-Artefakt",
    "Token Artifact Creature": "Spielstein-Artefaktkreatur",
    "Token Legendary Creature": "Legendäre Spielstein-Kreatur",
    Land: "Land",
    Creature: "Kreatur",
    Artifact: "Artefakt",
    Enchantment: "Verzauberung",
    Instant: "Spontanzauber",
    Sorcery: "Hexerei",
    Planeswalker: "Planeswalker",
    "Basic Land": "Standardland",
    "Legendary Creature": "Legendäre Kreatur",
    "Legendary Land": "Legendäres Land",
    "Legendary Artifact": "Legendäres Artefakt",
    "Artifact Creature": "Artefaktkreatur",
  },
  es: {
    Emblem: "Emblema",
    "Token Creature": "Ficha de criatura",
    "Token Artifact": "Ficha de artefacto",
    "Token Artifact Creature": "Ficha de criatura artefacto",
    "Token Legendary Creature": "Ficha de criatura legendaria",
    Land: "Tierra",
    Creature: "Criatura",
    Artifact: "Artefacto",
    Enchantment: "Encantamiento",
    Instant: "Instantáneo",
    Sorcery: "Conjuro",
    Planeswalker: "Planeswalker",
    "Basic Land": "Tierra básica",
    "Legendary Creature": "Criatura legendaria",
    "Legendary Land": "Tierra legendaria",
    "Artifact Creature": "Criatura artefacto",
  },
  it: {
    Emblem: "Emblema",
    "Token Creature": "Pedina Creatura",
    "Token Artifact": "Pedina Artefatto",
    "Token Artifact Creature": "Pedina Creatura Artefatto",
    "Token Legendary Creature": "Pedina Creatura Leggendaria",
    Land: "Terra",
    Creature: "Creatura",
    Artifact: "Artefatto",
    Enchantment: "Incantesimo",
    Instant: "Istantaneo",
    Sorcery: "Stregoneria",
    Planeswalker: "Planeswalker",
    "Basic Land": "Terra Base",
    "Legendary Creature": "Creatura Leggendaria",
    "Artifact Creature": "Creatura Artefatto",
  },
  pt: {
    Emblem: "Emblema",
    "Token Creature": "Ficha de criatura",
    "Token Artifact": "Ficha de artefato",
    "Token Artifact Creature": "Ficha de criatura artefato",
    "Token Legendary Creature": "Ficha de criatura lendária",
    Land: "Terreno",
    Creature: "Criatura",
    Artifact: "Artefato",
    Enchantment: "Encantamento",
    Instant: "Mágica Instantânea",
    Sorcery: "Feitiço",
    Planeswalker: "Planeswalker",
    "Basic Land": "Terreno Básico",
    "Legendary Creature": "Criatura Lendária",
    "Artifact Creature": "Criatura Artefato",
  },
  ja: {
    Emblem: "紋章",
    "Token Creature": "トークン・クリーチャー",
    "Token Artifact": "トークン・アーティファクト",
    "Token Artifact Creature": "トークン・アーティファクト・クリーチャー",
    Land: "土地",
    Creature: "クリーチャー",
    Artifact: "アーティファクト",
    Enchantment: "エンチャント",
    Instant: "インスタント",
    Sorcery: "ソーサリー",
    Planeswalker: "プレインズウォーカー",
    "Basic Land": "基本土地",
    "Legendary Creature": "伝説のクリーチャー",
  },
};
// French printed type lines separate subtypes with " : " instead of " — "
const TYPE_SEP = { fr: " : " };

// Official French creature/artifact subtypes (printed lowercase, joined
// with "et"): translated deterministically instead of machine-translated.
const SUBTYPE_DICT = {
  fr: {
    goblin: "gobelin",
    soldier: "soldat",
    zombie: "zombie",
    spirit: "esprit",
    elf: "elfe",
    dwarf: "nain",
    giant: "géant",
    ogre: "ogre",
    troll: "troll",
    orc: "orque",
    human: "humain",
    kor: "kor",
    merfolk: "ondin",
    vampire: "vampire",
    skeleton: "squelette",
    nightmare: "cauchemar",
    imp: "diablotin",
    devil: "diable",
    demon: "démon",
    angel: "ange",
    dragon: "dragon",
    drake: "drakôn",
    wurm: "guivre",
    hydra: "hydre",
    sphinx: "sphinx",
    griffin: "griffon",
    pegasus: "pégase",
    phoenix: "phénix",
    unicorn: "licorne",
    elemental: "élémental",
    golem: "golem",
    myr: "myr",
    thopter: "mécanoptère",
    construct: "construction",
    gnome: "gnome",
    gargoyle: "gargouille",
    illusion: "illusion",
    avatar: "avatar",
    sliver: "slivoïde",
    eldrazi: "eldrazi",
    faerie: "fée",
    satyr: "satyre",
    knight: "chevalier",
    warrior: "guerrier",
    wizard: "sorcier",
    sorcerer: "ensorceleur",
    cleric: "clerc",
    rogue: "gredin",
    monk: "moine",
    shaman: "shamane",
    ninja: "ninja",
    samurai: "samouraï",
    pirate: "pirate",
    beast: "bête",
    bird: "oiseau",
    cat: "chat",
    dog: "chien",
    wolf: "loup",
    bear: "ours",
    boar: "sanglier",
    elephant: "éléphant",
    horse: "cheval",
    goat: "chèvre",
    snake: "serpent",
    lizard: "lézard",
    frog: "grenouille",
    fish: "poisson",
    whale: "baleine",
    octopus: "pieuvre",
    crab: "crabe",
    kraken: "kraken",
    spider: "araignée",
    scorpion: "scorpion",
    insect: "insecte",
    bat: "chauve-souris",
    rat: "rat",
    mouse: "souris",
    squirrel: "écureuil",
    plant: "plante",
    saproling: "saprobionte",
    wall: "mur",
    minotaur: "minotaure",
    treasure: "trésor",
    clue: "indice",
    food: "nourriture",
    blood: "sang",
    gold: "or",
    map: "carte",
    powerstone: "pierre de puissance",
  },
  de: {
    goblin: "Goblin",
    soldier: "Soldat",
    zombie: "Zombie",
    spirit: "Geist",
    elf: "Elf",
    dwarf: "Zwerg",
    giant: "Riese",
    ogre: "Oger",
    troll: "Troll",
    human: "Mensch",
    knight: "Ritter",
    warrior: "Krieger",
    wizard: "Zauberer",
    cleric: "Kleriker",
    skeleton: "Skelett",
    vampire: "Vampir",
    angel: "Engel",
    demon: "Dämon",
    dragon: "Drache",
    hydra: "Hydra",
    sphinx: "Sphinx",
    phoenix: "Phönix",
    unicorn: "Einhorn",
    wurm: "Wurm",
    elemental: "Elementarwesen",
    golem: "Golem",
    beast: "Bestie",
    bird: "Vogel",
    cat: "Katze",
    dog: "Hund",
    wolf: "Wolf",
    bear: "Bär",
    boar: "Eber",
    elephant: "Elefant",
    horse: "Pferd",
    goat: "Ziege",
    snake: "Schlange",
    insect: "Insekt",
    rat: "Ratte",
    mouse: "Maus",
    squirrel: "Eichhörnchen",
    spider: "Spinne",
    fish: "Fisch",
    frog: "Frosch",
    plant: "Pflanze",
    wall: "Mauer",
    saproling: "Saproling",
    treasure: "Schatz",
    clue: "Hinweis",
    food: "Nahrung",
    blood: "Blut",
    gold: "Gold",
    map: "Karte",
  },
  es: {
    goblin: "Trasgo",
    soldier: "Soldado",
    zombie: "Zombie",
    spirit: "Espíritu",
    elf: "Elfo",
    dwarf: "Enano",
    giant: "Gigante",
    ogre: "Ogro",
    troll: "Trol",
    human: "Humano",
    knight: "Caballero",
    warrior: "Guerrero",
    wizard: "Hechicero",
    cleric: "Clérigo",
    skeleton: "Esqueleto",
    vampire: "Vampiro",
    angel: "Ángel",
    demon: "Demonio",
    dragon: "Dragón",
    hydra: "Hidra",
    sphinx: "Esfinge",
    phoenix: "Fénix",
    unicorn: "Unicornio",
    wurm: "Sierpe",
    elemental: "Elemental",
    golem: "Gólem",
    beast: "Bestia",
    bird: "Ave",
    cat: "Felino",
    dog: "Perro",
    wolf: "Lobo",
    bear: "Oso",
    elephant: "Elefante",
    horse: "Caballo",
    goat: "Cabra",
    snake: "Serpiente",
    insect: "Insecto",
    rat: "Rata",
    mouse: "Ratón",
    squirrel: "Ardilla",
    spider: "Araña",
    fish: "Pez",
    frog: "Rana",
    plant: "Planta",
    wall: "Muro",
    treasure: "Tesoro",
    clue: "Pista",
    food: "Comida",
    blood: "Sangre",
    gold: "Oro",
    map: "Mapa",
  },
  it: {
    goblin: "Goblin",
    soldier: "Soldato",
    zombie: "Zombie",
    spirit: "Spirito",
    elf: "Elfo",
    dwarf: "Nano",
    giant: "Gigante",
    ogre: "Ogre",
    troll: "Troll",
    human: "Umano",
    knight: "Cavaliere",
    warrior: "Guerriero",
    wizard: "Mago",
    cleric: "Chierico",
    skeleton: "Scheletro",
    vampire: "Vampiro",
    angel: "Angelo",
    demon: "Demone",
    dragon: "Drago",
    hydra: "Idra",
    sphinx: "Sfinge",
    phoenix: "Fenice",
    unicorn: "Unicorno",
    elemental: "Elementale",
    golem: "Golem",
    beast: "Bestia",
    bird: "Uccello",
    cat: "Felino",
    dog: "Cane",
    wolf: "Lupo",
    bear: "Orso",
    elephant: "Elefante",
    horse: "Cavallo",
    goat: "Capra",
    snake: "Serpente",
    insect: "Insetto",
    rat: "Ratto",
    mouse: "Topo",
    squirrel: "Scoiattolo",
    spider: "Ragno",
    fish: "Pesce",
    frog: "Rana",
    plant: "Pianta",
    wall: "Muro",
    treasure: "Tesoro",
    clue: "Indizio",
    food: "Cibo",
    blood: "Sangue",
    gold: "Oro",
    map: "Mappa",
  },
  pt: {
    goblin: "Goblin",
    soldier: "Soldado",
    zombie: "Zumbi",
    spirit: "Espírito",
    elf: "Elfo",
    dwarf: "Anão",
    giant: "Gigante",
    ogre: "Ogro",
    troll: "Trol",
    human: "Humano",
    knight: "Cavaleiro",
    warrior: "Guerreiro",
    wizard: "Mago",
    cleric: "Clérigo",
    skeleton: "Esqueleto",
    vampire: "Vampiro",
    angel: "Anjo",
    demon: "Demônio",
    dragon: "Dragão",
    hydra: "Hidra",
    sphinx: "Esfinge",
    phoenix: "Fênix",
    unicorn: "Unicórnio",
    elemental: "Elemental",
    golem: "Golem",
    beast: "Fera",
    bird: "Ave",
    cat: "Felino",
    dog: "Cão",
    wolf: "Lobo",
    bear: "Urso",
    elephant: "Elefante",
    horse: "Cavalo",
    goat: "Cabra",
    snake: "Serpente",
    insect: "Inseto",
    rat: "Rato",
    squirrel: "Esquilo",
    spider: "Aranha",
    fish: "Peixe",
    frog: "Rã",
    plant: "Planta",
    wall: "Muro",
    treasure: "Tesouro",
    clue: "Pista",
    food: "Comida",
    blood: "Sangue",
    gold: "Ouro",
    map: "Mapa",
  },
  ja: {
    goblin: "ゴブリン",
    soldier: "兵士",
    zombie: "ゾンビ",
    spirit: "スピリット",
    elf: "エルフ",
    dwarf: "ドワーフ",
    giant: "巨人",
    ogre: "オーガ",
    troll: "トロール",
    human: "人間",
    knight: "騎士",
    warrior: "戦士",
    wizard: "ウィザード",
    cleric: "クレリック",
    skeleton: "スケルトン",
    vampire: "吸血鬼",
    angel: "天使",
    demon: "デーモン",
    dragon: "ドラゴン",
    hydra: "ハイドラ",
    sphinx: "スフィンクス",
    phoenix: "フェニックス",
    unicorn: "ユニコーン",
    elemental: "エレメンタル",
    golem: "ゴーレム",
    beast: "ビースト",
    bird: "鳥",
    cat: "猫",
    dog: "犬",
    wolf: "狼",
    bear: "熊",
    elephant: "象",
    horse: "馬",
    snake: "蛇",
    insect: "昆虫",
    rat: "ネズミ",
    squirrel: "リス",
    spider: "蜘蛛",
    fish: "魚",
    plant: "植物",
    wall: "壁",
    treasure: "宝物",
    clue: "手掛かり",
    food: "食物",
    blood: "血",
    gold: "金",
    map: "地図",
  },
};

// Separator between translated subtypes ("Mouse Soldier"): French joins
// with "et", Japanese with the middle dot, other languages with a space.
const SUBTYPE_JOIN = { fr: " et ", ja: "・" };

async function translateTypeLine(typeLine, lang, mt = machineTranslate) {
  const [types, subtypes] = typeLine.split(/\s+—\s+/);
  const official = TYPE_DICT[lang]?.[types];
  if (!official) return { text: await mt(typeLine, lang), mt: true };
  if (!subtypes) return { text: official, mt: false };
  const dict = SUBTYPE_DICT[lang];
  const words = subtypes.split(/\s+/);
  if (dict && words.every((w) => dict[w.toLowerCase()])) {
    const sub = words
      .map((w) => dict[w.toLowerCase()])
      .join(SUBTYPE_JOIN[lang] || " ");
    return { text: official + (TYPE_SEP[lang] || " — ") + sub, mt: false };
  }
  const sub = await mt(subtypes, lang);
  return { text: official + (TYPE_SEP[lang] || " — ") + sub, mt: true };
}

// Text boxes made only of keywords ("Flying", "Flying, deathtouch"…) get
// the official printed wording, never machine translation.
const KEYWORD_DICT = {
  fr: {
    flying: "vol",
    "first strike": "initiative",
    "double strike": "double initiative",
    deathtouch: "contact mortel",
    trample: "piétinement",
    haste: "célérité",
    vigilance: "vigilance",
    lifelink: "lien de vie",
    reach: "portée",
    menace: "menace",
    defender: "défenseur",
    flash: "flash",
    indestructible: "indestructible",
    hexproof: "défense talismanique",
    prowess: "prouesse",
    fear: "peur",
    shroud: "linceul",
    changeling: "changeforme",
  },
  de: {
    flying: "Fliegend",
    "first strike": "Erstschlag",
    "double strike": "Doppelschlag",
    deathtouch: "Todesberührung",
    trample: "Verursacht Trampelschaden",
    haste: "Eile",
    vigilance: "Wachsamkeit",
    lifelink: "Lebensverknüpfung",
    reach: "Reichweite",
    menace: "Bedrohlich",
    defender: "Verteidiger",
    flash: "Aufblitzen",
    indestructible: "Unzerstörbar",
    hexproof: "Fluchsicher",
    prowess: "Bravour",
    fear: "Furcht",
  },
  es: {
    flying: "Vuela",
    "first strike": "Daña primero",
    "double strike": "Daña dos veces",
    deathtouch: "Toque mortal",
    trample: "Arrolla",
    haste: "Prisa",
    vigilance: "Vigilancia",
    lifelink: "Vínculo vital",
    reach: "Alcance",
    menace: "Amenaza",
    defender: "Defensor",
    flash: "Destello",
    indestructible: "Indestructible",
    hexproof: "Antimaleficio",
    prowess: "Valentía",
    fear: "Miedo",
  },
  it: {
    flying: "Volare",
    "first strike": "Attacco improvviso",
    "double strike": "Doppio attacco",
    deathtouch: "Tocco letale",
    trample: "Travolgere",
    haste: "Rapidità",
    vigilance: "Cautela",
    lifelink: "Legame vitale",
    reach: "Raggiungere",
    menace: "Minacciare",
    defender: "Difensore",
    flash: "Lampo",
    indestructible: "Indistruttibile",
    prowess: "Prodezza",
    fear: "Paura",
  },
  pt: {
    flying: "Voar",
    "first strike": "Iniciativa",
    "double strike": "Golpe duplo",
    deathtouch: "Toque mortífero",
    trample: "Atropelar",
    haste: "Ímpeto",
    vigilance: "Vigilância",
    lifelink: "Vínculo com a vida",
    reach: "Alcance",
    menace: "Ameaçar",
    defender: "Defensor",
    flash: "Lampejo",
    indestructible: "Indestrutível",
    fear: "Medo",
  },
  ja: {
    flying: "飛行",
    "first strike": "先制攻撃",
    "double strike": "二段攻撃",
    deathtouch: "接死",
    trample: "トランプル",
    haste: "速攻",
    vigilance: "警戒",
    lifelink: "絆魂",
    reach: "到達",
    menace: "威迫",
    defender: "防衛",
    flash: "瞬速",
    indestructible: "破壊不能",
    hexproof: "呪禁",
    prowess: "果敢",
  },
};

function translateKeywordText(text, lang) {
  const dict = KEYWORD_DICT[lang];
  if (!dict) return null;
  const out = [];
  for (const line of text.split("\n")) {
    const parts = line.split(/,\s*/).map((p) => dict[p.trim().toLowerCase()]);
    if (parts.some((p) => !p)) return null;
    out.push(
      parts
        .map((p, i) => (i === 0 ? p.charAt(0).toUpperCase() + p.slice(1) : p))
        .join(", "),
    );
  }
  return out.join("\n");
}

// Machine-translate with the provider chosen in the "Translator" dropdown,
// falling back to the other providers if it fails.
async function machineTranslate(text, lang, opts = {}) {
  const selected = $("translator").value || "google";
  const order = [
    selected,
    ...Object.keys(MT_PROVIDERS).filter((k) => k !== selected),
  ];
  let lastError = null;
  for (const key of order) {
    try {
      const out = await MT_PROVIDERS[key].fn(text, lang, opts);
      // Some providers emit the two characters "\n" instead of a newline
      return out.replace(/\\n/g, "\n");
    } catch (e) {
      console.warn(`${MT_PROVIDERS[key].label} failed:`, e);
      lastError = e;
    }
  }
  throw lastError || new Error("All translators failed");
}

// Translated name of a deck card (or of one of its faces) whose English
// name is `engName` — used to name emblems after their producing card.
function deckFaceName(engName) {
  for (const c of cards) {
    if (!c.english) continue;
    if (c.english.name === engName) return c.printedName || null;
    const idx = (c.english.card_faces || []).findIndex(
      (f) => f.name === engName,
    );
    if (idx >= 0) {
      const parts = (c.printedName || "").split(" // ");
      return parts[idx] || parts[0] || null;
    }
  }
  return null;
}

// Build per-face {name, type, text} in the target language.
// With `dryRun`, machine translation is skipped (the English text is kept)
// but still reported in `usedMT`: it tells cheaply whether the overlay
// would get a T or an MT badge, for the pickers.
async function resolveTranslations(
  englishCard,
  lang,
  loc,
  { dryRun = false } = {},
) {
  const mt = dryRun ? async (text) => text : machineTranslate;
  const faces = englishCard.card_faces?.length
    ? englishCard.card_faces
    : [englishCard];
  const texts = [];
  let usedMT = false;

  for (let i = 0; i < faces.length; i++) {
    const face = faces[i];
    const official = loc?.fields?.[i] || {};
    const t = {
      name: official.name || null,
      type: official.type || null,
      text: official.text || null,
    };
    if (!t.name || !t.type || (!t.text && face.oracle_text)) {
      const io = await mtgioLookup(face.name, lang);
      if (io) {
        t.name = t.name || io.name;
        t.type = t.type || io.type;
        t.text = t.text || io.text;
      }
    }
    try {
      if (!t.name) {
        // Tokens named after their creature type ("Goblin", "Zombie"…)
        // take the official subtype word, not machine translation.
        const sub =
          /\bToken\b/.test(face.type_line || "") && !face.name.includes(" ")
            ? SUBTYPE_DICT[lang]?.[face.name.toLowerCase()]
            : null;
        // Emblems are named after the card that produces them: reuse that
        // card's translated name from the deck (the producer may be one
        // face of a double-faced planeswalker).
        const producerName = /^Emblem\b/.test(face.type_line || "")
          ? deckFaceName(face.name.replace(/ Emblem$/, ""))
          : null;
        if (HELPER_NAMES[face.name]?.[lang]) {
          t.name = HELPER_NAMES[face.name][lang];
        } else if (producerName) {
          t.name = producerName;
        } else if (sub) {
          t.name = sub.charAt(0).toUpperCase() + sub.slice(1);
        } else if (/\bDungeon\b/.test(face.type_line || "")) {
          t.name = face.name; // dungeon names are proper nouns
        } else {
          t.name = await mt(face.name, lang, { isName: true });
          usedMT = true;
        }
      }
      if (!t.type && face.type_line) {
        const tl = await translateTypeLine(face.type_line, lang, mt);
        t.type = tl.text;
        usedMT = usedMT || tl.mt;
      }
      const engText = face.oracle_text || "";
      if (!t.text && engText) {
        // Keyword-only text ("Flying, deathtouch") → official wording
        t.text = translateKeywordText(engText, lang);
      }
      if (!t.text && engText) {
        // Cards referring to themselves: shield the name behind a token
        // that survives translation, then re-inject the translated name
        // (already resolved above).
        let src = engText;
        let substituted = false;
        if (t.name && t.name !== face.name) {
          const short = face.name.split(",")[0].trim();
          if (
            src.includes(face.name) ||
            (short !== face.name && src.includes(short))
          ) {
            src = src.split(face.name).join("CARDNAME");
            if (short !== face.name) src = src.split(short).join("CARDNAME");
            substituted = true;
          }
        }
        // Dungeon names referenced in the text (e.g. "venture into
        // Undercity" on The Initiative) are proper nouns: shield them too.
        const dungeonNames = faces
          .filter(
            (f) =>
              /\bDungeon\b/.test(f.type_line || "") && src.includes(f.name),
          )
          .map((f) => f.name);
        dungeonNames.forEach((n, j) => {
          src = src.split(n).join(`DUNGEONNAME${j}`);
        });
        t.text = await mt(src, lang);
        if (substituted) {
          t.text = t.text.replace(/cardname/gi, t.name);
        }
        dungeonNames.forEach((n, j) => {
          t.text = t.text.replace(new RegExp(`dungeonname${j}`, "gi"), n);
        });
        usedMT = true;
      }
    } catch (e) {
      console.error(`Machine translation failed for ${face.name}:`, e);
    }
    texts.push(t);
  }
  return { texts, usedMT };
}

function faceImageUrls(card) {
  if (TWO_IMAGE_LAYOUTS.has(card.layout) && card.card_faces?.[0]?.image_uris) {
    return card.card_faces.map(
      (f) => f.image_uris.large || f.image_uris.normal,
    );
  }
  const uris = card.image_uris || card.card_faces?.[0]?.image_uris;
  return uris ? [uris.large || uris.normal] : [];
}

// Native scan memory runtime. Keep the original print URL as the durable
// face; cropping, lowres enhancement and JPEG encoding happen at PDF time.
function canUseNativeFaces(entry) {
  const print = entry.prints?.[entry.printIndex];
  if (!print || !entry.english || entry.rotated) return false;
  return !printNeedsOverlay(entry);
}

function preferNormalCardPrints(entry) {
  const selected = entry.prints?.[entry.printIndex];
  if (!selected) return;
  const eligible = ProxyCore.preferNonfoilPrints(entry.prints, [selected.id]);
  if (eligible.length === entry.prints.length) return;
  entry.prints = eligible;
  entry.printIndex = eligible.indexOf(selected);
}

function normalizeImageDeck(deck) {
  for (const entry of deck?.cards || []) {
    preferNormalCardPrints(entry);
    // Legacy snapshots omit private scan-verification flags. A corrected
    // localized raster may therefore look native after reload; keep it.
    if (entry.overlayTexts && !entry.forceEnglish && !entry.nativeFaces)
      continue;
    if (!canUseNativeFaces(entry)) continue;
    const print = entry.prints[entry.printIndex];
    const urls = faceImageUrls(print);
    if (!urls.length || urls.some((url) => !url)) continue;
    entry.faces = urls;
    entry.lowResScan =
      !!print.image_status && print.image_status !== "highres_scan";
    entry.nativeFaces = true;
  }
  return deck;
}

function cardPreviewUrl(card, face = 0) {
  if (!card.nativeFaces) return card.faces[face];
  const print = card.prints[card.printIndex];
  const uris =
    TWO_IMAGE_LAYOUTS.has(print.layout) && print.card_faces?.[0]?.image_uris
      ? print.card_faces[face]?.image_uris
      : print.image_uris || print.card_faces?.[0]?.image_uris;
  return uris?.normal || card.faces[face];
}

// Hover/zoom asks for an HD preview only while it is open. The UI serializes
// these requests and drops stale results; no enhanced image enters deck state.
async function cardPreviewSource(card, sourceURL) {
  if (!card?.nativeFaces || !card.lowResScan || card.useOriginalImage)
    return sourceURL;
  const image = await loadFaceImage(card, sourceURL);
  try {
    return bitmapToDataUrl(image);
  } finally {
    releaseImage(image);
  }
}

window.CardImageRuntime = {
  normalizeDeck: normalizeImageDeck,
  previewSource: cardPreviewSource,
};

// Releasing src outside the viewport lets the browser discard decoded
// surfaces. Only URL strings remain in the card state; scrolling restores
// the same viewed face. A margin avoids visible loading during normal scroll.
// Card images stay hidden behind a skeleton until they finish loading. The
// class is reset only when the source really changes, since reassigning the
// same URL fires no new load event.
function showImageSource(img, url) {
  const current = img.getAttribute ? img.getAttribute("src") : img.src;
  if (current === url) return;
  img.classList?.remove("is-loaded", "is-failed");
  img.src = url;
}
function dropImageSource(img) {
  img.classList?.remove("is-loaded", "is-failed");
  img.removeAttribute("src");
}
if (
  typeof document !== "undefined" &&
  typeof document.addEventListener === "function" &&
  typeof HTMLImageElement === "function"
) {
  document.addEventListener(
    "load",
    (e) => {
      if (e.target instanceof HTMLImageElement)
        e.target.classList.add("is-loaded");
    },
    true,
  );
  document.addEventListener(
    "error",
    (e) => {
      if (e.target instanceof HTMLImageElement && e.target.getAttribute("src"))
        e.target.classList.add("is-failed");
    },
    true,
  );
}
const gridPreviewImages = new Set();
const gridPreviewSources = new WeakMap();
// Tiles use content-visibility, so the observer watches each tile (always
// laid out) rather than its image (skipped while offscreen).
const gridPreviewTargets = new WeakMap();
const gridPreviewObserver =
  typeof IntersectionObserver === "undefined"
    ? null
    : new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const img = gridPreviewTargets.get(entry.target) || entry.target;
            const state = gridPreviewSources.get(img);
            if (!state) continue;
            state.visible = entry.isIntersecting;
            if (state.visible) showImageSource(img, state.url);
            else dropImageSource(img);
          }
        },
        // The grid scrolls inside the review pane, which would clip any
        // margin set on the viewport.
        {
          root:
            typeof document === "undefined"
              ? null
              : document.querySelector(".review-workspace"),
          rootMargin: "600px 0px",
        },
      );

function setCardPreview(img, card, face = 0) {
  const state = gridPreviewSources.get(img) || { visible: true };
  state.url = cardPreviewUrl(card, face);
  if (card.nativeFaces) img.dataset.previewSource = card.faces[face];
  else delete img.dataset.previewSource;
  gridPreviewSources.set(img, state);
  if (state.visible) showImageSource(img, state.url);
}

function watchCardPreview(img, target = img) {
  if (!gridPreviewObserver) return;
  const state = gridPreviewSources.get(img);
  state.visible = false;
  dropImageSource(img);
  gridPreviewImages.add(img);
  gridPreviewTargets.set(target, img);
  gridPreviewObserver.observe(target);
  img.addEventListener("focus", () => {
    state.visible = true;
    showImageSource(img, state.url);
  });
}

function clearGridPreviews() {
  gridPreviewObserver?.disconnect();
  for (const img of gridPreviewImages) dropImageSource(img);
  gridPreviewImages.clear();
}

/* ------------------------------------------------------------
 * Image processing (canvas + translated-text overlay)
 * ---------------------------------------------------------- */

async function fetchScan(url) {
  const resp = await fetchRetry(url);
  if (!resp.ok) throw new Error(`Image fetch failed (HTTP ${resp.status})`);
  return resp.blob();
}

// PDF generation downloads upcoming scans in the background, up to six at a
// time, while the current one is decoded and placed. Each compressed file is
// handed over once and then forgotten.
const prefetchedScans = new Map();
let prefetchQueue = [],
  prefetchActive = 0;
function prefetchScans(urls) {
  for (const url of urls)
    if (!prefetchedScans.has(url) && !prefetchQueue.includes(url))
      prefetchQueue.push(url);
  while (prefetchActive < 6 && prefetchQueue.length) {
    const url = prefetchQueue.shift();
    prefetchActive++;
    const pending = fetchScan(url).finally(() => {
      prefetchActive--;
      prefetchScans([]);
    });
    pending.catch(() => prefetchedScans.delete(url));
    prefetchedScans.set(url, pending);
  }
}

function clearPrefetchedScans() {
  prefetchQueue = [];
  prefetchedScans.clear();
}

async function loadImage(url) {
  const pending = prefetchedScans.get(url);
  prefetchedScans.delete(url);
  let blob;
  try {
    blob = await (pending || fetchScan(url));
  } catch (error) {
    // A failed background download gets one ordinary attempt.
    if (!pending) throw error;
    blob = await fetchScan(url);
  }
  return await createImageBitmap(blob);
}

// Keep the original HTML-image canvas decoding for PDF rotation/corner
// sampling; ImageBitmap can introduce small color differences on re-encode.
function loadDisplayImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = url;
  });
}

function releaseImage(image) {
  if (image?.close) image.close();
  else if (image?.getContext) image.width = image.height = 0;
  else image?.removeAttribute?.("src");
}

function canvasJpeg(canvas) {
  try {
    return canvas.toDataURL("image/jpeg", 0.92);
  } finally {
    releaseImage(canvas);
  }
}

/* ------------------------------------------------------------
 * Low-resolution scans: Scryfall flags them via image_status
 * ("lowres" / "placeholder" instead of "highres_scan"). They print
 * blurry, so they are upscaled and sharpened — the HD badge on the
 * card lets the user switch back to the original scan.
 * ---------------------------------------------------------- */

// One pass of a separable 3x3 (1-2-1) Gaussian blur into `out` (a new buffer
// unless one is passed; it must not be `src`). Returns `out`.
function blur121(
  src,
  W,
  H,
  out = new Uint8ClampedArray(src.length),
  tmp = new Uint8ClampedArray(src.length),
) {
  for (let y = 0; y < H; y++) {
    const row = y * W * 4;
    for (let x = 0; x < W; x++) {
      const i = row + x * 4;
      const l = row + Math.max(0, x - 1) * 4;
      const r = row + Math.min(W - 1, x + 1) * 4;
      tmp[i] = (src[l] + 2 * src[i] + src[r]) / 4;
      tmp[i + 1] = (src[l + 1] + 2 * src[i + 1] + src[r + 1]) / 4;
      tmp[i + 2] = (src[l + 2] + 2 * src[i + 2] + src[r + 2]) / 4;
    }
  }
  for (let y = 0; y < H; y++) {
    const row = y * W * 4;
    const up = Math.max(0, y - 1) * W * 4;
    const dn = Math.min(H - 1, y + 1) * W * 4;
    for (let x = 0; x < W; x++) {
      const i = row + x * 4,
        u = up + x * 4,
        d = dn + x * 4;
      out[i] = (tmp[u] + 2 * tmp[i] + tmp[d]) / 4;
      out[i + 1] = (tmp[u + 1] + 2 * tmp[i + 1] + tmp[d + 1]) / 4;
      out[i + 2] = (tmp[u + 2] + 2 * tmp[i + 2] + tmp[d + 2]) / 4;
    }
  }
  return out;
}

// Unsharp mask, in place: `passes` blur passes widen the mask radius,
// `amount` scales how hard edges are pushed apart.
function unsharp(imgData, W, H, passes, amount) {
  const data = imgData.data;
  // Two result buffers alternate between passes and one scratch buffer is
  // shared: an upscaled card is ~22 MB per buffer, so allocating fresh ones
  // on every pass cost time and memory churn for the same pixels.
  const tmp = new Uint8ClampedArray(data.length),
    buffers = [new Uint8ClampedArray(data.length)];
  if (passes > 1) buffers.push(new Uint8ClampedArray(data.length));
  let blurred = data;
  for (let p = 0; p < passes; p++)
    blurred = blur121(blurred, W, H, buffers[p % buffers.length], tmp);
  for (let i = 0; i < data.length; i += 4) {
    data[i] += amount * (data[i] - blurred[i]);
    data[i + 1] += amount * (data[i + 1] - blurred[i + 1]);
    data[i + 2] += amount * (data[i + 2] - blurred[i + 2]);
  }
}

// Multi-stage enhancement of a low-resolution scan, aimed above all at
// making the small rules text legible:
//  1. At the scan's NATIVE resolution (where the blur actually lives),
//     sharpen twice — a fine 1px-radius pass to crisp glyph edges and a
//     wider pass to lift local contrast between ink and background.
//  2. Upscale 3x with smooth interpolation (capped near a highres "large"
//     scan tripled), giving the text enough pixels to stay sharp at 87 mm.
//  3. A final fine + wide unsharp pair to re-crisp the interpolated edges.
function enhanceBitmap(bitmap, makeCanvas = null) {
  const newCanvas =
    makeCanvas ||
    ((w, h) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      return c;
    });
  const w0 = bitmap.width,
    h0 = bitmap.height;
  const c0 = newCanvas(w0, h0);
  const ctx0 = c0.getContext("2d");
  ctx0.drawImage(bitmap, 0, 0);
  const img0 = ctx0.getImageData(0, 0, w0, h0);
  unsharp(img0, w0, h0, 1, 1.1); // fine: glyph edges
  unsharp(img0, w0, h0, 3, 0.9); // wide: ink/background contrast
  ctx0.putImageData(img0, 0, 0);

  const scale = Math.max(1, Math.min(3, 2016 / w0));
  const W = Math.round(w0 * scale);
  const H = Math.round(h0 * scale);
  const canvas = newCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(c0, 0, 0, W, H);
  releaseImage(c0);

  const img = ctx.getImageData(0, 0, W, H);
  unsharp(img, W, H, 2, 0.8); // fine, at the upscaled resolution
  unsharp(img, W, H, 5, 0.5); // wide, to keep strokes solid
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// The enhancement takes about a second per card on a fast computer and much
// longer on a modest one. It runs in a worker built from the very functions
// above, so the page stays responsive and the pixels are the same. Browsers
// without workers or OffscreenCanvas use the same code on the page.
let enhanceWorker = null,
  enhanceSerial = 0;
const enhanceJobs = new Map();
function enhanceWorkerInstance() {
  if (enhanceWorker !== null) return enhanceWorker;
  enhanceWorker = false;
  if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function")
    return false;
  try {
    const source = [releaseImage, blur121, unsharp, enhanceBitmap]
      .map(String)
      .concat(
        `const offscreen = (w, h) => new OffscreenCanvas(w, h);
self.onmessage = ({ data: { id, bitmap } }) => {
  try {
    const canvas = enhanceBitmap(bitmap, offscreen);
    bitmap.close();
    const result = canvas.transferToImageBitmap();
    releaseImage(canvas);
    self.postMessage({ id, result }, [result]);
  } catch (error) {
    self.postMessage({ id, error: String((error && error.message) || error) });
  }
};`,
      )
      .join("\n");
    const worker = new Worker(
      URL.createObjectURL(new Blob([source], { type: "text/javascript" })),
    );
    worker.onmessage = ({ data }) => {
      const job = enhanceJobs.get(data.id);
      enhanceJobs.delete(data.id);
      if (data.error) job?.reject(Error(data.error));
      else job?.resolve(data.result);
    };
    worker.onerror = (event) => {
      event.preventDefault?.();
      for (const job of enhanceJobs.values())
        job.reject(Error("Enhancement worker failed"));
      enhanceJobs.clear();
      worker.terminate();
      enhanceWorker = false;
    };
    enhanceWorker = worker;
  } catch {
    enhanceWorker = false;
  }
  return enhanceWorker;
}
// Takes ownership of `image` (released here) and returns an enhanced image.
// The worker receives a copy, so a failed worker leaves the original here
// for the on-page fallback.
async function enhanceImage(image) {
  try {
    const worker = enhanceWorkerInstance();
    if (worker) {
      try {
        const bitmap =
          typeof ImageBitmap === "function" && image instanceof ImageBitmap
            ? image
            : await createImageBitmap(image);
        try {
          const id = ++enhanceSerial;
          const done = new Promise((resolve, reject) =>
            enhanceJobs.set(id, { resolve, reject }),
          );
          worker.postMessage({ id, bitmap });
          return await done;
        } finally {
          if (bitmap !== image) releaseImage(bitmap);
        }
      } catch (error) {
        console.warn("Enhancing on the page instead:", error);
      }
    }
    return enhanceBitmap(image);
  } finally {
    releaseImage(image);
  }
}

// Some scans (notably old French dual lands) show the card inset on a solid
// colored background instead of bleeding to the edge. Detect that thin,
// uniform, *colored* border and crop it away so the card fills the image
// (the overlay geometry and PDF corner sampling both assume a full-bleed
// card). Returns a cropped canvas, or null when there is nothing to crop —
// black/white/grey borders (sat≈0) and varied full-art edges are left alone.
function cropBackground(bitmap) {
  const W = bitmap.width,
    H = bitmap.height;
  if (W < 60 || H < 60) return null;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  try {
    ctx.drawImage(bitmap, 0, 0);
    let D;
    try {
      D = ctx.getImageData(0, 0, W, H).data;
    } catch {
      return null;
    }
    const px = (x, y) => {
      const i = (y * W + x) * 4;
      return [D[i], D[i + 1], D[i + 2]];
    };

    // Background color = mean of the outermost ring.
    const ring = [];
    for (let x = 0; x < W; x += 2) {
      ring.push(px(x, 0));
      ring.push(px(x, H - 1));
    }
    for (let y = 0; y < H; y += 2) {
      ring.push(px(0, y));
      ring.push(px(W - 1, y));
    }
    const bg = [0, 1, 2].map(
      (k) => ring.reduce((s, q) => s + q[k], 0) / ring.length,
    );
    if (Math.max(...bg) - Math.min(...bg) < 35) return null; // not a colored border

    const T = 110;
    const close = (q) =>
      Math.abs(q[0] - bg[0]) + Math.abs(q[1] - bg[1]) + Math.abs(q[2] - bg[2]) <
      T;
    if (ring.filter(close).length / ring.length < 0.7) return null; // border not one uniform color

    const rowFrac = (y) => {
      let n = 0,
        t = 0;
      for (let x = 0; x < W; x += 2) {
        t++;
        if (close(px(x, y))) n++;
      }
      return n / t;
    };
    const colFrac = (x) => {
      let n = 0,
        t = 0;
      for (let y = 0; y < H; y += 2) {
        t++;
        if (close(px(x, y))) n++;
      }
      return n / t;
    };
    const F = 0.5,
      LIMx = Math.floor(W * 0.1),
      LIMy = Math.floor(H * 0.1);
    let top = 0;
    while (top < LIMy && rowFrac(top) > F) top++;
    let bottom = 0;
    while (bottom < LIMy && rowFrac(H - 1 - bottom) > F) bottom++;
    let left = 0;
    while (left < LIMx && colFrac(left) > F) left++;
    let right = 0;
    while (right < LIMx && colFrac(W - 1 - right) > F) right++;
    // If any side ran to the cap the "border" is really content — bail out.
    if (top >= LIMy || bottom >= LIMy || left >= LIMx || right >= LIMx)
      return null;
    const sides = [top, bottom, left, right].filter((v) => v > 3).length;
    if (sides < 2 || Math.max(top, bottom, left, right) < 4) return null;

    const cw = W - left - right,
      ch = H - top - bottom;
    const out = document.createElement("canvas");
    out.width = cw;
    out.height = ch;
    out.getContext("2d").drawImage(bitmap, left, top, cw, ch, 0, 0, cw, ch);
    return out;
  } finally {
    releaseImage(canvas);
  }
}

// A face image of the selected print: background cropped away if present,
// then enhanced when only a low-resolution scan exists — unless the user
// clicked the HD badge to keep the original.
async function loadFaceImage(entry, url) {
  let bitmap = await loadImage(url);
  const cropped = cropBackground(bitmap);
  if (cropped) {
    releaseImage(bitmap);
    bitmap = cropped;
  }
  if (!entry.lowResScan || entry.useOriginalImage) return bitmap;
  return enhanceImage(bitmap);
}

/* ------------------------------------------------------------
 * Mana / game symbols: "{T}", "{2}{G}", "{W/U}"… are rendered with
 * Scryfall's official symbol SVGs, rasterized once and cached.
 * ---------------------------------------------------------- */

const symbolCache = new Map();

function symbolKey(code) {
  return code.toUpperCase().replace(/\//g, "");
}

async function loadSymbolImage(code) {
  const key = symbolKey(code);
  if (symbolCache.has(key)) return;
  let result = null;
  try {
    const resp = await fetchRetry(
      `https://svgs.scryfall.io/card-symbols/${encodeURIComponent(key)}.svg`,
      undefined,
      2,
    );
    if (resp.ok) {
      const url = URL.createObjectURL(await resp.blob());
      try {
        const img = await new Promise((resolve, reject) => {
          const i = new Image();
          i.onload = () => resolve(i);
          i.onerror = reject;
          i.src = url;
        });
        const c = document.createElement("canvas");
        c.width = c.height = 64;
        c.getContext("2d").drawImage(img, 0, 0, 64, 64);
        result = c;
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  } catch {
    /* unknown symbol: keep the {X} text form */
  }
  symbolCache.set(key, result);
}

function symbolFor(code) {
  return symbolCache.get(symbolKey(code)) || null;
}

async function preloadSymbols(texts) {
  const codes = new Set();
  for (const t of texts || []) {
    for (const m of (t?.text || "").matchAll(/\{([^}]+)\}/g)) codes.add(m[1]);
  }
  await Promise.all([...codes].map(loadSymbolImage));
}

// Split a paragraph into wrappable atoms of {text}/{sym} segments.
// `glue` means "no space before this atom" (used for CJK, split per char).
function atomize(paragraph) {
  const segs = [];
  let last = 0;
  for (const m of paragraph.matchAll(/\{([^}]+)\}/g)) {
    if (m.index > last) segs.push({ text: paragraph.slice(last, m.index) });
    segs.push({ sym: m[1] });
    last = m.index + m[0].length;
  }
  if (last < paragraph.length) segs.push({ text: paragraph.slice(last) });

  const hasSpaces = paragraph.includes(" ");
  const atoms = [];
  let current = { segs: [], glue: false };
  const flush = (glueNext) => {
    if (current.segs.length) atoms.push(current);
    current = { segs: [], glue: !!glueNext };
  };
  for (const seg of segs) {
    if (seg.sym) {
      current.segs.push(seg);
      continue;
    }
    if (hasSpaces) {
      seg.text.split(" ").forEach((word, i) => {
        if (i > 0) flush(false);
        if (word) current.segs.push({ text: word });
      });
    } else {
      for (const ch of seg.text) {
        flush(true);
        current.segs.push({ text: ch });
      }
    }
  }
  flush();
  return atoms;
}

// Borderless parchment fill, for blanking leftover original text
// While buildFaces paints a face, every parchment rectangle is logged here
// (as width/height fractions) — the grid uses it to make exactly the
// repainted areas clickable for manual text editing.
let regionLog = null;
function logRegion(ctx, x0, y0, x1, y1) {
  if (!regionLog) return;
  const W = ctx.canvas.width,
    H = ctx.canvas.height;
  regionLog.push([x0 / W, y0 / H, x1 / W, y1 / H]);
}

// Dominant color of the card area a box is about to cover, sampled from the
// canvas before painting (downscaled, then a coarse color histogram — the
// text glyphs on top of the background land in their own buckets and are
// outvoted, so the winner is the background of the covered box itself).
function regionBaseColor(ctx, x0, y0, x1, y1) {
  const S = 32;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const cx = c.getContext("2d");
  cx.drawImage(
    ctx.canvas,
    x0,
    y0,
    Math.max(1, x1 - x0),
    Math.max(1, y1 - y0),
    0,
    0,
    S,
    S,
  );
  const d = cx.getImageData(0, 0, S, S).data;
  const buckets = new Map();
  for (let i = 0; i < d.length; i += 4) {
    const key = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
    const b = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
    b.n++;
    b.r += d[i];
    b.g += d[i + 1];
    b.b += d[i + 2];
    buckets.set(key, b);
  }
  let best = null;
  for (const b of buckets.values()) if (!best || b.n > best.n) best = b;
  return { r: best.r / best.n, g: best.g / best.n, b: best.b / best.n };
}

// Fill / ink colors for a box, matched to the area it covers so it blends
// with the frame: the dark title bar of a black card gets a dark box with
// light text, not a glaring cream rectangle.
function boxStyle(ctx, x0, y0, x1, y1) {
  let base = null;
  try {
    base = regionBaseColor(ctx, x0, y0, x1, y1);
  } catch {
    /* keep the parchment default */
  }
  if (!base) return { fill: "#f3eedf", ink: "#141210" };
  const fill = `rgb(${Math.round(base.r)}, ${Math.round(base.g)}, ${Math.round(base.b)})`;
  const lum = 0.299 * base.r + 0.587 * base.g + 0.114 * base.b;
  return { fill, ink: lum < 130 ? "#f3efe6" : "#141210" };
}

// `fill` overrides the sampled color (used to continue the text box's fill
// into the strip beside the P/T box so the two read as one panel).
function paintPatch(ctx, x0, y0, x1, y1, fill) {
  logRegion(ctx, x0, y0, x1, y1);
  const style = fill ? { fill } : boxStyle(ctx, x0, y0, x1, y1);
  ctx.fillStyle = style.fill; // fully opaque or the English text ghosts through
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  return style;
}

// Framed overlay boxes (name / type bars, text box) are drawn slightly
// smaller than the region they cover, so a sliver of the original frame's
// border stays visible around them. The clickable edit region and the text
// layout still use the full region (the inset is smaller than the text pad).
const BOX_INSET = 0.008; // fraction of W

// `sampleY0` overrides the top of the color-sampling region (not the fill):
// old-frame name bars sit right against the outer border, and sampling the
// full box would let that uniform border (black or white) win the modal color
// vote and tint the box the wrong shade. Sampling only the lower half keeps
// the fill matched to the frame background it covers.
function paintParchment(ctx, W, x0, y0, x1, y1, sampleY0 = null) {
  logRegion(ctx, x0, y0, x1, y1);
  const style = boxStyle(ctx, x0, sampleY0 == null ? y0 : sampleY0, x1, y1);
  const d = BOX_INSET * W;
  const ix0 = x0 + d,
    iy0 = y0 + d,
    ix1 = x1 - d,
    iy1 = y1 - d;
  ctx.fillStyle = style.fill; // fully opaque or the English text ghosts through
  ctx.beginPath();
  ctx.roundRect(
    ix0,
    iy0,
    Math.max(0, ix1 - ix0),
    Math.max(0, iy1 - iy0),
    0.01 * W,
  );
  ctx.fill();
  return style;
}

// Single line, shrunk to fit, vertically centered in its bar
// (horizontally centered too with `center` — token frames center the name)
function paintBarText(
  ctx,
  W,
  text,
  x0,
  y0,
  x1,
  y1,
  style,
  center = false,
  sampleY0 = null,
) {
  const box = paintParchment(ctx, W, x0, y0, x1, y1, sampleY0);
  const pad = 0.015 * W;
  const maxW = x1 - x0 - 2 * pad;
  let size = (y1 - y0) * 0.62;
  for (;;) {
    ctx.font = `${style}${size}px Georgia, "Times New Roman", serif`;
    if (ctx.measureText(text).width <= maxW || size < (y1 - y0) * 0.3) break;
    size *= 0.94;
  }
  ctx.fillStyle = box.ink;
  ctx.textBaseline = "middle";
  const x = center
    ? x0 + pad + Math.max(0, (maxW - ctx.measureText(text).width) / 2)
    : x0 + pad;
  // Nudge down ~0.04em: with the "middle" baseline, capital-heavy titles
  // otherwise render slightly above the true visual center of the bar.
  ctx.fillText(text, x, (y0 + y1) / 2 + 0.04 * (y1 - y0), maxW);
}

// Wrapped rules text, shrunk to fit its box, with {X} tokens drawn as
// game symbols (call preloadSymbols() on the text beforehand).
function paintTextBox(ctx, W, baseFontSize, text, x0, y0, x1, y1) {
  const pad = 0.018 * W;
  // Rules text sits a little below the box top (like a printed card), rather
  // than crammed against it — proportional so small boxes get a small margin.
  const topMargin = 0.08 * (y1 - y0);
  const box = paintParchment(ctx, W, x0, y0, x1, y1);
  const boxW = x1 - x0 - 2 * pad;
  const boxH = y1 - y0 - topMargin - pad;

  const atomWidth = (segs, symW) => {
    let w = 0;
    for (const s of segs) {
      w += s.sym
        ? symbolFor(s.sym)
          ? symW
          : ctx.measureText(`{${s.sym}}`).width
        : ctx.measureText(s.text).width;
    }
    return w;
  };

  // Wrap into lines of atoms, shrinking the font until the text fits
  let fontSize = baseFontSize;
  let lines;
  for (;;) {
    ctx.font = `${fontSize}px Georgia, "Times New Roman", serif`;
    const symW = fontSize * 1.02;
    const spaceW = ctx.measureText(" ").width;
    lines = [];
    for (const paragraph of text.split("\n")) {
      if (!paragraph.trim()) {
        lines.push([]);
        continue;
      }
      let line = [],
        lineW = 0;
      for (const atom of atomize(paragraph)) {
        const aw = atomWidth(atom.segs, symW);
        const gap = line.length && !atom.glue ? spaceW : 0;
        if (line.length && lineW + gap + aw > boxW) {
          lines.push(line);
          line = [{ ...atom, glue: true }];
          lineW = aw;
        } else {
          line.push(atom);
          lineW += gap + aw;
        }
      }
      lines.push(line);
    }
    if (
      lines.length * fontSize * 1.25 <= boxH ||
      fontSize < baseFontSize * 0.35
    )
      break;
    fontSize *= 0.93;
  }

  ctx.fillStyle = box.ink;
  ctx.textBaseline = "top";
  const symW = fontSize * 1.02;
  const spaceW = ctx.measureText(" ").width;
  let y = y0 + topMargin;
  for (const line of lines) {
    let x = x0 + pad;
    line.forEach((atom, i) => {
      if (i > 0 && !atom.glue) x += spaceW;
      for (const seg of atom.segs) {
        if (seg.sym) {
          const img = symbolFor(seg.sym);
          if (img) {
            ctx.drawImage(img, x, y + fontSize * 0.06, symW, symW);
            x += symW;
          } else {
            const t = `{${seg.sym}}`;
            ctx.fillText(t, x, y);
            x += ctx.measureText(t).width;
          }
        } else {
          ctx.fillText(seg.text, x, y);
          x += ctx.measureText(seg.text).width;
        }
      }
    });
    y += fontSize * 1.25;
  }
}

// Draw a mana cost with the official symbol images, right-aligned at xRight.
function drawManaCost(ctx, manaCost, xRight, yCenter, size) {
  const syms = (manaCost || "").match(/\{([^}]+)\}/g) || [];
  let x = xRight - syms.length * size * 1.1;
  for (const s of syms) {
    const img = symbolFor(s.replace(/[{}]/g, ""));
    if (img) ctx.drawImage(img, x, yCenter - size / 2, size, size);
    x += size * 1.1;
  }
}

// Draw the English card, then paint the translated name, type line and
// rules text over their respective areas of a standard frame.
// `manaSymbols` = number of mana symbols, kept uncovered in the title bar.
// `hasPT` shrinks the text box so the power/toughness box stays visible.
// `frame` is Scryfall's frame year: the pre-modern frames ("1993"/"1997")
// have a shorter text box and put the P/T in the bottom border (outside the
// text box), so they get their own geometry and skip the P/T handling.
function drawWithOverlay(
  bitmap,
  tr,
  manaSymbols,
  hasPT,
  frame,
  isPW,
  pwRows = 3,
) {
  const W = bitmap.width,
    H = bitmap.height;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);
  const old = frame === "1993" || frame === "1997";
  // Planeswalker type line moves up as ability rows are added (the art window
  // shrinks): calibrated so the box covers the printed type bar — 3 rows →
  // 0.560, 4 rows → 0.494.
  const pwTypeTop = Math.min(0.62, Math.max(0.44, 0.56 - 0.066 * (pwRows - 3)));

  if (tr.name) {
    // Leave the mana cost (right side of the title bar) fully visible. The
    // title bar is taller than it looks — extend down so no English shows.
    // Planeswalker names sit a touch higher.
    const x1 =
      (manaSymbols > 0 ? 0.925 - manaSymbols * 0.052 - 0.012 : 0.93) * W;
    // Old frames (esp. artifacts, whose name sits on the border rather than a
    // plate) print the name high, just inside the outer border. Across prints
    // the black border ends ~0.039, the frame's bright top edge line sits at
    // ~0.040, and the name cap-tops start ~0.044 (4ED) to ~0.050 (classic).
    // Set the box top so the painted edge (after the ~0.006 inset) lands ~0.042
    // — below the border and frame line so neither is covered, above the name
    // caps so no English peeks. On old frames also sample the fill color from
    // the box's lower half so the outer border (black or white) doesn't hijack
    // the box's color (see paintParchment).
    const nameY = isPW ? [0.038, 0.096] : old ? [0.036, 0.088] : [0.046, 0.108];
    const nameSampleY0 =
      old && !isPW ? (nameY[0] + 0.45 * (nameY[1] - nameY[0])) * H : null;
    paintBarText(
      ctx,
      W,
      tr.name,
      0.068 * W,
      nameY[0] * H,
      x1,
      nameY[1] * H,
      "bold ",
      false,
      nameSampleY0,
    );
  }
  if (tr.type) {
    // Leave the set symbol (right side of the type bar) fully visible. On old
    // frames the expansion symbol sits further left than on the modern frame,
    // so pull the type box's right edge in more to avoid covering it.
    const typeY = isPW
      ? [pwTypeTop, pwTypeTop + 0.052]
      : old
        ? [0.548, 0.6]
        : [0.565, 0.624];
    const typeX1 = (old && !isPW ? 0.8 : 0.845) * W;
    paintBarText(
      ctx,
      W,
      tr.type,
      0.068 * W,
      typeY[0] * H,
      typeX1,
      typeY[1] * H,
      "bold ",
    );
  }
  if (tr.text) {
    if (old) {
      // Old frames keep the P/T in the bottom border, outside the text box:
      // no shrink, no patch — just fill the (shorter, narrower) beige box.
      // Keep the fill well inside the printed beige box (interior ~0.12–0.88 W
      // depending on print) so no parchment spills onto the surrounding frame
      // border. The 0.008 W inset pulls the painted edges in a touch further.
      paintTextBox(
        ctx,
        W,
        0.032 * H,
        tr.text,
        0.118 * W,
        0.603 * H,
        0.882 * W,
        0.892 * H,
      );
    } else if (isPW) {
      // Planeswalker: the ability box starts flush below the type line; shrink
      // above the loyalty count (bottom-right) so it stays visible, and
      // continue the fill down the left strip beside it.
      const tx0 = 0.07 * W,
        ty0 = (pwTypeTop + 0.052) * H,
        tx1 = 0.93 * W,
        ty1 = 0.878 * H;
      const boxColor = boxStyle(ctx, tx0, ty0, tx1, ty1).fill;
      paintTextBox(ctx, W, 0.032 * H, tr.text, tx0, ty0, tx1, ty1);
      const d = BOX_INSET * W;
      paintPatch(ctx, tx0 + d, 0.872 * H, 0.78 * W, 0.925 * H - d, boxColor);
    } else if (hasPT) {
      // Shrink the box above the P/T (kept visible), then continue that same
      // fill down the strip left of the P/T box so they read as one panel.
      const tx0 = 0.07 * W,
        ty0 = 0.626 * H,
        tx1 = 0.93 * W,
        ty1 = 0.892 * H;
      const boxColor = boxStyle(ctx, tx0, ty0, tx1, ty1).fill;
      paintTextBox(ctx, W, 0.034 * H, tr.text, tx0, ty0, tx1, ty1);
      const d = BOX_INSET * W; // match the text box's inset edges
      paintPatch(ctx, tx0 + d, 0.886 * H, 0.72 * W, 0.925 * H - d, boxColor);
    } else {
      paintTextBox(
        ctx,
        W,
        0.034 * H,
        tr.text,
        0.07 * W,
        0.626 * H,
        0.93 * W,
        0.925 * H,
      );
    }
  }

  return canvasJpeg(canvas);
}

// Sagas: the art is on the right half; the left column holds the reminder
// text and the chapter abilities (with I/II/III markers), and the type line
// ("Enchantment — Saga") sits in a bar along the bottom. Region fractions
// calibrated on Scryfall "large" saga scans. The chapter markers are covered
// by the text box, but the translated oracle text keeps its "I, II —"/"III —"
// labels, so the chapters stay identifiable.
function drawSagaOverlay(bitmap, tr, manaSymbols) {
  const W = bitmap.width,
    H = bitmap.height;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);

  if (tr.name) {
    const x1 =
      (manaSymbols > 0 ? 0.925 - manaSymbols * 0.052 - 0.012 : 0.93) * W;
    paintBarText(ctx, W, tr.name, 0.068 * W, 0.046 * H, x1, 0.104 * H, "bold ");
  }
  if (tr.text) {
    // Left column: reminder + chapters as one box.
    paintTextBox(
      ctx,
      W,
      0.03 * H,
      tr.text,
      0.048 * W,
      0.116 * H,
      0.492 * W,
      0.85 * H,
    );
  }
  if (tr.type) {
    // Type bar along the bottom; leave the set symbol (bottom-right) visible.
    paintBarText(
      ctx,
      W,
      tr.type,
      0.058 * W,
      0.856 * H,
      0.85 * W,
      0.91 * H,
      "bold ",
    );
  }

  return canvasJpeg(canvas);
}

// Adventure cards: the text area is split into the adventure half (left
// column, with its own name/type/mana) and the creature text (right column).
// Region fractions calibrated on Scryfall "large" adventure scans.
function drawAdventureOverlay(bitmap, texts, engFaces, hasPT) {
  const W = bitmap.width,
    H = bitmap.height;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);

  const creature = texts[0] || {},
    adventure = texts[1] || {};
  const creatureMana =
    (engFaces[0]?.mana_cost || "").match(/{[^}]+}/g)?.length || 0;

  // Creature: standard name and type bars, text in the right column
  if (creature.name) {
    const x1 =
      (creatureMana > 0 ? 0.925 - creatureMana * 0.052 - 0.012 : 0.93) * W;
    paintBarText(
      ctx,
      W,
      creature.name,
      0.068 * W,
      0.048 * H,
      x1,
      0.1 * H,
      "bold ",
    );
  }
  if (creature.type) {
    paintBarText(
      ctx,
      W,
      creature.type,
      0.068 * W,
      0.563 * H,
      0.845 * W,
      0.61 * H,
      "bold ",
    );
  }
  // Adventure half (left column): name bar with the adventure's own mana
  // cost redrawn beside it, then type bar and text
  if (adventure.name) {
    paintBarText(
      ctx,
      W,
      adventure.name,
      0.078 * W,
      0.622 * H,
      0.512 * W,
      0.672 * H,
      "bold ",
    );
    paintParchment(ctx, W, 0.512 * W, 0.622 * H, 0.64 * W, 0.684 * H);
    drawManaCost(ctx, engFaces[1]?.mana_cost, 0.632 * W, 0.651 * H, 0.034 * H);
  }
  if (adventure.type) {
    paintBarText(
      ctx,
      W,
      adventure.type,
      0.078 * W,
      0.678 * H,
      0.508 * W,
      0.726 * H,
      "bold ",
    );
  }
  if (adventure.text) {
    paintTextBox(
      ctx,
      W,
      0.028 * H,
      adventure.text,
      0.078 * W,
      0.732 * H,
      0.505 * W,
      0.918 * H,
    );
  }

  // Creature text (right column): starts below the adventure header row —
  // blank the original first line beside the header, and the flavor area
  // above the P/T box
  if (creature.text) {
    paintPatch(ctx, 0.643 * W, 0.618 * H, 0.925 * W, 0.682 * H);
    paintPatch(
      ctx,
      0.52 * W,
      0.868 * H,
      hasPT ? 0.72 * W : 0.925 * W,
      0.922 * H,
    );
    const y1 = hasPT ? 0.885 : 0.915;
    paintTextBox(
      ctx,
      W,
      0.028 * H,
      creature.text,
      0.52 * W,
      0.678 * H,
      0.925 * W,
      y1 * H,
    );
  }

  return canvasJpeg(canvas);
}

// Split cards, drawn on the rotated (landscape) scan: each half is a small
// card frame. Region fractions calibrated on Scryfall "large" split scans;
// the pre-2003 frame has its type band and text box noticeably higher.
const SPLIT_GEOM = {
  old: { typeY: [0.487, 0.548], textY: [0.553, 0.945] }, // 1993/1997 frames
  modern: { typeY: [0.54, 0.6], textY: [0.605, 0.95] }, // 2003/2015 frames
};

function drawSplitOverlay(ctx, W, H, texts, engFaces, frame) {
  const HALVES = [
    { x0: 0.048, x1: 0.492 },
    { x0: 0.525, x1: 0.958 },
  ];
  const g =
    frame === "1997" || frame === "1993" ? SPLIT_GEOM.old : SPLIT_GEOM.modern;
  for (let i = 0; i < HALVES.length; i++) {
    const tr = texts[i];
    if (!tr) continue;
    const h = HALVES[i];
    const mana = (engFaces[i]?.mana_cost || "").match(/{[^}]+}/g)?.length || 0;
    // Text box first: it also covers any type-line text that sits lower on
    // some split frames; the type bar is then painted at its true position.
    if (tr.text) {
      paintTextBox(
        ctx,
        W,
        0.036 * H,
        tr.text,
        (h.x0 + 0.004) * W,
        g.textY[0] * H,
        (h.x1 - 0.008) * W,
        g.textY[1] * H,
      );
    }
    if (tr.type) {
      // Leave the set symbol (right end of the type bar) fully visible
      paintBarText(
        ctx,
        W,
        tr.type,
        (h.x0 + 0.004) * W,
        g.typeY[0] * H,
        (h.x1 - 0.07) * W,
        g.typeY[1] * H,
        "bold ",
      );
    }
    if (tr.name) {
      // Leave the mana cost fully visible
      const x1 = (mana > 0 ? h.x1 - mana * 0.054 - 0.012 : h.x1 - 0.005) * W;
      paintBarText(
        ctx,
        W,
        tr.name,
        (h.x0 + 0.004) * W,
        0.06 * H,
        x1,
        0.14 * H,
        "bold ",
      );
    }
  }
}

// Token / emblem frame (M15 token style): centered name in a rounded bar at
// the top, type bar and text box in the lower third (the art window is much
// taller than on a normal card). On textless (vanilla) tokens there is no
// text box at all and the type bar sits just above the P/T box. Region
// fractions calibrated on Scryfall "large" token scans.
function drawTokenOverlay(bitmap, tr, hasPT, textless = false) {
  const W = bitmap.width,
    H = bitmap.height;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);

  if (tr.name) {
    paintBarText(
      ctx,
      W,
      tr.name,
      0.085 * W,
      0.05 * H,
      0.915 * W,
      0.104 * H,
      "bold ",
      true,
    );
  }
  if (tr.type) {
    // Type bar (calibrated on the M15 token frame, which the app prefers).
    // Textless (vanilla) tokens have a taller art window, so their type bar
    // sits much lower, just above the P/T box.
    const typeY = textless ? [0.812, 0.878] : [0.678, 0.735];
    paintBarText(
      ctx,
      W,
      tr.type,
      0.075 * W,
      typeY[0] * H,
      0.84 * W,
      typeY[1] * H,
      "bold ",
    );
  }
  if (tr.text && !textless) {
    const tx0 = 0.075 * W,
      ty0 = 0.742 * H,
      tx1 = 0.925 * W;
    if (hasPT) {
      // Shrink above the P/T box, then continue the same fill down the strip
      // left of it so the two read as one panel (P/T stays visible).
      const ty1 = 0.888 * H;
      const boxColor = boxStyle(ctx, tx0, ty0, tx1, ty1).fill;
      paintTextBox(ctx, W, 0.032 * H, tr.text, tx0, ty0, tx1, ty1);
      const d = BOX_INSET * W;
      paintPatch(ctx, tx0 + d, 0.884 * H, 0.77 * W, 0.94 * H - d, boxColor);
    } else {
      paintTextBox(ctx, W, 0.032 * H, tr.text, tx0, ty0, tx1, 0.94 * H);
    }
  }

  return canvasJpeg(canvas);
}

// Game-aid helper cards (The Monarch, City's Blessing…): a black rounded
// title bar with a freeform text panel below it, at a different height on
// each card — every known helper has its own calibrated regions (fractions
// of the card height, calibrated on the newest printing, which is the one
// selected by default). `box: null` = full-art helper, name bar only.
// Official localized names for the game-aid helpers — fixed game
// vocabulary, so machine translation (which can drift) is never used.
const HELPER_NAMES = {
  "City's Blessing": {
    fr: "Agrément de la cité",
    de: "Segen der Stadt",
    es: "El beneplácito de la ciudad",
    it: "Benedizione della città",
    pt: "Bênção da cidade",
    ja: "都市の承認",
  },
  "The Monarch": {
    fr: "Le monarque",
    de: "Der Monarch",
    es: "El monarca",
    it: "Il monarca",
    pt: "O monarca",
    ja: "統治者",
  },
  "The Initiative": {
    fr: "L'initiative",
    de: "Die Initiative",
    es: "La iniciativa",
    it: "L'iniziativa",
    pt: "A iniciativa",
    ja: "イニシアチブ",
  },
  "Energy Reserve": {
    fr: "Réserve d'énergie",
    de: "Energiereserve",
    es: "Reserva de energía",
    it: "Riserva di energia",
    pt: "Reserva de energia",
  },
  "The Ring": {
    fr: "l'Anneau",
    de: "Der Ring",
    es: "El Anillo",
    it: "L'Anello",
    pt: "O Anel",
    ja: "指輪",
  },
  "The Ring Tempts You": { fr: "l'Anneau vous tente" },
};

const HELPER_GEOM = {
  "The Monarch": { bar: [0.569, 0.621], box: [0.628, 0.922] },
  "City's Blessing": { bar: [0.68, 0.732], box: null }, // flavor only: kept as printed
  "The Initiative": { bar: [0.569, 0.621], box: [0.628, 0.922] },
  "Start Your Engines!": { bar: [0.674, 0.73], box: [0.737, 0.922] },
  "Max Speed": { bar: [0.056, 0.107], box: null },
  "Energy Reserve": { bar: [0.056, 0.107], box: null },
  // The Ring emblem (LTR): title bar over the art, then one box for its 4
  // abilities. The reminder back ("The Ring Tempts You") is all text (no
  // art), so one box covers its reminder + clarifications.
  "The Ring": { bar: [0.406, 0.476], box: [0.478, 0.936] },
  "The Ring Tempts You": { bar: [0.05, 0.132], box: [0.13, 0.918] },
};

function drawHelperOverlay(bitmap, tr, geom) {
  const W = bitmap.width,
    H = bitmap.height;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);

  if (tr.name) {
    paintBarText(
      ctx,
      W,
      tr.name,
      0.085 * W,
      geom.bar[0] * H,
      0.915 * W,
      geom.bar[1] * H,
      "bold ",
      true,
    );
  }
  if (tr.text && geom.box) {
    paintTextBox(
      ctx,
      W,
      0.03 * H,
      tr.text,
      0.08 * W,
      geom.box[0] * H,
      0.92 * W,
      geom.box[1] * H,
    );
  }

  return canvasJpeg(canvas);
}

function bitmapToDataUrl(bitmap) {
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  try {
    canvas.getContext("2d").drawImage(bitmap, 0, 0);
    return canvasJpeg(canvas);
  } finally {
    releaseImage(canvas);
  }
}

/* ------------------------------------------------------------
 * Card pipeline: english card + language -> entry with images
 * ---------------------------------------------------------- */

// Layouts whose frame geometry supports the translation overlay: standard
// frames, split cards (drawn rotated with per-half regions), adventures
// (two-column text area), sagas (left text column + bottom type bar) and
// tokens/emblems (M15 token frame). Others (flip, class…) keep the English scan.
const TOKEN_LAYOUTS = new Set(["token", "double_faced_token", "emblem"]);
const OVERLAY_LAYOUTS = new Set([
  "normal",
  "transform",
  "modal_dfc",
  "meld",
  "split",
  "adventure",
  "saga",
  ...TOKEN_LAYOUTS,
]);

async function buildCardEntry(
  englishCard,
  lang,
  loc,
  eng,
  prefPrint,
  versionMode = "language",
  custom = {},
) {
  const available = [
    ...(lang === "en" ? [] : loc?.prints || []),
    ...(eng?.prints?.length ? eng.prints : [englishCard]),
  ];
  // Explicit saved/source editions are the exception to the normal-first
  // catalog. Resolve only a missing exact choice, never all foil variants.
  if (prefPrint) {
    const hasPreferred = prefPrint.id
      ? available.some((p) => p.id === prefPrint.id)
      : available.some(
          (p) =>
            p.set === prefPrint.set &&
            (!prefPrint.cn || p.collector_number === String(prefPrint.cn)) &&
            p.lang === lang,
        );
    if (!hasPreferred && (prefPrint.id || (prefPrint.set && prefPrint.cn))) {
      const paths = prefPrint.id
        ? [encodeURIComponent(prefPrint.id)]
        : [...new Set([lang, "en"])].map(
            (l) =>
              `${encodeURIComponent(prefPrint.set)}/${encodeURIComponent(prefPrint.cn)}/${l}`,
          );
      for (const path of paths) {
        const response = await fetchRetry(`${SCRYFALL}/cards/${path}`);
        if (response.status === 404) continue;
        if (!response.ok)
          throw new Error(`Scryfall error (HTTP ${response.status})`);
        const exact = await response.json();
        if (exact.oracle_id !== englishCard.oracle_id || !hasGoodImage(exact))
          continue;
        if (!available.some((p) => p.id === exact.id)) available.push(exact);
        break;
      }
    }
  }
  const preserved = available
    .filter((p) =>
      prefPrint?.id
        ? p.id === prefPrint.id
        : prefPrint?.set &&
          p.set === prefPrint.set &&
          (!prefPrint.cn || p.collector_number === String(prefPrint.cn)),
    )
    .map((p) => p.id);
  const eligible = ProxyCore.preferNonfoilPrints(available, preserved);
  const langPrints =
    lang === "en" ? [] : eligible.filter((p) => p.lang === lang);
  const engPrints = eligible.filter((p) => p.lang === "en");

  // The version picker offers the chosen language's printings AND the English
  // ones (translated on the fly), oldest release first.
  const prints = eligible.sort((a, b) =>
    (a.released_at || "").localeCompare(b.released_at || ""),
  );

  // Default print selection. With a deck-page printing (Moxfield):
  // - "language" mode: that printing in the chosen language, else any print
  //   in the chosen language, else that printing in English (overlay).
  // - "source" mode: that printing in the chosen language (same artwork),
  //   else that printing in English (overlay).
  // Without a preferred printing: best print in the language, else English.
  const bestOf = (pool) =>
    pool.slice().sort((a, b) => printScore(a) - printScore(b))[0];
  let best = prefPrint?.id ? prints.find((p) => p.id === prefPrint.id) : null;
  if (prefPrint?.id && !best)
    throw new Error("Selected printing is unavailable");
  if (prefPrint && !best) {
    const match = (p, l) =>
      p.set === prefPrint.set &&
      (!prefPrint.cn || p.collector_number === String(prefPrint.cn)) &&
      p.lang === l;
    best = prints.find((p) => match(p, lang));
    if (!best && versionMode === "language" && langPrints.length) {
      best = bestOf(langPrints);
    }
    if (!best) best = prints.find((p) => match(p, "en"));
  }
  if (!best) {
    let pool = langPrints.length ? langPrints : engPrints;
    if (TOKEN_LAYOUTS.has(englishCard.layout)) {
      // The token overlay geometry is calibrated on the M15 token frame
      const modern = pool.filter((p) => p.frame === "2015");
      if (modern.length) pool = modern;
    }
    best = bestOf(pool);
  }

  const entry = {
    lang,
    english: englishCard,
    loc,
    prints,
    printIndex: Math.max(0, prints.indexOf(best)),
    overlayTexts: null,
    usedMT: false,
    ...custom,
    rotated: englishCard.layout === "split",
  };
  entry.faces = await buildFaces(entry);
  entry.status = computeStatus(entry);
  const faceName = (i) =>
    custom.overlayTexts?.[i]?.name ||
    loc?.fields?.[i]?.name ||
    entry.overlayTexts?.[i]?.name ||
    langPrints[0]?.card_faces?.[i]?.printed_name ||
    null;
  if (englishCard.card_faces?.length === 2 && faceName(0) && faceName(1)) {
    entry.printedName = `${faceName(0)} // ${faceName(1)}`;
  } else {
    entry.printedName =
      faceName(0) || langPrints[0]?.printed_name || englishCard.name;
  }
  return entry;
}

// Whether the selected print could take a translation overlay (regardless
// of the user's "keep English" choice). Dungeons are maps with no frame to
// paint on; game-aid helpers (type "Card") are freeform panels, translated
// only when their layout is known (HELPER_GEOM), like The Monarch or
// City's Blessing — others (Storm Counter…) keep their English scan.
function overlayableFace(face) {
  const t = face.type_line || "";
  if (/\bDungeon\b/.test(t)) return false;
  if (/^Card\b/.test(t)) return !!HELPER_GEOM[face.name];
  return true;
}

function printTranslatable(entry, print = entry.prints[entry.printIndex]) {
  const faces = entry.english.card_faces?.length
    ? entry.english.card_faces
    : [entry.english];
  return (
    entry.lang !== "en" &&
    (print.lang !== entry.lang || print._badScan) &&
    OVERLAY_LAYOUTS.has(entry.english.layout) &&
    faces.some(overlayableFace)
  );
}

function printNeedsOverlay(entry) {
  return printTranslatable(entry) && !entry.forceEnglish;
}

function computeStatus(entry, print = entry.prints[entry.printIndex]) {
  if (entry.lang === "en" || (print.lang === entry.lang && !print._badScan))
    return "localized";
  if (entry.forceEnglish) return "english";
  if (entry.overlayTexts) return entry.usedMT ? "mt" : "overlay";
  return "english";
}

// T or MT: whether translating this card would need machine translation,
// found by a dry run of resolveTranslations (nothing machine-translated).
async function dryRunStatus(englishCard, lang, loc) {
  const { usedMT } = await resolveTranslations(englishCard, lang, loc, {
    dryRun: true,
  });
  return usedMT ? "mt" : "overlay";
}

// Badge `print` would get if picked in the version picker: a status, or a
// promise of one. The translation is per card, shared by all its English
// prints — until it has been resolved, a dry run tells T from MT.
function predictStatus(entry, print) {
  if (
    !printTranslatable(entry, print) ||
    entry.forceEnglish ||
    entry.overlayTexts
  ) {
    return computeStatus(entry, print);
  }
  entry._overlayStatus ||= dryRunStatus(entry.english, entry.lang, entry.loc);
  return entry._overlayStatus;
}

// Same for a token in the token picker: ✓ when it has a printing in the
// chosen language (`loc`, from findLocalizedBatch), else T / MT / EN.
async function predictTokenStatus(card, lang, loc) {
  if (lang === "en" || loc?.prints?.length) return "localized";
  const faces = card.card_faces?.length ? card.card_faces : [card];
  if (!OVERLAY_LAYOUTS.has(card.layout) || !faces.some(overlayableFace))
    return "english";
  return dryRunStatus(card, lang, loc);
}

// Render the faces of the currently selected printing (also used when the
// user picks another printing in the version picker). Translations are resolved
// lazily, the first time an English print needs the overlay.
// Scryfall sometimes attaches the English scan to a localized print (e.g.
// several ECL French cards). Detect it by comparing the localized scan with
// the English scan of the SAME printing (same artwork): a wrongly-attached
// image is pixel-identical, so both the name bar AND the text box match. We
// require BOTH to match so a genuine localized scan whose text box happens
// to look similar (e.g. a basic land, all art and no rules text) is not
// flagged — its name bar still differs ("Île" vs "Island").
function regionDiff(bmpA, bmpB, [rx, ry, rw, rh]) {
  const W = 64,
    H = 32;
  const sample = (bmp) => {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d");
    ctx.drawImage(
      bmp,
      rx * bmp.width,
      ry * bmp.height,
      rw * bmp.width,
      rh * bmp.height,
      0,
      0,
      W,
      H,
    );
    try {
      return ctx.getImageData(0, 0, W, H).data;
    } finally {
      releaseImage(c);
    }
  };
  const da = sample(bmpA),
    db = sample(bmpB);
  let sum = 0;
  for (let i = 0; i < da.length; i += 4) {
    const la = 0.299 * da[i] + 0.587 * da[i + 1] + 0.114 * da[i + 2];
    const lb = 0.299 * db[i] + 0.587 * db[i + 1] + 0.114 * db[i + 2];
    sum += Math.abs(la - lb);
  }
  return sum / (W * H);
}

async function isEnglishScan(entry, print) {
  try {
    const eng = entry.prints.find(
      (p) =>
        p.lang === "en" &&
        p.set === print.set &&
        p.collector_number === print.collector_number,
    );
    if (!eng) return false;
    const urlA = faceImageUrls(print)[0],
      urlB = faceImageUrls(eng)[0];
    if (!urlA || !urlB) return false;
    const [a, b] = await Promise.all([loadImage(urlA), loadImage(urlB)]);
    const nameDiff = regionDiff(a, b, [0.08, 0.045, 0.62, 0.055]); // title bar (left of mana)
    const textDiff = regionDiff(a, b, [0.1, 0.62, 0.8, 0.28]); // text box
    a.close?.();
    b.close?.();
    return nameDiff < 6 && textDiff < 8;
  } catch {
    return false; // if in doubt, trust the scan
  }
}

async function buildFaces(entry) {
  const print = entry.prints[entry.printIndex];
  const urls = faceImageUrls(print);
  if (urls.length === 0)
    throw new Error(`No image available for ${print.name}`);
  const printFaces = print.card_faces?.length ? print.card_faces : [print];

  // Only a low-resolution scan exists for this print: its faces get the
  // upscale + sharpen treatment (see loadFaceImage), flagged by the HD badge.
  entry.lowResScan =
    !!print.image_status && print.image_status !== "highres_scan";

  // Verify (once per print) that a localized scan really is localized
  if (
    entry.lang !== "en" &&
    print.lang === entry.lang &&
    print._badScan === undefined &&
    OVERLAY_LAYOUTS.has(entry.english.layout)
  ) {
    print._badScan = await isEnglishScan(entry, print);
  }

  const needsOverlay = printNeedsOverlay(entry);
  entry.nativeFaces = false;
  if (canUseNativeFaces(entry)) {
    entry.nativeFaces = true;
    entry.editRegions = [];
    return urls;
  }
  if (needsOverlay && !entry.overlayTexts) {
    const { texts, usedMT } = await resolveTranslations(
      entry.english,
      entry.lang,
      entry.loc,
    );
    entry.overlayTexts = texts;
    entry.usedMT = usedMT;
  }
  if (needsOverlay) await preloadSymbols(entry.overlayTexts);
  entry.editRegions = []; // per face, filled while painting (see logRegion)

  // Split cards: rotate the scan 90° clockwise so both halves read
  // horizontally (displayed landscape; rotated back at PDF time).
  if (entry.rotated) {
    const bitmap = await loadFaceImage(entry, urls[0]);
    const canvas = document.createElement("canvas");
    try {
      canvas.width = bitmap.height;
      canvas.height = bitmap.width;
      const ctx = canvas.getContext("2d");
      ctx.save();
      ctx.translate(canvas.width, 0);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(bitmap, 0, 0);
      ctx.restore();
      if (needsOverlay && entry.overlayTexts) {
        regionLog = [];
        drawSplitOverlay(
          ctx,
          canvas.width,
          canvas.height,
          entry.overlayTexts,
          entry.english.card_faces || [],
          print.frame,
        );
        entry.editRegions = [regionLog];
        regionLog = null;
      }
      return [canvasJpeg(canvas)];
    } finally {
      regionLog = null;
      releaseImage(bitmap);
      releaseImage(canvas);
    }
  }

  // Adventure cards: one image, two faces (creature + adventure column)
  if (
    entry.english.layout === "adventure" &&
    needsOverlay &&
    entry.overlayTexts
  ) {
    const engFaces = entry.english.card_faces || [];
    await preloadSymbols([{ text: engFaces[1]?.mana_cost || "" }]);
    const bitmap = await loadFaceImage(entry, urls[0]);
    try {
      const hasPT = engFaces[0]?.power != null;
      regionLog = [];
      const face = drawAdventureOverlay(
        bitmap,
        entry.overlayTexts,
        engFaces,
        hasPT,
      );
      entry.editRegions = [regionLog];
      regionLog = null;
      return [face];
    } finally {
      regionLog = null;
      releaseImage(bitmap);
    }
  }

  const engFaces = entry.english.card_faces?.length
    ? entry.english.card_faces
    : [entry.english];
  const faces = [];
  for (let i = 0; i < urls.length; i++) {
    const bitmap = await loadFaceImage(entry, urls[i]);
    try {
      const tr = needsOverlay ? entry.overlayTexts?.[i] : null;
      regionLog = [];
      if (tr && (tr.name || tr.type || tr.text)) {
        const mana =
          (printFaces[i]?.mana_cost || "").match(/{[^}]+}/g)?.length || 0;
        const hasPT = engFaces[i]?.power != null;
        const typeLine = engFaces[i]?.type_line || "";
        if (TOKEN_LAYOUTS.has(entry.english.layout)) {
          const engFace = engFaces[i] || entry.english;
          const geom = HELPER_GEOM[engFace.name];
          if (!overlayableFace(engFace)) {
            faces.push(bitmapToDataUrl(bitmap)); // dungeon map / unknown helper panel
          } else if (geom) {
            faces.push(drawHelperOverlay(bitmap, tr, geom));
          } else {
            faces.push(
              drawTokenOverlay(bitmap, tr, hasPT, !engFace.oracle_text),
            );
          }
        } else if (entry.english.layout === "saga") {
          faces.push(drawSagaOverlay(bitmap, tr, mana));
        } else {
          const isPW = /planeswalker/i.test(typeLine);
          // Ability-row count sets where the type line sits (more rows → smaller
          // art window → higher type line).
          const pwRows = isPW
            ? (engFaces[i]?.oracle_text || "")
                .split("\n")
                .filter((s) => s.trim()).length
            : 0;
          faces.push(
            drawWithOverlay(bitmap, tr, mana, hasPT, print.frame, isPW, pwRows),
          );
        }
      } else {
        faces.push(bitmapToDataUrl(bitmap));
      }
      entry.editRegions.push(regionLog);
    } finally {
      regionLog = null;
      releaseImage(bitmap);
    }
  }
  return faces;
}

/* ------------------------------------------------------------
 * Main "Load Cards" flow
 * ---------------------------------------------------------- */

let failedEntries = []; // entries that failed in the last load, for the retry button
let currentLang = "en";

// Deck-page display order: commanders first, then type groups as shown on
// Moxfield, alphabetical within each group.
const SECTION_RANK = {
  commander: 0,
  mainboard: 1,
  sideboard: 2,
  maybeboard: 3,
  tokens: 4,
};

function typeRank(card) {
  const tl = (card?.type_line || "").split("//")[0].toLowerCase();
  if (tl.includes("creature")) return 0;
  if (tl.includes("land")) return 7;
  if (tl.includes("planeswalker")) return 1;
  if (tl.includes("instant")) return 2;
  if (tl.includes("sorcery")) return 3;
  if (tl.includes("artifact")) return 4;
  if (tl.includes("enchantment")) return 5;
  if (tl.includes("battle")) return 6;
  return 8;
}

// Resolve and build the given entries, appending successes to `cards`.
// Entries may carry a pre-resolved Scryfall card object in `card` (used for
// tokens, which cannot be resolved by name — a token often shares its name
// with a real card). Returns the entries that could not be loaded.
async function loadEntries(
  entries,
  lang,
  sortByType = false,
  targetCards = cards,
  settings = {},
) {
  setStatus(t("status.resolving", { n: entries.length }), 0.02);
  const uniqueNames = [
    ...new Set(entries.filter((e) => !e.card).map((e) => e.name)),
  ];
  const { found } = uniqueNames.length
    ? await resolveCards(uniqueNames)
    : { found: new Map() };
  const cardOf = (e) => e.card || found.get(e.name.toLowerCase());
  // Resolve card types once, then skip print lists and image downloads for filtered lands.
  const plan = ProxyCore.planEntries(entries, found, settings.lands || "all");
  settings.deferred?.push(...plan.deferred.map((e) => ({ ...e, lang })));
  entries = plan.load;
  if (!entries.length) return [];

  if (sortByType) {
    entries = entries
      .slice()
      .sort(
        (a, b) =>
          (SECTION_RANK[a.section] ?? 1) - (SECTION_RANK[b.section] ?? 1) ||
          typeRank(cardOf(a)) - typeRank(cardOf(b)) ||
          a.name.localeCompare(b.name),
      );
  }

  const oracleIds = [
    ...new Set(entries.map((e) => cardOf(e)?.oracle_id).filter(Boolean)),
  ];
  // Basic lands have hundreds of printings each; paging all of them was most
  // of the import time and of the memory. In English a basic keeps the deck's
  // printing (or Scryfall's default) and the version picker loads the full
  // catalog when it is opened. Other languages fetch their newest page.
  const basicIds = new Set(
    entries
      .map(cardOf)
      .filter((c) => c && ProxyCore.isLand(c, true))
      .map((c) => c.oracle_id),
  );
  // Cards whose source names the exact edition (a precon set and number, a
  // Moxfield or backup printing id) need no catalog search to import: the
  // edition comes in one batched request below and the full catalog loads
  // when it is needed (version picker, set switch, Versions panel). Searches
  // are slow and Scryfall refuses them after a burst, which made large
  // imports fail. English only; a set preference still needs the catalog.
  const hasExact = (e) =>
    !!(e.exactPrint || e.print?.id || (e.print?.set && e.print?.cn));
  const lazyIds = new Set(basicIds);
  if (lang === "en") {
    const byOracle = new Map();
    for (const entry of entries) {
      const oracle = cardOf(entry)?.oracle_id;
      if (!oracle) continue;
      const exact = hasExact(entry) && !entry.preferredSet;
      byOracle.set(oracle, (byOracle.get(oracle) ?? true) && exact);
    }
    for (const [oracle, exact] of byOracle) if (exact) lazyIds.add(oracle);
  }
  const otherIds = oracleIds.filter(
    (id) => !(lang === "en" ? lazyIds : basicIds).has(id),
  );
  const lookup = async (language, options = {}) => {
    const map = await findLocalizedBatch(otherIds, language, options);
    if (basicIds.size && language !== "en")
      for (const [id, group] of await findLocalizedBatch(
        [...basicIds],
        language,
        { ...options, chunk: 1, maxPages: 1 },
      ))
        map.set(id, group);
    return map;
  };

  setStatus(t("status.lookup"), 0.06);
  const englishMap = await lookup("en");
  const normalElsewhere = new Set(
    [...englishMap]
      .filter(([, group]) => group.prints.some((p) => !ProxyCore.isFoilOnly(p)))
      .map(([id]) => id),
  );
  let localizedMap = new Map();
  if (lang !== "en") {
    setStatus(t("status.lookuplang", { lang: cardLangName() }), 0.06);
    localizedMap = await lookup(lang, { normalElsewhere });
  }

  // Exact editions named by the source (precon set/number, Moxfield ids) that
  // the catalogs above lack arrive in one batched request, instead of one
  // request per card while building.
  if (lang === "en") {
    const missing = new Map();
    for (const entry of entries) {
      const card = cardOf(entry),
        p = entry.print;
      if (!card || !p || entry.exactPrint) continue;
      const pool = englishMap.get(card.oracle_id)?.prints || [];
      const has = p.id
        ? pool.some((x) => x.id === p.id)
        : p.set &&
          p.cn &&
          pool.some(
            (x) => x.set === p.set && x.collector_number === String(p.cn),
          );
      if (has || !(p.id || (p.set && p.cn))) continue;
      const identifier = p.id
        ? { id: p.id }
        : { set: String(p.set), collector_number: String(p.cn) };
      missing.set(JSON.stringify(identifier), identifier);
    }
    const identifiers = [...missing.values()];
    for (let i = 0; i < identifiers.length; i += 75) {
      try {
        const resp = await fetchRetry(`${SCRYFALL}/cards/collection`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ identifiers: identifiers.slice(i, i + 75) }),
        });
        if (!resp.ok) continue;
        for (const exact of (await resp.json()).data || []) {
          if (exact.lang !== "en" || !hasGoodImage(exact)) continue;
          const group = englishMap.get(exact.oracle_id) || {
            prints: [],
            fields: [],
          };
          if (!group.prints.some((x) => x.id === exact.id))
            group.prints.push(exact);
          englishMap.set(exact.oracle_id, group);
        }
      } catch {
        // Building falls back to fetching each missing edition by itself.
      }
    }
  }

  // English print lists are always fetched: they fill the version picker
  // (translated on the fly when selected) and are the display fallback for
  // cards without a usable localized scan.

  const versionMode = $("preferred-version").value || "language";
  const total = entries.length;
  let done = 0;
  let lastYield = performance.now();
  const failed = [];

  for (const entry of entries) {
    done++;
    setStatus(
      t("status.images", { done, total, name: entry.name }),
      0.12 + 0.88 * (done / total),
    );
    const englishCard = cardOf(entry);
    if (!englishCard) {
      failed.push(entry);
      continue;
    }
    try {
      if (entry.exactPrint) {
        const target =
          entry.exactPrint.lang === "en" ? englishMap : localizedMap;
        const group = target.get(englishCard.oracle_id) || { prints: [] };
        if (!group.prints.some((p) => p.id === entry.exactPrint.id))
          group.prints.push(entry.exactPrint);
        target.set(englishCard.oracle_id, group);
      }
      const pool = [
        ...(localizedMap.get(englishCard.oracle_id)?.prints || []),
        ...(englishMap.get(englishCard.oracle_id)?.prints || []),
      ];
      const chosen = entry.preferredSet
        ? ProxyCore.preferredPrint(
            { prints: pool, printIndex: -1, lang },
            entry.preferredSet,
          )
        : -1;
      const preferred =
        chosen >= 0
          ? {
              id: pool[chosen].id,
              set: pool[chosen].set,
              cn: pool[chosen].collector_number,
            }
          : entry.print;
      const built = await buildCardEntry(
        englishCard,
        lang,
        localizedMap.get(englishCard.oracle_id),
        englishMap.get(englishCard.oracle_id),
        preferred,
        entry.custom ? "source" : versionMode,
        entry.custom || {},
      );
      if (entry.preferredSet && chosen < 0)
        built.collectionPending = entry.preferredSet;
      if ((lang === "en" ? lazyIds : basicIds).has(englishCard.oracle_id))
        built.catalogPartial = true;
      targetCards.push({
        name: entry.name,
        qty: entry.qty,
        section: entry.section,
        helper: entry.helper,
        manual: entry.manual,
        ...built,
      });
    } catch (e) {
      console.error(`Failed to build ${entry.name}:`, e);
      failed.push(entry);
    }
    // Native faces now keep URLs, so local preparation needs no network
    // throttle. Yield by elapsed work to keep progress and input responsive.
    if (performance.now() - lastYield >= 16) {
      await yieldToUI();
      lastYield = performance.now();
    }
  }
  return failed;
}

// Which token/emblem printing id (as referenced in `all_parts`) belongs to
// which token oracle_id — filled by collectTokenEntries, used to detect
// tokens whose last producing card was removed.
const tokenPartOracle = new Map();

// Cards whose rules reference a shared game aid come with the matching
// helper card(s) when tokens are included. Helpers are exact Scryfall card
// names ("Card" / "Dungeon" type game aids, e.g. The Monarch, dungeons).
const MECHANIC_HELPERS = [
  {
    key: "ascend",
    test: (c) => (c.keywords || []).includes("Ascend"),
    helpers: ["City's Blessing"],
  },
  {
    key: "monarch",
    test: (c) => /becomes? the monarch/i.test(oracleTextOf(c)),
    helpers: ["The Monarch"],
  },
  {
    key: "dungeon",
    test: (c) => /venture into the dungeon/i.test(oracleTextOf(c)),
    helpers: [
      "Lost Mine of Phandelver",
      "Dungeon of the Mad Mage",
      "Tomb of Annihilation",
    ],
  },
  {
    key: "initiative",
    test: (c) =>
      /takes? the initiative|venture into undercity/i.test(oracleTextOf(c)),
    helpers: ["Undercity // The Initiative"],
  },
  {
    key: "engines",
    test: (c) => /start your engines/i.test(oracleTextOf(c)),
    helpers: ["Start Your Engines! // Max Speed"],
  },
  {
    key: "energy",
    test: (c) => oracleTextOf(c).includes("{E}"),
    helpers: ["Energy Reserve"],
  },
  {
    key: "storm",
    test: (c) => (c.keywords || []).includes("Storm"),
    helpers: ["Storm Counter"],
  },
];

function oracleTextOf(c) {
  const faces = c.card_faces?.length ? c.card_faces : [c];
  return faces.map((f) => f.oracle_text || "").join("\n");
}

const helperCardCache = new Map();
async function fetchHelperCard(name) {
  if (helperCardCache.has(name)) return helperCardCache.get(name);
  let card = null;
  try {
    const resp = await fetchRetry(
      `${SCRYFALL}/cards/named?exact=${encodeURIComponent(name)}`,
    );
    if (resp.ok) card = await resp.json();
  } catch (e) {
    console.warn(`Helper card "${name}" could not be fetched:`, e);
  }
  helperCardCache.set(name, card);
  return card;
}

// Tokens (and emblems) that the given English cards can create, as
// loadEntries entries. Scryfall lists them in each card's `all_parts`:
// tokens have component "token"; emblems are "combo_piece" with an Emblem
// type line (the card itself is also listed and must be skipped). Different
// cards reference different printings of the same token, so dedupe by
// oracle_id — including against tokens already in the grid.
async function collectTokenEntries(englishCards) {
  const partIds = new Set();
  const collectParts = (card) => {
    for (const part of card?.all_parts || []) {
      if (part.id === card.id) continue;
      if (
        part.component === "token" ||
        (part.type_line || "").startsWith("Emblem")
      ) {
        partIds.add(part.id);
      }
    }
  };
  englishCards.forEach(collectParts);

  // Mechanic helper cards (monarch, dungeons, energy reserve…)
  const helpers = [];
  for (const rule of MECHANIC_HELPERS) {
    if (!englishCards.some((c) => rule.test(c))) continue;
    for (const name of rule.helpers) {
      const card = await fetchHelperCard(name);
      if (card) helpers.push({ card, rule: rule.key });
    }
  }
  // Tokens the helper cards themselves create (e.g. dungeon room rewards)
  helpers.forEach((h) => collectParts(h.card));

  if (partIds.size === 0 && helpers.length === 0) return [];

  setStatus(t("status.tokens", { n: partIds.size + helpers.length }), 0.02);
  const tokens = [];
  const idList = [...partIds];
  for (let i = 0; i < idList.length; i += 75) {
    const chunk = idList.slice(i, i + 75);
    const resp = await fetchRetry(`${SCRYFALL}/cards/collection`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifiers: chunk.map((id) => ({ id })) }),
    });
    if (!resp.ok) throw new Error(`Scryfall error (HTTP ${resp.status})`);
    tokens.push(...((await resp.json()).data || []));
  }

  const already = new Set(cards.map((c) => c.english.oracle_id));
  const byOracle = new Map();
  for (const h of helpers) {
    if (!already.has(h.card.oracle_id) && !byOracle.has(h.card.oracle_id)) {
      byOracle.set(h.card.oracle_id, { card: h.card, helper: h.rule });
    }
  }
  for (const t of tokens) {
    tokenPartOracle.set(t.id, t.oracle_id);
    if (!already.has(t.oracle_id) && !byOracle.has(t.oracle_id))
      byOracle.set(t.oracle_id, { card: t });
  }
  return [...byOracle.values()]
    .sort(
      (a, b) =>
        a.card.name.localeCompare(b.card.name) ||
        typeRank(a.card) - typeRank(b.card),
    )
    .map(({ card, helper }) => ({
      name: card.name,
      qty: 1,
      section: "tokens",
      card,
      helper,
    }));
}

// Drop token-category entries whose producing cards have all been removed.
// Matching goes through tokenPartOracle (all_parts holds printing ids, the
// grid holds oracles); parts never seen by collectTokenEntries fall back to
// a name match — over-keeping is safer than wrongly removing. Mechanic
// helper cards stay as long as one remaining card matches their rule, and
// tokens created by surviving helpers (dungeon room rewards) stay with them.
// Tokens added by hand (`manual`) are never dropped.
function pruneOrphanTokens() {
  const tokenEntries = cards.filter((c) => c.section === "tokens");
  if (!tokenEntries.length) return;
  const regular = [
    ...cards.filter((c) => c.section !== "tokens"),
    ...(window.SessionUI?.deferredCards() || []).map((english) => ({
      english,
    })),
  ];
  const wantedOracles = new Set();
  const wantedNames = new Set();
  const addParts = (card) => {
    for (const part of card.all_parts || []) {
      if (part.id === card.id) continue;
      if (
        part.component === "token" ||
        (part.type_line || "").startsWith("Emblem")
      ) {
        const oid = tokenPartOracle.get(part.id);
        if (oid) wantedOracles.add(oid);
        else wantedNames.add(part.name);
      }
    }
  };
  regular.forEach((c) => addParts(c.english));
  const activeRules = new Set(
    MECHANIC_HELPERS.filter((r) => regular.some((c) => r.test(c.english))).map(
      (r) => r.key,
    ),
  );
  const keep = (t) =>
    t.manual
      ? true
      : t.helper
        ? activeRules.has(t.helper)
        : wantedOracles.has(t.english.oracle_id) ||
          wantedNames.has(t.english.name);
  tokenEntries.filter(keep).forEach((t) => addParts(t.english));
  cards = cards.filter((c) => c.section !== "tokens" || keep(c));
}

function reportLoadResult() {
  renderGrid();
  $("retry-btn").classList.toggle("hidden", failedEntries.length === 0);
  if (failedEntries.length > 0) {
    setStatus(
      t("status.donefailed", {
        n: failedEntries.length,
        list: failedEntries.map((e) => e.name).join(", "),
      }),
      1,
      true,
    );
  } else if (cards.length === 0) {
    setStatus(t("status.nocard"), 1, true);
  } else {
    hideStatus();
  }
}

// Links pasted one per line (blank lines and spaces around them ignored).
const deckLinks = () =>
  $("deck-url")
    .value.split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

// The import button says how many decks it will add.
function updateImportButton() {
  const source = window.PreconSearchUI?.source() || "url";
  const n =
    source === "precon"
      ? PreconSearchUI.selectedList().length
      : source === "url"
        ? deckLinks().length
        : 1;
  $("load-btn").textContent =
    n > 1 ? t("workspace.importMany", { n }) : t("workspace.importAction");
  $("load-btn").disabled =
    document.body.classList.contains("session-busy") ||
    (source === "precon" && !n);
}

async function onLoadCards() {
  if (window.PreconSearchUI?.source() === "precon") {
    const list = PreconSearchUI.selectedList();
    if (!list.length) return;
    if (list.length === 1) {
      await SessionUI.importPrecon(list[0].fileName);
      PreconSearchUI.clear();
      return;
    }
    const failed = await SessionUI.importBatch(
      list.map((item) => ({
        label: item.name,
        fileName: item.fileName,
        run: () => SessionUI.importPrecon(item.fileName),
      })),
    );
    // Whatever failed stays selected, ready for another try.
    PreconSearchUI.keep(failed.map((job) => job.fileName));
    return;
  }
  if (window.PreconSearchUI?.source() !== "list" && deckLinks().length > 1) {
    const links = deckLinks();
    $("new-deck-name").value = "";
    const failed = await SessionUI.importBatch(
      links.map((link) => ({
        label: link.replace(/^https?:\/\/(www\.)?/i, ""),
        link,
        run: () => {
          $("deck-url").value = link;
          deckCache = null;
          return SessionUI.loadDeck();
        },
      })),
    );
    // Links that failed stay in the box, ready for another try.
    $("deck-url").value = failed.map((job) => job.link).join("\n");
    updateImportButton();
    return;
  }
  if (window.PreconSearchUI?.source() === "list")
    return SessionUI.loadDeck({
      title: $("new-deck-name").value.trim() || t("workbench.pastedList"),
      source: "",
      entries: ProxyCore.parseList($("deck-text").value),
    });
  return window.SessionUI?.loadDeck();
}

async function onRetryFailed() {
  return SessionUI.run(retryFailedCards);
}

async function retryFailedCards() {
  const btn = $("retry-btn");
  btn.disabled = true;
  $("load-btn").disabled = true;
  try {
    failedEntries = await loadEntries(failedEntries, currentLang);
    reportLoadResult();
  } catch (e) {
    console.error(e);
    setStatus(t("status.error", { msg: e.message }), 1, true);
  } finally {
    btn.disabled = false;
    $("load-btn").disabled = false;
  }
}

/* ------------------------------------------------------------
 * Grid rendering
 * ---------------------------------------------------------- */

const BADGES = {
  localized: {
    cls: "badge-localized",
    label: "✓",
    titleKey: "badge.localized",
  },
  overlay: { cls: "badge-overlay", label: "T", titleKey: "badge.overlay" },
  mt: { cls: "badge-mt", label: "MT", titleKey: "badge.mt" },
  english: { cls: "badge-english", label: "EN", titleKey: "badge.english" },
};

function clearCardGrid() {
  window.WorkbenchUI?.hidePreview();
  window.WorkbenchUI?.prepare([]);
  closeThumbPicker?.();
  clearGridPreviews();
  $("card-grid").replaceChildren();
  window.CustomCardsUI?.clearDetached();
  window.__cards__ = [];
}

function renderGrid({ notify = true } = {}) {
  const oldFocus = document.activeElement,
    oldTile = oldFocus?.closest(".card-tile");
  const focusIndex = oldTile?.dataset.cardIndex,
    focusClass = oldFocus?.className;
  const review = document.querySelector(".review-workspace"),
    scrollTop = review?.scrollTop;
  window.WorkbenchUI?.hidePreview();
  window.WorkbenchUI?.prepare(cards);
  window.__cards__ = cards; // exposed for debugging / testing
  closeThumbPicker?.(); // its button is about to be replaced
  const grid = $("card-grid");
  clearGridPreviews();
  grid.innerHTML = "";
  window.CustomCardsUI?.clearDetached();

  const visible = window.WorkbenchUI ? WorkbenchUI.filter(cards) : cards;
  const grouped = window.WorkbenchUI
    ? WorkbenchUI.groups(visible)
    : [{ key: "main", cards: visible }];
  for (const group of grouped) {
    const groupGrid = document.createElement("div");
    groupGrid.className = "card-group-grid";
    const label = document.createElement("div");
    label.className = "section-label";
    label.textContent = t("workspace.category." + group.key);
    const n = document.createElement("small");
    n.textContent = group.cards.reduce((sum, c) => sum + c.qty, 0);
    label.append(n);
    groupGrid.append(label);
    for (const card of group.cards) groupGrid.append(makeTile(card));
    grid.append(groupGrid);
  }
  if (!$("card-search")?.value) {
    if (!SessionUI.activeDeck()?.isCustom) grid.append(makeAddTile());
    const extra = document.createElement("details");
    extra.className = "manual-token-add";
    const summary = document.createElement("summary");
    summary.textContent = t("workspace.manualTokens");
    extra.append(summary, makeAddTile(true));
    grid.append(extra);
  }
  window.WorkbenchUI?.filters(cards);
  $("deck-name").textContent = deckTitle;
  if (notify) window.SessionUI?.changed();
  updateDeckStats();
  $("deck-section").classList.toggle(
    "hidden",
    cards.length === 0 && !emptyDeck,
  );
  if (review && scrollTop != null) review.scrollTop = scrollTop;
  if (
    focusIndex != null &&
    typeof focusClass === "string" &&
    ["qty-btn", "qty-display", "remove-btn"].includes(focusClass)
  ) {
    const target = grid.querySelector(
      `[data-card-index="${focusIndex}"] .${focusClass}`,
    );
    target?.focus({ preventScroll: true });
  }
}

// Counters that follow quantities and PDF inclusion, without rebuilding tiles.
function refreshGridCounts() {
  window.WorkbenchUI?.prepare(cards);
  for (const group of $("card-grid").querySelectorAll(".card-group-grid")) {
    let total = 0;
    for (const tile of group.querySelectorAll(".card-tile")) {
      const card = cards[Number(tile.dataset.cardIndex)];
      if (!card) continue;
      total += card.qty;
      tile.classList.toggle(
        "is-print-excluded",
        window.WorkbenchUI ? !WorkbenchUI.isPrinted(card) : false,
      );
    }
    const count = group.querySelector(".section-label small");
    if (count) count.textContent = total;
  }
  window.WorkbenchUI?.filters(cards);
  window.SessionUI?.changed();
}

// Cards / proxies / pages counters (pages named after the paper format). With the card backs option, every
// card is one proxy (a double-faced card gets its other face on the back)
// and each page of cards is followed by its page of backs.
function updateDeckStats() {
  window.SessionUI?.updateStats();
}

function updateBadge(badgeEl, card) {
  const badge = BADGES[card.status];
  badgeEl.className = `badge ${badge.cls}`;
  badgeEl.textContent = badge.label;
  badgeEl.title = t(badge.titleKey);
  if (printTranslatable(card)) {
    badgeEl.classList.add("badge-click");
    badgeEl.title = card.forceEnglish
      ? t("badge.translate")
      : t("badge.keepenglish", { title: t(badge.titleKey) });
  }
}

// Double-click on a translated card: edit its overlay texts in a dialog,
// then repaint the faces with the edited content.
async function openEditDialog(card, img, tile) {
  if (!printNeedsOverlay(card) || !card.overlayTexts) return false;
  const engFaces = card.english.card_faces?.length
    ? card.english.card_faces
    : [card.english];
  const wrap = $("edit-fields");
  wrap.innerHTML = "";
  const fields = card.overlayTexts.map((face, i) => {
    const engFace = engFaces[i] || card.english;
    // Offer only the fields the overlay actually paints on this face
    if (!overlayableFace(engFace)) return null; // dungeon map: nothing painted
    const isHelper = /^Card\b/.test(engFace.type_line || "");
    const geom = HELPER_GEOM[engFace.name];
    const showName = true;
    const showType = !isHelper; // helper panels have no type line
    const showText = isHelper
      ? !!(geom?.box && engFace.oracle_text)
      : !!(face.text || engFace.oracle_text); // e.g. no text field on vanilla tokens
    if (!showName && !showType && !showText) return null;

    const fs = document.createElement("fieldset");
    if (card.overlayTexts.length > 1) {
      const lg = document.createElement("legend");
      lg.textContent = engFace.name || t("edit.face", { n: i + 1 });
      fs.appendChild(lg);
    }
    const mkField = (label, value, isArea) => {
      const lab = document.createElement("label");
      lab.textContent = label;
      const el = document.createElement(isArea ? "textarea" : "input");
      if (isArea) el.rows = 4;
      else el.type = "text";
      el.value = value || "";
      lab.appendChild(el);
      fs.appendChild(lab);
      return el;
    };
    const name = showName ? mkField(t("edit.name"), face.name, false) : null;
    const type = showType ? mkField(t("edit.type"), face.type, false) : null;
    const text = showText ? mkField(t("edit.text"), face.text, true) : null;
    wrap.appendChild(fs);
    return { name, type, text };
  });
  if (fields.every((f) => !f)) return false;

  const dlg = $("edit-dialog");
  const saved = await new Promise((resolve) => {
    dlg.addEventListener("close", () => resolve(dlg.returnValue === "save"), {
      once: true,
    });
    dlg.showModal();
  });
  if (!saved) return false;

  card.overlayTexts = card.overlayTexts.map((face, i) => {
    const f = fields[i];
    if (!f) return face;
    return {
      ...face,
      name: f.name ? f.name.value.trim() || null : face.name,
      type: f.type ? f.type.value.trim() || null : face.type,
      text: f.text ? f.text.value.trim() || null : face.text,
    };
  });
  img.style.opacity = "0.4";
  try {
    card.faces = await buildFaces(card);
    setCardPreview(img, card, 0);
    const n0 = card.overlayTexts[0]?.name,
      n1 = card.overlayTexts[1]?.name;
    card.printedName = n0 && n1 ? `${n0} // ${n1}` : n0 || card.printedName;
    const nameDiv = tile.querySelector(".card-name");
    if (nameDiv) nameDiv.textContent = card.printedName;
  } catch (e) {
    console.error(e);
    setStatus(
      t("status.updatefail", { name: card.name, msg: e.message }),
      null,
      true,
    );
  }
  img.style.opacity = "";
  window.SessionUI?.changed();
  return true;
}

/* ------------------------------------------------------------
 * Thumbnail picker: a panel dropping down under its button, listing
 * card images to choose from (printings of a card, or the tokens
 * matching a name)
 * ---------------------------------------------------------- */

// Use the normal scan (488 × 680) for readable picker images, front face for DFCs.
const thumbUrl = (p) =>
  p.image_uris?.normal ||
  p.card_faces?.[0]?.image_uris?.normal ||
  p.image_uris?.large ||
  p.card_faces?.[0]?.image_uris?.large ||
  p.image_uris?.small ||
  p.card_faces?.[0]?.image_uris?.small ||
  "";

function createPickerImageLoader(root) {
  const states = new Map(),
    queue = new Set();
  let active = 0,
    disposed = false,
    frame = 0;
  const clearSource = (state) => {
    state.img.classList?.remove("is-loaded", "is-failed");
    state.img.removeAttribute("src");
    if (state.objectURL) URL.revokeObjectURL(state.objectURL);
    state.objectURL = null;
  };
  const visible = (state, near) => {
    if (near && !state.near) state.failed = false;
    state.near = near;
    if (near) queue.add(state);
    else {
      queue.delete(state);
      state.controller?.abort();
      clearSource(state);
    }
  };
  function pump() {
    if (disposed) return;
    while (active < 4 && queue.size) {
      const state = queue.values().next().value;
      queue.delete(state);
      if (
        !state.near ||
        state.controller ||
        state.objectURL ||
        state.failed ||
        !states.has(state.img)
      )
        continue;
      const controller = new AbortController();
      state.controller = controller;
      active++;
      (async () => {
        try {
          const response = await fetch(state.url, {
            signal: controller.signal,
          });
          if (!response.ok) throw new Error(`Preview HTTP ${response.status}`);
          const blob = await response.blob();
          if (
            controller.signal.aborted ||
            !state.near ||
            disposed ||
            !states.has(state.img)
          )
            return;
          state.objectURL = URL.createObjectURL(blob);
          state.img.classList?.remove("is-loaded", "is-failed");
          state.img.src = state.objectURL;
          await state.img.decode();
        } catch (error) {
          state.failed =
            error.name !== "AbortError" && !controller.signal.aborted;
        } finally {
          state.controller = null;
          active--;
          if (
            state.failed ||
            controller.signal.aborted ||
            !state.near ||
            disposed ||
            !states.has(state.img)
          )
            clearSource(state);
          if (
            !state.failed &&
            state.near &&
            !state.objectURL &&
            !disposed &&
            states.has(state.img)
          )
            queue.add(state);
          pump();
        }
      })();
    }
  }
  const observer =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              const state = states.get(entry.target);
              if (state) visible(state, entry.isIntersecting);
            }
            pump();
          },
          { root, rootMargin: "160px 0px" },
        )
      : null;
  const scan = () => {
    frame = 0;
    if (disposed) return;
    const bounds = root.getBoundingClientRect();
    const entries = [...states.values()].map((state) => ({
      state,
      rect: state.img.getBoundingClientRect(),
    }));
    for (const { state, rect } of entries)
      visible(
        state,
        rect.bottom >= bounds.top - 160 && rect.top <= bounds.bottom + 160,
      );
    pump();
  };
  const schedule = () => {
    if (!frame && !disposed) frame = requestAnimationFrame(scan);
  };
  const onFocus = (event) => {
    const img = event.target
      .closest?.(".thumb-art-group")
      ?.querySelector("img");
    const state = states.get(img);
    if (state) {
      visible(state, true);
      pump();
    }
  };
  root.addEventListener("focusin", onFocus);
  if (!observer) {
    root.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
  }
  const reset = () => {
    observer?.disconnect();
    for (const state of states.values()) {
      state.controller?.abort();
      clearSource(state);
    }
    states.clear();
    queue.clear();
  };
  return {
    watch(img, url) {
      if (!url || disposed) return;
      img.loading = "eager"; // Explicit viewport gating replaces browser prefetch heuristics.
      img.decoding = "async";
      states.set(img, {
        img,
        url,
        near: false,
        failed: false,
        objectURL: null,
        controller: null,
      });
      if (observer) observer.observe(img);
      else schedule();
    },
    reset,
    destroy() {
      disposed = true;
      reset();
      if (frame) cancelAnimationFrame(frame);
      root.removeEventListener("focusin", onFocus);
      if (!observer) {
        root.removeEventListener("scroll", schedule);
        window.removeEventListener("resize", schedule);
      }
    },
  };
}

let closeThumbPicker = null; // closes the open panel, if any
let thumbPickerAnchor = null; // the button that opened it

// items: [{ thumb, lines: [caption lines], title, flagged, badge }], where
// badge is the status badge picking it would give (a BADGES key, or a
// promise of one, shown as "…" meanwhile). Resolves with the chosen index,
// or null when dismissed (Escape, click outside, ✕).
function printingStyleText(print) {
  const frameKeys = {
    2015: "modern",
    2003: "classic",
    1993: "retro",
    1997: "retro",
    future: "future",
  };
  const labels = [t("picker.style." + (frameKeys[print.frame] || "other"))];
  const effectKeys = {
    showcase: "showcase",
    extendedart: "extended",
    inverted: "inverted",
    etched: "etched",
    shatteredglass: "shattered",
  };
  for (const effect of print.frame_effects || []) {
    if (effectKeys[effect])
      labels.push(t("picker.style." + effectKeys[effect]));
  }
  if (print.full_art) labels.push(t("picker.style.fullArt"));
  if (print.textless) labels.push(t("picker.style.textless"));
  if (print.border_color === "borderless")
    labels.push(t("picker.style.borderless"));
  else if (print.border_color && print.border_color !== "black")
    labels.push(t("picker.style.border", { color: print.border_color }));
  const watermark =
    print.watermark ||
    print.card_faces?.find((face) => face.watermark)?.watermark;
  if (watermark)
    labels.push(
      t("picker.style.watermark", {
        name: watermark.charAt(0).toUpperCase() + watermark.slice(1),
      }),
    );
  if (print.security_stamp === "triangle") labels.push("Universes Beyond");
  if (print.flavor_name) labels.push(print.flavor_name);
  if (print.lang && print.lang !== "en") labels.push(print.lang.toUpperCase());
  return labels.join(" · ");
}

function openThumbPicker(
  anchor,
  items,
  { selected = -1, heading = "", artGroups = null, cardName = "" } = {},
) {
  // Clicking the button of the open panel again just closes it
  const toggledOff = thumbPickerAnchor === anchor;
  closeThumbPicker?.();
  if (toggledOff) return Promise.resolve(null);
  thumbPickerAnchor = anchor;
  return new Promise((resolve) => {
    const panel = document.createElement("div");
    panel.className = "thumb-picker";
    panel.classList.toggle("thumb-printing-picker", !!artGroups);
    panel.setAttribute("role", artGroups ? "dialog" : "listbox");
    panel.setAttribute("aria-label", heading);

    const head = document.createElement("div");
    head.className = "thumb-picker-head";
    const title = document.createElement("span");
    title.className = "thumb-heading";
    title.textContent = heading;
    const titleGroup = document.createElement("div");
    titleGroup.className = "thumb-picker-title";
    const back = document.createElement("button");
    back.type = "button";
    back.className = "thumb-back";
    back.hidden = true;
    back.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>';
    const backText = document.createElement("span");
    backText.textContent = t("picker.artBack");
    back.append(backText);
    titleGroup.append(back, title);
    const close = document.createElement("button");
    close.type = "button";
    close.className = "dialog-close";
    close.textContent = "✕";
    close.title = t("dlg.close");
    close.setAttribute("aria-label", t("dlg.close"));
    const search = document.createElement("input");
    search.type = "search";
    search.className = "thumb-search";
    search.placeholder = t("workbench.versionSearch");
    search.setAttribute("aria-label", t("workbench.versionSearch"));
    const pathSteps = [];
    if (artGroups) {
      const name = document.createElement("strong");
      name.className = "thumb-card-name";
      name.textContent = cardName || t("picker.chooseVersion");
      const path = document.createElement("div");
      path.className = "thumb-path";
      path.setAttribute("aria-label", t("picker.navigation"));
      for (const key of ["artStep", "styleStep", "editionStep"]) {
        const step = document.createElement("span");
        step.textContent = t("picker." + key);
        path.append(step);
        pathSteps.push(step);
      }
      head.append(name, close, path, titleGroup, search);
    } else head.append(titleGroup, close, search);

    const list = document.createElement("div");
    list.className = "thumb-picker-list";
    const imageLoader = createPickerImageLoader(list);
    const searchText = items.map((item) =>
      ProxyCore.normalize(
        (item.title || "") + " " + (item.lines || []).join(" "),
      ),
    );
    let buttons = [];
    let activeGroup = null;
    let activeFrame = null;
    let artworkScroll = 0;
    let frameScroll = 0;
    let artworkCount = 30,
      frameCount = 30,
      rendered = 0,
      rows = [],
      closed = false;
    let appendBatch = () => {};
    const sentinel = document.createElement("div");
    sentinel.className = "thumb-more";
    sentinel.setAttribute("aria-hidden", "true");
    const maybeAppend = () => {
      if (closed || sentinel.hidden || !sentinel.isConnected) return;
      if (
        sentinel.getBoundingClientRect().top <=
        list.getBoundingClientRect().bottom + 240
      )
        appendBatch();
    };
    const moreObserver =
      typeof IntersectionObserver === "function"
        ? new IntersectionObserver(
            (entries) => {
              if (entries.some((entry) => entry.isIntersecting)) maybeAppend();
            },
            { root: list, rootMargin: "240px 0px" },
          )
        : null;
    if (!moreObserver)
      list.addEventListener("scroll", maybeAppend, { passive: true });
    const groups = [
      ...(artGroups || items.map((_, i) => ({ indices: [i] }))),
    ].sort(
      (a, b) =>
        Number(b.indices.includes(selected)) -
        Number(a.indices.includes(selected)),
    );
    const paint = ({ minimum = 30, reveal = [] } = {}) => {
      const q = ProxyCore.normalize(search.value);
      title.textContent = activeFrame
        ? t("picker.sameStyle", { n: activeFrame.indices.length })
        : activeGroup
          ? t(
              activeGroup.frames.length === 1
                ? "picker.singleFrame"
                : "picker.frames",
              {
                n: activeGroup.frames.length,
                editions: activeGroup.indices.length,
              },
            )
          : heading;
      back.hidden = !activeGroup;
      backText.textContent = t(
        activeFrame && activeGroup.frames.length > 1
          ? "picker.frameBack"
          : "picker.artBack",
      );
      const stepIndex = activeFrame ? 2 : activeGroup ? 1 : 0;
      pathSteps.forEach((step, index) => {
        if (index === stepIndex) step.setAttribute("aria-current", "step");
        else step.removeAttribute("aria-current");
      });
      panel.setAttribute(
        "aria-label",
        [cardName, pathSteps[stepIndex]?.textContent, title.textContent]
          .filter(Boolean)
          .join(" · "),
      );
      buttons = [];
      imageLoader.reset();
      moreObserver?.disconnect();
      list.replaceChildren();
      const visible = activeFrame
        ? activeFrame.indices.map((i) => ({ indices: [i] }))
        : activeGroup
          ? activeGroup.frames
          : groups;
      rows = [];
      for (const group of visible) {
        const indices = group.indices.filter((i) => searchText[i].includes(q));
        if (!indices.length) continue;
        rows.push({ group, indices });
      }
      rendered = 0;
      list.append(sentinel);
      appendBatch = (limit = rendered + 30) => {
        if (closed) return;
        const end = Math.min(limit, rows.length),
          fragment = document.createDocumentFragment();
        for (const { group, indices } of rows.slice(rendered, end)) {
          const i = indices[0],
            item = items[i];
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "thumb-item";
          btn.setAttribute("role", artGroups ? "button" : "option");
          btn.setAttribute(
            artGroups ? "aria-pressed" : "aria-selected",
            String(i === selected),
          );
          btn.dataset.printIndex = String(i);
          btn.classList.toggle("selected", i === selected);
          btn.classList.toggle("flagged", !!item.flagged);
          btn.title = item.title || "";
          const img = document.createElement("img");
          img.alt = item.title || "";
          imageLoader.watch(img, item.thumb);
          const imgBox = document.createElement("div");
          imgBox.className = "thumb-img";
          imgBox.appendChild(img);
          btn.appendChild(imgBox);
          if (artGroups && i === selected) {
            const current = document.createElement("span");
            current.className = "thumb-current";
            current.textContent = t(
              activeFrame
                ? "picker.current"
                : activeGroup
                  ? "picker.currentStyle"
                  : "picker.currentArt",
            );
            imgBox.append(current);
          }
          if (item.badge) {
            const badge = document.createElement("span");
            const show = (status) => {
              const b = BADGES[status];
              if (!b) {
                badge.remove();
                return;
              }
              badge.className = `badge thumb-badge ${b.cls}`;
              badge.textContent = b.label;
              badge.title = t(b.titleKey);
            };
            const status =
              typeof item.badge === "function" ? item.badge() : item.badge;
            if (typeof status === "string") {
              show(status);
            } else {
              badge.className = "badge thumb-badge badge-pending";
              badge.textContent = "…";
              status.then(show, () => badge.remove());
            }
            imgBox.appendChild(badge);
          }
          const styleView =
            artGroups && activeGroup && !activeFrame && item.styleLabel;
          if (styleView) {
            const label = document.createElement("span");
            label.className = "thumb-style-label";
            label.textContent = item.styleLabel();
            btn.append(label);
          }
          for (const line of styleView ? [] : item.lines || []) {
            if (!line) continue;
            const cap = document.createElement("span");
            cap.className = "thumb-caption";
            cap.textContent = line;
            btn.appendChild(cap);
          }
          if (item.title && !styleView) {
            const name = document.createElement("span");
            name.className = "thumb-set-name";
            name.textContent = item.title;
            btn.append(name);
          }
          const opensGroup = artGroups && !activeFrame && indices.length > 1;
          btn.addEventListener("click", () =>
            opensGroup ? showGroup(group) : done(i),
          );
          const wrapper = document.createElement("div");
          wrapper.className = "thumb-art-group";
          wrapper.append(btn);
          if (opensGroup) {
            const editions = document.createElement("button");
            editions.type = "button";
            editions.className = "thumb-art-open";
            const opensStyles = !activeGroup && group.frames.length > 1;
            editions.textContent = t(
              opensStyles ? "picker.viewStyles" : "picker.viewEditions",
              {
                n: opensStyles ? group.frames.length : indices.length,
              },
            );
            btn.setAttribute(
              "aria-label",
              [styleView ? item.styleLabel() : item.title, editions.textContent]
                .filter(Boolean)
                .join(" · "),
            );
            editions.insertAdjacentHTML(
              "beforeend",
              '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
            );
            editions.addEventListener("click", () => showGroup(group));
            wrapper.prepend(editions);
          } else if (artGroups && !activeFrame) {
            const editionCount = document.createElement("span");
            editionCount.className = "thumb-single-edition";
            editionCount.textContent = t("picker.selectEdition");
            wrapper.prepend(editionCount);
          }
          fragment.appendChild(wrapper);
          buttons.push(btn);
        }
        list.insertBefore(fragment, sentinel);
        rendered = end;
        sentinel.hidden = rendered >= rows.length;
      };
      const revealSet = new Set(reveal);
      const revealAt = rows.findIndex((row) =>
        row.indices.some((i) => revealSet.has(i)),
      );
      appendBatch(Math.max(minimum, revealAt + 1));
      if (!sentinel.hidden) moreObserver?.observe(sentinel);
      if (!buttons.length) {
        const empty = document.createElement("p");
        empty.className = "thumb-empty";
        empty.textContent = t("picker.noEditions");
        list.append(empty);
      }
    };
    function showGroup(group) {
      if (activeGroup) {
        frameScroll = list.scrollTop;
        frameCount = rendered;
        activeFrame = group;
      } else {
        artworkScroll = list.scrollTop;
        artworkCount = rendered;
        activeGroup = group;
        if (group.frames.length === 1) activeFrame = group.frames[0];
      }
      paint();
      list.scrollTop = 0;
      place();
      (
        buttons.find((btn) => Number(btn.dataset.printIndex) === selected) ||
        buttons[0]
      )?.focus({ preventScroll: true });
    }
    back.addEventListener("click", () => {
      const returnToFrames = activeFrame && activeGroup.frames.length > 1;
      const previous = returnToFrames ? activeFrame : activeGroup;
      const scroll = returnToFrames ? frameScroll : artworkScroll;
      activeFrame = null;
      if (!returnToFrames) activeGroup = null;
      paint({
        minimum: returnToFrames ? frameCount : artworkCount,
        reveal: previous?.indices || [],
      });
      list.scrollTop = scroll;
      place();
      const target = buttons.find((btn) =>
        previous?.indices.includes(Number(btn.dataset.printIndex)),
      );
      target?.focus({ preventScroll: true });
      if (target) {
        const tile = target.getBoundingClientRect(),
          area = list.getBoundingClientRect();
        if (tile.top < area.top) list.scrollTop -= area.top - tile.top;
        else if (tile.bottom > area.bottom)
          list.scrollTop += tile.bottom - area.bottom;
      }
    });
    paint();
    search.addEventListener("input", () => {
      paint();
      list.scrollTop = 0;
      requestAnimationFrame(place);
    });
    panel.append(head, list);
    document.body.appendChild(panel);

    const bounds = () => {
      const review = anchor.closest(".review-workspace"),
        r = review?.getBoundingClientRect();
      const toolbar = review
        ?.querySelector(".review-toolbar")
        ?.getBoundingClientRect();
      const bottom = Math.min(
        innerHeight - 8,
        r ? r.bottom - 8 : innerHeight - 8,
      );
      const reviewTop = Math.max(8, r ? r.top + 8 : 8);
      const top =
        toolbar && toolbar.bottom > reviewTop && toolbar.top < bottom
          ? Math.min(toolbar.bottom + 8, bottom - 140)
          : reviewTop;
      return {
        top: Math.max(reviewTop, top),
        bottom,
        left: r ? r.left + 12 : 12,
        right: r ? r.right - 12 : innerWidth - 12,
      };
    };
    let placement;
    const place = () => {
      const r = anchor.getBoundingClientRect(),
        area = bounds();
      const width = Math.min(640, area.right - area.left);
      panel.style.width = `${width}px`;
      panel.style.maxHeight = `${Math.min(620, area.bottom - area.top)}px`;
      const left = Math.max(area.left, Math.min(r.left, area.right - width));
      const height = panel.offsetHeight,
        below = r.bottom + 6,
        above = r.top - height - 6;
      const top =
        below + height <= area.bottom
          ? below
          : above >= area.top
            ? above
            : Math.max(
                area.top,
                Math.min(r.top - height / 2, area.bottom - height),
              );
      panel.style.left = `${left}px`;
      panel.style.top = `${top}px`;
      placement = { top, left, anchorTop: r.top, anchorLeft: r.left };
    };
    place();
    // A picker opened above its button must be re-placed once its height
    // is known (thumbnails load lazily but have a fixed aspect ratio).
    requestAnimationFrame(place);

    const onDocDown = (e) => {
      if (!panel.contains(e.target) && !anchor.contains(e.target)) done(null);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        done(null);
        return;
      }
      const k = buttons.indexOf(document.activeElement);
      if (k === -1) return;
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (step) {
        e.preventDefault();
        if (step > 0 && k + step >= buttons.length && rendered < rows.length)
          appendBatch();
        if (step < 0 && k === 0 && rendered < rows.length)
          appendBatch(rows.length);
        buttons[(k + step + buttons.length) % buttons.length].focus();
      }
    };
    // Follow layout changes (window resize, mobile keyboard closing…)
    const onResize = () => place();
    const onScroll = (e) => {
      if (list.contains(e.target)) return;
      if (!anchor.isConnected) {
        done(null);
        return;
      }
      if (!placement) return;
      const r = anchor.getBoundingClientRect(),
        area = bounds();
      panel.style.maxHeight = `${Math.min(620, area.bottom - area.top)}px`;
      panel.style.top = `${Math.max(area.top, Math.min(placement.top + r.top - placement.anchorTop, area.bottom - panel.offsetHeight))}px`;
      panel.style.left = `${Math.max(area.left, Math.min(placement.left + r.left - placement.anchorLeft, area.right - panel.offsetWidth))}px`;
    };
    function done(result) {
      closed = true;
      moreObserver?.disconnect();
      if (!moreObserver) list.removeEventListener("scroll", maybeAppend);
      imageLoader.destroy();
      document.removeEventListener("pointerdown", onDocDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("scroll", onScroll, true);
      window.WorkbenchUI?.hidePreview();
      panel.remove();
      closeThumbPicker = null;
      thumbPickerAnchor = null;
      if (result === null) anchor.focus?.({ preventScroll: true });
      resolve(result);
    }
    close.addEventListener("click", () => done(null));
    document.addEventListener("pointerdown", onDocDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onResize);
    document.addEventListener("scroll", onScroll, true);
    closeThumbPicker = () => done(null);

    const current =
      buttons.find((btn) => Number(btn.dataset.printIndex) === selected) ||
      buttons[0];
    current?.focus({ preventScroll: true });
    if (current) list.scrollTop = current.offsetTop - list.offsetTop - 12;
  });
}

function makeTile(card) {
  preferNormalCardPrints(card);
  const tile = document.createElement("div");
  tile.className = "card-tile";

  const badgeEl = document.createElement("span");
  updateBadge(badgeEl, card);
  badgeEl.addEventListener("click", async () => {
    if (!printTranslatable(card) || badgeEl.dataset.busy) return;
    badgeEl.dataset.busy = "1";
    card.forceEnglish = !card.forceEnglish;
    img.style.opacity = "0.4";
    try {
      card.faces = await buildFaces(card);
      face = Math.min(face, card.faces.length - 1); // keep the viewed side
      setCardPreview(img, card, face);
      card.status = computeStatus(card);
      updateBadge(badgeEl, card);
    } catch (e) {
      console.error(e);
      setStatus(
        t("status.updatefail", { name: card.name, msg: e.message }),
        null,
        true,
      );
    }
    img.style.opacity = "";
    window.SessionUI?.changed();
    delete badgeEl.dataset.busy;
  });

  tile.classList.toggle("wide", !!card.rotated);

  // HD badge (top left): shown when the selected print only has a
  // low-resolution scan, which the app upscales and sharpens by default —
  // clicking toggles back to the original image.
  const resEl = document.createElement("span");
  resEl.className = "badge badge-res badge-click";
  const updateResBadge = () => {
    resEl.classList.toggle("hidden", !card.lowResScan);
    if (!card.lowResScan) return;
    if (card.useOriginalImage) {
      resEl.textContent = "LR";
      resEl.title = t("badge.lr");
    } else {
      resEl.textContent = "HD";
      resEl.title = t("badge.hd");
    }
  };
  updateResBadge();
  resEl.addEventListener("click", async () => {
    if (resEl.dataset.busy) return;
    resEl.dataset.busy = "1";
    card.useOriginalImage = !card.useOriginalImage;
    img.style.opacity = "0.4";
    try {
      card.faces = await buildFaces(card);
      // Keep the side the user is looking at — toggling resolution must not
      // flip a double-faced card back to its front.
      face = Math.min(face, card.faces.length - 1);
      setCardPreview(img, card, face);
    } catch (e) {
      console.error(e);
      setStatus(
        t("status.updatefail", { name: card.name, msg: e.message }),
        null,
        true,
      );
    }
    updateResBadge();
    img.style.opacity = "";
    window.SessionUI?.changed();
    delete resEl.dataset.busy;
  });

  const imgWrap = document.createElement("div");
  imgWrap.className = "img-wrap";
  // Right-side control stack, top to bottom: version/status badge, HD badge,
  // then (for double-faced cards) the flip button last. A hidden HD badge
  // collapses out, so the flip button moves up to fill its slot.
  const badges = document.createElement("div");
  badges.className = "card-badges";
  badges.appendChild(badgeEl);
  badges.appendChild(resEl);
  imgWrap.appendChild(badges);
  const img = document.createElement("img");
  setCardPreview(img, card, 0);
  img.alt = card.name;
  img.loading = "lazy";
  img.decoding = "async";
  watchCardPreview(img, tile);
  imgWrap.appendChild(img);

  // The repainted (parchment) areas are clickable to edit the translation:
  // pointer cursor when hovering one, click opens the dialog.
  let face = 0; // face currently displayed (flip button below)
  const hitRegion = (e) => {
    if (!printNeedsOverlay(card)) return false;
    const r = img.getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width;
    const fy = (e.clientY - r.top) / r.height;
    return (card.editRegions?.[face] || []).some(
      ([x0, y0, x1, y1]) => fx >= x0 && fx <= x1 && fy >= y0 && fy <= y1,
    );
  };
  img.addEventListener("mousemove", (e) => {
    const hit = hitRegion(e);
    img.style.cursor = hit ? "pointer" : "";
    img.title = hit ? t("tile.edit") : "";
  });
  img.addEventListener("click", async (e) => {
    if (hitRegion(e) && (await openEditDialog(card, img, tile))) face = 0;
  });

  // Flipping a double-sided card happens only via its icon, last in the
  // right-side control stack (below the badges).
  if (card.faces.length > 1) {
    const flipBtn = document.createElement("button");
    flipBtn.className = "flip-btn";
    flipBtn.title = t("tile.flip");
    flipBtn.innerHTML =
      '<svg viewBox="0 0 24 24"><path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/></svg>';
    flipBtn.addEventListener("click", () => {
      face = (face + 1) % card.faces.length;
      setCardPreview(img, card, face);
    });
    badges.appendChild(flipBtn);
  }
  tile.appendChild(imgWrap);

  if (card.prints.length > 1 || card.catalogPartial) {
    // Version picker: a button showing the current printing, which opens a
    // panel with the thumbnails of every available printing.
    const sel = document.createElement("button");
    sel.type = "button";
    sel.className = "print-select";
    sel.title = t("tile.printing");
    sel.setAttribute("aria-haspopup", "dialog");
    const langTag = (p) =>
      card.lang !== "en" ? `${p.lang.toUpperCase()} · ` : "";
    const year = (p) => (p.released_at || "").slice(0, 4);
    const refreshLabel = () => {
      const p = card.prints[card.printIndex];
      sel.textContent =
        `${langTag(p)}${p.set.toUpperCase()} #${p.collector_number} · ${p.set_name}` +
        (year(p) ? ` (${year(p)})` : "");
    };
    refreshLabel();
    sel.addEventListener("click", async () => {
      if (card.catalogPartial) {
        sel.disabled = true;
        sel.classList.add("is-loading");
        try {
          await completePrintCatalog(card);
          window.SessionUI?.changed();
        } catch (e) {
          // The newest printings stay available if the rest fails to load.
          console.error(e);
        } finally {
          sel.disabled = false;
          sel.classList.remove("is-loading");
        }
      }
      // Printings already used by another copy of the same card (a distinct
      // entry in the grid) are flagged: picking one merges the two copies.
      const sib = new Set();
      for (const c of cards) {
        if (c !== card && c.english.oracle_id === card.english.oracle_id) {
          sib.add(printKey(c.prints[c.printIndex]));
        }
      }
      const items = card.prints.map((p) => {
        const dup = sib.has(printKey(p));
        return {
          thumb: thumbUrl(p),
          preview: faceImageUrls(p)[0],
          styleLabel: () => printingStyleText(p),
          lines: [
            `${langTag(p)}${p.set.toUpperCase()} #${p.collector_number}`,
            year(p),
          ],
          title: `${langTag(p)}${p.set_name}${year(p) ? ` (${year(p)})` : ""}${dup ? t("tile.merge") : ""}`,
          flagged: dup,
          badge: () => predictStatus(card, p),
        };
      });
      const artGroups = ProxyCore.groupPrintingsByArt(
        card.prints,
        card.printIndex,
      );
      for (const group of artGroups)
        group.frames = ProxyCore.groupPrintingsByFrame(
          card.prints,
          group.indices,
        );
      const chosen = await openThumbPicker(sel, items, {
        selected: card.printIndex,
        cardName: card.name,
        artGroups,
        heading: t(
          artGroups.length === 1 ? "picker.singleArtwork" : "picker.artworks",
          {
            arts: artGroups.length,
            n: items.length,
          },
        ),
      });
      if (chosen === null || chosen === card.printIndex) return;
      // Picking a printing another copy already uses merges the two entries:
      // drop this one and add its quantity to that copy.
      const twin = cards.find(
        (c) =>
          c !== card &&
          c.english.oracle_id === card.english.oracle_id &&
          printKey(c.prints[c.printIndex]) === printKey(card.prints[chosen]),
      );
      if (twin) {
        twin.qty += card.qty;
        cards = cards.filter((c) => c !== card);
        renderGrid();
        return;
      }
      sel.disabled = true;
      img.style.opacity = "0.4";
      try {
        const draft = { ...card, printIndex: chosen };
        draft.faces = await buildFaces(draft);
        draft.status = computeStatus(draft);
        Object.assign(card, draft);
        refreshLabel();
        face = Math.min(face, card.faces.length - 1); // keep the viewed side
        setCardPreview(img, card, face);
        card.status = computeStatus(card);
        updateBadge(badgeEl, card);
        updateResBadge(); // the new print may (not) be a low-res scan
      } catch (e) {
        console.error(e);
        setStatus(
          t("status.printfail", { name: card.name, msg: e.message }),
          null,
          true,
        );
      }
      img.style.opacity = "";
      window.SessionUI?.changed();
      sel.disabled = false;
    });
    tile.appendChild(sel);
  } else {
    // A single printing still shows where it comes from, and keeps every
    // tile's controls on the same line.
    const p = card.prints[card.printIndex];
    const only = document.createElement("span");
    only.className = "print-static";
    if (p)
      only.textContent =
        `${p.set.toUpperCase()} #${p.collector_number} · ${p.set_name}` +
        ((p.released_at || "").slice(0, 4)
          ? ` (${p.released_at.slice(0, 4)})`
          : "");
    tile.appendChild(only);
  }

  const nameEl = document.createElement("div");
  nameEl.className = "card-name";
  nameEl.textContent = card.printedName;
  nameEl.title = card.name;
  tile.appendChild(nameEl);

  const controls = document.createElement("div");
  controls.className = "card-controls";

  const minus = document.createElement("button");
  minus.className = "qty-btn";
  minus.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>';
  minus.title = t("tile.less");
  minus.disabled = card.qty <= 1;
  // A quantity edit touches only this tile and the counters; rebuilding the
  // whole grid for it was the slowest interaction on modest machines.
  const quantityChanged = () => {
    qty.value = card.qty;
    minus.disabled = card.qty <= 1;
    plus.disabled = card.qty >= 10000;
    refreshGridCounts();
  };
  minus.addEventListener("click", () => {
    if (card.qty > 1) {
      card.qty--;
      quantityChanged();
    }
  });

  const qty = document.createElement("input");
  qty.type = "number";
  qty.min = "1";
  qty.max = "10000";
  qty.step = "1";
  qty.className = "qty-display";
  qty.value = card.qty;
  qty.setAttribute("aria-label", t("workspace.quantity", { name: card.name }));
  qty.addEventListener("change", () => {
    const value = Number(qty.value);
    if (!Number.isSafeInteger(value) || value < 1 || value > 10000) {
      qty.value = card.qty;
      return;
    }
    card.qty = value;
    quantityChanged();
  });

  const plus = document.createElement("button");
  plus.className = "qty-btn";
  plus.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5v14"/></svg>';
  plus.title = t("tile.more");
  plus.disabled = card.qty >= 10000;
  plus.addEventListener("click", () => {
    if (card.qty >= 10000) return;
    card.qty++;
    quantityChanged();
  });

  const remove = document.createElement("button");
  remove.className = "remove-btn";
  remove.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  remove.title = t("tile.remove");
  remove.addEventListener("click", () => {
    cards = cards.filter((c) => c !== card);
    // Removing a card may orphan tokens only that card produced
    if (card.section !== "tokens") pruneOrphanTokens();
    renderGrid();
  });

  controls.append(minus, qty, plus, remove);
  tile.appendChild(controls);
  window.WorkbenchUI?.decorateTile(tile, card);
  return tile;
}

/* ------------------------------------------------------------
 * "+" tiles: add an extra card — or, in the token category, a
 * token / emblem / game aid — by name (Scryfall autocomplete)
 * ---------------------------------------------------------- */

let autocompleteTimer = null;

// Scryfall filter for what the token "+" tile can add: tokens and game-aid
// helpers (is:token covers both, e.g. The Monarch), emblems and dungeons.
const TOKEN_QUERY = "(is:token or t:emblem or t:dungeon)";

// Distinct token names containing `q`, for the token tile's autocomplete
async function tokenNameSuggestions(q, { signal } = {}) {
  const query = `${TOKEN_QUERY} name:"${q.replace(/"/g, "")}"`;
  const resp = await fetch(
    `${SCRYFALL}/cards/search?q=${encodeURIComponent(query)}&unique=cards&order=name`,
    { signal },
  );
  if (resp.status === 404) return [];
  if (!resp.ok) throw Error(`Scryfall HTTP ${resp.status}`);
  return [...new Set(((await resp.json()).data || []).map((c) => c.name))];
}

// Names can also be typed in the chosen card language. Localized names
// offered as suggestions are remembered with their English name, so picking
// one resolves to exactly that card.
const localizedNames = new Map(); // "lang|lowercased name" -> English name
const localizedKey = (lang, name) => `${lang}|${name.trim().toLowerCase()}`;
const capitalize = (w) => w.charAt(0).toUpperCase() + w.slice(1);

function printedNameOf(c) {
  const faces = (c.card_faces || []).map((f) => f.printed_name).filter(Boolean);
  return faces.length > 1
    ? faces.join(" // ")
    : c.printed_name || faces[0] || null;
}

// Localized suggestions for `q`: [{ name, english }]. Cards are matched on
// the names printed in `lang` (Scryfall searches printed names when a
// language is given). Tokens are hardly ever printed in another language,
// so for them the app's own vocabulary is searched too: the creature-type
// words naming most tokens ("Soldat" → Soldier) and the game-aid names.
async function localizedSuggestions(q, lang, forToken = false) {
  if (lang === "en") return [];
  const ql = q.toLowerCase();
  const out = [];
  if (forToken) {
    for (const [en, loc] of Object.entries(SUBTYPE_DICT[lang] || {})) {
      if (loc.toLowerCase().includes(ql))
        out.push({ name: capitalize(loc), english: capitalize(en) });
    }
    for (const [en, names] of Object.entries(HELPER_NAMES)) {
      if (names[lang]?.toLowerCase().includes(ql))
        out.push({ name: names[lang], english: en });
    }
  }
  const query =
    `${forToken ? TOKEN_QUERY : ""} name:"${q.replace(/"/g, "")}" lang:${lang}`.trim();
  const resp = await fetch(
    `${SCRYFALL}/cards/search?q=${encodeURIComponent(query)}` +
      `&unique=cards&include_multilingual=true`,
  );
  if (resp.ok) {
    for (const c of (await resp.json()).data || []) {
      const name = printedNameOf(c);
      if (name) out.push({ name, english: c.name });
    }
  }
  // Names starting with what was typed first
  out.sort(
    (a, b) =>
      Number(!a.name.toLowerCase().startsWith(ql)) -
      Number(!b.name.toLowerCase().startsWith(ql)),
  );
  for (const sug of out)
    localizedNames.set(localizedKey(lang, sug.name), sug.english);
  return out;
}

// English name for a name typed in the card language, when known
const englishNameOf = (name, lang) =>
  localizedNames.get(localizedKey(lang, name)) || null;

// The English card object for a card found through one of its localized
// printings (Scryfall's fuzzy search also matches printed names, and then
// returns that printing).
async function toEnglishCard(card) {
  if (!card || card.lang === "en") return card;
  const resp = await fetchRetry(
    `${SCRYFALL}/cards/named?exact=${encodeURIComponent(card.name)}`,
  );
  return resp.ok ? resp.json() : card;
}

function makeAddTile(forToken = false) {
  const tile = document.createElement("section");
  tile.className = "inline-card-adder";
  const heading = document.createElement("h3");
  heading.textContent = t(
    forToken ? "workbench.addToken" : "workbench.addToDeck",
  );
  const form = document.createElement("form");
  form.className = "custom-card-form";
  const label = document.createElement("label");
  label.className = "custom-search-label";
  const text = document.createElement("span");
  text.textContent = t("workbench.cardName");
  const input = document.createElement("input");
  input.type = "text";
  input.required = true;
  input.autocomplete = "off";
  input.placeholder = t("workbench.typeCardName");
  label.append(text, input);
  const qtyLabel = document.createElement("label");
  qtyLabel.className = "custom-qty-label";
  const qtyText = document.createElement("span");
  qtyText.textContent = t("workbench.quantity");
  const qty = document.createElement("input");
  qty.type = "number";
  qty.min = "1";
  qty.max = "10000";
  qty.value = "1";
  qty.required = true;
  qtyLabel.append(qtyText, qty);
  const add = document.createElement("button");
  add.type = "submit";
  add.className = "primary";
  add.textContent = t("add.btn");
  form.append(label, qtyLabel, add);
  const state = document.createElement("p");
  state.className = "field-hint";
  state.setAttribute("role", "status");
  tile.append(heading, form, state);
  let binding;
  queueMicrotask(() => {
    if (input.isConnected)
      binding = window.CustomCardsUI?.bindSearch(input, { state, forToken });
  });
  input.addEventListener("cardchosen", () => qty.focus());
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = input.value.trim(),
      n = Number(qty.value);
    if (!name || !Number.isSafeInteger(n) || n < 1 || n > 10000) return;
    binding?.close();
    add.disabled = true;
    state.textContent = t("workbench.addingCard");
    try {
      await SessionUI.run(() =>
        forToken ? addTokenByName(name, n, add) : addCustomCard(name, n),
      );
    } catch (error) {
      state.textContent = error.message;
    } finally {
      add.disabled = false;
    }
  });
  return tile;
}

// Tokens matching a name, one per distinct token (oracle_id): the exact name
// first ("Soldier" alone has a dozen variants), else any name containing it.
// Several matches open a thumbnail picker anchored on `anchor`. Returns
// false if the picker was dismissed.
async function addTokenByName(name, qty, anchor) {
  setStatus(t("status.adding", { name }), null);
  const lang = currentLang;
  const search = async (q) => {
    const resp = await fetchRetry(
      `${SCRYFALL}/cards/search?q=${encodeURIComponent(`${TOKEN_QUERY} ${q}`)}` +
        `&unique=cards&order=name`,
    );
    return resp.ok ? ((await resp.json()).data || []).filter(hasGoodImage) : [];
  };
  // A name typed in the card language goes through its English name
  const clean = (englishNameOf(name, lang) || name).replace(/"/g, "");
  let matches = [];
  for (const q of [`!"${clean}"`, `name:"${clean}"`]) {
    matches = await search(q);
    if (matches.length) break;
  }
  // Else the (rare) tokens printed in that language, by their printed name
  if (!matches.length && lang !== "en") {
    const resp = await fetchRetry(
      `${SCRYFALL}/cards/search?q=` +
        encodeURIComponent(`${TOKEN_QUERY} name:"${clean}" lang:${lang}`) +
        "&unique=cards&include_multilingual=true",
    );
    const ids = resp.ok
      ? [...new Set(((await resp.json()).data || []).map((c) => c.oracle_id))]
      : [];
    if (ids.length)
      matches = await search(
        `(${ids
          .slice(0, 18)
          .map((id) => `oracleid:${id}`)
          .join(" or ")})`,
      );
  }
  if (!matches.length) throw new Error(t("err.notoken"));

  let card = matches[0];
  if (matches.length > 1) {
    hideStatus();
    const lang = currentLang;
    const locs =
      lang === "en"
        ? Promise.resolve(new Map())
        : findLocalizedBatch(
            matches.map((c) => c.oracle_id),
            lang,
          );
    const pt = (c) =>
      c.power !== undefined ? `${c.power}/${c.toughness}` : "";
    const colors = (c) =>
      (c.colors || c.card_faces?.[0]?.colors || []).join("") || "C";
    const items = matches.map((c) => ({
      thumb: thumbUrl(c),
      lines: [c.name, [pt(c), colors(c)].filter(Boolean).join(" · ")],
      title: `${c.name} — ${c.type_line}${oracleTextOf(c) ? `\n${oracleTextOf(c)}` : ""}`,
      badge: locs.then((m) => predictTokenStatus(c, lang, m.get(c.oracle_id))),
    }));
    const chosen = await openThumbPicker(anchor, items, {
      heading: t("picker.tokens", { n: matches.length }),
    });
    if (chosen === null) return false;
    card = matches[chosen];
  }
  await addCustomCard(card.name, qty, { card, section: "tokens" });
  return true;
}

// Add a card by name to the grid — or, with `card` given (pre-resolved:
// tokens cannot be found by name), that exact card in the given section.
async function addCustomCard(
  name,
  qty = 1,
  { card = null, section = "mainboard" } = {},
) {
  setStatus(t("status.adding", { name }), null);
  let englishCard = card;
  if (!englishCard) {
    // English name or name printed in the card language: Scryfall's fuzzy
    // search knows both (a suggestion picked in the list maps to its exact
    // English name). Failing that, any card whose printed name contains it.
    const known = englishNameOf(name, currentLang);
    const resp = await fetchRetry(
      known
        ? `${SCRYFALL}/cards/named?exact=${encodeURIComponent(known)}`
        : `${SCRYFALL}/cards/named?fuzzy=${encodeURIComponent(name)}`,
    );
    if (resp.ok) {
      englishCard = await resp.json();
    } else if (currentLang !== "en") {
      const q = `name:"${name.replace(/"/g, "")}" lang:${currentLang}`;
      const r = await fetchRetry(
        `${SCRYFALL}/cards/search?q=${encodeURIComponent(q)}&include_multilingual=true`,
      );
      if (r.ok) englishCard = ((await r.json()).data || [])[0] || null;
    }
    if (!englishCard) throw new Error(t("err.notfound"));
    englishCard = await toEnglishCard(englishCard);
  }
  const isToken = section === "tokens";

  const lang = currentLang;
  const existingEntries = cards.filter(
    (c) => c.english.oracle_id === englishCard.oracle_id,
  );

  const eng = (await findLocalizedBatch([englishCard.oracle_id], "en")).get(
    englishCard.oracle_id,
  );
  const normalElsewhere = new Set(
    eng?.prints.some((p) => !ProxyCore.isFoilOnly(p))
      ? [englishCard.oracle_id]
      : [],
  );
  const loc =
    lang !== "en"
      ? (
          await findLocalizedBatch([englishCard.oracle_id], lang, {
            normalElsewhere,
          })
        ).get(englishCard.oracle_id)
      : undefined;
  // A token picked from its thumbnail keeps that artwork when it has no
  // printing in the chosen language
  const prefPrint = card
    ? { set: card.set, cn: card.collector_number }
    : undefined;
  const built = await buildCardEntry(englishCard, lang, loc, eng, prefPrint);

  // Card already in the list: add a SECOND entry only if we can give it a
  // printing different from every copy already present (so the two show
  // different artworks). If no distinct version exists, just bump the first.
  if (existingEntries.length) {
    const used = new Set(
      existingEntries.map((c) => printKey(c.prints[c.printIndex])),
    );
    if (used.has(printKey(built.prints[built.printIndex]))) {
      const alt = built.prints
        .map((_, i) => i)
        .sort(
          (a, b) => printScore(built.prints[a]) - printScore(built.prints[b]),
        )
        .find((i) => !used.has(printKey(built.prints[i])));
      if (alt === undefined) {
        existingEntries[0].qty += qty;
        // A token asked for by hand stays even if its producing card goes
        if (isToken) existingEntries[0].manual = true;
        hideStatus();
        renderGrid();
        return;
      }
      built.printIndex = alt;
      built.faces = await buildFaces(built);
      built.status = computeStatus(built);
    }
  }

  if (isToken) {
    // Hand-added tokens go at the end of the token category
    cards.push({
      name: englishCard.name,
      qty,
      section,
      manual: true,
      ...built,
    });
  } else {
    // Insert before the token category so display and PDF order match
    const firstToken = cards.findIndex((c) => c.section === "tokens");
    const insertAt = firstToken === -1 ? cards.length : firstToken;
    cards.splice(insertAt, 0, {
      name: englishCard.name,
      qty,
      section,
      ...built,
    });
  }

  // If tokens are included, also add the tokens/emblems this card creates
  // (skipping any already in the grid).
  if (
    !isToken &&
    ProxyCore.effectivePrintOptions(
      SessionUI.activeDeck() || {},
      SessionUI.options(),
    ).tokens
  ) {
    const tokenEntries = await collectTokenEntries([englishCard]);
    if (tokenEntries.length) await loadEntries(tokenEntries, lang);
  }

  hideStatus();
  renderGrid();
}

/* ------------------------------------------------------------
 * PDF generation: A4 or US Letter, 3 x 3 grid, 62 x 87 or 63 x 88 mm cards
 * ---------------------------------------------------------- */

// Paper formats offered for the PDF, in mm. Both fit the grid of either card
// size (up to 189 x 264 mm), which stays centered so mirrored card backs line
// up on duplex prints.
const PAPER_FORMATS = {
  a4: { jspdf: "a4", label: "A4", w: 210, h: 297 },
  a3: { jspdf: "a3", label: "A3", w: 297, h: 420 },
  letter: { jspdf: "letter", label: "Letter", w: 215.9, h: 279.4 },
};
function paperFormat() {
  return PAPER_FORMATS[$("print-paper").value] || PAPER_FORMATS.a4;
}

// Printed card sizes, in mm: slightly under a real card so the proxy slides
// into perfect fit inner sleeves (default), or the real Magic card size.
const CARD_SIZES = {
  sleeve: { w: 62, h: 87 },
  card: { w: 63, h: 88 },
};
function cardSize() {
  return CARD_SIZES[$("print-size").value] || CARD_SIZES.sleeve;
}

// Rotate a landscape face (split card) back to portrait for printing.
async function rotateToPortrait(dataUrl) {
  const img = await loadDisplayImage(dataUrl);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = img.height;
    canvas.height = img.width;
    const ctx = canvas.getContext("2d");
    ctx.translate(0, canvas.height);
    ctx.rotate(-Math.PI / 2);
    ctx.drawImage(img, 0, 0);
    return canvasJpeg(canvas);
  } finally {
    releaseImage(img);
  }
}

// Ask whether double-sided cards should print both faces or only the front.
// No decklist given: propose starting an empty deck (cards added via "+").
function askEmptyDeck() {
  return new Promise((resolve) => {
    const dlg = $("empty-dialog");
    dlg.addEventListener("close", () => resolve(dlg.returnValue === "start"), {
      once: true,
    });
    dlg.showModal();
  });
}

// Resolves to "both" / "front", or null when the dialog was dismissed with
// the cross or Escape — the PDF is then not generated at all, rather than
// silently falling back to one of the two answers.
function askDfcChoice(count) {
  return new Promise((resolve) => {
    const dlg = $("dfc-dialog");
    $("dfc-text").innerHTML = t("dlg.dfc.body", { n: count });
    dlg.addEventListener(
      "close",
      () => {
        const v = dlg.returnValue;
        resolve(v === "both" || v === "front" ? v : null);
      },
      { once: true },
    );
    dlg.showModal();
  });
}

// The regular Magic card back (Scryfall's card_back_id of almost every card)
const CARD_BACK_URL =
  "https://backs.scryfall.io/large/0/a/0aeebaf5-8c7d-4636-9e82-8c27447861f7.jpg";
let cardBackPromise = null;
function cardBackDataUrl() {
  cardBackPromise ||= loadImage(CARD_BACK_URL).then((bmp) => {
    const url = bitmapToDataUrl(bmp);
    bmp.close?.();
    return url;
  });
  cardBackPromise.catch(() => {
    cardBackPromise = null;
  }); // retry next time
  return cardBackPromise;
}

// A preview may stay open while another is generated. Keep its URL valid
// until that window closes, then release the Blob rather than retaining
// every previous PDF for the lifetime of the application.
const pdfPreviewWindows = new Map();
let pdfPreviewSweepTimer = null;
function retainPdfPreview(previewWindow, url) {
  const previous = pdfPreviewWindows.get(previewWindow);
  if (previous) URL.revokeObjectURL(previous);
  pdfPreviewWindows.set(previewWindow, url);
  if (pdfPreviewSweepTimer) return;
  const sweep = () => {
    for (const [tab, blobUrl] of pdfPreviewWindows) {
      if (tab.closed) {
        URL.revokeObjectURL(blobUrl);
        pdfPreviewWindows.delete(tab);
      }
    }
    pdfPreviewSweepTimer = pdfPreviewWindows.size
      ? setTimeout(sweep, 30000)
      : null;
  };
  pdfPreviewSweepTimer = setTimeout(sweep, 30000);
}

async function onGeneratePdf(options = {}) {
  try {
    return await SessionUI.run(() => generatePdfFile(options));
  } catch (error) {
    options.previewWindow?.close();
    setStatus(t("status.pdffail", { msg: error.message }), 1, true);
  }
}
async function generatePdfFile({ previewWindow = null } = {}) {
  const btn = $("generate-btn");
  btn.disabled = true;
  try {
    if (SessionUI.hasMissingSelected()) {
      previewWindow?.close();
      setStatus(t("workbench.resolvePending"), null, true);
      return;
    }
    const options = SessionUI.options();
    const pages = ProxyCore.buildPages(SessionUI.decks(), options);
    if (!pages.length) {
      previewWindow?.close();
      setStatus(t("session.printNoCards"), null, true);
      return;
    }
    const withBacks = options.dfc === "duplex";
    const cutLines = options.cutLines;
    const { jsPDF } = window.jspdf;
    const paper = paperFormat();
    const doc = new jsPDF({ unit: "mm", format: paper.jspdf });
    const geometry = ProxyCore.layout(options.paper, options.size);
    const PAGE_W = geometry.w,
      PAGE_H = geometry.h;
    const CARD_W = geometry.cw,
      CARD_H = geometry.ch;
    const COLS = geometry.cols,
      ROWS = geometry.rows;
    const MARGIN_X = geometry.marginX,
      MARGIN_Y = geometry.marginY;

    // Corner treatment depends on the printing's frame:
    // - full-art / borderless: the art runs to the edge, so adding a corner
    //   triangle would cover artwork — leave the corners untouched.
    // - white-bordered cards: fill the corners white to match the border.
    // - otherwise (black border): fill them black.
    // Flatten: each copy of each printed face is one slot. Split cards are
    // stored landscape for display — rotate them back to portrait here.
    // With card backs, each slot also carries what goes behind it: the
    // card's other face, or the regular Magic card back.
    const cardBack = withBacks ? await cardBackDataUrl() : null;
    const slots = pages.flat();
    if (withBacks) for (const slot of slots) slot.back ||= cardBack;
    const CORNER = 3.2; // mm — matches the ~3 mm card corner radius

    // Each corner replicates the card's border right next to it (black,
    // white, or — on full-art frames — the artwork color), sampled from the
    // placed image. Cached per placed image.
    const sampleCorners = async (url) => {
      const img = await loadDisplayImage(url);
      const w = 200,
        h = Math.round((200 * img.height) / img.width);
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      try {
        const cx = c.getContext("2d");
        cx.drawImage(img, 0, 0, w, h);
        const at = (fx, fy) => {
          const d = cx.getImageData(
            Math.round(fx * w),
            Math.round(fy * h),
            1,
            1,
          ).data;
          return [d[0], d[1], d[2]];
        };
        // ~0.7x the corner radius inward, where the border sits next to the corner
        const rx = (0.7 * CORNER) / CARD_W,
          ry = (0.7 * CORNER) / CARD_H;
        return {
          tl: at(rx, ry),
          tr: at(1 - rx, ry),
          bl: at(rx, 1 - ry),
          br: at(1 - rx, 1 - ry),
        };
      } finally {
        releaseImage(img);
        releaseImage(c);
      }
    };

    // jsPDF owns each embedded JPEG after addImage. Retain only its stable
    // alias and four corner colors here, never a second deck of raster data.
    const embeddedFaces = {
      native: new Map(),
      enhanced: new Map(),
      rotated: new Map(),
      raster: new Map(),
    };
    let embeddedFaceCount = 0;
    const cachedImage = new Uint8Array(0);

    const drawCutMarks = () => {
      doc.setDrawColor(150);
      doc.setLineWidth(0.1);
      // 6 mm marks, shortened to stay 4 mm clear of the paper edge (Letter
      // only leaves 9.2 mm above and below the grid, 7.7 mm with 63 x 88 cards)
      const lenX = Math.min(6, MARGIN_X - 4),
        lenY = Math.min(6, MARGIN_Y - 4);
      for (let c = 0; c <= COLS; c++) {
        const x = MARGIN_X + c * CARD_W;
        doc.line(x, MARGIN_Y - lenY, x, MARGIN_Y);
        doc.line(
          x,
          MARGIN_Y + ROWS * CARD_H,
          x,
          MARGIN_Y + ROWS * CARD_H + lenY,
        );
      }
      for (let r = 0; r <= ROWS; r++) {
        const y = MARGIN_Y + r * CARD_H;
        doc.line(MARGIN_X - lenX, y, MARGIN_X, y);
        doc.line(
          MARGIN_X + COLS * CARD_W,
          y,
          MARGIN_X + COLS * CARD_W + lenX,
          y,
        );
      }
    };

    // Square off the card's rounded corners so a straight cut looks clean.
    // Every corner takes the sampled border color right next to it, so black
    // borders get black, white borders white, and full-art art blends in.
    const squareCorners = (
      x,
      y,
      cc = {
        tl: [0, 0, 0],
        tr: [0, 0, 0],
        bl: [0, 0, 0],
        br: [0, 0, 0],
      },
    ) => {
      const r = CORNER;
      const fill = (rgb) => doc.setFillColor(rgb[0], rgb[1], rgb[2]);
      fill(cc.tl);
      doc.triangle(x, y, x + r, y, x, y + r, "F");
      fill(cc.tr);
      doc.triangle(x + CARD_W, y, x + CARD_W - r, y, x + CARD_W, y + r, "F");
      fill(cc.bl);
      doc.triangle(x, y + CARD_H, x + r, y + CARD_H, x, y + CARD_H - r, "F");
      fill(cc.br);
      doc.triangle(
        x + CARD_W,
        y + CARD_H,
        x + CARD_W - r,
        y + CARD_H,
        x + CARD_W,
        y + CARD_H - r,
        "F",
      );
    };

    // Thin grey lines between adjacent cards, drawn on top of the images as
    // a cutting guide (the outer edge is covered by the cut marks).
    const drawInnerLines = () => {
      doc.setDrawColor(150);
      doc.setLineWidth(0.1); // ~1px hairline
      for (let c = 1; c < COLS; c++) {
        const x = MARGIN_X + c * CARD_W;
        doc.line(x, MARGIN_Y, x, MARGIN_Y + ROWS * CARD_H);
      }
      for (let r = 1; r < ROWS; r++) {
        const y = MARGIN_Y + r * CARD_H;
        doc.line(MARGIN_X, y, MARGIN_X + COLS * CARD_W, y);
      }
    };

    const faceMode = (card, rotated) =>
      card?.nativeFaces
        ? card.lowResScan && !card.useOriginalImage
          ? "enhanced"
          : "native"
        : rotated
          ? "rotated"
          : "raster";
    const placeCard = async (url, col, row, card = null, rotated = false) => {
      const x = MARGIN_X + col * CARD_W;
      const y = MARGIN_Y + row * CARD_H;
      const mode = faceMode(card, rotated);
      const cache = embeddedFaces[mode];
      let placed = cache.get(url);
      if (!placed) {
        let dataUrl = url;
        if (card?.nativeFaces) {
          const image = await loadFaceImage(card, url);
          try {
            dataUrl = bitmapToDataUrl(image);
          } finally {
            releaseImage(image);
          }
        } else if (rotated) dataUrl = await rotateToPortrait(url);
        placed = {
          alias: `proxy-face-${embeddedFaceCount++}`,
          corners: await sampleCorners(dataUrl),
        };
        doc.addImage(dataUrl, "JPEG", x, y, CARD_W, CARD_H, placed.alias);
        cache.set(url, placed);
      } else {
        // Explicit alias bypasses decoding; an empty typed array also avoids
        // jsPDF treating a placeholder string as an image URL to fetch.
        doc.addImage(cachedImage, "JPEG", x, y, CARD_W, CARD_H, placed.alias);
      }
      squareCorners(x, y, placed.corners);
    };

    const perPage = COLS * ROWS;
    const sheetCount = Math.ceil(slots.length / perPage);
    const progress = (sheet) => {
      const text = t("status.pdfSheet", { n: sheet, total: sheetCount });
      setStatus(text, (sheet - 1) / sheetCount);
      // Also beside the PDF buttons, where the click happened.
      const box = $("pdf-progress"),
        bar = $("pdf-progress-bar");
      if (box) box.hidden = false;
      if ($("pdf-progress-text")) $("pdf-progress-text").textContent = text;
      if (bar?.style)
        bar.style.width = Math.round(((sheet - 1) / sheetCount) * 100) + "%";
      try {
        if (previewWindow && !previewWindow.closed)
          previewWindow.document.body.textContent = text;
      } catch {
        // The preview tab may already show the finished PDF or be closed.
      }
    };
    // Downloads run ahead, a few at a time, for this sheet and the next one;
    // decoding and enhancing stay one image at a time to bound memory.
    const sheetScans = (from) =>
      slots
        .slice(from, from + perPage)
        .flatMap((slot) =>
          slot.card?.nativeFaces
            ? [slot.url, withBacks ? slot.back : null]
            : [],
        )
        .filter(
          (url) =>
            typeof url === "string" &&
            /^https:/.test(url) &&
            !embeddedFaces.native.has(url) &&
            !embeddedFaces.enhanced.has(url),
        );
    for (let start = 0; start < slots.length; start += perPage) {
      const page = slots.slice(start, start + perPage);
      progress(start / perPage + 1);
      globalThis.prefetchScans?.([
        ...sheetScans(start),
        ...sheetScans(start + perPage),
      ]);
      if (start > 0) doc.addPage();
      for (const [k, slot] of page.entries()) {
        await placeCard(
          slot.url,
          k % COLS,
          Math.floor(k / COLS),
          slot.card,
          slot.rotated,
        );
        // jsPDF copies each new image synchronously; keep input responsive.
        await yieldToUI();
      }
      SessionUI.drawPageLegend(
        doc,
        page,
        geometry,
        start / perPage + 1,
        pages.length,
      );
      if (cutLines) {
        drawCutMarks();
        drawInnerLines();
      }
      // The backs page, printed on the other side of the sheet: flipped on
      // the long edge, each column lands mirrored (left ↔ right) behind its
      // card — the grid is centered, so mirrored positions line up exactly.
      // No cut lines there: they could show through a slight misalignment.
      if (withBacks) {
        doc.addPage();
        for (const [k, slot] of page.entries())
          await placeCard(
            slot.back,
            COLS - 1 - (k % COLS),
            Math.floor(k / COLS),
            slot.card.faces[1] === slot.back ? slot.card : null,
          );
      }
      // Let controls, progress and the browser's memory manager run between sheets.
      await yieldToUI();
    }

    const safeTitle =
      "proxy_table_session"
        .replace(/[^\w\s-]/g, "")
        .trim()
        .replace(/\s+/g, "_")
        .toLowerCase() || "proxies";
    if (previewWindow) {
      const blob = doc.output("blob"),
        url = URL.createObjectURL(blob);
      retainPdfPreview(previewWindow, url);
      previewWindow.location.replace(url);
    } else doc.save(`${safeTitle}_proxies.pdf`);
    hideStatus();
    window.WorkspaceUI?.pdfGenerated(
      ProxyCore.printingSummary(SessionUI.decks(), options),
    );
  } catch (e) {
    previewWindow?.close();
    console.error(e);
    setStatus(t("status.pdffail", { msg: e.message }), 1, true);
  } finally {
    // Downloads that ran ahead but were not used are dropped with the job.
    globalThis.clearPrefetchedScans?.();
    if ($("pdf-progress")) $("pdf-progress").hidden = true;
    btn.disabled = false;
    window.SessionUI?.updateStats();
  }
}

/* ------------------------------------------------------------
 * Wire up
 * ---------------------------------------------------------- */

$("load-btn").addEventListener("click", onLoadCards);
$("retry-btn").addEventListener("click", onRetryFailed);
$("generate-btn").addEventListener("click", onGeneratePdf);
$("preview-pdf").addEventListener("click", () => {
  const tab = window.open("about:blank", "_blank");
  if (!tab) {
    setStatus(t("workbench.popupBlocked"), null, true);
    return;
  }
  tab.opener = null;
  tab.document.title = t("workbench.previewPdf");
  tab.document.body.textContent = t("workbench.preparingPdf");
  onGeneratePdf({ previewWindow: tab });
});

// Print options, remembered in the browser (a per-viewer convenience)
for (const [id, key] of [
  ["print-backs", "mtg-proxy-print-backs"],
  ["print-cutlines", "mtg-proxy-print-cutlines"],
]) {
  const box = $(id);
  try {
    const stored = localStorage.getItem(key);
    if (stored !== null) box.checked = stored === "1";
  } catch {
    /* private mode */
  }
  box.addEventListener("change", () => {
    try {
      localStorage.setItem(key, box.checked ? "1" : "0");
    } catch {
      /* private mode */
    }
    $("print-backs-hint").classList.toggle("hidden", !$("print-backs").checked);
    updateDeckStats();
  });
}
$("print-backs-hint").classList.toggle("hidden", !$("print-backs").checked);
{
  const paper = $("print-paper");
  try {
    const stored = localStorage.getItem("mtg-proxy-print-paper");
    if (stored in PAPER_FORMATS) paper.value = stored;
  } catch {
    /* private mode */
  }
  paper.addEventListener("change", () => {
    try {
      localStorage.setItem("mtg-proxy-print-paper", paper.value);
    } catch {
      /* private mode */
    }
    updateDeckStats();
  });
  const size = $("print-size");
  try {
    const stored = localStorage.getItem("mtg-proxy-print-size");
    if (stored in CARD_SIZES) size.value = stored;
  } catch {
    /* private mode */
  }
  size.addEventListener("change", () => {
    try {
      localStorage.setItem("mtg-proxy-print-size", size.value);
    } catch {
      /* private mode */
    }
    updateDeckStats();
    window.SessionUI?.changed();
  });
}
// Enter imports a single link; with several lines it adds a new line, and
// Ctrl+Enter imports them all.
$("deck-url").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.shiftKey) return;
  if (e.ctrlKey || e.metaKey || !$("deck-url").value.includes("\n")) {
    e.preventDefault();
    onLoadCards();
  }
});
// Which boards the deck currently entered actually has, or null while that is
// unknown (nothing entered, still loading, or the source could not be read).
let deckBoards = null;

// Which of the optional controls are relevant right now:
// - the translator and the version preference only matter when the cards are
//   not kept in English (in English the deck page's own printing is used, so
//   there is no version to prefer and nothing to translate),
// - the version preference needs a source that gives the printing of each
//   card (Moxfield, Archidekt, CubeCobra),
// - the sideboard and "Considering" filters are only offered once the deck
//   entered is known to have that board, so with nothing (or nothing
//   readable) entered only the tokens filter is left.
// The tokens filter is always shown: tokens are not a board, they are created
// by the deck's own cards and only known once every card is resolved.
function updateOptionalControls() {
  const rich = /moxfield\.com|archidekt\.com|cubecobra\.com/i.test(
    $("deck-url").value,
  );
  const translating = $("language").value !== "en";
  $("translator-wrap").classList.toggle("hidden", !translating);
  $("version-wrap").classList.remove("hidden");
  $("sideboard-wrap").classList.toggle("hidden", !deckBoards?.sideboard);
  $("maybeboard-wrap").classList.toggle("hidden", !deckBoards?.maybeboard);
  window.WorkspaceUI?.sourceBoards(deckBoards);
}

// Read the deck behind the current inputs to learn which boards it has. Runs
// debounced while typing, and only once the URL looks complete, so a
// half-typed address is not sent to the proxies. The fetch is the one
// "Load Cards" will reuse, so nothing is paid twice.
const DECK_URL_READY =
  /moxfield\.com\/decks\/[A-Za-z0-9_-]+|archidekt\.com\/decks\/\d+|mtgtop8\.com\/.*[?&]d=\d+|cubecobra\.com\/cube\/(?:deck\/[A-Za-z0-9_-]+|[a-z]+\/[^/?#]+)/i;
let boardsTimer = null;
let boardsToken = 0;

function refreshDeckBoards() {
  clearTimeout(boardsTimer);
  const token = ++boardsToken;
  const url = $("deck-url").value.trim();
  const pasted = $("deck-text").value.trim();
  // Several links import one by one; there is no single deck to preview.
  if (
    url.includes("\n") ||
    (url && !DECK_URL_READY.test(url)) ||
    (!url && !pasted)
  ) {
    deckBoards = null; // nothing usable to look at yet
    updateOptionalControls();
    return;
  }
  boardsTimer = setTimeout(async () => {
    let boards = null;
    try {
      const deck = await loadDecklist();
      if (deck) {
        boards = {
          sideboard: deck.entries.some((e) => e.section === "sideboard"),
          sideboardCount: deck.entries
            .filter((e) => e.section === "sideboard")
            .reduce((n, e) => n + e.qty, 0),
          sideboardEntries: deck.entries.filter(
            (e) => e.section === "sideboard",
          ),
          maybeboard: deck.entries.some((e) => e.section === "maybeboard"),
        };
      }
    } catch {
      /* unreadable for now: keep every filter available */
    }
    if (token !== boardsToken) return; // the inputs changed meanwhile
    deckBoards = boards;
    updateOptionalControls();
  }, 600);
}

$("deck-url").addEventListener("input", () => {
  updateOptionalControls();
  refreshDeckBoards();
  updateImportButton();
});
$("deck-text").addEventListener("input", refreshDeckBoards);
$("language").addEventListener("change", updateOptionalControls);

// The card language defaults to the interface language, and keeps following
// it until the user picks a card language explicitly.
let cardLangPinned = false;
$("language").addEventListener("change", () => {
  cardLangPinned = true;
});
const syncCardLang = () => {
  if (!cardLangPinned) $("language").value = "en";
  updateOptionalControls();
};
syncCardLang();

// Switching the interface language (flag picker in the top-right corner):
// i18n.js retranslates the static markup, the grid is rebuilt here because
// its tiles, section labels and tooltips are created in JS.
document.addEventListener("uilangchange", () => {
  syncCardLang();
  if (cards.length || emptyDeck) renderGrid();
});

// Nothing is persisted (no backend, no storage): warn before leaving once a
// deck has been loaded, so a built-up list isn't lost by accident.
window.addEventListener("beforeunload", (e) => {
  if (window.SessionUI?.isSaved()) return;
  if (cards.length === 0 && !emptyDeck) return;
  e.preventDefault();
  e.returnValue = ""; // required for the native prompt in some browsers
});
