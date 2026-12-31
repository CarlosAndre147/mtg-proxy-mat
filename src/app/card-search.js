"use strict";

/* ------------------------------------------------------------
 * Searching a card, or a token / emblem / game aid, by name:
 * the rows of the list under the field
 * ---------------------------------------------------------- */

// Scryfall filter for what can be added as a token: tokens and game-aid
// helpers (is:token covers both, e.g. The Monarch), emblems and dungeons.
const TOKEN_QUERY = "(is:token or t:emblem or t:dungeon)";
const MAX_CARD_ROWS = 30,
  MAX_TOKEN_ROWS = 60;

// Names can also be typed in the chosen card language. Localized names
// offered as suggestions are remembered with their English name, so picking
// one resolves to exactly that card.
const localizedNames = new Map(); // "lang|lowercased name" -> English name
const localizedKey = (lang, name) => `${lang}|${name.trim().toLowerCase()}`;
const englishNameOf = (name, lang) =>
  localizedNames.get(localizedKey(lang, name)) || null;

const capitalize = (w) => w.charAt(0).toUpperCase() + w.slice(1);
const inQuotes = (text) => `"${text.replace(/"/g, "")}"`;

// The cards a Scryfall search finds; none is an answer too.
async function searchCards(query, signal, options = "") {
  const resp = await fetchWhileTyping(
    `${SCRYFALL}/cards/search?q=${encodeURIComponent(query)}&unique=cards&order=name${options}`,
    signal,
  );
  return resp.ok ? ((await resp.json()).data || []).map(ProxyCore.slimScryfall) : [];
}

const cardRow = (name) => ({
  key: name.toLowerCase(),
  name: CardSuggestions.displayName(name),
  english: name,
});
const knownRow = (card) => ({
  ...cardRow(card.name),
  ...CardSuggestions.facts(card),
});

// The type line and the rules as they read in `lang`, when the app has the
// official words for them.
async function inLanguage(row, lang) {
  if (row.type) row.type = (await translateTypeLine(row.type, lang, (w) => w)).text;
  if (row.rules) row.rules = translateKeywordText(row.rules, lang) || row.rules;
  return row;
}

// Cards matched on the names printed in `lang` (Scryfall searches printed
// names when a language is given).
async function localizedRows(typed, lang, signal) {
  if (lang === "en") return [];
  const found = await searchCards(
    `name:${inQuotes(typed)} lang:${lang}`,
    signal,
    "&include_multilingual=true",
  );
  const rows = [];
  for (const card of found) {
    const printed = CardSuggestions.printedName(card);
    if (!printed) continue;
    const name = CardSuggestions.displayName(printed);
    localizedNames.set(localizedKey(lang, name), card.name);
    const row = { ...knownRow(card), name },
      type = card.printed_type_line || card.card_faces?.[0]?.printed_type_line;
    rows.push(type ? { ...row, type } : await inLanguage(row, lang));
  }
  return CardSuggestions.order(rows, typed);
}

async function catalogRows(typed, signal) {
  const resp = await fetchWhileTyping(
    `${SCRYFALL}/cards/autocomplete?q=${encodeURIComponent(typed)}`,
    signal,
  );
  return resp.ok ? ((await resp.json()).data || []).map(cardRow) : [];
}

// Nothing has the text: a misspelled name, or one with letters missing.
async function guessedRows(typed, signal) {
  if (typed.length < 3) return [];
  const url = `/cards/named?fuzzy=${encodeURIComponent(typed)}`,
    own = await ownCards(url.slice(7));
  signal.throwIfAborted();
  if (own) return [knownRow(own)];
  const resp = await fetchWhileTyping(SCRYFALL + url, signal);
  if (resp.ok) return [knownRow(await resp.json())];
  if (!/^[a-z]{4,24}$/i.test(typed)) return [];
  const loose = typed.toLowerCase().split("").join(".*");
  return (await searchCards(`name:/${loose}/`, signal)).slice(0, 12).map(knownRow);
}

// Cost, type and picture of the rows that only have a name, all in one
// request. True when there is something new to show.
async function completeRows(rows, signal) {
  const lacking = rows.filter((row) => row.type === undefined || !row.image),
    missing = lacking.filter((row) => !resolvedNames.has(row.key));
  if (missing.length) {
    // Names of two faces are only found by the first.
    const names = missing.map((row) => ({ name: row.english.split(" // ")[0] }));
    const own = await ownCards("collection", { identifiers: names });
    signal.throwIfAborted();
    const found = own?.data || [],
      unknown = own ? own.not_found : names;
    if (unknown.length) {
      const resp = await fetchWhileTyping(`${SCRYFALL}/cards/collection`, signal, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifiers: unknown }),
      });
      if (resp.ok) found.push(...((await resp.json()).data || []));
    }
    for (const card of found)
      rememberLookup(
        resolvedNames,
        card.name.toLowerCase(),
        ProxyCore.slimScryfall(card),
        3000,
      );
  }
  let changed = false;
  for (const row of lacking) {
    const card = resolvedNames.get(row.key);
    if (!card) continue;
    const { type, cost, image } = CardSuggestions.facts(card);
    row.type ??= type;
    row.cost ??= cost;
    row.image ||= image;
    changed = true;
  }
  return changed;
}

// Tokens are hardly ever printed in another language, so the app's own
// vocabulary is searched too: the creature types naming most tokens
// ("Soldat" → Soldier) and the game-aid names. These last are also known in the language of
// the page, as who reads it may have the cards in English.
function tokenWords(typed, lang) {
  const words = [
    ...Object.entries(SUBTYPE_DICT[lang] || {}).map(([en, own]) => ({
      name: capitalize(own),
      english: capitalize(en),
    })),
    ...Object.entries(HELPER_NAMES).flatMap(([en, names]) =>
      [...new Set([names[lang], names[uiLang]])].filter(Boolean).map((name) => ({ name, english: en })),
    ),
  ].filter(({ name }) => CardSuggestions.closeness(name, typed) < 3);
  return CardSuggestions.order(words, typed).slice(0, 12);
}

// One row per distinct token, since several share a name.
async function tokenRows(typed, lang, signal) {
  const named = `name:${inQuotes(typed)}`,
    words = tokenWords(typed, lang),
    exact = words.map(({ english }) => `!${inQuotes(english)}`),
    english = [named, ...exact].join(" or ");
  const found = await searchCards(
    lang === "en"
      ? `${TOKEN_QUERY} (${english})`
      : `${TOKEN_QUERY} ((${named} lang:${lang}) or (lang:en (${english})))`,
    signal,
    lang === "en" ? "" : "&include_multilingual=true",
  );
  const own = new Map(words.map((word) => [word.english, word.name]));
  const rows = await Promise.all(
    found.filter(hasGoodImage).map((card) => {
      // A game aid with two faces is known by either of them.
      const translated =
          CardSuggestions.printedName(card) ||
          own.get(card.name) ||
          (!/Creature/.test(card.type_line) && card.name.split(" // ").map((face) => own.get(face)).find(Boolean)),
        name = CardSuggestions.displayName(translated || card.name);
      const row = {
        key: card.id,
        name,
        english: card.name,
        card,
        ...CardSuggestions.facts(card, { token: true }),
      };
      if (!translated) return row;
      localizedNames.set(localizedKey(lang, name), card.name);
      return lang === "en" ? row : inLanguage(row, lang);
    }),
  );
  return CardSuggestions.order(rows, typed).slice(0, MAX_TOKEN_ROWS);
}

// Hands over the rows for what was typed as they get better: the names when
// they come first, then the rest of what each row says.
const suggestionCache = new Map();
async function suggestCards(typed, { token = false, lang = "en", signal, show }) {
  const cacheKey = `${token ? "token" : "card"}|${lang}|${typed.toLowerCase()}`;
  let rows = [];
  const put = (next) => {
    signal.throwIfAborted();
    show((rows = next));
  };
  const keep = () => {
    if (rows.length) rememberLookup(suggestionCache, cacheKey, rows, 40);
  };
  // Without the facts, the names are still enough to choose one.
  const complete = async (some) => {
    const changed = await completeRows(some, signal).catch(() => false);
    if (changed) put(rows);
  };
  const known = suggestionCache.get(cacheKey);
  if (known) {
    put(known);
    if (!token) await complete(known);
    return;
  }
  if (token) {
    put(await tokenRows(typed, lang, signal));
    return keep();
  }
  // The other language takes a second longer. When there are names in English
  // they are shown at once, and its rows go below them.
  const localized = localizedRows(typed, lang, signal);
  localized.catch(() => {}); // awaited below
  const english = await catalogRows(typed, signal),
    first = CardSuggestions.matching(english, typed);
  let firstFacts = null;
  if (first.length) {
    put(CardSuggestions.merge(english, [], typed, MAX_CARD_ROWS));
    firstFacts = complete(rows);
  }
  try {
    const all = CardSuggestions.merge(english, await localized, typed, MAX_CARD_ROWS);
    put(all.length ? all : await guessedRows(typed, signal));
    keep();
  } catch (error) {
    if (!first.length || signal.aborted) throw error;
  }
  await Promise.all([firstFacts, complete(rows.filter((row) => !first.includes(row)))]);
}
