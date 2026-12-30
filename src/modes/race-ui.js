/* The race at the table. The opponents only take damage (play/race.js); this file sends the
 * creatures at them with the gesture of the horde (fight.js), lets their numbers be put right
 * by hand, and writes every race that ends in the book of its deck (play/race-store.js).
 * Whatever is undone is undone in the book too. */
window.PlayRaceUI = (() => {
  const R = PlayRace,
    S = PlayRaceStage,
    F = PlayFilm,
    X = PlayFight,
    T = PlayTable,
    root = document.getElementById("play-mat"),
    button = document.getElementById("play-next"),
    KEPT = "proxy-mat-race",
    { make } = PlayMenu;
  let attack = null, // creature -> the opponent it is sent at, while an attack is chosen
    current = 0, // the opponent the next creature goes at
    striking = false,
    ended = null, // the end that is on the mat
    book = null,
    written = new Map(); // the races of this deck that are in the book: id -> how they ended

  const game = () => PlayUI.game,
    here = () => PlayUI.isOpen() && !!game().race,
    foesNow = () => game().race.foes,
    alive = () => foesNow().flatMap((foe, n) => (foe.out ? [] : [n])),
    playing = () => here() && game().step === "play" && !game().race.over && !striking;

  /* ---- The book ---- */

  const idOf = ({ at, deal }) => at.toString(36) + "-" + deal,
    endOf = ({ result, turn, how }) => [result, turn, how].join();
  let queue = Promise.resolve(); // one thing after the other, in the order they were played
  function write(work) {
    const { deck } = PlayUI;
    queue = queue
      .then(async () => {
        const next = await work(deck);
        if (PlayUI.deck?.id === deck.id) learn(next || (await PlayRaceStore.get(deck)));
      })
      .catch((error) => {
        console.error("Race:", error);
        if (PlayUI.isOpen()) PlayNote.show(t("race.notKept"), { stay: true, kind: "race" });
      });
    return queue;
  }
  function learn(next) {
    book = next;
    written = new Map(book.runs.map((run) => [run.id, endOf(run)]));
    if (!here()) return;
    tell();
    if (ended) PlayRaceResult.show(book, game());
    PlayMenu.render();
  }
  // Puts in the book the end that is on the table, or takes out one that no longer is.
  function keep(now, saved) {
    const run = R.runOf(now);
    if (run) {
      if (written.get(run.id) === endOf(run)) return;
      written.set(run.id, endOf(run));
      write((deck) => PlayRaceStore.add(deck, run, saved));
    } else if (now.race && written.delete(idOf(now.race)))
      write((deck) => PlayRaceStore.drop(deck, idOf(now.race)));
  }
  const kindNow = () => {
    const { race, ghost } = game();
    return R.kindOf({ foes: race.foes.length, life: race.life, ghost });
  };
  function tell() {
    const best = book && here() && R.read(book, kindNow()).best;
    S.call(best && !ended ? t("race.record", { n: best.turn }) : "");
  }

  /* ---- The mat follows the game ---- */

  function ensure() {
    const on = !!game().race,
      foes = on ? foesNow().length : 0;
    if (S.isOn() === on && (!on || S.slips().length === foes)) return;
    PlayScene.set(on ? "race" : null);
    S.arrange(on, { foes });
    if (!on) {
      stop();
      PlayRaceResult.close();
      ended = null;
      say(t("play.next"));
      button.disabled = false;
    }
    T.draw(game(), { still: true });
  }
  const say = (text) => button.textContent !== text && (button.textContent = text);
  function label() {
    if (!here()) return;
    say(ended ? t("race.again") : attack?.size ? t("race.attack") : t("play.next"));
  }
  const sent = () => {
    const at = {};
    for (const [id, n] of attack) (at[n] ||= []).push(id);
    return at;
  };
  function draw({ still = false } = {}) {
    const now = game(),
      ahead = attack?.size ? PlayGame.apply(now, { type: "attack", at: sent() }).game.race.foes : null,
      // What it would have left if it had only drawn its cards.
      whole = R.begin(now, {}).foes[0].library - Math.max(0, now.turn - 1);
    S.draw(foesNow(), { ahead, whole, now: attack ? current : null, still });
    if (!attack) return;
    X.show({ forward: [...attack.keys()], right: S.boxes().shape === "lying" });
    // The ones that go at somebody else are told from those that go at the one of now.
    for (const [id, item] of T.items) item.el.classList.toggle("mr-other", attack.has(id) && attack.get(id) !== current);
  }

  /* ---- The attack ---- */

  let able = new Set();
  const can = (id) => able.has(id),
    targets = () => alive().map((n) => ({ key: String(n), el: S.slips()[n].el, box: S.boxOf(n) }));
  const fight = {
    can,
    targets,
    fits: () => true,
    at: (id) => (attack.has(id) ? String(attack.get(id)) : null),
    send(id, key) {
      current = Number(key);
      attack.set(id, current);
      measure(id);
      draw();
      label();
    },
    back(id) {
      attack.delete(id);
      draw();
      label();
    },
  };
  function start(n) {
    if (attack) return;
    able = new Set(R.ready(game()));
    attack = new Map();
    current = n;
    X.open(fight);
    draw();
    label();
  }
  function stop() {
    if (!attack) return;
    attack = null;
    for (const { el } of T.items.values()) el.classList.remove("mr-other");
    X.close();
    if (PlayNote.kind() === "race-size") PlayNote.close();
    if (here()) (draw(), label());
  }
  // A creature with a star for its power has it written before the blow.
  function unknown(id) {
    const [power] = PlayGame.strengthOf(game(), game().cards[id]) || [];
    return power != null && !Number.isFinite(parseFloat(power));
  }
  function measure(id) {
    if (!unknown(id)) return;
    PlayNote.show(t("race.ask.number", { name: PlayWords.nameOf(game(), id) }), { stay: true, kind: "race-size" });
    PlayCardMenu.openSize(id);
  }
  // Dragging a creature onto an opponent starts an attack with it.
  X.starts.push(() => {
    if (!playing() || attack) return null;
    able = new Set(R.ready(game()));
    return {
      can,
      targets,
      fits: () => true,
      at: () => null,
      send(id, key) {
        start(Number(key));
        fight.send(id, key);
      },
    };
  });
  function touch(id) {
    if (!attack || !can(id) || T.zoneOf(id) !== "battlefield") return false;
    if (attack.has(id)) return X.touch(id);
    fight.send(id, current);
    return true;
  }
  // An opponent was clicked or touched: the cards that were chosen go at it, or the next ones
  // that are touched. The same one again leaves the attack.
  function aim(n) {
    if (!playing() || foesNow()[n].out) return numbers(n);
    const chosen = PlayGroup.zone === "battlefield" ? PlayGroup.list() : [];
    if (attack && !chosen.length) {
      if (n === current) return attack.size ? undefined : stop();
      current = n;
      return draw();
    }
    start(n);
    if (!able.size) return (stop(), numbers(n));
    const go = chosen.filter(can);
    PlayGroup.clear();
    current = n;
    for (const id of go) fight.send(id, n);
    draw();
  }
  async function strike() {
    const at = sent(),
      now = PlayUI.record.at,
      { record } = PlayUI;
    stop();
    striking = true;
    let i = 0;
    const landed = Object.entries(at).flatMap(([n, ids]) => {
      const box = S.boxOf(n);
      return ids.map((id) => {
        const item = T.item(id);
        if (!item) return F.wait(0);
        const dx = box.x + box.w / 2 - item.place.x,
          dy = box.y + box.h / 2 - item.place.y,
          far = Math.hypot(dx, dy) || 1,
          reach = Math.min(far, item.place.w * 0.9);
        return X.strike(item.el, item.place, (dx / far) * reach, (dy / far) * reach, Math.min(i++ * 40, 200));
      });
    });
    await landed[0];
    striking = false;
    // Something else was done on the way, and the blow has nobody to land on.
    if (!here() || PlayUI.record !== record || record.at !== now) return;
    PlayUI.act({ type: "attack", at });
  }

  /* ---- The numbers by hand ---- */

  function numbers(n) {
    const hit = (about) => PlayUI.act({ type: "hit", foe: n, ...about }),
      { left: x, top: y, width: w, height: h } = S.slips()[n].el.getBoundingClientRect();
    PlayMenu.open({
      name: t("race.foe", { n: n + 1 }),
      at: { x, y, w, h },
      under: S.boxes().shape !== "lying",
      focus: matchMedia("(pointer: fine)").matches,
      rows() {
        const now = game(),
          foe = now.race?.foes[n];
        // It was the last one, or another number of them is at the table.
        if (!foe || now.race.over) return null;
        const row = make("div", "play-life-row");
        for (const by of [-10, -5, 5, 10]) {
          const b = make("button", "", (by > 0 ? "+" : "\u2212") + Math.abs(by));
          b.type = "button";
          b.addEventListener("click", () => (hit({ life: -by }), PlayMenu.render()));
          row.append(b);
        }
        const bosses = now.options.limit ? Object.values(now.cards).filter((card) => card.commander) : [];
        return [
          { title: t("race.foe", { n: n + 1 }) },
          { steps: { text: t("play.life"), value: PlayWords.number(foe.life), change: (by) => hit({ life: -by }) } },
          { node: row },
          { rule: true },
          { steps: { text: t("play.player.poison"), value: foe.poison, change: (by) => hit({ poison: by }) } },
          { steps: { text: t("race.library"), value: foe.library, change: (by) => hit({ mill: -by }) } },
          ...(bosses.length ? [{ rule: true }, { title: t("play.damage") }] : []),
          ...bosses.map(({ id }) => ({
            steps: {
              text: PlayWords.nameOf(now, id),
              value: foe.from[id] || 0,
              change: (by) => (by > 0 || foe.from[id]) && hit({ life: by, from: id }),
            },
          })),
          { rule: true },
          foesNow().length > 1 && !foe.out && { text: t("race.out"), act: () => PlayUI.act({ type: "beat", foe: n }) },
          { text: t("race.combo"), act: () => PlayUI.act({ type: "beat" }) },
        ];
      },
    });
  }
  S.layer.addEventListener("click", (e) => {
    if (!here()) return;
    if (e.target === S.best) return PlayRaceResult.list(S.best, book);
    const slip = e.target.closest(".mr-foe");
    if (!slip || game().step !== "play" || striking) return;
    const n = Number(slip.dataset.foe);
    if (e.target.closest(".mr-more")) (attack && !attack.size && stop(), numbers(n));
    else aim(n);
  });

  /* ---- Choosing it ---- */

  const all = () => {
    try {
      return JSON.parse(localStorage.getItem(KEPT)) || {};
    } catch {
      return {};
    }
  };
  const deckKey = () => PlayUI.deck.libraryId || PlayUI.deck.id;
  // As it was the last time with this deck in this format; at first, the opponents there
  // would be at such a table.
  function usual() {
    const { format, life, limit } = game().options,
      last = all()[deckKey()]?.[format];
    return last || { foes: limit || format === "oathbreaker" ? 3 : 1, life };
  }
  function sit({ foes, life } = usual()) {
    PlayUI.act({ type: "race", foes, life, at: Date.now() });
  }
  function change(by) {
    const { race, options } = game(),
      next = { foes: race.foes.length, life: race.life, ...by },
      kept = all(),
      id = deckKey();
    next.foes = Math.max(1, Math.min(3, next.foes));
    next.life = Math.max(5, Math.min(995, next.life));
    if (next.foes === race.foes.length && next.life === race.life) return;
    (kept[id] ||= {})[options.format] = next;
    try {
      localStorage.setItem(KEPT, JSON.stringify(kept));
    } catch {}
    sit(next);
  }
  function rows() {
    const { race } = game(),
      best = book && R.read(book, kindNow()).best;
    return [
      { steps: { text: t("race.foes"), value: race.foes.length, change: (by) => change({ foes: race.foes.length + by }) } },
      { steps: { text: t("race.life"), value: race.life, less: -5, more: 5, change: (by) => change({ life: race.life + by }) } },
      best && { node: make("p", "mz-best", t("race.record", { n: best.turn })) },
    ];
  }

  /* ---- The end ---- */

  function finish(still) {
    ended = game().race.over;
    PlayRaceResult.show(book, game(), { still });
    tell();
  }
  function open() {
    if (!ended) return;
    ended = null;
    PlayRaceResult.close();
    S.arrange(true, { foes: foesNow().length });
    T.draw(game());
    tell();
  }
  function update(still = false) {
    if (!here()) return;
    const { over } = game().race;
    if (over) {
      stop();
      if (!ended || endOf(ended) !== endOf(over)) finish(still);
    } else open();
    if (attack) {
      const field = game().seats[0].zones.battlefield;
      able = new Set(R.ready(game()));
      for (const id of attack.keys()) if (!field.includes(id) || !able.has(id)) attack.delete(id);
      if (foesNow()[current]?.out) current = alive()[0] ?? 0;
      if (PlayNote.kind() === "race-size" && ![...attack.keys()].some(unknown)) PlayNote.close();
      X.paint();
    }
    draw({ still });
    label();
  }

  /* ---- The doors of the table ---- */

  PlayLog.tell({
    attack: ({ foe, ids }, who, now) => (now.race ? t("race.log.attack", { n: foe + 1, who: who(ids) }) : undefined),
    // Those that turned to attack are already told.
    tap: (_, who, now, last, told) => (now.race && told.some(({ what }) => what === "attack") ? "" : undefined),
    hit({ foe, life, poison, mill }, who, now) {
      if (!now.race || foe == null) return undefined;
      const by = (n) => (n > 0 ? "+" : "\u2212") + Math.abs(n);
      return [
        t("race.foe", { n: foe + 1 }),
        life && `${t("play.life")} ${by(-life)}`,
        poison && `${t("play.player.poison")} ${by(poison)}`,
        mill && `${t("race.library")} ${by(-mill)}`,
      ]
        .filter(Boolean)
        .join(", ");
    },
    beat: ({ foe }) => (foe == null ? t("race.log.combo") : t("race.log.out", { n: foe + 1 })),
    over: ({ result, turn }) => t("race." + result, { n: turn }),
  });
  root.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape" || !attack || !here() || PlayMenu.isOpen()) return;
      stop();
      e.stopPropagation();
    },
    true,
  );
  function acted(told, before) {
    ensure();
    // What was left for another game was given up; the one that begins is not the same race.
    if (before.race && R.left(before) && told.some(({ what }) => what === "deal"))
      keep(PlayGame.apply(before, { type: "giveUp" }).game);
    if (!here()) return;
    const now = game();
    // Another format has other opponents.
    if (now.step === "opening" && before.race && before.options.format !== now.options.format) return sit();
    for (const { what, foe } of told) if (what === "attack" || what === "hit") S.give(foe);
    keep(now, PlayUI.record.save());
    update();
  }
  function went() {
    ensure();
    if (!here()) return;
    stop();
    keep(game(), PlayUI.record.save());
    update();
  }
  function entered() {
    book = null;
    written = new Map();
    attack = ended = null;
    ensure();
    if (here()) update(true);
    // The end may be from another day: it is only written if the book does not have it.
    write((deck) => PlayRaceStore.get(deck)).then(() => here() && keep(game(), PlayUI.record.save()));
  }
  PlayModes.add({
    name: "race",
    title: () => here() && t("modes.race"),
    rows,
    sit: () => sit(),
    leave: () => PlayUI.act({ type: "race", foes: 0 }),
    more: () => (here() ? [{ text: t("race.all"), act: () => PlayRaceResult.list(null, book) }] : []),
    main: touch,
    tap: touch,
    dropAt: (id, x, y) => (here() ? X.dropAt(id, x, y) : null),
    dropEnd: () => X.dropEnd(),
    turn() {
      if (!here() || game().step === "opening") return false;
      if (striking) return true;
      if (ended) return (PlayUI.restart(), true);
      if (attack?.size) return (strike(), true);
      stop();
      return false;
    },
    acted,
    went,
    entered,
    refresh() {
      if (!here()) return;
      label();
      tell();
    },
    resized() {
      if (!here()) return;
      S.arrange(true);
      if (ended) PlayRaceResult.show(book, game(), { still: true });
      T.draw(game(), { still: true });
      draw({ still: true });
    },
    inset() {
      if (!here()) return;
      S.arrange(true);
      if (ended) PlayRaceResult.show(book, game(), { still: true });
    },
    shut() {
      attack = ended = null;
      striking = false;
      X.close();
      PlayRaceResult.close();
      PlayScene.set(null);
      S.arrange(false);
    },
  });
  // Brought in the middle of a game that already has one.
  if (PlayUI.isOpen()) entered();
  return {
    numbers,
    kindNow,
    get state() {
      return { attack, current, striking, ended };
    },
  };
})();
