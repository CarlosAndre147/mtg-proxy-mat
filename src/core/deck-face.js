/* What a deck is told apart by at a glance: the cards that lead it, its colors and how
 * much its cards cost. */
(function (root, factory) {
  if (typeof module === "object" && module.exports)
    module.exports = factory(require("./core.js"), require("./custom-art.js"));
  else root.DeckFace = factory(ProxyCore, CustomArt);
})(globalThis, function (Core, CustomArt) {
  "use strict";
  const WUBRG = ["W", "U", "B", "R", "G"],
    TOP_COST = 7, // the last column has this cost and every higher one
    ENOUGH = 12; // spells a deck needs for its costs to say anything

  const dataOf = (card) => card.english || card.card || card;
  const isPlayed = (card) => !["sideboard", "maybeboard", "tokens"].includes(Core.cardCategory(card));

  // The commanders, or the first card of a deck without one.
  function leadersOf(deck) {
    const cards = deck.cards || [],
      commanders = cards.filter((card) => Core.cardCategory(card) === "commander");
    return commanders.length ? commanders : cards.slice(0, 1);
  }
  // The names on the front of those cards: the one the person gave, when there is one.
  const namesOf = (deck) => leadersOf(deck).map((card) => CustomArt.nameOf(card).split(" // ")[0]);

  // The color identity of the commanders, or the colors of the spells of the deck.
  function colorsOf(deck) {
    const [first] = leadersOf(deck);
    if (!first) return [];
    const led = Core.cardCategory(first) === "commander",
      from = led ? leadersOf(deck) : deck.cards.filter((card) => isPlayed(card) && !Core.isLand(card)),
      found = new Set(
        from.flatMap((card) => {
          const data = dataOf(card);
          return led ? data.color_identity || [] : data.colors || data.card_faces?.[0]?.colors || [];
        }),
      );
    if (!from.length) return [];
    return found.size ? WUBRG.filter((color) => found.has(color)) : ["C"];
  }

  // How many spells there are of each cost, from 0 up; null when they are too few.
  function curveOf(deck) {
    const columns = Array(TOP_COST + 1).fill(0);
    for (const card of deck.cards || []) {
      const { cmc } = dataOf(card);
      if (cmc === undefined || !isPlayed(card) || Core.isLand(card)) continue;
      columns[Math.min(TOP_COST, Math.floor(cmc))] += card.qty || 1;
    }
    return columns.reduce((all, n) => all + n, 0) < ENOUGH ? null : columns;
  }

  return { TOP_COST, leadersOf, namesOf, colorsOf, curveOf };
});
