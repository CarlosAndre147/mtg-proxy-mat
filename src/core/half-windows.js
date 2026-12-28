/* The windows of the cards with two halves on one image: split cards, those with fuse,
 * Rooms, aftermath and flip cards. Each half has its own picture, but on a flip card
 * both share the window in the middle. It works on plain pixels, with no page around. */
(function (root, factory) {
  if (typeof module === "object" && module.exports)
    module.exports = factory(require("./custom-art.js"), require("./card-scan.js"), require("./mold-layer.js"));
  else root.HalfWindows = factory(root.CustomArt, root.CardScan, root.MoldLayer);
})(globalThis, function (CustomArt, CardScan, MoldLayer) {
  "use strict";
  const { WIDTH, HEIGHT } = CardScan,
    { clamp, widen, blur } = MoldLayer;

  // Measured on every scan of each frame, in pixels of the upright card, on which a split
  // card lies on its side: its first half is the lower one. `lines` are those of the frame
  // around the window, as in FRAMES of core/custom-art.js.
  const DARK_LINES = {
      left: [[12.6, 2.4], [8.6, 2.3], [6.2, 2.3], [2.4, 2.3], [0, 2]],
      top: [[25.2, 1.9], [7.6, 1.4], [2.4, 2.2], [0, 1.8]],
      right: [[12.6, 1.2], [8.4, 2.5], [6.1, 2.2], [2.3, 2.2], [0, 1.7]],
      bottom: [[24.9, 2.2], [11.7, 2.2], [7.3, 2], [2.3, 2.2], [0, 1.7]],
    },
    FRAMES = {
      split2015: {
        windows: [[106.7, 482.2, 356.6, 842.9], [106.7, 52.4, 356.6, 415]],
        lines: DARK_LINES,
      },
      split2003: {
        windows: [[101.3, 500.6, 371.2, 886], [101.3, 49.8, 371.2, 435.7]],
        lines: {
          left: [[10, 2.5], [6.9, 1.5], [4.3, 1.9], [2, 2.1], [0, 2.1]],
          top: [[17.6, 2.2], [6, 1.5], [2.1, 2.1], [0, 1.7]],
          right: [[10.1, 1.2], [8, 2.5], [5.8, 1.8], [2.2, 2.1], [0, 1.4]],
          bottom: [[18, 2.3], [9, 2], [5.7, 2], [2.1, 2.1], [0, 1.6]],
        },
      },
      split1997: {
        windows: [[87.1, 523, 316, 863.4], [87.1, 75.2, 316, 414.6]],
        lines: {
          left: [[9.7, 1.2], [7.9, 1.5], [1, 1.8]],
          top: [[10.2, 1.5], [8.9, 1], [1, 1.5]],
          right: [[9.3, 1.5], [7.5, 2.4], [1, 2.3]],
          bottom: [[9, 1.3], [7.3, 2.3], [1, 2.3]],
        },
      },
      // One window over both rooms, which goes on behind two bars of dark glass.
      room: { windows: [[92.2, 52.3, 355.6, 842.8]], lines: DARK_LINES, glass: 465 },
      // The second half of these is on its side, and the first one has a frame of its own.
      aftermath: {
        windows: [[370.4, 527.8, 561.1, 853.9]],
        lines: {
          left: [[9.3, 2.5], [7, 2.2], [2.9, 2.3], [0, 1.4]],
          top: [[26.8, 1.8], [7.7, 2.3], [2.7, 2.2], [0, 1.8]],
          right: [[12.2, 2.4], [8.2, 2.5], [6.7, 2.3], [2.9, 2.3], [0, 2.2]],
          bottom: [[7.2, 2.3], [2.9, 2.2], [0, 1.6]],
        },
      },
      flip2003: {
        windows: [[57.2, 294.7, 613.3, 615.4]],
        lines: {
          left: [[25.1, 1.8], [13.1, 1.1], [8.5, 1.4], [2.6, 2], [0, 2]],
          top: [[13.3, 2.4], [9.3, 1.7], [7.1, 1.8], [2.4, 2], [0, 2.2]],
          right: [[26.5, 1.9], [2.5, 1.9], [0, 2.3]],
          bottom: [[13.9, 2.5], [10, 1.6], [7.9, 1.8], [2.3, 2], [0, 2.1]],
        },
      },
      flip2015: {
        windows: [[52, 278.9, 621, 583]],
        lines: {
          left: [[12.8, 2.6], [8.1, 2.6], [2.9, 2.6], [0, 2.6]],
          top: [[12.3, 2.3], [8.8, 2.4], [5.9, 2], [3, 2.2], [0, 2.6]],
          right: [[13.4, 1.3], [8.4, 1.9], [2.9, 2.6], [0, 2.6]],
          bottom: [[13.5, 2.4], [9.9, 2.3], [7.1, 2], [3.2, 1.9], [0, 2.6]],
        },
      },
    };
  // On the aftermath cards of other worlds the frame goes around the corner of the seal,
  // over the window.
  const SEAL = [[366, 843.4], [384.6, 843.4], [381.2, 857.5], [366, 857.5]];

  const isAftermath = (print) => !!print.keywords?.includes("Aftermath");
  // The name in FRAMES of an edition, or nothing for the ones drawn some other way.
  function kindOf(print) {
    if (!/^(split|flip)$/.test(print?.layout) || print.card_faces?.length !== 2) return null;
    if (print.border_color === "borderless" || print.full_art || print.textless) return null;
    // Those of the World Championships were printed with other measures.
    if (print.border_color === "gold" || /^Token\b/.test(print.type_line)) return null;
    if (print.frame_effects?.some((effect) => /^(showcase|inverted|etched|extendedart)$/.test(effect))) return null;
    const kind = isAftermath(print)
      ? "aftermath"
      : /\bRoom\b/.test(print.type_line)
        ? // The glass was measured with the symbol of Duskmourn on it.
          /dsk/i.test(print.set + print.collector_number) && "room"
        : print.layout + print.frame;
    return FRAMES[kind] && !(/^(aftermath|room)$/.test(kind) && print.frame !== "2015") ? kind : null;
  }
  const hasGlass = (print) => kindOf(print) === "room";

  const inParts = ([left, top, right, bottom]) => [left / WIDTH, top / HEIGHT, right / WIDTH, bottom / HEIGHT];
  // The same place on the card turned until its halves can be read.
  const lain = ([left, top, right, bottom]) => [1 - bottom, left, 1 - top, right];

  // The windows as they are shown, from where they are on the upright card. `art` is what
  // shows of the picture and `fill` where it goes, when that is more; `turn` how far it is
  // turned, `keep` what the frame has over it and `glass` the panes under it: between
  // which columns, and how far from their usual place.
  function shown(kind, print, arts) {
    if (kind === "room") {
      const [left, top, right, bottom] = lain(arts[0]),
        usual = inParts(FRAMES.room.windows[0]),
        off = (one, other) => (arts[0][one] + arts[0][other] - usual[one] - usual[other]) / 2,
        glass = { across: -off(1, 3) * HEIGHT, down: off(0, 2) * WIDTH },
        // On a whole pixel, for nothing of the old art to be left between the two.
        middle = Math.round(((left + right) / 2) * HEIGHT) / HEIGHT,
        low = usual[2] + off(0, 2) + (FRAMES.room.glass - FRAMES.room.windows[0][2]) / WIDTH,
        // The ends of the type bar reach further out than the window.
        rim = 0.0105;
      return [
        // The second picture goes over the edge of the first.
        { art: [left, top, middle, bottom], fill: [left - rim, top, middle + 0.001, low], glass: { ...glass, from: left - rim, to: middle } },
        { art: [middle, top, right, bottom], fill: [middle, top, right + rim, low], glass: { ...glass, from: middle, to: right + rim } },
      ];
    }
    if (kind === "aftermath") {
      const [art] = arts,
        [left, , , bottom] = inParts(FRAMES.aftermath.windows[0]),
        keep =
          print.security_stamp === "triangle" &&
          SEAL.map(([x, y]) => [x / WIDTH + art[0] - left, y / HEIGHT + art[3] - bottom]);
      return [{ art, turn: 90, ...(keep && { keep }) }];
    }
    return arts.map((art) => ({ art: print.layout === "split" ? lain(art) : art }));
  }

  // Where the windows of an edition should be, before its scan is seen: none for one
  // without halves, and the first half of an aftermath card as any other window.
  function expected(print) {
    const kind = kindOf(print),
      first = kind === "aftermath" && CustomArt.frameOf(print);
    if (!kind || first === null) return [];
    return [...(first ? [{ art: first.art }] : []), ...shown(kind, print, FRAMES[kind].windows.map(inParts))];
  }
  // The place of one picture behind both windows, which goes on under the frame between
  // them, or null where they are not side by side.
  function across(areas) {
    if (areas.length !== 2 || areas.some(({ turn }) => turn)) return null;
    const around = (key) => {
      const [one, other] = areas.map((area) => area[key] || area.art);
      return one.map((edge, side) => Math[side < 2 ? "min" : "max"](edge, other[side]));
    };
    return { art: around("art"), fill: around("fill") };
  }
  // The same as they are on a scan, from its pixels as an upright card of WIDTH x HEIGHT, or
  // null when the lines around one of them are not there.
  function find(data, print) {
    const kind = kindOf(print),
      first = kind === "aftermath" && CustomArt.frameOf(print);
    if (!kind || first === null) return null;
    const { windows, lines } = FRAMES[kind],
      usual = windows.map(inParts),
      looks = usual.map((art) => CardScan.findWindow(data, { art, lines, inside: [art[0], art[2]] })),
      start = first && CardScan.findWindow(data, first),
      seen = looks.findIndex(({ sure }) => sure);
    if (seen < 0 || (start && !start.sure)) return null;
    const arts = looks.map((look, i) => (look.sure ? look.art : besideOf(look, usual[i], looks[seen].art, usual[seen])));
    if (arts.includes(null)) return null;
    return [...(start ? [{ art: start.art }] : []), ...shown(kind, print, arts.map((art) => reachLines(data, art)))];
  }
  // A dark picture on a black frame hides the lines at the ends of its window. With the two
  // along it in sight, the ends are as far out of place as those of the other half, printed
  // along with it.
  function besideOf({ art, scores }, usual, other, otherUsual) {
    if (Math.min(scores[0], scores[2]) < 0.5) return null;
    return art.map((edge, side) => (side % 2 ? usual[side] + other[side] - otherUsual[side] : edge));
  }

  // How light a scan is at a place between its pixels.
  function lightAt(data, x, y) {
    const left = clamp(Math.floor(x - 0.5), 0, WIDTH - 2),
      top = clamp(Math.floor(y - 0.5), 0, HEIGHT - 2),
      across = clamp(x - 0.5 - left, 0, 1),
      down = clamp(y - 0.5 - top, 0, 1),
      light = (i) => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2],
      row = (y) => light((y * WIDTH + left) * 4) * (1 - across) + light((y * WIDTH + left + 1) * 4) * across;
    return row(top) * (1 - down) + row(top + 1) * down;
  }
  // Takes each side of a window out to the dark line around it, for nothing of a light
  // picture to be left there: a side may be printed a pixel or two away from the others.
  function reachLines(data, art) {
    const [left, top, right, bottom] = [art[0] * WIDTH, art[1] * HEIGHT, art[2] * WIDTH, art[3] * HEIGHT],
      along = Array.from({ length: 93 }, (_, i) => 0.04 + i * 0.01),
      x = (part) => left + (right - left) * part,
      y = (part) => top + (bottom - top) * part,
      // Most of the side, at some pixels out from it.
      sides = [
        (out) => along.map((part) => lightAt(data, left - out, y(part))),
        (out) => along.map((part) => lightAt(data, x(part), top - out)),
        (out) => along.map((part) => lightAt(data, right + out, y(part))),
        (out) => along.map((part) => lightAt(data, x(part), bottom + out)),
      ].map((lights) => (out) => lights(out).sort((a, b) => a - b)[Math.floor(along.length * 0.8)]);
    return art.map((edge, i) => {
      const steps = Array.from({ length: 13 }, (_, n) => n / 4),
        lights = steps.map(sides[i]),
        line = Math.min(...lights),
        inside = sides[i](-2),
        // A dark picture does not show beside a dark line.
        out = inside - line < 25 ? 0 : steps[lights.findIndex((light) => light <= line + (inside - line) * 0.3)];
      return edge + ((i < 2 ? -1 : 1) * Math.min(out, 2.25)) / (i % 2 ? HEIGHT : WIDTH);
    });
  }

  /* ---- The glass of the Rooms ---- */

  // How much of the art goes through it.
  const THROUGH = 0.37,
    // Between which columns the symbol of the set is, on the first of the two panes.
    SYMBOL = [0.897, 0.948];

  // How much of each pixel under a window is a white letter, on a card in another language:
  // nothing behind the glass comes near the white of them.
  function lettersOn({ pane, bare, light, w, h, scale }) {
    // The edges of the glass shine as well, and no letter gets there.
    const open = (i) => pane[i] > 0.9 && bare[i] < 40,
      core = Uint8Array.from(light, (value, i) => (value > 165 && open(i) ? 1 : 0)),
      near = widen(core, w, h, Math.round(2.5 * scale)),
      // The old art around them, away from their soft edge.
      reach = Math.round(10 * scale),
      far = Float32Array.from(widen(near, w, h, Math.round(1.5 * scale)), (value, i) => (!value && open(i) ? 1 : 0)),
      counts = blur(far, w, h, reach),
      sums = blur(far.map((value, i) => value * light[i]), w, h, reach),
      squares = blur(far.map((value, i) => value * light[i] ** 2), w, h, reach),
      whites = light.filter((_, i) => core[i]).sort(),
      white = whites[Math.floor(whites.length * 0.9)] ?? 255,
      ink = new Float32Array(light.length);
    for (let i = 0; i < ink.length; i++) {
      if (!near[i] || !open(i)) continue;
      const mean = counts[i] ? sums[i] / counts[i] : bare[i],
        // It is not even behind them.
        spread = counts[i] ? Math.sqrt(Math.max(0, squares[i] / counts[i] - mean ** 2)) : 0,
        ground = mean + 8 + Math.min(30, spread * 1.3);
      ink[i] = clamp((light[i] - ground) / (white - ground), 0, 1);
    }
    return ink;
  }
  // Whether the scan has the letters of `words`, between two of its pixels.
  function isPrinted(words, light, from, to) {
    let letters = 0,
      seen = 0;
    for (let i = from; i < to; i++)
      if (words[i] > 0.9) {
        letters++;
        if (light[i] > 165) seen++;
      }
    return seen >= letters * 0.9;
  }

  // The panes under a window as they are on a card of W x H that lies on its side, from the
  // layers of the upright one: a value for each pixel of the part that begins at `from`, `top`.
  function panesOf(data, W, H, layers, { across, down, ...columns }) {
    const scale = H / WIDTH,
      from = Math.round(columns.from * W),
      top = Math.round(360 * scale),
      w = Math.round(columns.to * W) - from,
      h = Math.round(470 * scale) - top,
      spot = (i) => ((top + Math.floor(i / w)) * W + from + (i % w)) * 4,
      [pane, bare, ink, light] = Array.from({ length: 4 }, () => new Float32Array(w * h));
    for (let i = 0; i < w * h; i++) {
      const p = spot(i),
        column = clamp((top + Math.floor(i / w) + 0.5) / scale - 0.5 - down, 0, WIDTH - 1.001),
        row = clamp(HEIGHT - 0.5 - (from + (i % w) + 0.5) / scale + across, 0, HEIGHT - 1.001),
        at = Math.floor(row) * WIDTH + Math.floor(column),
        [a, b] = [column % 1, row % 1],
        [cover, shade, words] = layers.map(
          (layer) =>
            (layer[at] * (1 - a) + layer[at + 1] * a) * (1 - b) +
            (layer[at + WIDTH] * (1 - a) + layer[at + WIDTH + 1] * a) * b,
        );
      pane[i] = cover / 255;
      bare[i] = shade;
      ink[i] = words / 255;
      light[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    }
    const symbol = SYMBOL.map((x) => Math.round((x * HEIGHT + across) * scale) - from),
      // The bar with the type ends where the strip begins.
      bar = (Math.round(401 * scale) - top) * w,
      inSymbol = (i) => i < bar && i % w >= symbol[0] && i % w < symbol[1];
    return { pane, bare, ink, light, spot, w, h, scale, bar, inSymbol };
  }
  // Leaves in `ink` the letters from one pixel to another, as they are on this card, and
  // gives back the white of them.
  function readLetters(panes, from, to) {
    const { ink, light, inSymbol } = panes;
    if (!isPrinted(ink, light.map((value, i) => (inSymbol(i) ? 255 : value)), from, to))
      lettersOn(panes).forEach((value, i) => {
        if (i >= from && i < to && !inSymbol(i)) ink[i] = value;
      });
    const whites = light.filter((_, i) => i >= from && i < to && ink[i] > 0.95 && !inSymbol(i)).sort();
    return whites[whites.length >> 1] ?? 255;
  }

  // Takes the old art out from behind the glass under a window, on a card of W x H that
  // lies on its side. Of the layers (img/molds), all of the upright card, the first says
  // where there is glass, the second how light it is with nothing behind and the third how
  // much of each pixel is a letter or the symbol of the set, which stay as printed.
  function clearGlass(data, W, H, layers, place) {
    const panes = panesOf(data, W, H, layers, place),
      { pane, bare, ink, spot, bar, inSymbol } = panes,
      ofType = readLetters(panes, 0, bar),
      ofStrip = readLetters(panes, bar, ink.length);
    pane.forEach((amount, i) => {
      if (amount < 0.02) return;
      const p = spot(i),
        solid = 1 - (1 - ink[i]) * THROUGH;
      for (let k = 0; k < 3; k++) {
        const letter = inSymbol(i) ? data[p + k] : i < bar ? ofType : ofStrip,
          glass = (ink[i] * letter + (1 - ink[i]) * bare[i]) / solid;
        data[p + k] = data[p + k] * (1 - amount) + glass * amount;
      }
      data[p + 3] = Math.round(255 * (1 - amount + solid * amount));
    });
  }

  return { of: expected, across, find, hasGlass, clearGlass };
});
