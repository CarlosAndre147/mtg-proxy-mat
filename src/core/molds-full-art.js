/* Tokens, full art lands and the Future frame (core/card-molds.js). The scans of these
 * are a little stretched against each other, so each side is found on its own, by
 * profiles of its lines (`guides`, in img/molds/guides.json). `shade` is the light and
 * the shadow of the frame on the art, and `bars` the panes that let some of it through. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FullArtMolds = factory();
})(globalThis, function () {
  "use strict";
  // The type bar is higher on the tokens with rules: `plain` ones have none.
  const TOKEN_BARS = {
      plain: [{ inside: [54, 53, 618, 94] }, { inside: [54, 773.75, 618, 814.25], symbol: 545 }],
      text: [
        { inside: [54, 53, 618, 94] },
        { inside: [54, 639.5, 618, 680], symbol: 545 },
        { inside: [53, 696.5, 618, 860], corner: [517, 828], reach: 60, text: true },
      ],
      tall: [
        { inside: [54, 53, 618, 94] },
        { inside: [54, 535, 618, 575.5], symbol: 545 },
        { inside: [53, 592, 618, 860], corner: [517, 828], reach: 60, text: true },
      ],
    },
    DISC_BARS = [{ inside: [54, 53, 618, 94] }, { inside: [124, 798.5, 618, 838], symbol: 545 }],
    LAND_BARS = [{ inside: [54, 53, 618, 94] }, { inside: [54, 798.5, 618, 838], symbol: 545 }];

  const MOLDS = {
    // Rounded at the top, of the first 2015 tokens.
    "token-arch": { accept: 0.62 },
    "token-arch-text": { accept: 0.72 },
    "token-arch-tall": { accept: 0.75 },
    // The oval window of 2003 to 2014.
    "token-oval": { accept: 0.66 },
    "token-oval-text": { accept: 0.68 },
    // The mana symbol of the land in a disc, or none.
    "basic-disc": { accept: 0.64, bars: DISC_BARS },
    "basic-bar": { accept: 0.62, bars: LAND_BARS },
    "basic-center": { accept: 0.65, sets: ["bro"] },
    "basic-zendikar": { accept: 0.7, sets: ["bfz", "ogw", "akh", "hou", "znr"], shade: null },
    "basic-zendikar-round": { accept: 0.6, sets: ["zen", "j14"], shade: null },
    future: {
      accept: 0.68,
      bars: [
        {
          inside: [144, 88, 490, 107.5],
          letters: [60, 102],
          shape: [
            [146, 106],
            [172, 95],
            [205, 87],
            [432, 87],
            [432, 91],
            [460, 98.7],
            [485, 106],
            [489, 109],
            [142, 109],
          ],
        },
        {
          inside: [128, 111, 530, 119],
          letters: [0, 0],
          shape: [
            [134, 110],
            [496, 110],
            [523, 119],
            [126, 119],
          ],
        },
        { inside: [574, 520.5, 611, 533], letters: [0, 0] },
        {
          inside: [150, 520.5, 582, 583],
          letters: [533, 574],
          shape: [
            [171, 519],
            [196, 545],
            [214, 560],
            [238, 576],
            [238, 590],
            [600, 590],
            [600, 519],
          ],
        },
        {
          inside: [274, 587.5, 606, 628],
          text: true,
          dark: true,
          shape: [
            [262, 583],
            [278, 591.7],
            [306, 602.5],
            [337, 611.7],
            [363, 618],
            [390, 623],
            [420, 626.3],
            [450, 627.3],
            [482, 626.2],
            [513, 622.3],
            [537, 616.8],
            [560, 609],
            [580, 599.5],
            [598, 588.5],
            [604, 583],
          ],
        },
      ],
      pips: {
        spots: [
          [106, 155.5],
          [80.5, 213],
          [71.5, 279.5],
          [70, 346],
          [83, 418],
          [124, 486],
        ],
        r: 25,
      },
    },
  };
  for (const [kind, bars] of Object.entries(TOKEN_BARS)) {
    MOLDS[`token-${kind}`] = { accept: 0.55, bars };
    MOLDS[`token-${kind}-legend`] = { accept: 0.73, bars };
  }
  MOLDS["token-tall"].accept = 0.62;
  for (const [name, mold] of Object.entries(MOLDS)) {
    mold.guides = name;
    if (mold.shade === undefined) mold.shade = name;
  }
  // The same with the stamp of the rares cut out of it.
  for (const name of ["token-plain", "token-plain-legend", "basic-disc", "basic-bar"])
    MOLDS[`${name}-stamp`] = { ...MOLDS[name] };
  for (const name of ["basic-disc", "basic-bar"]) MOLDS[`${name}-oval`] = { ...MOLDS[name] };

  // White letters over the art, and branches painted over the frame.
  const OTHER_TOKENS = { sld: ["148", "149", "150", "151", "152"] },
    OTHER_LANDS = ["fic"];

  function tokensOf(print, { name = "" }) {
    if (print.textless || /^Incubator/.test(name) || OTHER_TOKENS[print.set]?.includes(print.collector_number))
      return [];
    if (print.frame !== "2003" && print.frame !== "2015") return [];
    const legend = print.frame_effects?.includes("legendary") ? "-legend" : "",
      stamp = print.security_stamp;
    return [
      stamp !== "oval" && `token-plain${legend}${stamp === "triangle" ? "-stamp" : ""}`,
      `token-text${legend}`,
      `token-tall${legend}`,
      "token-arch",
      "token-arch-text",
      "token-arch-tall",
      "token-oval",
      "token-oval-text",
    ].filter(Boolean);
  }
  function landsOf(print) {
    if (OTHER_LANDS.includes(print.set)) return [];
    const stamp = print.security_stamp ? (print.security_stamp === "triangle" ? "-stamp" : "-oval") : "";
    return [
      `basic-disc${stamp}`,
      `basic-bar${stamp}`,
      ...["basic-center", "basic-zendikar", "basic-zendikar-round"].filter((name) =>
        MOLDS[name].sets.includes(print.set),
      ),
    ];
  }

  // The ones a side of an edition may have, by name.
  function of(print, face) {
    const layout = print.layout || "normal",
      type = face.type_line || print.type_line || "";
    if (print.frame_effects?.includes("showcase") || /\bPlaneswalker\b/.test(type)) return [];
    if (/^(token|double_faced_token)$/.test(layout)) return tokensOf(print, face);
    if (/\bBasic\b.*\bLand\b/.test(type))
      return print.full_art && /^(normal|reversible_card)$/.test(layout) ? landsOf(print) : [];
    return print.frame === "future" && layout === "normal" && !print.textless ? ["future"] : [];
  }

  return { MOLDS, of };
});
