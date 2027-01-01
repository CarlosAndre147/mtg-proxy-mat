/* Mouse and fingers over the table: which card is under them, what a click, one tap and
 * two taps do, and dragging a card to where it goes. */
window.PlayPointer = (() => {
  const root = document.getElementById("play-mat"),
    T = PlayTable,
    M = PlayMoves,
    TWICE = 230, // ms to know whether a second tap comes
    LONG = 380, // ms of a finger still on a permanent, to choose it with others
    READ = 350, // a finger that stays longer on the hand only wanted to read the card
    CONTROLS =
      "button, input, label, form, .play-panel, .play-group, .play-menu, .play-note, .play-offer, .play-big, .play-print-hold, .play-print-bar";
  let press = null,
    waiting = null, // the first of two taps
    hover = null,
    aim = null, // the card that is looking for what to hang from
    seeks = "attach", // or for what to copy
    dragged = 0,
    lastClick = { time: 0, x: 0, y: 0 };
  const fingers = new Map();
  let pinch = null;

  /* ---- What is under a point ---- */

  const inside = (box, x, y, by = 0) =>
    x >= box.x - by && x <= box.x + box.w + by && y >= box.y - by && y <= box.y + box.h + by;
  function handCard(x, y) {
    const game = PlayUI.game,
      { hand } = game.seats[0].zones,
      box = T.boxes().hand;
    if (game.step === "opening" || T.isOpen || !hand.length) return null;
    const up = T.raised && T.item(T.raised)?.place;
    if (y >= box.y - 6) {
      const at = PlayLayout.handAt(hand, box, x);
      return at < 0 ? null : hand[at];
    }
    if (up && Math.abs(x - up.x) <= up.w / 2 && y >= Math.max(box.bottom - box.hold, up.y - (up.w * PlayLayout.TALL) / 2)) return T.raised;
    return null;
  }
  function rests(el, { clientX, clientY }) {
    const { x, y, w } = T.item(el.dataset.card)?.place || {},
      reach = (w * PlayLayout.TALL) / 2 + 4;
    return Math.abs(clientX - x) < reach && Math.abs(clientY - y) < reach;
  }
  function cardAt(e) {
    const id = handCard(e.clientX, e.clientY);
    if (id) return id;
    // Over the hand the mouse is on what is behind the card that was being read.
    const isRead = (card) => !!card && !T.isOpen && PlayUI.game.step !== "opening" && T.zoneOf(card.dataset.card) === "hand",
      here = document.elementsFromPoint(e.clientX, e.clientY).filter((el) => !isRead(el.closest(".play-card"))),
      under = here[0]?.closest(".play-card");
    if (!under || rests(under, e)) return under?.dataset.card || null;
    // One on its way to somewhere else does not hide what it is passing over.
    const still = here.find((el) => el.matches(".play-card") && rests(el, e));
    return (still || under).dataset.card;
  }
  const placeAt = (e) => e.target.closest?.(".play-place, .play-field, .play-hand")?.dataset.zone || null;

  /* ---- Where a card would go ---- */

  function dropZone(x, y) {
    const boxes = T.boxes();
    if (PlayPiles.has(x, y) || PlayLog.has(x, y)) return null;
    for (const [zone, box] of boxes.drops) if (inside(box, x, y, 6)) return zone;
    if (inside(boxes.hand, x, y, 4) || (y > boxes.H - 12 && x > boxes.hand.x && x < boxes.hand.x + boxes.hand.w))
      return "hand";
    if (inside(boxes.field, x, y, 12)) return "battlefield";
    return null;
  }
  // The permanent under the pointer, other than the card that is held.
  function hostAt(x, y, id) {
    let best = null;
    for (const [each, item] of T.items) {
      if (each === id || item.held || T.zoneOf(each) !== "battlefield" || PlayUI.game.cards[each].on === id) continue;
      const { x: cx, y: cy, w } = item.place;
      if (Math.abs(x - cx) < w * 0.42 && Math.abs(y - cy) < w * 0.6 && (!best || item.place.z > best.place.z))
        best = item;
    }
    return best?.id || null;
  }
  // The action of letting go here, or null for a place that takes nothing.
  function actionAt(id, x, y) {
    const other = PlayModes.dropAt?.(id, x, y);
    if (other) return other;
    const game = PlayUI.game,
      from = T.zoneOf(id),
      card = game.cards[id],
      zone = dropZone(x, y),
      ids = PlayGroup.of(id),
      among = new Set(ids);
    if (!zone) return null;
    if (zone === "library") {
      const box = T.boxes().library;
      return {
        zone,
        half: y > box.y + box.h / 2 ? "bottom" : "top",
        action: { type: "move", ids, zone, place: y > box.y + box.h / 2 ? "bottom" : "top" },
      };
    }
    if (zone === "hand") {
      const { hand } = game.seats[0].zones,
        rest = hand.filter((each) => !among.has(each)),
        at = PlayLayout.handAt(rest, T.boxes().hand, x),
        { pitch, from: start } = PlayLayout.placeHand(rest, T.boxes().hand),
        place = !rest.length ? 0 : at < 0 ? (x < start ? 0 : rest.length) : at + (x > start + pitch * at ? 1 : 0);
      return { zone, key: place, action: { type: "move", ids, zone, place } };
    }
    if (zone !== "battlefield") return from === zone ? null : { zone, action: { type: "move", ids, zone } };
    const type = PlayGame.faceOf(game, card).type;
    const spell = (each) => PlayCards.isSpell(PlayGame.faceOf(game, game.cards[each]).type) && !game.cards[each].down;
    if (from !== "battlefield" && ids.every(spell))
      return { zone, action: from === "stack" ? null : { type: "move", ids, zone: "stack" } };
    const host = ids.every((each) => !game.cards[each].down && M.canAttach(each)) && hostAt(x, y, id);
    if (host)
      return {
        zone,
        host,
        action: from === "battlefield" ? { type: "attach", ids, to: host } : { type: "move", ids, zone, on: host },
      };
    const { view } = T,
      field = T.boxes().field,
      drop = PlayLayout.dropAt(
        field,
        T.laid(),
        (x - field.x - view.x) / view.k + field.x,
        (y - field.y - view.y) / view.k + field.y,
      ),
      before = among.has(drop.before) ? next(drop.before, among) : drop.before,
      own = card.down ? 0 : PlayCards.rowOf(type),
      row = field.lanes === 2 ? (drop.lane ? own || 1 : 0) : drop.lane,
      list = game.seats[0].zones.battlefield;
    if (from === "battlefield") return { zone, key: [row, before].join(), action: { type: "place", ids, row, before } };
    return {
      zone,
      key: [row, before].join(),
      action: {
        type: "move",
        ids,
        zone,
        // Together, each one goes to the row of its type.
        row: row === own || ids.length > 1 ? null : row,
        place: before ? list.indexOf(before) : undefined,
      },
    };
  }
  function next(id, among) {
    const list = PlayUI.game.seats[0].zones.battlefield;
    return list.slice(list.indexOf(id) + 1).find((each) => !among.has(each)) || null;
  }

  /* ---- Dragging ---- */

  function start(e) {
    const { id, pick } = press;
    if (waiting) (clearTimeout(waiting.timer), (waiting = null));
    let item = T.item(id);
    if (pick) {
      const { left, top, width, height } = pick.getBoundingClientRect();
      item = T.bring(id, { x: left + width / 2, y: top + height / 2, w: width, r: 0, z: 9000 });
    }
    if (!item) return void (press = null);
    press.dragging = true;
    press.item = item;
    clearTimeout(press.timer);
    setHover(null);
    T.raise(null);
    T.unfold(false);
    T.lay(false);
    root.classList.add("is-dragging");
    aiming(e) || take(e);
    move(e);
  }
  // What is sent at something stays where it is, and a thread goes from it to the pointer.
  function aiming({ clientX: x, clientY: y }) {
    const { id, pick } = press;
    return !pick && !PILES.includes(dropZone(x, y)) && !!PlayModes.aims?.(id, x, y);
  }
  const PILES = ["library", "graveyard", "exile", "command", "sideboard", "hand"];
  // The card comes to the hand.
  function take(e) {
    // What it can be dropped on comes up from under the hand.
    T.lay(true, true);
    const { id, x, y, pick, item } = press,
      boxes = T.boxes();
    const old = item.place,
      field = (T.laid()?.size.w || boxes.field.card) * T.view.k,
      w = Math.max(T.zoneOf(id) === "battlefield" && !pick ? old.w : 0, field, press.touch ? 92 : 84) * 1.07;
    press.held = true;
    press.w = w;
    press.r = T.zoneOf(id) === "battlefield" && !pick ? old.r : 0;
    // The point of the card that was taken stays under the pointer.
    press.dx = ((old.x - x) * w) / old.w;
    press.dy = ((old.y - y) * w) / old.w;
    const others = pick ? [] : PlayGroup.of(id).filter((each) => each !== id);
    T.hold(id, { x: e.clientX + press.dx, y: e.clientY + press.dy, w, r: press.r }, others);
  }
  // And back to its place, when it turns out that it only points.
  function leave() {
    press.held = false;
    T.endPreview();
    T.release(press.id);
    T.lay(false);
    T.draw(PlayUI.game);
  }
  let target = null,
    halves = null;
  // Top or bottom of the library, written beside the card in the hand and never under it.
  function beside() {
    const { x, w } = T.item(press.id).place,
      { offsetWidth: own, offsetHeight: high } = halves,
      { y, h } = T.boxes().library,
      right = x + w / 2 + 8;
    halves.style.translate = `${right + own > innerWidth - 4 ? x - w / 2 - 8 - own : right}px ${y + (h - high) / 2}px`;
  }
  function move(e) {
    const { id } = press,
      aims = aiming(e);
    if (aims) {
      if (press.held) leave();
      const next = PlayModes.dropAt?.(id, e.clientX, e.clientY),
        from = PlayGroup.of(id).map((each) => ({ ...T.item(each).place, key: each }));
      press.key = null;
      show(null);
      return PlayLinks.aim({ from, to: next?.to || { x: e.clientX, y: e.clientY } });
    }
    if (!press.held) {
      PlayLinks.aim(null);
      take(e);
    }
    T.follow(id, { x: e.clientX + press.dx, y: e.clientY + press.dy, w: press.w, r: press.r });
    const next = actionAt(id, e.clientX, e.clientY),
      key = next && [next.zone, next.key, next.host, next.half].join("|");
    if (next?.half && halves) beside();
    if (key === press.key) return;
    press.key = key;
    show(next);
    if (next?.action && !next.host)
      T.preview(
        PlayGame.apply(PlayUI.game, next.action).game,
        next.zone === "battlefield" && next.action.zone !== "stack" ? id : next.zone === "hand" ? id : null,
      );
    else T.preview(PlayUI.game, null);
  }
  // Lights the place that would take the card.
  function show(next) {
    target?.classList.remove("is-target");
    target = null;
    halves?.remove();
    halves = null;
    if (!next) return;
    target = next.host
      ? next.el || T.item(next.host).el
      : next.zone === "battlefield"
        ? null
        : root.querySelector(`[data-zone="${next.zone}"]`);
    target?.classList.add("is-target");
    if (next.half) {
      halves = PlayMenu.make("div", "play-halves");
      for (const half of ["top", "bottom"]) {
        const el = PlayMenu.make(
          "span",
          half === next.half ? "is-on" : "",
          half === "top" ? t("play.top") : t("play.bottom"),
        );
        halves.append(el);
      }
      root.append(halves);
      beside();
    }
  }
  function stop(e, cancelled) {
    const { id, held } = press,
      points = !held && !cancelled && aiming(e),
      drop = cancelled ? null : points ? PlayModes.dropAt?.(id, e.clientX, e.clientY) : actionAt(id, e.clientX, e.clientY);
    press = null;
    dragged = performance.now();
    show(null);
    root.classList.remove("is-dragging");
    PlayLinks.aim(null);
    if (held) {
      T.endPreview();
      T.release(id);
      T.lay(false);
    }
    PlayModes.dropEnd?.();
    if (drop?.run) return void (T.draw(PlayUI.game), drop.run());
    if (drop?.action) PlayUI.act(drop.action);
    else if (held) T.draw(PlayUI.game);
  }

  /* ---- Clicks and taps ---- */

  function pressed(id, on) {
    T.item(id)?.el.classList.toggle("is-pressed", on);
  }
  function click(id, e) {
    const now = performance.now(),
      { time, x, y } = lastClick;
    lastClick = { time: now, x: e.clientX, y: e.clientY };
    if (joins(id, e)) return PlayGroup.toggle(id);
    if (PlayUI.game.step === "opening" && T.zoneOf(id) === "hand") return PlayOpening.choose(id) || undefined;
    // The second click of a double one would play the next card, which has just come under it.
    if (T.zoneOf(id) === "hand" && now - time < 320 && Math.hypot(e.clientX - x, e.clientY - y) < 6) return;
    M.main(id);
  }
  // Shift or Ctrl and a click choose one more.
  const joins = (id, e) =>
    (e.shiftKey || e.ctrlKey || e.metaKey) &&
    PlayUI.game.step === "play" &&
    ["battlefield", "hand", "stack"].includes(T.zoneOf(id));
  function tap(id, e) {
    if (PlayModes.tap?.(id)) return;
    const zone = T.zoneOf(id);
    // With some already chosen, a tap adds another or leaves one out.
    if (PlayGroup.size && PlayGroup.zone === zone) return PlayGroup.toggle(id);
    if (PlayUI.game.step === "opening" && zone === "hand") return PlayOpening.choose(id) || PlayBig.show(id);
    if (["library", "graveyard", "exile"].includes(zone)) return M.main(id);
    if (zone === "sideboard" && !PlayUI.game.cards[id].companion) return M.main(id);
    if (PlayUI.game.step === "opening") return M.main(id);
    if (waiting?.id === id) {
      clearTimeout(waiting.timer);
      waiting = null;
      pressed(id, false);
      return M.main(id);
    }
    if (waiting) {
      clearTimeout(waiting.timer);
      pressed(waiting.id, false);
    }
    pressed(id, true);
    waiting = {
      id,
      timer: setTimeout(() => {
        waiting = null;
        pressed(id, false);
        PlayCardMenu.open(id);
      }, TWICE),
    };
  }
  // The next card chosen is what this one hangs from, or with `copy` what it becomes. Anything else
  // that points gives what it may be and what to do with it (choose.js).
  function setAim(id, what = "attach") {
    aim = id;
    seeks = what;
    root.classList.toggle("is-aiming", !!id);
    for (const [each, { el }] of [...T.items, ...(PlayModes.items?.() || [])]) {
      el.classList.toggle("may-hold", !!id && holds(each));
      el.classList.toggle("is-target", !!id && !!what.picked?.includes(each));
    }
    PlayLinks.aim(null);
    if (id)
      PlayNote.show(what.note || t(what === "copy" ? "play.becomeWhat" : "play.attachTo"), {
        button: what.button || t("dlg.cancel"),
        act: what.act || (() => setAim(null)),
        count: what.count,
        fine: what.fine,
        more: what.more,
        main: !!what.main,
        // Its button is already the way out, or else the cross is.
        shut: what.main ? what.stop : false,
        stay: true,
        kind: "aim",
      });
    else if (PlayNote.kind() === "aim") PlayNote.close();
  }
  // On the mat of the person, or on the one of the other side.
  const isTheirs = (id) => PlayModes.zoneOf?.(id) === "battlefield",
    placeOf = (id) => (T.item(id) || PlayModes.item?.(id))?.place;
  // What a card like this one is usually hung from. Any other permanent is taken as well.
  function holds(id) {
    if (seeks.ids) return seeks.ids.includes(id) && !seeks.picked.includes(id);
    if (!(T.zoneOf(id) === "battlefield" || isTheirs(id)) || PlayGroup.of(aim).includes(id)) return false;
    const { type, enchants, enchantsOwn } = M.faceOf(aim);
    // Most of them copy one of their own kind.
    if (seeks === "copy") {
      const own = ["Creature", "Artifact", "Enchantment", "Land", "Planeswalker"].filter((kind) => PlayCards.has(type, kind));
      return own.some((kind) => PlayCards.has(M.faceOf(id).type, kind));
    }
    // An equipment only goes on a creature of who equips it.
    if (isTheirs(id) && (!enchants || enchantsOwn)) return false;
    const kinds = /Fortification/.test(type) ? ["land"] : enchants || (/Equipment/.test(type) ? ["creature"] : [""]);
    return kinds.some((kind) => M.faceOf(id).type.toLowerCase().includes(kind));
  }
  function seek(e) {
    const from = PlayGroup.of(aim)
        .map((id) => ({ ...placeOf(id), key: id }))
        .filter(({ w }) => w),
      over = e.target.closest(".mz-card")?.dataset.horde || cardAt(e),
      host = over && (seeks.ids ? holds(over) : over !== aim) && (T.zoneOf(over) === "battlefield" || isTheirs(over)) && placeOf(over);
    PlayLinks.aim({ from, to: host ? { ...host, key: over } : { x: e.clientX, y: e.clientY } });
  }
  function aimAt(id) {
    if (seeks.touch) return seeks.touch(id);
    const who = PlayGroup.of(aim);
    if (id && !who.includes(id) && PlayGame.whereIs(PlayUI.game, id)?.zone === "battlefield")
      PlayUI.act(seeks === "copy" ? { type: "copy", ids: who, of: id } : { type: "attach", ids: who, to: id });
    setAim(null);
  }

  /* ---- The events ---- */

  // The keys are for the card with the focus, and the mouse takes that from it.
  function letGo() {
    if (document.activeElement?.dataset.card) root.focus({ preventScroll: true });
  }
  function setHover(id) {
    if (hover === id) return;
    hover = id;
    T.raise(id && T.zoneOf(id) === "hand" ? id : null);
    root.classList.toggle("is-over-card", !!id);
    PlayBig.follow(id);
  }
  // A press that only closed what was open does not also press the button under it.
  let spent = false;
  root.addEventListener(
    "click",
    (e) => {
      if (spent && e.detail) (e.preventDefault(), e.stopPropagation());
      spent = false;
    },
    true,
  );
  const ofTray = (e) =>
    [...PILES, "marks"].includes(placeAt(e)) || PILES.slice(0, -1).includes(T.zoneOf(cardAt(e)));
  root.addEventListener("pointerdown", (e) => {
    spent = PlayBig.isOpen() || (PlayMenu.isOpen() && !e.target.closest(".play-menu, .play-note"));
    if (spent) {
      PlayBig.close() || PlayMenu.close();
      letGo();
      return e.preventDefault();
    }
    if (!PlayUI.isOpen()) return;
    const pick = e.target.closest("[data-pick]");
    // The middle button only moves what was brought closer.
    const pans = e.button === 1 && T.view.k > 1 && !e.target.closest(CONTROLS);
    if (pans) e.preventDefault();
    if ((e.button && !pans) || (e.target.closest(CONTROLS) && !(pick && e.pointerType === "mouse"))) return;
    if (PlayUI.isBusy()) return;
    const touch = e.pointerType !== "mouse";
    if (T.hasTray && !ofTray(e)) T.lay(false);
    if (touch) {
      fingers.set(e.pointerId, e);
      if (fingers.size === 2 && !press?.dragging) return startPinch();
      if (fingers.size > 1) return;
    }
    const id = pick ? pick.dataset.pick : pans ? null : cardAt(e);
    press = {
      id,
      pick,
      pans,
      todo: !!e.target.closest(".play-todo"),
      touch,
      x: e.clientX,
      y: e.clientY,
      pointer: e.pointerId,
      zone: id ? T.zoneOf(id) : placeAt(e),
      time: performance.now(),
    };
    if (!pick) {
      e.preventDefault();
      root.focus({ preventScroll: true });
      root.setPointerCapture(e.pointerId);
    }
    if (touch && press.zone === "hand" && id && PlayUI.game.step === "play" && !T.isOpen)
      press.timer = setTimeout(() => T.raise(id), 130);
    else if (
      touch &&
      id &&
      PlayUI.game.step === "play" &&
      (press.zone === "battlefield" || (press.zone === "hand" && T.isOpen))
    )
      press.timer = setTimeout(choose, LONG);
  });
  // Held still, the finger has chosen the card. It can go on and drag it, with the others.
  function choose() {
    const { id } = press;
    press.chose = true;
    if (waiting) (clearTimeout(waiting.timer), pressed(waiting.id, false), (waiting = null));
    if (!PlayGroup.has(id)) PlayGroup.toggle(id);
  }
  root.addEventListener("pointermove", (e) => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, e);
    if (pinch) return movePinch();
    if (!press) {
      if (e.pointerType === "mouse" && aim) seek(e);
      if (e.pointerType === "mouse" && PlayUI.isOpen()) {
        const id = e.target.closest(CONTROLS) ? e.target.closest("[data-pick]")?.dataset.pick || null : cardAt(e);
        // A card that moved under a mouse that is still is not one that was pointed at.
        if (id && id !== hover && (e.movementX || e.movementY)) letGo();
        setHover(id);
      }
      return;
    }
    if (e.pointerId !== press.pointer) return;
    if (press.dragging) return move(e);
    const dx = e.clientX - press.x,
      dy = e.clientY - press.y;
    // Along the hand the finger only reads; upwards, or aside and up, it takes the card.
    if (press.touch && press.zone === "hand" && press.id && PlayUI.game.step === "play" && !T.isOpen) {
      if (!press.browsing && Math.abs(dx) > 10 && Math.abs(dx) > -dy * 1.8) {
        clearTimeout(press.timer);
        press.browsing = true;
      }
      if (press.browsing) {
        const { hand } = PlayUI.game.seats[0].zones,
          box = T.boxes().hand,
          at = PlayLayout.handAt(hand, box, Math.max(box.x + 4, Math.min(box.x + box.w - 4, e.clientX)));
        if (e.clientY > box.y - 14) {
          if (at >= 0) T.raise((press.id = hand[at]));
          return;
        }
        press.x = e.clientX;
        press.y = e.clientY;
      } else if (dy > -12) return;
    } else if (Math.hypot(dx, dy) < (press.touch ? 9 : 5)) return;
    clearTimeout(press.timer);
    if (press.id && !(PlayUI.game.step === "opening" && press.zone === "hand")) {
      if (press.pick) root.setPointerCapture(e.pointerId);
      return start(e);
    }
    press.moved = true;
    if (press.id) return;
    if (press.touch || press.pans) return void (T.view.k > 1 && pan(e));
    // With the mouse, from the empty cloth, a box around those to choose.
    if (press.boxes ?? (press.boxes = PlayUI.game.step === "play" && press.zone === "battlefield" && !aim)) {
      PlayGroup.frame(press, { x: e.clientX, y: e.clientY }, e.shiftKey || e.ctrlKey || e.metaKey);
      root.classList.add("is-boxing");
    }
  });
  function end(e, cancelled) {
    fingers.delete(e.pointerId);
    if (pinch) {
      if (fingers.size < 2) pinch = null;
      press = null;
      return;
    }
    if (!press || e.pointerId !== press.pointer) return;
    clearTimeout(press.timer);
    if (press.dragging) return stop(e, cancelled);
    const { id, pick, touch, moved, browsing, zone, time, chose, boxes, pans, todo } = press,
      reading = browsing || (T.raised && performance.now() - time > READ);
    press = null;
    if (boxes) unbox();
    if (touch && T.raised) T.raise(null);
    if (cancelled || pick || moved || chose || pans) return;
    if (aim) return aimAt(id);
    if (touch && reading) return;
    if (id && todo) return PlayCardMenu.openTodo(id);
    if (id) return touch ? tap(id, e) : click(id, e);
    if (PlayGroup.clear()) return;
    if (T.isOpen) return T.unfold(false);
    if (zone === "library") M.draw();
    else if (zone === "graveyard" || zone === "exile") PlayPiles.open(zone);
  }
  function unbox() {
    PlayGroup.unframe();
    root.classList.remove("is-boxing");
  }
  root.addEventListener("pointerup", (e) => end(e, false));
  root.addEventListener("pointercancel", (e) => end(e, true));
  root.addEventListener("pointerleave", () => !press && setHover(null));
  function cancel() {
    if (press?.dragging) stop(null, true);
    if (press?.boxes) unbox();
    press = pinch = null;
    fingers.clear();
    setAim(null);
    if (waiting) {
      clearTimeout(waiting.timer);
      pressed(waiting.id, false);
      waiting = null;
    }
  }
  root.addEventListener("contextmenu", (e) => {
    if (e.target.closest("input, textarea, a")) return;
    e.preventDefault();
    if (e.pointerType && e.pointerType !== "mouse") return;
    if (!PlayUI.isOpen() || PlayUI.isBusy() || press || PlayMat.isOpen()) return;
    const id = e.target.closest("[data-pick]")?.dataset.pick || cardAt(e),
      at = { x: e.clientX, y: e.clientY },
      zone = id ? T.zoneOf(id) : placeAt(e);
    letGo();
    if (zone === "library" && !e.target.closest(".play-panel")) return PlaySideMenus.library(at);
    if (id) PlayCardMenu.open(id, at);
  });

  /* ---- Coming closer to the battlefield ---- */

  function zoom(k, x, y, from = T.view) {
    const { field } = T.boxes(),
      to = Math.max(1, Math.min(3.5, k)),
      cx = x - field.x,
      cy = y - field.y,
      limit = (value, room) => Math.min(0, Math.max(room * (1 - to), value));
    T.look({
      k: to,
      x: limit(cx - ((cx - from.x) * to) / from.k, field.w),
      y: limit(cy - ((cy - from.y) * to) / from.k, field.h),
    });
    T.draw(PlayUI.game, { still: true });
    PlayLinks.follow();
  }
  function pan(e) {
    const { view } = T,
      from = (press.from ||= { x: view.x, y: view.y }),
      { field } = T.boxes(),
      limit = (value, room) => Math.min(0, Math.max(room * (1 - view.k), value));
    T.look({
      k: view.k,
      x: limit(from.x + e.clientX - press.x, field.w),
      y: limit(from.y + e.clientY - press.y, field.h),
    });
    T.draw(PlayUI.game, { still: true });
    PlayLinks.follow();
  }
  const spread = () => {
    const [a, b] = [...fingers.values()];
    return {
      d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      x: (a.clientX + b.clientX) / 2,
      y: (a.clientY + b.clientY) / 2,
    };
  };
  function startPinch() {
    if (press) clearTimeout(press.timer);
    press = null;
    T.raise(null);
    pinch = { ...spread(), view: T.view };
  }
  function movePinch() {
    if (fingers.size < 2) return;
    const { d, x, y } = spread(),
      { view } = pinch;
    zoom((view.k * d) / pinch.d, x, y, { k: view.k, x: view.x + x - pinch.x, y: view.y + y - pinch.y });
  }
  root.addEventListener(
    "wheel",
    (e) => {
      if (PlayMat.isOpen() || !PlayUI.isOpen()) return;
      const { view } = T;
      if (!e.ctrlKey) {
        // What was brought closer is gone through with the wheel.
        if (view.k === 1 || PlayUI.game.step !== "play" || e.target.closest(".play-panel, .play-menu")) return;
        e.preventDefault();
        return zoom(view.k, 0, 0, {
          ...view,
          x: view.x - (e.shiftKey ? e.deltaY : e.deltaX),
          y: view.y - (e.shiftKey ? 0 : e.deltaY),
        });
      }
      e.preventDefault();
      if (PlayUI.game.step === "play") zoom(T.view.k * Math.exp(-e.deltaY / 300), e.clientX, e.clientY);
    },
    { passive: false },
  );

  return {
    cancel,
    aim: setAim,
    aimAt,
    isAiming: () => !!aim,
    isDragging: () => !!press?.dragging,
    justDragged: () => performance.now() - dragged < 80,
    get hover() {
      return hover;
    },
  };
})();
