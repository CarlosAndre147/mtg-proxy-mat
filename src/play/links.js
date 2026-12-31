/* What ties one card to another on the table: who blocks whom, what goes at what, and what the
 * card that was taken is looking for. It is a thread, of the make of the seam around the mat:
 * basted in long stitches while nothing is decided, a whole cord once it is, and ending in the
 * triangle a tailor sews where a seam has to hold. One place draws all of them, whoever asks.
 *
 *   PlayLinks.set(name, list, { over, time, still })
 *                                     the ties of one part of the game, all of them each time:
 *                                     over which cards they lie (a z-index), and how long the
 *                                     cards they go along with take to get to their places
 *   PlayLinks.clear(name)             none
 *   PlayLinks.aim({ from, to })       the one that follows the pointer, from a list of cards to
 *                                     a point or to a card; aim(null) lets go
 *   PlayLinks.follow()                the table moved under them
 *   PlayLinks.around                  functions that give the places of the cards a thread
 *                                     would rather not cross
 *
 * A tie is { from, to, loose, soft, foe, across, after }: `from` and `to` are places, or functions that
 * give one, and carry the `key` of the card. `loose` is not enough yet, `soft` steps back for the
 * others, `foe` is somebody else's thread, `across` is for mats that lie side by side, and a
 * new one waits `after` ms before it is sewn, for the card it leaves from to get there. A `to`
 * may be a point, with no size. */
window.PlayLinks = (() => {
  const W = PlayThread,
    T = PlayTable,
    NS = "http://www.w3.org/2000/svg",
    root = document.getElementById("play-mat"),
    calm = matchMedia("(prefers-reduced-motion: reduce)"),
    EASE = "cubic-bezier(0.3, 0.7, 0.2, 1)",
    // In ms. The table moves a card in 220, and what is tied to it goes along.
    TIME = { sew: 200, shift: 220, snap: 90, fade: 120 },
    OVER = 980; // under the bars and over the cards of the mats
  const groups = new Map(),
    moving = new Set(),
    around = [
      () =>
        [...T.items.values()]
          .filter(({ id, place, held }) => place && !held && T.zoneOf(id) === "battlefield")
          .map(({ id, place }) => ({ ...place, key: id })),
    ];
  let last = null; // the thread that was let go of, for the tie that comes of it

  const make = (name, className, parent) => {
      const el = document.createElementNS(NS, name);
      if (className) el.setAttribute("class", className);
      parent?.append(el);
      return el;
    },
    placeOf = (end) => (typeof end === "function" ? end() : end),
    f = (n) => Math.round(n * 100) / 100;
  // As thick as the cards at its ends ask for.
  const thick = (...ends) => {
    const w = Math.min(...ends.map((end) => end?.w || Infinity));
    return Number.isFinite(w) ? Math.max(2.6, Math.min(w * 0.032, 4.6)) : 4;
  };
  const headOf = (w) => ({ long: w * 3.5, half: w * 1.9 });

  function group(name, over = OVER) {
    let it = groups.get(name);
    if (!it) {
      const svg = make("svg", "play-links");
      svg.setAttribute("aria-hidden", "true");
      svg.dataset.links = name;
      groups.set(name, (it = { svg, ties: new Map(), sheaves: new Map() }));
      root.append(svg);
    }
    it.svg.style.zIndex = over;
    return it;
  }
  // Those that go at the same card are drawn as one: every edge under every thread.
  function sheaf(it, key) {
    let one = it.sheaves.get(key);
    if (!one) {
      const el = make("g", "", it.svg);
      it.sheaves.set(key, (one = { el, edges: make("g", "", el), threads: make("g", "", el) }));
    }
    return one;
  }

  /* ---- One of them ---- */

  function draw(tie) {
    const { way, w, part = 1 } = tie,
      head = headOf(w),
      now = part < 1 ? W.until(way, part, head.long) : way,
      d = W.write(now),
      [start] = now.cubics[0],
      turn = `translate(${f(now.tip.x)} ${f(now.tip.y)}) rotate(${f((now.turn * 180) / Math.PI)})`;
    const { edge, body, twist, knots, heads, ribs } = tie.parts;
    for (const path of [edge, body, twist]) path.setAttribute("d", d);
    // Following the pointer the stitches are pulled out of the card; still, they fit whole.
    let sewn = "none",
      off = 0;
    if (tie.loose) {
      const length = W.length(now),
        step = { dash: w * 2.7, gap: w * 2 },
        { dash, gap } = tie.pulled || part < 1 ? step : W.stitches(length, step.dash, step.gap);
      sewn = `${f(Math.max(0.01, dash - w))} ${f(gap + w)}`;
      off = tie.pulled ? -((length - dash + w / 2) % (dash + gap)) : -w / 2;
    }
    for (const path of [edge, body]) {
      path.style.strokeDasharray = sewn;
      path.style.strokeDashoffset = f(off);
    }
    edge.style.strokeWidth = f(w + 2.4);
    body.style.strokeWidth = f(w);
    twist.style.strokeWidth = f(w);
    twist.style.strokeDasharray = `${f(w * 0.24)} ${f(w * 0.46)}`;
    for (const knot of knots) {
      knot.setAttribute("cx", f(start.x));
      knot.setAttribute("cy", f(start.y));
    }
    knots[0].setAttribute("r", f(w * 0.95 + 1.2));
    knots[1].setAttribute("r", f(w * 0.95));
    const { long, half } = head,
      triangle = `M0 0L${f(-long)} ${f(-half)}V${f(half)}Z`;
    for (const each of heads) {
      each.setAttribute("d", triangle);
      each.setAttribute("transform", turn);
    }
    // The threads of the triangle go from its base to its point, one side after the other.
    ribs.setAttribute(
      "d",
      [-0.5, 0, 0.5].map((k) => `M${f(-long + w * 0.1)} ${f(half * k * 1.15)}L${f(-w * 0.9)} ${f(half * k * 0.18)}`).join(""),
    );
    ribs.setAttribute("transform", turn);
    ribs.style.strokeWidth = f(w * 0.16);
  }
  function create(it, name, key, into) {
    const own = sheaf(it, into),
      under = make("g", "", own.edges),
      over = make("g", "", own.threads),
      edge = make("path", "play-link-edge", under),
      knot = make("circle", "play-link-edge is-full", under),
      headEdge = make("path", "play-link-edge is-full is-head", under),
      body = make("path", "play-link-thread", over),
      twist = make("path", "play-link-twist", over),
      dot = make("circle", "play-link-thread is-full", over),
      head = make("path", "play-link-thread is-full is-head", over),
      ribs = make("path", "play-link-ribs", over);
    const tie = { key, into, name, els: [under, over], parts: { edge, body, twist, ribs, knots: [knot, dot], heads: [headEdge, head] } };
    it.ties.set(key, tie);
    return tie;
  }
  function dress(tie, { loose = false, soft = false, foe = false }) {
    tie.loose = loose;
    for (const el of tie.els) {
      el.classList.toggle("is-loose", loose);
      el.classList.toggle("is-soft", soft);
      el.classList.toggle("is-foe", foe);
    }
  }
  function remove(tie, atOnce) {
    const it = groups.get(tie.name);
    it.ties.delete(tie.key);
    moving.delete(tie);
    const end = () => {
      for (const el of tie.els) el.remove();
      const own = it.sheaves.get(tie.into);
      if (own && !own.threads.childNodes.length) (own.el.remove(), it.sheaves.delete(tie.into));
    };
    if (atOnce || calm.matches) return end();
    const run = tie.els.map((el) => el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: TIME.fade, fill: "forwards" }))[0];
    run.onfinish = run.oncancel = end;
    return end;
  }

  /* ---- Movement ---- */

  /* The clock of each one is an animation of the browser that moves nothing, so that it can be
   * stopped and walked through like the others of the table (modes/film.js). */
  function go(tie, duration, step, delay = 0) {
    tie.clock?.cancel();
    if (calm.matches) return void step(1);
    const clock = (tie.clock = tie.els[1].animate([], { duration, delay, easing: EASE, fill: "both" }));
    tie.step = (done) => step(done ? 1 : clock.effect.getComputedTiming().progress ?? 0);
    tie.step();
    if (!moving.size) requestAnimationFrame(tick);
    moving.add(tie);
  }
  function tick() {
    for (const tie of moving) {
      const done = tie.clock.playState === "finished" || tie.clock.playState === "idle";
      tie.step(done);
      if (done) moving.delete(tie);
    }
    if (moving.size) requestAnimationFrame(tick);
  }
  function lead(tie, way, duration = TIME.shift) {
    const from = tie.way;
    if (!from || !duration) {
      tie.clock?.cancel();
      moving.delete(tie);
      tie.way = tie.goal = way;
      tie.part = 1;
      return draw(tie);
    }
    if (tie.goal && W.write(tie.goal) === W.write(way) && moving.has(tie)) return;
    tie.goal = way;
    if (W.write(from) === W.write(way) && !moving.has(tie)) return draw(tie);
    const part = tie.part ?? 1;
    go(tie, duration, (k) => {
      tie.way = W.blend(from, way, k);
      tie.part = part + (1 - part) * k;
      draw(tie);
    });
  }

  /* ---- All of them ---- */

  function wayOf(from, to, w, across) {
    const past = around.flatMap((list) => list()).filter(({ key }) => key !== from.key && key !== to.key);
    return W.join(from, to, { point: headOf(w).long, past, across, within: { x: 0, y: 0, w: root.clientWidth, h: root.clientHeight } });
  }
  function set(name, list, { over, time = TIME.shift, still = false } = {}) {
    if (!list.length && !groups.has(name)) return;
    const it = group(name, over),
      seen = new Set();
    it.list = list;
    for (const each of list) {
      const from = placeOf(each.from),
        to = placeOf(each.to);
      if (!from || !to) continue;
      const key = `${from.key}>${to.key}`,
        w = thick(from, to);
      seen.add(key);
      let tie = it.ties.get(key);
      const fresh = !tie;
      tie ||= create(it, name, key, to.key);
      tie.w = w;
      dress(tie, each);
      const way = wayOf(from, to, w, each.across);
      if (!fresh) lead(tie, way, still ? 0 : time);
      else if (last?.has(from.key)) {
        // It is already there, and only goes to where the cards are now.
        const { way: old, end } = last.get(from.key);
        end?.();
        tie.way = old;
        lead(tie, way, time);
      } else {
        tie.way = tie.goal = way;
        if (still) draw(tie);
        else {
          go(
            tie,
            TIME.sew,
            (k) => {
              tie.part = Math.max(0.02, k);
              draw(tie);
            },
            each.after,
          );
          // Until then it is not there. With less motion it only comes in.
          if (each.after)
            for (const el of tie.els)
              el.animate(calm.matches ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0 }, { opacity: 0 }], {
                duration: calm.matches ? TIME.fade : each.after,
              });
        }
      }
    }
    for (const [key, tie] of [...it.ties]) if (!seen.has(key)) remove(tie, still);
  }
  const clear = (name) => groups.has(name) && set(name, []);
  function follow() {
    for (const [name, { list }] of groups) if (list?.length) set(name, list, { still: true });
  }

  /* The one that follows the pointer. `from` is a list of places, `to` a point or the place of a
   * card, where it goes by itself. */
  let on = null; // the key of the card it holds to
  function aim(what) {
    const it = groups.get("aim") || (what && group("aim", 1440));
    if (!what) {
      on = null;
      if (!it?.ties.size) return;
      last = new Map([...it.ties].map(([key, tie]) => [key, { way: tie.way, end: remove(tie) }]));
      setTimeout(() => (last = null));
      return;
    }
    const { from, to, foe = false, across } = what,
      held = to.w ? to.key : null,
      changes = held !== on,
      seen = new Set();
    on = held;
    for (const each of from) {
      if (held && !changes && it.ties.has(each.key)) {
        seen.add(each.key); // it is there already
        continue;
      }
      const w = thick(each),
        way = held ? wayOf(each, to, w, across) : W.reach(each, to, { point: headOf(w).long });
      if (!way) continue;
      seen.add(each.key);
      let tie = it.ties.get(each.key);
      const fresh = !tie;
      tie ||= create(it, "aim", each.key, "aim");
      Object.assign(tie, { w, pulled: !held });
      dress(tie, { loose: !held, foe });
      if (fresh || !changes) {
        // Going back to the pointer, it gets there on the way.
        if (moving.has(tie)) tie.aimed = way;
        else lead(tie, way, 0);
      } else {
        const start = tie.way;
        tie.aimed = way;
        go(tie, TIME.snap, (k) => {
          tie.way = W.blend(start, tie.aimed, k);
          draw(tie);
        });
      }
    }
    for (const [key, tie] of [...it.ties]) if (!seen.has(key)) remove(tie, true);
  }
  function shut() {
    for (const { svg } of groups.values()) svg.remove();
    groups.clear();
    moving.clear();
    last = on = null;
  }
  return { TIME, set, clear, aim, follow, shut, around, thick, isAiming: () => !!groups.get("aim")?.ties.size };
})();
