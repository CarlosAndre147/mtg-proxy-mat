/* How a game against the horde ended: the turn, what decided it, the two lives along the
 * turns, and the best turn of this deck on this level, which stays in this browser. It is
 * laid on the horde's mat, where there is nothing left to look at, and never over the
 * person's cards. The whole story is read again from the record of the game, so it is the
 * same after a reload or an undo. */
window.PlayResult = (() => {
  const root = document.getElementById("play-mat"),
    KEPT = "proxy-mat-horde",
    make = (tag, name, text) => {
      const el = document.createElement(tag);
      if (name) el.className = name;
      if (text != null) el.textContent = text;
      return el;
    };
  let box = null;

  const all = () => {
    try {
      return JSON.parse(localStorage.getItem(KEPT)) || {};
    } catch {
      return {};
    }
  };
  const deckKey = () => SessionUI.activeDeck()?.id || "deck";
  const bestOf = (level) => all()[deckKey()]?.[level]?.best || null;
  // Counted once for each game, whatever is undone and done again after its end.
  function count(level, from, won, turn) {
    const kept = all(),
      mine = ((kept[deckKey()] ||= {})[level] ||= { games: 0, won: 0, best: null, last: "" }),
      sign = JSON.stringify(PlayUI.record.save().first.luck) + "|" + from;
    const before = mine.best;
    if (mine.last !== sign) {
      mine.last = sign;
      mine.games++;
      if (won) {
        mine.won++;
        if (!mine.best || turn < mine.best) mine.best = turn;
      }
      try {
        localStorage.setItem(KEPT, JSON.stringify(kept));
      } catch {}
      return { before, best: mine.best, first: true };
    }
    return { before: mine.best, best: mine.best, first: false };
  }
  const remember = (level) => {
    const kept = all();
    (kept[deckKey()] ||= {}).level = level;
    try {
      localStorage.setItem(KEPT, JSON.stringify(kept));
    } catch {}
  };
  const lastLevel = () => all()[deckKey()]?.level || null;

  // The game told again: the two lives at the end of each turn, and the hardest blows.
  function story() {
    const { first, records, at } = PlayUI.record.save(),
      turns = [],
      took = { n: 0 },
      dealt = { n: 0 };
    let game = first,
      from = 0;
    for (let i = 0; i < at; i++) {
      const step = PlayGame.apply(game, records[i]);
      if (records[i].type === "restart" || records[i].do === "sit") from = i;
      for (const line of step.told) {
        if (line.what === "combat" && line.life > took.n) Object.assign(took, { n: line.life, turn: game.turn });
        if (line.what === "hit" && line.n > dealt.n) Object.assign(dealt, { n: line.n, turn: game.turn });
      }
      game = step.game;
      if (game.horde && game.step === "play")
        turns[Math.max(1, game.turn)] = { life: game.seats[0].life, cards: game.seats[1].zones.library.length };
    }
    return { turns: turns.filter(Boolean), took, dealt, game, from };
  }

  const NS = "http://www.w3.org/2000/svg";
  const svg = (tag, attrs, text) => {
    const el = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    if (text != null) el.textContent = text;
    return el;
  };
  // Two lines over the same turns, each against its own start. They are told apart by the
  // stroke and by the name at the end of each one, which has its room whatever the language.
  function chart(turns, W, H) {
    const last = turns.at(-1),
      names = Object.fromEntries(
        ["cards", "life"].map((kind) => [kind, `${Math.max(0, last[kind])} ${t("horde.chart." + kind)}`]),
      ),
      pen = document.createElement("canvas").getContext("2d");
    pen.font = "11.5px " + getComputedStyle(box).fontFamily;
    const wide = Math.max(...Object.values(names).map((name) => pen.measureText(name).width)),
      pad = { l: 4, r: Math.ceil(wide) + 8, t: 10, b: 18 },
      n = turns.length,
      top = {
        life: Math.max(1, ...turns.map((turn) => turn.life)),
        cards: Math.max(1, ...turns.map((turn) => turn.cards)),
      },
      x = (i) => pad.l + (n > 1 ? (i / (n - 1)) * (W - pad.l - pad.r) : 0),
      y = (kind, value) => pad.t + (1 - Math.max(0, value) / top[kind]) * (H - pad.t - pad.b),
      line = (kind) =>
        turns.map((turn, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(kind, turn[kind]).toFixed(1)}`).join(""),
      el = svg("svg", { class: "mz-result-chart", viewBox: `0 0 ${W} ${H}`, role: "img" });
    el.setAttribute("aria-label", `${t("horde.chart.life")}, ${t("horde.chart.cards")}`);
    el.append(svg("line", { class: "is-rule", x1: pad.l, x2: W - pad.r, y1: H - pad.b, y2: H - pad.b }));
    let ends = { life: y("life", last.life), cards: y("cards", last.cards) };
    // The two names never sit on each other.
    if (Math.abs(ends.life - ends.cards) < 15)
      ends =
        ends.life < ends.cards
          ? { life: ends.cards - 15, cards: ends.cards }
          : { life: ends.life, cards: ends.life - 15 };
    for (const kind of ["cards", "life"]) {
      el.append(svg("path", { class: "is-" + kind, d: line(kind) }));
      el.append(svg("text", { x: W - pad.r + 6, y: ends[kind] + 4 }, names[kind]));
    }
    el.append(
      svg("text", { x: pad.l, y: H - 4 }, "1"),
      svg("text", { x: x(n - 1), y: H - 4, "text-anchor": "end" }, String(n)),
    );
    return el;
  }

  function show(out, { again, levels }) {
    close();
    const { turns, took, dealt, game, from } = story(),
      level = PlayHordeSetup.levelOf(game),
      turn = Math.max(1, game.turn),
      won = out === "won",
      { before, best, first } = count(level, from, won, turn),
      { lane, far } = PlayStage.boxes();
    box = make("section", "mz-result");
    box.setAttribute("role", "status");
    const words = make("div"),
      told = make("div", "mz-result-told");
    words.append(
      make("h3", "", t(won ? "horde.won" : "horde.lost")),
      make("p", "mz-result-turn", t("play.turnN", { n: turn })),
    );
    if (won && first && before && turn < before) told.append(make("p", "", t("horde.newRecord", { n: before })));
    else if (won && first && !before) told.append(make("p", "", t("horde.firstWin")));
    else if (best) told.append(make("p", "", t("horde.record", { n: best })));
    if (!won && took.n) told.append(make("p", "", plural("horde.fact.took", took.n, took)));
    if (dealt.n) told.append(make("p", "", plural("horde.fact.dealt", dealt.n, dealt)));
    const left = game.seats[1].zones.library.length;
    if (!won && left) told.append(make("p", "", plural("horde.fact.left", left, { n: left })));
    const buttons = make("div", "mz-result-buttons"),
      more = make("button", "", t("horde.otherLevel")),
      go = make("button", "primary", t("horde.again"));
    for (const button of [go, more]) button.type = "button";
    go.addEventListener("click", again);
    more.addEventListener("click", levels);
    buttons.append(go, more);
    words.append(told, buttons);
    box.append(words);
    const narrow = far.w < 700,
      wide = narrow ? far.w - 12 : Math.min(lane.w, 620);
    // On a band that is low the words go side by side, so that the person's cards stay in sight.
    // Where the width is short, the turn goes beside the title and what is told goes under both.
    box.classList.toggle("is-low", far.h < 170 && wide >= 460);
    box.classList.toggle("is-tight", wide < (far.h < 170 ? 620 : 460));
    Object.assign(box.style, {
      left: (narrow ? far.x + 6 : lane.x) + "px",
      top: far.y + (narrow ? 6 : (far.h - Math.min(far.h - 24, 210)) / 2) + "px",
      width: wide + "px",
      minHeight: narrow ? "" : Math.min(far.h - 24, 210) + "px",
    });
    root.append(box);
    // The chart takes what the words left, and stays out where that is too little to read.
    if (turns.length < 2 || narrow || box.classList.contains("is-low")) return;
    const style = getComputedStyle(box),
      room = box.clientWidth - words.offsetWidth - parseFloat(style.paddingLeft) * 2 - parseFloat(style.columnGap);
    if (room >= 200) box.append(chart(turns, Math.round(room), 120));
  }
  function close() {
    box?.remove();
    box = null;
  }
  return { show, close, bestOf, remember, lastLevel, isOpen: () => !!box };
})();
