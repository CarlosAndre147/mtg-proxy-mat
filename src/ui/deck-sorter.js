/* The decks of the table change places by hand: the box comes off the mat and follows the
 * pointer, and the others make room for it as it goes by. A mouse drags it at once; a
 * finger holds it for a moment first, so that the list still scrolls. The menu of each deck
 * does the same one place at a time, for whoever uses the keyboard. */
window.DeckSorter = (() => {
  const list = $("session-decks"),
    pane = list.parentElement,
    HOLD = 280, // how long a finger stays before the box comes with it
    SLIP = 8, // how much it may tremble meanwhile
    EDGE = 56, // near the ends of the list it scrolls by itself
    SETTLE = 220;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let press = null, // a pointer that is down and may still be a click or a scroll
    held = null, // the box in the hand
    late = null, // what waited for it to be put down
    onMove = () => {};

  const boxes = () => [...list.querySelectorAll("[data-deck]")];
  // On an upright phone the decks are a strip from the left to the right.
  const isStrip = () => getComputedStyle(list).display === "flex";

  /* ---- Where everything goes ---- */

  /* Which place the box is over, from how far it was taken. It takes the place of another
   * once its edge is past the middle of it, so boxes of different sizes change at the same
   * point. `places` is [{ start, size }] along the list. */
  function placeOver(places, from, moved) {
    const { start, size } = places[from];
    let to = from;
    for (let i = from + 1; i < places.length && start + size + moved > places[i].start + places[i].size / 2; i++) to = i;
    for (let i = from - 1; i >= 0 && start + moved < places[i].start + places[i].size / 2; i--) to = i;
    return to;
  }
  // How far the box goes to be in that place, once the others made room.
  const wayTo = (places, from, to) =>
    to > from
      ? places[to].start + places[to].size - places[from].start - places[from].size
      : places[to].start - places[from].start;
  // How far another one moves meanwhile.
  function makesRoom(places, from, to, i) {
    const next = places[from + 1] || places[from],
      last = places[from - 1] || places[from],
      gap = from + 1 < places.length ? next.start - places[from].start - places[from].size : places[from].start - last.start - last.size,
      step = places[from].size + gap;
    if (i > from && i <= to) return -step;
    if (i < from && i >= to) return step;
    return 0;
  }

  /* ---- In the hand ---- */

  const along = (e, strip) => (strip ? e.clientX : e.clientY);
  const scrolled = (strip) => (strip ? pane.scrollLeft : pane.scrollTop);
  const shift = (row, strip, by, across = 0) => (row.style.translate = strip ? `${by}px 0` : `${across}px ${by}px`);

  function lift() {
    const rows = boxes(),
      from = rows.indexOf(press.row);
    if (from < 0 || rows.length < 2) return;
    const strip = isStrip(),
      places = rows.map((row) => {
        const r = row.getBoundingClientRect();
        return strip ? { start: r.left, size: r.width } : { start: r.top, size: r.height };
      });
    held = {
      ...press, rows, places, from, to: from, strip,
      at: along(press.last, strip),
      begin: along(press.first, strip),
      side: press.first.clientX,
      scroll: scrolled(strip),
      moved: 0,
    };
    // A finger has it from where it is, not from where it first touched.
    if (press.touch) held.begin = held.at;
    clearTimeout(press.timer);
    press = null;
    held.row.setPointerCapture?.(held.id);
    list.classList.add("is-sorting");
    held.row.classList.add("is-held");
    if (held.touch) navigator.vibrate?.(8);
    held.frame = requestAnimationFrame(follow);
  }
  // Once for each frame, however many times the pointer moved.
  function follow() {
    if (!held) return;
    const { places, from, strip, rows, row } = held,
      box = pane.getBoundingClientRect(),
      [near, far] = strip ? [box.left, box.right] : [box.top, box.bottom],
      // Only towards where the box is being taken: many are picked up by an end already.
      into = held.at - held.begin,
      pull = (depth) => Math.min(1, Math.max(0, depth / EDGE)),
      push = into < -SLIP ? pull(near + EDGE - held.at) : into > SLIP ? -pull(held.at - far + EDGE) : 0;
    if (push) pane.scrollBy({ [strip ? "left" : "top"]: -push * 12, behavior: "instant" });
    const wanted = held.at - held.begin + scrolled(strip) - held.scroll,
      least = wayTo(places, from, 0),
      most = wayTo(places, from, places.length - 1),
      // Past the ends it resists.
      over = wanted < least ? wanted - least : wanted > most ? wanted - most : 0;
    held.moved = wanted - over + Math.sign(over) * Math.min(14, Math.abs(over) * 0.18);
    const across = Math.max(-6, Math.min(6, ((held.sideAt ?? held.side) - held.side) * 0.12));
    shift(row, strip, held.moved, across);
    const to = placeOver(places, from, held.moved);
    if (to !== held.to) {
      held.to = to;
      rows.forEach((other, i) => other !== row && shift(other, strip, makesRoom(places, from, to, i)));
    }
    held.frame = requestAnimationFrame(follow);
  }
  // It goes down in the place that was left for it, and only then is it said.
  function putDown(back = false) {
    const mine = held;
    if (!mine) return;
    cancelAnimationFrame(mine.frame);
    if (back) {
      mine.to = mine.from;
      mine.rows.forEach((other) => other !== mine.row && shift(other, mine.strip, 0));
    }
    mine.row.classList.replace("is-held", "is-settling");
    shift(mine.row, mine.strip, wayTo(mine.places, mine.from, mine.to));
    const end = () => {
      if (held !== mine) return;
      held = null;
      list.classList.remove("is-sorting");
      for (const row of mine.rows) row.style.translate = "";
      mine.row.classList.remove("is-settling");
      const run = late;
      late = null;
      if (mine.to !== mine.from) onMove(mine.row.dataset.deck, mine.rows[mine.to].dataset.deck);
      else run?.();
    };
    mine.done = true;
    setTimeout(end, calm.matches ? 0 : SETTLE);
  }

  /* ---- The pointer ---- */

  const drop = () => {
    clearTimeout(press?.timer);
    press = null;
  };
  let swallow = false; // the click that ends a drag opens nothing
  list.addEventListener("pointerdown", (e) => {
    swallow = false;
    drop();
    const row = e.target.closest("[data-deck]");
    if (held || !row || e.button || !e.isPrimary || document.body.classList.contains("session-busy")) return;
    if (e.target.closest("input, label, [popover], .deck-menu-trigger")) return;
    const touch = e.pointerType !== "mouse";
    press = { id: e.pointerId, row, touch, first: e, last: e };
    if (touch) press.timer = setTimeout(lift, HOLD);
  });
  addEventListener("pointermove", (e) => {
    if (held && !held.done && e.pointerId === held.id) {
      held.at = along(e, held.strip);
      held.sideAt = e.clientX;
    } else if (press && e.pointerId === press.id) {
      press.last = e;
      const far = Math.hypot(e.clientX - press.first.clientX, e.clientY - press.first.clientY);
      if (press.touch) far > SLIP && drop();
      else if (far > 4) lift();
    }
  });
  addEventListener("pointerup", (e) => {
    if (held && !held.done && e.pointerId === held.id) {
      swallow = true;
      putDown();
    }
    drop();
  });
  addEventListener("pointercancel", (e) => {
    if (held && !held.done && e.pointerId === held.id) putDown(true);
    drop();
  });
  addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape" || !held || held.done) return;
      e.preventDefault();
      e.stopPropagation();
      swallow = true;
      putDown(true);
    },
    true,
  );
  list.addEventListener(
    "click",
    (e) => {
      if (!swallow) return;
      swallow = false;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
  // With a box in the finger the page stays where it is.
  list.addEventListener("touchmove", (e) => held && e.cancelable && e.preventDefault(), { passive: false });
  list.addEventListener("contextmenu", (e) => (held || press?.touch) && e.preventDefault());

  // Runs what draws the list in another order, and each box goes from where it was.
  function slide(change) {
    const was = new Map(boxes().map((row) => [row.dataset.deck, row.getBoundingClientRect()]));
    change();
    if (calm.matches) return;
    for (const row of boxes()) {
      const from = was.get(row.dataset.deck),
        to = row.getBoundingClientRect(),
        [x, y] = from ? [from.left - to.left, from.top - to.top] : [0, 0];
      if (x || y) row.animate?.([{ translate: `${x}px ${y}px` }, { translate: "0 0" }], { duration: 240, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
    }
  }

  return {
    isStrip,
    slide,
    placeOver,
    wayTo,
    makesRoom,
    // Told the deck that moved and the one whose place it took.
    whenMoved: (run) => (onMove = run),
    // Whether the list has to wait to be drawn again; `run` does it afterwards.
    holds(run) {
      if (held) late = run;
      return !!held;
    },
  };
})();
