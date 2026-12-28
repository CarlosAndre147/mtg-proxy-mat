/* The preconstructed decks in the groups a player thinks of. MTGJSON has more than thirty
 * types of product; a new one goes to the last group until it is given a place here. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PreconModes = factory();
})(globalThis, function () {
  "use strict";
  /* `by` is what parts the list: the year, or the product the decks came in. `boxes` are the
   * types sold together, whose decks are shown as one thing. */
  const MODES = [
    { key: "commander", path: "/precons", by: "year", types: ["Commander Deck"] },
    {
      key: "constructed",
      path: "/precons/standard-pioneer",
      by: "year",
      types: ["Challenger Deck", "Pioneer Challenger Deck", "Event Deck", "Modern Event Deck", "Brawl Deck"],
    },
    { key: "duel", path: "/precons/duel-decks", by: "set", boxes: true, types: ["Duel Deck", "Clash Pack"] },
    {
      key: "starter",
      path: "/precons/starter-decks",
      by: "set",
      boxes: true,
      types: ["Starter Kit", "Spellslinger Starter Kit", "Welcome Deck", "Sample Deck", "Starter Deck", "Beginner Box", "Duel Of The Planeswalkers Deck"],
    },
    { key: "jumpstart", path: "/precons/jumpstart", by: "set", small: true, types: ["Jumpstart", "Halfdeck"] },
    {
      key: "sets",
      path: "/precons/set-decks",
      by: "set",
      types: ["Planeswalker Deck", "Intro Pack", "Theme Deck", "Guild Kit", "Enhanced Deck", "Advanced Deck"],
    },
    {
      key: "multiplayer",
      path: "/precons/multiplayer",
      by: "set",
      types: ["Game Night Deck", "Archenemy Deck", "Planechase Deck", "Challenge Deck"],
    },
    { key: "champions", path: "/precons/world-championship", by: "set", types: ["World Championship Deck", "Pro Tour Deck"] },
    { key: "special", path: "/precons/special-decks", by: "set", types: ["Premium Deck", "Dandan Deck"] },
  ];
  const byType = new Map(MODES.flatMap((mode) => mode.types.map((type) => [type, mode.key])));
  // A handful of cards to add to a deck or to show how a turn goes is not one.
  const NOT_DECKS = new Set(["Demo Deck", "Advanced Pack"]);

  // A box set is mostly cards to collect. The beginner boxes are decks to learn with.
  const typeOf = ({ type, name }) => (type === "Box Set" && /^Beginner Box\b/.test(name) ? "Beginner Box" : type);
  // The mode of a deck, or null when it is not one to play with.
  function modeOf(deck) {
    const type = typeOf(deck);
    if (byType.has(type)) return byType.get(type);
    if (type === "Box Set" || NOT_DECKS.has(type) || deck.count < 20 || deck.count > 120) return null;
    return "special";
  }
  return { MODES, typeOf, modeOf };
});
