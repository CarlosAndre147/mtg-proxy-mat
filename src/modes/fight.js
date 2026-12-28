/* Sending a creature at something: one gesture for attacking and for blocking, whoever is
 * on the other side. Drag the creature to what it goes at, or touch one and then the other,
 * in either order; with only one thing to go at, touching the creature is enough. Touching
 * it again takes it back. Nothing is done to the game here: the way of playing says what
 * can be sent where, keeps what was sent, and shows what it would lead to before the yellow
 * button makes it happen.
 *
 * A fight is { can(id), targets() -> [{ key, el, box }], fits(id, key), at(id) -> key,
 * send(id, key), back(id) }. `idle` is the same for when none is open: a drag may start one. */
window.PlayFight = (() => {
  const T = PlayTable,
    F = PlayFilm,
    root = document.getElementById("play-mat"),
    S = "cubic-bezier(0.3, 0.7, 0.2, 1)",
    E = "cubic-bezier(0.2, 0, 0.1, 1)";
  let it = null,
    picked = null, // the creature waiting for where to go
    aimed = null, // or the target waiting for who comes
    lit = null,
    shown = { dies: [], forward: [] };
  const offsets = new Map(),
    ahead = document.createElement("b");
  ahead.className = "mz-ahead";
  ahead.hidden = true;
  root.append(ahead);

  const inField = (id) => T.zoneOf(id) === "battlefield";
  const inside = (box, x, y) => x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
  const fitting = (id) => it.targets().filter((target) => it.fits(id, target.key));

  function paint() {
    root.classList.toggle("is-fighting", !!it);
    for (const [id, { el }] of T.items) {
      const can = !!it && inField(id) && it.can(id);
      el.classList.toggle("mz-can", can);
      el.classList.toggle("is-current", can && (picked === id || shown.forward.includes(id)));
      el.classList.toggle("mz-dies", !!it && shown.dies.includes(id));
      el.setAttribute("aria-pressed", String(can && it.at(id) != null));
      if (!it) el.removeAttribute("aria-pressed");
    }
    const open = it && picked != null ? fitting(picked).map((target) => target.key) : [];
    for (const target of it?.targets() || []) {
      target.el?.classList.toggle("is-open", open.includes(target.key));
      target.el?.classList.toggle("is-aimed", aimed === target.key);
    }
    for (const el of root.querySelectorAll(".mz-card"))
      el.classList.toggle("mz-dies", shown.dies.includes(el.dataset.horde));
    for (const [id] of offsets) if (!shown.forward.includes(id)) offset(id, 0, 0);
    for (const id of shown.forward) {
      const place = T.item(id)?.place;
      if (place) offset(id, 0, -place.w * 0.2);
    }
  }
  function open(fight) {
    it = fight;
    picked = aimed = null;
    shown = { dies: [], forward: [] };
    paint();
  }
  function close() {
    if (!it) return;
    for (const target of it.targets()) target.el?.classList.remove("is-open", "is-aimed");
    it = picked = aimed = null;
    shown = { dies: [], forward: [] };
    life(null);
    paint();
  }
  // What the fight would lead to: who dies, who steps forward, the life that would be left.
  function show({ dies = [], forward = [], left = null } = {}) {
    shown = { dies, forward };
    life(left);
    paint();
  }

  /* ---- The gesture ---- */

  // A creature of the person was clicked or touched.
  function touch(id) {
    if (!it || !inField(id) || !it.can(id)) return false;
    if (it.at(id) != null) it.back(id);
    else if (aimed != null && it.fits(id, aimed)) it.send(id, aimed);
    else {
      const open = fitting(id);
      if (open.length === 1) it.send(id, open[0].key);
      else return ((picked = picked === id ? null : id), paint(), true);
    }
    picked = aimed = null;
    paint();
    return true;
  }
  // What it may go at was clicked or touched.
  function aim(key) {
    if (!it) return false;
    if (picked != null && it.fits(picked, key)) {
      it.send(picked, key);
      picked = null;
    } else if (
      picked == null &&
      [...T.items.keys()].some((id) => inField(id) && it.can(id) && it.at(id) == null && it.fits(id, key))
    )
      aimed = aimed === key ? null : key;
    else return false;
    paint();
    return true;
  }
  function light(el) {
    if (lit === el) return;
    lit?.classList.remove("is-target");
    lit = el;
    lit?.classList.add("is-target");
  }
  function dropAt(id, x, y) {
    const fight = it || api.idle?.();
    if (!fight || id == null || !inField(id) || !fight.can(id)) return void light(null);
    const target = fight
      .targets()
      .filter((each) => each.box && inside(each.box, x, y) && fight.fits(id, each.key))
      .sort((a, b) => (a.rank || 0) - (b.rank || 0))[0];
    light(target?.el || null);
    return target
      ? {
          zone: "mode",
          key: target.key,
          run() {
            if (fight.at(id) != null) fight.back(id);
            fight.send(id, target.key);
            picked = aimed = null;
            paint();
          },
        }
      : null;
  }
  function cancel() {
    if (picked == null && aimed == null) return false;
    picked = aimed = null;
    paint();
    return true;
  }

  /* ---- What moves ---- */

  // A point of the screen, in the measures of a card that is turned and scaled.
  function local(place, dx, dy) {
    const a = (-(place.r || 0) * Math.PI) / 180,
      s = place.w / T.BASE;
    return [(dx * Math.cos(a) - dy * Math.sin(a)) / s, (dx * Math.sin(a) + dy * Math.cos(a)) / s];
  }
  // Keeps a card of the person a little away from its place, without the table knowing.
  function offset(id, dx, dy) {
    const item = T.item(id),
      old = offsets.get(id);
    if (!item) return void offsets.delete(id);
    const [x, y] = local(item.place, dx, dy),
      to = dx || dy ? `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)` : "none";
    if ((old?.to || "none") === to) return;
    const from = old ? getComputedStyle(item.el).transform : "none";
    old?.run.cancel();
    const run = item.el.animate([{ transform: from }, { transform: to }], {
      duration: F.isCalm() ? 0 : F.ms(180),
      easing: S,
      fill: "forwards",
    });
    if (to === "none") {
      offsets.delete(id);
      run.onfinish = () => run.cancel();
    } else offsets.set(id, { to, run });
  }
  /* A blow: the card draws back a little, goes as far as (dx, dy) and comes back. It answers
   * when it lands. With less motion it does not travel; it dims and lights where it is. */
  function strike(el, place, dx, dy, wait = 0) {
    if (F.isCalm()) {
      el.animate([{ opacity: 1 }, { opacity: 0.45 }, { opacity: 1 }], { duration: 280, delay: wait });
      return F.wait(wait + 140);
    }
    const [x, y] = local(place, dx, dy),
      at = (k) => `translate(${(x * k).toFixed(1)}px, ${(y * k).toFixed(1)}px)`;
    el.animate(
      [
        { transform: at(0), easing: S },
        { transform: at(-0.1), offset: 0.18, easing: E },
        { transform: at(1), offset: 0.42 },
        { transform: at(1), offset: 0.5, easing: S },
        { transform: at(0) },
      ],
      { duration: F.ms(380), delay: F.ms(wait), composite: "add" },
    );
    return F.wait(wait + 380 * 0.42);
  }
  // What a blow took is written beside the number for a moment. How the number itself
  // answers is the table's.
  function hit(el, n) {
    const { left, top, width, height } = el.getBoundingClientRect(),
      lost = document.createElement("b");
    lost.className = "mz-lost";
    lost.textContent = "\u2212" + n;
    lost.style.left = left + width / 2 + "px";
    lost.style.top = (top > 90 ? top - 4 : top + height + 26) + "px";
    root.append(lost);
    const run = lost.animate(
      F.isCalm()
        ? [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }]
        : [
            { opacity: 0, translate: "-50% -40%" },
            { opacity: 1, translate: "-50% -100%", offset: 0.18 },
            { opacity: 1, translate: "-50% -120%", offset: 0.75 },
            { opacity: 0, translate: "-50% -135%" },
          ],
      { duration: 1100, easing: "ease-out" },
    );
    run.onfinish = run.oncancel = () => lost.remove();
  }
  // The life the person would be left with, beside the one they have.
  function life(left) {
    ahead.hidden = left == null;
    if (left == null) return;
    const { left: x, top: y, width, height } = document.getElementById("play-life-now").getBoundingClientRect();
    ahead.textContent = "\u2192\u2009" + left;
    // Over the number where there is room. In the bar of a phone, or between the two
    // buttons of a column, there is none: it goes on the first corner of the other mat.
    const group = document.getElementById("play-life-now").parentElement.getBoundingClientRect(),
      far = (y <= 90 || group.height > group.width) && PlayStage.boxes()?.far;
    ahead.style.left = (far ? Math.max(far.x + 14 + ahead.offsetWidth / 2, x + width / 2) : x + width / 2) + "px";
    ahead.style.top = (far ? far.y + 14 + ahead.offsetHeight : y - 4) + "px";
  }

  const api = {
    open,
    close,
    show,
    touch,
    aim,
    dropAt,
    dropEnd: () => light(null),
    cancel,
    strike,
    hit,
    paint,
    idle: null,
    isOpen: () => !!it,
    get picked() {
      return picked;
    },
  };
  return api;
})();
