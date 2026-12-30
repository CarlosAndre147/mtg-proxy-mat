/* Several cards chosen at once. They are always of one zone of one side, and what is done to one of
 * them is done to all, as a single action to undo. */
window.PlayGroup = (() => {
  const T = PlayTable,
    root = document.getElementById("play-mat"),
    bar = root.querySelector(".play-group"),
    [count, sum] = bar.querySelectorAll("b, span");
  const chosen = new Set();
  let zone = null;
  const now = () => PlayUI.game;

  // Those of the other side lie in a place of their own.
  const THEIRS = "theirs",
    placeOf = (id) => T.zoneOf(id) || (PlayModes.zoneOf?.(id) === "battlefield" ? THEIRS : null);
  // In the order they have in their zone.
  const list = () => {
    const from = zone === THEIRS ? now().seats[1]?.zones.battlefield : now().seats[0].zones[zone];
    return chosen.size ? (from || []).filter((id) => chosen.has(id)) : [];
  };
  // The cards an action on this one is for.
  const of = (id) => (chosen.has(id) ? list() : [id]);

  function set(ids) {
    chosen.clear();
    const first = ids.find(placeOf);
    zone = first ? placeOf(first) : null;
    for (const id of ids) if (placeOf(id) === zone) chosen.add(id);
    render();
  }
  function toggle(id) {
    if (placeOf(id) !== zone) return set([id]);
    if (!chosen.delete(id)) chosen.add(id);
    render();
  }
  function clear() {
    if (!chosen.size) return false;
    chosen.clear();
    render();
    return true;
  }
  // Those that went to another zone are no longer among them.
  function sync() {
    if (chosen.size) for (const id of chosen) if (placeOf(id) !== zone) chosen.delete(id);
    render();
  }
  function render() {
    for (const [id, item] of [...T.items, ...(PlayModes.items?.() || [])])
      if (!!item.chosen !== chosen.has(id)) item.el.classList.toggle("is-chosen", (item.chosen = chosen.has(id)));
    const n = chosen.size,
      field = zone === "battlefield" || zone === THEIRS;
    root.classList.toggle("has-group", n > 0);
    bar.classList.toggle("is-field", field);
    bar.hidden = !n;
    if (!n) return;
    count.textContent = plural("play.chosen", n, { n });
    const [power, toughness] = field ? strength() : [];
    sum.textContent = power == null ? "" : `${power}/${toughness}`;
    for (const el of bar.querySelectorAll("[data-field]")) el.hidden = !field;
    bar.querySelector('[data-group="tap"]').textContent = list().some((id) => !now().cards[id].tapped)
      ? t("play.tap")
      : t("play.untap");
  }
  // What they have together, which is what is asked before an attack.
  function strength() {
    const all = list()
      .map((id) => (PlayModes.strengthOf || PlayGame.strengthOf)(now(), now().cards[id]))
      .filter((pt) => pt && pt.every((n) => Number.isFinite(Number(n))));
    return all.length ? [0, 1].map((i) => all.reduce((n, pt) => n + Number(pt[i]), 0)) : [];
  }

  bar.addEventListener("click", (e) => {
    const what = e.target.closest("[data-group]")?.dataset.group,
      [id] = list();
    if (!what || !id) return;
    if (what === "tap") PlayMoves.tap(id);
    else if (what === "count") PlayMoves.count(id, "+1/+1", 1);
    else if (what === "move" || what === "more") {
      const { left: x, top: y, width: w, height: h } = e.target.closest("button").getBoundingClientRect();
      PlayCardMenu.open(id, { x, y, w, h, under: true }, e.detail === 0, what === "move");
    } else clear();
  });
  document.addEventListener("uilangchange", () => chosen.size && render());

  /* ---- The box drawn with the mouse ---- */

  let box = null;
  function frame(from, to, keep) {
    if (!box) {
      box = document.createElement("div");
      box.className = "play-box";
      box.kept = keep ? list() : [];
      root.append(box);
    }
    const left = Math.min(from.x, to.x),
      top = Math.min(from.y, to.y),
      right = Math.max(from.x, to.x),
      bottom = Math.max(from.y, to.y);
    box.style.cssText = `left:${left}px;top:${top}px;width:${right - left}px;height:${bottom - top}px`;
    // A card is in when the box reaches past its edge, whichever way it lies.
    const ids = [...T.items.values()]
      .filter(({ id, place }) => {
        if (T.zoneOf(id) !== "battlefield") return false;
        const side = Math.abs(place.r) === 90,
          w = (place.w * (side ? PlayLayout.TALL : 1)) / 2.4,
          h = (place.w * (side ? 1 : PlayLayout.TALL)) / 2.4;
        return place.x + w > left && place.x - w < right && place.y + h > top && place.y - h < bottom;
      })
      .map(({ id }) => id);
    const all = [...new Set([...box.kept, ...ids])];
    if (all.length !== chosen.size || all.some((id) => !chosen.has(id))) set(all);
  }
  function unframe() {
    box?.remove();
    box = null;
  }
  return {
    list,
    of,
    set,
    toggle,
    clear,
    sync,
    frame,
    unframe,
    has: (id) => chosen.has(id),
    // Whether a touch on this card of the other side is to choose it with the others.
    takes: (id) => chosen.size > 0 && zone === THEIRS && placeOf(id) === THEIRS,
    get zone() {
      return zone;
    },
    get size() {
      return chosen.size;
    },
  };
})();
