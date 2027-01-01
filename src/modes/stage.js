/* The other side of the table: the cards of whoever plays against the person, on a mat of
 * their own above the person's. They are placed by the same sums as the person's cards
 * (play/layout.js) and move the same way, from one place to another, so that what happens
 * there is read like the rest of the table. The person's mat keeps what it is; it only
 * starts lower. */
window.PlayStage = (() => {
  const L = PlayLayout,
    T = PlayTable,
    F = PlayFilm,
    BASE = T.BASE,
    HIGH = BASE * L.TALL,
    S = "cubic-bezier(0.3, 0.7, 0.2, 1)",
    E = "cubic-bezier(0.2, 0, 0.1, 1)";
  // In ms, at the plain speed.
  const TIME = {
      reveal: 260,
      big: 300,
      move: 280,
      made: 240,
      advance: 180,
      shift: 220,
      mill: 220,
      half: 110,
      fade: 140,
    },
    EACH = { reveal: 90, mill: 45, advance: 40, made: 30 },
    MILLED = 8, // more than these go together
    SHARE = 0.36; // of the mat that the other side takes
  const SEAT = 1;

  const root = document.getElementById("play-mat"),
    cloth = root.querySelector(".play-cloth"),
    field = root.querySelector(".play-field"),
    layer = document.createElement("div"),
    make = (tag, name) => Object.assign(document.createElement(tag), { className: name });
  layer.className = "mz-stage";
  root.insertBefore(layer, root.querySelector(".play-stage"));
  // The two piles: what is left of it, which is its life, and what it lost.
  const spots = {};
  for (const zone of ["library", "graveyard"]) {
    const spot = (spots[zone] = make("button", "mz-spot"));
    spot.type = "button";
    spot.dataset.pile = zone;
    spot.append(make("b", "mz-count"));
    layer.append(spot);
  }
  const name = make("button", "mz-name play-place-name");
  name.type = "button";
  name.setAttribute("aria-haspopup", "dialog");
  layer.append(name);
  // The counters it has, over the top edge of its library as the number is over the other.
  const marks = make("button", "mz-marks");
  marks.type = "button";
  marks.setAttribute("aria-haspopup", "dialog");
  layer.append(marks);

  const LABEL = 150, // the room of the words under its library
    COLUMN = 62, // and where its two places are one over the other
    WORDS = 42;
  const GAP = 8; // between an attacker and the cards of the person
  const items = new Map();
  let boxes = null,
    zones = new Map(),
    game = null,
    pending = null, // blocks that are being made and are not in the game yet
    on = false;

  /* ---- The places ---- */

  // What the person hung from one of its cards, and what hangs from that. It lies here, with
  // its name over the card that carries it, as on the person's own mat.
  function hungFrom(now, id) {
    const mine = now.seats[0].zones.battlefield.filter((each) => now.cards[each].on === id);
    return mine.flatMap((each) => [each, ...hungFrom(now, each)]);
  }
  const boxOf = (el) => {
    const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect();
    return { x, y, w, h };
  };
  const between = (low, value, high) => Math.max(low, Math.min(value, high));
  // Makes room above the person's mat, or gives it back.
  function arrange(to = on) {
    on = to;
    cloth.style.top = field.style.top = "";
    root.classList.toggle("has-far", on);
    // Its two places leave the table with it.
    layer.hidden = !on;
    if (!on) {
      delete root.dataset.lanes;
      boxes = null;
      T.measure();
      PlayMat.refit();
      return;
    }
    const whole = boxOf(cloth),
      inner = boxOf(field),
      pad = { x: inner.x - whole.x, y: inner.y - whole.y },
      gap = whole.w > 900 ? 5 : 3,
      high = Math.round(whole.h * SHARE),
      far = { x: whole.x, y: whole.y, w: whole.w, h: high };
    cloth.style.top = `${whole.y + high + gap}px`;
    field.style.top = `${whole.y + high + gap + pad.y}px`;
    root.dataset.lanes = 2;
    T.measure();
    const mine = T.boxes().field,
      room = { x: far.x + pad.x, y: far.y + pad.y, w: mine.w, h: far.h - pad.y * 2 },
      named = room.h > 150 ? 32 : 0,
      narrow = whole.w <= 760,
      // On a phone held upright one is over the other, and the cards have the width.
      tall = narrow && ((room.h - WORDS - 10) / 2 / L.TALL),
      one = tall >= 36,
      pile = L.snug(
        one
          ? Math.min(tall, 46)
          : between(38, Math.min(((room.h - named) / L.TALL) * 0.76, room.w * 0.125, mine.card * 0.9), 132),
      ),
      between_ = Math.max(8, pile * 0.14),
      // So that its name is centred under it; on a phone the name goes under the two of them.
      inset = one ? (COLUMN - pile) / 2 : narrow ? 4 : Math.max(4, Math.min(room.w * 0.12, (LABEL - pile) / 2 - 6)),
      top = Math.round(
        one ? room.y + (room.h - WORDS + 10 + pile * L.TALL) / 2 - (pile * L.TALL) / 2 : room.y + (room.h - named - pile * L.TALL) / 2,
      ),
      library = { x: Math.round(room.x + room.w - pile - inset), y: top, w: pile, h: pile * L.TALL },
      graveyard = one
        ? { ...library, y: Math.round(top - pile * L.TALL - 10) }
        : { ...library, x: Math.round(library.x - pile - between_) };
    boxes = {
      far,
      room,
      seam: parseFloat(getComputedStyle(PlayScene.el).borderTopWidth) || 0,
      whole,
      mine,
      library,
      graveyard,
      named,
      lane: {
        x: room.x,
        y: room.y,
        w: one ? room.w - COLUMN - 8 : graveyard.x - Math.max(20, between_ * 1.5) - room.x,
        h: room.h,
        // Smaller than the band is tall, so that there is a step to take forward.
        card: Math.min(mine.card, ((room.h - 4) * 0.8) / L.TALL),
      },
      // A card that is being read, across the line between the two sides.
      big: Math.min(mine.card * 1.9, whole.w * 0.5, (whole.h * 0.6) / L.TALL, 330),
    };
    // The first hand is read over the whole of the table.
    Object.assign(T.boxes().spread, { y: inner.y, h: inner.h - (T.boxes().how === "wide" ? 0 : 6) });
    const set = (el, box) =>
      Object.assign(el.style, { left: box.x + "px", top: box.y + "px", width: box.w + "px", height: box.h + "px" });
    set(spots.library, library);
    set(spots.graveyard, graveyard);
    Object.assign(marks.style, { left: library.x + library.w / 2 + "px", top: library.y + "px" });
    name.hidden = !named;
    layer.classList.toggle("is-low", !named);
    name.style.top = library.y + library.h + 10 + "px";
    layer.classList.toggle("is-column", one);
    boxes.under = one ? library.x + pile / 2 : narrow ? (graveyard.x + library.x + pile) / 2 : library.x + pile / 2;
    call(name.textContent);
    PlayScene.place(far);
    PlayMat.refit();
  }

  // The words under its library, in the middle of it as long as they end before the seam.
  function call(text) {
    if (name.textContent !== text) name.textContent = text;
    if (!boxes || name.hidden) return;
    const half = name.offsetWidth / 2,
      { far, seam, under } = boxes;
    name.style.left = Math.min(under, far.x + far.w - seam - 6 - half) - half + "px";
  }

  /* Its creatures. Each lies by itself, upright, in one row or two, as large as fits, and
   * none covers another: with more of them the cards get smaller, and below a size that
   * can still be told apart the tokens that are the same become one pile with a count.
   * They wait at the far edge of the mat; one that attacks comes to the near edge, and one
   * that is blocked stands there right above whoever stopped it, inside its own seam. */
  function row(now, ids, combat, blocks) {
    const places = new Map(),
      { lane, room } = boxes,
      attackers = combat?.attackers || [],
      gap = lane.w > 600 ? 8 : 6,
      // The step forward of those that attack. Two rows have less to spare.
      stepOf = (rows) => Math.max(6, Math.min(16, room.h * (rows > 1 ? 0.045 : 0.07))),
      least = lane.w > 600 ? 62 : 44,
      // Over each row there is room for what its cards carry, in heights of a card.
      rise = L.RISE * Math.max(0, ...ids.map((id) => hungFrom(now, id).length)),
      // Over the middle of those that stop it.
      pinOf = (id) => {
        const by = attackers.includes(id) ? (blocks[id] || []).map((each) => T.item(each)?.place?.x) : [],
          at = by.filter((x) => x != null);
        return at.length ? (Math.min(...at) + Math.max(...at)) / 2 : null;
      };
    if (!ids.length) return places;
    const alone = ids.map((id) => ({ ids: [id], attacks: attackers.includes(id), pin: pinOf(id) }));
    // Tokens that are the same in everything that shows, and that nobody stopped.
    function together() {
      const units = [],
        seen = new Map();
      for (const unit of alone) {
        const [id] = unit.ids,
          card = now.cards[id],
          key =
            unit.pin == null &&
            PlayGame.defOf(now, card).token &&
            !Object.keys(card.counters).length &&
            !hungFrom(now, id).length
              ? [
                  PlayGame.faceOf(now, card).name,
                  PlayHorde.strengthOf(now, card)?.join("/"),
                  unit.attacks,
                  !!PlayHorde.keptBy(now, id),
                  saidOf(now, card),
                ].join("|")
              : null;
        if (key != null && seen.has(key)) seen.get(key).ids.push(id);
        else {
          const one = { ...unit, ids: [id] };
          if (key != null) seen.set(key, one);
          units.push(one);
        }
      }
      return units;
    }
    // The widest card with which so many fit, and in how many rows.
    function fit(many) {
      let best = { w: 0, rows: 1 };
      for (const rows of [1, 2]) {
        const per = Math.ceil(many / rows),
          step = stepOf(rows),
          w = Math.min(
            lane.card,
            (lane.w - (per - 1) * gap) / per,
            (room.h - 4 - step - (rows - 1) * (step + 4)) / rows / L.TALL / (1 + rise),
          );
        if (w > best.w + 0.5) best = { w, rows };
      }
      return best;
    }
    // One row: those that are held to a place first, the others in what is left.
    function across(units, w, many) {
      const left = lane.x + w / 2,
        right = lane.x + lane.w - w / 2,
        pitch = w + gap,
        held = units.filter((unit) => unit.pin != null).sort((p, q) => p.pin - q.pin),
        free = units.filter((unit) => unit.pin == null),
        at = new Map();
      held.forEach((unit, i) => at.set(unit, Math.max(left + i * pitch, Math.min(right, unit.pin))));
      for (let i = 1; i < held.length; i++) at.set(held[i], Math.max(at.get(held[i]), at.get(held[i - 1]) + pitch));
      for (let i = held.length - 1; i >= 0; i--)
        at.set(held[i], Math.min(at.get(held[i]), i === held.length - 1 ? right : at.get(held[i + 1]) - pitch));
      if (held.length && at.get(held[0]) < left - 0.5) return null;
      const taken = held.map((unit) => at.get(unit));
      for (const from of [lane.x + (lane.w - (many * w + (many - 1) * gap)) / 2 + w / 2, left]) {
        let x = Math.max(left, from),
          ok = true;
        const tried = new Map();
        for (const unit of free) {
          for (let again = true; again;) {
            again = false;
            for (const pin of taken)
              if (Math.abs(pin - x) < pitch - 0.5) {
                x = pin + pitch;
                again = true;
              }
          }
          if (x > right + 0.5) {
            ok = false;
            break;
          }
          tried.set(unit, x);
          x += pitch;
        }
        if (ok) {
          for (const [unit, x] of tried) at.set(unit, x);
          return at;
        }
      }
      return null;
    }
    // The same row in even places, each one that is held in the place nearest to who holds
    // it. It answers only while it still stands over that one.
    function inPlaces(units, w, many) {
      const pitch = w + gap,
        held = units.filter((unit) => unit.pin != null).sort((p, q) => p.pin - q.pin),
        spare = lane.w - (many * w + (many - 1) * gap);
      let best = null;
      for (let slide = 0; slide <= 8; slide++) {
        const first = lane.x + w / 2 + (spare * slide) / 8,
          at = new Map();
        let last = -1,
          off = 0;
        held.forEach((unit, i) => {
          last = Math.max(last + 1, Math.min(many - held.length + i, Math.round((unit.pin - first) / pitch)));
          at.set(unit, last);
          off = Math.max(off, Math.abs(first + last * pitch - unit.pin));
        });
        if (!best || off < best.off - 0.5) best = { off, at, first };
      }
      if (best.off > w * 0.45) return null;
      const taken = new Set(best.at.values());
      let next = 0;
      for (const unit of units) {
        if (unit.pin != null) continue;
        while (taken.has(next)) next++;
        best.at.set(unit, next++);
      }
      return new Map([...best.at].map(([unit, place]) => [unit, best.first + place * pitch]));
    }
    let units = alone,
      { w, rows } = fit(units.length);
    if (w < least) {
      units = together();
      ({ w, rows } = fit(units.length));
    }
    let laid = null;
    for (let turn = 0; turn < 14 && !laid; turn++, w *= 0.93) {
      const per = Math.ceil(units.length / rows),
        lines = Array.from({ length: rows }, () => []);
      // Those that are held go to the row nearest to the person; the others fill from the far one.
      for (const unit of units) if (unit.pin != null) lines[rows - 1].push(unit);
      let line = 0,
        near = rows - 1;
      for (const unit of units) {
        if (unit.pin != null) continue;
        // In a fight, those that attack fill the near row first, so that no thread of the far
        // one points at a creature that stays.
        if (unit.attacks) {
          while (near > 0 && lines[near].length >= per) near--;
          lines[near].push(unit);
          continue;
        }
        while (line < rows - 1 && lines[line].length >= per) line++;
        lines[line].push(unit);
      }
      const done = lines.map((each) => {
        const many = Math.max(per, each.length);
        return across(each, w, many) || (each.length && inPlaces(each, w, many));
      });
      if (done.every(Boolean)) laid = { lines, done, w };
    }
    if (!laid) return places;
    const tall = laid.w * L.TALL,
      step = stepOf(rows),
      // None of them ever lies over a card of the person: the nearest top edge on that side is the limit.
      edge = now.seats[0].zones.battlefield.reduce((top, id) => {
        const place = T.item(id)?.place;
        if (!place) return top;
        return Math.min(top, place.y - (Math.abs(place.r || 0) % 180 === 90 ? place.w : place.w * L.TALL) / 2);
      }, Infinity),
      front = Math.min(room.y + room.h - 2 - tall / 2, edge - GAP - tall / 2),
      high = tall * (1 + rise),
      top = room.y + 2 + high - tall / 2,
      // Where the thread of one that attacks ends: on the person's mat, before their first row.
      reach = Math.min(boxes.mine.y, edge) - 4,
      // With two rows in a fight they lie at the two edges of the mat, so that a thread of the
      // far one, which is only its point, has its own room between them.
      split = rows > 1 && attackers.length > 0,
      free = front - top - high,
      long = PlayLinks.thick({ w: laid.w }) * 3.5,
      ahead = split ? between(0, free - long - 4, Math.min(step, free / 2)) : step;
    let order = 0;
    laid.lines.forEach((line, r) => {
      const rest = !split ? top + r * (high + step + 4) : r ? front - ahead : top;
      for (const unit of line) {
        const x = laid.done[r].get(unit),
          near = r === laid.lines.length - 1 && unit.pin != null,
          y = !unit.attacks ? rest : rows === 1 || near || (split && r) ? Math.max(rest, front) : rest + ahead,
          z = unit.pin != null ? 460 : unit.attacks ? 400 : 40,
          tip = !unit.attacks ? undefined : split && !r ? Math.min(y + tall / 2 + long + 6, front - tall / 2 - 2) : reach;
        unit.ids.forEach((id, i) => {
          const last = i === unit.ids.length - 1,
            back = Math.min(unit.ids.length - 1 - i, 3) * 2.5;
          places.set(id, {
            x: x + back,
            y,
            w: laid.w,
            r: 0,
            z: z + (order++ % 50),
            tip,
            ...(last ? unit.ids.length > 1 && { n: unit.ids.length } : { under: true }),
          });
        });
      }
    });
    return places;
  }

  const pileAt = (box, z = 60) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2, w: box.w, r: 0, z });
  function layOut(now) {
    const places = new Map();
    if (!boxes || !now.horde || !now.seats[SEAT]) return places;
    const all = now.seats[SEAT].zones,
      combat = now.horde.combat,
      blocks = pending || combat?.blocks || {},
      add = (id, zone, place) => places.set(id, { ...place, zone });
    for (const [id, place] of row(now, all.battlefield, combat, blocks)) {
      add(id, "battlefield", place);
      hungFrom(now, id).forEach((each, i) =>
        add(each, "battlefield", {
          ...place,
          x: place.x + place.w * 0.05 * (i + 1),
          y: place.y - place.w * L.TALL * L.RISE * (i + 1),
          z: place.z - 1 - i,
        }),
      );
    }
    all.library
      .slice(0, 2)
      .reverse()
      .forEach((id, i) => add(id, "library", pileAt(boxes.library, 60 + i)));
    all.graveyard.slice(-2).forEach((id, i) => add(id, "graveyard", pileAt(boxes.graveyard, 60 + i)));
    // What it took back waits beside its piles.
    all.hand.forEach((id, i) =>
      add(id, "hand", {
        ...pileAt(boxes.graveyard, 70 + i),
        x: boxes.graveyard.x - boxes.graveyard.w * (0.62 + i * 0.3),
        w: boxes.graveyard.w * 0.9,
      }),
    );
    all.stack.forEach((id, i) =>
      add(id, "stack", {
        x: boxes.whole.x + boxes.whole.w / 2 + i * 14,
        y: Math.max(boxes.far.y + 6 + (boxes.big * L.TALL) / 2, boxes.far.y + boxes.far.h),
        w: boxes.big,
        r: 0,
        z: 4000 + i,
      }),
    );
    return places;
  }

  /* ---- One card ---- */

  function create(id) {
    const el = make("button", "mz-card");
    el.type = "button";
    el.dataset.horde = id;
    el.tabIndex = -1;
    el.innerHTML =
      '<span class="play-turned"><span class="play-face"></span></span><span class="play-marks" aria-hidden="true"></span>';
    const item = {
      id,
      el,
      turn: el.firstChild,
      face: el.firstChild.firstChild,
      marks: el.lastChild,
      shows: null,
      place: null,
    };
    items.set(id, item);
    layer.append(el);
    return item;
  }
  function remove(item) {
    clearTimeout(item.arrives);
    if (items.get(item.id) === item) items.delete(item.id);
    item.el.remove();
  }
  function put(item, place, { time = 0, wait = 0, over = 0, curve = S } = {}) {
    const { style } = item.el,
      scale = place.w / BASE;
    clearTimeout(item.arrives);
    item.place = place;
    time = F.ms(time);
    wait = F.ms(wait);
    style.transition = time
      ? `translate ${time}ms ${curve} ${wait}ms, scale ${time}ms ${curve} ${wait}ms, rotate ${time}ms ${S} ${wait}ms`
      : "none";
    style.translate = `${(place.x - BASE / 2).toFixed(2)}px ${(place.y - HIGH / 2).toFixed(2)}px`;
    style.rotate = place.r ? place.r + "deg" : "0deg";
    style.scale = scale.toFixed(4);
    style.setProperty("--s", scale.toFixed(4));
    if (over && time) {
      style.zIndex = over;
      item.arrives = setTimeout(() => (style.zIndex = item.place.z), wait + time);
    } else style.zIndex = place.z;
  }
  function show(item, now, key, { flip = false, wait = 0 } = {}) {
    if (item.shows === key) return;
    const first = item.shows === null;
    item.shows = key;
    const change = () => {
      if (key === "back") {
        item.face.className = "play-face is-back";
        item.face.replaceChildren();
      } else {
        const card = now.cards[item.id] || item.card;
        item.face.className = "play-face";
        PlayImages.fill(item.face, PlayGame.defOf(now, card), card.side);
      }
    };
    item.flipping?.cancel();
    if (first || !flip || F.isCalm()) return change();
    const lean = (deg) => ({ transform: `perspective(900px) rotateY(${deg}deg)` }),
      away = item.turn.animate([lean(0), lean(90)], {
        duration: F.ms(TIME.half),
        delay: F.ms(wait),
        easing: E,
        fill: "forwards",
      });
    item.flipping = away;
    away.onfinish = () => {
      change();
      item.flipping = item.turn.animate([lean(-90), lean(0)], { duration: F.ms(TIME.half), easing: S });
      away.cancel();
    };
  }
  const chip = (className, text) => Object.assign(make("span", className), { textContent: text });
  // One that the attack tapped untaps before it could attack again, and is told as the others.
  // Any other that is tapped is said to be, for none of them lies on its side.
  const capital = (word) => word[0].toUpperCase() + word.slice(1),
    isStill = (now, card) =>
      card.tapped && !!(card.stay || card.counters.stun || !now.horde.tired?.includes(card.id)),
    saidOf = (now, card) => [...(isStill(now, card) ? [t("play.isTapped")] : []), ...PlayWords.said(card)];
  function mark(item, now, place) {
    const card = now.cards[item.id],
      list = [];
    if (place.zone === "battlefield") {
      const face = PlayGame.faceOf(now, card),
        strength = PlayHorde.strengthOf(now, card);
      // On a small card there is room for its size, which already counts them, and no more.
      for (const [kind, n] of place.w < 70 ? [] : Object.entries(card.counters)) {
        if (kind === "+1/+1") list.push(chip("play-chip", "+" + n));
        else if (kind === "-1/-1") list.push(chip("play-chip", "\u2212" + n));
        else list.push(PlayTable.counted(kind, n));
      }
      // A small card has room for one word, and the menu tells the other.
      if (isStill(now, card)) list.push(chip("play-chip is-said", capital(t("play.isTapped"))));
      if (card.note && place.w >= 70) list.push(chip("play-chip is-said", card.note));
      for (const word of place.under || place.w < 70 ? [] : PlayWords.brief(card)) list.push(chip("play-chip is-said", word));
      const signs = !place.under && PlayTable.signsOf(now, card, face);
      if (signs) list.push(signs);
      item.el.classList.toggle("is-out", !!card.out);
      if (strength && strength.join("/") !== [face.power, face.toughness].join("/"))
        list.push(chip("play-chip is-corner", strength.join("/")));
      if (place.n) list.push(chip("play-chip is-many", "\u00d7" + place.n));
      const kept = card.seat === SEAT && PlayGame.isCreature(now, card) && PlayHorde.keptBy(now, item.id);
      if (kept && !place.under) list.push(PlaySigns.make("kept", "play-sign play-sick mz-kept"));
      item.el.setAttribute(
        "aria-label",
        [face.name, strength?.join("/"), kept && t("horde.isKept"), ...saidOf(now, card)].filter(Boolean).join(", "),
      );
    } else if (place.zone !== "library") item.el.setAttribute("aria-label", PlayWords.nameOf(now, item.id));
    const text = list.map(PlayTable.keyOf).join("|");
    if (item.marked !== text) {
      item.marked = text;
      item.marks.replaceChildren(...PlayTable.shared(list));
    }
  }

  /* ---- All of them ---- */

  const zonesOf = (now) => {
    const map = new Map();
    for (const [zone, ids] of Object.entries(now.seats[SEAT]?.zones || {})) for (const id of ids) map.set(id, zone);
    for (const id of now.seats[SEAT]?.zones.battlefield || [])
      for (const each of hungFrom(now, id)) map.set(each, "battlefield");
    return map;
  };
  const faceOf = (now, id, zone) => {
    const card = now.cards[id];
    return zone === "library" || card.down ? "back" : `${card.def}/${card.side}`;
  };
  /* `from` is where what was made out of nothing leaves from, as a place; `gone` says
   * where the tokens that left were sent. */
  function draw(now, { still = false, from = null, gone = null } = {}) {
    if (!on || !boxes) return;
    const before = zones,
      soft = F.isCalm(),
      quiet = still || soft || !before.size;
    game = now;
    zones = zonesOf(now);
    const places = layOut(now),
      spot = (zone) => (boxes[zone] ? pileAt(boxes[zone]) : null);
    let nth = { reveal: 0, made: 0, mill: 0, advance: 0 };

    // What left the library for the graveyard without ever being one of the two on top.
    const milled = [];
    if (!quiet)
      for (const [id, zone] of zones)
        if (zone === "graveyard" && before.get(id) === "library" && !places.has(id) && milled.length < MILLED)
          milled.push(id);
    for (const item of [...items.values()]) {
      const { id } = item;
      if (places.has(id) || item.leaving) continue;
      const to = zones.get(id) || gone?.get(id),
        at = !quiet && to && spot(to === "exile" ? "graveyard" : to);
      if (!at) {
        // One that the person took is already on its way on their side.
        if (!quiet && !zones.has(id) && !T.item(id)) fade(item);
        else remove(item);
        continue;
      }
      // It goes where it was sent and is covered there, or is gone when it arrives.
      item.leaving = true;
      item.el.inert = true;
      const wait = to === "graveyard" && before.get(id) === "library" ? nth.mill++ * EACH.mill : 0;
      if (zones.has(id)) show(item, now, faceOf(now, id, to), { flip: true, wait });
      put(item, { ...at, z: 900 }, { time: TIME.move, wait, over: 900 });
      if (!zones.has(id) || to === "exile")
        item.el.animate([{ opacity: 1 }, { opacity: 0 }], { delay: F.ms(TIME.move - 60), duration: 160, fill: "both" });
      item.arrives = setTimeout(() => remove(item), F.ms(TIME.move + wait) + 110);
    }
    for (const id of milled) {
      const item = create(id),
        wait = nth.mill++ * EACH.mill;
      item.leaving = true;
      item.el.inert = true;
      put(item, { ...spot("library"), z: 900 - nth.mill });
      show(item, now, "back");
      void item.el.offsetWidth;
      show(item, now, faceOf(now, id, "graveyard"), { flip: true, wait });
      put(item, { ...spot("graveyard"), z: 900 }, { time: TIME.mill, wait, over: 900 + nth.mill });
      item.arrives = setTimeout(() => remove(item), F.ms(TIME.mill + wait) + 60);
    }

    const fresh = [];
    for (const [id, place] of places) {
      let item = items.get(id);
      if (item?.leaving) (remove(item), (item = null));
      const old = before.get(id),
        isNew = !item;
      if (isNew) {
        item = create(id);
        const start =
          !quiet &&
          (old && boxes[old]
            ? spot(old)
            : old
              ? null
              : T.leftFrom(id) || (now.cards[id].seat === SEAT && (from || spot("library"))));
        if (start) {
          put(item, { ...start, w: Math.min(start.w, place.w) });
          show(item, now, old === "library" ? "back" : faceOf(now, id, place.zone));
          item.travels = true;
          fresh.push(item);
        }
      }
      item.card = now.cards[id];
      item.el.dataset.in = place.zone;
      const moved = !quiet && (item.travels || (!isNew && old !== place.zone)),
        kind = !moved
          ? null
          : old === "library" && place.zone === "battlefield"
            ? "reveal"
            : !old
              ? "made"
              : place.zone === "stack"
                ? "big"
                : "move";
      const wait = kind === "reveal" ? nth.reveal++ * EACH.reveal : kind === "made" ? nth.made++ * EACH.made : 0;
      item.wait = wait;
      item.kind = kind;
    }
    if (fresh.length) void layer.offsetWidth;
    const calmed = [];
    for (const [id, place] of places) {
      const item = items.get(id),
        old = item.place,
        { kind, wait } = item;
      show(item, now, faceOf(now, id, place.zone), { flip: !!kind, wait: wait + 20 });
      mark(item, now, place);
      if (kind) put(item, place, { time: TIME[kind], wait, over: 950 + (place.zone === "stack" ? 3100 : 0) });
      else if (quiet || !old) {
        if (soft && !still && before.size && (!old || Math.hypot(old.x - place.x, old.y - place.y) > 2))
          calmed.push(item);
        put(item, place);
      } else if (!same(old, place)) {
        // Coming forward to attack, one after the other; anything else, together.
        const forward = place.z >= 400 && old.z < 400;
        put(item, place, {
          time: forward ? TIME.advance : TIME.shift,
          wait: forward ? Math.min(nth.advance++ * EACH.advance, 240) : 0,
          over: forward ? place.z : Math.max(old.z, place.z),
        });
      }
      delete item.travels;
    }
    for (const item of calmed) item.el.animate([{ opacity: 0 }, { opacity: 1 }], TIME.fade);
    numbers(now);
    rove();
    return places;
  }
  const same = (a, b) => a.x === b.x && a.y === b.y && a.w === b.w && a.r === b.r && a.z === b.z && a.tip === b.tip;
  function fade(item) {
    item.leaving = true;
    item.el.inert = true;
    item.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: TIME.fade, fill: "both" });
    item.arrives = setTimeout(() => remove(item), TIME.fade);
  }

  // What is written on the piles. `ahead` is the size the library would be left with.
  let ahead = null;
  function numbers(now = game) {
    if (!now?.horde || !on) return;
    const { counters } = now.seats[SEAT];
    PlayMarks.show(marks, counters);
    marks.hidden = !marks.childElementCount;
    marks.setAttribute("aria-label", [t("horde.name"), ...PlayMarks.said(counters)].join(", "));
    const { library, graveyard } = now.seats[SEAT].zones,
      count = spots.library.firstChild,
      text = ahead == null ? String(library.length) : `${library.length}\u2009\u2192\u2009${Math.max(0, ahead)}`;
    if (count.textContent !== text) count.textContent = text;
    count.classList.toggle("is-ahead", ahead != null);
    spots.library.classList.toggle("is-empty", !library.length);
    spots.graveyard.classList.toggle("is-empty", !graveyard.length);
    spots.graveyard.firstChild.textContent = graveyard.length || "";
    spots.library.setAttribute("aria-label", `${t("horde.name")}, ${PlayWords.zone("library")}, ${library.length}`);
    spots.graveyard.setAttribute(
      "aria-label",
      `${t("horde.name")}, ${PlayWords.zone("graveyard")}, ${graveyard.length}`,
    );
  }
  // One card of its line is reached with Tab, and the arrows do the rest.
  function rove() {
    let first = null;
    for (const item of line()) {
      item.el.tabIndex = -1;
      first ||= item;
    }
    if (first) first.el.tabIndex = 0;
  }
  const line = () =>
    [...items.values()]
      .filter((item) => !item.leaving && item.place?.zone === "battlefield")
      .sort((a, b) => a.place.x - b.place.x);

  function clear() {
    for (const item of [...items.values()]) remove(item);
    zones = new Map();
    pending = ahead = null;
  }

  return {
    TIME,
    S,
    E,
    arrange,
    draw,
    layOut,
    clear,
    numbers,
    items,
    spots,
    marks,
    name,
    call,
    layer,
    line,
    item: (id) => items.get(id),
    boxes: () => boxes,
    isOn: () => on,
    // Blocks being made show at once, before the game knows of them.
    preview(blocks) {
      pending = blocks;
      if (game) draw(game);
    },
    foresee(n) {
      ahead = n;
      numbers();
    },
  };
})();
