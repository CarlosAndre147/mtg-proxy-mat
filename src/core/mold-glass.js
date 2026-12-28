/* Takes the old art out from behind the dark glass of a frame (core/card-mold.js) and
 * leaves the letters, the symbols and a glass that lets the new picture through. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./mold-layer.js"));
  else root.MoldGlass = factory(root.MoldLayer);
})(globalThis, function (MoldLayer) {
  "use strict";
  const { HEIGHT, clamp, mean, widen, blur } = MoldLayer;

  // How much of the art goes through it, when that cannot be told from the scan.
  const THROUGH = 0.42;

  // The colours the discs come out with on the scans.
  const HIDDEN = { G: [155, 185, 165], W: [240, 232, 205] },
    DISCS = {
      grey: [204, 196, 193],
      W: [250, 244, 214],
      U: [180, 215, 235],
      B: [180, 170, 166],
      R: [235, 160, 130],
      G: [160, 200, 165],
    };
  // What a disc scores is how much of its edge is one colour with something darker around,
  // at most 48 and a little. With a colour the rules do not speak of it needs UNSPOKEN, as a
  // white letter is much like the white mana. From PLAIN on it needs no other look, and one
  // of a colour as strong as VIVID needs less, as no letter has it. From ALIKE on it is one
  // too when it is as large as a plain one and stands out from the glass.
  const UNSPOKEN = 44,
    PLAIN = 38,
    ALIKE = 37,
    VIVID = 60;
  // The discs of mana and of tapping: a round edge of one light colour, whatever is
  // drawn inside, with something darker around. A white ring is the letter O.
  // `covered` is how many of the 24 points of its edge the drawing may cover.
  const TURNS = 24;
  const ringOf = (reach, w) =>
    Int32Array.from({ length: TURNS }, (_, n) => {
      const angle = (n * 2 * Math.PI) / TURNS;
      return Math.round(Math.sin(angle) * reach) * w + Math.round(Math.cos(angle) * reach);
    });
  // Whether something round is a letter, by its colour and by how many points are as light
  // as its edge, from near its middle outwards. A number leaves most of its disc light. A
  // white mana is cream, and has light all around the dark sun in its middle.
  function isLetter(score, [r, g, b], names, [middle, inner, half, outer, edge]) {
    const only = (name) => names.every((one) => one === name),
      green = names.includes("G") && g - r >= 5;
    if (middle > 2) return score < 45 && (only("W") || only("G"));
    if (score < 48 && edge >= 23 && b - r < 20) return true;
    if (score < 45 && outer <= 5 && !names.includes("G") && g - r < 5) return true;
    if (!only("W")) return score < 40 && !green;
    const cream = g - r >= 8 || (r - b >= 5 && 2 * g - r - b >= 7),
      sun = inner >= 2 && half >= 5 && outer >= 8 && edge >= 11;
    return score < 39.5 || (score < 48 && !cream && !sun);
  }
  function findDiscs(
    light,
    colourAt,
    w,
    h,
    { sizes: [least, most], covered, colours: known = DISCS, spoken = "WUBRG", close = 26, enough = TURNS - covered },
  ) {
    const found = [];
    const ring = (reach) => ringOf(reach, w),
      lightsOn = (steps, middle) => Array.from(steps, (step) => light[middle + step]).sort((p, q) => p - q),
      middleLight = (steps, middle) => lightsOn(steps, middle)[TURNS >> 1],
      isDark = Uint8Array.from(light, (value) => (value < 130 ? 1 : 0));
    // How much of a disc is as light as it should be.
    const lightOf = (middle, reach, least) => {
      let all = 0,
        count = 0;
      for (let y = -reach; y <= reach; y++)
        for (let x = -reach; x <= reach; x++) {
          if (Math.hypot(x, y) > reach * 0.95) continue;
          all++;
          if (light[middle + y * w + x] > least) count++;
        }
      return count / all;
    };
    for (let reach = Math.round(least); reach <= most; reach++) {
      const edge = ring(reach * 0.92),
        outside = ring(reach * 1.16),
        insides = [ring(reach * 0.55), ring(reach * 0.7)],
        inwards = [0.35, 0.55, 0.65, 0.75, 0.82].map((part) => ring(reach * part)),
        room = Math.ceil(reach * 1.16) + 1;

      for (let y = room; y < h - room; y += 2)
        for (let x = room; x < w - room; x += 2) {
          const middle = y * w + x;
          let dark = 0;
          for (let n = 0; n < TURNS && dark <= covered; n++) dark += isDark[middle + edge[n]];
          if (dark > covered) continue;
          // Nothing is as light as the lightest point of the edge, and it needs dark around.
          let lightest = 0,
            darker = 0;
          for (let n = 0; n < TURNS; n++) lightest = Math.max(lightest, light[middle + edge[n]]);
          for (let n = 0; n < TURNS; n++) if (light[middle + outside[n]] < lightest - 25) darker++;
          if (darker < 17) continue;
          // The colour of the disc itself, in the middle of the points it shows on.
          const usual = lightsOn(edge, middle)[TURNS - 1 - ((TURNS - dark) >> 1)];
          let same = 0,
            around = 0;
          for (let n = 0; n < TURNS; n++) {
            if (Math.abs(light[middle + edge[n]] - usual) < close) same++;
            if (light[middle + outside[n]] < usual - 25) around++;
          }
          if (same < enough || around < 17) continue;
          // A letter has nothing of its own light further in, where a disc has some around its
          // sign, and a round one has the same glass inside as around it.
          let filled = 0;
          for (const steps of insides) for (const step of steps) if (light[middle + step] > usual - 45) filled++;
          const within = middleLight(ring(reach * 0.4), middle),
            beyond = middleLight(outside, middle);
          if (filled < 6) continue;
          const clear = usual - beyond;
          if (beyond > 25 && Math.abs(within - beyond) < 12 && !(filled >= 20 && same + around >= 43 && clear > 70))
            continue;
          const colours = Array.from(edge)
              .filter((step) => Math.abs(light[middle + step] - usual) < close)
              .map((step) => colourAt(middle + step)),
            [r, g, b] = [0, 1, 2].map((k) => colours.map((c) => c[k]).sort((p, q) => p - q)[colours.length >> 1]);
          const names = Object.keys(known).filter(
              (one) => Math.hypot(r - known[one][0], g - known[one][1], b - known[one][2]) < 42,
            ),
            score = around + same + reach * 0.05;
          if (!names.length) continue;
          if (score < UNSPOKEN && !names.some((one) => one === "grey" || spoken.includes(one))) continue;
          const lit = inwards.map((steps) => steps.filter((step) => light[middle + step] > usual - 45).length);
          if (isLetter(score, [r, g, b], names, lit)) continue;
          const alone = score >= PLAIN || (r - b > VIVID && score > 34) || lightOf(middle, reach, usual - 45) >= 0.5;
          const other = found.findIndex((one) => Math.hypot(one.x - x, one.y - y) < reach);
          if (other < 0) found.push({ x, y, reach, score, alone, clear });
          else if (score > found[other].score) found[other] = { x, y, reach, score, alone, clear };
        }
    }
    // No two of them overlap, and one that is not plain has another right beside it, or is
    // as large as one that is.
    const kept = [];
    for (const one of found.sort((one, other) => other.score - one.score)) {
      const apart = kept.map((other) => Math.hypot(one.x - other.x, one.y - other.y) / other.reach),
        beside = kept.some((other, n) => apart[n] < 2.6 && Math.abs(one.y - other.y) <= 2),
        alike =
          one.score > ALIKE &&
          one.clear > 95 &&
          kept.some(({ alone, reach }) => alone && Math.abs(one.reach - reach) <= 1);
      if (apart.every((far) => far > 1.7) && (one.alone || beside || alike)) kept.push(one);
    }
    return kept;
  }

  // The symbols of one cost are side by side, and `runs` is how many each cost of the rules
  // has: next to a run that is short, one goes where there is most of a disc.
  function fillRuns(found, runs, signs, light, w, h) {
    const rowsOf = () => {
      const rows = [];
      for (const one of [...found].sort((p, q) => p.x - q.x)) {
        const row = rows.find((other) => {
          const last = other[other.length - 1];
          return Math.abs(last.y - one.y) <= 3 && one.x - last.x < last.reach * 2.7;
        });
        if (row) row.push(one);
        else rows.push([one]);
      }
      return rows.sort((p, q) => q.length - p.length);
    };
    // Where the edge of a disc would be lighter than what is around it, all along.
    const gainAt = (x, y, reach) => {
      if (x < reach * 1.2 || x > w - reach * 1.2 || y < reach * 1.2 || y > h - reach * 1.2) return 0;
      const edge = ringOf(reach * 0.93, w),
        outside = ringOf(reach * 1.14, w),
        gains = Array.from(edge, (step, n) => light[y * w + x + step] - light[y * w + x + outside[n]]);
      return gains.filter((gain) => gain > 12).length < TURNS * 0.66 ? 0 : mean(gains);
    };
    const nextTo = (row) => {
      const first = row[0],
        last = row[row.length - 1],
        reach = mean(row.map((one) => one.reach)),
        pitch = row.length > 1 ? (last.x - first.x) / (row.length - 1) : reach * 2.25;
      let best = null;
      for (const from of [first.x - pitch, last.x + pitch])
        for (let y = first.y - 1; y <= first.y + 1; y++)
          for (let off = -2; off <= 2; off++) {
            const x = Math.round(from + off),
              gain = gainAt(x, y, reach);
            if (gain > (best?.gain || 22)) best = { x, y, reach, gain };
          }
      return best;
    };
    // What is missing between two others needs no look: it can only be there.
    const between = (rows, left) => {
      for (const row of rows)
        for (const other of rows) {
          const last = row[row.length - 1],
            [first] = other,
            far = (first.x - last.x) / last.reach;
          if (far < 4 || far > 5.6 || Math.abs(first.y - last.y) > 3) continue;
          if (left.includes(row.length + other.length + 1))
            return { x: Math.round((first.x + last.x) / 2), y: last.y, reach: last.reach };
        }
      return null;
    };
    while (found.length < signs) {
      // The runs that are whole take theirs, and a short one may be any of the rest.
      const left = [...runs],
        short = [];
      for (const row of rowsOf()) {
        const whole = left.indexOf(row.length);
        if (whole < 0) short.push(row);
        else left.splice(whole, 1);
      }
      const next =
        between(short, left) ||
        short
          .filter((row) => left.some((run) => run > row.length))
          .map(nextTo)
          .filter(Boolean)
          .sort((p, q) => q.gain - p.gain)[0];
      if (!next) return;
      found.push(next);
    }
  }

  // The mana on the title bar is always in the same place: discs of one size, side by
  // side from the right end.
  function manaDiscs(light, w, h, { count, right, scale }) {
    const reach = 15.5 * scale,
      edge = ringOf(reach * 0.93, w),
      outside = ringOf(reach * 1.12, w);
    let best = { score: -Infinity };
    for (let y = Math.round(h / 2 - 5 * scale); y <= h / 2 + 3 * scale; y++)
      for (let x = Math.round(right - 7 * scale); x <= right + 5 * scale; x++)
        for (const pitch of [34.5, 35, 35.5]) {
          const places = Array.from({ length: count }, (_, n) => Math.round(x - n * pitch * scale));
          let score = 0;
          for (const place of places)
            for (let n = 0; n < TURNS; n++) score += light[y * w + place + edge[n]] - light[y * w + place + outside[n]];
          if (score > best.score) best = { score, places, y };
        }
    return best.places.map((x) => ({ x, y: best.y, reach }));
  }

  // Marks the letters: the lightest thing on the glass. What shows of the old art may
  // be light too, and how light is told by how much the glass varies.
  function inkOf(ink, light, inside, grounds, w, h, { scale, rows: [highest, lowest] }) {
    const least = 2.5 * scale * scale,
      letters = [],
      plain = [];
    for (let i = 0; i < ink.length; i += 3) {
      if (inside[i] < 0.95) continue;
      const over = light[i] - grounds[Math.floor(i / w)];
      if (over > 45 && light[i] > 150) letters.push(light[i]);
      else if (over < 45) plain.push(over);
    }
    const white = letters.sort((p, q) => p - q)[Math.floor(letters.length * 0.9)] || 255,
      varies = Math.sqrt(mean(plain.map((over) => over * over)) || 0),
      seen = new Uint8Array(ink.length);
    const isLight = (i) => {
      const ground = grounds[Math.floor(i / w)];
      return inside[i] > 0.5 && light[i] > Math.max(120, ground + (white - ground) * 0.45, ground + varies * 2);
    };
    for (let start = 0; start < ink.length; start++) {
      if (seen[start] || !isLight(start)) continue;
      const piece = [start];
      let top = 0,
        first = h,
        last = 0;
      seen[start] = 1;
      for (let n = 0; n < piece.length; n++) {
        const y = Math.floor(piece[n] / w);
        top = Math.max(top, light[piece[n]] - grounds[y]);
        first = Math.min(first, y);
        last = Math.max(last, y);
        for (const next of [piece[n] - 1, piece[n] + 1, piece[n] - w, piece[n] + w])
          if (next >= 0 && next < ink.length && !seen[next] && isLight(next)) {
            seen[next] = 1;
            piece.push(next);
          }
      }
      const ground = grounds[Math.floor(start / w)];
      if (last < highest || first > lowest) continue;
      if (piece.length >= least && top > Math.min(varies * 3.4, (white - ground) * 0.88))
        for (const i of piece) ink[i] = 1;
    }
    return white;
  }

  // The slash of +1/+1 is so thin that on small letters it comes out grey, or in pieces. It is
  // a straight line that leans, as tall as a letter and no taller, with one on each side.
  function inkSlashes(ink, light, inside, grounds, w, h, { white, scale, slashes }) {
    const found = [],
      aside = Math.round(2.6 * scale),
      reach = Math.round(12 * scale),
      parts = Array.from({ length: 13 }, (_, n) => n / 12 - 0.5);
    // How much lighter it is there than on both sides.
    const over = (i) => light[i] - Math.max(light[i - aside], light[i + aside]);
    // Whether there is some of a letter next to it, to the left (-1) or to the right (1).
    const hasLetter = (i, way) => {
      for (let step = aside; step <= reach; step++) if (ink[i + way * step]) return true;
      return false;
    };
    // One of them goes along most of it, where the other may be a minus.
    const isAmong = (steps) =>
      [-1, 1].some((way) => steps.filter((i) => hasLetter(i, way)).length >= steps.length * 0.75);
    for (let y = Math.round(6 * scale); y < h - 6 * scale; y++) {
      const need = (white - grounds[y]) * 0.13;
      for (let x = reach; x < w - reach; x++) {
        const middle = y * w + x;
        if (inside[middle] < 0.95 || over(middle) < need || ink[middle - aside] || ink[middle + aside]) continue;
        if (!hasLetter(middle, -1) || !hasLetter(middle, 1)) continue;
        for (const lean of [0.28, 0.33, 0.38, 0.43, 0.48]) {
          // The part that the shortest one has too says nearly always that it is none.
          const isLine = (off) => over(Math.round(y - off * scale) * w + Math.round(x + off * scale * lean)) > need;
          if ([-3, 3, -5.6, 5.6].filter(isLine).length < 3) continue;
          for (let tall = 12.5 * scale; tall <= 24 * scale; tall += scale) {
            const at = (part) => Math.round(y - part * tall) * w + Math.round(x + part * tall * lean),
              gains = parts.map((part) => over(at(part)));
            if (!(gains.filter((gain) => gain > need).length >= 12) || mean(gains) < need * 1.5) continue;
            // It ends there, it is no part of a letter, and it is not all there already.
            if ([-0.62, 0.62].some((part) => over(at(part)) > need)) continue;
            if (parts.some((part) => ink[at(part) - aside] || ink[at(part) + aside])) continue;
            if (!isAmong(parts.slice(2, -2).map(at))) continue;
            const there = parts.filter((part) => ink[at(part)]).length;
            if (there > 10) continue;
            found.push({ x, y, tall, lean, gain: mean(gains) * tall * (16 - there) });
          }
        }
      }
    }
    // The stroke of a leaning letter may pass for one, and does no harm.
    found.sort((one, other) => other.gain - one.gain);
    const kept = [];
    for (const one of found)
      if (kept.length < slashes && kept.every(({ x, y }) => Math.hypot(one.x - x, one.y - y) > reach)) kept.push(one);
    for (const { x, y, tall, lean } of kept)
      for (let off = -Math.ceil(tall / 2); off <= tall / 2; off++) {
        const i = Math.round(y - off) * w + Math.round(x + off * lean),
          least = light[i] - over(i) * 0.6;
        for (let step = -Math.round(1.5 * scale); step <= 1.5 * scale; step++)
          if (light[i + step] > least) ink[i + step] = 1;
      }
  }

  // The power of the other side is written in grey.
  function inkFaint(ink, light, w, [left, top, right, bottom]) {
    const lights = [];
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) lights.push(light[y * w + x]);
    lights.sort((p, q) => p - q);
    const ground = lights[lights.length >> 1],
      grey = lights[Math.floor(lights.length * 0.97)];
    if (grey - ground < 25) return;
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++) if (light[y * w + x] > ground + (grey - ground) * 0.5) ink[y * w + x] = 1;
  }

  // Takes off what is too small or too big to be a letter of the line at the foot.
  function dropBlots(ink, w, h, [least, widest, tallest]) {
    const seen = new Uint8Array(ink.length);
    for (let start = 0; start < ink.length; start++) {
      if (!ink[start] || seen[start]) continue;
      const piece = [start];
      let left = w,
        right = 0,
        top = h,
        bottom = 0;
      seen[start] = 1;
      for (let n = 0; n < piece.length; n++) {
        const x = piece[n] % w,
          y = Math.floor(piece[n] / w);
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        for (const next of [piece[n] - 1, piece[n] + 1, piece[n] - w, piece[n] + w])
          if (ink[next] && !seen[next]) {
            seen[next] = 1;
            piece.push(next);
          }
      }
      if (piece.length < least || right - left > widest || bottom - top > tallest) for (const i of piece) ink[i] = 0;
    }
  }

  // Some panes have thin lines drawn on them, and where the old art was light they
  // pass for letters. A letter has somewhere the full white of the print.
  function dropFaint(ink, light, w, h, least) {
    const seen = new Uint8Array(w * h);
    for (let start = 0; start < ink.length; start++) {
      if (!ink[start] || seen[start]) continue;
      const spot = [start];
      let most = 0;
      seen[start] = 1;
      for (let n = 0; n < spot.length; n++) {
        const i = spot[n],
          x = i % w;
        most = Math.max(most, light[i]);
        for (const next of [x && i - 1, x < w - 1 && i + 1, i >= w && i - w, i + w < ink.length && i + w])
          if (next && ink[next] && !seen[next]) {
            seen[next] = 1;
            spot.push(next);
          }
      }
      if (most < least) for (const i of spot) ink[i] = 0;
    }
  }

  // One pane: the letters stay as printed, and behind them goes glass that lets the
  // new picture through as it did the old one.
  function cleanGlass(
    data,
    W,
    H,
    glass,
    { name, signs, runs = [], spoken, slashes = 0, left, top, right, bottom, scale, faint, anew, least, drawn },
    art,
  ) {
    // A strip of glass beside the box, with nothing printed on it.
    const strip = name === "left" || name === "right";
    const w = right - left,
      h = bottom - top,
      size = w * h,
      light = new Float32Array(size),
      inside = new Float32Array(size),
      // Where each pixel of the pane is on the scan.
      places = new Int32Array(size),
      at = (i) => places[i];
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) places[i] = ((top + y) * W + left + x) * 4;
    for (let i = 0; i < size; i++) {
      const p = at(i);
      light[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      inside[i] = glass[p / 4];
    }
    // The letters, and around them how far each pixel is from the light of one.
    const ink = new Uint8Array(size),
      grounds = groundsOf(light, inside, w, h);
    let white = 255;
    if (name === "foot") {
      // Over the art itself, a letter is a thin white thing: lighter than what is around.
      const wide = blur(light, w, h, Math.round(8 * scale));
      const strokes = light.map((value, i) => {
        const p = at(i),
          grey = Math.max(data[p], data[p + 1], data[p + 2]) - Math.min(data[p], data[p + 1], data[p + 2]);
        return grey > 45 ? 0 : value - wide[i];
      });
      for (let i = 0; i < size; i++) if (inside[i] > 0.5 && light[i] > 175 && strokes[i] > 45) ink[i] = 1;
      dropBlots(ink, w, h, [2 * scale * scale, 26 * scale, 16 * scale]);
    } else if (!strip)
      white = inkOf(ink, light, inside, grounds, w, h, {
        scale,
        rows: name === "box" ? [0, h] : [h / 2 - 16 * scale, h / 2 + 14 * scale],
      });
    // No letter there has a colour: that is what is left of the art.
    if (name === "title")
      for (let i = 0; i < size; i++) {
        const p = at(i);
        if (ink[i] && Math.max(data[p], data[p + 1], data[p + 2]) - Math.min(data[p], data[p + 1], data[p + 2]) > 60)
          ink[i] = 0;
      }
    if (faint) inkFaint(ink, light, w, [faint[0] - left, faint[1] - top, faint[2] - left, faint[3] - top]);
    if (least) dropFaint(ink, light, w, h, least);
    if (slashes) inkSlashes(ink, light, inside, grounds, w, h, { white, scale, slashes });
    // The shiny edge along the top of a bar is above every letter and symbol.
    const shiny = name === "title" || name === "type" ? Math.round(h / 2 - 17.5 * scale) : 0;
    ink.fill(0, 0, Math.max(0, shiny) * w);
    const colourAt = (i) => {
      const p = at(i);
      return [data[p], data[p + 1], data[p + 2]];
    };
    const discs = { sizes: [8.6 * scale, 14.5 * scale], covered: 9, spoken };
    // All of them have one size on a card; a round letter is smaller.
    const alike = (list, [first] = list) =>
        list.filter((one) => Math.abs(one.reach - first.reach) <= Math.max(2, first.reach * 0.12)),
      found =
        name === "title" && signs
          ? manaDiscs(light, w, h, { count: signs, right: 608 * scale - left, scale })
          : name === "box" && signs
            ? alike(findDiscs(light, colourAt, w, h, discs)).slice(0, signs)
            : [];
    // The tree of the green one and the sun of the white one hide more of the edge.
    if (name === "box" && found.length < signs)
      for (const one of findDiscs(light, colourAt, w, h, {
        ...discs,
        covered: 11,
        colours: HIDDEN,
        close: 45,
        enough: 13,
      })) {
        const apart = found.every(({ x, y }) => Math.hypot(one.x - x, one.y - y) > one.reach * 1.5),
          like = !found.length || Math.abs(one.reach - found[0].reach) <= Math.max(2, found[0].reach * 0.12);
        if (apart && like && found.length < signs) found.push(one);
      }
    if (name === "box" && found.length && found.length < signs) fillRuns(found, runs, signs, light, w, h);
    // With the art over the letters they are written again, and only the mana is kept.
    if (anew) ink.fill(0);
    for (const { x, y, reach } of found)
      for (let i = 0; i < size; i++) if (Math.hypot((i % w) - x, Math.floor(i / w) - y) <= reach) ink[i] = 1;
    const near = widen(ink, w, h, Math.round(3.2 * scale));
    // The symbol of the set has colours of its own.
    const mark = name === "type" ? [0.81 * W - left, 0.92 * W - left] : null;
    if (mark) for (let i = 0; i < size; i++) if (i % w > mark[1]) ink[i] = 0;
    // The glass is shaded along its ends, which are round: a column counts from there.
    const from = new Int32Array(h).fill(-1),
      to = new Int32Array(h).fill(-1);
    for (let i = 0; i < size; i++)
      if (inside[i] > 0.5) {
        const y = Math.floor(i / w);
        if (from[y] < 0) from[y] = i % w;
        to[y] = i % w;
      }
    const columnOf = (x, y) =>
      from[y] < 0 || name === "box" ? x : clamp(x < w / 2 ? x - from[y] : w - 1 - (to[y] - x), 0, w - 1);

    // The light along its upper edge.
    const gleam = from.findIndex((x) => x >= 0) + 2.5 * scale;
    // What the glass looks like without letters: a colour for each row and column.
    // The lines of the frame that are drawn on it are laid again at the end.
    const lineAt = (i) => (drawn ? drawn.layer[at(i) / 4] : 0),
      plain = [];
    for (let i = 0; i < size; i++)
      if (inside[i] > 0.95 && !near[i] && !(mark && i % w > mark[0]) && lineAt(i) < 0.1) plain.push(i);
    if (plain.length < size * 0.05) return;
    const rows = [0, 1, 2].map(() => new Float32Array(h)),
      columns = [0, 1, 2].map(() => new Float32Array(w)),
      inRow = new Float32Array(h),
      inColumn = new Float32Array(w),
      all = [0, 0, 0];
    for (const i of plain) {
      const p = at(i),
        y = Math.floor(i / w),
        x = columnOf(i % w, y);
      inRow[y]++;
      inColumn[x]++;
      for (let k = 0; k < 3; k++) {
        rows[k][y] += data[p + k];
        columns[k][x] += data[p + k];
        all[k] += data[p + k];
      }
    }
    for (let k = 0; k < 3; k++) all[k] /= plain.length;
    const smooth = (sums, counts, by, middle) => {
      const values = Float32Array.from(sums),
        out = new Float32Array(sums.length);
      for (let n = 0; n < out.length; n++) {
        // Narrow at the ends, where the edge of the glass is, and wide in the middle.
        const reach = Math.min(by, Math.max(0, Math.min(n, out.length - 1 - n) - Math.round(scale)));
        let sum = 0,
          count = 0;
        for (let j = n - reach; j <= n + reach; j++) {
          sum += values[j];
          count += counts[j];
        }
        out[n] = count > reach ? sum / count - middle : 0;
      }
      return out;
    };
    const boxed = name === "box" || strip,
      byRow = rows.map((sums, k) => smooth(sums, inRow, boxed ? Math.round(30 * scale) : 1, all[k])),
      byColumn = columns.map((sums, k) => smooth(sums, inColumn, Math.round(60 * scale), all[k]));

    // Under the symbol the glass goes on as before it, and ends as it does on the left.
    if (mark) {
      const last = Math.floor(mark[0]) - 1,
        end = Math.round(24 * scale);
      for (const values of byColumn)
        for (let x = last; x < w; x++)
          values[x] = values[last] + (w - 1 - x < end ? values[w - 1 - x] - values[end] : 0);
    }

    // How much the old art shows, by how uneven the glass is next to the window.
    let uneven = 0;
    for (const i of plain) {
      const p = at(i),
        y = Math.floor(i / w),
        x = columnOf(i % w, y);
      for (let k = 0; k < 3; k++) uneven += (data[p + k] - all[k] - byRow[k][y] - byColumn[k][x]) ** 2;
    }
    uneven = Math.sqrt(uneven / plain.length / 3);
    const spread = artSpread(data, W, H, art, scale),
      through =
        name === "foot"
          ? 1
          : anew
            ? THROUGH
            : uneven < 3.2
              ? 0
              : clamp(Math.max(uneven / spread.uneven, 0.3), 0, THROUGH);
    if (!through) return;

    const symbol =
      mark &&
      symbolOf(
        (i) => {
          const p = at(i),
            y = Math.floor(i / w);
          if (y < shiny) return 0;
          const off = Math.max(...[0, 1, 2].map((k) => Math.abs(data[p + k] - all[k] - byRow[k][y])));
          return light[i] > grounds[y] + 12 || off > 75 ? off : 0;
        },
        inside,
        w,
        h,
        mark,
        Math.round(8 * scale),
      );
    const strong = new Float32Array(size);
    for (let i = 0; i < size; i++) strong[i] = ink[i];
    // The letters throw a small shadow down and to the right.
    const shade = blur(strong, w, h, Math.max(1, Math.round(1.6 * scale))),
      shift = Math.round(1.1 * scale) + Math.round(1.4 * scale) * w;
    const kept = new Uint8ClampedArray(size * 3);
    for (let i = 0; i < size; i++) for (let k = 0; k < 3; k++) kept[i * 3 + k] = data[at(i) + k];
    const reach = Math.round(1.6 * scale),
      base = [0, 0, 0];
    for (let i = 0; i < size; i++) {
      if (inside[i] < 0.02) continue;
      const p = at(i),
        y = Math.floor(i / w),
        x = i % w,
        column = columnOf(x, y);
      for (let k = 0; k < 3; k++) {
        if (through === 1) base[k] = 0;
        else if (anew) base[k] = clamp(anew[k] + (y < gleam ? 60 : 0), 0, 255);
        else
          base[k] = clamp(
            (all[k] + byRow[k][y] + byColumn[k][column] - through * spread.middle[k]) / (1 - through),
            0,
            255,
          );
      }
      let letter = ink[i],
        colour = i;
      if (mark && x > mark[0] && x < mark[1]) {
        letter = Math.max(letter, symbol[i]);
      } else if (!letter && near[i]) {
        // On the edge of a letter: part letter, part glass.
        let best = 0;
        for (let j = -reach; j <= reach; j++)
          for (let q = -reach; q <= reach; q++) {
            const n = i + j * w + q;
            if (x + q < 0 || x + q >= w || n < 0 || n >= size || !ink[n]) continue;
            if (light[n] > best) {
              best = light[n];
              colour = n;
            }
          }
        const behind = all[1] + byRow[1][y] + byColumn[1][column];
        letter = best > behind + 20 && !anew ? clamp((light[i] - behind - 14) / (best - behind - 14), 0, 1) : 0;
      }
      const shadow = clamp((shade[i - shift] || 0) * 1.5, 0, 0.8),
        line = lineAt(i),
        clear = through * (1 - line),
        behind = shadow + (1 - shadow) * (1 - clear),
        solid = letter + (1 - letter) * behind,
        amount = inside[i];
      for (let k = 0; k < 3; k++) {
        const pane = (1 - through) * (1 - line) * base[k] + (line && line * drawn.colour[k]),
          mixed = !solid ? 0 : (letter * kept[colour * 3 + k] + (1 - letter) * (1 - shadow) * pane) / solid;
        data[p + k] = data[p + k] * (1 - amount) + mixed * amount;
      }
      data[p + 3] = Math.round(data[p + 3] * (1 - amount) + 255 * solid * amount);
    }
  }
  // The light of the glass on each row. Letters never cover most of one, and its
  // shiny edge covers all of it.
  function groundsOf(light, inside, w, h) {
    return Float32Array.from({ length: h }, (_, y) => {
      const values = [];
      for (let x = 0; x < w; x += 5) if (inside[y * w + x] > 0.5) values.push(light[y * w + x]);
      return values.sort((a, b) => a - b)[Math.floor(values.length * 0.4)] || 0;
    });
  }
  // The symbol of the set: what is far from the colour of the glass and touches
  // something that is very far from it. What shows of the old art never is.
  function symbolOf(offAt, inside, w, h, [first, last], reach) {
    const off = new Float32Array(w * h),
      kept = new Float32Array(w * h),
      queue = [];
    for (let y = 0; y < h; y++)
      for (let x = Math.ceil(first); x < Math.min(w, last); x++) {
        const i = y * w + x;
        if (inside[i] < 0.95) continue;
        off[i] = offAt(i);
        if (off[i] > 95) queue.push(i);
      }
    const seen = new Uint8Array(w * h);
    for (const i of queue) seen[i] = reach + 1;
    for (let n = 0; n < queue.length; n++) {
      const i = queue[n];
      kept[i] = clamp((off[i] - 34) / 30, 0, 1);
      for (const next of seen[i] > 1 ? [i - 1, i + 1, i - w, i + w] : [])
        if (off[next] > 34 && !seen[next]) {
          seen[next] = seen[i] - 1;
          queue.push(next);
        }
    }
    return kept;
  }
  // The middle colour of the art on the scan and how uneven it is.
  function artSpread(data, W, H, art, scale) {
    const step = Math.max(3, Math.round(4 * scale)),
      found = [[], [], []];
    for (let y = Math.round(H * 0.3); y < H * 0.62; y += step)
      for (let x = 0; x < W; x += step) {
        const i = y * W + x;
        if (art[i] > 0.99) for (let k = 0; k < 3; k++) found[k].push(data[i * 4 + k]);
      }
    if (!found[0].length) return { middle: [90, 90, 90], uneven: 50 };
    const middle = found.map(mean),
      uneven = Math.sqrt(mean(found.map((values, k) => mean(values.map((value) => (value - middle[k]) ** 2)))));
    return { middle, uneven: Math.max(20, uneven) };
  }

  return { clean: cleanGlass };
});
