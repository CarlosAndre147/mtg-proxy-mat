/* The cards on the screen. Every card that can be seen is a child of the same stage, at
 * the place layout.js gives it, so going from one zone to another is only another place
 * for the same element: it travels, and whoever acts again on the way sends it on from
 * where it is. Only `translate`, `rotate`, `scale` and opacity move. */
window.PlayTable = (() => {
  const L = PlayLayout,
    BASE = 200, // the width a card is drawn at (play-cards.css)
    HIGH = BASE * L.TALL,
    S = "cubic-bezier(0.3, 0.7, 0.2, 1)",
    E = "cubic-bezier(0.2, 0, 0.1, 1)";
  // How long each movement takes, in ms (the table of them is in the notes of the design).
  const TIME = { draw: 300, move: 280, shift: 220, land: 190, raise: 140, turn: 150, half: 110, fade: 140 },
    FALL = "cubic-bezier(0.45, 0, 0.8, 0.7)", // down to the table: it ends where it lands
    EACH = 55, // from one card to the next
    TOGETHER = 330, // the last one leaves at most this long after the first
    CROWD = 14; // more than these do not travel one by one
  const PILES = ["library", "graveyard", "exile"],
    FIRST = ["command", "sideboard"]; // one of them has the first place, as the game says

  const root = document.getElementById("play-mat"),
    stage = root.querySelector(".play-stage"),
    part = (zone) => root.querySelector(`[data-zone="${zone}"]`),
    trayKey = root.querySelector("#play-tray-open"),
    calm = matchMedia("(prefers-reduced-motion: reduce)"),
    wide = matchMedia("(min-width: 1000px) and (min-height: 501px)"),
    lying = matchMedia("(max-height: 500px)"),
    narrow = matchMedia("(max-width: 760px) and (min-height: 501px)");
  const items = new Map(); // id -> what is on the screen for that card
  let left = new Map(), // where the cards that the last drawing took off the table were
    zones = new Map(), // id -> the zone it was in
    boxes = null,
    laid = null, // the battlefield as it was last placed
    size = null,
    game = null,
    raised = null,
    open = false, // the hand laid out to be read, on a phone
    tray = false, // the piles laid out there, that otherwise wait under one another
    inset = 0, // what a panel takes from the right of the battlefield
    marked = new Set(), // cards set apart in the opening
    view = { k: 1, x: 0, y: 0 };

  /* ---- The places ---- */

  const shape = () => (lying.matches ? "lying" : wide.matches ? "wide" : "upright");
  const boxOf = (el) => {
    const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect();
    return { x, y, w, h };
  };
  const between = (low, value, high) => Math.max(low, Math.min(value, high));
  // On a phone the piles are out of the way until they are asked for: one small pile by the
  // hand stands for all of them, and what goes to any of them goes there.
  const tucked = () => narrow.matches && !tray;
  function measurePlaces() {
    const all = [...PILES, ...FIRST],
      one = tucked() && boxOf(trayKey.querySelector("i"));
    for (const zone of all) boxes[zone] = one ? { ...one } : boxOf(part(zone).querySelector(".play-spot"));
    // The commander shows at its side that there is more under the library.
    if (one) for (const zone of FIRST) boxes[zone].x += 6;
    // The whole of each place, with its name, takes a card that is dropped.
    boxes.drops = one ? [] : all.map((zone) => [zone, boxOf(part(zone))]).filter(([, box]) => box.w);
  }
  // The size the style gives a pile, taken to the nearest one in whole pixels.
  function measurePile() {
    root.style.removeProperty("--pile");
    const pile = part("library").querySelector(".play-spot").getBoundingClientRect().width;
    if (pile) root.style.setProperty("--pile", L.snug(pile) + "px");
  }
  function measure() {
    measurePile();
    const how = shape(),
      { width: W, height: H } = root.getBoundingClientRect(),
      field = boxOf(part("battlefield")),
      hand = boxOf(part("hand")),
      touch = how !== "wide" || matchMedia("(pointer: coarse)").matches;
    if (inset) field.w = Math.max(200, W - inset - field.x - 16);
    boxes = { how, W, H, touch };
    root.style.setProperty("--field-right", W - field.x - field.w + "px");
    root.style.setProperty("--field-bottom", H - field.y - field.h + "px");
    // The mana that is counted has its own column at the right of the cards.
    if (root.matches(".has-pool")) field.w -= how === "wide" ? 78 : 62;
    Object.assign(field, {
      lanes: Number(root.dataset.lanes) || (how === "lying" ? 2 : 3),
      card: how === "wide" ? between(120, H * 0.17, 240) : how === "lying" ? 116 : between(100, W * 0.27, 190),
      least: how === "wide" ? 54 : 40,
    });
    boxes.field = field;
    const card = narrow.matches ? 96 : hand.h * (how === "wide" ? 0.94 : how === "lying" ? 1.5 : 1.12),
      read =
        how === "wide" ? L.snug(between(270, H * 0.4, 480)) : how === "lying" ? (H * 0.74) / L.TALL : Math.min(W * 0.56, 300);
    boxes.hand = {
      ...hand,
      card,
      read,
      // How far over the hand the mouse goes on reading it. The card is taller than that, and
      // what is behind the rest of it can still be reached.
      hold: how === "wide" ? H * 0.3 : read * L.TALL,
      left: 8,
      right: W - 8,
      // Over the finger, or resting on the edge of the window.
      bottom: touch ? hand.y + (how === "lying" ? 24 : 14) : H - 10,
    };
    measurePlaces();
    // Inside the seam of the cloth, with room to breathe.
    const cloth = root.querySelector(".play-cloth"),
      off = parseFloat(getComputedStyle(cloth).borderTopWidth) + (how === "wide" ? 10 : 7),
      mat = boxOf(cloth);
    // Spells on the stack are read, so they are large, to the right of the battlefield.
    // On a phone they are over the strip that resolves them (suggest.js).
    const room = field.h - (how === "upright" && W <= 760 ? 132 : 0),
      tall = Math.min(room * 0.72, field.h * 0.62, how === "wide" ? 400 : 330),
      stack = Math.min(tall / L.TALL, field.w * 0.46);
    boxes.stack = { x: field.x, y: field.y, w: field.w - (how === "wide" ? 24 : 6), h: room, card: stack };
    boxes.spread = {
      x: mat.x + off,
      y: mat.y + off,
      w: Math.min(mat.w - off * 2, field.w + 2 * (field.x - mat.x - off)),
      h: mat.h - off * 2,
      most: how === "wide" ? 330 : 260,
    };
    boxes.open = {
      ...boxes.spread,
      y: field.y + 8,
      w: field.w - (how === "lying" ? 44 : 0),
      h: hand.y + hand.h - field.y - (how === "lying" ? 16 : 74),
      most: 240,
    };
  }

  function firstPlace(now) {
    const { command, sideboard } = now.seats[0].zones,
      led = command.length || Object.values(now.cards).some((card) => card.commander),
      friends = sideboard.filter((id) => now.cards[id].companion),
      others = led ? [] : sideboard.filter((id) => !now.cards[id].companion);
    return {
      first: led || !sideboard.length ? "command" : "sideboard",
      ids: [...command, ...friends, ...others.slice(-1)],
      others: others.length,
    };
  }

  // Where every card of a game goes.
  function layOut(now, { keep = false } = {}) {
    const all = now.seats[0].zones,
      places = new Map(),
      add = (zone, map) => map.forEach((place, id) => places.set(id, { ...place, zone }));
    const field = L.placeField(now, boxes.field, { was: size });
    if (keep) {
      laid = field;
      size = field.size.i;
    }
    if (view.k !== 1)
      for (const place of field.places.values()) {
        place.x = boxes.field.x + (place.x - boxes.field.x) * view.k + view.x;
        place.y = boxes.field.y + (place.y - boxes.field.y) * view.k + view.y;
        place.w *= view.k;
      }
    add("battlefield", field.places);
    // What may be played from there is on top of the others.
    const isNext = (id) => !!now.cards[id].plays,
      upTo = (ids) => (ids.some(isNext) ? [...ids.filter((id) => !isNext(id)), ...ids.filter(isNext)] : ids);
    for (const zone of PILES) add(zone, L.placePile(zone, upTo(all[zone]), boxes[zone]));
    // The companion is beside the commander, or beside the sideboard of a deck without one.
    const { first, ids } = firstPlace(now),
      row = L.placeRow(ids, boxes[first]);
    for (const [id, place] of row)
      places.set(id, { ...place, zone: all.command.includes(id) ? "command" : "sideboard" });
    if (tucked())
      for (const place of places.values())
        if (place.zone !== "library" && place.zone !== "battlefield") place.z -= place.zone === "command" ? 10 : 20;
    add("stack", L.placeStack(all.stack, boxes.stack));
    if (now.step === "opening") add("hand", L.placeSpread(all.hand, boxes.spread));
    else if (open) add("hand", L.placeSpread(all.hand, boxes.open));
    else add("hand", L.placeHand(all.hand, boxes.hand, raised).places);
    return places;
  }

  /* ---- One card ---- */

  function make(id) {
    const el = document.createElement("div");
    el.className = "play-card";
    el.dataset.card = id;
    el.tabIndex = -1;
    el.setAttribute("role", "button");
    el.innerHTML =
      '<div class="play-turned"><div class="play-face"></div></div><div class="play-marks" aria-hidden="true"></div>';
    const item = {
      id,
      el,
      turn: el.firstChild,
      face: el.firstChild.firstChild,
      marks: el.lastChild,
      shows: null,
      place: null,
      arrives: 0,
    };
    items.set(id, item);
    stage.append(el);
    return item;
  }
  function remove(item) {
    item.held = false;
    clearTimeout(item.hides);
    clearTimeout(item.arrives);
    later.delete(item);
    items.delete(item.id);
    item.el.remove();
  }
  // Sends a card to its place. Without time it is just there.
  // `lands` is one let go of, that comes down where it is left; `flies` one that crosses
  // the table over the others.
  function put(item, place, how = {}) {
    item.place = place;
    clearTimeout(item.arrives);
    later.delete(item);
    if (how.time && !item.fresh) {
      if (!sent++) nextFrame();
      if (sent > AT_ONCE) return void later.set(item, how);
    }
    send(item, how);
  }
  // On a full table everything may move at once. The browser takes these many in a frame
  // without missing it, and the rest leave in the ones after, some hundredths later.
  const AT_ONCE = 32,
    later = new Map(); // item -> how it goes, for those that wait
  let sent = 0;
  const nextFrame = () =>
    requestAnimationFrame(() =>
      setTimeout(() => {
        sent = 0;
        for (const [item, how] of later) {
          if (sent === AT_ONCE) break;
          sent++;
          later.delete(item);
          send(item, how);
        }
        if (sent) nextFrame();
      }),
    );
  function send(item, { time = 0, wait = 0, over = 0, curve = S, lands = false, flies = false }) {
    const { el, place } = item,
      { style } = el,
      scale = place.w / BASE;
    if (item.air) (el.classList.remove(item.air), (item.air = null));
    if (time && (lands || flies)) {
      style.setProperty("--air", time + "ms");
      style.setProperty("--wait", wait + "ms");
      el.classList.add((item.air = lands ? "is-landing" : "is-flying"));
    }
    const turning = Math.min(time, TIME.turn);
    style.transition = time
      ? `translate ${time}ms ${curve} ${wait}ms, scale ${time}ms ${lands ? FALL : curve} ${wait}ms, rotate ${turning}ms ${S} ${wait}ms, transform ${turning}ms ${S}`
      : "none";
    style.translate = `${(place.x - BASE / 2).toFixed(2)}px ${(place.y - HIGH / 2).toFixed(2)}px`;
    style.rotate = place.r ? place.r + "deg" : "0deg";
    style.scale = scale.toFixed(4);
    if (item.scale !== scale) style.setProperty("--s", (item.scale = scale).toFixed(4));
    if (item.leans) style.transform = lean(0, 0);
    if ((over && time) || item.air || item.leans) {
      style.zIndex = (time && over) || place.z;
      item.arrives = setTimeout(() => arrived(item), wait + time);
    } else style.zIndex = place.z;
  }

  function arrived(item) {
    const { el } = item;
    el.style.zIndex = item.place.z;
    if (item.air) (el.classList.remove(item.air), (item.air = null));
    if (item.leans) ((el.style.transform = ""), (item.leans = false));
  }
  const lean = (x, y) => `perspective(700px) rotateX(${x.toFixed(2)}deg) rotateY(${y.toFixed(2)}deg)`;

  /* ---- What a card shows ---- */

  const faceKey = (now, card, zone) => {
    const { library } = now.seats[0].zones;
    if (card.down || (zone === "library" && !(now.seats[0].topOpen && library[0] === card.id))) return "back";
    if (zone === "sideboard" && !card.companion) return "back";
    return `${card.copy || card.def}/${card.side}`;
  };
  function show(item, now, zone, { flip = 0, wait = 0 } = {}) {
    const card = now.cards[item.id],
      key = faceKey(now, card, zone);
    if (item.shows === key) return;
    const first = item.shows === null;
    item.shows = key;
    const change = () => {
      if (key === "back") {
        Slots.end(item.face);
        item.face.className = "play-face is-back";
        item.face.replaceChildren();
      } else {
        item.face.className = "play-face";
        PlayImages.fill(item.face, PlayGame.defOf(now, card), card.side);
      }
    };
    item.flipping?.cancel();
    if (first || !flip || calm.matches) return change();
    const lean = (deg) => ({ transform: `perspective(900px) rotateY(${deg}deg)` });
    const away = item.turn.animate([lean(0), lean(90)], {
      duration: TIME.half,
      delay: wait,
      easing: E,
      fill: "forwards",
    });
    item.flipping = away;
    away.onfinish = () => {
      change();
      item.flipping = item.turn.animate([lean(-90), lean(0)], { duration: TIME.half, easing: S });
      away.cancel();
    };
  }

  const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII"];
  const chip = (className, text) => {
    const el = document.createElement("span");
    el.className = className;
    el.textContent = text;
    return el;
  };
  // A counter that has a sign goes by it, and the others by their name.
  const counted = (kind, n) => {
    // Two of +1/+0 are a +2/+0.
    if (PlayWords.isSize(kind))
      return chip("play-chip", PlayWords.counter(kind.replace(/\d+/g, (each) => each * n)));
    const sign = PlaySigns.make(kind),
      el = chip("play-chip", sign ? n : `${PlayWords.counter(kind)} ${n}`);
    if (sign) el.prepend(sign);
    return el;
  };
  // What it has besides what is printed: given by hand, by another card or by an equipment.
  function signsOf(now, card, face) {
    const own = new Set([...((!card.down && face.words?.own) || []), ...Object.keys(card.counters)]),
      given = [...PlayKeywords.on(now, card.id, PlayGame)].filter((word) => word in (card.gains || {}) || !own.has(word)),
      signs = [...given, (card.stay || card.frozen) && "stay", card.out && "out"]
        .filter(Boolean)
        .map((word) => PlaySigns.make(word))
        .filter(Boolean);
    if (!signs.length) return null;
    const row = chip("play-signs", "");
    row.append(...signs);
    return row;
  }
  // The ones with a corner of their own stay there. The rest share the picture of the card, with
  // the counters over it and the signs at its foot.
  function shared(list) {
    const free = list.filter((el) => !/is-corner|is-many|play-sick|play-todo/.test(el.className));
    if (!free.length) return list;
    const over = chip("play-over", ""),
      counts = chip("play-counts", "");
    counts.append(...free.filter((el) => el.className !== "play-signs"));
    over.append(counts, ...free.filter((el) => el.className === "play-signs"));
    return [over, ...list.filter((el) => !free.includes(el))];
  }
  const keyOf = (el) =>
    el.className + el.textContent + [...el.querySelectorAll("[data-sign]")].map(({ dataset }) => dataset.sign).join();
  // A number that has just changed is felt. The next click never waits for it.
  function beat(el, from = 1.32) {
    if (!calm.matches) el.animate([{ scale: from }, { scale: 1 }], { duration: 170, easing: S });
  }
  // Only what differs from the print is written over it.
  function mark(item, now, zone, place) {
    const card = now.cards[item.id],
      list = [];
    if (zone === "battlefield") {
      const face = PlayGame.faceOf(now, card),
        strength = PlayGame.strengthOf(now, card),
        printed = [face.power, face.toughness].join("/");
      const own = { loyalty: 1, defense: 1 };
      for (const [kind, n] of Object.entries(card.counters)) {
        if (own[kind]) {
          if (String(n) !== face[kind]) list.push(chip("play-chip is-corner", n));
        } else if (kind === "+1/+1") list.push(chip("play-chip", "+" + n));
        else if (kind === "-1/-1") list.push(chip("play-chip", "\u2212" + n));
        else if (kind === "lore") list.push(chip("play-chip", ROMAN[n] || n));
        else list.push(counted(kind, n));
      }
      // A copy has nothing printed that tells it from what it copies.
      if (card.token && !PlayGame.defOf(now, card).token) list.push(chip("play-chip is-said", t("play.isToken")));
      else if (card.copy) list.push(chip("play-chip is-said", t("play.isCopy")));
      if (card.note) list.push(chip("play-chip is-said", card.note));
      for (const word of place.under ? [] : PlayWords.brief(card)) list.push(chip("play-chip is-said", word));
      const signs = !place.under && signsOf(now, card, face);
      if (signs) list.push(signs);
      if (strength && strength.join("/") !== printed) list.push(chip("play-chip is-corner", strength.join("/")));
      if (place.n) list.push(chip("play-chip is-many", "\u00d7" + place.n));
      // One that is tapped can do nothing already.
      if (!card.tapped && !place.under && PlayGame.sick(now, item.id)) list.push(PlaySigns.make("sick", "play-sign play-sick"));
      if (PlaySuggest.waiting(item.id).length) list.push(PlaySigns.make("todo", "play-sign play-todo"));
    }
    if (card.plays) list.push(chip("play-chip is-said", t("play.canPlay")));
    if (zone === "command" && now.seats[0].tax[item.id])
      list.push(chip("play-chip is-many", "+" + now.seats[0].tax[item.id] * 2));
    // The card lies on its side and what is written over it does not.
    const turned = zone === "battlefield" && Math.abs(place.r) === 90;
    if (list.length && item.turned !== turned) {
      if (item.turned !== undefined && !calm.matches)
        item.marks.animate([{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 1 }], TIME.turn + 90);
      item.marks.classList.toggle("is-turned", (item.turned = turned));
    }
    item.el.classList.toggle("is-out", zone === "battlefield" && !!card.out);
    const text = list.map(keyOf).join("|");
    if (item.marked !== text) {
      const old = new Set(item.marked && [...item.marks.querySelectorAll(".play-chip, .play-signs, .play-sick, .play-todo")].map(keyOf)),
        here = item.marked !== undefined && item.el.dataset.in === zone;
      item.marked = text;
      item.marks.replaceChildren(...shared(list));
      if (here) for (const el of list) if (!old.has(keyOf(el))) beat(el);
    }
    const label = PlayWords.card(now, item.id, zone);
    if (item.label !== label) item.el.setAttribute("aria-label", (item.label = label));
  }

  /* ---- All of them ---- */

  const zonesOf = (now) => {
    const map = new Map();
    for (const [zone, ids] of Object.entries(now.seats[0].zones)) for (const id of ids) map.set(id, zone);
    return map;
  };
  const pileOf = (zone) => {
    const box = boxes[zone] || boxes.library;
    return { x: box.x + box.w / 2, y: box.y + box.h / 2, w: box.w, r: 0, z: L.OVER.piles };
  };
  // Where a card that was not on the screen comes from.
  function origin(id, from, by) {
    if (by) return by;
    if (from && boxes[from] && PILES.includes(from)) return pileOf(from);
    if (from === "hand") return { ...pileOf("library"), x: boxes.hand.x + boxes.hand.w / 2, y: boxes.H + 200 };
    return null;
  }

  /* Draws a game. `still` puts everything in place at once; `from` says where the cards
   * that were not on the screen leave from. */
  const defsOf = (now, ids) => ids.map((id) => now.defs[now.cards[id].def]);
  const askForHand = (now) => PlayImages.first(defsOf(now, now.seats[0].zones.hand));
  function draw(now, { still = false, from = null, gone = null } = {}) {
    if (!boxes) measure();
    const before = zones,
      soft = calm.matches;
    if (raised && !now.seats[0].zones.hand.includes(raised)) raised = null;
    game = now;
    left = new Map();
    zones = zonesOf(now);
    askForHand(now);
    const places = layOut(now, { keep: true }),
      still_ = still || soft,
      movers = [],
      leavers = [],
      turners = [];

    for (const [id, zone] of zones) {
      const old = before.get(id);
      if (old === zone && places.has(id)) {
        const item = items.get(id);
        if (item && item.place.r !== places.get(id).r) turners.push(id);
      }
      if (old === zone) continue;
      if (places.has(id)) movers.push(id);
      // One that went to hang from a card of the other side is drawn there.
      else if (!still_ && old && zone !== "battlefield" && movers.length + leavers.length < CROWD) leavers.push(id);
    }
    // The cards of the hand leave in the order they were drawn, the others as they come.
    const order = { hand: now.seats[0].zones.hand };
    movers.sort((a, b) => (order.hand.indexOf(a) + 1 || 1e6) - (order.hand.indexOf(b) + 1 || 1e6));
    const waits = new Map(),
      each = Math.min(EACH, TOGETHER / Math.max(1, movers.length - 1));
    movers.forEach((id, i) => waits.set(id, Math.round(i * each)));

    // Those that were not here start from where they were.
    const fresh = [];
    for (const id of [...places.keys(), ...leavers]) {
      if (items.has(id)) continue;
      const zone = zones.get(id),
        item = make(id),
        start =
          !still_ && before.size && origin(id, before.get(id), from?.get?.(id) || (before.get(id) ? null : from?.all));
      fresh.push(item);
      item.fresh = true;
      if (start) {
        put(item, start);
        if (PILES.includes(before.get(id)))
          show(
            item,
            { ...now, cards: { ...now.cards, [id]: { ...now.cards[id], down: before.get(id) === "library" } } },
            "exile",
          );
        item.travels = true;
      }
    }
    if (fresh.some((item) => item.travels)) void stage.offsetWidth;

    // A token that is gone goes where it was sent and fades there; a card that is no
    // longer one of the two on top is covered by them.
    for (const item of [...items.values()]) {
      const { id } = item;
      if (places.has(id) || leavers.includes(id)) continue;
      const to = !zones.has(id) && gone?.get(id);
      if (!to || still_) (left.set(id, item.place), remove(item));
      else if (!item.leaving) {
        item.leaving = true;
        item.el.inert = true;
        put(
          item,
          { ...(to === "hand" ? { ...pileOf("library"), x: boxes.hand.x + boxes.hand.w / 2 } : pileOf(to)), z: 5000 },
          { time: TIME.move, over: 5000 },
        );
        item.el.animate([{ opacity: 1 }, { opacity: 0 }], { delay: TIME.move - 60, duration: 160, fill: "both" });
        item.arrives = setTimeout(() => remove(item), TIME.move + 100);
      }
    }
    leavers.forEach((id, i) => {
      const item = items.get(id),
        zone = zones.get(id),
        wait = Math.min(i * EACH, TOGETHER);
      show(item, now, zone === "library" ? "library" : zone, { flip: 1, wait });
      put(item, pileOf(zone), { time: TIME.move, wait, over: 4900 - i });
      item.arrives = setTimeout(() => {
        // It is under the others by now, unless something brought it back.
        if (items.get(id) === item && !layOut(game).has(id)) remove(item);
      }, TIME.move + wait);
    });

    const calmMoves = [];
    for (const [id, place] of places) {
      const item = items.get(id),
        old = item.place,
        fromZone = before.get(id),
        moved = fromZone !== place.zone && !still_ && (item.travels || !item.fresh);
      const wait = moved ? waits.get(id) || 0 : 0;
      const seen = moved && (fromZone === "library" || place.zone === "library" || item.shows === "back");
      show(item, now, place.zone, { flip: !still_ && !item.fresh ? 1 : seen ? 1 : 0, wait: moved ? wait + 20 : 0 });
      item.el.classList.toggle("is-set-aside", marked.has(id));
      mark(item, now, place.zone, place);
      if (item.el.dataset.in !== place.zone) item.el.dataset.in = place.zone;
      // The one in the hand of the person stays where the pointer has it.
      if (item.held) continue;
      if (still_ || (item.fresh && !item.travels)) {
        if (soft && !still && (item.fresh || (old && Math.hypot(old.x - place.x, old.y - place.y) > 2)))
          calmMoves.push(item);
        put(item, place);
      } else if (moved) {
        const library = fromZone === "library";
        put(item, place, {
          time: library ? TIME.draw : TIME.move,
          wait,
          // From the library the first to leave is the one on top.
          over: 5000 + (library ? movers.length - movers.indexOf(id) : movers.indexOf(id)),
          ...(item.dropped ? fall(old, place) : { flies: movers.length <= CROWD }),
        });
      } else if (!same(old, place)) {
        const at = turners.length > 1 ? turners.indexOf(id) : -1;
        put(item, place, {
          time: TIME.shift,
          ...(item.dropped && { over: 5400, ...fall(old, place) }),
          wait: at > 0 ? Math.round((at * 120) / turners.length) : 0,
        });
      }
      delete item.fresh;
      delete item.travels;
      delete item.dropped;
    }
    for (const item of calmMoves) item.el.animate([{ opacity: 0 }, { opacity: 1 }], TIME.fade);
    PlayImages.ahead(defsOf(now, now.seats[0].zones.library.slice(0, 8)));
    return { movers };
  }
  // Let go of, a card goes down as it goes to its place: the further, the longer.
  const fall = (from, to) => ({
    lands: true,
    wait: 0,
    time: TIME.land + Math.min(90, Math.hypot(from.x - to.x, from.y - to.y) * 0.12),
  });
  const same = (a, b) => a && a.x === b.x && a.y === b.y && a.w === b.w && a.r === b.r && a.z === b.z;

  // Only the cards of the hand, when one of them is raised.
  function raise(id) {
    if (id === raised || !game || open || game.step === "opening") return;
    raised = id;
    const { hand } = game.seats[0].zones;
    if (id) PlayImages.sharpen(items.get(id)?.face, PlayGame.defOf(game, game.cards[id]), game.cards[id].side, boxes.hand.read);
    for (const [each, place] of L.placeHand(hand, boxes.hand, raised).places) {
      const item = items.get(each);
      if (!item || item.held || same(item.place, place)) continue;
      put(item, { ...place, zone: "hand" }, { time: calm.matches ? 0 : TIME.raise });
    }
  }

  /* ---- Gestures of their own ---- */

  // Two halves of the pile leave to the sides and come back through each other.
  function shuffle() {
    const { library } = game.seats[0].zones;
    if (library.length < 2) return Promise.resolve();
    const pair = library
      .slice(0, 2)
      .map((id) => items.get(id)?.el)
      .filter(Boolean);
    if (calm.matches) {
      for (const el of pair) el.animate([{ opacity: 0.4 }, { opacity: 1 }], TIME.fade);
      return Promise.resolve();
    }
    const runs = pair.map((el, i) => {
      const side = i ? 58 : -58,
        turn = i ? 5 : -5,
        at = (x, r) => ({ transform: `translateX(${x}%) rotate(${r}deg)` });
      return el.animate(
        [
          at(0, 0),
          { ...at(side, turn), offset: 0.28 },
          { ...at(-side * 0.24, 0), offset: 0.62 },
          { ...at(side * 0.2, 0), offset: 0.8 },
          at(0, 0),
        ],
        {
          duration: 360,
          easing: E,
        },
      );
    });
    return Promise.allSettled(runs.map((run) => run.finished));
  }
  // The hand goes back to the library before another one comes.
  function gather(from = ["hand"]) {
    if (calm.matches) return Promise.resolve();
    const list = [...items.values()].filter((item) => from.includes(zones.get(item.id)));
    const each = Math.min(12, 100 / Math.max(1, list.length));
    list.forEach((item, i) => {
      const card = game.cards[item.id];
      show(item, { ...game, cards: { ...game.cards, [item.id]: { ...card, down: true } } }, "hand", {
        flip: 1,
        wait: i * each,
      });
      put(item, { ...pileOf("library"), z: 1190 }, { time: 220, wait: i * each, over: 5000 + i });
    });
    zones = new Map([...zones].map(([id, zone]) => [id, from.includes(zone) ? "library" : zone]));
    return new Promise((resolve) => setTimeout(resolve, 230 + list.length * each));
  }

  /* ---- Holding a card ---- */

  // `others` go along, gathered under it.
  function hold(id, place, others = []) {
    const item = items.get(id);
    if (!item) return null;
    lift(item, 9000);
    if (place) follow(id, place, true);
    group = others.map((each) => items.get(each)).filter(Boolean);
    group.forEach((each, i) => {
      lift(each, 8999 - i);
      const k = Math.min(i + 1, SEEN),
        { style } = each.el;
      // The further under, the later it follows.
      style.transition = calm.matches
        ? "none"
        : `translate ${70 + k * 22}ms ease-out, scale 140ms ${S}, rotate 140ms ${S}`;
      style.scale = (each.scale = place.w / BASE).toFixed(4);
      style.setProperty("--s", each.scale.toFixed(4));
      style.rotate = (place.r || 0) + (i % 2 ? -1 : 1) * k * 0.9 + "deg";
      if (i >= SEEN) each.hides = setTimeout(() => (style.visibility = "hidden"), 200);
    });
    if (group.length) {
      item.many = chip("play-chip is-held-many", group.length + 1);
      item.el.append(item.many);
      trail(place, group);
    }
    if (!calm.matches) carry(item);
    return item;
  }
  const SEEN = 5; // how many show under the one that is held
  let group = [];
  function lift(item, z) {
    item.held = true;
    clearTimeout(item.arrives);
    later.delete(item);
    if (item.air) (item.el.classList.remove(item.air), (item.air = null));
    item.el.classList.add("is-held");
    item.el.style.zIndex = z;
  }
  function trail({ x, y, w, r = 0 }, list) {
    list.forEach((item, i) => {
      const k = Math.min(i + 1, SEEN) * w,
        at = { x: x + k * 0.045, y: y + k * 0.05, w, r, z: item.el.style.zIndex };
      item.place = at;
      item.el.style.translate = `${(at.x - BASE / 2).toFixed(1)}px ${(at.y - HIGH / 2).toFixed(1)}px`;
    });
  }
  // Carried, a card leans towards where it goes, by how fast it goes, and is flat again when
  // it stops. It is where the pointer is in the same frame: only the lean takes time, and it
  // never goes past what the speed asks.
  const LEAN = { most: 15, per: 10, ease: 75 }; // degrees; for each px in a ms; ms
  function carry(item) {
    let last = null,
      x = 0,
      y = 0;
    const most = (n) => between(-LEAN.most, n * LEAN.per, LEAN.most);
    const step = (now) => {
      if (!item.held) return;
      requestAnimationFrame(step);
      const { place } = item;
      if (last && now > last.now) {
        const time = now - last.now,
          k = 1 - Math.exp(-Math.min(time, 50) / LEAN.ease);
        x += (most((last.y - place.y) / time) - x) * k;
        y += (most((place.x - last.x) / time) - y) * k;
        const flat = Math.abs(x) + Math.abs(y) < 0.05;
        if (!flat || item.leans) {
          item.leans = true;
          // A card lying on its side leans on the table as the others do.
          const turn = (place.r * Math.PI) / 180,
            [cos, sin] = [Math.cos(turn), Math.sin(turn)];
          item.el.style.transform = flat ? lean(0, 0) : lean(x * cos + y * sin, y * cos - x * sin);
        }
      }
      last = { x: place.x, y: place.y, now };
    };
    requestAnimationFrame(step);
  }
  // In the same frame as the pointer: only its size takes time to change.
  function follow(id, { x, y, w, r = 0 }, first) {
    const { el } = items.get(id),
      { style } = el;
    if (first) {
      style.transition = calm.matches ? "none" : `scale 110ms ${S}, rotate 100ms ${S}`;
      style.scale = (w / BASE).toFixed(4);
      style.setProperty("--s", (w / BASE).toFixed(4));
      items.get(id).scale = w / BASE;
      style.rotate = r + "deg";
    }
    style.translate = `${(x - BASE / 2).toFixed(1)}px ${(y - HIGH / 2).toFixed(1)}px`;
    items.get(id).place = { x, y, w, r, z: 9000 };
    if (group.length && !first) trail({ x, y, w, r }, group.slice(0, SEEN));
  }
  function release(id) {
    const item = items.get(id);
    if (!item) return;
    trail(item.place, group);
    item.many?.remove();
    [item, ...group].forEach((each, i) => {
      each.held = false;
      each.dropped = true;
      clearTimeout(each.hides);
      each.el.classList.remove("is-held");
      each.el.style.visibility = "";
      each.el.style.zIndex = 5400 - i;
    });
    group = [];
  }
  // What the table would be with the card where the pointer is: the others make room and
  // the place it would take is drawn. Nothing of the game changes.
  const ghost = document.createElement("div");
  ghost.className = "play-ghost";
  function preview(next, id) {
    const places = layOut(next);
    for (const [each, place] of places) {
      const item = items.get(each);
      if (!item || item.held || same(item.place, place)) continue;
      if (zones.get(each) !== place.zone) continue;
      put(item, place, { time: calm.matches ? 0 : TIME.shift });
    }
    const place = id && places.get(id),
      inField = place && (place.zone === "battlefield" || place.zone === "hand");
    ghost.hidden = !inField;
    if (!inField) return;
    ghost.style.cssText = `left:${place.x - place.w / 2}px;top:${place.y - (place.w * L.TALL) / 2}px;width:${place.w}px;rotate:${place.r}deg`;
    if (!ghost.isConnected) stage.append(ghost);
  }
  const endPreview = () => ghost.remove();

  // A card that is in a list and not on the table comes to it where it was seen.
  function bring(id, place) {
    if (items.has(id)) remove(items.get(id));
    const item = make(id);
    put(item, place);
    show(item, game, "hand");
    return item;
  }

  function clear() {
    for (const item of [...items.values()]) remove(item);
    group = [];
    stage.replaceChildren();
    zones = new Map();
    size = raised = null;
    open = tray = false;
    root.classList.remove("has-tray");
    marked.clear();
    view = { k: 1, x: 0, y: 0 };
  }

  return {
    BASE,
    TIME,
    measure,
    layOut,
    askForHand,
    firstPlace,
    draw,
    raise,
    shuffle,
    gather,
    hold,
    follow,
    release,
    preview,
    endPreview,
    bring,
    clear,
    marked,
    beat,
    counted,
    signsOf,
    shared,
    keyOf,
    items,
    isCalm: () => calm.matches,
    boxes: () => boxes,
    laid: () => laid,
    item: (id) => items.get(id),
    zoneOf: (id) => zones.get(id),
    leftFrom: (id) => left.get(id),
    get raised() {
      return raised;
    },
    get isOpen() {
      return open;
    },
    // The hand laid out to be read, on the screens where it does not fit.
    unfold(on) {
      if (open === on) return;
      open = on;
      raised = null;
      root.classList.toggle("is-hand-open", on);
      root.querySelector("#play-hand-open").setAttribute("aria-expanded", String(on));
      if (game) draw(game);
    },
    // The piles laid out or put away, on the screens where they do not stay.
    get hasTray() {
      return tray;
    },
    // With a card in hand they come lower, and those that were already out go there.
    lay(on, again) {
      on = on && narrow.matches;
      if (tray === on && !(on && again)) return;
      tray = on;
      root.classList.toggle("has-tray", on);
      trayKey.setAttribute("aria-expanded", String(on));
      if (!boxes) return;
      measurePile();
      measurePlaces();
      if (game) draw(game);
    },
    get view() {
      return view;
    },
    look(next) {
      view = next;
    },
    setInset(px) {
      if (inset === px) return;
      inset = px;
      measure();
      PlayModes.inset?.();
    },
  };
})();
