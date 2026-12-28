/* The rules text of a card whose frame has a place for each part of it: the
 * chapters of a saga, the abilities of a planeswalker, the levels of a class. What
 * a deck keeps is one text, "I — Draw a card.\nII — …", and here it is told apart
 * for the editor and for whoever paints it, and put together again.
 *
 * The parts are always those printed on the card, since their numerals and shields
 * are in the scan. A text with more or fewer paragraphs is dealt out among them. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./walker-scan.js"));
  else root.CardParts = factory(root.WalkerScan);
})(globalThis, function (WalkerScan) {
  "use strict";

  /* ---- Lines ---- */

  // Most texts say by themselves where each part ends. Where one would not, its line
  // breaks are written with BREAK and an empty part with EMPTY, so that each part is
  // one line. Neither shows anywhere.
  const BREAK = "\u2028",
    EMPTY = "\u2060";
  // The translated classes come with lines such as "//Level_2//", which are on no card.
  const linesOf = (text) =>
    (text || "")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !/^\/\/\w+\/\/$/.test(line));
  // The same text without those two signs.
  const plain = (text) => (text || "").replaceAll(BREAK, "\n").replaceAll(EMPTY, "");
  const join = (lines) => plain(lines.join("\n"));
  // As many texts as there are places: what is left over goes in the last one.
  const dealt = (lines, places) =>
    Array.from({ length: places }, (_, i) => join(i < places - 1 ? lines.slice(i, i + 1) : lines.slice(i)));

  /* ---- The signs each kind has before its parts ---- */

  // "II, III — Draw a card." The numbers are pictures on the card.
  const CHAPTER = /^([IVX]+(?:\s*[,、，]\s*[IVX]+)*)\s*[—–―-]\s*/,
    // "{1}{G}: Level 2" is a heading, with its two ends apart.
    LEVEL_UP = /^((?:\{[^}]+\})+)\s*[:：]\s*([^.。:：]{1,24})$/,
    // Under "LEVEL 1-4" comes how strong it is then.
    STRENGTH = /^[\d*+]+\/[\d*+]+$/,
    // "12+ | Draw a card." The number is on a disc beside the text.
    CHARGE = /^(\d+\+)\s*[|｜]\s*/,
    // "To solve — You have no cards in hand."
    WORD = /^([^\s—–―:.{}()•"][^—–―:.{}()•"]{1,30}?)(\s*[—–―]\s*)/u,
    // The cost and the strength of a prototype are on the card, not in its text.
    PROTOTYPE = /\s*((?:\{[^}]+\})+)\s*[—–―-]\s*(\d+\/\d+)/;

  // Each one looks at line `i` and gives the part that starts there, if any: its `mark`,
  // the `lead` it is written with, the `text` that comes in the same line and how many
  // lines the lead takes besides.
  const STARTS = {
    saga(lines, i) {
      const [lead, mark] = CHAPTER.exec(lines[i]) || [];
      return lead && { type: "chapter", mark, lead, text: lines[i].slice(lead.length) };
    },
    walker(lines, i) {
      const { cost, lead } = WalkerScan.costIn(lines[i]) || {};
      return lead && { type: "cost", mark: cost, lead, text: lines[i].slice(lead.length) };
    },
    class(lines, i) {
      const [lead, cost, word] = LEVEL_UP.exec(lines[i]) || [];
      return lead && { type: "level", mark: "", lead, cost, word, headed: true };
    },
    leveler(lines, i) {
      if (!STRENGTH.test(lines[i + 1] || "")) return null;
      return { type: "band", mark: lines[i].replace(/^\D+/, ""), lead: `${lines[i]}\n${lines[i + 1]}\n`, headed: true, more: 1 };
    },
    station(lines, i) {
      const [lead, mark] = CHARGE.exec(lines[i]) || [];
      return lead && { type: "charge", mark, lead, text: lines[i].slice(lead.length) };
    },
  };

  // The paragraphs before the first sign, the parts with one, and what comes after them.
  function sections(kind, lines) {
    const before = [],
      marked = [];
    for (let i = 0; i < lines.length; i++) {
      const start = STARTS[kind]?.(lines, i);
      if (start) {
        const { text, more = 0, ...part } = start;
        marked.push({ ...part, lines: text === undefined ? [] : [text] });
        i += more;
      } else (marked.at(-1)?.lines || before).push(lines[i]);
    }
    return { before, marked };
  }
  // Under the chapters of a creature and the abilities of some planeswalkers there is
  // another box. The options of a part, each with its bullet, stay with it.
  function takeAfter({ marked }) {
    const last = marked.at(-1),
      from = last ? last.lines.findIndex((line, i) => i && !line.startsWith("•")) : -1;
    return from < 0 ? [] : last.lines.splice(from);
  }

  const top = (lines) => ({ type: "top", mark: "", lead: "", lines });

  // The line both halves of a Room or of a card with fuse have, that is printed once.
  const SHARED = { room: /^\(/, fuse: /\(/ },
    sharedAt = (kind, lines) => (lines.length > 1 ? lines.findLastIndex((line) => SHARED[kind].test(line)) : -1);

  // The parts of the text that is on the card, each with the `lines` it has there.
  function printedParts(kind, text) {
    const lines = kind === "walker" ? WalkerScan.linesOf(text) : linesOf(text);
    if (SHARED[kind]) {
      const at = sharedAt(kind, lines);
      return at < 0 ? [] : [top(lines.toSpliced(at, 1)), { ...top([lines[at]]), type: "shared" }];
    }
    if (kind === "prototype") {
      const [chunk, cost, strength] = PROTOTYPE.exec(lines[0] || "") || [];
      if (!chunk) return [];
      return [
        { ...top([lines[0].replace(chunk, "")]), type: "prototype", cost, mark: strength, chunk },
        ...(lines.length > 1 ? [{ ...top(lines.slice(1)), type: "after" }] : []),
      ];
    }
    if (kind === "case") {
      const words = lines.slice(-2).map((line) => WORD.exec(line));
      if (lines.length < 3 || !words.every(Boolean)) return [];
      return [
        top(lines.slice(0, -2)),
        ...words.map(([lead, word, dash], i) => ({
          type: "word",
          mark: "",
          word,
          dash,
          lead,
          lines: [lines.at(i - 2).slice(lead.length)],
        })),
      ];
    }
    const found = sections(kind, lines);
    if (!found.marked.length) return [];
    const after = /^(saga|walker)$/.test(kind) ? takeAfter(found) : [],
      { before } = found,
      // How a class works has a strip of its own over the first level.
      apart = kind === "class" && before.length > 1 && before[0].startsWith("(") ? 1 : 0;
    return [
      ...(apart ? [top(before.slice(0, 1))] : []),
      ...(before.length > apart ? [{ ...top(before.slice(apart)), ...(kind === "class" && { type: "first" }) }] : []),
      ...found.marked,
      ...(after.length ? [{ ...top(after), type: "after" }] : []),
    ];
  }

  /* ---- Reading ---- */

  // Which of the printed parts each one of a text goes in: by its sign, or else in order.
  function matched(own, printed) {
    const last = printed.length - 1;
    if (own.length > last) return own.map((_, i) => Math.min(i, last));
    let next = 0;
    return own.map(({ mark, word }) => {
      const found = printed.findIndex((part, i) => i >= next && part.mark === mark && part.word === word),
        at = Math.min(found < 0 ? next : found, last);
      next = at + 1;
      return at;
    });
  }

  // What a text says in each of the printed parts, as { text, cost, word } of each.
  function told(kind, text, parts) {
    const strict = text.includes(BREAK) || text.includes(EMPTY),
      lines = kind === "walker" && !strict ? WalkerScan.linesOf(text) : linesOf(text),
      told = parts.map(() => ({ lines: [] })),
      byType = (type) => told[parts.findIndex((part) => part.type === type)],
      // The parts are not told apart: they take a line each.
      inOrder = () => parts.forEach((_, i) => (told[i].lines = i < parts.length - 1 ? lines.slice(i, i + 1) : lines.slice(i)));
    if (SHARED[kind]) {
      const at = strict ? 1 : sharedAt(kind, lines);
      told[0].lines = at < 0 ? lines : lines.toSpliced(at, 1);
      if (at >= 0) told[1].lines = [lines[at]];
      return told;
    }
    if (kind === "prototype") {
      inOrder();
      if (told[0].lines.length) told[0].lines[0] = told[0].lines[0].replace(PROTOTYPE, "");
      return told;
    }
    if (kind === "case") {
      const places = parts.map(({ lines, word }, i) => (word ? i : -1)).filter((i) => i >= 0),
        starts = places.map((i) => lines.findIndex((line) => WORD.exec(line)?.[1] === parts[i].word));
      if (starts.every((at, i) => at > (i ? starts[i - 1] : -1))) {
        told[0].lines = lines.slice(0, starts[0]);
        places.forEach((i, n) => (told[i].lines = lines.slice(starts[n], starts[n + 1])));
      } else inOrder();
      for (const i of places) {
        const [lead, word] = WORD.exec(told[i].lines[0] || "") || [];
        if (lead) Object.assign(told[i], { word, lines: [told[i].lines[0].slice(lead.length), ...told[i].lines.slice(1)] });
      }
      return told;
    }
    const found = sections(kind, lines),
      places = parts.map((part, i) => (part.lead ? i : -1)).filter((i) => i >= 0),
      bottom = byType("after");
    if (!found.marked.length) {
      inOrder();
      return told;
    }
    if (bottom) bottom.lines = takeAfter(found);
    matched(found.marked, places.map((i) => parts[i])).forEach((at, i) => {
      const { lines, cost, word, mark } = found.marked[i];
      told[places[at]].lines.push(...lines);
      Object.assign(told[places[at]], cost ? { cost, word } : { mark });
    });
    // The ones before the first sign, or in it where the card has no place for them.
    const [one, two] = told,
      { before } = found;
    if (places[0] === 0) one.lines.unshift(...before);
    else if (places[0] === 1) one.lines = before;
    else if (before.length > 1 || before[0]?.startsWith("(")) [one.lines, two.lines] = [before.slice(0, 1), before.slice(1)];
    else two.lines = before;
    return told;
  }

  const signOf = (cost) => (/^[+＋]/.test(cost) ? "+" : /^[0-9０-９XxＸ]/.test(cost) ? "" : "−");
  // The cost a person wrote for an ability, or the printed one where it has another sign:
  // the shield around it says whether it goes up or down.
  const costFor = (cost, printed) => (cost && signOf(cost) && signOf(cost) === signOf(printed) ? cost : printed);

  /* The parts of `text` in the places of `printed`, the text that is on the card, each as
   * { type, mark, text, lead, rows } and, where its heading can be written, the `cost` and
   * the `word` in it. `rows` is how many paragraphs it has on the card. Nothing when the
   * printed text has no parts. */
  function read(kind, text, printed) {
    const parts = kind ? printedParts(kind, printed) : [];
    if (!parts.length) return [];
    const own = text === printed ? null : told(kind, text || "", parts);
    return parts.map(({ lines, ...part }, i) => {
      if (!own) return { ...part, text: join(lines), rows: lines.length };
      const said = own[i];
      return {
        ...part,
        ...(part.type === "cost" && { mark: costFor(said.mark, part.mark) }),
        ...(part.word && said.word && { word: said.word }),
        ...(part.type === "level" && said.cost && { cost: said.cost }),
        text: join(said.lines),
        rows: lines.length,
      };
    });
  }

  /* ---- Writing ---- */

  function leadOf(part) {
    if (part.type === "cost") return part.lead.replace(/^\s*[^:：]*?(?=\s*[:：])/, part.mark);
    if (part.type === "level") return `${part.cost}: ${part.word}\n`;
    if (part.type === "word") return part.word + part.dash;
    return part.lead;
  }
  // The cost and the strength of a prototype go before its reminder.
  const withChunk = (text, chunk) => {
    const at = text.search(/\s*[(（]/);
    return at < 0 ? text + chunk : text.slice(0, at) + chunk + text.slice(at);
  };
  function written(parts, strict) {
    const all = [];
    for (const part of parts) {
      const lead = leadOf(part);
      let text = part.text.trim();
      if (strict) text = text.replace(/\s*\n\s*/g, BREAK) || (lead && !part.headed ? "" : EMPTY);
      if (part.chunk) text = withChunk(text, part.chunk);
      if (lead || text) all.push((lead + text).trim());
    }
    // With one of the signs in it the text says that it is written this way.
    if (strict && all.length) all[0] += EMPTY;
    return all.join("\n");
  }
  // One text again, as cards have it whenever that can be told apart later.
  function write(kind, parts, printed) {
    const text = written(parts);
    return sameParts(read(kind, text, printed), parts) ? text : written(parts, true);
  }
  const tidy = (text) => linesOf(text).join("\n");
  const samePart = (one, other) =>
    one.mark === other.mark && one.cost === other.cost && one.word === other.word && tidy(one.text) === tidy(other.text);
  const sameParts = (some, others) => some.length === others.length && some.every((part, i) => samePart(part, others[i]));

  /* ---- Which kind a card is ---- */

  // The kind of one face, or null for a text in one piece.
  function kindOf(card, side = 0) {
    const face = card?.card_faces?.[side] || card || {},
      type = face.type_line || card?.type_line || "";
    if (/\bPlaneswalker\b/.test(type)) return "walker";
    if (/\bSaga\b/.test(type)) return "saga";
    if (/\b(?:Spacecraft|Planet)\b/.test(type)) return "station";
    if (card?.layout === "split")
      return /\bRoom\b/.test(card.type_line) ? "room" : card.keywords?.includes("Fuse") ? "fuse" : null;
    return /^(class|case|leveler|prototype)$/.test(card?.layout) ? card.layout : null;
  }

  // Over a picture without a border there is no room for how sagas work. The praetors
  // of March of the Machine have it all the same.
  const isBrief = (print) => print?.border_color === "borderless" && !print.frame_effects?.includes("showcase");
  // The parts somebody can write on this edition. What the two halves share is printed
  // once and taken from the first, and a level without text has no place for one.
  function shown(parts, { print, side = 0 }) {
    const brief = isBrief(print) && parts.some(({ type }) => type === "chapter");
    return parts.map(
      ({ type, rows }) => !(type === "shared" && side) && !(type === "band" && !rows) && !(type === "top" && brief),
    );
  }

  // How many signs of its parts a text has.
  const signsIn = (kind, text) => sections(kind, linesOf(text)).marked.length;

  // From where to where the parts go down the card, for the kinds that stand upright.
  const SPANS = {
    saga: [0.115, 0.8365],
    class: [0.115, 0.8365],
    case: [0.115, 0.8365],
    walker: [0.62, 0.905],
    station: [0.63, 0.92],
    leveler: [0.632, 0.919],
    prototype: [0.636, 0.925],
  };

  return { SPANS, signsIn, BREAK, EMPTY, LEVEL_UP, plain, linesOf, dealt, kindOf, read, write, samePart, sameParts, signOf, isBrief, shown };
});
