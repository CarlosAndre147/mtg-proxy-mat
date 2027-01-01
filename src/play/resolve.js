/* A spell that resolves and an ability that is paid for: both do what their text says as the
 * answers of a card do (offers.js), and ask for what they point at in the same way (suggest.js).
 * What there is to pay and to say before is in costs.js, and here it is asked.
 *
 *   spell(id)     resolves the one on the stack, and tells whether it was done here
 *   fire(id, says) sets off an ability whose moment the person tells of
 *   rows(id)      the abilities of a card as rows of its menu, and the other ways to cast it
 *
 * What the text does that is not known stays as it was: the spell goes to its place, and the rest
 * is for the person. */
window.PlayResolve = (() => {
  const now = () => PlayUI.game,
    isOn = () => now().options.suggest !== false,
    faceOf = (id) => PlayMoves.faceOf(id),
    boxOf = (id) => PlayCardMenu.boxOf(id),
    nameOf = (id) => PlayWords.nameOf(now(), id);

  /* ---- A spell ---- */

  function spell(id) {
    const face = faceOf(id);
    if (!isOn() || now().cards[id].seat !== 0 || !(face.spell || face.halves?.some((half) => half.spell))) return false;
    if (!PlayCosts.questions(now(), id).length && !PlayCosts.resolve(now(), id)) return false;
    ask(id, {});
    return true;
  }
  /* One question after the other. The next ones are looked for again each time, as a price that is
   * paid may change what the spell does. */
  function ask(id, says) {
    const { record } = PlayUI,
      { at } = record,
      title = t("play.chooseFor", { name: PlayCosts.nameOf(now(), id, says) }),
      next = (more) => {
        // Something else was done while it was asking.
        if (PlayUI.record !== record || record.at !== at) return PlaySuggest.hold(false);
        ask(id, { ...says, ...more });
      },
      open = PlayCosts.questions(now(), id, says).find(({ what }) => says[what] == null);
    if (!open) return cast(id, says);
    const pick = (more) => question(id, "pick", { title, ...more });
    if (open.what === "half")
      return pick({ options: open.list.map(({ says: text, half }) => ({ text, value: half })), then: ([half]) => next({ half }) });
    if (open.what === "price")
      return pick({ options: open.list.map(({ says: text, can }, i) => ({ text, value: i, off: !can })), then: ([price]) => next({ price }) });
    if (open.what === "ways") {
      // Escalate is paid for by the modes that are chosen, after them.
      const list = open.list.filter(({ way }) => way !== "escalate");
      if (!list.length) return next({ ways: [] });
      return pick({
        options: list.map(({ way, says: text, can }) => ({ text, value: way, off: !can })),
        least: 0,
        most: list.length,
        then: (ways) => timesOf(id, list.filter(({ way, many }) => many && ways.includes(way)), {}, (times) => next({ ways, times })),
      });
    }
    pick({
      options: open.list.map(({ says: text, cost, worth }, i) => ({ text: text.replace(/^[•+]\s*/, "").replace(/^(?:\{P\})+/, worth) + (cost?.mana ? ` ${cost.mana}` : ""), value: i, worth })),
      limit: open.worth,
      least: open.least,
      most: Math.min(open.most, open.list.length),
      then: (modes) => {
        const over = modes.length - 1,
          { escalate } = PlayMoves.faceOf(id).spell || {};
        next({ modes, ...(escalate && over > 0 && { ways: [...(says.ways || []), "escalate"], times: { ...says.times, escalate: over } }) });
      },
    });
  }
  function question(id, how, more) {
    PlaySuggest.hold(true);
    PlayChoose[how]({ ...more, at: boxOf(id), back: () => PlaySuggest.hold(false) });
  }
  function timesOf(id, [first, ...rest], times, then) {
    if (!first) return then(times);
    question(id, "number", { title: first.says, text: "", then: (n) => timesOf(id, rest, { ...times, [first.way]: n }, then) });
  }
  function cast(id, says) {
    const last = PlayCosts.ends(now(), id, says),
      offers = PlayCosts.resolve(now(), id, says);
    // One of the things that were chosen is only for the person to do, and all of them are told.
    if (!offers) {
      const { list = [] } = PlayCosts.questions(now(), id, says).find(({ what }) => what === "modes") || {},
        words = (says.modes || []).map((i) => list[i]?.says).filter(Boolean);
      if (words.length) PlaySuggest.leave(id, words.join(" "));
      PlayUI.act(last);
      return PlaySuggest.hold(false);
    }
    // A price that the table does not know how to take is told.
    const { owed } = (says.half != null && faceOf(id).halves?.[says.half]?.spell) || faceOf(id).spell || {};
    if (owed) PlaySuggest.leave(id, owed);
    const [first, ...copies] = offers;
    PlaySuggest.run({ ...first, last, name: PlayCosts.nameOf(now(), id, says) }, copies.map((copy) => ({ ...copy, name: PlayCosts.nameOf(now(), id, says) })));
  }

  /* ---- The rows of a menu ---- */

  function rows(id) {
    if (!isOn() || PlayGroup.of(id).length > 1) return [];
    const zone = PlayTable.zoneOf(id),
      abilities = PlayCosts.presses(now(), id).map(({ press, can }) => rowOf(press.says, can, () => use(id, press))),
      casts = PlayCosts.casts(now(), id).map(({ cast: { says, half }, can, offer }) => rowOf(says, can, () => (offer ? PlaySuggest.run(offer) : begin(id, half)))),
      // The other half of a creature is cast from its menu, as a click is for the creature.
      face = faceOf(id),
      others =
        ["hand", "command"].includes(zone) && !PlayCards.isSpell(face.type)
          ? (face.halves || []).map((half, i) => rowOf(`${half.name} ${half.cost || ""}`.trim(), true, () => begin(id, i)))
          : [];
    const told = PlayCosts.fires(now(), id).map((one) => rowOf(one.fire.says, one.can, () => begun(id, one), t("play.fire")));
    return [...others, ...casts, ...abilities, ...told];
  }
  const fireOf = (id, says) => (isOn() ? PlayCosts.fires(now(), id).find(({ fire, can }) => can && fire.says === says) : null);
  function fire(id, says) {
    const one = fireOf(id, says);
    if (one) begun(id, one);
  }
  const modesOf = (id, modes) =>
    modes.list.map((mode, i) => ({ text: mode.says.replace(/^[•+]\s*/, ""), value: i, off: !mode.does || PlayOffers.isPicked(now(), id, modes, mode) }));
  // Which opponent it was is asked where there are several, and then what is chosen of it.
  function begun(id, { fire: one, who }) {
    const title = t("play.chooseFor", { name: nameOf(id) }),
      go = (says) => {
        const offer = PlayCosts.fire(now(), id, one, says);
        if (offer) PlaySuggest.run(offer);
      },
      ways = (player) => {
        if (!one.modes) return go({ who: player });
        const { least, most } = one.modes;
        PlayChoose.pick({
          title,
          options: modesOf(id, one.modes),
          least,
          most: Math.min(most, one.modes.list.length),
          at: boxOf(id),
          then: (modes) => go({ who: player, modes }),
        });
      };
    if (who.length < 2) return ways(who[0]);
    PlayChoose.pick({ title, options: who.map((value) => ({ text: PlayChoose.playerName(value), value })), at: boxOf(id), then: ([player]) => ways(player) });
  }
  function begin(id, half) {
    PlayUI.act({ type: "move", ids: [id], zone: "stack", ...(half != null && { half }) });
  }
  function use(id, press) {
    const go = (says) => {
      const offer = PlayCosts.press(now(), id, press, says);
      if (offer) PlaySuggest.run(offer);
    };
    if (!press.modes) return go({});
    const { least, most } = press.modes;
    PlayChoose.pick({
      title: t("play.chooseFor", { name: nameOf(id) }),
      options: modesOf(id, press.modes),
      least,
      most: Math.min(most, press.modes.list.length),
      at: boxOf(id),
      then: (modes) => go({ modes }),
    });
  }
  // `name` is what pressing it does, over the words of the card.
  function rowOf(says, can, act, name) {
    const button = PlayMenu.make("button", "play-press");
    button.type = "button";
    // One piece, so that the signs of mana stay in the line of the words.
    const words = PlayMenu.make("span");
    // Signs that follow each other stay in one line, with the full stop after them.
    for (const part of says.split(/((?:\{[^}]+\})+[.,:]?)/).filter(Boolean)) {
      const run = part[0] === "{" ? PlayMenu.make("span", "is-run") : words;
      run.append(...PlayWords.withPips(part));
      if (run !== words) words.append(run);
    }
    if (name) button.append(PlayMenu.make("b", "", name));
    button.append(words);
    button.disabled = !can;
    button.addEventListener("click", () => (PlayMenu.close(), act()));
    return { node: button };
  }
  return { spell, rows, fire, canFire: (id, says) => !!fireOf(id, says) };
})();
