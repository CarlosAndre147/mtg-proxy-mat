"use strict";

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

// The last place of the grid: opens the dialog that adds a card or a token.
function makeAddTile() {
  const tile = document.createElement("button");
  tile.type = "button";
  tile.className = "tile-add";
  tile.innerHTML =
    '<svg viewBox="0 0 24 24" class="line" aria-hidden="true"><path d="M5 12h14M12 5v14"/></svg>';
  tile.append(t("main.addCard"));
  tile.addEventListener("click", () => window.CardDetail?.add());
  return tile;
}

// Tokens matching a name, one per distinct token (oracle_id): the exact name
// first ("Soldier" alone has a dozen variants), else any name containing it.
// Several matches open a picker with their images inside `host`. Returns
// false if the picker was dismissed.
async function addTokenByName(name, qty, host) {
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
      lines: [c.name, [pt(c), colors(c)].filter(Boolean).join(" ")],
      title: `${c.name}\n${c.type_line}${oracleTextOf(c) ? `\n${oracleTextOf(c)}` : ""}`,
      badge: locs.then((m) => predictTokenStatus(c, lang, m.get(c.oracle_id))),
    }));
    const chosen = await openThumbPicker(host, items, {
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
