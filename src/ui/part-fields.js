"use strict";

/* The rules text in as many fields as the frame of the card has parts, each beside
 * its own sign: the numeral of a chapter, the shield of an ability, the heading of a
 * level. An ordinary card has a single one. To whoever uses it the value is one text
 * (core/card-parts.js), as a deck keeps it. */
function partFields(holder, { max }) {
  const template = holder.firstElementChild,
    blank = template.cloneNode(true),
    rows = [];
  let shape = {}, // the text on the card and which kind it is
    parts = [], // what is written in each part, also in the ones that do not show
    usual = [], // the same as printed
    tap = "now",
    row = null, // the last one written on, for the picker
    into = null;
  for (const one of blank.querySelectorAll("[id]")) one.removeAttribute("id");

  /* ---- One of them ---- */

  function made(box) {
    const at = (name) => box.querySelector("." + name),
      one = { box, mark: at("part-mark"), head: at("part-head"), fixed: at("part-fixed"), word: at("part-word"), reset: at("part-reset") },
      // The others leave less room to each.
      left = (own) => () => max - wholeOf().length + own.value.length;
    one.text = symbolField(at("part-text"), { max: () => left(one.text)() });
    one.cost = symbolField(at("part-cost"), { max: () => 60 });
    one.fields = { text: at("part-text"), cost: at("part-cost") };
    one.loyalty = document.createElement("input");
    Object.assign(one.loyalty, { type: "text", inputMode: "numeric", maxLength: 4, autocomplete: "off", spellcheck: false });
    listen(one);
    rows.push(one);
    return one;
  }
  const partOf = (one) => parts[one.index],
    usualOf = (one) => usual[one.index];

  function listen(one) {
    const { box, word, loyalty, fields } = one;
    box.addEventListener("focusin", ({ target }) => {
      row = one;
      into = target === fields.cost ? one.cost : one.text;
    });
    // Written before the editor hears of it, further up.
    box.addEventListener("input", ({ target }) => {
      const part = partOf(one);
      if (!part) return;
      if (target === fields.text) part.text = one.text.value;
      else if (target === fields.cost) part.cost = costIn(one) || usualOf(one).cost;
      else if (target === word) {
        const said = word.value.replace(/[—–―:：.。{}()•"]/g, "");
        if (said !== word.value) word.value = said;
        part.word = said.trim() || usualOf(one).word;
      } else if (target === loyalty) {
        const sign = usualOf(one).mark.replace(/[0-9０-９XxＸ].*/, ""),
          said = loyalty.value.normalize("NFKC").toUpperCase(),
          number = (/X/.test(said) ? "X" : said.replace(/\D/g, "").slice(0, 2)) || "";
        if (loyalty.value !== sign + number) loyalty.value = sign + number;
        part.mark = number ? sign + number : usualOf(one).mark;
      }
      showReset(one);
    });
    // Left empty they go back to the printed one.
    box.addEventListener("focusout", ({ target }) => {
      const part = partOf(one);
      if (!part) return;
      if (target === fields.cost && !one.cost.value) one.cost.value = part.cost;
      else if (target === word) word.value = part.word;
      else if (target === loyalty) loyalty.value = part.mark;
    });
    // These have a single line.
    for (const field of [fields.cost, word, loyalty])
      field.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        one.text.focus();
      });
    // Coming to it takes the whole number, that is written again at once.
    let fresh = false;
    loyalty.addEventListener("focus", () => {
      fresh = true;
      loyalty.select();
    });
    loyalty.addEventListener("click", () => {
      if (fresh) loyalty.select();
      fresh = false;
    });
    one.reset.addEventListener("click", () => {
      parts[one.index] = { ...usualOf(one) };
      fill(one);
      one.text.focus();
      fields.text.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  // A cost is only symbols: "2g" is {2}{G}.
  function costIn(one) {
    const { value } = one.cost,
      codes = CardSymbols.split(value).flatMap(({ symbol, text }) =>
        symbol ? [symbol] : (text.match(/\d+|[a-z]/gi) || []).map(CardSymbols.named).filter(Boolean),
      ),
      cost = codes.map((code) => `{${code}}`).join("");
    if (cost !== value) {
      one.cost.value = cost;
      const range = document.createRange();
      range.selectNodeContents(one.fields.cost);
      range.collapse(false);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    }
    return cost;
  }

  /* ---- Showing them ---- */

  const SHIELDS = {
    "+": "M22 1.2 40.6 8c-1.9 6.7-1 12.9 2.2 19.3-13.9-1.9-27.7-1.9-41.6 0C4.4 20.9 5.3 14.7 3.4 8z",
    "−": "M1.2 4.7c13.9 1.9 27.7 1.9 41.6 0-3.2 6.4-4.1 12.6-2.2 19.3L22 30.8 3.4 24c1.9-6.7 1-12.9-2.2-19.3z",
    "": "M1.2 4.2c13.9 1.9 27.7 1.9 41.6 0-2.7 8.2-2.7 15.4 0 23.6-13.9-1.9-27.7-1.9-41.6 0 2.7-8.2 2.7-15.4 0-23.6z",
  };
  const drawing = (box, path) =>
    `<svg viewBox="0 0 ${box}" aria-hidden="true"><path d="${path}"/></svg>`;
  const signed = (kind, text) => {
    const sign = document.createElement("span");
    sign.className = "part-" + kind;
    sign.innerHTML = {
      numeral: drawing("30 32", "M15 1.2 28.8 8v16L15 30.8 1.2 24V8z"),
      band: drawing("44 32", "M1.2 3.2h31.6L42.6 16l-9.8 12.8H1.2z"),
      charge: drawing("36 36", "M18 1.2a16.8 16.8 0 1 1 0 33.6 16.8 16.8 0 0 1 0-33.6z"),
    }[kind];
    sign.append(text);
    return sign;
  };
  function drawMark(one, writable) {
    const part = partOf(one),
      { mark } = one;
    mark.hidden = !/^(chapter|cost|band|charge)$/.test(part.type);
    mark.replaceChildren();
    if (part.type === "chapter") mark.append(...part.mark.split(/\s*[,、，]\s*/).map((text) => signed("numeral", text)));
    else if (part.type === "cost") {
      const shield = document.createElement("span");
      shield.className = "part-shield";
      shield.innerHTML = drawing("44 32", SHIELDS[CardParts.signOf(part.mark)]);
      one.loyalty.value = part.mark;
      one.loyalty.disabled = !writable;
      shield.append(one.loyalty);
      mark.append(shield);
    } else if (!mark.hidden) mark.append(signed(part.type, part.mark));
  }
  function drawHead(one) {
    const part = partOf(one),
      { head, fixed, word, fields } = one,
      own = part.type === "prototype";
    head.hidden = !(own || part.word);
    fields.cost.hidden = part.type !== "level";
    word.hidden = !part.word;
    fixed.hidden = !own;
    if (own)
      fixed.replaceChildren(
        ...CardSymbols.split(part.cost).map(({ symbol }) => {
          const image = new Image();
          image.className = "symbol";
          image.alt = "";
          image.src = CardSymbols.pictureOf(symbol);
          return image;
        }),
        Object.assign(document.createElement("b"), { textContent: part.mark }),
      );
  }
  // What somebody who does not see the sign hears.
  function nameOf(part) {
    const { type, mark, word } = part;
    if (type === "chapter") return t("art.part.chapter", { n: mark });
    if (type === "cost") return t("art.part.ability", { n: mark });
    if (type === "band") return t("art.part.level", { n: mark });
    if (type === "charge") return t("art.part.charge", { n: mark });
    if (type === "first") return t("art.part.level", { n: 1 });
    if (type === "shared") return t("art.part.shared");
    if (type === "after") return t("art.part.after");
    return word || t("art.part.top");
  }
  function name(one) {
    const { text, cost } = one.fields,
      part = partOf(one);
    if (!part) {
      text.removeAttribute("aria-label");
      text.setAttribute("aria-labelledby", "art-text-label");
      return;
    }
    const called = nameOf(part);
    text.removeAttribute("aria-labelledby");
    text.setAttribute("aria-label", called);
    cost.setAttribute("aria-label", t("art.part.cost", { part: called }));
    one.loyalty.setAttribute("aria-label", t("art.part.loyalty", { n: part.mark }));
    one.word.setAttribute("aria-label", t("art.part.heading"));
    one.reset.setAttribute("aria-label", t("art.part.reset", { part: called }));
    one.reset.title = t("art.resetText");
  }
  const showReset = (one) => (one.reset.hidden = !partOf(one) || CardParts.samePart(partOf(one), usualOf(one)));
  // Only what is not as it should be, for the cursor to stay where it is.
  function fill(one) {
    const part = partOf(one),
      put = (field, value) => field.value !== value && (field.value = value);
    put(one.text, part.text);
    if (part.type === "level") put(one.cost, part.cost);
    if (part.word) put(one.word, part.word);
    if (part.type === "cost") put(one.loyalty, part.mark);
    showReset(one);
    name(one);
  }

  /* ---- The whole text ---- */

  const wholeOf = () =>
      parts.length ? CardParts.write(shape.kind, parts, shape.printed) : rows[0].text.value,
    active = () => holder.contains(document.activeElement);

  made(template);
  // A whole text brought from somewhere else falls in its places.
  holder.addEventListener(
    "beforeinput",
    (e) => {
      if (!/^insertFrom(Paste|Drop)$/.test(e.inputType) || !parts.length) return;
      const text = (e.dataTransfer?.getData("text/plain") || "").replace(/\r\n?/g, "\n");
      if (text.length > max || CardParts.signsIn(shape.kind, text) < 2) return;
      e.preventDefault();
      e.stopPropagation();
      const back = into;
      parts = CardParts.read(shape.kind, text, shape.printed);
      for (const one of rows) if (!one.box.hidden && one.text.value !== partOf(one).text) one.text.write(partOf(one).text);
      rows.forEach((one) => !one.box.hidden && fill(one));
      back?.focus();
    },
    true,
  );

  return {
    get value() {
      return wholeOf();
    },
    // Which parts there are: `printed` is the text on the card, `shown` says which of its
    // parts can be written here and `costs` which of its costs.
    shape(next) {
      const mark = JSON.stringify(next);
      if (mark === shape.mark) return;
      shape = { ...next, mark };
      parts = CardParts.read(next.kind, next.printed, next.printed);
      const seen = CardParts.shown(parts, next),
        places = parts.map((_, i) => i).filter((i) => seen[i]);
      if (places.length < 2 && !parts[places[0]]?.mark) parts = [];
      const count = parts.length ? places.length : 1;
      while (rows.length < count) {
        const box = blank.cloneNode(true);
        holder.append(box);
        made(box);
      }
      row = into = null;
      holder.classList.toggle("in-parts", parts.length > 0);
      holder.dataset.kind = next.kind || "";
      let cost = 0;
      rows.forEach((one, i) => {
        one.box.hidden = i >= count;
        one.index = parts.length ? places[i] : -1;
        one.text.tap = one.cost.tap = tap;
        if (one.box.hidden) return;
        if (!parts.length) {
          one.mark.hidden = one.head.hidden = one.reset.hidden = true;
          return name(one);
        }
        drawMark(one, partOf(one).type !== "cost" || (next.costs?.[cost++] && !!CardParts.signOf(partOf(one).mark)));
        drawHead(one);
      });
    },
    // The text, and the one there would be without anything of the person's.
    // What is being written is left alone, unless it is `anew`.
    show(text, without, anew = false) {
      const busy = active() && !anew;
      if (!parts.length) return void (busy || (rows[0].text.value = CardParts.plain(text)));
      usual = CardParts.read(shape.kind, without, shape.printed);
      if (!busy) parts = CardParts.read(shape.kind, text, shape.printed);
      for (const one of rows) if (!one.box.hidden) busy ? (showReset(one), name(one)) : fill(one);
    },
    isUsual: (without) =>
      parts.length ? CardParts.sameParts(parts, usual) : rows[0].text.value.trim() === CardParts.plain(without).trim(),
    set tap(style) {
      tap = style;
      for (const one of rows) one.text.tap = one.cost.tap = style;
    },
    active,
    focus: () => (row && !row.box.hidden ? row : rows[0]).text.focus(),
    put: (code) => (into || rows[0].text).put(code),
    // Where the part being written is on the card, from its top, or null.
    get middle() {
      const [from, to] = CardParts.SPANS[shape.kind] || [];
      return active() && row?.index >= 0 && from ? from + ((to - from) * (row.index + 0.5)) / parts.length : null;
    },
  };
}
