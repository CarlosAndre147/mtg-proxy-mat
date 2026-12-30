/* The other side of the table in a race: a low mat with a slip of paper for each opponent,
 * with its life written on it. Poison, damage of a commander and what is left of its library
 * are only written when somebody touched them. The mat lies over the person's, which starts
 * lower; on a phone lying down there is no height to give, and it stands at its side.
 * When the race is over the same mat grows to hold how it ended (race-result.js). */
window.PlayRaceStage = (() => {
  const T = PlayTable,
    F = PlayFilm,
    S = "cubic-bezier(0.3, 0.7, 0.2, 1)",
    ROWS = 9, // squares across the mat, always odd (scripts/mode-scenes.mjs)
    SQUARE = { wide: 10, tablet: 8, phone: 7, lying: 8 },
    SLIP = { wide: [168, 64], tablet: [156, 56], phone: [168, 52], lying: [66, 92] }, // at most
    GAP = { wide: 14, tablet: 10, phone: 6, lying: 5 };
  const root = document.getElementById("play-mat"),
    cloth = root.querySelector(".play-cloth"),
    field = root.querySelector(".play-field"),
    layer = document.createElement("div"),
    make = PlayMenu.make;
  layer.className = "mr-stage";
  layer.hidden = true;
  root.insertBefore(layer, root.querySelector(".play-stage"));
  const best = make("button", "mr-best play-place-name");
  best.type = "button";
  best.setAttribute("aria-haspopup", "dialog");
  layer.append(best);

  let slips = [],
    boxes = null,
    on = false;

  /* ---- The places ---- */

  const boxOf = (el) => {
    const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect();
    return { x, y, w, h };
  };
  // `room` is what the end of the race needs across the mat, in px.
  function arrange(to = on, { foes = slips.length, room = 0 } = {}) {
    on = to;
    layer.hidden = !on;
    PlayScene.el.removeAttribute("data-under-bar");
    for (const el of [cloth, field]) el.style.top = el.style.right = "";
    T.measure();
    if (!on) {
      boxes = null;
      return PlayMat.refit();
    }
    const { how, W } = T.boxes(),
      shape = how === "upright" ? (W > 760 ? "tablet" : "phone") : how,
      lying = shape === "lying",
      whole = boxOf(cloth),
      inner = boxOf(field),
      gap = shape === "wide" ? 5 : 3,
      seam = parseFloat(getComputedStyle(cloth).borderTopWidth),
      square = SQUARE[shape],
      rows = Math.max(ROWS, Math.ceil(room / square)),
      deep = square * (rows + 1 - (rows % 2)) + seam * 2;
    layer.dataset.shape = PlayScene.el.dataset.shape = shape;
    const far = lying
      ? { x: whole.x + whole.w - deep, y: whole.y, w: deep, h: whole.h }
      : { x: whole.x, y: whole.y, w: whole.w, h: deep };
    if (lying)
      for (const [el, box] of [
        [cloth, whole],
        [field, inner],
      ])
        el.style.right = W - (box.x + box.w) + deep + gap + "px";
    else {
      cloth.style.top = whole.y + deep + gap + "px";
      field.style.top = inner.y + deep + gap + "px";
    }
    T.measure();
    boxes = { shape, far, seam, band: square * 3, mine: T.boxes().field };
    PlayScene.el.style.setProperty("--square", square + "px");
    PlayScene.place(far);
    // Under the bar of a phone, and what the ghost asks comes after it (ghost-ui.js).
    PlayScene.el.toggleAttribute("data-under-bar", how === "upright");
    PlayMat.refit();
    place(foes);
  }
  function place(foes) {
    while (slips.length > foes) slips.pop().el.remove();
    while (slips.length < foes) slips.push(create(slips.length));
    const { shape, far, seam, band, mine } = boxes,
      [w, h] = SLIP[shape],
      gap = GAP[shape],
      many = Math.max(1, foes),
      lying = shape === "lying",
      // What is left of the mat between the bands.
      long = (lying ? far.h : far.w) - (seam + band + gap) * 2,
      each = Math.floor(Math.min(lying ? h : w, (long - gap * (many - 1)) / many)),
      all = each * many + gap * (many - 1),
      middle = lying ? far.y + far.h / 2 : mine.x + mine.w / 2;
    slips.forEach(({ el }, i) => {
      const along = Math.round(middle - all / 2 + i * (each + gap));
      Object.assign(el.style, {
        left: (lying ? Math.round(far.x + (far.w - w) / 2) : along) + "px",
        top: (lying ? along : Math.round(far.y + (far.h - h) / 2)) + "px",
        width: (lying ? w : each) + "px",
        height: (lying ? each : h) + "px",
      });
    });
    const left = far.x + seam + band + 18;
    best.style.left = left + "px";
    best.style.top = far.y + far.h / 2 + "px";
    boxes.beside = lying || shape === "phone" ? 0 : middle - all / 2 - 18 - left;
    call(best.textContent);
  }
  // The record, printed on the mat where it fits in one line.
  function call(text) {
    if (best.textContent !== text) best.textContent = text;
    best.hidden = !text;
    if (text && boxes) best.hidden = best.offsetWidth > boxes.beside;
  }

  /* ---- The slips ---- */

  const icon = (path) => `<svg viewBox="0 0 24 24" class="line" aria-hidden="true">${path}</svg>`,
    ICONS = {
      poison: '<path d="M12 3a7.5 7.5 0 0 0-4.5 13.5V20h9v-3.5A7.5 7.5 0 0 0 12 3zM12 17v3M9 11.5h.01M15 11.5h.01"/>',
      commander: '<path d="M4 18V7l4.5 4L12 5l3.5 6L20 7v11z"/>',
      library: '<path d="M8 3h11v15H8zM5 7v14h11"/>',
    };
  function create(n) {
    const el = make("div", "mr-foe paper"),
      life = make("button", "mr-life"),
      more = make("button", "mr-more icon-button");
    el.dataset.foe = n;
    // The ghost lays its cards beside them (ghost-ui.js).
    el.dataset.keepClear = "";
    for (const button of [life, more]) button.type = "button";
    more.setAttribute("aria-haspopup", "dialog");
    more.innerHTML = icon('<path d="M5 12h.01M12 12h.01M19 12h.01"/>');
    life.append(make("b"), make("span", "mr-marks"));
    el.append(life, more);
    layer.append(el);
    return { el, life, more, number: life.firstChild, marks: life.lastChild };
  }
  const N = PlayWords.number,
    changing = (from, to) => (to == null || to === from ? N(from) : `${N(from)}\u2009\u2192\u2009${N(to)}`),
    most = (foe) => Math.max(0, ...Object.values(foe.from));
  // `ahead` has the opponents as the attack that is being chosen would leave them, `whole` how
  // many cards their library would have if nobody had touched it, and `now` the one the next
  // attacker goes at.
  function draw(foes, { ahead = null, whole = null, now = null, still = false } = {}) {
    foes.forEach((foe, n) => {
      const slip = slips[n],
        next = foe.out ? null : ahead?.[n],
        name = t("race.foe", { n: n + 1 }),
        hurt = !!next && next.life !== foe.life,
        // What fells an opponent leaves nothing, not less than that.
        text = changing(foe.out ? Math.max(0, foe.life) : foe.life, next && (next.out ? Math.max(0, next.life) : next.life)),
        said = [name, `${t("play.life")} ${text}`],
        marks = [];
      const add = (kind, value, to, words) => {
        if (!value && !to) return;
        // While an attack is chosen, only what it would change is by the life.
        if (!hurt || (to != null && to !== value)) marks.push([kind, changing(value, to)]);
        said.push(`${words} ${changing(value, to)}`);
      };
      add("poison", foe.poison, next?.poison, t("play.player.poison"));
      add("commander", most(foe), next && most(next), t("play.damage"));
      if (whole != null && foe.library !== whole) add("library", foe.library, null, t("race.library"));
      const out = foe.out && t("play.turnN", { n: foe.out.turn }),
        fell = !!foe.out && !slip.el.classList.contains("is-out");
      if (slip.number.textContent !== text) {
        slip.number.textContent = text;
        if (!still && !next && !F.isCalm()) T.beat(slip.number, 1.2);
      }
      slip.el.classList.toggle("is-ahead", hurt);
      slip.el.classList.toggle("is-out", !!foe.out);
      slip.el.classList.toggle("is-now", now === n);
      const key = out || marks.join("|");
      if (slip.marks.dataset.key !== key) {
        slip.marks.dataset.key = key;
        slip.marks.innerHTML = out ? "" : marks.map(([kind]) => `<i>${icon(ICONS[kind])}<em></em></i>`).join("");
        if (out) slip.marks.textContent = out;
        else [...slip.marks.querySelectorAll("em")].forEach((el, i) => (el.textContent = marks[i][1]));
      }
      if (out) said.push(out);
      slip.life.setAttribute("aria-label", said.join(", "));
      slip.life.setAttribute("aria-pressed", String(now === n));
      slip.more.setAttribute("aria-label", t("race.numbers", { n: n + 1 }));
      // The stroke goes through the number of one that has just fallen.
      if (fell && !still)
        slip.number.animate(
          F.isCalm() ? [{ opacity: 0.4 }, { opacity: 1 }] : [{ "--struck": "0%" }, { "--struck": "100%" }],
          { duration: F.isCalm() ? 140 : 180, easing: S },
        );
    });
  }
  // What was hit gives a little, away from the blow.
  function give(n) {
    if (F.isCalm() || !slips[n]) return;
    const by = boxes.shape === "lying" ? "6px 0" : "0 -5px";
    slips[n].el.animate([{ translate: "0 0" }, { translate: by, offset: 0.3 }, { translate: "0 0" }], {
      duration: 260,
      easing: S,
    });
  }

  return {
    arrange,
    draw,
    give,
    call,
    best,
    layer,
    slips: () => slips,
    boxOf: (n) => boxOf(slips[n].el),
    boxes: () => boxes,
    isOn: () => on,
  };
})();
