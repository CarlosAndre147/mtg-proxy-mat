/* The rules and flavor text of a card: following a new name, telling what goes
 * in italics, and breaking it into lines that fit the text box. Measuring the
 * letters is left to whoever draws them. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./card-symbols.js"));
  else root.CardText = factory(root.CardSymbols);
})(globalThis, function (CardSymbols) {
  "use strict";

  /* ---- Following a new name ---- */

  const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Latin and Cyrillic names stand between spaces and signs; Chinese and
  // Japanese ones run into the words around them.
  const whole = (name) =>
    new RegExp(`(?<![\\p{L}\\p{N}])${escaped(name)}(?![\\p{L}\\p{N}])`, "gu");
  const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;

  // What the text calls the card: its name, and for legends also the part
  // before the comma or the first name.
  function namesOf(name, { type = "", keywords = [] } = {}) {
    const names = [name];
    const short = name.split(/[,、]/)[0].trim();
    if (short !== name && short) names.push(short);
    const first = short.split(" ")[0],
      // "Flash Thompson" does not make every "flash" a name.
      common = [...type.split(/[^\p{L}]+/u), ...keywords.join(" ").split(" ")].map(
        (word) => word.toLowerCase(),
      );
    if (
      /\bLegendary\b/.test(type) &&
      first !== short &&
      first.length > 2 &&
      !/^(the|lord|lady|king|queen|sir)$/i.test(first) &&
      !common.includes(first.toLowerCase())
    )
      names.push(first);
    return names;
  }
  // How the text calls a card with a new name, unless the person says so.
  const shortOf = (name) => name.split(",")[0].trim();

  function rename(text, name, called, about) {
    if (!text || !name || !called) return text || "";
    let marked = text;
    for (const each of namesOf(name, about))
      marked = marked.replaceAll(CJK.test(each) ? each : whole(each), "\u0000");
    return marked.replaceAll("\u0000", called);
  }
  // Since the end of 2024 the rules say "this creature" where the cards printed
  // until then have the name, and since 2018 they say "this spell".
  const THIS =
      /\bthis (creature|land|artifact|enchantment|permanent|card|equipment|aura|vehicle|saga|class|case|siege)\b/i,
    NAMELESS = "2024-11-15",
    THIS_SPELL = /\bthis spell\b/i,
    NAMELESS_SPELL = "2018-04-27";
  function saysName(text, name, about, released = "") {
    if (rename(text, name, "\u0001", about) !== text) return true;
    // Tokens, reminders and abilities given to others always said "this".
    if (/\bToken\b/.test(about?.type)) return false;
    const own = text.replace(/\([^()]*\)|"[^"]*"|“[^”]*”/g, "");
    return (
      (released < NAMELESS && THIS.test(own)) ||
      (released < NAMELESS_SPELL && THIS_SPELL.test(own))
    );
  }

  // What goes on a card with a new name and nothing else written: its own text
  // with that name, or null when the printed one never says the old name. `alias` is
  // the name an edition has instead of the one of the card.
  function follow({ rules, name, alias, about, released }, newName) {
    if (alias && rules && newName && newName !== alias && saysName(rules, alias, about, released))
      return rename(rename(rules, alias, shortOf(newName), about), name, shortOf(newName), about);
    if (!rules || !newName || newName === name || !saysName(rules, name, about, released))
      return null;
    return rename(rules, name, shortOf(newName), about);
  }

  /* ---- Italics ---- */

  // The words before a dash that are only flavor, not a cost or a choice.
  const ABILITY =
    /^((?:• )?[^—:.{}()•"]{2,48}?) — (?=[^\s{])/u;
  const PLAIN = /^(• )?(choose|companion|boast|forecast|exhaust|solved|to solve|max speed)\b/i;

  // A paragraph as pieces of { text | symbol, italic }.
  function pieces(paragraph, flavor) {
    const found = [];
    const add = (text, italic) => {
      for (const piece of CardSymbols.split(text)) found.push({ ...piece, italic });
    };
    if (flavor) {
      // Between asterisks a word stands out by being upright.
      paragraph.split("*").forEach((part, i) => add(part, i % 2 === 0));
      return found;
    }
    let rest = paragraph;
    const ability = ABILITY.exec(paragraph);
    if (ability && !PLAIN.test(paragraph)) {
      const bullet = ability[1].startsWith("• ") ? "• " : "";
      add(bullet, false);
      add(ability[1].slice(bullet.length), true);
      rest = paragraph.slice(ability[1].length);
    }
    for (const part of rest.split(/(\([^()]*\)?)/)) add(part, /^\(/.test(part));
    return found;
  }

  // The pieces as things a line can end after. `glue` ones follow the last
  // without a space.
  const NO_START = /^[、。，．）」』】！？・ー：；,.:;!?)\]”’…]/;
  function atoms(paragraph, flavor) {
    const found = [];
    let current = null,
      glue = false;
    const end = () => {
      if (current) found.push(current);
      current = null;
    };
    const push = (piece) => {
      (current ||= { parts: [], glue }).parts.push(piece);
      glue = false;
    };
    for (const piece of pieces(paragraph, flavor)) {
      if (piece.symbol) {
        push(piece);
        continue;
      }
      for (const part of piece.text.split(/(\s+)/)) {
        if (!part) continue;
        if (/^\s+$/.test(part)) {
          end();
          glue = false;
          continue;
        }
        for (const run of part.split(/([\u3000-\u30ff\u3400-\u9fff\uff00-\uffef])/)) {
          if (!run) continue;
          if (CJK.test(run) || /[\u3000-\u303f\uff00-\uffef]/.test(run)) {
            if (current && !NO_START.test(run)) {
              end();
              glue = true;
            }
          }
          push({ text: run, italic: piece.italic });
        }
      }
    }
    end();
    return found;
  }

  /* ---- Lines ---- */

  // In lines: the room between two abilities, and before the flavor text.
  const BETWEEN = 0.37,
    BEFORE_FLAVOR = 0.62;
  // A paragraph whose last line is shorter than this part of the box ends in a
  // stray word, and the letters may shrink to TIGHTER of their size to avoid it.
  const STRAY = 0.2,
    TIGHTER = 0.94;

  // Scryfall writes straight quotes; the cards have none.
  const curled = (text) =>
    text
      .replace(/(^|[\s(\[—*])"/gm, "$1“")
      .replaceAll('"', "”")
      .replace(/(^|[\s(\[—“*])'/gm, "$1‘")
      .replaceAll("'", "’");
  function blocksOf(rules, flavor) {
    const lines = (text) =>
      curled(text || "")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
    return [
      ...lines(rules).map((text) => ({ text, flavor: false })),
      ...lines(flavor).map((text) => ({ text, flavor: true })),
    ];
  }

  // Breaks the blocks into lines from `top` down. `room(y)` gives how far a line
  // whose middle is at that height can go.
  function flow(blocks, { measure, space, pitch, top, room }) {
    const lines = [];
    let y = top,
      rule = null;
    blocks.forEach((block, b) => {
      const before = blocks[b - 1];
      if (before) {
        if (block.flavor && !before.flavor) {
          rule = y + (pitch * BEFORE_FLAVOR) / 2;
          y += pitch * BEFORE_FLAVOR;
        } else if (!block.flavor) y += pitch * BETWEEN;
      }
      const bullet = !block.flavor && block.text.startsWith("• ") ? measure({ text: "• " }) : 0;
      let line = null;
      for (const atom of block.atoms) {
        const width = atom.parts.reduce((sum, part) => sum + measure(part), 0),
          gap = line && !atom.glue ? space : 0;
        if (line && line.width + gap + width > room(y + pitch / 2)) {
          y += pitch;
          line = null;
        }
        if (!line)
          lines.push(
            (line = {
              y,
              width: 0,
              parts: [],
              flavor: block.flavor,
              signed: block.flavor && /^[—―-]/.test(block.text),
            }),
          );
        else if (gap) line.width += gap;
        if (!line.parts.length && lines.at(-2)?.block === b) line.width = bullet;
        line.block = b;
        for (const part of atom.parts) {
          line.parts.push({ ...part, x: line.width });
          line.width += measure(part);
        }
      }
      y += pitch;
    });
    return { lines, height: y - top, rule };
  }

  const strays = (lines, wide) =>
    lines.filter(
      (line, i) =>
        line.block === lines[i - 1]?.block &&
        line.block !== lines[i + 1]?.block &&
        line.width < wide * STRAY,
    ).length;

  // The largest text that fits: tries sizes down from `size`, with the text in
  // the middle of the box. `measure(part, size)` gives the width of a piece and
  // `avoid` has the corners something else takes, as [left, top, right, bottom].
  function fit(rules, flavor, { size, leading, left, top, right, bottom, avoid = [], measure }) {
    const blocks = blocksOf(rules, flavor);
    for (const block of blocks) block.atoms = atoms(block.text, block.flavor);
    let laid = null,
      best = null,
      least = size * 0.3;
    for (let now = size; now > least; now *= best ? 0.99 : 0.975) {
      const pitch = now * leading,
        space = measure({ text: " " }, now),
        room = (y) =>
          Math.min(
            right,
            ...avoid
              .filter((box) => y + pitch / 2 > box[1] && y - pitch / 2 < box[3])
              .map((box) => box[0] - now * 0.4),
          ) - left;
      const at = (start) =>
        flow(blocks, {
          measure: (part) => measure(part, now),
          space,
          pitch,
          top: start,
          room,
        });
      let start = top;
      laid = at(start);
      // Where the lines are decides how far they go, and that how many they are.
      for (let i = 0; i < 4; i++) {
        const next = top + Math.max(0, (bottom - top - laid.height) / 2);
        if (Math.abs(next - start) < 0.5) break;
        start = next;
        laid = at(start);
      }
      const wide = laid.lines.every((line) => line.width <= room(line.y + pitch / 2) + 1);
      Object.assign(laid, { size: now, pitch, top: start });
      if (!wide || start + laid.height > bottom + 1) continue;
      laid.strays = strays(laid.lines, right - left);
      if (!best) least = now * TIGHTER;
      if (!best || laid.strays < best.strays) best = laid;
      if (!best.strays) break;
    }
    return best || laid;
  }

  return { namesOf, shortOf, rename, saysName, follow, pieces, atoms, fit };
});
