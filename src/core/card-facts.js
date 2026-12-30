/* What a page about a deck needs to know of each card: its rules, both faces, what mana
 * it makes, where it may be played and what it costs. Made on the server from our copy of
 * the cards (server/cards.cjs), or in the browser from Scryfall when that copy is out. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CardFacts = factory();
})(globalThis, function () {
  "use strict";
  // The formats people play on paper. Their order is that of the letters in `legal`.
  const FORMATS = [
    "standard",
    "pioneer",
    "modern",
    "legacy",
    "vintage",
    "pauper",
    "premodern",
    "commander",
    "duel",
    "predh",
    "paupercommander",
  ];
  const LETTER = { legal: "l", restricted: "r", banned: "b" };
  const legalOf = (legalities) => FORMATS.map((format) => LETTER[legalities?.[format]] || "n").join("");

  // In cents. A printing that only exists in foil has the price of the foil.
  const cents = (...prices) => {
    const price = prices.find((one) => Number(one) > 0);
    return price ? Math.round(price * 100) : null;
  };
  const pricesOf = (prices) => ({
    usd: cents(prices?.usd, prices?.usd_foil, prices?.usd_etched),
    eur: cents(prices?.eur, prices?.eur_foil),
  });

  const TWO_SIDED = /^(transform|modal_dfc|reversible_card|double_faced_token)$/;
  const faceOf = (face) => ({
    name: face.name,
    type: face.type_line || "",
    cost: face.mana_cost || "",
    text: face.oracle_text || "",
    ...(face.power !== undefined && { power: face.power, toughness: face.toughness }),
    ...(face.loyalty !== undefined && { loyalty: face.loyalty }),
    ...(face.defense !== undefined && { defense: face.defense }),
  });
  const letters = (colors) => (colors || []).join("").toLowerCase();

  // `kept` has the prices and the formats when the card itself came without them.
  function of(card, kept = {}) {
    const faces = card.card_faces || [],
      front = faces[0] || card;
    return {
      id: card.id,
      oracle: card.oracle_id || front.oracle_id || "",
      name: card.name,
      type: card.type_line || front.type_line || "",
      cost: card.mana_cost || front.mana_cost || "",
      value: Number(card.cmc ?? front.cmc) || 0,
      colors: letters(card.colors || front.colors),
      identity: letters(card.color_identity),
      makes: letters(card.produced_mana),
      rarity: card.rarity || "",
      set: card.set || "",
      setName: card.set_name || "",
      number: card.collector_number || "",
      back: TWO_SIDED.test(card.layout || ""),
      faces: (faces.length ? faces : [card]).map(faceOf),
      tokens: (card.all_parts || [])
        .filter((part) => part.component === "token" || /^(Emblem|Dungeon)\b/.test(part.type_line || ""))
        .filter((part) => part.id !== card.id)
        .map((part) => part.id),
      legal: kept.legal ?? (card.legalities ? legalOf(card.legalities) : ""),
      ...(kept.usd !== undefined || !card.prices ? { usd: kept.usd ?? null, eur: kept.eur ?? null } : pricesOf(card.prices)),
    };
  }
  const isIn = (fact, format) => fact.legal?.[FORMATS.indexOf(format)] || "";

  return { FORMATS, of, legalOf, pricesOf, isIn };
});
