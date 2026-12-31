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
      PlayUI.offer();
    }
    T.draw(game(), { still: true });
  }
  // The yellow button walks through the turn, and an attack with somebody in it is what comes next.
  function label() {
    if (!here()) return;
    if (ended) PlayUI.offer({ text: t("race.again"), alone: true });
    else PlayUI.offer(attack?.size || striking ? { text: t("race.attack"), alone: false } : undefined);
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
  }

  /* ---- The attack ---- */

  // Those that may go, and the ones that go when all of them are sent.
  let may = new Set(),
    ready = new Set();
  function muster() {
    may = new Set(R.able(game()));
    ready = new Set(R.ready(game()));
  }
  const can = (id) => may.has(id),
    able = (id) => ready.has(id),
    // On a slip that stands at the side the numbers begin where the point of a thread would lie.
    targets = () =>
      alive().map((n, i, all) => ({
        key: String(n),
        el: S.slips()[n].el,
        box: S.boxOf(n),
        lane: { n: i, of: all.length },
        bite: S.boxes().shape === "lying" ? 0 : undefined,
      }));
  const fight = {
    can,
    able,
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
    muster();
    attack = new Map();
    current = n;
    PlayUI.fight(true);
    X.open(fight);
    draw();
    label();
  }
  function stop() {
    if (!attack) return;
    attack = null;
    PlayUI.fight(false);
    X.close();
    if (PlayNote.kind() === "race-size") PlayNote.close();
    if (here()) (draw(), label());
  }
  // In the combat itself there is still an attack to declare, and only who was sent goes back.
  function giveUp() {
    if (game().phase !== "combat" || !attack.size) return stop();
    attack.clear();
    X.paint();
    draw();
    label();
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
    muster();
    return {
      can,
      able,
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
  // that are touched. The same one again takes everybody that is left, and then leaves the attack.
  function aim(n) {
    if (!playing() || foesNow()[n].out) return numbers(n);
    const chosen = PlayGroup.zone === "battlefield" ? PlayGroup.list() : [];
    if (attack && !chosen.length) {
      const left = [...ready].filter((id) => !attack.has(id));
      if (n !== current) return ((current = n), draw());
      if (!left.length) return giveUp();
      for (const id of left) fight.send(id, n);
      return;
    }
    start(n);
    if (!may.size) return (stop(), numbers(n));
    // Together, the ones that just came stay behind. Alone, one goes because it was chosen.
    const fit = chosen.filter(can),
      go = fit.some(able) ? fit.filter(able) : fit;
    PlayGroup.clear();
    current = n;
    for (const id of go) fight.send(id, n);
    draw();
  }
  let answering = false; // what the attack set off is being answered
  async function strike() {
    if (answering) return;
    const at = sent(),
      { record } = PlayUI;
    answering = true;
    const go = await PlaySuggest.attacking(at);
    answering = false;
    if (!go || !attack?.size || !here() || PlayUI.record !== record || game().phase !== "combat") return;
    const now = PlayUI.record.at,
      also = {};
    // They go at whoever the one that brought them attacks.
    for (const { by, ids } of go) (also[attack.get(by) ?? Object.keys(at)[0]] ||= []).push(...ids);
    stop();
    striking = true;
    PlayUI.fight(true);
    label();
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
    PlayUI.fight(false);
    // Something else was done on the way, and the blow has nobody to land on.
    if (!here() || PlayUI.record !== record || record.at !== now) return label();
    PlayUI.act({ type: "attack", at, ...(go.length && { also }) });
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

  /* ---- The end ---- */

  function finish(still) {
    ended = game().race.over;
    Undo.hide();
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
      muster();
      for (const id of attack.keys()) if (!field.includes(id) || !can(id)) attack.delete(id);
      if (foesNow()[current]?.out) current = alive()[0] ?? 0;
      if (PlayNote.kind() === "race-size" && ![...attack.keys()].some(unknown)) PlayNote.close();
      X.paint();
    } else if (playing() && game().phase === "combat" && R.able(game()).length) start(alive()[0]);
    draw({ still });
    label();
  }

  /* ---- The doors of the table ---- */

  // The poison of each one, beside the counters of the person.
  const marks = () =>
    !here() || game().race.over
      ? []
      : game().race.foes.map((foe, n) => ({
          name: t("race.foe", { n: n + 1 }),
          counters: { poison: foe.poison },
          kinds: ["poison"],
          closed: true,
          give: (_, by) => PlayUI.act({ type: "hit", foe: n, poison: by }),
        }));
  PlayLog.tell({
    attack: ({ foe }, _, now) =>
      now.race
        ? { say: (who) => t("race.log.attack", { n: foe + 1, who }), total: PlayWords.number(now.race.foes[foe].life) }
        : undefined,
    // Those that turned to attack are already told.
    tap: (_, who, now, last, told) => (now.race && told.some(({ what }) => what === "attack") ? "" : undefined),
    hit({ foe, life, poison, mill }, who, now) {
      if (!now.race || foe == null) return undefined;
      const by = (n) => (n > 0 ? "+" : "\u2212") + Math.abs(n),
        many = (n) => ({ foe: foe + 1, n: Math.abs(n) });
      return {
        key: ["race", foe, !!life, !!poison, !!mill].join(),
        parts: { life, poison, mill },
        say: (_, n, all) =>
          [
            all.life && plural(all.life > 0 ? "race.log.lost" : "race.log.won", Math.abs(all.life), many(all.life)),
            all.poison && `${t("race.foe", { n: foe + 1 })}, ${t("play.player.poison")} ${by(all.poison)}`,
            all.mill && plural("race.log.mill", Math.abs(all.mill), many(all.mill)),
          ].filter(Boolean),
        total: life ? PlayWords.number(now.race.foes[foe].life) : null,
        mark: life ? "life" : poison ? { sign: "poison" } : "cards",
      };
    },
    beat: ({ foe }) => (foe == null ? t("race.log.combo") : t("race.log.out", { n: foe + 1 })),
    over: ({ result, turn }) => t("race." + result, { n: turn }),
  });
  root.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape" || !attack || !here() || PlayMenu.isOpen()) return;
      giveUp();
      e.stopPropagation();
    },
    true,
  );
  function acted(told, before, action) {
    ensure();
    // Choosing a phase is giving up the attack that was being declared.
    if (action.type === "phase" && action.to !== "combat") stop();
    // What was left for another game was given up; the one that begins is not the same race.
    if (before.race && R.left(before) && told.some(({ what }) => what === "deal"))
      keep(PlayGame.apply(before, { type: "giveUp" }).game);
    if (!here()) return;
    const now = game();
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
  // The yellow button. What is not its own is left to the steps of the turn.
  function step() {
    if (!here() || game().step === "opening") return false;
    if (striking) return true;
    if (ended) return (PlayUI.restart(), true);
    return !!attack?.size && (strike(), true);
  }
  PlayModes.add({
    name: "race",
    sit: ({ race }) => ({ type: "race", ...race, at: Date.now() }),
    leave: { type: "race", foes: 0 },
    marks,
    async best(plan) {
      const kept = await PlayRaceStore.get(PlayUI.deck),
        { best } = R.read(kept, R.kindOf({ ...plan.race, ghost: PlayPlan.ghostOf(plan) }));
      return best ? t("race.record", { n: best.turn }) : "";
    },
    more: () =>
      here()
        ? [
            { text: t("race.all"), act: () => PlayRaceResult.list(null, book) },
            game().step === "play" && !ended && { text: t("race.giveUp"), act: () => PlayUI.act({ type: "giveUp" }) },
          ].filter(Boolean)
        : [],
    main: touch,
    tap: touch,
    aims: (id, x, y) => here() && X.aims(id, x, y),
    dropAt: (id, x, y) => (here() ? X.dropAt(id, x, y) : null),
    dropEnd: () => X.dropEnd(),
    step,
    // The turn is passed, and an attack that was not made with it.
    turn() {
      if (!here() || game().step === "opening") return false;
      if (ended || striking) return step();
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
