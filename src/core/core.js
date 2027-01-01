/* Pure deck/session operations shared by the editor, PDF generator and tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ProxyCore = api;
})(globalThis, function () {
  "use strict";
  const normalize = (name) =>
    String(name || "")
      .normalize("NFKC")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
  const baseName = (name) => normalize(name).split(" // ")[0];
  function parseList(text) {
    let section = "mainboard",
      block = 0; // where the lines after the last blank one begin, unless a title names them
    const entries = [];
    for (const raw of text.trim().split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) block = entries.length;
      if (!line || line.startsWith("//")) continue;
      if (/^(commander|commanders|companion)s?:?$/i.test(line)) {
        block = 0;
        section = "commander";
        continue;
      }
      if (/^(deck|mainboard|maindeck|main):?$/i.test(line)) {
        block = 0;
        section = "mainboard";
        continue;
      }
      if (/^(sideboard|side|sb):?$/i.test(line)) {
        block = 0;
        section = "sideboard";
        continue;
      }
      if (/^(considering|maybeboard):?$/i.test(line)) {
        block = 0;
        section = "maybeboard";
        continue;
      }
      const match = line.match(/^(SB:\s*)?(\d+)x?\s+(.+)$/i);
      if (!match) continue;
      let name = match[3].replace(/\s+\*[^*]+\*$/, "").trim(),
        print = null;
      const printing = name.match(
        /\s+[([]([a-z0-9]{2,8})[)\]](?:\s+([^\s]+))?$/i,
      );
      if (printing) {
        print = { set: printing[1].toLowerCase(), cn: printing[2] || "" };
        name = name.slice(0, printing.index).trim();
      }
      const qty = Number(match[2]);
      if (name && Number.isSafeInteger(qty) && qty > 0 && qty <= 10000)
        entries.push({
          name,
          qty,
          section: match[1] ? "sideboard" : section,
          ...(print ? { print } : {}),
        });
    }
    return withApart(entries, block);
  }
  // One or two cards alone after the last blank line are, in the lists of other sites, who
  // leads the deck (core/deck-leaders.js). After the title of a sideboard they are still not
  // part of it when it is with them that the deck has its hundred cards.
  function withApart(entries, from) {
    const last = entries.slice(from),
      count = (list) => list.reduce((all, e) => all + e.qty, 0);
    if (!from || last.length > 2 || !last.length || last.some((e) => e.qty > 1 || e.section === "commander"))
      return entries;
    const main = entries.slice(0, from).filter((e) => e.section !== "sideboard" && e.section !== "maybeboard"),
      whole = count(main) + count(last) === 100;
    return entries.map((e, i) =>
      i < from ? e : { ...e, apart: true, ...(whole ? { section: "mainboard" } : {}) },
    );
  }
  // The card a list that was only read is known by.
  function frontEntry(entries, cardOf = () => null) {
    const said = entries.filter((e) => e.section === "commander"),
      from = said.length ? said : entries.filter((e) => e.apart);
    return (
      from.find((e) => !/\bBackground\b/.test(cardOf(e)?.type_line || "")) || from[0] || entries[0]
    );
  }
  function mergeEntries(entries) {
    const out = new Map();
    for (const entry of entries) {
      const p = entry.print;
      const key = [
        normalize(entry.name),
        entry.section || "mainboard",
        p?.set || "",
        p?.cn || "",
      ].join("|");
      if (out.has(key)) out.get(key).qty += entry.qty;
      else out.set(key, { ...entry });
    }
    return [...out.values()];
  }
  const papers = {
    a4: { w: 210, h: 297, cols: 3, rows: 3 },
    // On its side it is two A4 sheets, 18 cards; upright only 16 would fit.
    a3: { w: 420, h: 297, cols: 6, rows: 3 },
  };
  function layout(paper = "a4", size = "card") {
    const p = papers[paper] || papers.a4;
    const cw = size === "sleeve" ? 62 : 63,
      ch = size === "sleeve" ? 87 : 88;
    return {
      ...p,
      cw,
      ch,
      perPage: p.cols * p.rows,
      marginX: (p.w - p.cols * cw) / 2,
      marginY: (p.h - p.rows * ch) / 2,
    };
  }
  function isLand(card, basic = false) {
    const c = card.english || card;
    const types = [
      c.type_line,
      ...(c.card_faces || []).map((f) => f.type_line),
    ].filter(Boolean);
    return types.some(
      (type) => /\bLand\b/.test(type) && (!basic || /\bBasic\b/.test(type)),
    );
  }
  const printOptionKeys = ["lands", "tokens", "sideboard", "maybeboard"];
  function effectivePrintOptions(deck, globalOptions = {}) {
    const local = deck.printOptions || {};
    return {
      lands: local.lands ?? globalOptions.lands ?? "all",
      tokens: local.tokens ?? globalOptions.tokens ?? false,
      sideboard: local.sideboard ?? globalOptions.sideboard ?? true,
      maybeboard: local.maybeboard ?? globalOptions.maybeboard ?? true,
    };
  }
  function printableCards(decks, options = {}) {
    const result = [];
    decks.forEach((deck, index) => {
      if (deck.selected === false) return;
      const effective = effectivePrintOptions(deck, options);
      for (const card of deck.cards || []) {
        if (card.printExcluded === true) continue;
        if (
          ["tokens", "sideboard", "maybeboard"].includes(card.section) &&
          !effective[card.section]
        )
          continue;
        if (effective.lands === "none" && isLand(card)) continue;
        if (effective.lands === "no-basic" && isLand(card, true)) continue;
        if (card.qty > 0 && card.faces?.length)
          result.push({
            card,
            deckId: deck.id,
            deckTitle: deck.title,
            deckNumber: index + 1,
          });
      }
    });
    return result;
  }
  function buildPages(decks, options = {}) {
    const units = [];
    for (const item of printableCards(decks, options)) {
      const faces =
        (options.dfc ?? "both") === "both"
          ? item.card.faces
          : item.card.faces.slice(0, 1);
      for (let i = 0; i < item.card.qty; i++)
        units.push(
          faces.map((url) => ({
            ...item,
            url,
            rotated: !!item.card.rotated,
            back: item.card.faces[1] || null,
          })),
        );
    }
    const pages = [],
      geometry = layout(options.paper, options.size);
    let page = [],
      position = 0;
    for (let i = 0; i < units.length; i++) {
      const unit = units[i],
        remaining = geometry.cols - (position % geometry.cols);
      if (unit.length <= geometry.cols && unit.length > remaining) {
        let filler = -1;
        if (remaining === 1)
          for (let j = i + 1; j < units.length; j++) {
            if (units[j][0].deckId !== unit[0].deckId) break;
            if (units[j].length === 1) {
              filler = j;
              break;
            }
          }
        if (filler >= 0) {
          page.push({ ...units.splice(filler, 1)[0][0], position });
          position++;
        } else position += remaining;
      }
      if (position + unit.length > geometry.perPage) {
        if (page.length) pages.push(page);
        page = [];
        position = 0;
      }
      for (const slot of unit) page.push({ ...slot, position: position++ });
    }
    if (page.length) pages.push(page);
    return pages;
  }
  function composition(entries) {
    const map = new Map();
    for (const e of entries) {
      if (e.section === "tokens" || e.section === "maybeboard") continue;
      const key = `${e.section === "sideboard" ? "side" : "main"}|${baseName(e.name)}`;
      map.set(key, (map.get(key) || 0) + e.qty);
    }
    return map;
  }
  function matchPrecons(entries, catalog) {
    const actualWithSide = composition(entries),
      actualMain = composition(
        entries.filter((e) => e.section !== "sideboard"),
      ),
      candidates = [];
    const actualNames = new Map(entries.map((e) => [baseName(e.name), e.name]));
    for (const reference of catalog) {
      const actual = reference.cards.some((c) => c.section === "sideboard")
        ? actualWithSide
        : actualMain;
      const expected = composition(reference.cards),
        keys = new Set([...actual.keys(), ...expected.keys()]);
      let shared = 0,
        total = 0;
      for (const key of keys) {
        const have = actual.get(key) || 0,
          want = expected.get(key) || 0;
        shared += Math.min(have, want);
        total += Math.max(have, want);
      }
      const score = total ? shared / total : 0;
      if (score < 0.5) continue;
      const names = new Map(
          reference.cards.map((e) => [baseName(e.name), e.name]),
        ),
        differences = [];
      for (const key of keys) {
        const have = actual.get(key) || 0,
          want = expected.get(key) || 0;
        if (have !== want)
          differences.push({
            name:
              actualNames.get(key.slice(5)) ||
              names.get(key.slice(5)) ||
              key.slice(5),
            section: key.startsWith("side|") ? "sideboard" : "mainboard",
            have,
            want,
          });
      }
      candidates.push({ reference, score, differences });
    }
    candidates.sort(
      (a, b) =>
        b.score - a.score || a.reference.name.localeCompare(b.reference.name),
    );
    return {
      exact: candidates.filter((c) => !c.differences.length),
      candidates: candidates.slice(0, 5),
    };
  }

  function preconAssignments(cards, reference) {
    const remaining = reference.cards.map((c) => ({ ...c })),
      result = [];
    for (const card of cards) {
      let qty = card.qty;
      const matches = remaining.filter(
        (r) =>
          baseName(r.name) === baseName(card.name) &&
          (r.section === "sideboard") === (card.section === "sideboard"),
      );
      for (const r of matches) {
        if (!qty) break;
        const take = Math.min(qty, r.qty);
        if (take > 0) {
          result.push({ card, qty: take, set: r.set, cn: r.cn });
          qty -= take;
          r.qty -= take;
        }
      }
      if (qty) result.push({ card, qty, set: null, cn: null });
    }
    return result;
  }
  function isFoilOnly(print) {
    const finishes = print.finishes;
    if (Array.isArray(finishes) && finishes.length)
      return finishes.every(
        (finish) => finish === "foil" || finish === "etched",
      );
    return print.nonfoil === false && print.foil === true;
  }
  // Pass one oracle's complete pool, including all available languages.
  function preferNonfoilPrints(prints, preservedIDs = []) {
    if (!prints.some((print) => !isFoilOnly(print))) return prints.slice();
    const preserved = new Set(preservedIDs);
    return prints.filter(
      (print) => !isFoilOnly(print) || preserved.has(print.id),
    );
  }
  function preferredPrint(entry, set) {
    const selected = entry.prints[entry.printIndex];
    if (selected?.set === set) return entry.printIndex;
    const candidates = entry.prints
      .map((p, i) => ({ p, i }))
      .filter((x) => x.p.set === set);
    const score = (p) =>
      (p.lang === entry.lang ? 0 : 4) +
      (p.promo ? 10 : 0) +
      (p.full_art ? 3 : 0) +
      (p.frame_effects?.length ? 2 : 0);
    candidates.sort(
      (a, b) =>
        score(a.p) - score(b.p) ||
        String(a.p.collector_number).localeCompare(
          String(b.p.collector_number),
          undefined,
          { numeric: true },
        ),
    );
    return candidates[0]?.i ?? -1;
  }
  function cleanCustomization(c) {
    const out = {};
    for (const k of ["forceEnglish", "usedMT"])
      if (Object.hasOwn(c, k)) out[k] = c[k];
    if (Object.hasOwn(c, "overlayTexts"))
      out.overlayTexts =
        c.overlayTexts?.map((f) => ({
          name: f.name || null,
          type: f.type || null,
          text: f.text || null,
        })) || null;
    if (c.back?.id) out.back = backRef(c.back);
    return { ...out, ...scanMarks(c) };
  }
  // The edition that only the back of a card shows, as `print` names the other.
  const backRef = ({ id, set, cn, lang }) => ({
    id,
    set,
    cn,
    ...(lang ? { lang } : {}),
  });
  // What the scan comparison (scan-quality.js) did to a card: the printing it
  // replaced, only while the replacement `printId` is in use, whether the person
  // dismissed what says so, and whether the image is blurry.
  function scanMarks(c, printId = c.scanSwap?.to) {
    const swap = c.scanSwap;
    return {
      ...(swap && swap.to === printId
        ? { scanSwap: { from: swap.from, to: swap.to, ...(swap.seen ? { seen: true } : {}) } }
        : {}),
      ...(c.scanSoft ? { scanSoft: true } : {}),
    };
  }
  function portableSession(decks, settings = {}) {
    return {
      version: 1,
      settings: { ...settings },
      decks: decks.map((d) => ({
        title: d.title,
        selected: d.selected !== false,
        ...(Object.hasOwn(d, "isCustom") ? { isCustom: d.isCustom } : {}),
        ...(d.printOptions
          ? {
              printOptions: Object.fromEntries(
                printOptionKeys
                  .filter((k) => Object.hasOwn(d.printOptions, k))
                  .map((k) => [k, d.printOptions[k]]),
              ),
            }
          : {}),
        ...(d.loadedSections
          ? {
              loadedSections: Object.fromEntries(
                ["sideboard", "maybeboard", "tokens"]
                  .filter((k) => Object.hasOwn(d.loadedSections, k))
                  .map((k) => [k, d.loadedSections[k]]),
              ),
            }
          : {}),
        source: d.source || "",
        originalEntries: (d.originalEntries || []).map((e) => ({
          name: e.name,
          qty: e.qty,
          section: e.section || "mainboard",
          ...(e.print ? { print: e.print } : {}),
        })),
        cards: d.cards.map((c) => {
          const p = c.prints[c.printIndex];
          return {
            name: c.name,
            qty: c.qty,
            section: c.section || "mainboard",
            lang: c.lang || "en",
            print: {
              id: p.id,
              set: p.set,
              cn: p.collector_number,
              lang: p.lang,
            },
            ...(c.backPrint
              ? {
                  back: backRef({
                    ...c.backPrint,
                    cn: c.backPrint.collector_number,
                  }),
                }
              : {}),
            overlayTexts: c.overlayTexts
              ? c.overlayTexts.map((f) => ({
                  name: f.name || null,
                  type: f.type || null,
                  text: f.text || null,
                }))
              : null,
            forceEnglish: !!c.forceEnglish,
            manual: !!c.manual,
            usedMT: !!c.usedMT,
            ...scanMarks(c, p.id),
            ...(Object.hasOwn(c, "printExcluded")
              ? { printExcluded: c.printExcluded }
              : {}),
            ...(c.helper ? { helper: c.helper } : {}),
          };
        }),
        ...(d.deferredEntries?.length
          ? {
              deferredEntries: d.deferredEntries.map((e) => ({
                name: e.name,
                qty: e.qty,
                section: e.section || "mainboard",
                lang: e.lang || d.lang || "en",
                ...(Object.hasOwn(e, "printExcluded")
                  ? { printExcluded: e.printExcluded }
                  : {}),
                ...(e.print
                  ? {
                      print: {
                        set: e.print.set,
                        cn: e.print.cn || "",
                        ...(e.print.id ? { id: e.print.id } : {}),
                        ...(e.print.lang ? { lang: e.print.lang } : {}),
                      },
                    }
                  : {}),
                ...(e.preferredSet ? { preferredSet: e.preferredSet } : {}),
                ...(e.custom ? { custom: cleanCustomization(e.custom) } : {}),
              })),
            }
          : {}),
        ...(d.failedEntries?.length
          ? {
              failedEntries: d.failedEntries.map((e) => ({
                name: e.name,
                qty: e.qty,
                section: e.section || "mainboard",
                ...(e.print ? { print: e.print } : {}),
              })),
            }
          : {}),
      })),
    };
  }
  function validatePortable(data) {
    const fail = () => {
      throw new Error("Invalid or oversized deck file");
    };
    if (
      !data ||
      data.version !== 1 ||
      !Array.isArray(data.decks) ||
      data.decks.length > 30
    )
      fail();
    const text = (v, max, optional = false) => {
      if (optional && v == null) return;
      if (typeof v !== "string" || v.length > max) fail();
    };
    const scans = (c) => {
      if (c.scanSoft != null && typeof c.scanSoft !== "boolean") fail();
      if (c.scanSwap == null) return;
      if (typeof c.scanSwap !== "object" || Array.isArray(c.scanSwap)) fail();
      text(c.scanSwap.from, 100);
      text(c.scanSwap.to, 100);
      if (c.scanSwap.seen != null && typeof c.scanSwap.seen !== "boolean") fail();
    };
    const back = (c) => {
      if (c.back == null) return;
      if (typeof c.back !== "object" || Array.isArray(c.back)) fail();
      text(c.back.id, 100);
      text(c.back.set, 12);
      text(c.back.cn, 32);
      text(c.back.lang, 8, true);
    };
    let total = 0;
    const entry = (c, full) => {
      if (!c || typeof c !== "object") fail();
      if (
        Object.hasOwn(c, "printExcluded") &&
        typeof c.printExcluded !== "boolean"
      )
        fail();
      text(c.name, 300);
      if (
        !c.name.trim() ||
        !Number.isSafeInteger(c.qty) ||
        c.qty < 1 ||
        c.qty > 10000
      )
        fail();
      total += c.qty;
      if (total > 100000) fail();
      if (
        c.section &&
        ![
          "commander",
          "mainboard",
          "sideboard",
          "maybeboard",
          "tokens",
        ].includes(c.section)
      )
        fail();
      if (c.print) {
        text(c.print.set, 12);
        text(c.print.cn, 32, true);
        text(c.print.id, 100, true);
        text(c.print.lang, 8, true);
      }
      text(c.lang, 8, true);
      text(c.preferredSet, 12, true);
      if (c.custom != null) {
        if (typeof c.custom !== "object" || Array.isArray(c.custom)) fail();
        for (const k of ["forceEnglish", "usedMT"])
          if (c.custom[k] != null && typeof c.custom[k] !== "boolean") fail();
        scans(c.custom);
        back(c.custom);
        if (c.custom.overlayTexts != null) {
          if (
            !Array.isArray(c.custom.overlayTexts) ||
            c.custom.overlayTexts.length > 4
          )
            fail();
          for (const f of c.custom.overlayTexts) {
            if (!f || typeof f !== "object") fail();
            for (const k of ["name", "type", "text"]) text(f[k], 12000, true);
          }
        }
      }
      if (full) {
        if (
          !c.print ||
          !c.print.id ||
          !c.print.set ||
          !c.print.cn ||
          !c.print.lang
        )
          fail();
        for (const key of [
          "forceEnglish",
          "manual",
          "usedMT",
        ])
          if (c[key] != null && typeof c[key] !== "boolean") fail();
        scans(c);
        back(c);
        text(c.helper, 300, true);
        text(c.lang, 8, true);
        if (c.overlayTexts != null) {
          if (!Array.isArray(c.overlayTexts) || c.overlayTexts.length > 4)
            fail();
          for (const f of c.overlayTexts) {
            if (!f || typeof f !== "object") fail();
            for (const key of ["name", "type", "text"])
              text(f[key], 12000, true);
          }
        }
      }
    };
    for (const d of data.decks) {
      if (!d || typeof d !== "object" || Array.isArray(d)) fail();
      if (Object.hasOwn(d, "isCustom") && typeof d.isCustom !== "boolean")
        fail();
      if (Object.hasOwn(d, "printOptions")) {
        if (
          !d.printOptions ||
          typeof d.printOptions !== "object" ||
          Array.isArray(d.printOptions)
        )
          fail();
        if (
          Object.hasOwn(d.printOptions, "lands") &&
          !["all", "no-basic", "none"].includes(d.printOptions.lands)
        )
          fail();
        for (const k of ["tokens", "sideboard", "maybeboard"])
          if (
            Object.hasOwn(d.printOptions, k) &&
            typeof d.printOptions[k] !== "boolean"
          )
            fail();
      }
      if (Object.hasOwn(d, "loadedSections")) {
        if (
          !d.loadedSections ||
          typeof d.loadedSections !== "object" ||
          Array.isArray(d.loadedSections)
        )
          fail();
        for (const k of ["tokens", "sideboard", "maybeboard"])
          if (
            Object.hasOwn(d.loadedSections, k) &&
            typeof d.loadedSections[k] !== "boolean"
          )
            fail();
      }
      if (d.selected != null && typeof d.selected !== "boolean") fail();
      text(d.title, 200);
      text(d.source, 2000, true);
      if (!Array.isArray(d.cards) || d.cards.length > 2000) fail();
      d.cards.forEach((c) => entry(c, true));
      for (const list of [
        d.originalEntries,
        d.failedEntries,
        d.deferredEntries,
      ])
        if (list != null) {
          if (!Array.isArray(list) || list.length > 2000) fail();
          list.forEach((c) => entry(c, false));
        }
    }
    if (data.settings) {
      const enums = {
        // Files from when there was Letter still open, as A4.
        paper: ["a4", "a3", "letter"],
        size: ["card", "sleeve"],
        lands: ["all", "no-basic", "none"],
        dfc: ["front", "both", "duplex"],
      };
      for (const [k, values] of Object.entries(enums))
        if (data.settings[k] != null && !values.includes(data.settings[k]))
          fail();
      for (const k of ["tokens", "cutLines"])
        if (data.settings[k] != null && typeof data.settings[k] !== "boolean")
          fail();
    }
    const pick = (value, keys) =>
      Object.fromEntries(
        keys.filter((k) => Object.hasOwn(value, k)).map((k) => [k, value[k]]),
      );
    const cleanEntry = (c, full, deferred = false) => {
      const result = pick(
        c,
        full
          ? [
              "name",
              "qty",
              "section",
              "lang",
              "forceEnglish",
              "manual",
              "usedMT",
              "helper",
              "printExcluded",
            ]
          : [
              "name",
              "qty",
              "section",
              "lang",
              ...(deferred ? ["printExcluded"] : []),
            ],
      );
      if (c.print) result.print = pick(c.print, ["id", "set", "cn", "lang"]);
      if (full && c.back) result.back = backRef(c.back);
      if (full) Object.assign(result, scanMarks(c, c.print?.id));
      if (deferred) {
        if (c.preferredSet) result.preferredSet = c.preferredSet;
        if (c.custom) result.custom = cleanCustomization(c.custom);
      }
      if (full && Object.hasOwn(c, "overlayTexts"))
        result.overlayTexts =
          c.overlayTexts?.map((f) => pick(f, ["name", "type", "text"])) || null;
      return result;
    };
    return {
      version: 1,
      ...(data.settings
        ? {
            settings: pick(data.settings, [
              "paper",
              "size",
              "lands",
              "dfc",
              "tokens",
              "cutLines",
            ]),
          }
        : {}),
      decks: data.decks.map((d) => ({
        ...pick(d, ["title", "selected", "source", "isCustom"]),
        ...(d.printOptions
          ? { printOptions: pick(d.printOptions, printOptionKeys) }
          : {}),
        ...(d.loadedSections
          ? {
              loadedSections: pick(d.loadedSections, [
                "sideboard",
                "maybeboard",
                "tokens",
              ]),
            }
          : {}),
        cards: d.cards.map((c) => cleanEntry(c, true)),
        ...(d.originalEntries
          ? {
              originalEntries: d.originalEntries.map((c) =>
                cleanEntry(c, false),
              ),
            }
          : {}),
        ...(d.deferredEntries
          ? {
              deferredEntries: d.deferredEntries.map((c) =>
                cleanEntry(c, false, true),
              ),
            }
          : {}),
        ...(d.failedEntries
          ? { failedEntries: d.failedEntries.map((c) => cleanEntry(c, false)) }
          : {}),
      })),
    };
  }
  // Given a `side`, two editions are alike when that side is.
  const sideFace = (print, side) =>
    side != null && print.card_faces?.[side]?.image_uris
      ? print.card_faces[side]
      : null;
  function groupPrintingsByArt(prints, selected = -1, side = null) {
    const groups = new Map();
    prints.forEach((print, index) => {
      const face = sideFace(print, side);
      const art = face
        ? [face.illustration_id]
        : print.image_uris && print.illustration_id
          ? [print.illustration_id]
          : print.card_faces?.length
            ? print.card_faces.map((face) => face.illustration_id)
            : [print.illustration_id];
      const key = art.every(Boolean)
        ? JSON.stringify([print.layout || "normal", ...art])
        : `unknown:${index}`;
      if (!groups.has(key)) groups.set(key, { key, indices: [] });
      groups.get(key).indices.push(index);
    });
    const quality = (print) =>
      ({ highres_scan: 3, lowres: 1, placeholder: 0 })[print.image_status] ?? 2;
    for (const group of groups.values())
      group.indices.sort(
        (a, b) =>
          Number(b === selected) - Number(a === selected) ||
          quality(prints[b]) - quality(prints[a]) ||
          (prints[b].released_at || "").localeCompare(
            prints[a].released_at || "",
          ) ||
          a - b,
      );
    return [...groups.values()];
  }
  function groupPrintingsByFrame(prints, indices, side = null) {
    const groups = new Map();
    for (const index of indices) {
      const print = prints[index],
        shown = sideFace(print, side);
      const style = (face) => [
        face.frame || print.frame,
        [...(face.frame_effects || print.frame_effects || [])].sort(),
        face.border_color || print.border_color || "",
        face.full_art ?? print.full_art ?? false,
        face.textless ?? print.textless ?? false,
        face.security_stamp || print.security_stamp || "",
        face.watermark || print.watermark || "",
        face.flavor_name || print.flavor_name || "",
      ];
      const key = print.frame
        ? JSON.stringify([
            print.lang || "en",
            style(print),
            ...(shown ? [shown] : print.card_faces || []).map(style),
          ])
        : `unknown:${index}`;
      if (!groups.has(key)) groups.set(key, { key, indices: [] });
      groups.get(key).indices.push(index);
    }
    return [...groups.values()];
  }
  function cardEditSignature(cards) {
    return JSON.stringify(
      cards.map((c) => ({
        name: c.name,
        qty: c.qty,
        section: c.section,
        print: c.prints?.[c.printIndex]?.id || c.print,
        back: c.backPrint?.id,
        overlayTexts: c.overlayTexts,
        forceEnglish: c.forceEnglish,
        manual: c.manual,
        preferredSet: c.preferredSet,
        custom: c.custom,
        customArt: c.customArt,
        printExcluded: c.printExcluded,
      })),
    );
  }
  function planEntries(entries, found, lands = "all") {
    const load = [],
      deferred = [];
    for (const entry of entries) {
      const card = entry.card || found.get(entry.name.toLowerCase());
      const excluded =
        card &&
        ((lands === "none" && isLand(card)) ||
          (lands === "no-basic" && isLand(card, true)));
      (excluded ? deferred : load).push(card ? { ...entry, card } : entry);
    }
    return { load, deferred };
  }
  function boardSummary(original, loaded, failed = [], section = "sideboard") {
    const qty = (entries) =>
      entries
        .filter((c) => c.section === section)
        .reduce((n, c) => n + c.qty, 0);
    const found = qty(original),
      included = qty(loaded),
      errors = qty(failed);
    return {
      found,
      loaded: included,
      excluded: Math.max(0, found - included - errors),
      failed: errors,
    };
  }
  const printCategoryOrder = [
    "commander",
    "main",
    "basicLands",
    "otherLands",
    "sideboard",
    "maybeboard",
    "tokens",
    "unresolved",
  ];
  function cardCategory(c) {
    if (["commander", "sideboard", "maybeboard", "tokens"].includes(c.section))
      return c.section;
    const data = c.english || c.card || c;
    if (!data.type_line && !data.card_faces?.length) return "unresolved";
    return isLand(data)
      ? isLand(data, true)
        ? "basicLands"
        : "otherLands"
      : "main";
  }
  function printCategories(deck, options = {}) {
    const rows = new Map(
      printCategoryOrder.map((key) => [key, { key, included: 0, excluded: 0 }]),
    );
    const included = new Set(
      printableCards([deck], options).map((x) => x.card),
    );
    for (const c of [...(deck.cards || []), ...(deck.deferredEntries || [])]) {
      rows.get(cardCategory(c))[included.has(c) ? "included" : "excluded"] +=
        c.qty;
    }
    for (const c of deck.failedEntries || []) {
      rows.get(cardCategory(c)).excluded += c.qty;
    }
    // Optional source boards remain visible even when excluded before loading.
    for (const key of ["sideboard", "maybeboard"]) {
      const source = (deck.originalEntries || [])
        .filter((c) => c.section === key)
        .reduce((n, c) => n + c.qty, 0);
      const row = rows.get(key);
      row.excluded = Math.max(row.excluded, source - row.included);
    }
    return [...rows.values()].filter((c) => c.included || c.excluded);
  }
  function printCostComparison(decks, options = {}, prices = {}) {
    const slots = printableCards(decks, options).reduce(
      (n, x) =>
        n +
        x.card.qty *
          ((options.dfc ?? "both") === "both" ? x.card.faces.length : 1),
      0,
    );
    const result = { best: null, savingsCents: 0 };
    for (const paper of ["a4", "a3"]) {
      const price = prices[paper];
      const unitCents =
        typeof price === "number" &&
        Number.isFinite(price) &&
        price >= 0 &&
        price <= 1000000
          ? Math.round(price * 100)
          : null;
      const sheets = buildPages(decks, { ...options, paper }).length;
      result[paper] = {
        sheets,
        unitCents,
        totalCents: unitCents == null ? null : sheets * unitCents,
      };
    }
    if (slots && result.a4.totalCents != null && result.a3.totalCents != null) {
      result.best =
        result.a4.totalCents === result.a3.totalCents
          ? "tie"
          : result.a4.totalCents < result.a3.totalCents
            ? "a4"
            : "a3";
      result.savingsCents = Math.abs(
        result.a4.totalCents - result.a3.totalCents,
      );
    }
    return result;
  }
  function uniqueDeckTitle(title, decks = []) {
    const original = String(title || "Deck").trim() || "Deck";
    const used = new Set(
      decks.map((d) => normalize(typeof d === "string" ? d : d.title)),
    );
    if (!used.has(normalize(original))) return original;
    const base = original.replace(/\s+\(\d+\)$/, "").trim();
    for (let n = 1; ; n++) {
      const suffix = ` (${n})`,
        candidate = base.slice(0, 200 - suffix.length).trimEnd() + suffix;
      if (!used.has(normalize(candidate))) return candidate;
    }
  }
  function copyCounts(decks, options = null) {
    const result = { deckCards: 0, individualCards: 0, tokens: 0, total: 0 };
    for (const deck of decks) {
      const items =
        options == null
          ? deck.cards || []
          : printableCards([{ ...deck, selected: true }], options).map(
              (x) => x.card,
            );
      for (const card of items) {
        const key =
          card.section === "tokens"
            ? "tokens"
            : deck.isCustom
              ? "individualCards"
              : "deckCards";
        result[key] += card.qty;
        result.total += card.qty;
      }
    }
    return result;
  }
  function printingSummary(decks, options = {}) {
    const pages = buildPages(decks, options),
      capacity = layout(options.paper, options.size).perPage;
    const summary = [];
    for (const deck of decks.filter((d) => d.selected !== false)) {
      let slots = 0,
        first = 0,
        last = 0;
      pages.forEach((page, i) => {
        const n = page.filter((s) => s.deckId === deck.id).length;
        if (n) {
          slots += n;
          first ||= i + 1;
          last = i + 1;
        }
      });
      const cards = printableCards([deck], options).reduce(
        (n, c) => n + c.card.qty,
        0,
      );
      summary.push({
        id: deck.id,
        title: deck.title,
        cards,
        slots,
        categories: printCategories(deck, options),
        counts: copyCounts([deck], options),
        standaloneSheets: buildPages([deck], options).length,
        equivalentSheets: slots / capacity,
        pageRange: [first, last],
      });
    }
    return {
      decks: summary,
      counts: copyCounts(
        decks.filter((d) => d.selected !== false),
        options,
      ),
      categories: printCategoryOrder
        .map((key) => ({
          key,
          included: summary.reduce(
            (n, d) =>
              n + (d.categories.find((c) => c.key === key)?.included || 0),
            0,
          ),
          excluded: summary.reduce(
            (n, d) =>
              n + (d.categories.find((c) => c.key === key)?.excluded || 0),
            0,
          ),
        }))
        .filter((c) => c.included || c.excluded),
      capacity,
      sheets: pages.length,
      pages: pages.length * (options.dfc === "duplex" ? 2 : 1),
    };
  }
  function tokenReference(card, references = []) {
    const names = new Set(
      [
        card.name,
        card.english?.name,
        ...(card.english?.card_faces || []).map((f) => f.name),
      ]
        .filter(Boolean)
        .flatMap((n) => normalize(n).split(" // ")),
    );
    return references.filter((r) =>
      normalize(r.name)
        .split(" // ")
        .some((n) => names.has(n)),
    );
  }
  function collectionChoices(decks, preconCodes = []) {
    const sets = new Map(),
      precon = new Set(preconCodes.map((c) => c.toLowerCase()));
    for (const d of decks.filter((d) => d.selected !== false))
      for (const c of [...d.cards, ...(d.deferredEntries || [])]) {
        if (c.section === "tokens") continue;
        const current = c.prints?.[c.printIndex] || c.print || c.card;
        const pool = c.prints || [current].filter(Boolean),
          seen = new Set();
        for (const p of pool) {
          const code = p.set;
          if (!code || seen.has(code)) continue;
          seen.add(code);
          const item = sets.get(code) || {
            code,
            name: p.set_name || code,
            used: 0,
            available: 0,
            precon: precon.has(code),
          };
          item.available += c.qty;
          if (current?.set === code) item.used += c.qty;
          sets.set(code, item);
        }
      }
    return [...sets.values()].sort(
      (a, b) =>
        (a.precon ? 0 : a.used ? 1 : 2) - (b.precon ? 0 : b.used ? 1 : 2) ||
        b.used - a.used ||
        a.name.localeCompare(b.name),
    );
  }
  // Scryfall card fields the app never reads (store links, prices, formats,
  // API URLs, other catalogs' ids). Dropping them on arrival keeps every
  // open deck's version catalogs about 40% smaller in memory and storage.
  const unusedCardFields = [
    "related_uris",
    "purchase_uris",
    "legalities",
    "prices",
    "prints_search_uri",
    "rulings_uri",
    "set_search_uri",
    "set_uri",
    "scryfall_set_uri",
    "scryfall_uri",
    "uri",
    "artist_ids",
    "set_id",
    "image_updated_at",
    "multiverse_ids",
    "mtgo_id",
    "mtgo_foil_id",
    "arena_id",
    "tcgplayer_id",
    "tcgplayer_etched_id",
    "cardmarket_id",
    "edhrec_rank",
    "penny_rank",
  ];
  const unusedImageSizes = [
    "png",
    "art_crop",
    "border_crop",
    "thumb",
    "grid",
    "display",
    "art",
    "crop",
    "jpeg",
  ];
  function slimScryfall(value) {
    if (!value || typeof value !== "object") return value;
    if (Array.isArray(value)) {
      value.forEach(slimScryfall);
      return value;
    }
    if (value.object === "list") slimScryfall(value.data);
    if (value.object === "card") {
      for (const key of unusedCardFields) delete value[key];
      for (const face of [value, ...(value.card_faces || [])])
        if (face.image_uris)
          for (const size of unusedImageSizes) delete face.image_uris[size];
    }
    return value;
  }
  // Saved sessions from before slimming: walk the whole graph once.
  function slimScryfallDeep(value, seen = new WeakSet()) {
    if (!value || typeof value !== "object" || seen.has(value)) return value;
    seen.add(value);
    if (value.object === "card") slimScryfall(value);
    for (const item of Array.isArray(value) ? value : Object.values(value))
      slimScryfallDeep(item, seen);
    return value;
  }
  // A name any system takes: letters of every alphabet stay, and what Windows
  // refuses (signs, reserved words, a dot or a space at the end) does not.
  function fileName(name, extension) {
    const clean = [
      ...String(name)
        .normalize("NFC")
        .replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]+/gu, " ")
        .replace(/\s+/g, " "),
    ]
      .slice(0, 110)
      .join("")
      .replace(/^[\s.]+|[\s.]+$/g, "");
    const safe = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean)
      ? clean + "_"
      : clean;
    return (safe || "deck") + "." + extension;
  }
  return {
    slimScryfall,
    slimScryfallDeep,
    uniqueDeckTitle,
    copyCounts,
    effectivePrintOptions,
    cardCategory,
    printCategories,
    collectionChoices,
    printCostComparison,
    planEntries,
    boardSummary,
    printingSummary,
    tokenReference,
    groupPrintingsByArt,
    groupPrintingsByFrame,
    cardEditSignature,
    normalize,
    baseName,
    parseList,
    mergeEntries,
    frontEntry,
    layout,
    isLand,
    printableCards,
    buildPages,
    matchPrecons,
    preconAssignments,
    isFoilOnly,
    preferNonfoilPrints,
    preferredPrint,
    portableSession,
    validatePortable,
    fileName,
  };
});
