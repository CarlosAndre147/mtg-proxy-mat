/* A card with the person's own picture: where the picture goes on each frame,
 * which editions have a window for it, and what is kept about it. Nothing here
 * touches the screen or the pictures themselves. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CustomArt = factory();
})(globalThis, function () {
  "use strict";
  // Fractions of the card, measured on dozens of scans of each frame. `art` and
  // `title` are [left, top, right, bottom]; `text` is where the printed name
  // starts and `slack` how far before it that can be, `cap` the height of its
  // capitals, `wide` how long it is next to our title font, and `base` the line
  // they stand on.
  // The older frames print it light, with a `shadow` to one side.
  //
  // They are where to start looking: scans are a little out of place, so
  // CardScan finds the window on each one by the `lines` the frame has around it,
  // as [distance outward from the edge in pixels of a 672 x 936 scan, weight]. On the
  // first frame only the width of the `bevel` is known, and it varies.
  const FRAMES = {
    2015: {
      art: [0.0778, 0.1126, 0.9225, 0.5550],
      title: [0.074, 0.052, 0.93, 0.0995],
      text: 0.0872,
      cap: 0.026,
      wide: 1.01,
      base: 0.0885,
      plaque: 0.1015,
      box: { area: [0.0745, 0.634, 0.9255, 0.925], text: [0.0865, 0.645, 0.914, 0.92], size: 0.0338 },
      power: [0.765, 0.882],
      lines: {
        left: [[12.3, 1.6], [7.9, 1.8], [2.4, 2], [-0.3, 1.4]],
        top: [[12.4, 2.3], [8.4, 2.2], [6.4, 2.1], [2.9, 2.2], [0, 2]],
        right: [[8.1, 1.1], [2.2, 2], [-0.4, 1.4]],
        bottom: [[14, 0.9], [9.1, 2.6], [6.7, 2.2], [2.7, 2.2], [0, 1.3]],
      },
    },
    2003: {
      art: [0.0863, 0.1186, 0.9152, 0.5542],
      title: [0.08, 0.056, 0.925, 0.1035],
      text: 0.089,
      cap: 0.0258,
      wide: 1.04,
      base: 0.0935,
      plaque: 0.1075,
      box: { area: [0.0885, 0.633, 0.9135, 0.901], text: [0.1005, 0.646, 0.899, 0.896], size: 0.0338 },
      power: [0.765, 0.887],
      lines: {
        left: [[12.6, 1.8], [8, 1.8], [2.7, 2], [0.1, 1.7]],
        top: [[13.6, 2.3], [9.1, 1.4], [7.1, 2], [2.6, 2.1], [0.1, 2]],
        right: [[8.5, 0.9], [2.6, 1.8], [0, 1.9]],
        bottom: [[13.8, 1], [10.8, 2.4], [8.4, 2.2], [2.3, 2.1], [-0.2, 1.5]],
      },
    },
    1997: {
      art: [0.1161, 0.0999, 0.8848, 0.5417],
      title: [0.09, 0.046, 0.915, 0.0892],
      text: 0.113,
      cap: 0.0265,
      wide: 0.985,
      base: 0.0797,
      plaque: 0.0905,
      box: { area: [0.117, 0.6035, 0.883, 0.884], text: [0.127, 0.616, 0.873, 0.875], size: 0.0335 },
      slack: 0.022,
      ink: "#f7f5f0",
      shadow: 0.0022,
      lines: {
        left: [[10, 1.4], [8, 2.1], [1, 1.9]],
        top: [[9.6, 1.8], [8, 1.2], [0.9, 1.7]],
        right: [[10.3, 1.7], [7.9, 1], [0.8, 1.5]],
        bottom: [[8.8, 2], [1.1, 2]],
      },
    },
    1993: {
      art: [0.1105, 0.095, 0.891, 0.5447],
      title: [0.06, 0.036, 0.92, 0.084],
      text: 0.078,
      cap: 0.027,
      wide: 0.945,
      base: 0.0755,
      plaque: 0.0845,
      box: { area: [0.127, 0.6065, 0.871, 0.884], text: [0.145, 0.62, 0.857, 0.87], size: 0.0325 },
      slack: 0.018,
      shadow: -0.0022,
      bevel: [8, 13.5],
    },
  };
  // The first sets, and a Japanese one, had a smaller window, further down.
  const SMALL_WINDOW = new Set(["lea", "leb", "2ed", "ced", "cei", "bchr"]);
  FRAMES.small1993 = {
    ...FRAMES[1993],
    art: [0.119, 0.1035, 0.8815, 0.5425],
    title: [0.06, 0.0445, 0.92, 0.0925],
    text: 0.0725,
    slack: 0.009,
    base: 0.082,
    plaque: 0.093,
  };
  // Of the kinds with the text beside the picture, or two texts, only the window
  // stands elsewhere: the words go as core/card-places.js says. `plate` is where the
  // printed name goes, over the picture.
  const BESIDE = {
    saga: {
      art: [0.5004, 0.1126, 0.9225, 0.8365],
      left: [[5.3, 1.6], [2.3, 2.6], [0.3, 1.5]],
      plate: { middle: 0.7095, room: 0.39 },
    },
    // With what the creature does under the chapters, and how sagas work above.
    creatureSaga: {
      art: [0.5004, 0.2086, 0.9225, 0.7553],
      left: [[5.3, 1.6], [2.3, 2.6], [0.3, 1.5]],
      top: [[3.3, 2.7], [0.3, 1.8]],
      plate: { middle: 0.7095, room: 0.39, top: 0.2086 },
    },
    column: {
      art: [0.0778, 0.1126, 0.497, 0.8365],
      right: [[3, 2.6], [0, 1.4]],
      plate: { middle: 0.288, room: 0.39 },
    },
    aftermath: { art: [0.0778, 0.1126, 0.9225, 0.3344] },
  };
  for (const [kind, { art, plate, ...lines }] of Object.entries(BESIDE))
    FRAMES[kind] = {
      ...FRAMES[2015],
      art,
      plate,
      box: null,
      lines: { ...FRAMES[2015].lines, ...lines },
      // The title bar goes along the whole card all the same.
      inside: [FRAMES[2015].art[0], FRAMES[2015].art[2]],
    };
  const WHOLE = [0, 0, 1, 1];
  // Frames drawn some other way: the art runs under the text, the name sits
  // elsewhere, or the window has another shape.
  const OTHER_FRAMES = new Set([
    "extendedart",
    "showcase",
    "fullart",
    "textless",
    "shatteredglass",
    "upsidedowndfc",
  ]);
  // These have the usual window under bars of other colours: `own` says that the words
  // cannot be written with the measures of the frame.
  const OTHER_BARS = /^(inverted|etched|devoid)$/;
  const LAYOUTS = new Set([
    "normal",
    "transform",
    "modal_dfc",
    "adventure",
    "mutate",
    "prototype",
    "leveler",
    "saga",
    "class",
    "case",
    "split",
  ]);
  const OTHER_TYPES = /\b(planeswalker|battle|room|dungeon)\b/i;
  const MAX_ZOOM = 6,
    MAX_NAME = 60,
    MAX_TEXT = 1200,
    MAX_STAT = 5;

  const faceOf = (print, side) =>
    print?.card_faces?.[side] || (side ? null : print) || null;

  // Double-faced cards and lessons have a round sign where the name would
  // start. The latest ones, and those that convert, have it at the other end on
  // the back.
  const hasIcon = (print, side) =>
    print.layout === "modal_dfc" ||
    !!print.frame_effects?.includes("lesson") ||
    (print.layout === "transform" &&
      (!side ||
        !!print.frame_effects?.some(
          (effect) => /dfc$/.test(effect) && effect !== "convertdfc",
        )));

  // The name in FRAMES of a kind whose window stands elsewhere, false when it is not
  // known where, or nothing for the usual one.
  function besideOf(print, face, type) {
    const kind =
      print.layout === "split"
        ? !!print.keywords?.includes("Aftermath") && "aftermath"
        : /\bSaga\b/.test(type)
          ? (face?.power ?? print.power) == null
            ? "saga"
            : /^\(/.test(face?.oracle_text || "") && "creatureSaga"
          : /^(class|case)$/.test(print.layout)
            ? "column"
            : undefined;
    return kind && print.frame !== "2015" ? false : kind;
  }

  // The measures of the frame of one side of an edition, or null when only a
  // picture of the whole card fits it.
  function frameOf(print, side = 0) {
    const small = print?.frame === "1993" && SMALL_WINDOW.has(print.set),
      type = faceOf(print, side)?.type_line || print?.type_line || "",
      beside = print && besideOf(print, faceOf(print, side), type);
    if (beside === false) return null;
    let frame = FRAMES[beside || (small ? "small1993" : print?.frame)];
    if (!frame || !LAYOUTS.has(print.layout || "normal")) return null;
    if (print.border_color === "borderless" || print.full_art || print.textless)
      return null;
    // Scryfall has the Kaladesh Inventions as any other card, and only the set tells
    // their frame.
    if (print.set === "mps") return null;
    if (print.frame_effects?.some((effect) => OTHER_FRAMES.has(effect)))
      return null;
    // The back of these is a map, with the name in the middle.
    if (side && print.frame_effects?.includes("compasslanddfc")) return null;
    if (OTHER_TYPES.test(type)) return null;
    if (print.frame_effects?.some((effect) => OTHER_BARS.test(effect))) frame = { ...frame, box: null, own: true };
    const [left, top, right, bottom] = frame.title;
    if (hasIcon(print, side))
      return { ...frame, title: [0.155, top, right, bottom], text: 0.167 };
    if (print.layout !== "transform") return frame;
    return { ...frame, title: [left, top, 0.848, bottom] };
  }

  // The text box of one side of an edition, for the frames whose text can be
  // written again, or null. `avoid` has the corners taken by something else.
  const TEXT_LAYOUTS = new Set(["normal", "transform", "modal_dfc", "adventure"]);
  // The seal at the bottom of the rares, a wider triangle on the ones of other worlds.
  const sealOf = (print) =>
    print.security_stamp === "triangle" ? [0.432, 0.887, 0.568, 1] : [0.452, 0.899, 0.548, 1];

  // The open book of an adventure: where the text of its left page and of its right one
  // is, on the frames that have it. `fold` is how far the shade in the middle goes.
  const BOOK_STRIPS = [0.6508, 0.6955];
  function pagesOf(print) {
    const own = print.frame_effects?.includes("showcase") && /^(eld|woe|hob)|ELD-/.exec(print.set + print.collector_number);
    // The storybook of Eldraine has vines around the pages.
    if (own && own[0] !== "hob")
      return {
        strips: BOOK_STRIPS,
        // The first ones have a flourish where the name would start.
        storybook: true,
        flourish: own[0] !== "woe",
        left: own[0] === "woe" ? [0.071, 0.735, 0.491, 0.902] : [0.071, 0.735, 0.484, 0.89],
        right: [0.517, 0.644, 0.921, own[0] === "woe" ? 0.913 : 0.892],
        text: [0.531, 0.653, 0.905, own[0] === "woe" ? 0.903 : 0.885],
        fold: 0.05,
        avoid: [],
      };
    // On the scales of The Hobbit they reach further, below a corner.
    if (own)
      return {
        strips: [0.6453, 0.6955],
        left: [0.0755, 0.729, 0.496, 0.921],
        right: [0.506, 0.634, 0.951, 0.921],
        text: [0.517, 0.643, 0.934, 0.914],
        fold: 0,
        avoid: [[0.868, 0.6, 1, 0.698]],
      };
    return {
      // The dragons of Tarkir have omens, with other bars.
      strips: print.set !== "tdm" && BOOK_STRIPS,
      left: [0.0755, 0.729, 0.485, 0.921],
      right: [0.512, 0.634, 0.922, 0.921],
      text: [0.533, 0.643, 0.912, 0.914],
      fold: 0.057,
      avoid: [],
    };
  }

  function boxOf(print, side = 0) {
    const frame = frameOf(print, side),
      face = faceOf(print, side),
      type = face?.type_line || print?.type_line || "";
    if (!frame?.box || !TEXT_LAYOUTS.has(print.layout || "normal") || /\bBasic\b/.test(type)) return null;
    // The charges of a station stand beside its text.
    if (/^\d+\+\s*[|｜]/m.test(face?.oracle_text || "")) return null;
    const { area, text, size } = frame.box,
      avoid = [];
    let [left, top, right, bottom] = text;
    if (frame.power) {
      if (face?.power != null || print.power != null) avoid.push([...frame.power, 1, 1]);
      // The seal of the rares.
      if (print.frame === "2015") avoid.push(sealOf(print));
    }
    // What the other side is, along the bottom.
    if (print.layout === "modal_dfc") {
      avoid.push([0, 0.8835, 0.478, 1]);
      bottom = 0.879;
    }
    // And how strong, beside the text.
    if (print.layout === "transform" && !side && faceOf(print, 1)?.power != null)
      avoid.push([0.845, 0.8445, 1, 0.884]);
    if (print.layout === "adventure") {
      const pages = pagesOf(print);
      return { area: pages.right, text: pages.text, size, avoid: [...avoid, ...pages.avoid], fold: pages.fold };
    }
    return { area, text: [left, top, right, bottom], size, avoid };
  }

  const between = (value, low, high, otherwise) =>
    Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : otherwise;
  const PHOTO = /^[0-9a-f]{40}$/;

  const lineOf = (text) => text.replace(/\s+/g, " ").trim().slice(0, MAX_NAME);

  // One of the two numbers of a creature, or the one of a planeswalker, in the figures that
  // core/number-shapes.js has.
  const statOf = (text) =>
    text
      .replace(/x/gi, "X")
      .replace(/[★☆⋆∗]/g, "*")
      .replace(/[−‐‑–—]/g, "-")
      .replace(/(^|[^0-9])0?[.,]5/g, "$1½")
      .replace(/[.,]5/g, "½")
      .replace(/[^0-9X*+\-½∞]/g, "")
      .slice(0, MAX_STAT);
  // Both of them, or "" when one is missing.
  function statsLine(text) {
    const parts = text.split("/").map(statOf);
    return parts.length < 3 && parts.every(Boolean) ? parts.join("/") : "";
  }
  // What is printed on one side: its power and toughness, or else its loyalty or its
  // defense, or null when it has none.
  function statsOf(print, side = 0) {
    const face = faceOf(print, side) || {},
      [kind, text] =
        face.power != null
          ? ["power", `${face.power}/${face.toughness}`]
          : face.loyalty != null
            ? ["loyalty", face.loyalty]
            : ["defense", face.defense ?? ""];
    // Not every one can be written: there is a creature with its power squared.
    return /²/.test(text) || !statsLine(text) ? null : { kind, text: statsLine(text) };
  }

  // A name and the texts under it, as far as the person wrote them. The rules and the
  // flavor text are there only then: without anything on it a box is empty on purpose.
  function cleanWords(from) {
    const name = typeof from.name === "string" ? lineOf(from.name) : "",
      words = {};
    for (const key of ["text", "flavor"])
      if (typeof from[key] === "string")
        words[key] = from[key].replace(/\r\n?/g, "\n").trim().slice(0, MAX_TEXT);
    let written = !!name || Object.keys(words).length > 0;
    // Editions with letters of their own can also have the usual ones.
    if (written && from.lettering === "standard") words.lettering = "standard";
    // The small plate with the original name comes with a new one, unless it was turned off.
    if (name && from.plate === false) words.plate = false;
    // The rules text takes the new name, unless it was asked to stay as printed.
    if (name && from.asPrinted === true && words.text === undefined) words.asPrinted = true;
    const stats = typeof from.stats === "string" && statsLine(from.stats);
    if (stats) {
      words.stats = stats;
      written = true;
    }
    return { name, words, written };
  }

  const photoIn = (from) => (PHOTO.test(from.photo) ? from.photo : "");
  const placeIn = ({ x, y, zoom }) => ({
    x: between(x, 0, 1, 0.5),
    y: between(y, 0, 1, 0.5),
    zoom: between(zoom, 1, MAX_ZOOM, 1),
  });
  // The other half of a split card, with a picture for its own window, or the adventure of
  // a creature. One picture for both, or over the whole card, leaves no window for another.
  function cleanSecond(from, fit) {
    if (!from || typeof from !== "object") return null;
    const { name, words, written } = cleanWords(from),
      photo = fit === "art" ? photoIn(from) : "";
    if (!written && !photo) return null;
    return { name, ...words, ...(photo && { photo, ...placeIn(from) }) };
  }

  // One side as it is saved, or null when there is nothing of the person's.
  function cleanSide(side) {
    if (!side || typeof side !== "object") return null;
    const photo = photoIn(side),
      // In its window, across those of both halves, or over the whole card.
      fit = side.fit === "card" || (side.fit === "both" && photo) ? side.fit : "art",
      { name, words, written } = cleanWords(side),
      // Empty is a card without a credit.
      artist = typeof side.artist === "string" ? lineOf(side.artist) : undefined,
      second = cleanSecond(side.second, fit);
    if (!photo && (!(written || second || artist !== undefined) || fit === "card")) return null;
    return {
      photo,
      fit,
      ...placeIn(side),
      name,
      ...words,
      ...(artist !== undefined && { artist }),
      ...(second && { second }),
    };
  }
  function clean(sides) {
    if (!Array.isArray(sides)) return undefined;
    const kept = [cleanSide(sides[0]), cleanSide(sides[1])];
    if (!kept[1]) kept.pop();
    return kept.some(Boolean) ? kept : undefined;
  }
  const photosOf = (sides) =>
    (sides || []).flatMap((side) => [side?.photo, side?.second?.photo]).filter(Boolean);

  // The name a card goes by on screen: the person's, when the front has one.
  const nameOf = (card) =>
    card.customArt?.[0]?.name || card.printedName || card.name;
  // Every name a card may be looked for by, as { text, side }: what is written
  // on it (the person's name, the one of the edition, the translated one) and
  // the English one. A name inside another is found with it and is left out.
  const plain = (name) =>
    name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/’/g, "'").toLowerCase();
  function namesOf(card) {
    const print = card.prints?.[card.printIndex] || {},
      half = (name, side) => (name || "").split(" // ")[side],
      found = [];
    for (const side of [0, 1]) {
      const own = card.customArt?.[side],
        face = print.card_faces?.[side] || (side ? {} : print);
      for (const name of [
        own?.name,
        own?.second?.name,
        face.flavor_name || (side ? "" : print.flavor_name),
        face.printed_name,
        half(card.printedName, side),
        half(card.name, side),
        half(card.english?.name, side),
      ]) {
        const text = name?.trim();
        if (text) found.push({ text, side, plain: plain(text) });
      }
    }
    return found
      .filter(
        (a, i) =>
          !found.some(
            (b, j) =>
              i !== j &&
              b.plain.includes(a.plain) &&
              (b.plain !== a.plain || j < i),
          ),
      )
      .map(({ text, side }) => ({ text, side }));
  }
  // For telling two cards apart; empty for a card nobody changed.
  const mark = (card) =>
    card.customArt ? JSON.stringify(clean(card.customArt) || "") : "";

  const windowOf = (side, print, face = 0) =>
    side.fit === "card" ? WHOLE : frameOf(print, face)?.art || null;

  // The part of the photo that shows through a window of `width` x `height`:
  // it always covers it, `zoom` brings it closer, and `x` and `y` say how much
  // of what is left over goes to the left and above.
  function crop(photo, { width, height }, { x, y, zoom }) {
    const scale = Math.max(width / photo.width, height / photo.height) * zoom,
      w = Math.min(photo.width, width / scale),
      h = Math.min(photo.height, height / scale);
    return { x: (photo.width - w) * x, y: (photo.height - h) * y, w, h, scale };
  }
  // Dragging by `dx`, `dy` (in the measures of the window) and zooming around
  // a point of it, both giving the new position.
  function moved(photo, view, side, { dx = 0, dy = 0, zoom = side.zoom, at } = {}) {
    const next = { ...side, zoom: between(zoom, 1, MAX_ZOOM, 1) },
      from = crop(photo, view, side),
      to = crop(photo, view, next),
      point = at || { x: view.width / 2, y: view.height / 2 };
    const place = (start, size, whole, offset, delta) => {
      const slack = whole - size;
      if (slack < 1e-6) return 0.5;
      const left = start + offset / from.scale - (offset + delta) / to.scale;
      return between(left / slack, 0, 1, 0.5);
    };
    next.x = place(from.x, to.w, photo.width, point.x, dx);
    next.y = place(from.y, to.h, photo.height, point.y, dy);
    return next;
  }
  // Dots per inch the photo has on paper, with the card 63 mm wide.
  function dpi(photo, side, area, turned = false) {
    const width = ((area[2] - area[0]) * (turned ? 88 : 63)) / 25.4,
      height = ((area[3] - area[1]) * (turned ? 63 : 88)) / 25.4;
    return 1 / crop(photo, { width, height }, side).scale;
  }

  return {
    hasIcon,
    FRAMES,
    MAX_ZOOM,
    MAX_NAME,
    MAX_TEXT,
    MAX_STAT,
    statOf,
    statsOf,
    frameOf,
    windowOf,
    boxOf,
    pagesOf,
    sealOf,
    clean,
    cleanSide,
    photosOf,
    nameOf,
    namesOf,
    mark,
    crop,
    moved,
    dpi,
  };
});
