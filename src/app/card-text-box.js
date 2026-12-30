"use strict";

/* ------------------------------------------------------------
 * Writing the text box of a card again, with the person's name or words on it
 * (core/card-text.js breaks it into lines, core/text-scan.js clears the box).
 * ---------------------------------------------------------- */

// The font has no Chinese, Japanese or Korean letters. Those come from one of the
// computer, chosen by language: left alone, a browser mixes two in a sentence.
const EAST_FONTS = {
  ja: '"Yu Mincho", "Hiragino Mincho ProN", "Noto Serif CJK JP", "Yu Gothic Medium", "Meiryo", "MS Gothic", "Noto Sans CJK JP"',
  ko: '"Batang", "AppleMyungjo", "Noto Serif CJK KR", "Malgun Gothic", "Noto Sans CJK KR"',
  zhs: '"Songti SC", "SimSun", "Noto Serif CJK SC", "Microsoft YaHei", "Noto Sans CJK SC"',
  zht: '"Songti TC", "PMingLiU", "Noto Serif CJK TC", "Microsoft JhengHei", "Noto Sans CJK TC"',
};
const textFont = (lang) =>
  ['"Card Text"', EAST_FONTS[lang], "Georgia", "serif"].filter(Boolean).join(", ");

/* ---- What is written on a card ---- */

// The text printed on one side: in the language of the edition when it is
// known, in the one it was translated to, or else in English.
function printedTextOf(entry, index) {
  const print = printOn(entry, index),
    face = print.card_faces?.[index] || print,
    english = entry.english?.card_faces?.[index] || entry.english || face,
    translated = printNeedsOverlay(asSide(entry, index)) ? entry.overlayTexts?.[index]?.text : null,
    rules = translated || face.printed_text || face.oracle_text || english.oracle_text || "",
    type = english.type_line || face.type_line || "";
  return {
    rules,
    flavor: face.flavor_text || print.flavor_text || "",
    name: nameOnSide(entry, index),
    alias: aliasOn(print, index),
    about: { type, keywords: entry.english?.keywords || print.keywords || [] },
    // The List prints cards again with the words they had years before.
    released: print.set === "plst" ? "" : print.released_at,
    tap: CardSymbols.tapOf(print),
    lang: translated ? entry.lang : print.lang,
    // What to look for on the scan besides the letters.
    marks: {
      symbols: /\{/.test(rules),
      bar: print.frame === "2015",
      bands: print.frame === "1993" && /\bLand\b/.test(type),
      watermark: !!(face.watermark || print.watermark),
      dense: /^(ja|ko|zh)/.test(print.lang),
    },
  };
}
// The rules text with the new name of the card, or null where there is none in it.
const namedText = (side, source) => (side.asPrinted ? null : CardText.follow(source, side.name));
// What the text box says from now on, or null when it stays as printed.
function textOn(side, source) {
  const followed = namedText(side, source);
  if (side.text === undefined && side.flavor === undefined && followed === null) return null;
  return {
    rules: side.text ?? followed ?? source.rules,
    flavor: side.flavor ?? source.flavor,
  };
}

/* ---- Drawing it ---- */

// Clears the text box of what is printed on it and says how it was written.
function eraseText(ctx, W, H, box, { symbols, bar, bands, watermark, dense, light, discs = [] }) {
  const [left, top, right, bottom] = box.area,
    x = Math.round(left * W),
    y = Math.round(top * H),
    w = Math.round(right * W) - x,
    h = Math.round(bottom * H) - y,
    strip = ctx.getImageData(x, y, w, h),
    line = box.size * H,
    avoid = box.avoid.map((corner) => [
      corner[0] * W - x,
      corner[1] * H - y,
      corner[2] * W - x,
      corner[3] * H - y,
    ]),
    fold = box.fold ? TextScan.foldOf(strip.data, w, h, Math.round(box.fold * W)) : [];
  TextScan.shade(strip.data, w, h, fold, 1);
  const found = TextScan.find(strip.data, w, h, { line, avoid, symbols, bar, dense, light, discs: discs.map(([a, b, reach]) => [a * W - x, b * H - y, reach * W]) }),
    ink = TextScan.inkColor(found),
    rule = TextScan.erase(strip.data, w, h, found, { line, avoid, bands, watermark, halo: light === "sure" });
  TextScan.shade(strip.data, w, h, fold, -1);
  ctx.putImageData(strip, x, y);
  return {
    found,
    strip,
    x,
    y,
    rule,
    ink: `rgb(${ink.join(" ")})`,
    start: found.left === null ? null : x + found.left,
    end: found.right === null ? null : x + found.right,
    pitch: found.pitch,
  };
}

// The font has narrower letters than the printed one, set a little apart.
// Until 2003 it was set closer.
const APART = 0.014,
  LEADING = 0.98,
  OLD_LEADING = 1.03;
function textPen(ctx, apart, lang, lettering) {
  const family = lettering ? `"${lettering.family}", ${textFont(lang)}` : textFont(lang);
  const styles = new Map();
  const use = (size, italic) => {
    ctx.font = `${italic ? "italic " : ""}400 ${size}px ${family}`;
    ctx.letterSpacing = `${size * apart}px`;
  };
  // Widths grow with the size, so each piece is measured once.
  const measure = (part, size) => {
    if (part.symbol) return size * 0.775;
    const key = (part.italic ? "i" : "r") + part.text;
    if (!styles.has(key)) {
      use(100, part.italic);
      styles.set(key, ctx.measureText(part.text).width / 100);
    }
    return styles.get(key) * size;
  };
  return { use, measure };
}

// Writes lines that were laid out, each starting where `startOf` says.
function drawLines(ctx, laid, pen, startOf, tap) {
  ctx.textBaseline = "alphabetic";
  for (const line of laid.lines) {
    const base = line.y + laid.pitch * 0.74,
      x = startOf(line);
    for (const part of line.parts) {
      if (part.symbol) {
        const image = symbolFor(part.symbol, tap),
          across = laid.size * 0.735;
        if (image)
          ctx.drawImage(image, x + part.x + laid.size * 0.01, base - laid.size * 0.635, across, across);
        else {
          pen.use(laid.size * 0.8, false);
          ctx.fillText(`{${part.symbol}}`, x + part.x, base);
        }
        continue;
      }
      pen.use(laid.size, part.italic);
      ctx.fillText(part.text, x + part.x, base);
    }
  }
}

function paintText(ctx, W, H, box, { rules, flavor, like, frame, erased, tap, lang, lettering }) {
  const old = !!frame.shadow,
    pen = textPen(ctx, old || lettering ? 0 : APART, lang, lettering),
    leading = old ? OLD_LEADING : LEADING,
    [left, top, right, bottom] = box.text,
    area = {
      left: left * W,
      top: top * H,
      right: right * W,
      bottom: bottom * H,
      avoid: box.avoid.map(([a, b, c, d]) => [a * W, b * H, c * W, d * H]),
      leading,
      measure: pen.measure,
    };
  ctx.save();
  let size = (box.size * H) / leading;
  // A text about as long as the printed one keeps its size.
  const long = (rules + flavor).length;
  if (erased.pitch && like && Math.abs(long / like - 1) < 0.3)
    size = Math.min(size * 1.1, Math.max(size * 0.6, erased.pitch / leading));
  // The first cards have their short texts in the middle.
  size *= lettering?.size || 1;
  const middle = (area.left + area.right) / 2,
    centered =
      old &&
      !/^•/m.test(rules) &&
      erased.start !== null &&
      erased.start - area.left > 0.045 * W &&
      Math.abs((erased.start + erased.end) / 2 - middle) < 0.02 * W;
  const laid = CardText.fit(CardLettering.inLetters(rules, lettering), CardLettering.inLetters(flavor, lettering), { ...area, size });
  if (erased.rule && laid.rule) paintRule(ctx, erased, laid.rule);
  ctx.fillStyle = erased.ink;
  drawLines(
    ctx,
    laid,
    pen,
    (line) => {
      if (centered) return middle - line.width / 2;
      // Until 2003 whoever says it is signed to the right.
      return old && line.signed ? area.right - line.width : area.left;
    },
    tap,
  );
  ctx.restore();
  return laid;
}
// The thin line before the flavor text, taken from where it was printed.
function paintRule(ctx, { rule, x, strip }, at) {
  const y = Math.round(at - rule.middle),
    part = ctx.getImageData(x, y, strip.width, rule.height);
  for (let i = 0, k = 0; i < part.data.length; i += 4)
    for (let c = 0; c < 3; c++) part.data[i + c] += rule.change[k++];
  ctx.putImageData(part, x, y);
}
// The box follows the window of the art when a scan has it out of place.
function moveBox(box, across, down) {
  const move = ([a, b, c, d]) => [a + across, b + down, c + across, d + down];
  return { ...box, area: move(box.area), text: move(box.text), avoid: box.avoid.map(move) };
}
