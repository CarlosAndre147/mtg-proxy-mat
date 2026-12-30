"use strict";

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
  // Given up while it waited for an answer, it stops at the next step.
  const track = loadTrack,
    setStatus = (...line) => tellOf(track, ...line);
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
  settings.onKnown?.(entries, cardOf);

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
  } else {
    // Building asks for the named edition in this language and then in
    // English, card by card. Having the answers at hand saves the round trips.
    const ahead = new Map();
    for (const { print, exactPrint } of entries)
      if (print?.set && print.cn && !print.id && !exactPrint)
        for (const l of [lang, "en"]) {
          const path = editionPath(print.set, print.cn, l);
          if (!exactEditions.has(path))
            ahead.set(path, {
              set: print.set,
              collector_number: String(print.cn),
              lang: l,
            });
        }
    await fetchExactEditions([...ahead.values()]);
  }

  // English print lists are always fetched: they fill the version picker
  // (translated on the fly when selected) and are the display fallback for
  // cards without a usable localized scan.

  // Without their answer the cards that need them are left to try again.
  const backPrints = await fetchBackPrints(entries, cardOf).catch((error) => {
    console.error("Editions of the backs:", error);
    return null;
  });

  const versionMode = settings.version || $("preferred-version").value || "language";
  const total = entries.length;
  let done = 0;
  let lastYield = performance.now();
  const failed = [];

  for (const entry of entries) {
    done++;
    setStatus(
      t("status.images", { done, total }),
      0.12 + 0.88 * (done / total),
    );
    const englishCard = cardOf(entry);
    const { back, ...custom } = entry.custom || {};
    if (!englishCard || (back && !backPrints)) {
      failed.push(entry);
      continue;
    }
    const backPrint = backPrints?.get(back?.id);
    if (backPrint) custom.backPrint = backPrint;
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
        custom,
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
      failed.push(Reconnect.isLost(e) ? { ...entry, lost: true } : entry);
    }
    // Native faces now keep URLs, so local preparation needs no network
    // throttle. Yield by elapsed work to keep progress and input responsive.
    if (performance.now() - lastYield >= 16) {
      await yieldToUI();
      lastYield = performance.now();
    }
  }
  if (targetCards.some((card) => card.customArt))
    CustomArtDecks.settle([{ cards: targetCards }]);
  return failed;
}

// The whole of a deck as its source gives it: its cards go to `cards`, the lands left
// for later to `deferred`. What could not be loaded comes back. Runs on the table and,
// away from it, in a worker (worker/load-worker.js).
async function loadSource(source, options, { deferred, onEntries, onKnown }) {
  const { language, version, lands } = options,
    settings = { lands, version, deferred, onKnown },
    target = cards;
  const entries = ProxyCore.mergeEntries(source.entries).filter(
    (e) =>
      !(
        (e.section === "sideboard" && !options.sideboard) ||
        (e.section === "maybeboard" && !options.maybeboard)
      ),
  );
  if (entries.length) onEntries?.(entries);
  const stretch = (from, to) => loadTrack && Object.assign(loadTrack, { from, to });
  stretch(0.05, options.tokens ? 0.85 : 1);
  const failed = await loadEntries(entries, language, !!source.sortByType, target, settings);
  if (options.tokens) {
    stretch(0.85, 1);
    const tokens = await collectTokenEntries([
      ...target.map((c) => c.english),
      ...deferred.map((e) => e.card),
    ]);
    if (tokens.length)
      failed.push(...(await loadEntries(tokens, language, false, target, { version })));
  }
  if (!target.length && !deferred.length) throw Error(t("status.nocard"));
  return failed;
}

// The exact editions that decks of a file or of a shared link name.
async function fetchPortablePrints(portableDecks) {
  const known = new Map();
  const ids = [
    ...new Set(
      portableDecks.flatMap((d) =>
        d.cards.map((c) => c.print?.id).filter(Boolean),
      ),
    ),
  ];
  const total = Math.ceil(ids.length / 75);
  for (let i = 0; i < ids.length; i += 75) {
    setStatus(
      t("status.portablePrints", { n: i / 75 + 1, total }),
      (0.3 * (i / 75)) / total,
    );
    const response = await fetchRetry(`${SCRYFALL}/cards/collection`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifiers: ids.slice(i, i + 75).map((id) => ({ id })),
      }),
    });
    if (!response.ok) throw Error("Scryfall HTTP " + response.status);
    for (const p of (await response.json()).data || []) known.set(p.id, p);
  }
  return known;
}
// The cards of one of them, each in its edition and with what was changed on it.
async function loadPortable(portable, { lands, known, sides = [] }) {
  const groups = new Map(),
    loaded = [],
    deferred = [];
  for (const [place, c] of portable.cards.entries()) {
    const print = known.get(c.print?.id);
    if (!print) throw Error(t("session.networkPending"));
    const english = await toEnglishCard(print);
    const entry = {
      name: c.name,
      qty: c.qty,
      section: c.section || "mainboard",
      card: english,
      print: { id: c.print.id, set: c.print.set, cn: c.print.cn },
      exactPrint: print,
      manual: !!c.manual,
      printExcluded: !!c.printExcluded,
      helper: c.helper,
      custom: {
        printExcluded: !!c.printExcluded,
        overlayTexts: c.overlayTexts || null,
        forceEnglish: !!c.forceEnglish,
        usedMT: !!c.usedMT,
        ...(sides[place] ? { customArt: sides[place] } : {}),
        ...(c.back ? { back: c.back } : {}),
        ...(c.scanSwap ? { scanSwap: c.scanSwap } : {}),
        ...(c.scanSoft ? { scanSoft: true } : {}),
      },
    };
    const lang = c.lang || "en";
    if (!groups.has(lang)) groups.set(lang, []);
    groups.get(lang).push(entry);
  }
  for (const [lang, entries] of groups) {
    const plan = ProxyCore.planEntries(entries, new Map(), lands);
    deferred.push(...plan.deferred.map((e) => ({ ...e, lang })));
    const failed = await loadEntries(plan.load, lang, false, loaded);
    if (failed.length) throw Error(t("session.networkPending"));
  }
  return { loaded, deferred };
}

// The editions chosen only for the back of some entries (`custom.back`, as decks
// and their history name them), by id. One that is not another edition of the
// same card, as a link could say, stays out and the back follows the front.
async function fetchBackPrints(entries, cardOf) {
  const wanted = new Map(),
    found = new Map(),
    oracleOf = (c) => c?.oracle_id || c?.card_faces?.[0]?.oracle_id;
  for (const entry of entries)
    if (entry.custom?.back?.id)
      wanted.set(entry.custom.back.id, oracleOf(cardOf(entry)));
  const ids = [...wanted.keys()];
  for (let i = 0; i < ids.length; i += 75) {
    const resp = await fetchRetry(`${SCRYFALL}/cards/collection`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifiers: ids.slice(i, i + 75).map((id) => ({ id })),
      }),
    });
    if (!resp.ok) throw new Error(`Scryfall error (HTTP ${resp.status})`);
    for (const print of (await resp.json()).data || [])
      if (
        wanted.get(print.id) &&
        wanted.get(print.id) === oracleOf(print) &&
        faceImageUrls(print).length > 1
      )
        found.set(print.id, print);
  }
  return found;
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
  const track = loadTrack;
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

  tellOf(track, plural("status.tokens", partIds.size + helpers.length, { n: partIds.size + helpers.length }), 0.02);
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
      plural("status.donefailed", failedEntries.length, {
        n: failedEntries.length,
        list: failedEntries.map((e) => e.name).join(", "),
      }),
      1,
      true,
    );
    if (failedEntries.some((e) => e.lost)) Reconnect.waits($("retry-btn"));
  } else if (cards.length === 0) {
    setStatus(t("status.nocard"), 1, true);
  } else {
    hideStatus();
  }
}

// The import button says what it will add; the single field decides what runs.
function updateImportButton() {
  window.ImportUI?.update();
}

function onLoadCards() {
  return window.ImportUI?.submit();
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
