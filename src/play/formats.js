/* What changes from one way of playing to another: the life, the first mulligan, the card
 * of the first turn and how much damage of one commander is the end. The numbers are in
 * the Comprehensive Rules of 6 November 2026 (rules 103.4, 103.5c, 103.8 and 903.10 to
 * 903.12), in oathbreakermtg.org (rules and FAQ) and in pdhhomebase.com/rules. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PlayFormats = api;
})(globalThis, function () {
  "use strict";
  const FORMATS = {
    commander: { life: 40, freeMulligan: true, firstDraw: true, limit: 21 },
    // Against one opponent; the one who starts does not draw.
    brawl: { life: 25, freeMulligan: true, firstDraw: false, limit: 0 },
    oathbreaker: { life: 20, freeMulligan: true, firstDraw: true, limit: 0 },
    pauper: { life: 30, freeMulligan: true, firstDraw: true, limit: 16 },
    constructed: { life: 20, freeMulligan: false, firstDraw: false, limit: 0, side: true, least: 60 },
    limited: { life: 20, freeMulligan: false, firstDraw: false, limit: 0, side: true, least: 40 },
  };
  const POISON = 10; // rule 104.3d
  // The numbers Archidekt gives to its own. "Custom" and the like are not here.
  const ARCHIDEKT = {
    ...Object.fromEntries([1, 2, 4, 5, 6, 8, 9, 10, 15, 16, 18, 19, 21, 22, 24, 25].map((n) => [n, "constructed"])),
    ...{ 3: "commander", 11: "commander", 12: "commander", 23: "commander" },
    ...{ 13: "brawl", 20: "brawl", 26: "brawl", 14: "oathbreaker", 17: "pauper" },
  };

  const has = (type, word) => new RegExp(`\\b${word}\\b`).test((type || "").split("//")[0]);
  const front = (def) => def.faces[0].type;
  // From the cards, for a list that came without saying it. `lines` are those of the game
  // (cards.js), and `rarities` the rarity of the print of each one, when it is known.
  function guess({ defs, list }, rarities = {}) {
    const inside = list.filter((line) => line.zone !== "sideboard"),
      size = inside.reduce((n, line) => n + line.n, 0),
      bosses = inside.filter((line) => line.zone === "command"),
      types = bosses.map((line) => front(defs[line.def]));
    if (!bosses.length) {
      // A hundred different cards, whose commander the list did not name.
      const others = inside.filter((line) => !has(front(defs[line.def]), "Basic"));
      if (size >= 99 && size <= 101 && others.every((line) => line.n === 1)) return "commander";
      return size >= 40 && size < 60 ? "limited" : "constructed";
    }
    if (types.some((type) => has(type, "Instant") || has(type, "Sorcery"))) return "oathbreaker";
    const others = inside.filter((line) => line.zone === "library" && !has(front(defs[line.def]), "Basic")),
      common = others.length > 9 && others.every((line) => rarities[line.def] === "common");
    if (size > 60 && (common || types.some((type) => !has(type, "Legendary") && !has(type, "Background"))))
      return "pauper";
    return size >= 58 && size <= 60 ? "brawl" : "commander";
  }
  const optionsOf = (format) => {
    const { life, freeMulligan, firstDraw, limit } = FORMATS[format];
    return { format, life, freeMulligan, firstDraw, limit };
  };
  return { FORMATS, POISON, ARCHIDEKT, NAMES: Object.keys(FORMATS), guess, optionsOf };
});
