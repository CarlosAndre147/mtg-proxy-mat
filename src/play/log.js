/* Everything that was done in the game, by turn, the last on top. A line is also the way
 * back to that moment; what comes after it can still be done again. */
window.PlayLog = (() => {
  const root = document.getElementById("play-mat"),
    { make, icon } = PlayMenu,
    MOST = 3; // names in one line
  let panel = null,
    before = null,
    lines = [], // one for each action: { told, turn, text, kind }
    of = null; // the record they are of

  function names(game, last, ids) {
    const known = ids.map((id) => (game.cards[id] ? game : last)).map((from, i) => [from, ids[i]]),
      all = known.filter(([from, id]) => from?.cards[id]).map(([from, id]) => PlayWords.nameOf(from, id)),
      n = new Map();
    for (const name of all) n.set(name, (n.get(name) || 0) + 1);
    const words = [...n].map(([name, many]) => (many > 1 ? `${name} ×${many}` : name));
    return words.slice(0, MOST).join(", ") + (words.length > MOST ? ` +${words.length - MOST}` : "");
  }
  const LINES = {
    // Which card it was that did the rest of the line.
    answers: ({ by }, who, { defs }) =>
      [...new Set(by.map(({ def, side }) => defs[def].faces[side || 0].name))].join(", "),
    deal: () => t("play.restarted"),
    keep: ({ n }) => plural("play.log.keep", n, { n }),
    mulligan: () => t("play.mulligan"),
    draw: ({ ids }, who) => t("play.log.draw", { who: who(ids) }),
    tap: ({ ids }, who) => t("play.log.tap", { who: who(ids) }),
    untap: ({ ids }, who) => t("play.log.untap", { who: who(ids) }),
    settle: ({ ids }, who) => `${t("play.settle")}, ${who(ids)}`,
    untapAll: () => t("play.key.untapAll"),
    copy: ({ ids, of }, who, { cards, defs }) => (of ? `${defs[cards[ids[0]]?.def]?.name || who(ids)} → ${who([of])}` : `${t("play.unbecome")}, ${who(ids)}`),
    create: ({ ids }, who) => t("play.log.create", { who: who(ids) }),
    shuffle: () => t("play.log.shuffle"),
    move: ({ ids, zone }, who) => `${who(ids)} → ${PlayWords.zone(zone)}`,
    mill: ({ ids, zone }, who) => `${who(ids)} → ${PlayWords.zone(zone)}`,
    gone: ({ id, zone }, who) => `${who([id])} → ${PlayWords.zone(zone)}`,
    attach: ({ ids, to }, who) => `${who(ids)} → ${who([to])}`,
    // A card that the counters killed is already without them, so the ones it got are told.
    count: ({ ids, kind, by }, who, game) =>
      `${who(ids)}, ${PlayWords.counter(kind)} ×${game.cards[ids[0]]?.counters[kind] || Math.max(0, by)}`,
    life: ({ from, to }) => `${t("play.life")} ${from} → ${to}`,
    damage: ({ from, by }) => `${t("play.damageFrom", { n: from })}, ${by}`,
    player: ({ kind, to }) => `${PlayWords.player(kind)} ${to}`,
    // One that its new size killed has the printed one again.
    resize({ ids, size }, who, game) {
      const now = PlayModes.zoneOf?.(ids[0]) === "battlefield" && PlayModes.strengthOf(game, game.cards[ids[0]]);
      return `${who(ids)}, ${(now || size)?.join("/") ?? ""}`;
    },
    gain: ({ ids, word }, who) => `${who(ids)}, ${PlayWords.ability(word)}`,
    set: ({ ids, stay, out, note }, who) =>
      `${who(ids)}, ${note ?? (stay ? t("play.stay") : out ? t("play.out") : t("play.back"))}`,
    proliferate: ({ ids, mine }, who) =>
      [t("play.proliferate"), who(ids), ...mine.map(([kind, n]) => `${PlayWords.player(kind)} ${n}`)].filter(Boolean).join(", "),
    double: ({ ids }, who) => `${t("play.double")}, ${who(ids)}`,
    pick: ({ ids }, who) => `${t("play.randomCard")}, ${who(ids)}`,
    roll: ({ sides, results }) => PlayLuck.say(sides, results[0]),
    limit: ({ kind, n, from }) => t("play.limit." + kind, { n, who: from }),
  };
  // Lines of the ways of playing: each one may tell what the table would not, or tell it
  // better. It gives nothing for what is not its own.
  const theirs = [];
  function sayOf(each, who, game, last, told) {
    for (const lines of theirs) {
      const text = lines[each.what]?.(each, who, game, last, told);
      if (text != null) return text;
    }
    return LINES[each.what]?.(each, who, game);
  }
  function lineOf(told, game, last) {
    const who = (ids) => names(game, last, ids),
      // A token that the person sent away is in the line of those that they sent.
      sent = new Set(told.flatMap(({ what, ids }) => (what === "move" ? ids : []))),
      parts = told
        .filter(({ what, id }) => what !== "gone" || !sent.has(id))
        .map((each) => sayOf(each, who, game, last, told))
        .filter(Boolean),
      first = told.find(({ what }) => LINES[what]);
    return {
      told,
      turn: game.step === "opening" ? 0 : game.turn,
      text: [...new Set(parts)].join(". "),
      // Life lost point by point is one thing that happened.
      kind: told.length === 1 && first?.what === "life" ? "life" : "",
      from: first?.from,
      to: first?.to,
    };
  }
  // After each action, while both games are at hand.
  function note(record, told, last) {
    if (of !== record) return;
    lines.length = record.at - 1;
    lines.push(lineOf(told, record.game, last));
    render();
  }
  function read(record) {
    if (of === record && lines.length === record.length) return;
    of = record;
    lines = [];
    record.each((told, game, last) => lines.push(lineOf(told, game, last)));
  }

  function rows(record) {
    const all = [];
    lines.forEach((line, i) => {
      const last = all.at(-1);
      if (!line.text) return;
      if (line.kind && last?.kind === line.kind && last.turn === line.turn && last.at === i && i !== record.at)
        Object.assign(last, { at: i + 1, to: line.to, text: LINES.life({ from: last.from, to: line.to }) });
      else all.push({ ...line, at: i + 1 });
    });
    return all;
  }
  function render() {
    if (!panel) return;
    const { record } = PlayUI;
    read(record);
    const list = panel.querySelector(".play-log"),
      held = [...list.children].indexOf(document.activeElement?.parentElement),
      turns = [[]], // the lines of each one, the last on top
      all = rows(record),
      here = Math.max(0, ...all.map(({ at }) => at).filter((at) => at <= record.at));
    let turn = null;
    for (const row of all) {
      if (row.turn && row.turn !== turn) {
        turns.unshift([make("li", "play-log-turn", t("play.turnN", { n: row.turn }))]);
      }
      turn = row.turn;
      const line = make("li"),
        button = make("button", "", row.text);
      button.type = "button";
      button.classList.toggle("is-undone", row.at > record.at);
      if (row.at === here) button.setAttribute("aria-current", "step");
      button.addEventListener("click", () => PlayUI.goTo(row.at));
      line.append(button);
      const now = turns[0];
      now.splice(now[0]?.className ? 1 : 0, 0, line);
    }
    list.replaceChildren(...turns.flat());
    if (!all.length) list.append(make("li", "play-log-none", t("play.log.none")));
    if (held >= 0) list.children[Math.min(held, list.children.length - 1)]?.firstElementChild?.focus();
  }

  function open() {
    if (panel) return close();
    PlayMenu.close();
    PlayPiles.close({ quiet: true });
    PlayTable.unfold(false);
    before = document.activeElement;
    panel = PlayMenu.ownClicks(make("section", "play-panel paper is-log"));
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", t("play.log"));
    const head = make("header", "play-panel-head"),
      shut = make("button", "icon-button");
    shut.type = "button";
    shut.setAttribute("aria-label", t("dlg.close"));
    shut.innerHTML = icon("M6 6l12 12M18 6L6 18");
    shut.addEventListener("click", () => close());
    head.append(make("h3", "", t("play.log")), make("b", "play-panel-count"), shut);
    panel.append(head, make("ol", "play-log"));
    root.append(panel);
    root.classList.add("has-panel");
    render();
    if (PlayTable.boxes().how === "wide") {
      const mine = panel;
      requestAnimationFrame(() => {
        if (panel !== mine) return;
        PlayTable.setInset(panel.getBoundingClientRect().width);
        PlayTable.draw(PlayUI.game);
      });
    }
    if (matchMedia("(pointer: fine)").matches) (panel.querySelector("[aria-current]") || shut).focus();
    BackStep.opened(layer);
  }
  function close({ quiet = false } = {}) {
    if (!panel) return false;
    const inside = panel.contains(document.activeElement);
    panel.remove();
    panel = null;
    root.classList.remove("has-panel");
    PlayTable.setInset(0);
    if (inside && before?.isConnected) before.focus({ preventScroll: true });
    BackStep.closed(layer);
    if (!quiet) PlayTable.draw(PlayUI.game);
    return true;
  }
  const has = (x, y) => {
    if (!panel) return false;
    const { left, right, top, bottom } = panel.getBoundingClientRect();
    return x >= left && x <= right && y >= top && y <= bottom;
  };
  const layer = { close: () => void close(), isOpen: () => !!panel };
  return {
    open,
    close,
    note,
    // What the line of one action says.
    textOf: (told, game, last) => lineOf(told, game, last).text,
    render,
    isOpen: () => !!panel,
    has,
    tell(lines) {
      theirs.push(lines);
      of = null;
    },
  };
})();
