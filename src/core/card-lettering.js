/* Editions that print the name and the type line in letters of their own, and the free
 * font closest to each. `capitals` is for the ones with no small letters and `tall` for
 * those higher than usual, in capitals of the usual font. `start` is where the
 * name begins, when not in the usual place, and `base` the line it stands on, with its `center` for the ones
 * in the middle. `text` is the font of the rules, for those that change it too, a little smaller with a `size`
 * and `light` over a dark box that starts at `left`. Everything else is written in
 * the font of the names. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CardLettering = factory();
})(globalThis, function () {
  "use strict";
  const comic = {
      family: "Card Comic",
      weight: 700,
      capitals: true,
      start: [0.061],
      text: { family: "Card Comic", capitals: true, size: 0.84 },
    },
    SETS = {
      who: [{ family: "Card Gill", weight: 500, capitals: true }],
      spm: [comic],
      msh: [comic],
      tmt: [{ family: "Card Brush", weight: 400, capitals: true }],
      pip: [{ family: "Card Terminal", weight: 400 }],
      acr: [{ family: "Card Signs", weight: 600, capitals: true }],
      trk: [
        {
          family: "Card Starship",
          weight: 700,
          capitals: true,
          tall: 1.33,
          start: [0.079],
          text: { family: "Overpass" },
        },
        {
          family: "Card Console",
          weight: 400,
          capitals: true,
          tall: 1.27,
          start: [0.147],
          text: { family: "Card Console", capitals: true, light: true, left: 0.135 },
        },
      ],
      otp: [{ family: "Card Poster", weight: 400, capitals: true, tall: 1.45, center: 0.5, base: 0.143 }],
    };

  // The letterings that the name of this print may have, besides the usual one: a scan says
  // which, as only some cards of a set have them.
  const of = (print) => (print.frame_effects?.includes("showcase") && SETS[print.set]) || [];
  // The words as they are drawn in it.
  const inLetters = (text, lettering) => (lettering?.capitals ? text.toUpperCase() : text);

  return { of, inLetters };
});
