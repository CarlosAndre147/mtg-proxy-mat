/* Where each card lies, from the game and the places measured on the page. It answers with
 * the middle of the card, its width, how it is turned and what is over what. Nothing here
 * touches the page: what a drag would do is the same sum with the card already moved. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(node ? require("./game.js") : root.PlayGame, node ? require("./cards.js") : root.PlayCards);
  if (node) module.exports = api;
  else root.PlayLayout = api;
})(globalThis, function (Game, Cards) {
  "use strict";
  const TALL = 88 / 63,
    // One size under the other, from the largest the screen gives a card. The board only
    // takes the next one when it no longer fits.
    STEP = 0.88,
    SIZES = 14,
    GAP = 0.12, // between cards, in widths
    ROOMY = 0.42, // enough for a turned card not to touch the next
    APART = 8, // px between two cards of the first place
    FAN = 0.17, // what shows of each card of a pile of equals
    OUT = 0.24, // how far the turned ones of a pile come out from under the others
    // Over what: the mat, then the piles, the hand and what is on its way.
    OVER = { field: 100, stack: 700, piles: 1100, hand: 2000, raised: 2900, spread: 3000 };

  /* ---- Whole pixels ---- */

  // The largest width up to this one that is a whole number and makes the height one too, to
  // a tenth of a pixel. What is drawn on a card is then as even on the screen as on paper.
  function snug(width) {
    const from = Math.floor(width + 0.01);
    for (let w = from; w > from - 6 && w > 20; w--) if (Math.abs(w * TALL - Math.round(w * TALL)) < 0.12) return w;
    return width;
  }
  // The edges of a card that is straight, on the pixels nearest to where it was.
  function settle(place) {
    if (place.r % 90) return place;
    const flat = place.r % 180 !== 0,
      w = flat ? place.w * TALL : place.w,
      h = flat ? place.w : place.w * TALL;
    place.x = Math.round(place.x - w / 2) + Math.round(w) / 2;
    place.y = Math.round(place.y - h / 2) + Math.round(h) / 2;
    return place;
  }

  /* ---- The battlefield ---- */

  const isPlain = (card) =>
    !Object.keys(card.counters).length &&
    !card.pt &&
    !card.until &&
    !card.lasts &&
    !card.regen &&
    !card.gains &&
    !card.note &&
    !card.stay &&
    !card.frozen &&
    !card.out &&
    !card.turned;
  // Lands and tokens that are the same lie in one short fan, whether turned or not.
  function pilesOf(game, seat, hosts) {
    const rows = [[], [], []],
      known = new Map();
    for (const id of game.seats[seat].zones.battlefield) {
      const card = game.cards[id];
      if (card.on && game.cards[card.on]) continue;
      const face = Game.faceOf(game, card),
        row = card.row ?? (card.down ? 0 : Cards.rowOf(face.type)),
        alike = (card.token || row === 2) && isPlain(card) && !hosts.has(id);
      // The ones that just came lie apart until they are as the others.
      const key = alike && [row, card.copy || card.def, card.side, card.down, Game.sick(game, id)].join();
      if (key && known.has(key)) known.get(key).push(id);
      else {
        const pile = [id];
        rows[row].push(pile);
        if (key) known.set(key, pile);
      }
    }
    return rows;
  }
  const fanStep = (n) => (n > 1 ? Math.min(FAN, 0.95 / (n - 1)) : 0);
  const widthOf = (pile) => 1 + fanStep(pile.length) * (pile.length - 1);

  // Breaks a row where the screen ends.
  function linesOf(piles, room) {
    const lines = [[]];
    let used = 0;
    for (const pile of piles) {
      const width = widthOf(pile) + (used ? GAP : 0);
      if (used && used + width > room) {
        lines.push([]);
        used = 0;
      }
      lines.at(-1).push(pile);
      used += width;
    }
    return lines;
  }
  // A turned card is wider: the one at the end of a line keeps that room, so that it is
  // never cut by the edge of the screen and turning it moves no other.
  const EDGE = (TALL - 1) / 2,
    roomOf = (field, w) => field.w / w - EDGE * 2;
  // The lanes the piles are shared among. Lying down there is height for two only: lands
  // to the left and the others to the right share the lower one.
  const lanesOf = (rows, lanes) =>
    lanes === 1
      ? [{ piles: rows.flat() }]
      : lanes === 2
        ? [{ piles: rows[0] }, { piles: [...rows[2], ...rows[1]], split: rows[2].length }]
        : rows.map((piles) => ({ piles }));

  const RISE = 0.135, // what each one attached shows over its host, in heights
    heightOf = (lines, w, up = 0) => (lines + up * RISE) * w * TALL + (lines - 1) * w * 0.1;
  function fits(lanes, w, field) {
    const lines = lanes.reduce((n, lane) => n + linesOf(lane.piles, roomOf(field, w)).length, 0);
    return heightOf(lines, w, field.up) <= field.h;
  }
  // `was` is the size in use. It only grows back when there is room to spare, so that the
  // table does not breathe with every card.
  function sizeFor(lanes, field, was) {
    const largest = Math.min(field.card, field.h / heightOf(lanes.length, 1, field.up)),
      width = (i) => snug(largest * STEP ** i),
      least = (i) => width(i) < field.least;
    let i = 0;
    while (i < SIZES && !least(i + 1) && !fits(lanes, width(i), field)) i++;
    if (was != null && i < was) while (i < was && !least(i + 1) && !fits(lanes, width(i) * 1.1, field)) i++;
    return { i, w: width(i) };
  }
  // When not even the smallest size fits, the rows share the lines there are.
  function squeeze(lanes, w, field) {
    const most = Math.max(lanes.length, Math.floor((field.h + w * 0.1) / (w * TALL + w * 0.1))),
      wanted = lanes.map((lane) => linesOf(lane.piles, roomOf(field, w)));
    const given = wanted.map((lines) => lines.length);
    while (given.reduce((a, b) => a + b, 0) > most) {
      const largest = given.indexOf(Math.max(...given));
      if (given[largest] === 1) break;
      given[largest]--;
    }
    return wanted.map((lines, i) => {
      if (lines.length <= given[i]) return lines;
      const all = lanes[i].piles,
        each = Math.ceil(all.length / given[i]);
      return Array.from({ length: given[i] }, (_, n) => all.slice(n * each, (n + 1) * each));
    });
  }
  // Puts the piles of a line one beside the other. `split` leaves the free room between
  // the first ones and the rest.
  function placeLine(line, w, all, split) {
    const field = { x: all.x + EDGE * w, w: all.w - EDGE * 2 * w };
    const widths = line.map((pile) => widthOf(pile) * w),
      sum = widths.reduce((a, b) => a + b, 0),
      free = field.w - sum,
      n = line.length;
    // With room, half a gap is left at each end; without it, the cards overlap.
    const gap = n > 1 ? Math.min(ROOMY * w, free / (free > 0 && !split ? n : n - 1)) : 0,
      total = sum + gap * (n - 1);
    let x = split ? field.x : field.x + (field.w - Math.min(total, field.w)) / 2;
    return line.map((pile, i) => {
      if (split && i === split && total < field.w) x += field.w - total;
      const left = x;
      x += widths[i] + gap;
      // What is free at its left, past the corners of a turned card.
      return { left, free: Math.max(0, (i ? gap - 0.05 * w : left - all.x) - EDGE * w) };
    });
  }

  function placeField(game, box, { seat = 0, was = null } = {}) {
    const places = new Map(),
      hanging = new Map();
    for (const id of game.seats[seat].zones.battlefield) {
      const { on } = game.cards[id];
      if (!on || !game.cards[on]) continue;
      if (!hanging.has(on)) hanging.set(on, []);
      hanging.get(on).push(id);
    }
    const many = (id) => (hanging.get(id) || []).reduce((n, each) => n + 1 + many(each), 0),
      piles = pilesOf(game, seat, hanging),
      // Over the first row there is room for what its cards carry.
      field = { ...box, up: Math.max(0, ...(piles.find((row) => row.length)?.map(([id]) => many(id)) || [])) };
    const lanes = lanesOf(piles, field.lanes),
      size = sizeFor(lanes, field, was),
      { w } = size,
      h = w * TALL,
      rise = field.up * RISE * h,
      rows = squeeze(lanes, w, { ...field, h: field.h - rise }),
      lines = rows.reduce((n, row) => n + row.length, 0),
      // The lanes keep to the edges, with what is left of the height between them.
      pitch = lines > 1 ? Math.min((field.h - rise - h) / (lines - 1), h * 1.45) : 0,
      top = field.y + rise + (field.h - rise - (pitch * (lines - 1) + h)) / 2 + h / 2;
    let n = 0;
    const where = [];
    rows.forEach((row, lane) =>
      row.forEach((line) => {
        const y = top + pitch * n,
          // A lane nearer to the player lies under the one before, whose numbers stay in sight.
          over = OVER.field + (lines - n) * 60;
        n++;
        placeLine(line, w, field, row.length === 1 && lanes[lane].split < line.length ? lanes[lane].split : 0).forEach(
          ({ left, free }, i) => {
            const pile = line[i],
              step = fanStep(pile.length) * w,
              isTurned = (id) => game.cards[id].tapped,
              // The turned ones come first and a little out, so that they do not vanish under those
              // still to turn. These keep the end of the pile: a second click there finds the next.
              turned = pile.filter(isTurned),
              fan = [...turned, ...pile.filter((id) => !isTurned(id))],
              out = turned.length < pile.length ? Math.min(OUT * w, free) : 0;
            fan.forEach((id, at) => {
              const card = game.cards[id];
              places.set(id, {
                x: left + w / 2 + at * step - (card.tapped ? out : 0),
                y,
                w,
                r: (card.tapped ? 90 : 0) + (card.turned ? 180 : 0),
                // And under the piles at its side.
                z: over + (card.tapped ? 0 : 25) + Math.min(at, 24),
                ...(pile.length > 4 && { n: at === pile.length - 1 ? pile.length : 0 }),
                // What is told of all of them is written on the one that is seen whole.
                ...(fan.slice(at + 1).some((other) => !game.cards[other].tapped) && { under: true }),
              });
            });
            where.push({ lane, y, x: left, w: w + step * (pile.length - 1), pile });
          },
        );
      }),
    );
    if (game.options.free)
      for (const [id, place] of places) {
        const { at } = game.cards[id];
        if (at) Object.assign(place, { x: field.x + at[0] * field.w, y: field.y + at[1] * field.h });
      }
    // What is attached shows its name behind the host.
    const hang = (host, deep) => {
      const base = places.get(host);
      (hanging.get(host) || []).forEach((id, i) => {
        const card = game.cards[id],
          up = RISE * (i + 1);
        places.set(id, {
          x: base.x + w * 0.07 * (i + 1),
          y: base.y - h * up,
          w,
          r: card.tapped ? 90 : 0,
          z: base.z - 1 - i - deep * 8,
        });
        hang(id, deep + 1);
      });
    };
    for (const id of [...places.keys()]) hang(id, 0);
    for (const place of places.values()) settle(place);
    return { places, size, lines: where, h, top, pitch };
  }

  /* ---- The hand and the cards laid out to be read ---- */

  // Cards held at the lower edge, with a slight arch. `raised` is the one being read.
  function placeHand(ids, hand, raised = null) {
    const places = new Map(),
      n = ids.length,
      w = hand.card,
      h = w * TALL,
      pitch = n > 1 ? Math.min(w * 1.04, (hand.w - w) / (n - 1)) : 0,
      from = hand.x + (hand.w - (pitch * (n - 1) + w)) / 2 + w / 2,
      lean = n > 1 && pitch < w ? Math.min(1.5, 9 / n) : 0;
    ids.forEach((id, i) => {
      const off = i - (n - 1) / 2,
        angle = off * lean;
      places.set(id, {
        x: from + pitch * i,
        y: hand.y + h / 2 + Math.abs(off * Math.sin((angle * Math.PI) / 180)) * pitch * 0.5,
        w,
        r: angle,
        z: OVER.hand + i,
      });
    });
    const up = raised && places.get(raised);
    if (up) {
      const width = hand.read,
        tall = width * TALL;
      Object.assign(up, {
        x: Math.min(hand.right - width / 2, Math.max(hand.left + width / 2, up.x)),
        y: hand.bottom - tall / 2,
        w: width,
        r: 0,
        z: OVER.raised,
      });
    }
    return { places, pitch, from };
  }
  // The card of the hand under a point: each one answers for the strip of it that shows.
  function handAt(ids, hand, x) {
    const { pitch, from } = placeHand(ids, hand),
      w = hand.card;
    if (!ids.length || x < from - w / 2 || x > from + pitch * (ids.length - 1) + w / 2) return -1;
    return Math.min(ids.length - 1, Math.max(0, Math.floor((x - (from - w / 2)) / (pitch || w))));
  }
  // All of them at the largest size that fits in a box, in rows that differ by one at most.
  function placeSpread(ids, box, over = OVER.spread) {
    const places = new Map(),
      n = ids.length;
    if (!n) return places;
    let best = { w: 0 };
    for (let rows = 1; rows <= n; rows++) {
      const across = Math.ceil(n / rows),
        gap = 0.07,
        w = Math.min(
          box.most || Infinity,
          box.w / (across + gap * (across - 1)),
          box.h / (rows * TALL + gap * (rows - 1)),
        );
      if (w > best.w + 0.5) best = { w, rows, gap: w * gap };
    }
    const { w, rows, gap } = best,
      h = w * TALL,
      top = box.y + (box.h - (rows * h + (rows - 1) * gap)) / 2 + h / 2;
    let at = 0;
    for (let row = 0; row < rows; row++) {
      const many = Math.ceil((n - at) / (rows - row)),
        left = box.x + (box.w - (many * w + (many - 1) * gap)) / 2 + w / 2;
      for (let i = 0; i < many; i++, at++)
        places.set(ids[at], { x: left + i * (w + gap), y: top + row * (h + gap), w, r: 0, z: over + at });
    }
    return places;
  }

  /* ---- The other places ---- */

  // Of a pile only the two on top are there. The library has its first card on top.
  function placePile(zone, ids, box) {
    const places = new Map(),
      top = zone === "library" ? ids.slice(0, 2).reverse() : ids.slice(-2);
    top.forEach((id, i) =>
      places.set(id, settle({ x: box.x + box.w / 2, y: box.y + box.h / 2, w: box.w, r: 0, z: OVER.piles + i })),
    );
    return places;
  }
  // Commanders side by side, one over the other when the place is narrow. In a place that is
  // tall they go one under the other.
  function placeRow(ids, box) {
    const places = new Map(),
      n = ids.length;
    if (box.h > box.w * TALL * 1.15) {
      const h = Math.min(box.w * TALL, (box.h - APART * (n - 1)) / n);
      ids.forEach((id, i) =>
        places.set(id, {
          x: box.x + box.w / 2,
          y: box.y + h / 2 + (h + APART) * i,
          w: h / TALL,
          r: 0,
          z: OVER.piles + i,
        }),
      );
      return places;
    }
    const w = box.h / TALL,
      pitch = n > 1 ? Math.min(w + APART, (box.w - w) / (n - 1)) : 0;
    ids.forEach((id, i) =>
      places.set(id, { x: box.x + w / 2 + pitch * i, y: box.y + box.h / 2, w, r: 0, z: OVER.piles + i }),
    );
    return places;
  }
  // Spells waiting to resolve, the last one on top and whole.
  function placeStack(ids, box) {
    const places = new Map(),
      n = ids.length,
      w = box.card,
      step = Math.min(w * 0.2, (box.h - w * TALL) / Math.max(1, n - 1));
    ids.forEach((id, i) =>
      places.set(id, {
        x: box.x + box.w - w / 2 - Math.min(n - 1 - i, 4) * w * 0.05,
        y: box.y + box.h / 2 + (i - (n - 1) / 2) * step,
        w,
        r: 0,
        z: OVER.stack + i,
      }),
    );
    return places;
  }

  /* ---- Where a dragged card would land ---- */

  // The row under a point and the card it would go before.
  function dropAt(field, laid, x, y) {
    let near = null;
    for (const line of laid.lines) {
      const away = Math.abs(line.y - y);
      if (!near || away < near.away - 1) near = { away, lane: line.lane, y: line.y };
    }
    const lanes = field.lanes || 3;
    // Between the lanes that have cards there may be an empty one.
    const row = Math.min(lanes - 1, Math.max(0, Math.floor(((y - field.y) / field.h) * lanes))),
      lane = near && near.away < laid.h * 0.6 ? near.lane : row,
      line = laid.lines.filter(
        (each) => each.lane === lane && (!near || near.lane !== lane || Math.abs(each.y - near.y) < 1),
      ),
      next = line.find((each) => x < each.x + each.w / 2);
    return { lane, before: next?.pile[0] || null };
  }

  return {
    TALL,
    RISE,
    OVER,
    snug,
    placeField,
    placeHand,
    handAt,
    placeSpread,
    placePile,
    placeRow,
    placeStack,
    dropAt,
  };
});
