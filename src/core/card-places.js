/* Where the words are on each kind of card: sagas, split cards, battles, classes
 * and the rest. A card is one or more views, each of them the scan turned until
 * its text is upright, and a view has bars (a name, a type line) and boxes (rules
 * text). All measures are fractions of the turned view, taken on several scans of
 * each kind; core/card-scan.js and core/text-scan.js find the letters themselves. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./custom-art.js"), require("./card-parts.js"));
  else root.CardPlaces = factory(root.CustomArt, root.CardParts);
})(globalThis, function (CustomArt, CardParts) {
  "use strict";

  /* ---- Texts in pieces ---- */

  const linesOf = (text) => CardParts.linesOf(CardParts.plain(text)),
    plain = (text) => linesOf(text).map((line) => ({ text: line }));
  // What a person wrote goes in the parts of the `printed` text (core/card-parts.js),
  // each with as many paragraphs as it has there.
  const partsIn = (kind, text, printed) => (printed === undefined ? [] : CardParts.read(kind, text, printed)),
    paragraphs = (parts) =>
      parts.flatMap(({ text, rows }) => CardParts.dealt(linesOf(text), rows)).map((line) => ({ text: line }));

  // "II, III — Draw a card." The numbers are pictures on the card.
  const CHAPTER = /^[IVX]+(?:\s*[,、，]\s*[IVX]+)*\s*[—–―-]\s*/;
  // Before the first chapter, the chapters, and what a creature has after them.
  function sagaPieces(text, printed) {
    const pieces = { before: [], chapters: [], after: [] },
      parts = partsIn("saga", text, printed),
      of = (type) => parts.filter((part) => part.type === type);
    if (parts.length)
      return {
        before: paragraphs(of("top")),
        chapters: of("chapter").map((part) => ({ text: part.text })),
        after: paragraphs(of("after")),
      };
    for (const line of linesOf(text))
      if (CHAPTER.test(line)) pieces.chapters.push({ text: line.replace(CHAPTER, "") });
      // The options of a chapter.
      else if (line.startsWith("•") && pieces.chapters.length)
        pieces.chapters.at(-1).text += "\n" + line;
      else (pieces.chapters.length ? pieces.after : pieces.before).push({ text: line });
    return pieces;
  }

  // "{1}{G}: Level 2" is a heading, with its two ends apart.
  const headed = (cost, level) => ({ text: cost + ":", end: level });
  function classPieces(text, printed) {
    const parts = partsIn("class", text, printed);
    if (parts.length)
      return parts.flatMap((part) => [
        ...(part.type === "level" ? [headed(part.cost, part.word)] : []),
        ...paragraphs([part]),
      ]);
    return linesOf(text).map((line) => {
      const [, cost, level] = CardParts.LEVEL_UP.exec(line) || [];
      return cost ? headed(cost, level) : { text: line };
    });
  }
  // The word before each part of a case is written along with it.
  function casePieces(text, printed) {
    const parts = partsIn("case", text, printed);
    if (!parts.length) return plain(text);
    return parts.flatMap((part) => {
      const pieces = paragraphs([part]);
      if (part.word) pieces[0].text = part.word + part.dash + pieces[0].text;
      return pieces;
    });
  }

  // What a leveler says at each level: under each heading comes its strength.
  function levelPieces(text, printed) {
    const parts = partsIn("leveler", text, printed);
    if (parts.length) return parts.map((part) => ({ text: part.text, none: !part.rows }));
    const levels = [[]],
      lines = linesOf(text);
    lines.forEach((line, i) => {
      if (/^[\d*+]+\/[\d*+]+$/.test(line)) return;
      if (/^[\d*+]+\/[\d*+]+$/.test(lines[i + 1] || "")) levels.push([]);
      else levels.at(-1).push(line);
    });
    return levels.map((level) => ({ text: level.join("\n") }));
  }

  // "12+ | Draw a card." The number is on a disc beside the text.
  const CHARGE = /^\d+\+\s*[|｜]\s*/;
  function stationPieces(text, printed) {
    const parts = partsIn("station", text, printed);
    if (parts.length)
      return parts.flatMap((part) => paragraphs([part]).map((piece) => ({ ...piece, beside: part.type === "charge" })));
    // What else a charge gives goes under it, clear of the disc as well.
    const lines = linesOf(text),
      first = lines.findIndex((line) => CHARGE.test(line));
    return lines.map((line, i) => ({
      text: line.replace(CHARGE, ""),
      beside: first >= 0 && i >= first,
    }));
  }

  // The cost and the strength of a prototype are on the card, not in its text.
  function prototypePieces(text, printed) {
    const [own, others] = partsIn("prototype", text, printed);
    if (own) return { first: [{ text: own.text }], rest: others ? plain(others.text) : [] };
    const [first = "", ...rest] = linesOf(text);
    return {
      first: [{ text: first.replace(/\s*(?:\{[^}]+\})+\s*[—–―-]\s*\d+\/\d+/, "") }],
      rest: rest.map((line) => ({ text: line })),
    };
  }

  /* ---- Bars and boxes ---- */

  const TALL = 936 / 672;
  // A bar with a dark line above it, `line`, that is looked for on the scan.
  const bar = (what, face, line, more = {}) => ({
    kind: "bar",
    what,
    face,
    lines: [].concat(line),
    height: 0.0565,
    base: what === "name" ? 0.0405 : 0.0395,
    cap: what === "name" ? 0.026 : 0.0225,
    // Whether the symbol of the set is at its end.
    symbol: what === "type",
    start: 0.0872,
    end: 0.925,
    coin: 0.052,
    ...more,
  });
  // The same bar on a card that lies on its side.
  const wide = (what, face, line, more = {}) =>
    bar(what, face, line, {
      height: 0.0565 * TALL,
      base: (what === "name" ? 0.0405 : 0.0395) * TALL,
      cap: (what === "name" ? 0.026 : 0.0225) * TALL,
      coin: 0.0373,
      ...more,
    });
  // A strip without a line of its own: where its middle is says it all.
  const strip = (what, face, middle, start, end, coin = 0.043) =>
    bar(what, face, [], {
      plaque: false,
      // Right over the capitals: the edge of the bar is not far above.
      top: middle - 0.0145,
      height: 0.033,
      base: 0.0145 + 0.0095,
      cap: 0.019,
      symbol: false,
      pale: "#faf6e8",
      start,
      end,
      coin,
    });
  const box = (face, area, more = {}) => {
    const [left, top, right, bottom] = area;
    return {
      kind: "box",
      face,
      area,
      text: [left + 0.011, top + 0.009, right - 0.01, bottom - 0.007],
      size: 0.0338,
      avoid: [],
      ...more,
    };
  };
  const lying = (face, area, more) => box(face, area, { size: 0.0338 * TALL, ...more });

  const POWER = [0.765, 0.8885, 1, 1],
    SEAL = [0.452, 0.899, 0.548, 1];
  const upright = (parts) => ({ turn: 0, parts });

  // The small plate with the printed name goes over the picture, never over the text.
  const ART_RIGHT = { middle: 0.7095, room: 0.39 };
  function saga(face, text, { start, print, printed, other }) {
    const pieces = sagaPieces(text, printed);
    if (CardParts.isBrief(print)) pieces.before = [];
    if (!pieces.chapters.length) return null;
    // The pages of a comic have each chapter in a panel of its own, on every card elsewhere.
    if (print.layout === "saga" && print.border_color === "borderless" && print.frame_effects?.includes("showcase"))
      return [upright([bar("name", 0, 0.0481, { start, plaque: ART_RIGHT }), bar("type", 0, 0.8451)])];
    const chapters = { left: 0.131 };
    // Creatures have their type higher up, and more text under it.
    if (pieces.after.length || face.power != null)
      return [
        upright(
          [
            bar("name", 0, 0.0481, {
              start,
              plaque: { ...ART_RIGHT, ...(pieces.before.length && { top: 0.2086 }) },
            }),
            bar("type", 0, 0.7639),
            pieces.before.length &&
              box(0, [0.0745, 0.115, 0.9255, 0.2085], { pieces: pieces.before, centered: true }),
            box(0, [0.0745, pieces.before.length ? 0.216 : 0.115, 0.496, 0.755], {
              pieces: pieces.chapters,
              rows: true,
              text: [0.131, pieces.before.length ? 0.222 : 0.121, 0.488, 0.75],
              avoid: [[0, 0, 0.121, 1]],
            }),
            pieces.after.length &&
              box(0, [0.0745, 0.8285, 0.9255, 0.925], {
                pieces: pieces.after,
                centered: true,
                avoid: [POWER, SEAL],
              }),
          ].filter(Boolean),
        ),
      ];
    return [
      upright([
        bar("name", 0, 0.0481, { start, plaque: ART_RIGHT }),
        bar("type", 0, 0.8451),
        box(0, [0.0745, 0.115, 0.496, 0.8365], {
          pieces: [
            ...pieces.before,
            ...pieces.chapters.map((piece) => ({ ...piece, ...chapters })),
          ],
          rows: true,
          text: [0.0865, 0.122, 0.488, other ? 0.794 : 0.832],
          // The numbers of the chapters. What is said before them can go on beside the
          // ribbon they hang from, as far as `ribbon`.
          avoid: [
            [0, pieces.before.length ? 0.296 : 0.115, 0.121, 1],
            // How strong the other side is.
            ...(other ? [[0, 0.795, 0.155, 1]] : []),
          ],
          ...(pieces.before.length && { leads: pieces.before.length, ribbon: 0.084 }),
        }),
      ]),
    ];
  }

  function column(face, pieces) {
    return [
      upright([
        bar("name", 0, 0.0481, { plaque: { middle: 0.288, room: 0.39 } }),
        bar("type", 0, 0.8451),
        box(0, [0.5015, 0.115, 0.9235, 0.8365], {
          pieces,
          rows: true,
          text: [0.5095, 0.12, 0.914, 0.833],
        }),
      ]),
    ];
  }

  function leveler(face, text, frame, printed) {
    const old = frame === "2003",
      rows = old ? [0.632, 0.718, 0.8066, 0.902] : [0.632, 0.7197, 0.8158, 0.91],
      start = old ? 0.0985 : 0.085,
      beside = old ? 0.247 : 0.204,
      [first, second, third] = levelPieces(text, printed);
    if (!third) return null;
    const level = (piece, row, left) =>
      (piece.none === undefined ? piece.text : !piece.none) &&
      box(0, [left - 0.009, rows[row], old ? 0.7435 : 0.766, rows[row + 1]], {
        pieces: plain(piece.text),
        text: [left, rows[row] + 0.004, old ? 0.732 : 0.75, rows[row + 1] - 0.004],
        size: 0.03,
      });
    return [
      upright(
        [
          bar("name", 0, old ? 0.0518 : 0.0481, old ? { start: 0.089 } : {}),
          bar("type", 0, old ? 0.5641 : 0.563, old ? { start } : {}),
          level(first, 0, start),
          level(second, 1, beside),
          level(third, 2, beside),
        ].filter(Boolean),
      ),
    ];
  }

  function flip(texts, frame) {
    const late = frame === "2015",
      half = (face, name, type, end) => [
        bar("name", face, name, { start: late ? 0.0872 : 0.083, plaque: false }),
        box(face, [0.076, name + 0.0605, 0.924, type - 0.003], {
          pieces: plain(texts[face]),
          size: 0.0325,
          text: [late ? 0.0865 : 0.0965, name + 0.071, 0.914, type - 0.009],
        }),
        bar("type", face, type, {
          start: late ? 0.0872 : 0.083,
          end,
          symbol: !face,
        }),
      ];
    return late
      ? [
          upright(half(0, 0.0321, 0.2318, 0.795)),
          { turn: 180, parts: half(1, 0.1111, 0.3088, 0.8) },
        ]
      : [
          upright(half(0, 0.0588, 0.2489, 0.8)),
          { turn: 180, parts: half(1, 0.0929, 0.2778, 0.8) },
        ];
  }

  const aftermath = (texts) => [
    upright([
      bar("name", 0, 0.0481),
      bar("type", 0, 0.3429),
      box(0, [0.0745, 0.4085, 0.9255, 0.5455], { pieces: plain(texts[0]) }),
    ]),
    {
      turn: 270,
      parts: [
        wide("name", 1, 0.0729, { start: 0.565, end: 0.912, plaque: "bar" }),
        wide("type", 1, 0.4583, { start: 0.5645, end: 0.895 }),
        lying(1, [0.558, 0.552, 0.918, 0.93], {
          pieces: plain(texts[1]),
          text: [0.5665, 0.56, 0.911, 0.925],
        }),
      ],
    },
  ];

  const battle = (texts) => [
    {
      turn: 90,
      parts: [
        wide("name", 0, 0.0461, { start: 0.186, end: 0.945 }),
        wide("type", 0, 0.5785, { start: 0.1275, end: 0.945 }),
        lying(0, [0.119, 0.672, 0.915, 0.953], {
          pieces: plain(texts[0]),
          text: [0.1285, 0.678, 0.897, 0.945],
          size: 0.043,
          // How strong the other side is, and how much it takes to defeat it.
          avoid: [
            [0.881, 0.808, 1, 0.8485],
            [0.901, 0.862, 1, 1],
          ],
        }),
      ],
    },
  ];

  function halves(card, texts, frame, printed) {
    if (texts.length !== 2 || frame === "1997") return null;
    const room = /\bRoom\b/.test(card.type_line),
      fuse = !room && card.keywords?.includes("Fuse"),
      late = frame === "2015" && !fuse,
      name = room ? 0.0486 : late ? 0.064 : 0.063,
      type = late ? 0.5402 : fuse ? 0.5595 : 0.5625,
      small = { height: 0.0545, base: 0.038, cap: 0.0235 },
      sides = late
        ? [
            [0.1035, 0.49],
            [0.5595, 0.953],
          ]
        : [
            [0.057, 0.476],
            [0.537, 0.955],
          ],
      top = room ? 0.7 : late ? 0.602 : 0.626,
      bottom = late ? 0.957 : fuse ? 0.822 : 0.896,
      drawn = [];
    // Each half says it, and the card has it once.
    const shared = room ? /^\(/ : fuse ? /\(/ : null,
      own = texts.map((text) => linesOf(text)),
      sharedIn = (lines) => (shared && lines.length > 1 ? lines.findLastIndex((line) => shared.test(line)) : -1),
      // What a person wrote on each, and what both share.
      parts = shared && printed ? texts.map((text, i) => partsIn(room ? "room" : "fuse", text, printed[i])) : [],
      common = parts[0]?.length ? parts[0][1].text : own[0][sharedIn(own[0])];
    texts.forEach((_, face) => {
      const [start, end] = sides[face];
      drawn.push(
        wide("name", face, name, { start, end, plaque: "bar", ...(room ? {} : { height: 0.078 }) }),
        lying(face, [start - 0.009, top, end + 0.004, bottom], {
          pieces: parts[face]?.length
            ? plain(parts[face][0].text)
            : own[face].filter((_, i, all) => i !== sharedIn(all)).map((text) => ({ text })),
          text: [start + 0.002, top + 0.009, end - 0.014, bottom - 0.007],
          size: 0.044,
        }),
      );
      if (!room) drawn.push(wide("type", face, type, { start, end, ...small }));
    });
    if (room) drawn.push(wide("type", 0, type, { start: 0.103, end: 0.95, height: 0.048, base: 0.034, cap: 0.026 }));
    if (common !== undefined)
      drawn.push(
        lying(0, room ? [0.098, 0.597, 0.955, 0.692] : [0.05, 0.832, 0.952, 0.885], {
          pieces: [{ text: common }],
          centered: room,
          size: 0.036,
          shared: true,
          // White, over the picture.
          light: room,
        }),
      );
    return [{ turn: 90, parts: drawn }];
  }

  // Two texts side by side under the type line of a creature.
  function paired(card, print, texts, start) {
    const pages = card.layout === "adventure" ? CustomArt.pagesOf(print) : null,
      sub = pages ? [0.0855, 0.482] : [0.518, 0.921],
      // A showcase with the bars of an ordinary card.
      known = !!pages?.storybook,
      seal = CustomArt.sealOf(print),
      // The middle of the letters of its name and type.
      strips = pages?.strips || [0.652, 0.7005],
      strength = card.card_faces[0].power == null ? [] : [POWER],
      main = { pieces: plain(texts[0]), size: 0.03 };
    return [
      upright([
        bar("name", 0, 0.0481, { start: pages?.flourish ? 0.15 : start, known }),
        // Those also have the type in the middle.
        bar("type", 0, 0.563, {
          known,
          ...(pages?.flourish && { center: 0.505, start: 0.2, end: 0.79, symbol: false }),
        }),
        strip("name", 1, strips[0], ...sub),
        strip("type", 1, strips[1], ...sub),
        box(1, pages?.left || [0.508, 0.7305, 0.924, 0.8895], {
          pieces: plain(texts[1]),
          avoid: [seal],
          size: 0.03,
        }),
        pages
          ? box(0, pages.right, { ...main, text: pages.text, fold: pages.fold, avoid: [...strength, seal, ...pages.avoid] })
          : box(0, [0.076, 0.634, 0.494, 0.921], { ...main, avoid: [seal] }),
      ]),
    ];
  }

  function prototype(texts, printed) {
    const { first, rest } = prototypePieces(texts[0], printed?.[0]);
    return [
      upright([
        bar("name", 0, 0.0449),
        bar("type", 0, 0.563),
        box(0, [0.0745, 0.636, 0.8, 0.734], {
          pieces: first,
          avoid: [[0.768, 0.62, 1, 0.74]],
          size: 0.03,
        }),
        box(0, [0.0745, 0.743, 0.9255, 0.925], { pieces: rest, avoid: [POWER, SEAL] }),
      ]),
    ];
  }

  // One side of an ordinary card. The type line of the ones with a smaller text box
  // stands lower.
  const typeLineOf = (print) =>
    print.frame === "2003"
      ? 0.5641
      : print.layout === "mutate" && print.frame_effects?.includes("showcase")
        ? print.border_color === "borderless"
          ? 0.6143
          : 0.645
        : print.frame === "2015" &&
          // The first ones with a larger picture have it lower.
          (print.frame_effects?.includes("extendedart") ? [0.563, 0.604] : 0.563);
  function common(face, text, print, { start, end, other, printed }) {
    const frame = print.frame,
      line = typeLineOf(print);
    if (!line) return null;
    const basic = /\bBasic\b/.test(face.type_line || ""),
      old = frame === "2003",
      // The tables of the dice are written much the same way.
      station = CardParts.kindOf(face) === "station" && /^\d+\+\s*[|｜]/m.test(printed ?? text),
      attraction = /\bAttraction\b/.test(face.type_line || ""),
      [left, right] = old ? [0.0885, 0.9135] : [0.0745, 0.9255],
      avoid = old ? [] : [CustomArt.sealOf(print)];
    // How strong it is once charged, and the discs with the charges.
    if (station)
      avoid.push([0.79, 0.84, 1, 1], [0, linesOf(printed ?? text).filter((line) => CHARGE.test(line)).length > 1 ? 0.765 : 0.83, 0.116, 1]);
    else if (face.power != null) avoid.push(old ? [0.765, 0.8925, 1, 1] : POWER);
    // The numbers of the dice down the right side.
    if (attraction) avoid.push([0.885, 0.6, 1, 1]);
    if (print.layout === "modal_dfc") avoid.push([0, 0.8835, 0.478, 1]);
    // How strong the other side is.
    if (other) avoid.push([0.845, 0.8445, 1, 0.884]);
    return [
      upright([
        attraction
          ? bar("name", 0, 0.0481, { center: 0.5, drop: 0.003, plain: true, start: 0.155, end: 0.845 })
          : bar("name", 0, old ? 0.0518 : 0.0481, { start, end }),
        bar("type", 0, line, { start: old ? 0.093 : 0.0872 }),
        // Basic lands have a large mana symbol instead.
        !basic && box(0, [left, 0.0695, right, old ? 0.901 : 0.925], {
          // From the bottom of the type bar, wherever that is.
          under: "type",
          pieces: station ? stationPieces(text, printed) : plain(text),
          rows: station,
          // What is said once per charge has a place of its own.
          together: station,
          text: [left + 0.012, 0.0815, right - 0.0125, print.layout === "modal_dfc" ? 0.879 : old ? 0.896 : 0.92],
          avoid,
        }),
      ].filter(Boolean)),
    ];
  }

  // Tokens and emblems: the name in the middle, and the type line lower down when
  // there is no text.
  const oldToken = (face, text) => [
    upright(
      [
        bar("name", 0, [], { top: 0.052, height: 0.046, center: 0.5, plate: true, start: 0.08, end: 0.92 }),
        bar("type", 0, text ? 0.654 : 0.824, { start: 0.095, base: 0.036 }),
        text &&
          box(0, [0.0885, 0.722, 0.9135, 0.888], {
            pieces: plain(text),
            text: [0.1005, 0.73, 0.899, 0.882],
            centered: true,
          }),
      ].filter(Boolean),
    ),
  ];
  const token = (face, text, print) =>
    print.frame !== "2015"
      ? print.frame === "2003"
        ? oldToken(face, text)
        : null
      : [
          upright(
            [
              bar("name", 0, 0.0481, { center: 0.5, start: 0.08, end: 0.92 }),
              bar("type", 0, text ? [0.6741, 0.6845, 0.6645] : [0.8178]),
              text &&
                box(0, [0.0745, 0.071, 0.9255, 0.925], {
                  under: "type",
                  pieces: plain(text),
                  text: [0.0865, 0.0815, 0.913, 0.92],
                  avoid: face.power != null ? [POWER, SEAL] : [SEAL],
                }),
            ].filter(Boolean),
          ),
        ];

  // The back of the maps of Ixalan.
  const map = (text) => [
    upright([
      bar("name", 0, [], { top: 0.05, height: 0.045, center: 0.496, start: 0.19, end: 0.8 }),
      bar("type", 0, [], { top: 0.5715, height: 0.04, center: 0.496, start: 0.26, end: 0.73, symbol: false }),
      box(0, [0.105, 0.643, 0.915, 0.926], {
        pieces: plain(text),
        text: [0.118, 0.65, 0.88, 0.92],
      }),
    ]),
  ];

  // The cards "from the future", with their costs down the left side.
  const future = (text) => [
    upright([
      bar("name", 0, [], { top: 0.0555, height: 0.06, base: 0.0425, cap: 0.0275, start: 0.18, end: 0.885, coin: 0 }),
      bar("type", 0, [], { top: 0.5725, height: 0.05, base: 0.0295, start: 0.1235, end: 0.855, symbol: false }),
      box(0, [0.094, 0.627, 0.9, 0.886], {
        pieces: plain(text),
        text: [0.102, 0.638, 0.886, 0.88],
      }),
    ]),
  ];

  /* The views of one image of an edition, with `texts` as the rules of each of its
   * faces, or null for a card drawn in a way that is not known here. Bars and boxes
   * say with `face` whose words they have. For what a person wrote, `printed` has the
   * texts that are on the card. */
  const TOKENS = new Set(["token", "double_faced_token", "emblem"]);
  function viewsOf(card, print, side, texts, printed) {
    const faces = card.card_faces?.length ? card.card_faces : [card],
      face = faces[side] || faces[0],
      text = texts[side] || "",
      type = face.type_line || card.type_line || "",
      frame = print.frame,
      sign = CustomArt.hasIcon(print, side),
      start = sign ? 0.167 : frame === "2003" ? 0.089 : 0.0872,
      end = print.layout === "transform" && !sign ? 0.848 : 0.925,
      // Whether the strength of the other side is on this one.
      other = print.layout === "transform" && !side && faces[1]?.power != null;
    // Planeswalkers have their own (core/walker-scan.js); dungeons are maps, and
    // the helper cards are panels.
    if (/\b(?:Planeswalker|Dungeon)\b|^Card\b/.test(type)) return null;
    // Two whole adventures back to back, of which Scryfall does not have all the texts.
    if (card.layout === "reversible_card" && /^(adventure|split)$/.test(face.layout)) return null;
    if (side && print.frame_effects?.includes("compasslanddfc")) return map(text);
    if (frame === "future" && card.layout === "normal") return future(text);
    if (/\bBattle\b/.test(type)) return battle(texts);
    if (/\bSaga\b/.test(type)) return saga(face, text, { start, print, printed: printed?.[side], other });
    switch (card.layout) {
      case "split":
        return card.keywords?.includes("Aftermath") ? aftermath(texts) : halves(card, texts, frame, printed);
      case "flip":
        return flip(texts, frame);
      case "adventure":
      case "prepare":
        return frame === "2015" ? paired(card, print, texts, start) : null;
      case "class":
        return column(face, classPieces(text, printed?.[side]));
      case "case":
        return column(face, casePieces(text, printed?.[side]));
      case "leveler":
        return leveler(face, text, frame, printed?.[side]);
      case "prototype":
        return prototype(texts, printed);
      case "normal":
      case "transform":
      case "modal_dfc":
      case "meld":
      case "mutate":
      case "reversible_card":
        return common(face, text, print, {
          start,
          end,
          other,
          printed: printed?.[side],
        });
      default:
        return TOKENS.has(card.layout) ? token(face, text, print) : null;
    }
  }

  // Which faces are on one image of a card.
  const facesOn = (card, side) =>
    card?.card_faces?.length === 2 && /^(split|flip|adventure|prepare)$/.test(card.layout) ? [0, 1] : [side];

  // Whether there is a place for the rules and for the flavor text of each face on one
  // image, or null for a kind that is not known.
  function fieldsOf(card, print, side, texts) {
    const views = viewsOf(card, print, side, texts);
    if (!views) return null;
    const boxes = views.flatMap((view) => view.parts.filter((part) => part.kind === "box")),
      faces = facesOn(card, side);
    return faces.map((face, i) => {
      const own = boxes.filter((part) => part.face === (faces.length > 1 ? face : 0));
      return {
        text: own.length > 0,
        flavor: faces.length === 1 && own.length === 1 && !own[0].rows && !own[0].centered,
      };
    });
  }

  return { viewsOf, facesOn, fieldsOf, plain, sagaPieces, classPieces, levelPieces, stationPieces, prototypePieces };
});
