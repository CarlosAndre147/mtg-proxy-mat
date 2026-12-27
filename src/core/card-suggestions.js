/* What the list of cards under a search field shows: which names answer what was
 * typed, in what order, and the facts that tell one card from another. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CardSuggestions = factory();
})(globalThis, function () {
  "use strict";
  // Typed without accents, capitals or the marks a phone leaves out.
  const plain = (text) =>
    text
      .normalize("NFD")
      .replace(/[\u0300-\u036f'’,]/g, "")
      .toLowerCase()
      .trim();

  // 0 is the name itself, 1 starts with what was typed, 2 has it further on.
  const MISS = 3;
  function closeness(name, typed) {
    const whole = plain(name),
      wanted = plain(typed);
    if (whole === wanted) return 0;
    if (whole.startsWith(wanted)) return 1;
    return whole.includes(wanted) ? 2 : MISS;
  }
  const rowCloseness = (row, typed) =>
    Math.min(closeness(row.name, typed), closeness(row.english, typed));
  const matching = (rows, typed) =>
    rows.filter((row) => rowCloseness(row, typed) < MISS);
  // Same closeness keeps the order it came in.
  const order = (rows, typed) =>
    rows
      .map((row) => [rowCloseness(row, typed), row])
      .sort((a, b) => a[0] - b[0])
      .map(([, row]) => row);

  // The names in English, then the ones printed in the language of the cards.
  // What is already on the screen stays where it is, so the second answer only
  // adds rows below. Names that do not have the text come from a guess at a
  // typo, and are only worth showing when nothing else is.
  function merge(english, localized, typed, limit) {
    const first = matching(english, typed),
      known = new Set(first.map((row) => row.key)),
      rest = localized.filter((row) => !known.has(row.key)),
      rows = [...order(first, typed), ...order(rest, typed)];
    return (rows.length ? rows : english).slice(0, limit);
  }

  // Two equal faces are one name.
  function displayName(name) {
    const faces = name.split(" // ");
    return faces.length === 2 && faces[0] === faces[1] ? faces[0] : name;
  }
  function printedName(card) {
    const faces = (card.card_faces || []).map((f) => f.printed_name).filter(Boolean);
    return faces.length > 1 ? faces.join(" // ") : card.printed_name || faces[0] || null;
  }

  const hasScan = (card) =>
    card.image_status === "highres_scan" || card.image_status === "lowres";

  // With a picture on each side, the row tells of the side it shows.
  function facts(card, { token = false } = {}) {
    const twoSided = !card.image_uris && card.card_faces?.[0]?.image_uris,
      front = twoSided ? { ...card, ...card.card_faces[0] } : card;
    const type = [
      ...new Set(
        (front.type_line || "")
          .split(" // ")
          .map((side) => side.replace(/\bToken /, "").trim()),
      ),
    ].join(" // ");
    const found = {
      type: type === "Card" ? "" : type,
      cost: front.mana_cost || "",
      image: (hasScan(card) && front.image_uris?.small) || "",
    };
    if (!token) return found;
    // Tokens that share a name differ in these.
    const stats = front.power === undefined ? "" : `${front.power}/${front.toughness}`,
      colors = front.colors || [];
    return {
      ...found,
      stats,
      colors: colors.length || !stats ? colors : ["C"],
      rules: (front.oracle_text || "")
        .replace(/\s*\([^)]*\)/g, "")
        .replace(/\s*\n\s*/g, " ")
        .trim(),
    };
  }

  return { plain, closeness, matching, order, merge, displayName, printedName, hasScan, facts };
});
