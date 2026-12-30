"use strict";

/* ------------------------------------------------------------
 * Decklist loading (Moxfield / MTGTop8 / pasted text)
 * Returns { title, entries: [{name, qty, section}] }
 * ---------------------------------------------------------- */

function parseDeckText(text) {
  return { title: t("deck.pasted"), entries: ProxyCore.parseList(text) };
}

// Moxfield refuses requests from servers and sends no CORS headers, and we do
// not work around it: the screen asks for the exported list instead.
async function loadMoxfield() {
  throw sourceError("moxfield", "src.moxfield");
}

// Archidekt sends no CORS headers for us, so the deck goes through our server, which
// keeps of their JSON what is read here (src/core/archidekt-deck.js).
async function loadArchidekt(url) {
  const m = url.match(/archidekt\.com\/(?:decks|api\/decks)\/(\d+)/i);
  if (!m) throw sourceError("id", "err.archidektid");
  return archidektDeck(
    await sourceJson(await viaServer(`https://archidekt.com/decks/${m[1]}`)),
  );
}
// The same deck, chosen on the page of community decks: the server has it at hand.
async function loadCommunityDeck(id) {
  for (let tries = 0; ; tries++) {
    const response = await fetchSource(`/api/decks/${id}`);
    if (response.status !== 202) return archidektDeck(await sourceJson(response));
    // Its turn at Archidekt has not come.
    if (tries >= 20) throw sourceError("rate_limited", "src.rate");
  }
}
function archidektDeck(data) {
  const cards = ArchidektDeck.read(data),
    led = cards.some(({ section }) => section === "commander");
  const entries = cards.map(({ name, qty, section, print, joins }) => ({
    name,
    qty,
    // The companion waits beside the commander, or in the sideboard without one.
    section: joins && section !== "commander" ? (led ? "commander" : "sideboard") : section,
    print,
  }));
  if (entries.length === 0) throw sourceError("empty", "err.archidektempty");
  return {
    title: data.name || t("deck.archidekt"),
    entries,
    sortByType: true,
    playFormat: data.deckFormat, // read by the game (play/formats.js)
  };
}

// Direct entries keep the section and the exact printing of each card of the box.
async function loadPrecon(fileName) {
  const response = await fetch(`/data/precons/${encodeURIComponent(fileName)}.json`);
  if (response.status === 404) throw sourceError("not_found", "src.notFound");
  if (!response.ok) throw Error(t("session.catalogFail"));
  const precon = await response.json();
  return {
    title: precon.name,
    source: precon.source || "",
    precon: fileName,
    entries: precon.cards.map((card) => ({
      name: card.name,
      qty: card.qty,
      section: card.section || "mainboard",
      ...(card.set
        ? { print: { set: card.set.toLowerCase(), cn: String(card.cn || "") } }
        : {}),
    })),
  };
}

// The deck behind what was asked (core/loads.js), here or in a worker.
async function loadAsked({ type, fileName, number, url = "", text = "" }) {
  if (type === "precon") return loadPrecon(fileName);
  if (type === "archidekt")
    return { ...(await loadCommunityDeck(number)), source: `https://archidekt.com/decks/${number}` };
  return { source: url, ...(await fetchDecklist(type === "list" ? "" : url, text)) };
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
//   it sends no CORS headers, so it goes through our server.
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
  throw sourceError("id", "err.cubecobraid");
}

async function loadCubeCobraCube(id) {
  const api = `https://cubecobra.com/cube/api/cubeJSON/${encodeURIComponent(id)}`;
  const data = await sourceJson(await fetchSource(api));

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
  if (entries.length === 0) throw sourceError("empty", "err.cubecobraempty");
  return {
    title: data.name || t("deck.cubecobracube"),
    entries,
    sortByType: true,
  };
}

// XMage export: "NAME:<deck name>", then "1 [SET:123] Card Name" per line,
// with "SB: " in front of the sideboard ones.
async function loadCubeCobraDeck(id, seat) {
  const url = `https://cubecobra.com/cube/deck/${encodeURIComponent(id)}/${seat}`;
  const text = await sourceText(await viaServer(url));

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
  if (entries.length === 0) throw sourceError("empty", "err.cubecobraempty");
  return { title: title || t("deck.cubecobra"), entries, sortByType: true };
}

// The event page's document title is "Archetype - Player @ mtgtop8.com";
// the archetype (the entry selected in the left listing) is what we want.
async function fetchMtgTop8Title(eventUrl) {
  try {
    const html = await sourceText(await viaServer(eventUrl));
    const name = (html.match(/<title>([^<]*)/i)?.[1] || "")
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&")
      .replace(/\s*@\s*mtgtop8\.com\s*$/i, "")
      .trim();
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
  if (!m) throw sourceError("id", "err.mtgtop8id");
  // Only an event page has a title to read.
  const event = /\/event\?/i.test(url) && /[?&]e=\d+/.test(url);
  const [text, title] = await Promise.all([
    viaServer(`https://mtgtop8.com/mtgo?d=${m[1]}`).then(sourceText),
    event ? fetchMtgTop8Title(url) : null,
  ]);
  const parsed = parseDeckText(text);
  if (parsed.entries.length === 0)
    throw sourceError("empty", "err.mtgtop8empty");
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

async function fetchDecklist(
  url = $("deck-url").value.trim(),
  pasted = $("deck-text").value.trim(),
) {
  let deck = null;
  if (url) {
    if (/moxfield\.com/i.test(url)) deck = await loadMoxfield(url);
    else if (/archidekt\.com/i.test(url)) deck = await loadArchidekt(url);
    else if (/mtgtop8\.com/i.test(url)) deck = await loadMtgTop8(url);
    else if (/cubecobra\.com/i.test(url)) deck = await loadCubeCobra(url);
    else throw sourceError("url", "err.url");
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
