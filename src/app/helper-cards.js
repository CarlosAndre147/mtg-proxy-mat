"use strict";

/* ------------------------------------------------------------
 * The cards that remind of a rule, like The Monarch or The Ring: a dark bar with the
 * name in the middle and, on some, a panel of text under it. They were printed with
 * a white outline or, before, with a golden one, each at its own height.
 * ---------------------------------------------------------- */

// Official localized names for the game-aid helpers — fixed game
// vocabulary, so machine translation (which can drift) is never used.
const HELPER_NAMES = {
  "City's Blessing": {
    fr: "Agrément de la cité",
    de: "Segen der Stadt",
    es: "El beneplácito de la ciudad",
    it: "Benedizione della città",
    pt: "Bênção da cidade",
    ja: "都市の承認",
  },
  "The Monarch": {
    fr: "Le monarque",
    de: "Der Monarch",
    es: "El monarca",
    it: "Il monarca",
    pt: "O monarca",
    ja: "統治者",
  },
  "The Initiative": {
    fr: "L'initiative",
    de: "Die Initiative",
    es: "La iniciativa",
    it: "L'iniziativa",
    pt: "A iniciativa",
    ja: "イニシアチブ",
  },
  "Energy Reserve": {
    fr: "Réserve d'énergie",
    de: "Energiereserve",
    es: "Reserva de energía",
    it: "Riserva di energia",
    pt: "Reserva de energia",
  },
  "The Ring": {
    fr: "l'Anneau",
    de: "Der Ring",
    es: "El Anillo",
    it: "L'Anello",
    pt: "O Anel",
    ja: "指輪",
  },
  "The Ring Tempts You": { fr: "l'Anneau vous tente" },
};

// `base` is the line the name stands on and `cap` how tall its capitals are, as fractions
// of the card. The older look has the symbol of the set at the right end of the bar.
const helperBar = (base, more) => ({ base, cap: 0.0285, small: 0.82, start: 0.1, end: 0.9, ...more }),
  goldenBar = (base) => helperBar(base, { start: 0.15, end: 0.85 }),
  // The arrow of the cards with something on the other side comes in from below.
  ARROW = [0.42, 0.886, 0.58, 1],
  helperBox = (top, bottom, more) => ({
    area: [0.0775, top, 0.9225, bottom],
    text: [0.0885, top + 0.006, 0.9165, bottom - 0.006],
    size: 0.0348,
    avoid: [ARROW],
    light: true,
    ...more,
  }),
  whitePanel = helperBox(0.6305, 0.9145, { either: true }),
  goldenPanel = helperBox(0.698, 0.9215, {
    text: [0.093, 0.704, 0.907, 0.915],
    avoid: [],
    centered: true,
    light: false,
  });

// How each one was printed. A box without `from` has all the text.
const HELPER_CARDS = {
  "The Monarch": [
    { bar: helperBar(0.606), boxes: [whitePanel] },
    { bar: goldenBar(0.673), boxes: [goldenPanel] },
  ],
  // Its text is only flavor and stays as printed.
  "City's Blessing": [{ bar: helperBar(0.7186) }, { bar: goldenBar(0.673) }],
  "The Initiative": [{ bar: helperBar(0.606, { cap: 0.0235, small: 0 }), boxes: [whitePanel] }],
  "Start Your Engines!": [{ bar: helperBar(0.718), boxes: [helperBox(0.741, 0.9155)] }],
  "Max Speed": [{ bar: helperBar(0.0904) }],
  "Energy Reserve": [{ bar: helperBar(0.0904) }, { bar: helperBar(0.0982) }],
  "The Ring": [
    {
      bar: helperBar(0.456, { cap: 0.0275, small: 0 }),
      // One ability between each two of its golden lines.
      boxes: [
        [0.4765, 0.4785, 0.5605],
        [0.58, 0.5755, 0.662],
        [0.682, 0.676, 0.792],
        [0.8115, 0.807, 0.913],
      ].map(([area, top, bottom], i) =>
        helperBox(area, bottom, { from: i, to: i + 1, size: 0.0305, text: [0.098, top, 0.915, bottom] }),
      ),
    },
  ],
  // No picture: what happens in one frame and the details in another.
  "The Ring Tempts You": [
    {
      bar: helperBar(0.119, { cap: 0.0235, small: 0, start: 0.16, end: 0.84 }),
      boxes: [
        helperBox(0.135, 0.292, {
          from: 0,
          to: 1,
          text: [0.125, 0.138, 0.88, 0.289],
          size: 0.0305,
          centered: true,
          italic: true,
          avoid: [[0, 0.255, 0.135, 1], [0.87, 0.255, 1, 1]],
        }),
        helperBox(0.46, 0.862, {
          from: 1,
          area: [0.12, 0.455, 0.905, 0.862],
          text: [0.132, 0.46, 0.89, 0.858],
          size: 0.0285,
          rows: true,
          avoid: [[0, 0.8, 0.135, 1], [0.87, 0.83, 1, 1]],
        }),
      ],
    },
  ],
};

// Which of the looks this scan has, by the one with letters where its name goes and a
// bare dark bar right over and under them. Its bar comes with the height it is really at.
function helperLook(ctx, W, H, looks) {
  const x = Math.round(0.36 * W),
    w = Math.round(0.28 * W);
  let best = { score: 0.08, look: null };
  for (const look of looks) {
    const { base, cap } = look.bar,
      y = Math.round((base - cap * 1.6) * H),
      h = Math.round(cap * 2.3 * H),
      { data } = ctx.getImageData(x, y, w, h),
      rows = Array.from({ length: h }, (_, j) => {
        let lit = 0;
        for (let i = j * w * 4; i < (j + 1) * w * 4; i += 4) if (lightOf(data[i], data[i + 1], data[i + 2]) > 135) lit++;
        return lit / w;
      }),
      mean = (from, to) => {
        const part = rows.slice(Math.round(from), Math.round(to));
        return part.reduce((sum, value) => sum + value, 0) / part.length;
      },
      tall = cap * H,
      // The bar is dark all along, whatever the picture has at that height.
      dark = Array.from({ length: w * h }, (_, i) => lightOf(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])).sort((a, b) => a - b)[(w * h) >> 1];
    if (dark > 105) continue;
    const tail = 0.0022 * H;
    // The tails of some letters would pull it down from further away.
    for (let at = Math.round(tall * 1.6 - tail); at < tall * 1.6 + tail; at++) {
      // A row lit from end to end is the outline of a bar, not letters.
      if (rows.slice(Math.round(at - tall * 0.7), at).some((lit) => lit > 0.8)) continue;
      const score = mean(at - tall * 0.7, at) - 2 * Math.max(mean(at - tall * 1.3, at - tall * 1.12), mean(at + 2, at + tall * 0.18));
      if (score > best.score) best = { score, look: { ...look, bar: { ...look.bar, base: (y + at) / H } } };
    }
  }
  return best.look;
}

function paintHelperName(ctx, W, H, { base, cap, small, start, end }, name) {
  const { ink } = eraseText(
      ctx,
      W,
      H,
      { area: [start, base - cap - 0.0075, end, base + 0.0115], size: 0.035, avoid: [] },
      { light: true },
    ),
    line = capitalsLine(ctx, name, { small, cap: cap * H, room: (end - start) * W * 0.96 });
  ctx.save();
  ctx.fillStyle = ink;
  line.draw((W - line.width) / 2, base * H);
  ctx.restore();
}

// One of these cards with the words of `texts`, or null when it is not drawn in a way
// that is known.
function drawHelper(bitmap, english, texts, lang) {
  // The new text comes out sharp even over a small scan.
  const W = Math.max(PAINTED_WIDTH, bitmap.width),
    H = Math.round((W * bitmap.height) / bitmap.width),
    canvas = turnedCanvas(bitmap, 0, W, H),
    ctx = canvas.getContext("2d", { willReadFrequently: true }),
    look = helperLook(ctx, W, H, HELPER_CARDS[english.name]);
  if (!look) return null;
  if (texts.name && texts.name !== english.name) paintHelperName(ctx, W, H, look.bar, texts.name);
  const piecesOf = (text) => text.split("\n").map((piece) => ({ text: piece })),
    printed = piecesOf(english.oracle_text || ""),
    said = evened(piecesOf(texts.text || ""), printed);
  if (texts.text && texts.text !== english.oracle_text)
    for (const box of look.boxes || []) {
      const pieces = said.slice(box.from, box.to),
        write = clearBoxOf(ctx, box, pieces, printed.slice(box.from, box.to), { lang, own: true, light: box.light });
      write?.(ctx, pieces);
    }
  return canvasJpeg(canvas);
}
