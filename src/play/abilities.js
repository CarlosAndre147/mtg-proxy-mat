/* The abilities of a card that count in combat, read from its text: the lines that are only
 * keywords, and the few sentences that say the same thing. An ability that is given for a
 * while, or to others, is not one the card has. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PlayAbilities = api;
})(globalThis, function () {
  "use strict";
  const WORDS = [
      "flying",
      "reach",
      "menace",
      "first strike",
      "double strike",
      "deathtouch",
      "trample",
      "lifelink",
      "indestructible",
      "vigilance",
      "defender",
      "haste",
      "shadow",
      "infect",
      "wither",
      "undying",
      "persist",
      "hexproof",
      "shroud",
      "flashback",
      "decayed",
    ],
    // What starts a line of keywords and does nothing in combat by itself.
    OTHERS = /^(flash|ward|prowess|convoke|delve|cascade|islandwalk|swampwalk|exalted|devoid|changeling|toxic)\b/;
  const COLORS = { white: "W", blue: "U", black: "B", red: "R", green: "G" };

  // "protection from red and from white", "protection from Zombies".
  function shieldsOf(part) {
    const [, rest] = /^protection from (.+)$/.exec(part) || [];
    if (!rest) return null;
    return rest.split(/\s*(?:,|\band\b)\s*(?:from\s+)?/).map((from) => {
      const kind = from.toLowerCase();
      return "protection from " + (COLORS[kind] || (/^each color|all colors$/.test(kind) ? "colors" : from));
    });
  }
  const SENTENCES = [
    [/^this creature can't block\.$/i, "can't block"],
    [/^this creature can't attack or block\.$/i, "can't block", "can't attack"],
    [/^this creature can't attack\.$/i, "can't attack"],
    [/^this creature can't be blocked\.$/i, "unblockable"],
    [/^this creature can block only creatures with flying\.$/i, "blocks flying only"],
  ];

  function read(text) {
    const found = new Set();
    for (const whole of (text || "").replace(/\s*\([^)]*\)/g, "").split("\n")) {
      const line = whole.trim(),
        parts = line
          .toLowerCase()
          .replace(/\.$/, "")
          .split(/[,;]\s*(?!from )/)
          .map((part) => part.trim());
      for (const [pattern, ...words] of SENTENCES) if (pattern.test(line)) for (const word of words) found.add(word);
      const known = (part) =>
        WORDS.includes(part) || OTHERS.test(part) || /^(protection|hexproof) from |^flashback\b/.test(part);
      if (!parts.every(known)) {
        // Something that happens when it deals, or is dealt, damage, or when it blocks.
        if (/combat damage|dealt damage|deals damage|becomes? blocked|\bblocks\b|prevent/i.test(line))
          found.add("text");
        continue;
      }
      parts.forEach((part, i) => {
        if (WORDS.includes(part)) found.add(part);
        else if (part.startsWith("flashback")) found.add("flashback");
        // The words after "protection from" keep their capitals: they may be a type.
        else
          for (const word of shieldsOf(
            line
              .replace(/\.$/, "")
              .split(/[,;]\s*(?!from )/)
              [i].trim()
              .replace(/^P/, "p"),
          ) || [])
            found.add(word);
      });
    }
    return [...found];
  }

  // Writes on each face of a kind of card what its text says.
  function mark(def, card) {
    const halves = card.card_faces?.length ? card.card_faces : [card];
    return {
      ...def,
      faces: def.faces.map((face, i) => ({ ...face, abilities: read(halves[i]?.oracle_text ?? card.oracle_text) })),
    };
  }
  return { WORDS, read, mark };
});
