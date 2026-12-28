/* The planeswalkers whose art has a window of its own (core/walker-frame.js), and what is
 * known of each from its data alone. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.WalkerMolds = factory();
})(globalThis, function () {
  "use strict";
  // The name CardMolds.of gives for them.
  const NAME = "walker";
  // Those drawn in some other way.
  const OTHER = /^(showcase|inverted|etched|extendedart|fullart|shatteredglass)$/;
  // Playtest cards, with frames of paper.
  const OTHER_SETS = new Set(["cmb1", "cmb2", "mb2", "punk", "unk"]);

  function of(print, face) {
    return print.frame === "2015" &&
      print.border_color === "black" &&
      /^(normal|transform|modal_dfc)$/.test(print.layout || "normal") &&
      /\bPlaneswalker\b/.test(face.type_line || print.type_line || "") &&
      !print.full_art &&
      !print.textless &&
      !print.frame_effects?.some((effect) => OTHER.test(effect)) &&
      !OTHER_SETS.has(print.set)
      ? [NAME]
      : [];
  }

  // The type line as it is printed: they are legendary since Ixalan, and the cards before it
  // do not say so. Null for a language whose line is not known.
  function typeOn(print, side, english) {
    const face = print.card_faces?.[side] || print,
      printed = face.printed_type_line || (!side && print.printed_type_line);
    if (printed) return printed;
    if ((print.lang || "en") !== "en") return null;
    return print.released_at < "2017-09-29" && print.set !== "plst" ? english.replace(/^Legendary /, "") : english;
  }

  return { NAME, of, typeOn };
});
