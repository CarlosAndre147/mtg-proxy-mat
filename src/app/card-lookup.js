"use strict";

/* ------------------------------------------------------------
 * Scryfall lookups
 * ---------------------------------------------------------- */

// Resolve unique names to canonical (English) cards, 75 per request.
// Cards and catalogs already fetched this session. Importing several decks
// (precons of one set share many cards) then asks Scryfall only for what is
// new. Entries are capped; the oldest leave first.
const resolvedNames = new Map(),
  // Names Scryfall answered it does not have, as opposed to no answer at all.
  unknownNames = new Set(),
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
        if (resp.status === 404) unknownNames.add(name.toLowerCase());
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
  const inChunks = async (requested, size, run) => {
    const chunks = [];
    for (let i = 0; i < requested.length; i += size)
      chunks.push(requested.slice(i, i + size));
    let next = 0;
    const worker = async () => {
      while (next < chunks.length) await run(chunks[next++]);
    };
    await Promise.all(
      Array.from({ length: Math.min(3, chunks.length) }, worker),
    );
  };
  const collect = (found) => {
    for (const c of found) {
      if (c.lang !== lang) continue;
      if (!printsById.has(c.oracle_id)) printsById.set(c.oracle_id, []);
      printsById.get(c.oracle_id).push(c);
    }
  };
  // Our server first, in the same order and with the same filters; what it
  // does not know is searched on Scryfall.
  const fetchPrints = async (requested, normalOnly) => {
    const unknown = [];
    await inChunks(requested, 30, async (ids) => {
      const own = await ownCards("printings", {
        ids,
        lang,
        nonfoil: normalOnly,
        // A page of a search has 175 cards.
        limit: Number.isFinite(maxPages) ? 175 * maxPages : 0,
      });
      if (own) collect(own.data);
      unknown.push(...(own ? own.missing : ids));
    });
    await inChunks(unknown, CHUNK, (ids) => fetchChunk(ids, normalOnly));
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
        collect(data.data || []);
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
    const own = [...card.prints];
    if (card.backPrint && !own.some((p) => p.id === card.backPrint.id))
      own.push(card.backPrint);
    const known = new Set(own.map((p) => p.id));
    const merged = ProxyCore.preferNonfoilPrints(
      [...own, ...fresh.filter((p) => !known.has(p.id))],
      [selected?.id, card.backPrint?.id].filter(Boolean),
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
