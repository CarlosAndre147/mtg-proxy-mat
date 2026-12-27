/* Picks the sharpest scan among printings that look the same.
 *
 * Scryfall marks many blurry scans as highres, so the server measures the
 * image itself (POST /api/sharpness). A printing takes another's place only
 * when artwork, frame, language and printed text are the same and the image
 * is clearly sharper. A blurry card with nothing better is marked scanSoft
 * and gets the same treatment as a low-resolution scan.
 *
 * card.scanSwap = { from, to }  only while the replacement is in use
 * card.scanSoft = true          and scanSoftId, the printing it refers to
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ScanQuality = api;
})(globalThis, function (root) {
  "use strict";
  const MAX_CANDIDATES = 12, // printings compared per card
    BATCH = 60, // ids per request, the server's limit
    SHARPER = 1.3, // how much sharper a replacement has to be
    CLOSE = 0.9, // scans this near the best one count as equally good
    TIME_LIMIT = 90000, // ms waiting for the server to measure a deck
    LIST_LIMIT = 20000; // the same for the editions of one card

  const core = () =>
    root.ProxyCore ||
    (typeof require === "function" ? require("../core/core.js") : null);
  const measures = new Map(); // scan id -> measure, or null if no image
  // The front of a printing goes by its id, the back by "id:back".
  const scanId = (print, side) => (side ? print.id + ":back" : print.id);
  const running = new Set();
  const kept = new WeakSet(); // cards whose edition the user chose
  const printOf = (card) => card.prints?.[card.printIndex];

  /* ---------- comparing two scans ---------- */

  const CARD = { w: 24, h: 34 },
    BOX = { w: 48, h: 16 };
  const signals = new Map();
  function signalOf(measure) {
    const encoded = measure?.signal;
    if (!encoded) return null;
    if (!signals.has(encoded)) {
      const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
      const card = bytes.subarray(0, CARD.w * CARD.h),
        box = bytes.subarray(CARD.w * CARD.h);
      signals.set(
        encoded,
        box.length === BOX.w * BOX.h ? { card, box: ink(box) } : null,
      );
    }
    return signals.get(encoded);
  }
  // Text without its background: each point minus the average around it, so
  // a tinted or washed-out box compares equal.
  function ink(box) {
    const { w, h } = BOX,
      out = new Float64Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let sum = 0,
          n = 0;
        for (let j = Math.max(0, y - 3); j <= Math.min(h - 1, y + 3); j++)
          for (let i = Math.max(0, x - 6); i <= Math.min(w - 1, x + 6); i++) {
            sum += box[j * w + i];
            n++;
          }
        out[y * w + x] = box[y * w + x] - sum / n;
      }
    return out;
  }
  function correlation(a, b) {
    const mean = (v) => v.reduce((s, x) => s + x, 0) / v.length;
    const ma = mean(a),
      mb = mean(b);
    let ab = 0,
      aa = 0,
      bb = 0;
    for (let i = 0; i < a.length; i++) {
      ab += (a[i] - ma) * (b[i] - mb);
      aa += (a[i] - ma) ** 2;
      bb += (b[i] - mb) ** 2;
    }
    return ab / Math.sqrt(aa * bb || 1);
  }
  // The box without its outermost points, displaced by a fraction of one.
  const INNER = { w: BOX.w - 2, h: BOX.h - 4 };
  function displaced(box, dx, dy) {
    const { w } = BOX,
      out = new Float64Array(INNER.w * INNER.h),
      x0 = Math.floor(1 + dx),
      y0 = Math.floor(2 + dy),
      fx = 1 + dx - x0,
      fy = 2 + dy - y0,
      weights = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
    for (let y = 0, i = 0; y < INNER.h; y++)
      for (let x = 0; x < INNER.w; x++, i++) {
        const k = (y0 + y) * w + x0 + x;
        out[i] =
          box[k] * weights[0] +
          box[k + 1] * weights[1] +
          box[k + w] * weights[2] +
          box[k + w + 1] * weights[3];
      }
    return out;
  }
  // Reprints move the text by a fraction of a line, so the two boxes are
  // first aligned; then the worst stretch of about one word decides. One
  // correlation for the whole box would accept "shuffle" for "shuffle your
  // library". The limits come from 1,370 pairs of printings of 30 staples:
  // different text starts at 0.97 and most equal ones stay under 0.7.
  function sameText(a, b) {
    const { w: W, h: H } = INNER;
    let best = null;
    for (let dy = -1.5; dy <= 1.5; dy += 0.25)
      for (let dx = -1; dx <= 1; dx += 0.25) {
        // Half the shift on each side blurs both equally.
        const p = displaced(a, -dx / 2, -dy / 2),
          q = displaced(b, dx / 2, dy / 2);
        let pq = 0,
          pp = 0,
          qq = 0;
        for (let i = 0; i < p.length; i++) {
          pq += p[i] * q[i];
          pp += p[i] * p[i];
          qq += q[i] * q[i];
        }
        const match = pq / Math.sqrt(pp * qq || 1);
        if (!best || match > best.match) best = { match, p, q, pp, qq };
      }
    if (best.match < 0.9) return false;
    const sp = Math.sqrt(best.pp / (W * H)) || 1,
      sq = Math.sqrt(best.qq / (W * H)) || 1;
    for (let y = 0; y + 2 <= H; y++)
      for (let x = 0; x + 8 <= W; x++) {
        let sum = 0;
        for (let j = 0; j < 2; j++)
          for (let i = 0; i < 8; i++) {
            const k = (y + j) * W + x + i;
            sum += (best.p[k] / sp - best.q[k] / sq) ** 2;
          }
        if (Math.sqrt(sum / 16) > 0.85) return false;
      }
    return true;
  }
  function sameImage(a, b) {
    const x = signalOf(a),
      y = signalOf(b);
    if (!x || !y) return false; // without the proof, never the same
    return correlation(x.card, y.card) >= 0.9 && sameText(x.box, y.box);
  }

  /* ---------- choosing ---------- */

  const plain = (text) => String(text || "").replace(/[^\p{L}\p{N}]/gu, "");
  const flavor = (print) =>
    plain(
      [print, ...(print.card_faces || [])]
        .map((face) => face.flavor_text || "")
        .join(""),
    );
  const isListReprint = (print) => print.set === "plst" || print.set === "mb1";
  const newest = (a, b) =>
    (b.released_at || "").localeCompare(a.released_at || "");

  // Rules text changed wording over the years, often by a word or two at the
  // end of a line, which the small image of the text box cannot always tell
  // ("shuffle your library" and "shuffle"). Scryfall only has the current
  // wording, so printings from opposite sides of a change are not the same
  // when the card has the words it touched, or when its text is unknown.
  const REWORDINGS = [
    // "Add {W} to your mana pool", "his or her", "target creature or player"
    ["2018-04-27", /\b(add|they|their|any target|planeswalker)\b/i],
    // "shuffle your library", "converted mana cost", "Activate this ability only"
    ["2021-04-23", /\b(shuffles?|mana value|activate only)\b/i],
    // "enters the battlefield"
    ["2024-08-02", /\benters?\b/i],
    // "When Solemn Simulacrum enters", "Sacrifice Evolving Wilds"
    [
      "2024-11-15",
      /\bthis (creature|land|artifact|enchantment|equipment|vehicle|aura|token)\b/i,
    ],
  ];
  const oracle = (print) =>
    [print, ...(print.card_faces || [])]
      .map((face) => face.oracle_text || "")
      .join("\n");
  function sameWording(a, b) {
    const text = oracle(a) || oracle(b);
    return REWORDINGS.every(
      ([since, words]) =>
        (text && !words.test(text)) ||
        // The List reprints the old wording under a new date.
        (!isListReprint(a) &&
          !isListReprint(b) &&
          (a.released_at || "") >= since === (b.released_at || "") >= since),
    );
  }

  // Printings that may stand in for the card's own: same artwork, frame,
  // language, flavor text and wording, a highres scan and not foil-only.
  function candidatesFor(card) {
    const C = core(),
      current = printOf(card);
    if (!current) return [];
    const artwork = C.groupPrintingsByArt(card.prints).find((group) =>
      group.indices.includes(card.printIndex),
    );
    const frame = C.groupPrintingsByFrame(card.prints, artwork.indices).find(
      (group) => group.indices.includes(card.printIndex),
    );
    return frame.indices
      .map((index) => card.prints[index])
      .filter(
        (print) =>
          print.id !== current.id &&
          print.lang === current.lang &&
          print.image_status === "highres_scan" &&
          !print.digital &&
          !print.oversized &&
          !C.isFoilOnly(print) &&
          flavor(print) === flavor(current) &&
          sameWording(print, current),
      )
      .sort(
        (a, b) =>
          Number(isListReprint(a)) - Number(isListReprint(b)) || newest(a, b),
      )
      .slice(0, MAX_CANDIDATES);
  }
  // The printing to use instead of `current`, or null to leave it alone.
  function choose(current, candidates, measured = measures) {
    const own = measured.get(current.id);
    if (!own) return null;
    const better = candidates
      .map((print) => ({ print, measure: measured.get(print.id) }))
      .filter(
        ({ print, measure }) =>
          measure &&
          print.id !== current.id &&
          measure.text >= SHARPER * own.text &&
          measure.art >= 0.75 * own.art &&
          sameImage(own, measure),
      );
    if (!better.length) return null;
    const best = Math.max(...better.map(({ measure }) => measure.text));
    return better
      .filter(({ measure }) => measure.text >= CLOSE * best)
      .sort(
        (a, b) =>
          Number(isListReprint(a.print)) - Number(isListReprint(b.print)) ||
          newest(a.print, b.print),
      )[0].print;
  }
  // Best image first; printings the server never measured keep their place
  // between the sharp and the blurry ones.
  function sortEditions(prints, indices, side = 0) {
    const rank = (print) => {
      const known = measures.get(scanId(print, side));
      if (print.image_status && print.image_status !== "highres_scan") return 0;
      if (!known) return 2;
      return known.soft ? 1 : 3;
    };
    return indices
      .map((index, order) => ({ index, order, print: prints[index] }))
      .sort((a, b) => {
        const ra = rank(a.print),
          rb = rank(b.print);
        if (ra !== rb) return rb - ra;
        const x = measures.get(scanId(a.print, side))?.text || 0,
          y = measures.get(scanId(b.print, side))?.text || 0;
        return y - x || a.order - b.order;
      })
      .map((row) => row.index);
  }

  // Among editions that look the same, the ones with the sharpest image, for
  // the label in the list. Text of another language has other letters, so each
  // language is compared by itself. When several are as good, all of them get
  // the label; one alone, or a group where every image is blurry, gets none.
  function sharpest(prints, indices, side = 0) {
    const best = new Set(),
      measureOf = (i) => measures.get(scanId(prints[i], side));
    for (const group of Map.groupBy(indices, (i) => prints[i].lang).values()) {
      const known = group.filter(
          (i) =>
            measureOf(i) &&
            (prints[i].image_status || "highres_scan") === "highres_scan",
        ),
        sharp = (i) => measureOf(i).text,
        top = Math.max(...known.map(sharp)),
        good = known.filter((i) => sharp(i) >= CLOSE * top);
      // One not measured yet could be as good as these.
      const settled = group.every((i) => measureOf(i) !== undefined);
      const stands =
        good.length < group.length ||
        (group.length > 1 &&
          good.some((i) => !measureOf(i).soft));
      if (settled && stands) good.forEach((i) => best.add(i));
    }
    return best;
  }
  // The order of a list of editions that look the same: the sharpest ones
  // open it, those in the language in use before the others, then the edition
  // in use and the rest.
  function orderEditions(prints, indices, inUse, side = 0) {
    const best = sharpest(prints, indices, side),
      lang = prints[inUse]?.lang,
      place = (i) =>
        best.has(i)
          ? (prints[i].lang === lang ? 0 : 2) + (i === inUse ? 0 : 1)
          : i === inUse
            ? 4
            : 5;
    return sortEditions(prints, indices, side).sort((a, b) => place(a) - place(b));
  }

  /* ---------- measuring ---------- */

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // Asks for one batch. Returns the ids still being measured, null when
  // there is no such service (development server, outage), or "slow" when it
  // asks for a pause.
  async function requestBatch(ids) {
    try {
      const response = await fetch("/api/sharpness", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      if (response.status === 429) return "slow";
      if (!response.ok) return null;
      const { items = {}, pending = [] } = await response.json();
      for (const [id, measure] of Object.entries(items))
        measures.set(id, measure);
      return pending.filter((id) => !measures.has(id));
    } catch {
      return null;
    }
  }
  // Measures every id, asking again for the pending ones until `deadline`.
  // `onBatch` runs whenever new measures may have arrived. Resolves to false
  // when the service does not answer.
  async function measureAll(ids, deadline, onBatch = async () => {}) {
    let missing = [...new Set(ids)].filter((id) => !measures.has(id));
    for (let round = 0; missing.length; round++) {
      if (round) await wait(Math.min(8000, 1000 * 1.5 ** round));
      const pending = [];
      for (let i = 0; i < missing.length; i += BATCH) {
        if (Date.now() >= deadline) return true;
        const left = await requestBatch(missing.slice(i, i + BATCH));
        if (!left) return false;
        if (left === "slow") {
          pending.push(...missing.slice(i));
          break;
        }
        pending.push(...left);
        await onBatch();
      }
      missing = pending;
    }
    return true;
  }

  // For the list of editions of an open card: measures the printings with the
  // artwork in use on that side, which may have an edition of its own (`inUse`).
  // Resolves to true when there is something new to sort by.
  async function learnArtwork(card, side = 0, inUse = card.printIndex) {
    const group = core()
      .groupPrintingsByArt(card.prints, -1, side)
      .find(({ indices }) => indices.includes(inUse));
    const ids = (group?.indices || [])
      .map((index) => scanId(card.prints[index], side))
      .filter((id) => !measures.has(id))
      .slice(0, 2 * BATCH);
    if (ids.length < 1 || group.indices.length < 2) return false;
    await measureAll(ids, Date.now() + LIST_LIMIT);
    return ids.some((id) => measures.get(id));
  }

  /* ---------- applying ---------- */

  // Builds the card with another printing and copies over only what belongs
  // to the printing: the quantity may change while the faces are built. A
  // text or language the user changes meanwhile goes first, and the faces are
  // built again with it.
  async function usePrinting(card, id, marks, stillValid = () => true) {
    for (;;) {
      while (root.isCardRebuilding(card)) await wait(30);
      const index = card.prints.findIndex((print) => print.id === id);
      if (index < 0 || !stillValid()) return false;
      const turn = root.takeCardTurn(card);
      try {
        const draft = { ...card, printIndex: index, ...marks };
        draft.faces = await root.buildFaces(draft);
        draft.status = root.computeStatus(draft);
        if (!stillValid()) return false;
        if (!turn.isCurrent()) continue;
        // The catalog may have arrived meanwhile, in another order.
        card.printIndex = root.placePrint(card, draft.prints[index]);
        for (const key of [
          "faces",
          "status",
          "nativeFaces",
          "lowResScan",
          "plainFaces",
          "plainNative",
          "customArtState",
          "unpainted",
          "overlayTexts",
          "usedMT",
          "scanSwap",
          "scanSoft",
          "scanSoftId",
        ])
          if (key in draft) card[key] = draft[key];
        return true;
      } finally {
        turn.end();
      }
    }
  }

  const eligibleDeck = (deck) =>
    !!deck?.cards?.length &&
    !deck.isCustom &&
    !deck.reference &&
    // Without the catalog there is no telling whether this is a precon.
    !!deck.precon &&
    !deck.precon.error &&
    !deck.precon.exact?.length;
  const eligibleCard = (card) =>
    !!printOf(card)?.id &&
    !card.manual &&
    !card.customArt &&
    !card.scanSwap &&
    !kept.has(card) &&
    !core().isLand(card, true);

  // `editions` holds the printing each card had when the comparison was
  // asked for: whatever changed since then was somebody's choice.
  async function improveDeck(deck, editions, onChange) {
    const result = { replaced: 0 };
    if (!eligibleDeck(deck)) return result;
    const open = new Map(
      deck.cards
        .filter(
          (card) =>
            eligibleCard(card) && editions.get(card) === printOf(card).id,
        )
        .map((card) => [card, printOf(card).id]),
    );
    if (!open.size) return result;
    // Cards removed, copied or given another edition meanwhile are left alone.
    const untouched = (card, from) =>
      (root.SessionUI?.decks?.() || [deck]).includes(deck) &&
      deck.cards.includes(card) &&
      printOf(card)?.id === from &&
      !kept.has(card);
    // Nothing to look for when the service is missing: ask before loading
    // the version catalogs.
    const first = [...new Set(open.values())]
      .filter((id) => !measures.has(id))
      .slice(0, BATCH);
    if (first.length && !(await requestBatch(first))) return result;
    const status = root.document?.getElementById?.("status");
    const quiet = status?.classList.contains("hidden");
    try {
      await root.completePrintCatalogs([...open.keys()]);
    } catch (error) {
      console.warn("Comparing only the editions already loaded:", error);
    }
    // A pause asked by Scryfall shows in the status line; the user did not
    // start this search, so the line goes back to how it was.
    if (quiet && !importing()) root.hideStatus();
    const work = [...open].map(([card, from]) => ({
      card,
      from,
      candidates: candidatesFor(card),
    }));
    const idsOf = (row) => [row.from, ...row.candidates.map((p) => p.id)];
    const settle = async (row) => {
      const { card, from, candidates } = row;
      row.done = true;
      if (!untouched(card, from)) return;
      const current = printOf(card),
        better = choose(current, candidates);
      const measure = measures.get(better ? better.id : from);
      // Still blurry after the change, or nothing better to change to.
      const soft = measure?.soft && !card.lowResScan;
      if (!better && !soft) return;
      const id = better ? better.id : from;
      try {
        const changed = await usePrinting(
          card,
          id,
          {
            scanSwap: better ? { from, to: id } : undefined,
            scanSoft: measure?.soft ? true : undefined,
            scanSoftId: measure?.soft ? id : undefined,
          },
          () => untouched(card, from),
        );
        if (!changed) return;
        if (better) result.replaced++;
        onChange?.(card);
      } catch (error) {
        console.warn(`Keeping the original scan of ${card.name}:`, error);
      }
    };
    const settleReady = async () => {
      for (const row of work)
        if (!row.done && idsOf(row).every((id) => measures.has(id)))
          await settle(row);
    };
    await settleReady();
    await measureAll(work.flatMap(idsOf), Date.now() + TIME_LIMIT, settleReady);
    // Out of time: decide with the measures that did arrive.
    for (const row of work) if (!row.done) await settle(row);
    return result;
  }

  const importing = () =>
    !!root.document?.body?.classList.contains("session-busy");
  // One deck after another, and only once the imports are over: they share
  // the limit of one Scryfall search per second and matter more.
  let last = Promise.resolve();
  function improve(deck, { onChange } = {}) {
    // A new deck joins the library by itself moments later, so whether it
    // was opened from there can only be told now.
    if (deck?.libraryId) return Promise.resolve({ replaced: 0 });
    const editions = new Map(
      (deck?.cards || []).map((card) => [card, printOf(card)?.id]),
    );
    const job = last
      .then(async () => {
        while (importing()) await wait(300);
        return improveDeck(deck, editions, onChange);
      })
      .catch((error) => {
        console.warn("Scan comparison stopped:", error);
        return { replaced: 0 };
      });
    last = job;
    running.add(job);
    job.then(() => running.delete(job));
    return job;
  }
  const settled = (ms = 8000) =>
    running.size
      ? Promise.race([Promise.all([...running]), wait(ms)]).then(() => {})
      : Promise.resolve();

  // The user chose the edition of this card: it is not replaced any more.
  const keep = (card) => kept.add(card);

  const oracleOf = (print) =>
    print?.oracle_id || print?.card_faces?.[0]?.oracle_id;

  async function revert(card) {
    const from = card?.scanSwap?.from;
    if (!from) return;
    keep(card);
    if (!card.prints.some((print) => print.id === from)) {
      // Decks from a file or link carry only the printing in use.
      if (card.catalogPartial) await root.completePrintCatalog(card);
      if (!card.prints.some((print) => print.id === from)) {
        const response = await root.fetchRetry(
          `https://api.scryfall.com/cards/${encodeURIComponent(from)}`,
        );
        if (!response.ok) throw Error(`Scryfall HTTP ${response.status}`);
        const original = await response.json();
        // The mark may come from somebody's link and name any card.
        const own = oracleOf(card.english) || oracleOf(printOf(card));
        if (!own || oracleOf(original) !== own) {
          card.scanSwap = undefined;
          root.refreshCardTile?.(card);
          root.SessionUI?.changed();
          throw Error(root.t("scan.notSameCard"));
        }
        // A new array: saved catalogs are identified by their instance.
        card.prints = [...card.prints, original];
      }
    }
    await measureAll([from], Date.now() + 1500);
    const soft = !!measures.get(from)?.soft;
    await usePrinting(card, from, {
      scanSwap: undefined,
      scanSoft: soft || undefined,
      scanSoftId: soft ? from : undefined,
    });
    root.refreshCardTile?.(card);
    root.SessionUI?.changed();
  }

  return {
    improve,
    settled,
    revert,
    keep,
    sortEditions,
    sharpest,
    orderEditions,
    learnArtwork,
    choose,
    candidatesFor,
    sameImage,
  };
});

// The image and the marks of one card, leaving the rest of the page alone.
function refreshCardTile(card) {
  const tile = tileOf.get(card);
  if (tile?.isConnected) {
    setCardPreview(tile.querySelector("img"), card, 0);
    syncTile(tile, card);
  }
  window.CardDetail?.refresh(card);
}
