/* The planeswalkers whose art has a window of its own (core/walker-frame.js), and what is
 * known of each from its data alone. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.WalkerMolds = factory();
})(globalThis, function () {
  "use strict";
  // The name CardMolds.of gives for them.
  const NAME = "walker";
  // On these a dark text box hides the art, and nothing of it is over the frame: a window is all
  // it takes, as on the other showcases. The etched ones have it in two heights, and the page of
  // the Prosperity Post is lower than on the cards that are no planeswalkers.
  const MOLDS = {
    "walker-etched-short": { guides: "walker-etched-short", accept: 0.75 },
    "walker-etched-tall": { guides: "walker-etched-tall", accept: 0.75 },
    "walker-news": { accept: 0.9 },
  };
  const ETCHED = ["walker-etched-short", "walker-etched-tall"];
  // Those drawn in some other way.
  const OTHER = /^(showcase|inverted|etched|extendedart|fullart|shatteredglass)$/;
  // Playtest cards, with frames of paper.
  const OTHER_SETS = new Set(["cmb1", "cmb2", "mb2", "punk", "unk"]);

  // Those without a border that have the same frame on the art: not the black ones of a set of
  // Phyrexia, nor the ones with something else at their foot.
  const OPEN_OTHER = /^(showcase|etched|extendedart|fullart|shatteredglass)$/;
  const OPEN_OTHER_SETS = new Set(["one", "otp"]);
  // With their name out of the bar, the art over the symbol of the set, a frame that shines on the
  // scan in colours it does not have, or a foot too dotted to tell the credits from it. One has
  // it on one side only, where the art goes over the abilities too.
  const OPEN_OTHER_PRINTS = new Set(
    "sld 232|sld 1619|sld 1622|sld 399|sld 1143|sld 1244|sld 1245|sld 1246|unf 526|unf 527|mh3 470|mh3 471|tdm 382:0".split(
      "|",
    ),
  );
  const isOpen = (print) => print.border_color === "borderless";

  const isOther = (print, face) =>
    ["", `:${print.card_faces?.indexOf(face)}`].some((side) =>
      OPEN_OTHER_PRINTS.has(`${print.set} ${print.collector_number}${side}`),
    );

  // The molds of the ones with a plain window.
  function windowOf(print, face) {
    if (print.frame !== "2015" || !/\bPlaneswalker\b/.test(face.type_line || print.type_line || "")) return [];
    const effects = print.frame_effects || [];
    if (effects.includes("etched") && effects.includes("inverted") && print.border_color === "black") return ETCHED;
    return print.set === "otp" ? ["walker-news"] : [];
  }

  // Scans of the frame of 2003 with letters too faint to be told from the art behind the glass.
  const FAINT = new Set(["ths 209 pt", "jou 145 de"]);

  function of(print, face) {
    const own = windowOf(print, face);
    if (own.length) return own;
    if (isOpen(print))
      return print.frame === "2015" &&
        /^(normal|transform|reversible_card)$/.test(print.layout || "normal") &&
        /\bPlaneswalker\b/.test(face.type_line || print.type_line || "") &&
        !print.full_art &&
        !print.textless &&
        print.security_stamp !== "triangle" &&
        // These have a plate of their own under the bar.
        !(face.flavor_name || print.flavor_name) &&
        !print.frame_effects?.some((effect) => OPEN_OTHER.test(effect)) &&
        !OPEN_OTHER_SETS.has(print.set) &&
        !isOther(print, face)
        ? [NAME]
        : [];
    return /^20(15|03)$/.test(print.frame) &&
      print.border_color === "black" &&
      // The art shows through all of this one.
      !(print.frame === "2003" && !(face.colors || print.colors)?.length) &&
      /^(normal|transform|modal_dfc)$/.test(print.layout || "normal") &&
      /\bPlaneswalker\b/.test(face.type_line || print.type_line || "") &&
      !print.full_art &&
      !print.textless &&
      !print.frame_effects?.some((effect) => OTHER.test(effect)) &&
      !OTHER_SETS.has(print.set) &&
      !FAINT.has(`${print.set} ${print.collector_number} ${print.lang}`)
      ? [NAME]
      : [];
  }

  // Whether the art hides letters of the name or of the type line, where the scan alone does not
  // tell: a thin strand over a word, or art that only comes close to it.
  const listed = (...lists) => new Set(lists.join("|").split("|"));
  const HIDDEN = {
    name: {
      true: listed(
        "2x2 333|2x2 573|2xm 333|afr 283|blc 97|bro 293|dmu 374|ecl 284|eld 272|eoe 287|fra 308|fra 309|iko 278",
        "m21 282|med GR2|med GR5|med WS7|mom 320|neo 303|neo 305|neo 306|rvr 445|sld 400|slp 55|snc 282|snc 283|spg 14",
        "znr 283|ddh 42",
      ),
      false: listed(
        "blc 73|clb 364|frc 1|med GR1|mid 278|sld 1699|tdm 382|znr 281",
        // And those of the frame of 2003.
        "ddm 1|zen 120|gtc 13|som 94|ddi 44|dka 142|ddk 1|m14 132|roe 21|isd 181|plst ISD-181|mbs 97|m14 102|m13 97",
        "som 135|ddf 1|dd2 34|ddh 1",
      ),
    },
    type: { true: listed("slp 42|sld 1184|sld 1421|sld 1421★"), false: listed("afr 283|dd2 34") },
  };
  // Art over the title that is as light or as dark as the bar, on a card of 672 x 936.
  const SPOTS = {
    "ddh 1": [[311, 58, 400, 90]],
    "m14 132": [[208, 73, 236, 90]],
    "isd 181:1": [[233, 74, 270, 95]],
    "plst ISD-181:1": [[233, 74, 270, 95]],
  };
  function hiddenOn(print, side = 0) {
    if ((print.lang || "en") !== "en") return {};
    const id = `${print.set} ${print.collector_number}`,
      known = {};
    for (const part of ["name", "type"])
      for (const answer of [true, false]) if (HIDDEN[part][answer].has(id)) known[part] = answer;
    const spots = SPOTS[side ? `${id}:${side}` : id];
    return spots ? { ...known, spots } : known;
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

  return { NAME, MOLDS, of, isOpen, hiddenOn, typeOn };
});
