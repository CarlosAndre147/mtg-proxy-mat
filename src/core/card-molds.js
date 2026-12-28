/* Which molds (core/card-mold.js) each edition may have, and what is known about
 * them. The pictures are in img/molds: `mask` is white where the art is, `glass`
 * where it shows through a dark bar. `plate` is the row where a second name goes, when
 * it cannot be seen on the scan. All the measures are for a card of 672 x 936. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./molds-showcase.js"), require("./molds-full-art.js"), require("./molds-walkers.js"));
  else root.CardMolds = factory(root.ShowcaseMolds, root.FullArtMolds, root.WalkerMolds);
})(globalThis, function (ShowcaseMolds, FullArtMolds, WalkerMolds) {
  "use strict";

  // What lies over the text box: the power, and the stamp of the rares.
  const OVAL = [
    [293.5, 860],
    [298.5, 857.8],
    [303.5, 854.6],
    [308.5, 851.3],
    [313.5, 848.9],
    [318.5, 847],
    [323.5, 845.5],
    [328.5, 844.6],
    [337, 844],
    [345.5, 844.6],
    [350.5, 845.5],
    [355.5, 847],
    [360.5, 848.9],
    [365.5, 851.3],
    [370.5, 854.6],
    [375.5, 857.8],
    [380.5, 860],
  ];
  const TRIANGLE = [
    [288.5, 843.1],
    [387, 843.1],
    [379, 861],
    [294.5, 861],
  ];
  const POWER = [
    [529, 831.5],
    [525.4, 837.1],
    [523.2, 842.1],
    [521.9, 847.1],
    [521.1, 852.1],
    [521, 859.6],
    [521.1, 867.1],
    [521.9, 872.1],
    [523.2, 877.1],
    [525.4, 882.1],
    [529, 887.8],
    [628, 887.8],
    [631.6, 882.1],
    [633.8, 877.1],
    [635.1, 872.1],
    [635.9, 867.1],
    [636, 859.6],
    [635.9, 852.1],
    [635.1, 847.1],
    [633.8, 842.1],
    [631.6, 837.1],
    [628, 831.5],
  ];
  // The stamps themselves, for the cards whose art goes on under them.
  const OVAL_STAMP = Array.from({ length: 28 }, (_, i) => [
    337 + 29.3 * Math.cos((i * Math.PI) / 14),
    870.8 + 15.3 * Math.sin((i * Math.PI) / 14),
  ]);
  const TRIANGLE_STAMP = [
    [307, 855.8],
    [366, 855.8],
    [339, 889],
    [336.5, 889.8],
    [334, 889],
  ];

  // The sign of a card with two sides, a black disc at one end of its title bar, and the
  // frame around it, which goes on to that end.
  const SIGN_REACH = 30.5,
    signAt = (middle, way) => [
      ...Array.from({ length: 25 }, (_, i) => [
        middle + way * SIGN_REACH * Math.sin((i * Math.PI) / 24),
        72.2 - SIGN_REACH * Math.cos((i * Math.PI) / 24),
      ]),
      [middle - way * 34, 72.2 + SIGN_REACH],
      [middle - way * 34, 72.2 - SIGN_REACH],
    ],
    SIGNS = { front: signAt(66, 1), back: signAt(605.6, -1) };
  // The colour of a card without a cost, at the start of its type bar.
  const DOT = Array.from({ length: 24 }, (_, i) => [
    65 + 16 * Math.cos((i * Math.PI) / 12),
    553.5 + 16 * Math.sin((i * Math.PI) / 12),
  ]);
  // The front of a card that turns points to its other side with a tab on the right of
  // the box, which may have the power it will have there.
  const TAB = {
      outer: [
        [629, 765],
        [629, 781],
        [651.5, 804],
        [629, 826.5],
        [629, 830.5],
        [621, 830.5],
        [621, 765],
      ],
      inner: [
        [600, 784],
        [621, 784],
        [641, 804],
        [621, 824.5],
        [600, 824.5],
      ],
      line: [
        [625, 772],
        [630, 787],
        [636, 793],
        [642, 799],
        [646, 804],
        [642, 809],
        [636, 815],
        [630, 821],
      ],
      like: [625, 700],
      power: [578, 790, 622, 818],
    },
    ZONES = {
      title: [36, 42, 636, 102],
      type: [36, 524, 636, 584],
      box: [48, 584, 644, 867],
    },
    // The type bar hangs lower on the cards with little text.
    BAR = { bar: [505, 720], drops: [-30, 70] },
    EXTENDED = {
      ...BAR,
      plate: 101.5,
      accept: [[0.5, 0.75]],
      glass: "bar",
      lines: [
        [528, 2],
        [533, 2],
        [581, 2],
        [585, 2],
        [588, 3],
      ],
      zones: { type: ZONES.type },
      // The line around the type bar fades out on its way up.
      rise: [526, 556],
      fades: {
        side: 26,
        places: [
          { rows: [64, 116], like: 58 },
          { rows: [524, 582], like: 600, low: true },
        ],
      },
    },
    BORDERLESS = {
      ...BAR,
      plate: 101.5,
      // With enough of the type bar, the art may cover much of the title.
      accept: [
        [0.75, 0.85],
        [0.55, 0.9],
      ],
      dark: [110, 600, 560, 850],
      glass: "borderless",
      lines: [
        [519, 2],
        [521, 2],
        [526, 2],
        [528, 2],
        [532, 2],
        [580, 2],
        [586, 2],
      ],
      zones: ZONES,
      shapes: { power: POWER, oval: OVAL, triangle: TRIANGLE, ...SIGNS },
      onBar: { dot: DOT },
      tab: TAB,
      // Beside and under the text box, black unless the art goes down to the edge.
      border: [
        [16, 790, 20, 130],
        [636, 790, 20, 130],
        [250, 910, 170, 20],
      ],
    },
    OPEN = {
      ...BORDERLESS,
      open: true,
      over: { power: POWER, oval: OVAL_STAMP, triangle: TRIANGLE_STAMP },
      zones: { ...ZONES, foot: [40, 873, 634, 909] },
    };

  const MOLDS = {
    extended: EXTENDED,
    "extended-crown": EXTENDED,
    borderless: BORDERLESS,
    "borderless-crown": BORDERLESS,
    "borderless-open": OPEN,
    "borderless-open-crown": OPEN,
    // A spell of its own in the text box.
    prepare: { accept: 0.8, hold: 0.04 },
    ...ShowcaseMolds.MOLDS,
    ...FullArtMolds.MOLDS,
    ...WalkerMolds.MOLDS,
  };

  // The bars of these molds are kept clean of any art, one of each colour (img/molds).
  const BARS = {
    borderless: { kind: "plain", colours: "wubrga" },
    "borderless-crown": { kind: "crown", colours: "wubrgam" },
  };
  // The colour of the glass of the title bar in each, without what shows through it.
  const GLASS = {
    w: [144, 145, 130],
    u: [0, 112, 190],
    b: [56, 61, 59],
    r: [150, 29, 28],
    g: [0, 76, 62],
    a: [81, 117, 132],
    m: [150, 116, 44],
  };
  const glassOf = (bars) => GLASS[bars.length > 1 ? "m" : bars[0].at(-1)];
  // The names of the ones for a side: one, or two for a frame that goes from one colour to
  // another.
  function barsOf(print, side, name) {
    const face = print.card_faces?.[side] || print,
      { kind, colours } = BARS[name.replace("-open", "")] || {},
      own = (face.colors || print.colors || []).join("").toLowerCase(),
      type = face.type_line || print.type_line || "",
      wanted =
        own.length > 2
          ? "m"
          : own ||
            (/\bArtifact\b/.test(type) && !/\bLand\b/.test(type) ? "a" : "");
    return kind && wanted && [...wanted].every((one) => colours.includes(one))
      ? [...wanted].map((one) => `${kind}-${one}`)
      : [];
  }

  const LAYOUTS = new Set([
    "normal",
    "transform",
    "modal_dfc",
    "adventure",
    "mutate",
    "prototype",
  ]);

  // Frames of their own, close enough to be taken for one of the usual ones.
  const OTHER_SETS = new Set(["mps", "mp2"]);

  // The molds one side of an edition may have, by name. The scan says which it is.
  function of(print, side = 0) {
    if (!print) return [];
    const face = print.card_faces?.[side] || print,
      full = [...FullArtMolds.of(print, face), ...WalkerMolds.of(print, face)];
    return full.length ? full : [...usualOf(print, face), ...ShowcaseMolds.of(print)].filter(() => isUsual(print, face));
  }
  // Whether it works as most cards do: one name, one text box.
  function isUsual(print, face) {
    const type = face.type_line || print.type_line || "";
    return (
      print.frame === "2015" &&
      (LAYOUTS.has(print.layout || "normal") || print.layout === "prepare") &&
      !print.textless &&
      !/\b(planeswalker|battle|room|dungeon|basic)\b/i.test(type)
    );
  }
  function usualOf(print, face) {
    const effects = print.frame_effects || [],
      either = (name) =>
        effects.includes("legendary") || /\bLegendary\b/.test(face.type_line || print.type_line || "")
          ? [`${name}-crown`, name]
          : [name];
    if (OTHER_SETS.has(print.set)) return [];
    if (print.layout === "prepare") return ["prepare"];
    if (effects.includes("extendedart")) return either("extended");
    if (print.border_color === "borderless") return [...either("borderless"), ...either("borderless-open")];
    return [];
  }

  // What the card has over its text box, by the names of the shapes above.
  function shapesOn(print, side = 0) {
    const face = print.card_faces?.[side] || print,
      stamp = print.security_stamp;
    return [
      (face.power ?? (print.card_faces ? null : print.power)) != null &&
        "power",
      // Only the front has one.
      stamp &&
        !(side && /^(transform|modal_dfc)$/.test(print.layout)) &&
        (stamp === "triangle" ? "triangle" : "oval"),
      /^(transform|modal_dfc)$/.test(print.layout) && (side ? "back" : "front"),
      face.color_indicator?.length > 0 && "dot",
      print.frame_effects?.includes("legendary") && "legendary",
      (face.colors ?? print.colors)?.length === 2 && "pair",
      print.layout === "transform" && !side && "tab",
      print.layout === "transform" &&
        !side &&
        print.card_faces?.[1]?.power != null &&
        "tab-power",
    ].filter(Boolean);
  }

  // The names its set symbol goes by. The reprints of The List have the one of the set they
  // come from, which their numbers say: "ALA-250".
  function setsOn({ set, collector_number: number }) {
    return [`${set} ${number}`, set === "plst" ? number.split("-")[0].toLowerCase() : set];
  }

  // How many symbols are in its cost and in its rules, how many of these go side by side, the
  // colours they have, and how many slashes are among the words.
  function signsOn(print, side = 0) {
    const face = print.card_faces?.[side] || print,
      countOf = (text, sign) => text?.match(sign)?.length || 0;
    return {
      title: countOf(face.mana_cost, /{[^}]+}/g),
      box: countOf(face.oracle_text, /{[^}]+}/g),
      runs: (face.oracle_text?.match(/({[^}]+})+/g) || []).map((run) => run.split("{").length - 1),
      colours: (face.oracle_text?.match(/{[^}]+}/g) || []).join("").replace(/[^WUBRG]/g, ""),
      slashes: countOf(face.oracle_text?.replace(/{[^}]+}/g, ""), /\//g),
    };
  }

  return { MOLDS, of, shapesOn, setsOn, signsOn, barsOf, glassOf, SIGNS };
});
