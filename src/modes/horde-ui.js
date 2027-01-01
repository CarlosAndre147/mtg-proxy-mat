/* The horde at the table. Its turn is a row of steps that the engine hands out one at a time
 * (play/horde.js); this file does each one at the pace the person chose, shows it, and stops
 * where the person decides: blocks, what to give up, and whenever they touch their own cards.
 * The yellow button is always the next thing to do. */
window.PlayHordeUI = (() => {
  const H = PlayHorde,
    S = PlayStage,
    F = PlayFilm,
    X = PlayFight,
    T = PlayTable,
    L = PlayLayout,
    root = document.getElementById("play-mat"),
    button = document.getElementById("play-next"),
    KEPT = "proxy-mat-horde-pace",
    SPEED = { plain: 1, fast: 2, step: 1 },
    READ = 900; // a card that is not a token stays this long to be read
  let running = false,
    paused = false,
    reading = false,
    read = null, // the card that was already waited for
    mode = null, // what the person is deciding: block, damage, choose, number, attack
    asked = null,
    blocks = {},
    attack = null,
    verdict = null, // who dies, when the person changed it by hand
    ended = null,
    own = false, // the action being done is one of these, not the person's
    run_ = 0,
    striking = -1, // the run whose blows are on their way
    landing = -1, // the same for its own
    threatened = false; // its attack already has its threads
  const prefs = { pace: "plain", stop: false };
  try {
    Object.assign(prefs, JSON.parse(localStorage.getItem(KEPT)) || {});
  } catch {}
  const keep = () => {
    try {
      localStorage.setItem(KEPT, JSON.stringify(prefs));
    } catch {}
  };

  const game = () => PlayUI.game,
    act = (step) => {
      own = true;
      try {
        PlayUI.act(step.type ? step : { type: "horde", ...step });
      } finally {
        own = false;
      }
    },
    theirs = (now = game()) => now.seats[H.HORDE].zones,
    here = () => PlayUI.isOpen() && !!game().horde,
    boxOf = ({ x, y, w }) => ({ x: x - w / 2, y: y - (w * L.TALL) / 2, w, h: w * L.TALL });

  /* ---- The scene follows the game ---- */

  function ensure() {
    const now = game(),
      on = !!now.horde;
    if (S.isOn() === on) return;
    PlayScene.set(on ? "horde" : null);
    S.arrange(on);
    if (!on) {
      S.clear();
      X.close();
      PlayLinks.clear("assault");
      PlayResult.close();
      PlayUI.fight(false);
      PlayUI.offer();
    }
    T.draw(now, { still: true });
  }
  function react(now = game(), end) {
    const left = theirs(now).library.length,
      all = Math.max(left, now.horde.set.cards || 1),
      threat = H.threatOf(now).n / Math.max(1, now.seats[0].life);
    PlayScene.react({
      // The sky only starts to clear when a third of its library is gone.
      dawn: end === "won" ? 1 : Math.max(0, (1 - left / all - 0.3) / 0.7) * 0.85,
      threat: end ? 0 : 0.25 + threat * 0.75,
      end,
    });
  }

  /* ---- What the person is deciding ---- */

  // Who stops whom, for the threads between them.
  // On a small card the point stops before the number that hangs from its corner.
  const biteOf = ({ place, marks }) => (place.w < 90 && marks.querySelector(".is-corner") ? -0.5 : undefined);
  const tied = (made) =>
    Object.entries(made).flatMap(([key, by]) => {
      const item = S.item(key);
      return item ? by.map((id) => ({ id, to: { ...item.place, key, bite: biteOf(item) } })) : [];
    });
  const blocking = {
    can: (id) => asked.attackers.some((attacker) => asked.can[attacker]?.includes(id)),
    targets: () =>
      asked.attackers.flatMap((id) => {
        const item = S.item(id);
        return item ? [{ key: id, el: item.el, box: boxOf(item.place), bite: biteOf(item), rank: blocks[id]?.length ? 1 : 0 }] : [];
      }),
    fits: (id, key) => !!asked.can[key]?.includes(id),
    ties: () => tied(blocks),
    at: (id) => Object.keys(blocks).find((attacker) => blocks[attacker].includes(id)) ?? null,
    send(id, key) {
      blocks = { ...blocks, [key]: [...(blocks[key] || []), id] };
      foresee();
    },
    back(id) {
      blocks = Object.fromEntries(
        Object.entries(blocks).flatMap(([key, by]) => {
          const rest = by.filter((each) => each !== id);
          return rest.length ? [[key, rest]] : [];
        }),
      );
      foresee();
    },
  };
  const ready = (id) => H.ready(game(), id),
    sick = (id) => PlayGame.sick(game(), id),
    // Those that go when all of them are sent. The rest may still be, one by one.
    able = (id) => ready(id) && !sick(id) && PlayCombat.canAttack(game(), id, H.view),
    field = () => game().seats[0].zones.battlefield,
    // Its library is its life: the thread goes to the number that hangs from it.
    foe = () => {
      const { far, library } = S.boxes();
      return [{ key: "foe", el: S.spots.library, box: far, aim: { ...library, h: library.h + 8 }, bite: 0.1 }];
    };
  const attacking = {
    can: ready,
    able,
    targets: foe,
    fits: () => true,
    at: (id) => (attack.has(id) ? "foe" : null),
    send(id) {
      attack.add(id);
      foresee();
      if (PlayCombat.force(game(), [id], H.view).unknown.length) askSize(id);
    },
    back(id) {
      attack.delete(id);
      foresee();
    },
  };
  // Dragging a creature onto the other side starts an attack with it.
  const idle = () =>
    !mode && here() && !game().horde.on && game().step === "play" && !ended
      ? {
          can: ready,
          able,
          targets: foe,
          fits: () => true,
          at: () => null,
          send(id) {
            declare();
            attacking.send(id);
          },
        }
      : null;
  // The person says who dies: touching one that fights changes it.
  const judging = {
    can: (id) => fighters().includes(id),
    ties: () => tied(game().horde.combat?.blocks || {}),
    targets: () => [],
    fits: () => false,
    at: (id) => (verdict.dies.includes(id) ? "dies" : null),
    send: change,
    back: change,
  };
  const fighters = () => {
    const { attackers, blocks: made } = game().horde.combat;
    return [...attackers.filter((id) => made[id]), ...Object.values(made).flat()];
  };
  function change(id) {
    const dies = verdict.dies.includes(id) ? verdict.dies.filter((each) => each !== id) : [...verdict.dies, id];
    verdict = { ...verdict, dies };
    foresee();
  }
  const choosing = {
    can: (id) => asked.ids.includes(id),
    targets: () => [],
    fits: () => false,
    at: () => null,
    send: (id) => act({ do: "answer", ids: [id] }),
    back() {},
  };

  // A creature with a star for its power or toughness has them written before the blows.
  const measuring = {
    can: (id) => asked.unknown.some((each) => each.id === id),
    targets: () => [],
    fits: () => false,
    at: () => null,
    send: askSize,
    back() {},
  };
  function askSize(id) {
    PlayNote.show(t("horde.ask.number", { name: PlayWords.nameOf(game(), id) }), { stay: true, kind: "horde" });
    PlayCardMenu.openSize(id);
  }

  // Each of its creatures that nobody stops has a red thread toward the person, from the attack
  // until the blows. A pile has one.
  function assault() {
    const now = game(),
      combat = !ended && landing !== run_ && now.horde.combat,
      made = mode === "block" ? blocks : combat?.blocks || {},
      at = (id) => () => {
        const place = S.item(id)?.place;
        return place && { ...place, key: id };
      },
      list = (combat ? combat.attackers : []).flatMap((id) => {
        const place = S.item(id)?.place;
        if (made[id]?.length || !place || place.under || place.tip == null) return [];
        // On a small card it hangs beside the number that hangs from its corner.
        const to = () => {
          const { place: own, marks } = S.item(id) || {},
            aside = own?.w < 90 && marks.querySelector(".is-corner") ? own.w / 4 : 0;
          return own && { x: own.x - aside, y: own.tip, w: 0, h: 0, bite: 0, key: "at:" + id };
        };
        return [{ from: at(id), to, foe: true }];
      }),
      // The first ones are sewn when the last of them has come forward.
      first = !threatened,
      after = F.isCalm() ? 1 : F.ms(first ? S.TIME.advance + Math.min(list.length * 40, 240) : S.TIME.shift);
    threatened = !!combat;
    PlayLinks.set("assault", list.map((each) => ({ ...each, after })), { time: F.ms(PlayLinks.TIME.shift) });
  }

  // Blocks that do not stand yet: one with menace is only stopped by two.
  const wrong = (now) => (mode === "block" ? PlayCombat.wrongBlocks(now, H.standing(now, blocks), H.view) : []);
  // Shows where what was chosen leads, before anything is done.
  function foresee() {
    const now = game(),
      [me] = now.seats;
    if (mode === "block") {
      S.preview(blocks);
      const out = H.foresee(now, blocks),
        short = wrong(now).map(({ attacker }) => attacker);
      X.show({ dies: out.dies, short, left: out.unknown.length ? null : me.life - out.life + out.gain });
    } else if (mode === "damage") {
      X.show({ dies: verdict.dies, left: me.life - verdict.life + verdict.gain });
    } else if (mode === "attack") {
      const { n, unknown } = PlayCombat.force(now, [...attack], H.view);
      if (!unknown.length && PlayNote.kind() === "horde") PlayNote.close();
      S.foresee(attack.size ? theirs(now).library.length - n : null);
      X.show({ forward: [...attack] });
    }
    label();
  }
  function declare(ids = []) {
    attack = new Set(ids);
    setMode("attack");
    foresee();
  }
  // In the combat itself there is still an attack to declare, and only who was sent goes back.
  function giveUp() {
    if (game().phase === "combat" && attack.size) return declare();
    setMode((attack = null));
    label();
  }
  function setMode(to, ask = null) {
    const same = mode === to && JSON.stringify(asked) === JSON.stringify(ask);
    if (same) return X.paint();
    // The fight that was open is closed with what it was asked, before that changes.
    X.close();
    asked = ask;
    if (mode === "block" && to !== "block") (S.preview(null), (blocks = {}));
    if (mode === "attack" && to !== "attack") ((attack = null), S.foresee(null));
    mode = to;
    root.dataset.deciding = to || "";
    if (to === "block") X.open(blocking);
    else if (to === "attack") X.open(attacking);
    else if (to === "damage") X.open(judging);
    else if (to === "choose") X.open(choosing);
    if (to === "block" || to === "damage") foresee();
    if (to === "choose") PlayNote.show(t("horde.ask." + ask.kind, { name: ask.name }), { stay: true, kind: "horde" });
    else if (to === "number") {
      X.open(measuring);
      askSize(ask.unknown[0].id);
    } else if (PlayNote.kind() === "horde") PlayNote.close();
  }
  const stopsAt = (ask) => prefs.pace === "step" || paused || ask.result.doubts.length > 0;

  // After anything: what is asked of the person now, and what the button says.
  function update() {
    if (!here()) return;
    const now = game(),
      out = H.outcome(now);
    if (out) {
      if (ended !== out) finish(out);
      return label();
    }
    if (ended) {
      ended = null;
      PlayResult.close();
    }
    react(now);
    const next = H.next(now),
      ask = next?.ask;
    if (ask?.kind === "block") {
      blocks = H.standing(now, blocks);
      setMode("block", ask);
    } else if (ask?.kind === "damage" && (mode === "damage" || stopsAt(ask))) {
      verdict ||= ask.result;
      setMode("damage", { kind: "damage" });
    } else if (ask && (ask.kind === "sacrifice" || ask.kind === "discard")) setMode("choose", ask);
    else if (ask?.kind === "number") setMode("number", ask);
    else if (!next && now.step === "play" && (attack || (now.phase === "combat" && field().some(ready)))) {
      attack = new Set([...(attack || [])].filter((id) => field().includes(id) && ready(id)));
      setMode("attack");
      foresee();
    } else setMode(null);
    if (mode !== "damage") verdict = null;
    label();
  }
  const waking = (now) => (now.horde.turns || now.horde.on ? 0 : now.horde.set.prep + (now.horde.late || 0) - Math.max(1, now.turn) + 1);
  const write = (el, text) => el.textContent !== text && (el.textContent = text);
  // While the turn is the person's the yellow button walks through it, and the small one passes
  // it. An attack with somebody in it is what comes next.
  const isMine = () => !ended && !game().horde.on && (!mode || mode === "attack");
  function label() {
    if (!here()) return;
    PlayUI.fight(mode === "attack" || striking === run_);
    const now = game(),
      short = wrong(now).length > 0,
      left = ended ? 0 : waking(now);
    S.call(left > 0 ? plural("horde.wakesIn", left, { n: left }) : t("horde.name"));
    assault();
    if (isMine())
      PlayUI.offer(attack?.size || striking === run_ ? { text: t("horde.attack"), alone: false } : undefined);
    else {
      const going = !mode && !ended && running && !paused;
      PlayUI.offer({
        text: ended
          ? t("horde.again")
          : mode === "block"
            ? t(short ? "horde.oneMore" : Object.keys(blocks).length ? "horde.block" : "horde.noBlock")
            : t(mode === "damage" ? "horde.damage" : going ? "horde.pause" : "horde.continue"),
        alone: true,
        off: short || mode === "choose" || mode === "number",
        running: going,
      });
    }
    S.spots.library.classList.toggle("is-open", !!idle() && field().some((id) => ready(id) && !sick(id)));
  }

  /* ---- Its turn ---- */

  async function run() {
    if (running || !here()) return;
    running = true;
    const mine = ++run_;
    try {
      for (;;) {
        if (!here() || mine !== run_ || paused) break;
        const now = game(),
          next = H.next(now);
        if (!next || H.outcome(now)) break;
        if (next.ask && !(next.ask.kind === "damage" && !stopsAt(next.ask) && mode !== "damage")) break;
        label();
        await perform(next.action, mine);
        if (mine !== run_) return;
        if (prefs.pace === "step" && game().horde?.on) paused = true;
      }
    } finally {
      if (mine === run_) {
        running = false;
        update();
      }
    }
  }
  async function perform(step, mine) {
    const now = game(),
      zones = theirs(now);
    F.speed = SPEED[prefs.pace];
    switch (step.do) {
      case "reveal": {
        const token = PlayGame.defOf(now, now.cards[zones.library[0]]).token;
        act(step);
        return F.wait(token ? 150 : 400);
      }
      case "resolve":
        // It stays large to be read. A touch keeps it there, and so does asking to always stop.
        if (read !== step.id) {
          read = step.id;
          if (prefs.stop || prefs.pace === "step") return void (paused = true);
          if (prefs.pace !== "fast") {
            reading = true;
            label();
            await F.wait(READ);
            reading = false;
            if (paused || mine !== run_) return;
          }
        }
        act(step);
        return F.wait(460);
      case "trigger": {
        const item = S.item(step.id);
        if (item && !F.isCalm())
          item.el.animate(
            [
              { scale: item.el.style.scale },
              { scale: String((item.place.w / T.BASE) * 1.07) },
              { scale: item.el.style.scale },
            ],
            {
              duration: F.ms(260),
              easing: S.S,
            },
          );
        await F.wait(140);
        if (mine !== run_) return;
        act(step);
        return F.wait(420);
      }
      case "attack":
        act(step);
        return F.wait(S.TIME.advance + Math.min((game().horde.combat?.attackers.length || 1) * 40, 240) + 200);
      case "damage":
        await clash(step, mine);
        return F.wait(520);
      case "wake":
        act(step);
        return F.wait(340);
      default:
        act(step);
        return F.wait(step.do === "end" ? 240 : 380);
    }
  }
  // The blows land, and only then the game takes the damage.
  async function clash(step, mine) {
    const now = game(),
      { attackers, blocks: made } = now.horde.combat,
      landed = [];
    // Their threads leave as they go.
    landing = mine;
    assault();
    attackers.forEach((id, i) => {
      const item = S.item(id);
      if (!item) return;
      const by = (made[id] || []).map((each) => T.item(each)).filter(Boolean),
        wait = Math.min(i * 40, 240);
      if (by.length) {
        landed.push(X.strike(item.el, item.place, 0, item.place.w * 0.14, wait));
        for (const blocker of by) X.strike(blocker.el, blocker.place, 0, -blocker.place.w * 0.12, wait);
      } else landed.push(X.strike(item.el, item.place, 0, item.place.w * L.TALL * 0.34, wait));
    });
    if (landed.length) await landed[0];
    if (mine !== run_) return;
    // What the blow kills carries the cut for a moment, the same one the person saw before.
    const dead = (verdict || H.foresee(now, made)).dies.map((id) => (S.item(id) || T.item(id))?.el).filter(Boolean);
    if (dead.length) {
      for (const el of dead) el.classList.add("mz-dies");
      await F.wait(200);
      for (const el of dead) el.classList.remove("mz-dies");
      if (mine !== run_) return;
    }
    const result = verdict;
    verdict = null;
    act({ ...step, ...(result && { result }) });
  }
  function pause() {
    if (!here() || !game().horde.on || paused) return;
    paused = true;
    if (reading) F.hurry();
    label();
  }
  function resume() {
    paused = false;
    run();
    label();
  }

  /* ---- The person attacks ---- */

  let answering = false; // what the attack set off is being answered
  async function strikeAtIt() {
    if (answering) return;
    const ids = [...attack],
      { record } = PlayUI;
    answering = true;
    const go = await PlaySuggest.attacking({ horde: ids });
    answering = false;
    if (!go || !here() || PlayUI.record !== record || !attack?.size) return;
    const { library } = S.boxes(),
      mine = ++run_;
    striking = mine;
    setMode(null);
    running = true;
    label();
    const landed = ids.map((id, i) => {
      const item = T.item(id);
      if (!item) return F.wait(0);
      const dx = library.x + library.w / 2 - item.place.x,
        dy = library.y + library.h / 2 - item.place.y,
        far = Math.hypot(dx, dy),
        reach = Math.min(far, item.place.w * 0.9);
      return X.strike(item.el, item.place, (dx / far) * reach, (dy / far) * reach, Math.min(i * 40, 200));
    });
    await landed[0];
    running = false;
    if (mine !== run_) return;
    striking = -1;
    act({ do: "hit", ids, ...(go.length && { also: go.flatMap((each) => each.ids) }), attack: true });
  }

  /* ---- The end ---- */

  function finish(out) {
    ended = out;
    running = false;
    setMode(null);
    react(game(), out);
    // It walks over what is left of the person's side.
    if (out === "lost" && !F.isCalm()) {
      const { mine } = S.boxes();
      S.line().forEach((item, i) => {
        item.el.classList.add("is-marching");
        item.el.animate(
          [
            { transform: "none" },
            { transform: `translateY(${((mine.y + mine.h * 0.3 - item.place.y) / item.place.w) * T.BASE}px)` },
          ],
          { duration: 1100, delay: 150 + i * 45, easing: "cubic-bezier(0.5, 0, 0.3, 1)", fill: "forwards" },
        );
      });
    }
    PlayResult.show(out, { again, levels: PlayUI.leave });
  }
  function again() {
    PlayResult.close();
    PlayUI.restart();
  }

  /* ---- The doors of the table ---- */

  const gone = (told) => new Map(told.filter((each) => each.what === "gone").map((each) => [each.id, each.zone]));
  function acted(told, before, action) {
    ensure();
    if (!here()) return;
    // Choosing a phase is giving up the attack that was being declared.
    if (mode === "attack" && action.type === "phase" && action.to !== "combat") setMode(null);
    const now = game(),
      said = (what) => told.find((each) => each.what === what);
    if (said("deal") || said("sit")) {
      run_++;
      running = paused = false;
      ended = read = null;
      PlayResult.close();
      S.clear();
      S.draw(now, { still: true });
      // Each game has other cards, and only those are asked for.
      PlayImages.ahead(H.kindsOf(now));
      return update();
    }
    // What a card makes leaves from that card.
    const by = said("trigger")?.id || (said("create") && before.seats[H.HORDE]?.zones.stack.at(-1)),
      from = by && S.item(by)?.place;
    S.draw(now, { from: from ? { ...from, z: 30 } : null, gone: gone(told) });
    const lost = before.seats[0].life - now.seats[0].life;
    if (lost > 0 && before.horde) X.hit(lost);
    // Who dies was told before the person changed the table.
    if (!own) verdict = null;
    const hit = said("hit");
    if (hit?.n && !F.isCalm())
      S.spots.library.animate([{ translate: "0 0" }, { translate: "0 -7px", offset: 0.3 }, { translate: "0 0" }], {
        duration: 260,
        easing: S.S,
      });
    // Whatever the person does in its turn, it waits for them.
    if (now.horde.on && before.horde?.on && !own && !mode) paused = true;
    update();
    if (!running) run();
  }
  function went() {
    ensure();
    if (!here()) return;
    run_++;
    running = false;
    paused = game().horde.on;
    read = verdict = null;
    blocks = {};
    setMode(null);
    S.draw(game());
    update();
  }
  function entered() {
    ensure();
    if (!here()) return;
    run_++;
    running = false;
    ended = null;
    // Opened again in the middle of its turn, it waits where it was.
    paused = game().horde.on;
    S.clear();
    S.draw(game(), { still: true });
    update();
  }
  // The yellow button. What is not its own is left to the steps of the turn.
  function step() {
    if (!here() || game().step === "opening") return false;
    if (isMine()) {
      if (running) return true;
      if (!attack?.size) return false;
      return (strikeAtIt(), true);
    }
    if (ended) return (again(), true);
    if (mode === "block") {
      const made = blocks;
      act({ do: "block", blocks: made });
    } else if (mode === "damage") {
      const mine = ++run_;
      running = true;
      setMode(null);
      clash({ do: "damage" }, mine).then(() => {
        running = false;
        update();
        run();
      });
    } else if (!mode) paused || !running ? resume() : pause();
    return true;
  }
  // The turn is passed, and an attack that was not made with it. With nothing to pass, the
  // yellow button is the only one there is.
  function turn() {
    if (!here() || game().step === "opening") return false;
    if (!isMine()) return step();
    if (running) return true;
    setMode(null);
    read = null;
    act(H.pass(game()));
    return true;
  }
  // At the start of the person's turn, one undo goes back over all that the horde did.
  function undo(record) {
    if (!here() || game().horde.on || !record.at) return null;
    if (!record.toldAt(record.at - 1).some((each) => each.what === "sleep")) return null;
    const start = H.turnStart(record);
    return start == null ? null : () => record.goTo(start);
  }

  /* ---- Its cards and its piles ---- */

  S.layer.addEventListener("click", (e) => {
    if (!here()) return;
    const card = e.target.closest(".mz-card"),
      pile = e.target.closest(".mz-spot")?.dataset.pile;
    if (card)
      return void (X.aim(card.dataset.horde) || PlayTheirs.tap(card, e) || (card.dataset.in !== "library" && PlayBig.show(card.dataset.horde)));
    if (pile === "graveyard") return buried();
    if (pile === "library" && !game().horde.on && game().step === "play" && !ended) {
      // Once to declare an attack, again to send everybody, and again to give it up.
      if (mode === "attack") attack.size || !field().some(able) ? giveUp() : declare(field().filter(able));
      else if (!mode) declare();
    }
    if (e.target.closest(".mz-marks")) return PlayMarks.open(S.marks);
    if (e.target === S.name) menu();
  });
  function buried() {
    const now = game(),
      list = PlayMenu.make("div", "mz-buried");
    for (const id of [...theirs(now).graveyard].reverse()) {
      const one = PlayMenu.make("button", "mz-small");
      one.type = "button";
      one.setAttribute("aria-label", PlayWords.nameOf(now, id));
      one.append(PlayMenu.make("span", "play-face"));
      PlayImages.fill(one.firstChild, PlayGame.defOf(now, now.cards[id]), 0);
      one.addEventListener("click", () => {
        const { left: x, top: y, width: w, height: h } = one.getBoundingClientRect();
        PlayTheirs.open(id, { x, y, w, h });
      });
      list.append(one);
    }
    const { left: x, top: y, width: w, height: h } = S.spots.graveyard.getBoundingClientRect();
    PlayMenu.open({
      name: `${t("horde.name")}, ${PlayWords.zone("graveyard")}`,
      at: { x, y, w, h },
      under: true,
      rows: () => [
        { title: PlayWords.zone("graveyard") },
        { node: list },
        list.firstChild && {
          text: t("horde.exileAll"),
          act: () => PlayUI.act({ type: "move", ids: theirs().graveyard, zone: "exile" }),
        },
      ],
    });
  }
  let many = 1;
  function menu() {
    const {
        left: x,
        top: y,
        width: w,
        height: h,
      } = (S.name.hidden ? document.getElementById("play-more") : S.name).getBoundingClientRect(),
      pace = (name) => ({
        text: t("horde.pace." + name),
        stay: true,
        act: () => ((prefs.pace = name), keep()),
        node: null,
      });
    PlayMenu.open({
      name: t("horde.name"),
      at: { x, y, w, h },
      under: true,
      focus: true,
      rows: () => [
        ...PlayTheirs.several(),
        { rule: true },
        { title: t("horde.pace") },
        ...["plain", "fast", "step"].map((name) => {
          const row = PlayMenu.make("button", "", "");
          row.type = "button";
          row.append(PlayMenu.make("span", "", pace(name).text));
          if (prefs.pace === name) row.setAttribute("aria-current", "true");
          row.addEventListener("click", () => {
            prefs.pace = name;
            keep();
            PlayMenu.render();
          });
          return { node: row };
        }),
        { on: prefs.stop, text: t("horde.stop"), change: (on) => ((prefs.stop = on), keep()) },
        { rule: true },
        { steps: { text: t("horde.hurt"), value: many, change: (by) => (many = Math.max(1, many + by)) } },
        { text: plural("horde.hurtN", many, { n: many }), act: () => act({ do: "hit", n: many }) },
        { rule: true },
        { text: t("horde.leave"), act: () => act({ do: "leave" }) },
      ],
    });
  }

  // A touch on the table while it plays: on the person's cards it waits, anywhere else
  // the step that is on its way ends at once.
  root.addEventListener(
    "pointerdown",
    (e) => {
      if (!here() || !running || paused || mode || !game().horde.on) return;
      if (e.target.closest("button:not(.mz-card), input, .play-menu, .play-note, .play-big")) return;
      if (reading || e.target.closest(".play-card")) pause();
      else F.hurry();
    },
    true,
  );
  let focused = 0;
  root.addEventListener("focusin", (e) => (focused = e.timeStamp));
  root.addEventListener(
    "keydown",
    (e) => {
      if (!here()) return;
      if (e.key === "Escape") {
        if (!X.cancel() && mode === "attack") giveUp();
        return;
      }
      const card = e.target.closest?.(".mz-card, .mz-spot"),
        nearest = (list, x) =>
          list.reduce((best, each) => (Math.abs(each.x - x) < Math.abs(best.x - x) ? each : best), list[0]);
      if (card && e.key === " ") {
        e.preventDefault();
        if (card.dataset.horde && card.dataset.in !== "library")
          PlayBig.isOpen() ? PlayBig.close() : PlayBig.show(card.dataset.horde);
        return;
      }
      if (!e.key.startsWith("Arrow")) return;
      const theirs_ = [
        ...S.line().map((item) => ({ el: item.el, x: item.place.x })),
        ...Object.values(S.spots).map((el) => ({ el, x: el.getBoundingClientRect().left })),
      ].sort((a, b) => a.x - b.x);
      if (card) {
        e.preventDefault();
        e.stopPropagation();
        const at = theirs_.findIndex((each) => each.el === card),
          x = theirs_[at]?.x || 0;
        if (e.key === "ArrowDown") {
          const mine = [...T.items]
            .filter(([id]) => T.zoneOf(id) === "battlefield")
            .map(([, item]) => ({ el: item.el, x: item.place.x }));
          if (mine.length) nearest(mine, x).el.focus({ preventScroll: true, focusVisible: true });
        } else
          theirs_[at + (e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0)]?.el.focus({
            preventScroll: true,
            focusVisible: true,
          });
        // Up from the person's first row, when the table had nowhere to go.
      } else if (e.key === "ArrowUp" && focused < e.timeStamp && theirs_.length) {
        const id = document.activeElement?.dataset?.card;
        if (id && T.zoneOf(id) === "battlefield")
          nearest(theirs_, T.item(id).place.x).el.focus({ preventScroll: true, focusVisible: true });
      }
    },
    true,
  );

  // What the horde asks to be thrown away may be in the hand.
  function touch(id) {
    if (!here()) return false;
    if (mode === "choose" && asked.ids.includes(id)) return (act({ do: "answer", ids: [id] }), true);
    if (mode === "number" && measuring.can(id)) return (askSize(id), true);
    return X.touch(id);
  }
  X.starts.push(idle);
  // A card of the horde may be gone from the game when it is told, and was there before.
  const isTheirs = (ids, now, last) => (now.cards[ids[0]] || last?.cards[ids[0]])?.seat === H.HORDE,
    did = (what) => ({ key: "horde." + what, say: (who) => t("horde.log." + what, { who }) }),
    // In the turn of the person it was the person who exiled it.
    fate = (zone, now) => (zone !== "exile" ? did("lose") : now.horde.on ? did("exile") : undefined);
  PlayLog.tell({
    attack: (_, who, now) => (now.horde ? did("attack") : undefined),
    // Those that turn to attack or to stop one of the others are already told.
    tap: ({ ids }, _, now, last, told) =>
      now.horde && (isTheirs(ids, now) ? now.horde.tired?.includes(ids[0]) : told.some(({ what }) => what === "hit"))
        ? ""
        : undefined,
    move({ ids, from, zone, seat }, _, now, last, told) {
      if (!now.horde) return undefined;
      const theirs = isTheirs(ids, now, last);
      if (from === "battlefield" && zone === "battlefield") return did(seat ? "give" : "take");
      if (!theirs) return undefined;
      if (zone === "stack") return told.some(({ what }) => what === "cast") ? "" : did("cast");
      if (zone === "battlefield") return from === "stack" ? "" : did("field");
      if (zone === "exile") return fate(zone, now);
      return from !== "battlefield" ? "" : zone === "graveyard" ? fate(zone, now) : undefined;
    },
    cast: () => did("cast"),
    // What came of something else, or in its own turn, grew by itself.
    count: ({ ids, kind, by }, _, now, last, told) =>
      now.horde && (now.horde.on || told[0].what !== "count") && by > 0 && isTheirs(ids, now, last)
        ? {
            key: ["horde.count", kind, ...ids].join(),
            same: true,
            n: by,
            say: (who, n) => plural("horde.log.count", n, { n, kind: PlayWords.counter(kind), who }),
          }
        : undefined,
    mill: ({ ids, zone }, _, now, last) =>
      now.horde && isTheirs(ids, now, last) ? did(zone === "exile" ? "exile" : "mill") : undefined,
    gone: ({ id, zone, seat }, _, now, last) =>
      now.horde && seat === H.HORDE && last?.cards[id] ? (last.seats[seat].zones.battlefield.includes(id) ? fate(zone, now) : "") : undefined,
    pick: ({ ids }, who, now, last) => (now.horde && isTheirs(ids, now, last) ? `${t("horde.any")}, ${who(ids)}` : undefined),
    create: ({ ids }, _, now, last) => (now.horde && isTheirs(ids, now, last) ? did("create") : undefined),
    block({ blocks }) {
      const ids = [...new Set(Object.values(blocks).flat())];
      return ids.length ? { ...did("block"), ids } : "";
    },
    hit: ({ n }, _, now) => (n && now.horde ? { key: "horde.hit", n, say: (_, all) => plural("horde.log.hit", all, { n: all }) } : undefined),
    player: ({ kind, to, seat }, _, now, last) =>
      now.horde && seat === H.HORDE
        ? {
            key: "horde.player." + kind,
            n: to - (last?.seats[seat]?.counters[kind] || 0),
            total: to,
            mark: { sign: kind },
            say: (_, n) => `${t("horde.name")}, ${PlayWords.player(kind)} ${n < 0 ? "\u2212" : "+"}${Math.abs(n)}`,
          }
        : undefined,
    hold: () => did("hold"),
    free: () => did("free"),
  });
  PlayModes.add({
    name: "horde",
    sit: PlayHordeSetup.sit,
    leave: { type: "horde", do: "leave" },
    async best({ level }) {
      const turn = PlayResult.bestOf(level);
      return turn ? t("horde.record", { n: turn }) : "";
    },
    // On a low table there is no room for its name, and its menu is opened from the other one.
    more: () => (here() && S.name.hidden ? [{ text: S.name.textContent, act: menu }] : []),
    marks() {
      if (!here()) return [];
      return [
        {
          name: t("horde.name"),
          counters: game().seats[H.HORDE].counters,
          kinds: ["poison"],
          give: (kind, by) => PlayUI.act({ type: "player", kind, by, seat: H.HORDE }),
        },
      ];
    },
    main: touch,
    tap: touch,
    aims: (id, x, y) => here() && X.aims(id, x, y),
    dropAt: (id, x, y) => (here() ? X.dropAt(id, x, y) || PlayTheirs.dropAt(id, x, y) : null),
    dropEnd: () => X.dropEnd(),
    step,
    turn,
    away: () => here() && game().horde.on && t(game().horde.combat?.attackers.length ? "horde.attacks" : "horde.name"),
    undo,
    acted,
    went,
    entered,
    // The life may have been changed by hand while the blocks are chosen.
    refresh() {
      if (!here()) return;
      if (mode === "block" || mode === "damage") foresee();
      else label();
    },
    resized() {
      if (!here()) return;
      S.arrange(true);
      T.draw(game(), { still: true });
      S.draw(game(), { still: true });
      foresee();
      PlayLinks.follow();
    },
    // A panel beside the table takes room from both mats.
    inset() {
      if (!here()) return;
      S.arrange(true);
      S.draw(game());
      X.paint();
      assault();
    },
    shut() {
      run_++;
      running = paused = false;
      mode = attack = ended = null;
      threatened = false;
      PlayLinks.clear("assault");
      X.close();
      PlayResult.close();
      PlayScene.set(null);
      S.arrange(false);
      S.clear();
    },
  });
  // Brought in the middle of a game that already has one.
  if (PlayUI.isOpen()) entered();

  return {
    prefs,
    update,
    pause,
    resume,
    get state() {
      return { running, paused, mode, ended, reading };
    },
  };
})();
