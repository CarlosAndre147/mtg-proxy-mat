/* The ghost at the table. What it does is already in the game as questions (play/ghost.js);
 * this file lays each one on the table as what it is: the card it was done with, leaning
 * against what it points at, with the two answers there are. Nothing waits for it. The table
 * goes on working around the card, and the next turn takes yes for an answer.
 *
 * Every movement is an animation of the browser, a function of its own time, and whoever acts
 * again in the middle of one sends the card on from where it is. Its rows in the sheet are in
 * ghost-setup.js, which is there before anybody chooses it. */
(() => {
  const G = PlayGhost,
    Pool = PlayGhostCards,
    P = PlayGhostPlace,
    T = PlayTable,
    F = PlayFilm,
    { make, icon } = PlayMenu,
    root = document.getElementById("play-mat"),
    BASE = T.BASE,
    HIGH = BASE * PlayLayout.TALL,
    S = "cubic-bezier(0.3, 0.7, 0.2, 1)",
    E = "cubic-bezier(0.2, 0, 0.1, 1)",
    // In ms.
    TIME = { come: 260, lit: 120, hit: 100, back: 120, shift: 220, leave: 200, fade: 140, fall: 220 },
    LEAN = 6; // degrees

  const layer = make("div", "gh-layer"),
    slip = make("div", "gh-slip paper"),
    what = make("div", "gh-what"),
    yes = make("button", "gh-yes"),
    no = make("button", "gh-no keycap"),
    attack = make("div", "gh-attack paper"),
    say = make("p", "sr-only");
  what.append(make("b"), make("span"));
  for (const button of [yes, no]) button.type = "button";
  yes.setAttribute("aria-keyshortcuts", "R");
  no.setAttribute("aria-keyshortcuts", "X");
  slip.setAttribute("role", "group");
  attack.setAttribute("role", "group");
  say.setAttribute("role", "status");
  slip.append(what, yes, no);
  slip.hidden = attack.hidden = true;
  layer.append(slip, attack, say);
  root.querySelector(".play-stage").after(layer);

  const cards = new Map(), // id of the question -> its card on the table
    edits = new Map(); // what the person changed in it: the cards, or how much
  let front = null, // the one that is whole
    spot = null, // where it lies, kept while nothing asks it to move
    striking = null, // the answer that lands with the blow
    told = "",
    noted = null, // the question the first words of it are about
    attacks = null, // the attack that is on the table
    beside = null; // and where its number is

  const game = () => PlayUI.game,
    here = () => PlayUI.isOpen() && !!game().ghost && !PlayPlan.isOver(game()),
    calm = () => T.isCalm(),
    asks = (now = game()) => now.ghost?.asks || [],
    find = (id) => asks().find((each) => each.id === id),
    // Those with a card. One whose targets are all gone has nothing left to ask: the next
    // turn forgets it, and undoing brings it back.
    open = (now = game()) =>
      asks(now).filter((each) => each.card && (!each.ids.length || G.choices(now, each).length)),
    chosen = (each) => {
      const can = G.choices(game(), each),
        ids = (edits.get(each.id) ?? each.ids).filter((id) => can.includes(id));
      // Whoever plays the card that was going to be thrown away throws another one.
      if (each.among) ids.push(...can.filter((id) => !ids.includes(id)).slice(0, each.ids.length - ids.length));
      return ids;
    },
    touched = (each) => edits.has(each.id) || (!!each.among && chosen(each).join() !== each.ids.join());

  /* ---- A card of its own ---- */

  const put = (el, { x, y, w, r = 0 }) => {
    el.style.translate = `${(x - BASE / 2).toFixed(2)}px ${(y - HIGH / 2).toFixed(2)}px`;
    el.style.rotate = r + "deg";
    el.style.scale = (w / BASE).toFixed(4);
    el.style.setProperty("--s", (w / BASE).toFixed(4));
  };
  const at = (x, y) => `${(x - BASE / 2).toFixed(2)}px ${(y - HIGH / 2).toFixed(2)}px`,
    above = ({ w }) => -(w * PlayLayout.TALL) / 2 - w * 0.2; // out of the window, over its upper edge
  function lay(each) {
    const el = make("button", "gh-card"),
      face = make("span", "play-face"),
      def = Pool.defOf(each.card);
    el.type = "button";
    el.setAttribute("aria-label", each.card);
    el.append(face);
    PlayImages.fill(face, def, 0);
    const item = { id: each.id, el, def, place: null };
    el.addEventListener("click", () => {
      if (front !== each.id) return void ((front = each.id), draw());
      PlayBig.read("ghost:" + each.id, def, 0, item.place);
    });
    cards.set(each.id, item);
    layer.append(el);
    return item;
  }
  // Goes to a place: from over the table the first time, and from where it is the others.
  function go(item, place) {
    const { el } = item,
      old = item.place;
    if (old && ["x", "y", "w", "r"].every((key) => Math.abs(old[key] - place[key]) < 0.5)) return;
    const from = getComputedStyle(el);
    const start = old
      ? { translate: from.translate, rotate: from.rotate, scale: from.scale }
      : { translate: at(place.x, above(place)), rotate: "0deg" };
    for (const run of el.getAnimations()) run.cancel();
    put(el, (item.place = place));
    if (calm()) return void el.animate([{ opacity: 0 }, { opacity: 1 }], TIME.fade);
    el.animate([start, {}], { duration: old ? TIME.shift : TIME.come, easing: S });
  }
  // Out by where it came. One that did something touches its target first.
  function leave(item, { hits = false } = {}) {
    const { el, place } = item;
    cards.delete(item.id);
    el.inert = true;
    el.classList.add("is-leaving");
    if (!place) return el.remove();
    const { struck } = item; // it has just touched it, and only has to go
    let run;
    if (calm()) run = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: TIME.fade, fill: "forwards" });
    else {
      const start = getComputedStyle(el).translate,
        to = struck ? { x: 0, y: 0 } : !hits ? null : item.to ? P.reach(place, item.to) : { x: 0, y: 12 },
        first = struck ? TIME.back : hits ? TIME.hit : 0,
        all = first + TIME.leave;
      for (const each of el.getAnimations()) each.cancel();
      run = el.animate(
        [
          { translate: start, easing: struck ? S : E },
          ...(to ? [{ translate: at(place.x + to.x, place.y + to.y), offset: first / all, easing: E }] : []),
          { translate: at(place.x, above(place)) },
        ],
        { duration: all, fill: "forwards" },
      );
    }
    run.onfinish = run.oncancel = () => el.remove();
  }
  // The blow: it touches the target, and stays a little back from it.
  function strike(item) {
    const { el, place, to } = item;
    if (calm()) return;
    const by = to ? P.reach(place, to) : { x: 0, y: 12 },
      far = Math.hypot(by.x, by.y),
      back = to ? Math.max(0, far - 8) / far : 0;
    for (const run of el.getAnimations()) run.finish();
    item.struck = true;
    put(el, (item.place = { ...place, x: place.x + by.x * back, y: place.y + by.y * back }));
    el.animate(
      [
        { translate: at(place.x, place.y), easing: E },
        { translate: at(place.x + by.x, place.y + by.y), offset: TIME.hit / (TIME.hit + TIME.back), easing: S },
        { translate: at(item.place.x, item.place.y) },
      ],
      F.ms(TIME.hit + TIME.back),
    );
  }

  /* ---- Where everything lies ---- */

  const shape = () => {
    const { how, W } = T.boxes();
    return how === "upright" && W <= 760 ? "strip" : how === "lying" ? "lying" : "beside";
  };
  const boxOf = (el) => {
    const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect();
    return { x, y, w, h };
  };
  const seen = (id) => {
    const place = T.item(id)?.place;
    return place && { x: place.x, y: place.y, w: place.w, r: place.r };
  };
  // What is on the table, but for the ones it points at.
  function around(ids) {
    const list = [];
    for (const [id, { place }] of T.items)
      if (place && !ids.includes(id) && ["battlefield", "stack"].includes(T.zoneOf(id))) list.push(P.around(place));
    // What another way of playing keeps on the table to be touched.
    for (const el of root.querySelectorAll("[data-keep-clear]")) if (el.offsetWidth) list.push(boxOf(el));
    return list;
  }
  function placeAll(list) {
    const each = list.find(({ id }) => id === front),
      how = shape(),
      { field, touch } = T.boxes(),
      ids = chosen(each),
      places = ids.map(seen).filter(Boolean),
      one = ids.length === 1 && places[0],
      targets = places.map(P.around),
      others = around(ids),
      behind = list.length - 1,
      tipOf = (w) => Math.max(touch ? 34 : 24, w * 0.18); // what shows of one that is behind: its name
    slip.dataset.how = how;
    // Its words are only needed where the table does not show them.
    what.hidden = how === "beside" && (places.length > 0 || !ids.length);
    let place, tip;
    if (how === "strip") {
      const cloth = boxOf(root.querySelector(".play-cloth")),
        edge = 8,
        w = 104,
        lean = P.around({ x: 0, y: 0, w, r: LEAN });
      tip = tipOf(w);
      slip.style.cssText = `left:${cloth.x + edge}px;top:0;width:${cloth.w - edge * 2}px;--card:${Math.ceil(lean.w + 14)}px`;
      const h = slip.offsetHeight,
        up = lean.h - h + 8 + behind * tip, // the card stands out over its strip
        // It may also lie over the piles, between the mat and the buttons: with a horde there is
        // no room on the mat, and the lands are what somebody answers with.
        foot = boxOf(root.querySelector(".play-turns")).y - 4,
        area = { x: cloth.x + edge, y: cloth.y + edge, w: cloth.w - edge * 2, h: foot - cloth.y - edge },
        piles = [...root.querySelectorAll(".play-place")].filter((el) => el.offsetWidth).map(boxOf);
      const y = keep(each, how, targets, () => {
        const low = area.y + area.h - h,
          high = area.y + Math.max(0, up);
        let best = null;
        for (let top = low; top >= high; top -= 6) {
          const own = { x: area.x, y: top, w: area.w, h },
            stands = { x: area.x, y: top - up, w: lean.w + 8, h: up },
            over = (boxes) =>
              boxes.reduce((sum, to) => sum + (P.shared(own, to) + P.shared(stands, to)) / (to.w * to.h), 0),
            cost = over(targets) * 8 + over(others) + over(piles) * 0.5 + ((low - top) / area.h) * 2.4;
          if (!best || cost < best.cost - 1e-6) best = { cost, x: area.x, y: top, w: area.w, h };
        }
        return best;
      }).y;
      slip.style.top = y + "px";
      place = { x: area.x + 6 + lean.w / 2, y: y + h - 6 - lean.h / 2, w, r: LEAN };
    } else {
      const w =
          how === "lying"
            ? 88
            : Math.min(T.boxes().how === "wide" ? 200 : 180, Math.max(110, (field.h - 60 - behind * 36) / 1.52)),
        lean = P.around({ x: 0, y: 0, w, r: LEAN });
      tip = tipOf(w);
      slip.style.cssText = how === "lying" ? "" : `min-width:${Math.round(w)}px`;
      const under = how === "lying" ? { w: 0, h: 0 } : { w: slip.offsetWidth, h: slip.offsetHeight + 4 },
        wide = Math.max(lean.w, under.w),
        high = lean.h + under.h + behind * tip,
        // A sweeper is for the whole table: it lies in the middle of its upper edge.
        near =
          targets.length && each.kind !== "wipe"
            ? P.whole(targets)
            : { x: field.x + field.w / 2, y: field.y, w: 0, h: 0 },
        found = keep(each, how, targets, () => ({
          ...P.find({
            area: field,
            w: wide,
            h: high,
            near,
            targets,
            others,
          }),
          w: wide,
          h: high,
        }));
      place = { x: found.x + wide / 2, y: found.y + behind * tip + lean.h / 2, w };
      place.r = one && one.x < place.x ? -LEAN : LEAN;
      if (how === "beside") {
        slip.style.left = Math.round(found.x + (wide - under.w) / 2) + "px";
        slip.style.top = Math.round(found.y + high - under.h + 4) + "px";
      }
    }
    const item = cards.get(front),
      coming = !item.place;
    item.to = one || null;
    go(item, place);
    item.el.style.zIndex = 1450;
    // The others wait behind it, each with its tip in sight.
    list
      .filter(({ id }) => id !== front)
      .reverse()
      .forEach(({ id }, i) => {
        const other = cards.get(id);
        other.to = null;
        go(other, { ...place, y: place.y - (i + 1) * tip, x: place.x - (i + 1) * 3, r: place.r - (i + 1) * 1.5 });
        other.el.style.zIndex = 1449 - i;
      });
    tie(place, one && { ...one, key: ids[0] });
    slip.style.opacity = "";
    if (coming) appear(slip, TIME.come - 40);
    return coming;
  }
  // The place of the answer does not change by itself: only for another question, another
  // window, or a target that it came to cover.
  function keep(each, how, targets, look) {
    const size = [innerWidth, innerHeight, T.boxes().field.w, T.boxes().field.y, open().length].join(),
      key = [each.id, how, size, what.hidden, slip.offsetHeight].join("|"),
      covers = spot && targets.some((to) => P.shared(spot.box, to) > to.w * to.h * 0.12);
    if (spot?.key !== key || (covers && !touched(each))) spot = { key, box: look() };
    return spot.box;
  }
  function appear(el, wait = 0) {
    el.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: calm() ? TIME.fade : 80,
      delay: calm() ? 0 : wait,
      fill: "backwards",
    });
  }
  // The thread that says which one it is.
  const tie = (from, to) =>
    PlayLinks.set("ghost", to ? [{ from: { ...from, key: "ghost:" + front }, to, foe: true }] : [], { over: 1440 });

  /* ---- What is on the table ---- */

  const listed = (ids) => {
    const names = [...new Set(ids.map((id) => PlayWords.nameOf(game(), id)))];
    return names.slice(0, 2).join(", ") + (names.length > 2 ? ` +${names.length - 2}` : "");
  };
  function draw() {
    if (!here() || game().step === "opening") return clear();
    const list = open(),
      still = new Set(list.map(({ id }) => id));
    for (const id of edits.keys()) if (!find(id)) edits.delete(id);
    for (const item of [...cards.values()]) if (!still.has(item.id)) leave(item, { hits: false });
    let fresh = false;
    for (const each of list)
      if (!cards.has(each.id)) {
        lay(each);
        front = each.id;
        fresh = true;
      }
    if (!still.has(front)) front = list.at(-1)?.id ?? null;
    slip.hidden = !front;
    const each = front && find(front);
    let coming = false;
    if (!front) {
      PlayLinks.clear("ghost");
      spot = null;
      told = "";
    } else {
      const ids = chosen(each),
        nothing = !each.ids.length;
      what.firstChild.textContent = each.card;
      // Several of them are told by their edges, and one alone also by its name.
      what.lastChild.textContent = ids.length === 1 || !ids.every((id) => T.item(id)) ? listed(ids) : "";
      slip.setAttribute("aria-label", each.card);
      yes.textContent = t("ghost.resolve");
      no.textContent = t("ghost.counter");
      // It looked at the hand and found nothing: there is only one thing to say.
      no.hidden = nothing;
      coming = placeAll(list);
      const words = [each.card, listed(ids)].filter(Boolean).join(", ");
      if (fresh && words !== told) say.textContent = `${words}. ${yes.textContent}, R. ${nothing ? "" : no.textContent + ", X."}`;
      told = words;
    }
    paint(list, coming);
    drawAttack();
    introduce();
    // The cards it holds come before they are needed.
    PlayImages.ahead(
      game()
        .ghost.rivals.flatMap(({ hand }) => hand)
        .filter((name) => !game().ghost.off.includes(Pool.find(name).kind))
        .map(Pool.defOf),
    );
  }
  // The ones that are hit, one after the other from the left.
  function paint(list, coming) {
    const hit = new Map(),
      may = new Set();
    for (const each of list) {
      const own = each.id === front;
      if (own) for (const id of G.choices(game(), each)) may.add(id);
      for (const id of chosen(each)) if (own || !hit.has(id)) hit.set(id, own);
    }
    const order = [...hit.keys()].sort((a, b) => (seen(a)?.x || 0) - (seen(b)?.x || 0)),
      step = Math.min(40, TIME.lit / Math.max(1, order.length));
    for (const [id, { el }] of T.items) {
      const on = hit.has(id);
      if (on && !el.classList.contains("gh-hit"))
        el.style.setProperty("--gh-wait", (coming && !calm() ? TIME.come : 0) + Math.round(order.indexOf(id) * step) + "ms");
      el.classList.toggle("gh-hit", on);
      el.classList.toggle("gh-also", on && !hit.get(id));
      if (may.has(id)) el.setAttribute("aria-pressed", String(on && hit.get(id)));
      else if (el.dataset.ghost) el.removeAttribute("aria-pressed");
      if (may.has(id)) el.dataset.ghost = "";
      else delete el.dataset.ghost;
    }
  }

  /* ---- An attack: a number beside the life ---- */

  const less = make("button", "icon-button"),
    much = make("button", "gh-much"),
    more = make("button", "icon-button");
  for (const button of [less, much, more]) button.type = "button";
  less.innerHTML = icon("M5 12h14");
  more.innerHTML = icon("M5 12h14M12 5v14");
  much.innerHTML = icon(PlayGhostUI.icons.attack) + "<b></b>";
  attack.append(less, much, more);
  const byOf = (each) => edits.get(each.id) ?? each.by;
  function drawAttack() {
    const each = asks().findLast((one) => one.kind === "attack");
    if (!each) {
      attack.hidden = true;
      attacks = beside = null;
      return;
    }
    const n = byOf(each),
      number = much.lastChild,
      old = number.textContent,
      came = attacks !== each.id;
    attacks = each.id;
    attack.hidden = false;
    number.textContent = n;
    if (!came && old !== String(n)) T.beat(number, 1.18);
    less.disabled = n < 1;
    attack.setAttribute("aria-label", t("ghost.attack", { n }));
    // What each one does, and not only what it is: the number is what gets through.
    much.title = plural("ghost.take", n, { n });
    much.setAttribute("aria-label", much.title);
    for (const [button, key] of [[less, "ghost.less"], [more, "ghost.more"]]) {
      button.title = t(key);
      button.setAttribute("aria-label", button.title);
    }
    const life = boxOf(root.querySelector(".play-life")),
      how = T.boxes().how,
      w = attack.offsetWidth,
      h = attack.offsetHeight;
    attack.dataset.how = how;
    // Over the life at the foot of a wide table, under it in the bar, beside it in a column.
    let x = life.x + (life.w - w) / 2,
      y = life.y - h - 6;
    if (how === "upright") y = life.y + life.h + 6;
    if (how === "lying") {
      x = life.x + life.w + 8;
      y = life.y + (life.h - h) / 2;
    }
    const { x: left, y: top } = stand(each, { x, y }, w, h);
    attack.style.left = Math.round(left) + "px";
    attack.style.top = Math.round(top) + "px";
    if (came) {
      say.textContent = `${t("ghost.attack", { n })}.`;
      if (calm()) appear(attack);
      else
        attack.animate([{ opacity: 0, translate: "0 -10px" }, { opacity: 1, translate: "0 0" }], {
          duration: 180,
          easing: S,
        });
    }
  }
  // As near to that as there is a place with no card and no button under it. It stays there
  // until something comes to lie under it.
  function stand({ id }, want, w, h) {
    const sizes = [id, innerWidth, innerHeight, w, h, want.x, want.y].map((n) => (n.toFixed ? Math.round(n) : n)).join(),
      boxesOf = (what) => [...root.querySelectorAll(what)].filter((el) => el.checkVisibility()).map(boxOf),
      others = boxesOf(".mz-card, [data-keep-clear], [data-under-bar], .play-bar, .play-life, .play-turns, .play-tools, .play-log");
    for (const [key, { place }] of T.items)
      if (place && ["battlefield", "stack", "hand"].includes(T.zoneOf(key))) others.push(P.around(place));
    if (front) {
      others.push(P.around(cards.get(front).place));
      others.push({ x: slip.offsetLeft, y: slip.offsetTop, w: slip.offsetWidth, h: slip.offsetHeight });
    }
    if (beside?.sizes !== sizes || others.some((box) => P.shared(box, { ...beside, w, h })))
      beside = {
        sizes,
        ...P.aside({
          area: { x: 6, y: 6, w: innerWidth - 12, h: innerHeight - 12 },
          w,
          h,
          want,
          others,
          light: boxesOf(".play-place, .mz-spot, .mz-name"),
        }),
      };
    return beside;
  }
  function parry(by) {
    const each = find(attacks);
    if (!each) return;
    edits.set(each.id, Math.max(0, Math.min(999, byOf(each) + by)));
    drawAttack();
  }
  less.addEventListener("click", () => parry(-1));
  more.addEventListener("click", () => parry(1));
  much.addEventListener("click", () => {
    const each = find(attacks);
    if (each) answer(each, true);
  });
  // The number goes down to the life, which changes under it.
  function fall(n) {
    if (!n || attack.hidden || calm()) return;
    const from = boxOf(much),
      to = boxOf(document.getElementById("play-life-now")),
      number = make("b", "gh-falls", "\u2212" + n);
    number.style.left = from.x + from.w / 2 + "px";
    number.style.top = from.y + from.h / 2 + "px";
    layer.append(number);
    const run = number.animate(
      [
        { translate: "-50% -50%", opacity: 1 },
        {
          translate: `calc(-50% + ${to.x + to.w / 2 - from.x - from.w / 2}px) calc(-50% + ${to.y + to.h / 2 - from.y - from.h / 2}px)`,
          opacity: 1,
          offset: 0.85,
        },
        {
          translate: `calc(-50% + ${to.x + to.w / 2 - from.x - from.w / 2}px) calc(-50% + ${to.y + to.h / 2 - from.y - from.h / 2}px)`,
          opacity: 0,
        },
      ],
      { duration: TIME.fall, easing: S },
    );
    run.onfinish = run.oncancel = () => number.remove();
  }

  /* ---- The first time ---- */

  // Who does it and what the buttons are for is said once for a card and once for an attack,
  // as long as nothing else is being said there.
  function introduce() {
    const isHere = PlayNote.kind() === "ghost-first";
    if (noted && isHere && find(noted)) return;
    if (isHere) PlayNote.close();
    noted = null;
    const met = PlayPlan.last().met || [],
      card = !met.includes("card") && front && find(front),
      hit = !met.includes("attack") && attacks && find(attacks),
      each = card && card.ids.length ? card : hit;
    if (!each || PlayNote.kind() != null) return;
    const what = each === hit ? "attack" : "card";
    PlayPlan.remember({ met: [...met, what] });
    noted = each.id;
    PlayNote.show(
      what === "attack"
        ? t("ghost.firstAttack")
        : t("ghost.first", { name: each.card, yes: t("ghost.resolve"), no: t("ghost.counter") }),
      { stay: true, kind: "ghost-first" },
    );
  }

  /* ---- Answering ---- */

  const partOf = (each) =>
    each.kind === "attack"
      ? { by: byOf(each) }
      : { ids: chosen(each).sort((a, b) => (seen(a)?.x || 0) - (seen(b)?.x || 0)) };
  const send = (each, ok) =>
    PlayUI.act({ type: "answer", id: each.id, ok, ...(ok && (each.kind !== "attack" || touched(each)) && partOf(each)) });
  function answer(each, ok) {
    if (PlayUI.isBusy()) return;
    land();
    if (!find(each.id)) return;
    const held = slip.contains(document.activeElement) || attack.contains(document.activeElement),
      item = cards.get(each.id);
    if (held) root.focus({ preventScroll: true });
    if (!ok || !item || !chosen(each).length || calm()) return send(each, ok);
    // The game answers when the card lands.
    strike(item);
    const mine = (striking = { each });
    F.wait(TIME.hit).then(() => striking === mine && land());
  }
  function land() {
    if (!striking) return;
    const { each } = striking;
    striking = null;
    if (PlayUI.isOpen() && find(each.id)) send(each, true);
  }
  yes.addEventListener("click", () => front && answer(find(front), true));
  no.addEventListener("click", () => front && answer(find(front), false));

  // A card of the table was clicked or touched: true when it is one that may be hit.
  function touch(id) {
    if (!here() || striking) return false;
    const list = open(),
      each =
        list.find((one) => one.id === front && G.choices(game(), one).includes(id)) ||
        list.findLast((one) => G.choices(game(), one).includes(id));
    if (!each) return false;
    front = each.id;
    edits.set(each.id, G.touched(each, chosen(each), id));
    draw();
    return true;
  }

  /* ---- After each action ---- */

  function acted(said) {
    if (!here()) return clear();
    for (const each of said) {
      if (each.what !== "answer") continue;
      const item = cards.get(each.id);
      if (item) leave(item, { hits: each.ok && each.ids?.length > 0 });
      if (each.kind === "attack" && each.ok) fall(each.by);
    }
    draw();
  }
  function clear() {
    striking = front = spot = attacks = null;
    told = "";
    edits.clear();
    for (const { el } of cards.values()) el.remove();
    cards.clear();
    PlayLinks.clear("ghost");
    if (PlayNote.kind() === "ghost-first") PlayNote.close();
    noted = null;
    slip.hidden = attack.hidden = true;
    for (const { el } of T.items.values()) {
      el.classList.remove("gh-hit", "gh-also");
      if (el.dataset.ghost != null) el.removeAttribute("aria-pressed");
      delete el.dataset.ghost;
    }
  }
  // Back or forward in the game, nothing that was on its way lands.
  function went() {
    striking = null;
    here() ? draw() : clear();
  }
  // What was changed in a question goes with the turn that answers it.
  function turn() {
    if (!here() || game().step !== "play") return false;
    land();
    const { horde } = game(),
      { mode, ended } = window.PlayHordeUI?.state || {};
    if (horde && (horde.on || (mode && mode !== "attack") || ended)) return false;
    for (const each of [...asks()]) if (touched(each) && find(each.id)) send(each, true);
    return false;
  }
  function key(name) {
    if (!here() || !front || !find(front) || (name !== "r" && name !== "x")) return false;
    answer(find(front), name === "r" || !find(front).ids.length);
    return true;
  }
  // The table brought closer or moved by hand carries what is over it.
  let view = null;
  const follow = () =>
    requestAnimationFrame(() => {
      if (!front || !here() || view === T.view) return;
      view = T.view;
      draw();
    });
  root.addEventListener("wheel", follow, { passive: true });
  root.addEventListener("pointermove", follow, { passive: true });

  PlayLog.tell({
    ask: ({ kind, card, ids }) =>
      kind === "attack"
        ? ""
        : // Only the answers to one card have a target, and who sacrifices chooses it.
          { say: (who) => (kind === "spot" && ids.length && Pool.find(card)?.does !== "sacrifice" ? t("ghost.log.castAt", { name: card, who }) : t("ghost.log.cast", { name: card })) },
    // One that resolved is told by what it did.
    answer({ id, kind, ok }, _, now, last) {
      const { card } = last?.ghost?.asks.find((each) => each.id === id) || {};
      if (kind === "attack") return { say: () => t("ghost.log.attack"), cards: [], mark: "hit" };
      return ok || !card ? "" : { say: () => t("ghost.log.countered", { name: card }), cards: [] };
    },
    move: ({ from, zone }, _, now, last, told) =>
      from === "battlefield" && zone === "graveyard" && told.some(({ what }) => what === "answer")
        ? { key: "lose", say: (who) => t("play.log.lose", { who }) }
        : undefined,
  });

  /* ---- The doors of the table ---- */

  Object.assign(PlayGhostUI, {
    main: touch,
    tap: touch,
    key,
    turn,
    acted,
    went,
    entered: () => (clear(), here() && draw()),
    // Written again in another language; and with the first hand on the table nothing is left.
    refresh() {
      if (!here()) return;
      if (game().step === "opening") return clear();
      yes.textContent = t("ghost.resolve");
      no.textContent = t("ghost.counter");
    },
    resized: () => here() && ((spot = null), draw()),
    inset: () => here() && draw(),
    shut: clear,
    state() {
      return { front, striking: !!striking, open: here() ? open().map(({ id }) => id) : [], edits: [...edits] };
    },
  });
})();
