/* How a race ended, on the mat where the opponents were: the turn, the record, the average
 * and the turns of every race that was won, with the one of now in yellow. The mat grows to
 * hold it and the cards of the person make room, so nothing is covered. The list has all the
 * races of the deck, with what changed in it between one and the next. */
window.PlayRaceResult = (() => {
  const R = PlayRace,
    S = PlayRaceStage,
    T = PlayTable,
    F = PlayFilm,
    { make } = PlayMenu,
    BAR = 26, // at most
    SEEN = 60; // races in the list
  let slip = null,
    drawn = ""; // what the slip already says

  const tag = () => uiLangEntry(uiLang).tag,
    number = (n) => new Intl.NumberFormat(tag(), { maximumFractionDigits: 1 }).format(n);

  /* ---- The turns of the races that were won ---- */

  const svg = (name, attrs, text) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    if (text != null) el.textContent = text;
    return el;
  };
  // One bar for each turn, from the fastest to the slowest, with the empty ones between them.
  function chart(turns, now, W, H) {
    const known = Object.keys(turns).map(Number),
      first = Math.min(...known),
      last = Math.max(...known),
      n = last - first + 1,
      pitch = Math.min(BAR + 8, W / n),
      wide = Math.max(2, Math.min(BAR, Math.round(pitch) - 2)),
      foot = 18,
      head = 16,
      most = Math.max(...Object.values(turns)),
      // Every other name when they would touch.
      every = Math.ceil(20 / pitch),
      el = svg("svg", { class: "mr-chart", viewBox: `0 0 ${Math.ceil(n * pitch)} ${H}`, role: "img" });
    Object.assign(el.style, { width: Math.ceil(n * pitch) + "px", height: H + "px" });
    el.setAttribute(
      "aria-label",
      `${t("race.byTurn")}. ${known.map((turn) => `${t("play.turnN", { n: turn })}, ${turns[turn]}`).join(". ")}`,
    );
    for (let i = 0; i < n; i++) {
      const turn = first + i,
        won = turns[turn] || 0,
        x = Math.round(i * pitch + (pitch - wide) / 2),
        high = won ? Math.max(4, Math.round(((H - foot - head) * won) / most)) : 0,
        y = H - foot - high,
        r = Math.min(3, high, wide / 2),
        mine = turn === now,
        of = svg("g", { class: mine ? "is-now" : "" });
      if (won) {
        of.append(
          svg("path", {
            d: `M${x} ${H - foot}v${r - high}q0 ${-r} ${r} ${-r}h${wide - 2 * r}q${r} 0 ${r} ${r}v${high - r}z`,
          }),
        );
        of.append(svg("text", { x: x + wide / 2, y: y - 5 }, won));
      }
      if (mine || i % every === 0) of.append(svg("text", { x: x + wide / 2, y: H - 4, class: "is-turn" }, turn));
      el.append(of);
    }
    el.prepend(svg("line", { x1: 0, x2: n * pitch, y1: H - foot + 0.5, y2: H - foot + 0.5 }));
    return el;
  }

  /* ---- The end ---- */

  function show(book, now, { still = false } = {}) {
    const { race } = now,
      { over } = race,
      id = race.at.toString(36) + "-" + race.deal,
      mine = R.runOf(now),
      // The others of the same kind, and with this one.
      kind = PlayRaceUI.kindNow(),
      others = book && R.read({ runs: book.runs.filter((run) => run.id !== id) }, kind),
      all = book && R.read({ runs: [...book.runs.filter((run) => run.id !== id), ...(mine ? [mine] : [])] }, kind),
      won = over.result === "won",
      { shape } = S.boxes(),
      fresh = !slip;
    close();
    slip = make("section", "mr-result paper");
    slip.dataset.shape = shape;
    slip.setAttribute("role", "status");
    const words = make("div", "mr-words"),
      told = make("div", "mr-told");
    words.append(make("h3", "", t("race." + over.result, { n: over.turn })), told);
    const before = others?.best?.turn;
    if (all) {
      const line = !all.won
        ? ""
        : won && !before
          ? t("race.first")
          : won && over.turn < before
            ? t("race.newRecord", { n: before })
            : t("race.record", { n: before });
      if (line) told.append(make("p", "", line));
      if (all.won > 1) told.append(make("p", "", t("race.average", { n: number(all.average) })));
    }
    slip.append(words);
    const buttons = make("div", "mr-buttons");
    if (sameHand(mine)) buttons.append(press(t("race.same"), () => sameHand(mine)()));
    if (all?.won || all?.gave || all?.lost) buttons.append(press(t("race.all"), (el) => list(el, book), true));
    S.layer.append(slip);
    const { far, seam, band } = S.boxes(),
      lying = shape === "lying",
      pad = shape === "wide" ? 10 : 6,
      wide = lying ? 264 : far.w - (seam + band + pad) * 2; // the bands stay in sight
    slip.style.width = wide + "px";
    if (all?.won > 1) {
      const room = lying ? 240 : shape === "phone" ? wide - 24 : 300;
      slip.append(chart(all.turns, won ? over.turn : null, room, shape === "phone" || lying ? 58 : 76));
    }
    if (buttons.children.length) slip.append(buttons);
    const text = slip.textContent + shape;
    // The mat takes the height of the slip, and the cards go to where they are now.
    S.arrange(true, { room: (lying ? slip.offsetWidth : slip.offsetHeight) + pad * 2 });
    const box = S.boxes().far;
    Object.assign(slip.style, {
      left: box.x + (box.w - slip.offsetWidth) / 2 + "px",
      top: box.y + (box.h - slip.offsetHeight) / 2 + "px",
    });
    T.draw(now, { still });
    if (still || text === drawn || !fresh) return void (drawn = text);
    drawn = text;
    slip.animate([{ opacity: 0 }, { opacity: 1 }], 140);
    if (F.isCalm()) return;
    for (const bar of slip.querySelectorAll(".mr-chart path"))
      bar.animate([{ transform: "scaleY(0)" }, { transform: "none" }], {
        duration: 300,
        easing: "cubic-bezier(0.3, 0.7, 0.2, 1)",
      });
  }
  function press(text, run, opens) {
    const button = make("button", "keycap", text);
    button.type = "button";
    if (opens) button.setAttribute("aria-haspopup", "dialog");
    button.addEventListener("click", () => run(button));
    return button;
  }
  // The same seed deals the same cards while the deck has as many as it had. One changed for
  // another comes where the old one would; with the sideboard in between, only the very same
  // list does.
  function sameHand(run) {
    if (run?.seed == null) return null;
    const now = PlayUI.game,
      { dealt } = PlayUI,
      swapped = Object.keys(now.swaps || {}).length > 0,
      { deck, same } = swapped ? { deck: dealt, same: now.list.length === dealt.list.length } : R.aligned(dealt, run.list);
    return same ? () => PlayUI.restart({ seed: run.seed, deck }) : null;
  }
  function close() {
    slip?.remove();
    slip = null;
  }

  /* ---- All of them ---- */

  function list(from, book) {
    const at = (from?.isConnected && from.offsetParent ? from : document.getElementById("play-more")).getBoundingClientRect();
    PlayMenu.open({
      name: t("race.all"),
      at: { x: at.left, y: at.top, w: at.width, h: at.height },
      under: true,
      rows: () => [{ title: t("race.all") }, { node: races(book) }],
    });
  }
  function races(book) {
    const box = make("div", "mr-races");
    if (!book?.runs.length) {
      box.append(make("p", "", t("race.none")));
      return box;
    }
    const day = new Intl.DateTimeFormat(tag(), { day: "numeric", month: "short" });
    // The kind that was played last comes first.
    for (const kind of R.kinds([...book.runs].reverse())) {
      const runs = book.runs.filter((run) => R.kindOf(run) === kind).reverse(),
        all = R.read(book, kind),
        [{ foes, life }] = runs,
        part = make("section");
      part.append(make("h4", "", plural("race.kind", foes, { n: foes, life })));
      const said = [
        all.best && t("race.record", { n: all.best.turn }),
        all.won > 1 && t("race.average", { n: number(all.average) }),
        all.lost && plural("race.lostN", all.lost, { n: all.lost }),
        all.gave && plural("race.gaveN", all.gave, { n: all.gave }),
      ].filter(Boolean);
      part.append(make("p", "", said.join(" ")));
      if (all.won > 1) part.append(chart(all.turns, null, 280, 70));
      const rows = make("ol");
      runs.slice(0, SEEN).forEach((run, i) => {
        const row = make("li", run === all.best ? "is-best" : ""),
          when = make("time", "", day.format(run.when));
        when.dateTime = new Date(run.when).toISOString();
        row.append(make("b", "", run.result === "won" ? t("play.turnN", { n: run.turn }) : t("race." + run.result, { n: run.turn })), when);
        rows.append(row);
        // What changed in the deck since the race before this one.
        const older = runs[i + 1];
        if (!older || older.version === run.version) return;
        const { in: came, out: left } = R.changes(book.lists[older.list], book.lists[run.list]),
          names = (cards) => cards.map(({ name, n }) => (n > 1 ? `${n} ${name}` : name)).join(", "),
          line = make("li", "mr-changed");
        if (came.length) line.append(make("span", "", "+ " + names(came)));
        if (left.length) line.append(make("span", "", "\u2212 " + names(left)));
        rows.append(line);
      });
      part.append(rows);
      box.append(part);
    }
    return box;
  }
  return { show, close, list, isOpen: () => !!slip };
})();
