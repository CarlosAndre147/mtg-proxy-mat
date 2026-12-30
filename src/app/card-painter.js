"use strict";

/* ------------------------------------------------------------
 * Translated words over the scan of a card, whatever its kind. Only the printed
 * letters are taken out, and the new ones go where those were
 * (core/card-places.js says where to look on each kind of card).
 * ---------------------------------------------------------- */

const PAINTED_WIDTH = 1344;

function turnedCanvas(image, turn, width, height) {
  const canvas = document.createElement("canvas"),
    sideways = turn % 180 !== 0;
  canvas.width = sideways ? height : width;
  canvas.height = sideways ? width : height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((turn * Math.PI) / 180);
  ctx.drawImage(image, -width / 2, -height / 2, width, height);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return canvas;
}

// The dark line above each bar as it is on this scan. A bar whose line is not clear
// goes by the others, and is not `sure` until its letters are found there. False
// when a box has no bar to go by.
const CLEAR_LINE = 7,
  // On a card 936 tall. A bar has a second line around it, further off than this.
  LINE_REACH = 4;
function settleBars(canvas, parts) {
  const sideways = canvas.width > canvas.height,
    width = sideways ? 936 : 672,
    height = sideways ? 672 : 936,
    small = document.createElement("canvas");
  small.width = width;
  small.height = height;
  const pen = small.getContext("2d", { willReadFrequently: true });
  pen.imageSmoothingQuality = "high";
  pen.drawImage(canvas, 0, 0, width, height);
  const { data } = pen.getImageData(0, 0, width, height);
  releaseImage(small);
  const lum = (x, y) => lightOf(...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3));
  const depth = (y, from, to) => {
    const steps = [];
    for (let x = Math.round(from * width); x < to * width; x += 3)
      steps.push(Math.min(lum(x, y - 4), lum(x, y + 4)) - lum(x, y));
    return steps.sort((a, b) => a - b)[Math.floor(steps.length * 0.3)];
  };
  const clear = [],
    unclear = [];
  for (const part of parts) {
    if (part.kind !== "bar" || !part.lines.length) continue;
    const room = part.end - part.start;
    let best = null;
    for (const line of part.lines) {
      const at = Math.round(line * height);
      for (let move = -LINE_REACH; move <= LINE_REACH; move++) {
        const found = depth(at + move, part.start + room * 0.12, part.end - room * 0.25),
          score = found * (1 - Math.abs(move) * 0.07);
        if (!best || score > best.score) best = { found, score, line, move };
      }
    }
    // Ornaments along the bar would pass for its edge.
    if (part.known) {
      part.top = part.lines[0];
      continue;
    }
    part.top = best.line + best.move / height;
    if (best.found < CLEAR_LINE) unclear.push(part);
    else clear.push({ part, ...best });
  }
  // The bars of two halves stand at the same height.
  for (const { part, line } of clear)
    part.top = clear
      .filter((other) => other.line === line)
      .reduce((a, b) => (b.found > a.found ? b : a)).part.top;
  const usual = clear.reduce((sum, { move }) => sum + move, 0) / (clear.length || 1) / height;
  for (const part of unclear)
    Object.assign(part, { sure: false, top: part.lines[0] + usual, tops: part.lines.map((line) => line + usual) });
  const bottom = parts.find((part) => part.what === "type")?.top ?? null;
  for (const part of parts)
    if (part.under === "type") {
      if (bottom === null) return false;
      part.area = part.area.map((value, i) => (i === 1 ? value + bottom : value));
      part.text = part.text.map((value, i) => (i === 1 ? value + bottom : value));
    }
  return true;
}

// How far the dark plate under the name of an old token goes, as fractions.
function plateAt(ctx, top, height) {
  const { width: W, height: H } = ctx.canvas,
    y = Math.round((top + height * 0.16) * H),
    { data } = ctx.getImageData(0, y, W, 1),
    dark = (x) => lightOf(data[x * 4], data[x * 4 + 1], data[x * 4 + 2]) < 85;
  const reach = (step) => {
    let x = Math.round(W / 2),
      last = x;
    // The letters nearly touch that row.
    for (; Math.abs(x - last) < 0.02 * W && x > 0 && x < W; x += step) if (dark(x)) last = x;
    return last / W;
  };
  return [reach(-1) + 0.006, reach(1) - 0.006];
}

const OUTLINED = 0.28;

// Where the letters near a bar stand, as a fraction: the row under which most of the
// ink ends, with nothing over the capitals either. Null for letters with an outline,
// that would lose it.
function letterBase(ctx, usual, start, end, cap) {
  const { width: W, height: H } = ctx.canvas,
    reach = Math.round(0.024 * H),
    step = Math.max(1, Math.round(0.002 * H)),
    tall = Math.round(cap * H),
    above = Math.round(tall * 1.35) + step * 3,
    x = Math.round(start * W),
    y = Math.max(0, Math.round(usual * H) - reach - above),
    w = Math.round((end - start) * W),
    h = above + reach * 2 + step * 3 + 1,
    { data } = ctx.getImageData(x, y, w, h),
    lum = new Float32Array(w * h);
  for (let i = 0; i < lum.length; i++) lum[i] = lightOf(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  const some = lum.filter((_, i) => i % 7 === 0).sort(),
    paper = some[some.length >> 1],
    rows = Array.from({ length: h }, (_, j) => {
      let marks = 0;
      for (let i = 0; i < w; i++) if (Math.abs(lum[j * w + i] - paper) > 50) marks++;
      // A line of the frame.
      return marks > w * 0.75 ? 0 : marks / w;
    }),
    mean = (from) => (rows[from] + rows[from + step] + rows[from + step * 2]) / 3;
  const middle = Math.round(usual * H) - y;
  let best = { score: 0.03, at: middle };
  for (let j = Math.max(above, middle - reach); j < h - step * 3; j++) {
    const drop = mean(j - step * 2) - mean(j + 1),
      rise = mean(j - Math.round(tall * 0.55)) - mean(j - Math.round(tall * 1.3) - step),
      score = Math.min(drop, rise) * (1 - (Math.abs(j - middle) / reach) * 0.6);
    if (score > best.score) best = { score, at: j };
  }
  const both = Array.from({ length: h }, (_, j) => {
    let lighter = 0,
      darker = 0;
    for (let i = 0; i < w; i++) {
      if (lum[j * w + i] > paper + 50) lighter++;
      if (lum[j * w + i] < paper - 50) darker++;
    }
    return Math.min(lighter, darker) / w;
  });
  if (both.sort((a, b) => b - a)[Math.round(tall * 0.6)] > OUTLINED && Math.abs(best.at - middle) > reach * 0.4) return null;
  return (y + best.at) / H;
}

// Where the printed words of a bar are when its lines do not say it, or null.
const wordsOn = (ctx, bar, printed) =>
  (bar.sure === false || bar.odd || bar.letterings?.length) && !bar.center
    ? findPrinted(ctx, bar, printed) ||
      // Some have the name higher or lower than any other.
      (bar.odd && bar.what === "name" && findPrinted(ctx, bar, printed, 0.06)) ||
      null
    : null;
// Takes the printed words off a bar, and gives back what writes others there. Null when
// it is not sure to be there and its letters are not either. `found` is from wordsOn.
function clearBarOf(ctx, bar, printed, coins, found) {
  if (found) return clearFound(ctx, bar, found, coins);
  // Written in some other way, or with a drawing over it.
  if (bar.odd && bar.what === "name") return null;
  if (bar.sure !== false || !bar.tops) return clearBarAt(ctx, bar, printed, coins);
  for (const top of bar.tops) {
    bar.top = top;
    const write = clearBarAt(ctx, bar, printed, coins);
    if (write) return write;
  }
  return null;
}
// The same when the words were found by their drawing.
function clearFound(ctx, bar, found, coins) {
  const { width: W, height: H } = ctx.canvas,
    { start, base, cap, length, lettering } = found,
    edge = (bar.lines.length ? 0.075 : 0.05) * bar.height,
    top = base - bar.base,
    end = Math.max(start + length + 0.03, bar.end - (coins ? coins * bar.coin + bar.coin * 0.2 : 0)),
    { ink, outline, first } = erasePrinted(
      ctx,
      [
        Math.max(0, start - 0.03),
        Math.min(top + edge, base - cap * 1.25),
        Math.min(1, end),
        Math.max(top + bar.height - edge, base + cap * 0.3),
      ],
      found,
    );
  bar.top = top;
  const write = (ctx, text, asked) => {
    const own = asked === "standard" ? undefined : lettering,
      size = own ? cap : Math.min(cap, bar.cap * 1.12),
      // What stood in the middle stays there.
      middle = bar.what === "name" && lettering?.center,
      room = middle && 0.72 * W,
      wide = middle && titleLine(ctx, CardLettering.inLetters(text, own), size * H, room, own).width;
    paintTitle(ctx, W, H, { cap: size, outline, lettering: own }, text, {
      ink,
      base: base * H,
      start: middle ? middle * W - wide / 2 : (first ?? start) * W,
      right: middle ? middle * W + wide / 2 + 0.021 * W : end * W,
    });
  };
  return Object.assign(write, { lettering });
}
// Whether there are letters right before the place where they should start: the bar is
// not the one it seems, and the first one would stay cut in two.
function startsBefore(ctx, start, base, cap) {
  const { width: W, height: H } = ctx.canvas,
    x = Math.round((start - 0.02) * W),
    w = Math.round(0.0115 * W),
    h = Math.round(cap * 0.9 * H),
    { data } = ctx.getImageData(x, Math.round(base * H) - h, w, h),
    lum = Float32Array.from({ length: w * h }, (_, i) => lightOf(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])),
    middle = lum.slice().sort()[lum.length >> 1];
  return lum.filter((value) => Math.abs(value - middle) > 70).length > lum.length * 0.1;
}

// How far the ink of a name is from the bar it was on, in light.
function contrastOn({ strip: { data }, ink }) {
  const bar = [];
  for (let i = 0; i < data.length; i += 44) bar.push(lightOf(data[i], data[i + 1], data[i + 2]));
  return Math.abs(lightOf(...ink.match(/\d+/g).map(Number)) - bar.sort((a, b) => a - b)[bar.length >> 1]);
}
function clearBarAt(ctx, bar, printed, coins) {
  const { width: W, height: H } = ctx.canvas,
    { height, start, cap, coin, center } = bar,
    natural = titleLine(ctx, printed, cap * H, Infinity).width / W;
  if (bar.sure === false && !center) {
    const found = letterBase(ctx, bar.top + bar.base, start, Math.min(bar.end, start + natural), cap);
    if (found === null) return null;
    bar.top = found - bar.base;
  }
  const { top } = bar,
    edge = (bar.lines.length ? 0.075 : 0.05) * height,
    bottom = top + height - edge;
  let end = bar.end - (coins ? coins * coin + coin * 0.2 : 0);
  if (bar.symbol) {
    end = typeLineEnd(ctx, W, bar.end * W, top * H, bottom * H) / W;
    // Without a symbol, what comes before that gap is the last letters.
    if (natural < bar.end - start && end < start + natural * 0.93) end = bar.end;
  }
  if (center) {
    // Tokens: light on a dark bar, or the other way round.
    const [left, right] = bar.plate ? plateAt(ctx, top, height) : [start, end],
      { ink } = eraseText(
        ctx,
        W,
        H,
        { area: [left, top + edge, right, bottom], size: height * 0.7, avoid: [] },
        { light: bar.plate || bar.plain },
      );
    return (ctx, text) => {
      const line = titleLine(ctx, text, cap * H, (right - left) * W * 0.94);
      ctx.save();
      ctx.translate(center * W - line.width / 2, (top + height / 2 + cap / 2 + (bar.drop || 0)) * H);
      ctx.scale(line.squeeze, 1);
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = ink;
      ctx.fillText(text, 0, 0);
      ctx.restore();
    };
  }
  const frame = {
    title: [start - (bar.dot ? 0.005 : 0.012), top + edge, end + 0.006, bottom],
    art: [0, bottom + 0.001, 1, 1],
    text: start,
    cap,
    wide: 1.01,
    base: top + bar.base,
  };
  if (bar.odd && start < 0.1 && startsBefore(ctx, start, top + bar.base, cap)) return null;
  const erase = () => {
    const erased = eraseTitle(ctx, W, H, frame, { mana: 0, printed: [printed + "n"] });
    // On a bar of gold the shadow of white letters is all that stands out.
    if (bar.pale && contrastOn(erased) < 60) erased.ink = bar.pale;
    return erased;
  };
  const writer = (erased) => (ctx, text) => paintTitle(ctx, W, H, frame, text, erased),
    room = Math.min(natural, end - start) * W;
  if (bar.sure !== false) {
    const erased = erase();
    // Letters somewhere else on the bar: it is not the one it seems.
    if (erased.from === null || erased.from - start * W > 0.03 * W || Math.abs((erased.to - erased.from) / room - 1) > 0.38)
      return null;
    return writer(erased);
  }
  const y = Math.round(frame.title[1] * H),
    before = ctx.getImageData(0, y, W, Math.round(height * H));
  // The letters start a little further out on some, where others have an ornament.
  for (const slack of bar.dot ? [0.0075] : [0.015, 0.0075, 0.002]) {
    frame.slack = slack;
    const erased = erase();
    if (
      erased.from !== null &&
      Math.abs(erased.from - start * W) < 0.016 * W &&
      Math.abs((erased.to - erased.from) / room - 1) < 0.2
    )
      return writer({ ...erased, start: erased.from });
    ctx.putImageData(before, 0, y);
  }
  return null;
}

// The thin line printed between two paragraphs, or the middle of the gap.
function dividerIn({ data, width }, left, right, top, bottom) {
  const mean = (y) => {
    let sum = 0;
    for (let x = left; x < right; x += 2) {
      const i = (y * width + x) * 4;
      sum += lightOf(data[i], data[i + 1], data[i + 2]);
    }
    return (sum * 2) / (right - left);
  };
  let best = { depth: 2.5, y: (top + bottom) / 2 };
  for (let y = top; y <= bottom; y++) {
    const depth = Math.min(mean(y - 6), mean(y + 6)) - mean(y);
    if (depth > best.depth) best = { depth, y };
  }
  return best.y;
}

// Rows of the scan as they were, which have none of the text: the thin rules between
// paragraphs and the edge of the frame look like more of it.
function putBack(ctx, before, { y, strip }, places) {
  const pad = Math.round(0.003 * before.height);
  places.slice(1).forEach(([next], i) => {
    const from = Math.round(y + places[i][1]) + pad,
      to = Math.round(y + next) - pad;
    if (from < to && to < y + strip.height) ctx.putImageData(before, 0, 0, 0, from, before.width, to - from);
  });
}

// The strip with the cost of a level, from the scan: as it was, and with the words taken
// out. It has a shading of its own, which goes on along each row from its empty part.
function levelStrip(before, { x, y, found }, [top, bottom]) {
  const { width: W, height: H } = before,
    { W: across } = found.small,
    said = [],
    from = Math.round(y + top) - Math.round(0.003 * H),
    rows = Math.round(y + bottom) + Math.round(0.005 * H) - from,
    pad = Math.round(0.007 * W),
    end = x + across * 2;
  for (let i = 0; i < across; i++)
    for (let j = top / 2; j <= bottom / 2; j++)
      if (found.words[j * across + i]) {
        said.push(x + i * 2);
        break;
      }
  const gap = said.slice(1).reduce((most, at, i) => (at - said[i] > most[1] - most[0] ? [said[i], at] : most), [0, 0]),
    // The strip has a notch in the middle.
    middle = (x + end) / 2,
    notch = 0.03 * W,
    left = [gap[0] + pad, Math.min(gap[1] - pad, middle - notch)],
    right = [Math.max(gap[0] + pad, middle + notch), gap[1] - pad];
  if (!said.length || left[1] - left[0] < pad || right[1] - right[0] < pad) return null;
  const part = () => new ImageData(before.data.slice(from * W * 4, (from + rows) * W * 4), W, rows),
    was = part(),
    clean = part(),
    // Back and forth over the empty part, so that it has no seams.
    over = (first, last, [a, b], edge) => {
      const span = b - a - 1;
      for (let at = first; at < last; at++) {
        const step = Math.abs(at - edge) % (span * 2),
          near = step > span ? span * 2 - step : step,
          source = Math.round(edge === a ? a + near : b - 1 - near);
        for (let j = 0; j < rows; j++) {
          const i = (j * W + at) * 4,
            k = (j * W + source) * 4;
          for (let c = 0; c < 3; c++) clean.data[i + c] = was.data[k + c];
        }
      }
    };
  over(x, Math.round(left[0]), left.map(Math.round), Math.round(left[0]));
  over(Math.round(right[1]), Math.min(said.at(-1) + pad, W), right.map(Math.round), Math.round(right[1]));
  return {
    // Which of them the words that go there need.
    put: (ctx, usual) => ctx.putImageData(usual ? was : clean, 0, from, x, 0, end - x, rows),
    right: said.at(-1) + 2,
    wide: said.at(-1) + 2 - gap[1],
  };
}

// The name an English edition has instead of the one of the card, if any.
function aliasOn(print, side) {
  const face = print.card_faces?.[side],
    name = face?.flavor_name || print.flavor_name || (print.lang === "en" && (face || print).printed_name);
  return name && name !== (face || print).name ? name : null;
}

function moveDown(box, by) {
  for (const place of [box.area, box.text]) place[1] += by;
}

// As many pieces as there are places for them on the card: what the person wrote may
// have more or fewer paragraphs than the printed text.
function evened(pieces, printed) {
  if (pieces.length === printed.length) return pieces;
  return printed.map((place, i) => ({
    ...place,
    end: undefined,
    text: (i < printed.length - 1 ? pieces.slice(i, i + 1) : pieces.slice(i))
      .map((piece) => piece.text)
      .join("\n"),
  }));
}

// On a saga with much to say before its chapters the first numeral stands lower, and the
// last lines go on beside the ribbon.
function lowerNumbers(box, bottom) {
  if (!box.leads) return null;
  const [[left, top, right, end], ...others] = box.avoid;
  if (bottom < top) return null;
  return { ...box, avoid: [[left, top, box.ribbon, end], [left, bottom + 0.006, right, end], ...others] };
}

// Takes the printed text out of a box, and gives back what writes other `pieces` in it.
// Null when it stays as it was.
function clearBoxOf(ctx, box, pieces, printed, { lang, watermark, light, own, lettering }) {
  const { width: W, height: H } = ctx.canvas,
    symbols = printed.some((piece) => /\{/.test(piece.text + (piece.end || ""))),
    before = box.rows ? ctx.getImageData(0, 0, W, H) : null,
    marks = { symbols, bar: !box.rows, watermark, light },
    [left, top, right, bottom] = box.text,
    placesIn = (from) =>
      box.rows ? TextScan.paragraphs(from.found, printed.length) : [[top * H - from.y, bottom * H - from.y]];
  let erased = eraseText(ctx, W, H, box, marks),
    places = placesIn(erased);
  const lower = box.rows && places && lowerNumbers(box, (erased.y + places[box.leads - 1]?.[1]) / H);
  if (lower) {
    ctx.putImageData(before, 0, 0);
    erased = eraseText(ctx, W, H, lower, marks);
    places = placesIn(erased);
  }
  // Some editions of the same card have the text in the middle and others do not.
  const centered = box.centered || (box.either && erased.start !== null && erased.start - box.text[0] * W > 0.02 * W),
    fitted = (some) => (own ? evened(some, printed) : some),
    whole = (some) => some.map((piece) => piece.text).join("\n");
  if (!box.rows && !centered)
    return (ctx, pieces, flavor = "", asked) => {
      const { length } = whole(printed) + flavor;
      paintText(ctx, W, H, box, {
        rules: whole(fitted(pieces)),
        flavor,
        // A line or two do not tell how large they are.
        like: length > 60 ? length : 0,
        frame: {},
        erased,
        lang,
        lettering: asked === "standard" ? undefined : lettering,
      });
    };
  // Without a place for each one the printed text says more than a guess.
  if (!places || fitted(pieces).length !== printed.length) {
    if (before) ctx.putImageData(before, 0, 0);
    return null;
  }
  // The pieces before the first with a place beside it can be one paragraph.
  const joined = box.together ? fitted(pieces).findIndex((piece) => piece.beside) : 0,
    textsOf = (some) => {
      if (!box.rows) return [{ text: whole(fitted(some)) }];
      const all = fitted(some);
      return joined > 1 ? [{ text: whole(all.slice(0, joined)) }, ...all.slice(joined)] : all;
    };
  if (joined > 1) places = [[places[0][0], places[joined - 1][1]], ...places.slice(joined)];
  const from = (piece) => (piece.beside ? 0.118 : piece.left || left) * W,
    usual = textsOf(pieces),
    limits = [top * H];
  for (let i = 1; i < places.length; i++)
    limits.push(
      dividerIn(
        before,
        Math.round(from(usual[i])),
        Math.round(right * W),
        Math.round(erased.y + places[i - 1][1]) + 2,
        Math.round(erased.y + places[i][0]) - 2,
      ),
    );
  limits.push(bottom * H);
  if (box.rows) putBack(ctx, before, erased, places);
  const strips = usual.map((_, i) => (printed[i]?.end && erased.found.words ? levelStrip(before, erased, places[i]) : null));
  const long = printed.reduce((sum, piece) => sum + piece.text.length, 0) > 60,
    largest = Math.min((box.size * H) / LEADING, erased.pitch && long ? (erased.pitch * 1.06) / LEADING : Infinity);
  return (ctx, pieces) => {
    const pen = textPen(ctx, APART, lang),
      texts = textsOf(pieces);
    const lay = (size) =>
      texts.map((piece, i) =>
        CardText.fit(box.italic ? "" : piece.text, box.italic ? piece.text : "", {
          size,
          leading: LEADING,
          left: from(piece),
          top: limits[i] + 0.002 * H,
          right: right * W,
          bottom: limits[i + 1] - 0.002 * H,
          avoid: box.avoid.map(([a, b, c, d]) => [a * W, b * H, c * W, d * H]).filter((corner) => corner[0] > left * W),
          measure: pen.measure,
        }),
      );
    // A heading has a strip of its own and does not make the rest smaller.
    const size = Math.min(...lay(largest).map((laid, i) => (texts[i].end ? largest : laid.size))),
      all = lay(size * 1.0001);
    // It also has the size it was printed in.
    strips.forEach((strip, i) => {
      if (!strip || !texts[i].end) return;
      ctx.font = `700 100px ${textFont(lang)}`;
      const own = (strip.wide / ctx.measureText(printed[i].end).width) * 100;
      all[i] = lay(Math.min(Math.max(own, size * 0.8), largest * 1.1))[i];
    });
    ctx.save();
    ctx.fillStyle = erased.ink;
    all.forEach((laid, i) => {
      const strip = strips[i],
        same = strip && texts[i].text === printed[i].text && texts[i].end === printed[i].end;
      strip?.put(ctx, same);
      if (same) return;
      // In the middle of where it was printed, as far as there is room.
      if (box.rows) {
        const middle = erased.y + (places[i][0] + places[i][1]) / 2,
          room = [limits[i] - laid.top, limits[i + 1] - laid.top - laid.height],
          move = Math.min(Math.max(middle - laid.top - laid.height / 2, room[0]), room[1]);
        if (room[0] < room[1]) for (const line of laid.lines) line.y += move;
      }
      drawLines(ctx, laid, pen, (line) => (centered ? ((left + right) * W - line.width) / 2 : from(texts[i])));
      const { end } = texts[i];
      if (end && laid.lines.length) {
        ctx.font = `700 ${laid.size}px ${textFont(lang)}`;
        ctx.fillText(end, (strip?.right || right * W) - ctx.measureText(end).width, laid.lines[0].y + laid.pitch * 0.74);
      }
    });
    ctx.restore();
  };
}

// The places on one image of a card for `said`, the text of each face. What the person
// wrote goes in the ones the printed text has, even without the same parts.
function placesFor(card, print, side, printed, said, own) {
  const places = CardPlaces.viewsOf(card, print, side, printed),
    views = places && CardPlaces.viewsOf(card, print, side, said, own ? printed : undefined),
    same = views?.every((view, v) => view.parts.length === places[v].parts.length);
  if (!places || (!same && !own)) return null;
  // What both halves say stays as it is until somebody writes another.
  if (same && own)
    views.forEach((view, v) =>
      view.parts.forEach((part, p) => {
        if (part.shared) part.kept = part.pieces[0].text === places[v].parts[p].pieces[0].text;
      }),
    );
  if (same) return { places, views };
  const written = new Set();
  return {
    places,
    views: CardPlaces.viewsOf(card, print, side, printed).map((view) => ({
      ...view,
      parts: view.parts.map((part) => {
        if (part.kind !== "box") return part;
        const first = !written.has(part.face);
        written.add(part.face);
        return { ...part, pieces: first ? CardPlaces.plain(said[part.face] ?? said[side]) : [] };
      }),
    })),
  };
}

// The scan without the words that `texts` replaces, what writes others in each of those
// places, and where the small plates go. Null when the frame is not a known one.
function clearWords(bitmap, { card, print, side, texts, lang, lying, printed, own, size, faces, places, views, memo }) {
  const effects = print.frame_effects || [],
    // These come in many shapes, some of them with the usual bars.
    odd = print.full_art || effects.some((effect) => /^(showcase|etched|shatteredglass)$/.test(effect)),
    // The latest ones have the symbol of the set only on the front.
    bare = side && print.layout === "transform" && print.released_at > "2021-07" && !effects.includes("compasslanddfc"),
    // A side with an image of its own is the only one on it.
    single = views.every((view) => view.parts.every((part) => part.face === 0)),
    plaques = [],
    writers = [];
  // Without the type bar there is no telling where the text is, which stays as printed.
  let lost = false,
    letters;
  const [W, H] = size || [
    Math.max(PAINTED_WIDTH, bitmap.width),
    Math.max(Math.round((PAINTED_WIDTH * 88) / 63), bitmap.height),
  ];
  let canvas = turnedCanvas(bitmap, 0, W, H);
  for (const [v, view] of views.entries()) {
    const turned = turnedTo(canvas, view.turn),
      ctx = turned.getContext("2d", { willReadFrequently: true });
    if (!settleBars(turned, view.parts)) return null;
    let adrift = false;
    for (const [p, part] of view.parts.entries()) {
      const at = single ? side : part.face,
        face = faces[at] || faces[0],
        words = texts[at] || {},
        keep = (write) => write && writers.push({ v, p, at, turn: view.turn, write });
      if (part.kind === "bar") {
        // The name of the Godzilla cards and the like is not the one translated.
        const alias = part.what === "name" && aliasOn(print, at),
          text = alias && !own ? null : words[part.what],
          coins = part.what === "name" ? face.mana_cost?.match(/{[^}]+}/g)?.length || 0 : 0;
        if (part.what === "type" && face.color_indicator) Object.assign(part, { start: part.start + 0.037, dot: true });
        if (part.what === "type" && bare) part.symbol = false;
        // These have white names, whatever shows through the glass behind them.
        if (part.what === "name" && effects.includes("inverted")) part.pale ??= "#fff";
        part.letterings = CardLettering.of(print);
        part.odd = odd && !part.known && part.lines.length > 0;
        if (part.odd || !part.lines.length) part.sure = part.coin === 0.043;
        // Until 2014 the tokens did not say that they were.
        const before =
          part.what === "name"
            ? alias || printed?.[at]?.name || face.name
            : print.frame === "2003"
              ? face.type_line.replace(/^Token /, "")
              : face.type_line;
        const { top } = part,
          // The text hangs from the type bar, which has to be found even to stay as it is.
          leads = part.what === "type" && view.parts.some((other) => other.under === "type");
        // Looking for them takes a while, and they stay where they are.
        const spot = [v, p, before].join("/"),
          wanted = text || leads || (part.what === "name" && part.letterings.length),
          found = memo?.found.has(spot) ? memo.found.get(spot) : wanted ? wordsOn(ctx, part, before) : null;
        if (wanted) memo?.found.set(spot, found);
        // The rules go in the letters of the name, also of one that stays.
        if (!text && part.what === "name") letters = found?.lettering;
        if (!text) {
          if (part.sure !== false || !leads) continue;
          if (found) part.top = found.base - part.base;
          else {
            const scan = ctx.getImageData(0, 0, W, H);
            adrift = !clearBarOf(ctx, part, before, coins, null);
            ctx.putImageData(scan, 0, 0);
          }
        }
        const write = text && clearBarOf(ctx, part, before, coins, found);
        if (!text || write) {
          if (leads && !adrift) for (const box of view.parts) if (box.under === "type") moveDown(box, part.top - top);
          if (!text) continue;
          keep(write);
          if (part.what === "name") letters = write.lettering;
          if (part.what === "name" && part.plaque !== false)
            plaques.push({ at, turn: view.turn, text: printed?.[at]?.name || before, ...plaqueUnder(part) });
          continue;
        }
        // On a basic land with a large picture the name says it all.
        if (part.what === "type" && print.full_art && /^Basic /.test(face.type_line)) continue;
        return null;
      } else if ((own ? words.text !== undefined && !part.kept : words.text) && !(adrift && part.under === "type")) {
        const { left } = letters?.text || {};
        if (left) {
          part.area = part.area.with(0, left);
          part.text = part.text.with(0, left + 0.012);
        }
        keep(
          clearBoxOf(ctx, part, part.pieces, places[v].parts[p].pieces, {
            lang,
            own,
            lettering: own && letters?.text,
            watermark: !!(face.watermark || print.watermark || print.promo_types?.includes("fnm")),
            light: effects.includes("inverted") || letters?.text?.light || part.light,
          }),
        );
      }
    }
    lost ||= adrift && view.parts.some((part) => part.under === "type");
    if (lying && view.turn === 90) return { canvas: turned, turn: 90, writers, plaques, lost, lettered: !!letters };
    canvas = turnedTo(turned, 360 - view.turn);
  }
  return { canvas, turn: 0, writers, plaques, lost, lettered: !!letters };
}
// The same canvas when it already is that way up.
const turnedTo = (canvas, turn) => (turn % 360 ? turnedCanvas(canvas, turn, canvas.width, canvas.height) : canvas);

// Scans without some of their words, by which ones: name, text or both. They are large,
// so only the last few stay.
function bareScans(most = 3) {
  const kept = new Map(),
    drop = (key) => {
      releaseImage(kept.get(key)?.canvas);
      kept.delete(key);
    };
  return {
    // Where the printed names were found, for the next time.
    found: new Map(),
    get(key, make) {
      const bare = kept.has(key) ? kept.get(key) : make();
      kept.delete(key);
      kept.set(key, bare);
      if (kept.size > most) drop(kept.keys().next().value);
      return bare;
    },
    clear: () => [...kept.keys()].forEach(drop),
  };
}

// One image of a card with the words of `texts` ({ name, type, text } of each face, and
// for the person's own cards `flavor`) on a canvas, or null when its frame is not a
// known one. What is not there stays as printed: by `printed`, or else in English.
// `lying` gives it on its side. Under the names that changed there is room for a
// small plate, in `plaques`; `lost` says that the place of the text was not found, and
// `lettered` that the edition has letters of its own, which a `lettering` of "standard"
// leaves out. Taking the printed words out is the slow part: `memo` (bareScans) keeps the
// scan without them, for the next words in the same places, as `finish` leaves it.
function paintWords(bitmap, about) {
  const { card, print, side = 0, texts, lying = false, printed, own = false, memo, finish } = about,
    faces = card.card_faces?.length ? card.card_faces : [card],
    was = faces.map((face, i) => printed?.[i]?.text ?? (face.oracle_text || "")),
    said = was.map((text, i) => (own ? texts[i]?.text ?? text : texts[i]?.text || text)),
    { places, views } = placesFor(card, print, side, was, said, own) || {};
  if (!views) return null;
  const key = JSON.stringify([
    faces.map((_, i) => [!!texts[i]?.name, !!texts[i]?.type, own ? texts[i]?.text !== undefined : !!texts[i]?.text]),
    views,
  ], (name, value) => (name === "pieces" ? value.map((piece) => [piece.beside, piece.left, !!piece.end]) : value));
  const clear = () => {
      const bare = clearWords(bitmap, { ...about, side, lying, own, faces, places, views });
      if (bare) finish?.(bare.canvas);
      return bare;
    },
    bare = memo ? memo.get(key, clear) : clear();
  if (!bare) return null;
  // Without a memo nobody needs it clear again.
  let canvas = memo ? turnedCanvas(bare.canvas, 0, bare.canvas.width, bare.canvas.height) : bare.canvas;
  for (const { v, p, at, turn, write } of bare.writers) {
    const part = views[v].parts[p],
      words = texts[at] || {},
      away = (turn - bare.turn + 360) % 360,
      turned = turnedTo(canvas, away),
      ctx = turned.getContext("2d", { willReadFrequently: true });
    if (part.kind === "bar") write(ctx, words[part.what], words.lettering);
    else write(ctx, part.pieces, words.flavor, words.lettering);
    canvas = turnedTo(turned, 360 - away);
  }
  const plaques = bare.plaques.filter(({ at }) => texts[at]?.plate !== false);
  return { canvas, plaques, lost: bare.lost, lettered: bare.lettered };
}
// Where that plate goes, as fractions of the view the bar is on.
const plaqueUnder = ({ top, height, start, end, center, plaque }) => ({
  top: top + height - 0.003,
  middle: center || 0.5,
  room: 0.8,
  ...(plaque === "bar" && { middle: (start + end) / 2, room: (end - start) * 0.86 }),
  ...plaque,
});

function drawTranslated(bitmap, about) {
  if (/^199/.test(about.print.frame)) return drawOldTranslated(bitmap, about);
  const painted = paintWords(bitmap, about);
  return painted && !painted.lost ? canvasJpeg(painted.canvas) : null;
}

// The same on the frames of 1993 and 1997, that print the names in light letters with
// a shadow. The person's own cards are written the same way (app/custom-art.js).
function drawOldTranslated(bitmap, { card, print, side, texts, lang }) {
  const nominal = CustomArt.frameOf(print, side),
    words = texts[side] || {};
  if (!nominal || aliasOn(print, side)) return null;
  const H = Math.max(Math.round((PAINTED_WIDTH * 88) / 63), bitmap.height),
    W = Math.max(PAINTED_WIDTH, bitmap.width),
    canvas = turnedCanvas(bitmap, 0, W, H),
    ctx = canvas.getContext("2d", { willReadFrequently: true }),
    frame = frameOnScan(canvas, nominal);
  if (!frame) return null;
  const face = card.card_faces?.[side] || card,
    mana = face.mana_cost?.match(/{[^}]+}/g)?.length || 0,
    gold = (face.colors || card.colors)?.length > 1,
    [, , , bottom] = frame.art;
  if (words.name)
    paintTitle(ctx, W, H, frame, words.name, eraseTitle(ctx, W, H, frame, { mana, printed: [face.name], gold }));
  if (words.type) {
    // Under the picture. What it says there is often not what it would today.
    const late = print.frame === "1997",
      bar = {
        ...frame,
        title: [frame.title[0], bottom + 0.0095, 0.8, bottom + 0.055],
        art: [frame.art[0], bottom + 0.0575, frame.art[2], 1],
        cap: 0.0235,
        base: bottom + (late ? 0.0455 : 0.039),
      };
    paintTitle(ctx, W, H, bar, words.type, eraseTitle(ctx, W, H, bar, { mana: 0, gold }));
  }
  const box = words.text && CustomArt.boxOf(print, side);
  if (box) {
    const placed = moveBox(
        box,
        (frame.art[0] + frame.art[2] - nominal.art[0] - nominal.art[2]) / 2,
        frame.art[1] - nominal.art[1],
      ),
      { length } = (face.oracle_text || "") + (face.flavor_text || print.flavor_text || ""),
      erased = eraseText(ctx, W, H, placed, {
        symbols: /{/.test(face.oracle_text || ""),
        bands: print.frame === "1993" && /\bLand\b/.test(face.type_line || ""),
        watermark: !!(face.watermark || print.watermark),
      });
    paintText(ctx, W, H, placed, {
      rules: words.text,
      flavor: "",
      like: length > 60 ? length : 0,
      frame,
      erased,
      lang,
    });
  }
  return canvasJpeg(canvas);
}
