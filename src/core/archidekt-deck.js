/* A deck as Archidekt writes it, read the same way by the table and by the page of
 * community decks. A card has several categories and the first one is where it is: the
 * others are tags. A category can be out of the deck, like the built-in Maybeboard. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ArchidektDeck = factory();
})(globalThis, function () {
  "use strict";
  const TYPES = ["Creature", "Planeswalker", "Battle", "Artifact", "Enchantment", "Instant", "Sorcery", "Land"];
  const COLORS = { White: "w", Blue: "u", Black: "b", Red: "r", Green: "g" };
  const PLACES = /^(commander|maybeboard|sideboard)$/i;
  const TWO_SIDED = /^(transform|modal_dfc|reversible_card|double_faced)/;

  // [{ name, qty, section, print, id, type, cost, value, colors, back, tags, joins }], where
  // the last one is only on the companion
  function read(data) {
    const categories = new Map((data.categories || []).map((c) => [c.name, c])),
      out = (name) => categories.get(name)?.includedInDeck === false;
    const sectionOf = (names) => {
      if (names.some((name) => categories.get(name)?.isPremier)) return "commander";
      if (names.some((name) => /^maybeboard$/i.test(name))) return "maybeboard";
      if (names.some((name) => /^sideboard$/i.test(name))) return "sideboard";
      return names.length && out(names[0]) ? "maybeboard" : "mainboard";
    };
    const entries = [];
    for (const item of data.cards || []) {
      const card = item.card || {},
        oracle = card.oracleCard || {};
      if (!oracle.name) continue;
      // Two faces with one picture each: the first one says what the card is.
      const back = TWO_SIDED.test(oracle.layout || ""),
        front = (back && oracle.faces?.[0]) || oracle,
        types = front.types?.length ? front.types : oracle.types || [];
      const set = card.edition?.editioncode;
      entries.push({
        name: oracle.name,
        qty: item.quantity || 1,
        section: sectionOf(item.categories || []),
        // The exact printing chosen on the Archidekt page.
        print: set ? { set: String(set).toLowerCase(), cn: String(card.collectorNumber ?? "") } : null,
        id: card.uid || "",
        type: ["Land", ...TYPES].find((type) => types.includes(type)) || "",
        cost: front.manaCost || oracle.manaCost || "",
        value: Number(oracle.cmc) || 0,
        colors: (front.colors?.length ? front.colors : oracle.colors || []).map((c) => COLORS[c] || "").join(""),
        back,
        ...(item.companion && { joins: true }),
        // The categories its author made. Those that only say where a card is are not among them.
        tags: (item.categories || []).filter((name) => name && !categories.get(name)?.isPremier && !PLACES.test(name)),
      });
    }
    return entries;
  }
  return { TYPES, read };
});
