"use strict";
// A precon's profile, taken from its own cards: colors, curve, types, tribe and
// themes. It covers any new deck with nothing written by hand. Hand-written text
// (site/content/precons/) takes over when it exists.
const rules = (c) => (c.text || "").replace(/\([^)]*\)/g, "");
const says = (re) => (c) => re.test(rules(c));
const isType = (t) => (c) => c.types.includes(t);
const isSubtype = (re) => (c) => c.subtypes.some((s) => re.test(s));

// [theme, what makes a card count, how many it takes for the theme to apply]
const THEMES = [
  ["tokens", says(/\bcreates? (?!a (Treasure|Food|Clue|Blood|Map))[^.]*\btokens?\b/i), 16],
  ["counters", says(/\+1\/\+1 counter/i), 15],
  ["minus", says(/-1\/-1 counter/i), 7],
  ["artifacts", (c) => (isType("Artifact")(c) && !/\{T\}: Add|Add \{/.test(rules(c))) || /\bartifacts?\b(?! (or|and) enchantment)/i.test(rules(c)), 24],
  ["enchantments", (c) => isType("Enchantment")(c) || /\benchantments? (you|spell|card|creature)/i.test(rules(c)), 20],
  ["auras", (c) => isSubtype(/^Aura$/)(c) || /\bAuras?\b/.test(rules(c)), 12],
  ["equipment", (c) => isSubtype(/^Equipment$/)(c) || /\bEquipment\b|\bequipped\b/.test(rules(c)), 12],
  ["vehicles", (c) => isSubtype(/^(Vehicle|Spacecraft)$/)(c) || /\b(Vehicles?|Mounts?|Spacecraft)\b/.test(rules(c)), 11],
  ["spells", (c) => isType("Instant")(c) || isType("Sorcery")(c) || /instant (and|or) sorcery|noncreature spell|magecraft/i.test(rules(c)), 32],
  ["graveyard", says(/\b(from|in|into) (your|a|their|that player's|any|all) graveyards?\b/i), 20],
  ["sacrifice", says(/\bsacrifices? (a|an|another|one|two|X|that|any)\b|\bcreature(s)? (you control )?dies\b|\banother creature dies\b/i), 17],
  ["lifegain", says(/\b(you )?gains? (\w+ )?life\b|\blifelink\b/i), 17],
  ["lifeloss", says(/\b(opponents?|players?) loses? (\w+ )?life\b/i), 13],
  ["draw", says(/whenever (you|a player|an opponent) draws?|for each card (in your hand|you've drawn)|no maximum hand size/i), 5],
  ["lands", says(/\blandfall\b|whenever a land|\blands? (cards? )?(from|you control|onto the battlefield)|additional land|play lands from/i), 19],
  ["blink", says(/exile [^.]*(creature|permanent|artifact)[^.]*(\.|,)? ?(then )?return/i), 6],
  ["theft", says(/gain control of|you don't own|cards? (they|an opponent|opponents) owns?|from (target|an|each|that) (opponent|player)'s (library|graveyard|hand)/i), 9],
  ["damage", says(/deals? (\w+|that much) damage to (each|any|target) (opponent|player|target|creature and each)|noncombat damage/i), 15],
  ["attack", says(/whenever [^.]*\battacks?\b|additional combat|attacking creatures?/i), 17],
  ["politics", says(/\bgoad|each player (may|draws|chooses)|\bvotes?\b|monarch|tempting offer|join forces|opponent of your choice|target opponent (may|gains|draws)/i), 9],
  ["exile", says(/exile the top [^.]*(card|cards)[^.]*\.? ?[^.]*(play|cast)|(play|cast) (it|that card|those cards|cards? exiled)|foretell|\bplot\b|\bsuspend\b|adventure/i), 11],
  ["wheels", says(/discards? (their|your|his or her) hand|each player discards|whenever [^.]*discards?/i), 6],
  ["mill", says(/\bmills?\b|puts? the top [^.]*into (their|his or her|your) graveyard/i), 11],
  ["copy", says(/\bcop(y|ies) (of|that|target|it|the)\b|becomes? a copy|token that's a copy/i), 13],
  ["planeswalkers", (c) => isType("Planeswalker")(c) || /\bplaneswalkers? (you control|spell|card)|proliferate|loyalty/i.test(rules(c)), 10],
  ["big", (c) => isType("Creature")(c) && c.manaValue >= 6, 13],
  ["energy", says(/\{E\}/), 8],
  ["poison", says(/\binfect\b|\btoxic\b|poison counter|corrupted/i), 8],
  ["treasure", says(/\bTreasures?\b/), 8],
  ["food", says(/\bFoods?\b/), 7],
  ["morph", says(/\bmorph\b|megamorph|\bdisguise\b|\bmanifest\b|face[- ]down|\bcloak\b/i), 9],
  ["legends", says(/\blegendary (creature|permanent|spell|card)s?|\bhistoric\b/i), 11],
  ["xspells", (c) => /\{X\}/.test(c.manaCost || ""), 9],
];
const THEME_KEYS = THEMES.map(([k]) => k).concat("tribal");
// Common creature types that need a much larger share to count as the tribe.
const GENERIC_TYPES = /^(Human|Warrior|Wizard|Soldier|Shaman|Cleric|Rogue|Druid|Knight|Scout|Artificer|Advisor|Noble|Citizen|Performer|Detective|Mutant|Hero)$/;
const COLOR_ORDER = "WUBRG";
const TYPES = ["Creature", "Planeswalker", "Battle", "Artifact", "Enchantment", "Instant", "Sorcery", "Land"];

// Cards with a second face that has its own image.
const hasBack = (c) => /^(transform|modal_dfc|reversible_card)$/.test(c.layout);

const typeOf = (c) => ["Land", ...TYPES].find((k) => c.types.includes(k));
const total = (cards) => cards.reduce((n, c) => n + c.count, 0);
const tribePattern = (s) => new RegExp(`\\b(${s}|${s}s|${s.replace(/f$/, "ves")}|${s.replace(/y$/, "ies")})\\b`);

// The tribe counts when the commander mentions it, or when it takes over the deck.
function findTribe(commanders, all, spells) {
  const counts = new Map();
  for (const c of all.filter((c) => c.types.includes("Creature")))
    if (!/Changeling/.test((c.keywords || []).join()))
      for (const s of c.subtypes) counts.set(s, (counts.get(s) || 0) + c.count);
  return [...counts]
    .filter(([s, n]) => {
      const mentions = total(spells.filter((c) => tribePattern(s).test(rules(c))));
      const led = commanders.some((c) => tribePattern(s).test(rules(c).replaceAll(c.name.split(",")[0], "")));
      return n >= 9 && (led ? n + mentions >= 16 : n >= (GENERIC_TYPES.test(s) ? 22 : 15) && mentions >= 6);
    })
    .sort((a, b) => b[1] - a[1])[0]?.[0];
}

// The list by type, cheapest first: [name, copies, image, has a back, mana cost, mana
// value, colors]. The value is not always the sum of the cost, as in split cards.
function listByType(deck) {
  const byType = {};
  for (const c of deck) {
    const t = typeOf(c);
    if (!t) continue;
    const entries = (byType[t] ||= new Map()),
      previous = entries.get(c.name);
    entries.set(c.name, {
      n: (previous?.n || 0) + c.count,
      cost: c.manaValue,
      rest: previous?.rest || [
        c.identifiers?.scryfallId || "",
        hasBack(c) ? 1 : 0,
        c.manaCost || "",
        c.manaValue,
        (c.colors || []).join(""),
      ],
    });
  }
  return Object.fromEntries(
    TYPES.filter((t) => byType[t]).map((t) => [
      t,
      [...byType[t]]
        .sort(([a, x], [b, y]) => x.cost - y.cost || (a < b ? -1 : 1))
        .map(([name, { n, rest }]) => [name, n, ...rest]),
    ]),
  );
}

// The cards that speak most to the deck's themes, the most played first on ties.
function pickHighlights(spells, themes, tribe) {
  const matchers = THEMES.filter(([k]) => themes.includes(k)).map(([, matches]) => matches);
  return spells
    .map((c) => ({
      c,
      v: matchers.filter((matches) => matches(c)).length + (tribe && tribePattern(tribe).test(rules(c)) ? 1 : 0),
    }))
    .filter(({ c, v }) => v && c.identifiers?.scryfallId)
    .sort((a, b) => b.v - a.v || (a.c.edhrecRank || 1e6) - (b.c.edhrecRank || 1e6))
    .slice(0, 6)
    .map(({ c }) => [c.name, c.identifiers.scryfallId]);
}

function profile({ commander, mainBoard }) {
  const clean = (cards) => cards.filter((c) => (!c.side || c.side === "a") && !c.isOversized);
  const commanders = clean(commander),
    deck = clean(mainBoard),
    spells = deck.filter((c) => !c.types.includes("Land")),
    all = [...commanders, ...deck];
  const colors = [...COLOR_ORDER].filter((k) => commanders.some((c) => c.colorIdentity.includes(k))).join("");
  const curve = Array(8).fill(0),
    types = {};
  let manaTotal = 0;
  for (const c of all) {
    const t = typeOf(c);
    if (t) types[t] = (types[t] || 0) + c.count;
    if (t === "Land") continue;
    curve[Math.min(7, Math.floor(c.manaValue))] += c.count;
    manaTotal += c.manaValue * c.count;
  }
  const tribe = findTribe(commanders, all, spells);
  // How much of the deck speaks of a theme, against what the theme asks for. What
  // the commander says weighs about a quarter of that.
  const strength = THEMES.map(([k, matches, needed]) => [
    k,
    total(spells.filter(matches)) / needed + (commanders.some(matches) ? 0.3 : 0),
  ]).sort((a, b) => b[1] - a[1]);
  const themes = strength.filter(([, f], i) => f >= 1 || i === 0).slice(0, tribe ? 2 : 3).map(([k]) => k);
  if (tribe) themes.unshift("tribal");
  return {
    colors,
    average: Math.round((manaTotal / Math.max(1, curve.reduce((a, b) => a + b, 0))) * 100) / 100,
    curve,
    types,
    themes,
    ...(tribe ? { tribe } : {}),
    list: listByType(deck),
    highlights: pickHighlights(spells, themes, tribe),
  };
}
/* What a list says of a deck with no commander: its colors and the card that stands for it,
 * the one named like the deck or else the one the box would show. A color is of the deck
 * when it has the basic land or a fair part of the costs, not for one card to bring back
 * from the graveyard or a hybrid cost paid with the other half. */
const RARITY = { mythic: 3, rare: 2, uncommon: 1 },
  BASICS = { Plains: "W", Island: "U", Swamp: "B", Mountain: "R", Forest: "G" };
function outline({ name, commander = [], mainBoard }) {
  const cards = [...commander, ...mainBoard].filter((c) => (!c.side || c.side === "a") && c.identifiers?.scryfallId),
    spells = cards.filter((c) => !c.types.includes("Land")),
    asked = spells.flatMap((c) => Array(c.count).fill((c.manaCost || "").match(/\{[WUBRG]\}/g) || []).flat()),
    basics = new Set(cards.map((c) => BASICS[c.name])),
    colors = [...COLOR_ORDER]
      .filter((k) => basics.has(k) || asked.filter((symbol) => symbol[1] === k).length > asked.length * 0.07)
      .join("");
  const words = (text) => text.toLowerCase().match(/[a-z]{4,}/g) || [],
    named = new Set(words(name).flatMap((word) => [word, word.replace(/s$/, "")]));
  const worth = (c) =>
    (words(c.name).some((word) => named.has(word)) ? 4 : 0) +
    (c.isFoil ? 2 : 0) +
    (RARITY[c.rarity] || 0) +
    (c.types.includes("Planeswalker") ? 2 : c.types.includes("Creature") ? 1 : 0) +
    ((c.supertypes || []).includes("Legendary") ? 1 : 0) +
    Math.min(c.manaValue || 0, 9) / 10;
  const face = (spells.length ? spells : cards).reduce((a, b) => (worth(b) > worth(a) ? b : a));
  return { colors: colors.toLowerCase(), cover: face.identifiers.scryfallId, card: face.name };
}
module.exports = { profile, hasBack, typeOf, outline, THEME_KEYS };
