/* What can be done to one card, with the key of each thing beside it. */
window.PlayCardMenu = (() => {
  const M = PlayMoves;
  const now = () => PlayUI.game;
  // A card of the other side has the same menu, with rows of its own (modes/theirs.js).
  const isTheirs = (id) => !!PlayModes.zoneOf?.(id),
    zoneOf = (id) => PlayTable.zoneOf(id) || PlayModes.zoneOf?.(id),
    itemOf = (id) => PlayTable.item(id) || PlayModes.item?.(id),
    strengthOf = (id) => (PlayModes.strengthOf || PlayGame.strengthOf)(now(), now().cards[id]);

  const ZONES = [
    ["battlefield", "B"],
    ["hand", "H"],
    ["graveyard", "G"],
    ["exile", "E"],
  ];
  // Everywhere the card may go from where it is.
  function ways(id, zone) {
    const theirs = isTheirs(id),
      keyOf = (key) => (theirs ? null : key);
    const rows = ZONES.filter(
      ([to]) =>
        to !== zone && !(to === "battlefield" && (theirs || zone === "hand" || zone === "command" || zone === "stack")),
    ).map(([to, key]) => ({
      text: PlayWords.zone(to),
      to,
      key: keyOf(key),
      act: () => M.send(id, to),
    }));
    rows.push(
      { text: t("play.toTop"), to: "top", key: keyOf("Y"), act: () => M.send(id, "library", "top") },
      { text: t("play.toBottom"), to: "bottom", key: keyOf("Z"), act: () => M.send(id, "library", "bottom") },
      { text: t("play.toNth"), to: "nth", key: keyOf("⇧Y"), page: "on", stay: true, act: () => ((page = "nth"), (nth = 2)) },
      {
        text: t("play.shuffleIn"),
        to: "shuffle",
        key: keyOf("⇧Z"),
        act: () => tuck(id),
      },
    );
    if (now().cards[id].commander && zone !== "command")
      rows.push({ text: PlayWords.zone("command"), to: "command", key: keyOf("⇧H"), act: () => M.send(id, "command") });
    return [{ rule: true }, { title: t("play.moveTo"), pairs: true }, ...rows];
  }
  const tuck = (id) => PlayUI.act({ type: "move", ids: PlayGroup.of(id), zone: "library", tuck: true });
  // A place counted from the top of the library: "third from the top".
  let nth = 2;
  function counted(id) {
    const ids = PlayGroup.of(id),
      { library } = now().seats[now().cards[id].seat].zones,
      most = library.filter((each) => !ids.includes(each)).length + 1;
    nth = Math.min(nth, most);
    return [
      back(),
      { steps: { text: t("play.fromTop"), value: nth, change: (by) => (nth = Math.max(1, Math.min(most, nth + by))) } },
      { main: true, text: t("play.putThere"), act: () => M.send(id, "library", nth - 1) },
    ];
  }
  // The mana it can be tapped for: one button for each way.
  function made(id, ids) {
    const makes = ids.some((each) => now().cards[each].tapped) ? [] : M.makes(ids);
    if (!makes.length) return null;
    const row = PlayMenu.make("div", "play-makes"),
      name = PlayMenu.make("span", "", t("play.tapFor"));
    row.append(name);
    for (const mana of makes) {
      const button = PlayMenu.make("button", "icon-button");
      button.type = "button";
      button.ariaLabel = `${name.textContent}: ${[...mana].map(PlayWords.color).join(", ")}`;
      button.append(...[...mana].map(PlayWords.pip));
      button.addEventListener("click", () => (PlayMenu.close(), M.tapFor(id, mana)));
      row.append(button);
    }
    return { node: row };
  }
  // Of several cards, the number they have or the least and the most of them.
  function numberOf(ids, kind) {
    const all = ids.map((id) => now().cards[id].counters[kind] || 0),
      [least, most] = [Math.min(...all), Math.max(...all)];
    return least === most ? least : `${least}\u2013${most}`;
  }
  function counters(id) {
    const ids = PlayGroup.of(id),
      kinds = [...new Set(ids.flatMap((each) => Object.keys(now().cards[each].counters)))],
      // Those that make one of theirs smaller are as near as the others.
      first = (isTheirs(id) ? ["+1/+1", "-1/-1"] : ["+1/+1"]).filter((kind) => !kinds.includes(kind));
    return [...first, ...kinds].map((kind) => ({
      steps: { text: PlayWords.counter(kind), key: kind === "+1/+1" && !isTheirs(id) && "C", sign: PlaySigns.known(kind), value: numberOf(ids, kind), change: (by) => M.count(id, kind, by) },
    }));
  }
  // With only one it can make, the row says which.
  function token(id) {
    if (now().cards[id].down || !PlayUI.makesTokens(id)) return null;
    const made = PlayUI.madeBy(id, PlayUI.tokens() || []);
    return {
      text: made.length === 1 ? PlayWords.creating(made[0]) : t("play.makeToken"),
      key: "⇧K",
      act: () => PlaySideMenus.tokens(null, id),
    };
  }
  const settle = (id) => {
    const ids = PlayGroup.of(id).filter((each) => PlayGame.sick(now(), each));
    if (ids.length) PlayUI.act({ type: "settle", ids });
  };
  function field(id) {
    const card = now().cards[id],
      ids = PlayGroup.of(id),
      alone = ids.length === 1;
    return [
      {
        text: ids.every((each) => now().cards[each].tapped) ? t("play.untap") : t("play.tap"),
        key: "T",
        act: () => PlayUI.act({ type: "tap", ids }),
      },
      made(id, ids),
      ids.some((each) => PlayGame.sick(now(), each)) && {
        text: t("play.settle"),
        key: "⇧T",
        act: () => settle(id),
      },
      ids.some(M.canFlip) && { text: card.down ? t("play.faceUp") : t("play.flip"), key: "F", act: () => M.flip(id) },
      !card.down && { text: t("play.turnDown"), key: "V", act: () => M.down(id) },
      !alone
        ? null
        : card.on
          ? { text: t("play.detach"), key: "A", act: () => PlayUI.act({ type: "attach", ids: [id], to: null }) }
          : { text: t("play.attach"), key: "A", act: () => PlayPointer.aim(id) },
      { text: t("play.clone"), key: "K", act: () => M.clone(id) },
      alone && token(id),
      optionsOf(id) && goes("choose", titleOf(id)),
      alone && { text: t("play.several"), key: "W", act: () => PlayGroup.toggle(id) },
      card.seat !== 0 && {
        text: t("horde.give"),
        act: () =>
          PlayUI.act({
            type: "move",
            ids: ids.filter((each) => now().cards[each].seat === card.seat),
            zone: "battlefield",
            seat: card.seat,
          }),
      },
      goes("more", t("play.more")),
      ...ways(id, "battlefield"),
      { rule: true },
      ...counters(id),
      goes("kinds", t("play.otherCounter"), isTheirs(id) ? null : "I"),
      ...(sized(ids) ? [{ rule: true }, ...size(id), goes("gives", t("play.give"), isTheirs(id) ? null : "⇧A")] : []),
    ];
  }
  /* Power and toughness as they are to be seen, or a sum such as +3, which is what several
   * cards take at once. Most of what changes them ends with the turn. */
  function size(id) {
    const form = document.createElement("form"),
      ids = PlayGroup.of(id),
      seen = (ids.length === 1 && strengthOf(id)) || null,
      old = [0, 1].map((i) => (seen && /^-?\d+$/.test(seen[i]) ? seen[i] : "")),
      fields = ["art.power", "art.toughness"].map((name, i) => {
        const field = document.createElement("input");
        field.type = "text";
        field.inputMode = "text";
        field.maxLength = 5;
        field.ariaLabel = t(name);
        field.placeholder = seen ? seen[i] : ids.length > 1 ? "+0" : "0";
        field.value = old[i];
        field.addEventListener("focus", () => field.select());
        return field;
      }),
      save = document.createElement("button"),
      bar = document.createElement("span");
    form.className = "play-own play-size";
    bar.textContent = "/";
    save.textContent = t("play.swapDone");
    save.className = "keycap";
    form.append(fields[0], bar, fields[1], save);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const texts = fields.map((field) => field.value.trim().replace("\u2212", "-")),
        wrong = texts.findIndex((text) => text && !/^[+-]?\d{1,4}$/.test(text)),
        // One that was not touched stays as it is.
        wrote = texts.map((text, i) =>
          !text || text === old[i] ? null : /^[+-]/.test(text) ? { by: Number(text) } : { to: Number(text) },
        );
      if (wrong >= 0) return fields[wrong].focus();
      PlayMenu.close();
      if (!wrote.some(Boolean)) return;
      // What others give to one of theirs is not on the card: the difference is what counts.
      if (isTheirs(id))
        wrote.forEach((one, i) => {
          if (one?.to != null && old[i]) wrote[i] = { by: one.to - Number(old[i]) };
        });
      PlayUI.act({ type: "resize", ids, wrote, brief });
    });
    return [{ title: t("art.stats") }, turnOnly(), { node: form }];
  }
  const turnOnly = () => ({ on: brief, text: t("play.brief"), change: (on) => (brief = on) });
  let page = null, // what the menu shows in the place of the rest
    brief = true; // whether what is written ends with the turn
  const back = () => ({ text: t("play.back"), page: "back", stay: true, act: () => (page = null) });
  const goes = (name, text, key) => ({ text, key, page: "on", stay: true, act: () => (page = name) });

  /* What its text asks to choose as it enters, which may count for the size of others: the kinds of
   * creature of the deck, the most common first, a color, or one of the words printed on it. */
  function kindsOfDeck() {
    const many = new Map();
    for (const { def } of Object.values(now().cards)) {
      const [{ type }] = now().defs[def].faces;
      if (PlayCards.has(type, "Creature"))
        for (const kind of (type.split(" // ")[0].split(" — ")[1] || "").split(" ").filter(Boolean)) many.set(kind, (many.get(kind) || 0) + 1);
    }
    return [...many].sort(([a, n], [b, m]) => m - n || a.localeCompare(b)).map(([kind]) => kind);
  }
  const OPTIONS = {
    type: kindsOfDeck,
    color: ({ not }) => [..."WUBRG"].filter((color) => color !== not),
    word: ({ options }) => options,
    land: () => ["Plains", "Island", "Swamp", "Mountain", "Forest"],
  };
  const entryOf = (id) => (!now().cards[id].down && M.faceOf(id).enters) || {},
    optionsOf = (id) => OPTIONS[entryOf(id).choose]?.(entryOf(id)),
    titleOf = (id) => t("play.choose." + (["type", "color"].includes(entryOf(id).choose) ? entryOf(id).choose : "one"));
  function choose(id) {
    const what = entryOf(id).choose,
      is = now().cards[id].chosen?.[what];
    return [
      back(),
      { title: titleOf(id) },
      ...(optionsOf(id) || []).map((value) => ({
        text: what === "color" ? PlayWords.color(value) : value,
        now: value === is,
        act: () => PlayUI.act({ type: "choose", ids: PlayGroup.of(id), what, value }),
      })),
    ];
  }

  // The abilities it was given, by a card or by a word of who plays.
  function gives(id) {
    const ids = PlayGroup.of(id);
    return [
      back(),
      turnOnly(),
      { rule: true },
      ...[...PlayWords.GIVEN, ...PlayWords.BOUND].map((word) => ({
        on: ids.every((each) => word in (now().cards[each].gains || {})),
        text: PlayWords.ability(word),
        sign: word,
        change: (on) => PlayUI.act({ type: "gain", ids, word, on, brief }),
      })),
    ];
  }
  // What few cards ask for.
  function more(id) {
    const ids = PlayGroup.of(id),
      cards = ids.map((each) => now().cards[each]),
      set = (what) => PlayUI.act({ type: "set", ids, ...what }),
      marked = cards.some((card) => Object.keys(card.counters).length);
    return [
      back(),
      { rule: true },
      ...(isTheirs(id)
        ? PlayModes.cardMore(id)
        : [
            { text: t("play.become"), act: () => PlayPointer.aim(id, "copy") },
            cards.some((card) => card.copy) && {
              text: t("play.unbecome"),
              act: () => PlayUI.act({ type: "copy", ids: ids.filter((each) => now().cards[each].copy) }),
            },
          ]),
      { on: cards.every((card) => card.stay || card.frozen), text: t("play.stay"), sign: "stay", change: (stay) => set({ stay }) },
      { on: cards.every((card) => card.out), text: t("play.out"), sign: "out", change: (out) => set({ out }) },
      // What only counts where the table does the combat, or destroys by itself.
      now().horde && {
        on: cards.every((card) => [now().fog].flat().some((one) => one === true || one === card.id)),
        text: t("play.spare"),
        change: (on) => PlayUI.act({ type: "fog", ids, on }),
      },
      (now().horde || now().ghost) &&
        !isTheirs(id) && { on: cards.every((card) => card.regen), text: t("play.word.regeneration"), change: (on) => PlayUI.act({ type: "regenerate", ids, on }) },
      marked && { text: t("play.proliferate"), act: () => PlayUI.act({ type: "proliferate", ids }) },
      marked && { text: t("play.double"), act: () => PlayUI.act({ type: "double", ids }) },
      { rule: true },
      { title: t("play.note") },
      { node: note(ids) },
      ...(sized(ids) ? [] : [{ rule: true }, ...size(id)]),
    ];
  }
  function note(ids) {
    const form = document.createElement("form"),
      field = document.createElement("input"),
      save = document.createElement("button");
    form.className = "play-own";
    field.type = "text";
    field.maxLength = 24;
    field.ariaLabel = t("play.note");
    field.value = now().cards[ids[0]].note || "";
    save.textContent = t("play.swapDone");
    save.className = "keycap";
    form.append(field, save);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      PlayUI.act({ type: "set", ids, note: field.value.trim() });
      PlayMenu.close();
    });
    return form;
  }
  const sized = (ids) => ids.some(strengthOf);
  function kinds(id) {
    const form = document.createElement("form"),
      field = document.createElement("input"),
      add = document.createElement("button");
    form.className = "play-own";
    field.type = "text";
    field.maxLength = 24;
    field.placeholder = field.ariaLabel = t("play.ownCounter");
    add.textContent = t("add.btn");
    add.className = "keycap";
    form.append(field, add);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const typed = field.value.trim();
      if (!typed) return;
      const kind = PlayWords.cardKind(typed);
      page = null;
      M.count(id, kind, 1);
      PlayMenu.render();
    });
    const has = now().cards[id].counters;
    return [
      back(),
      { rule: true },
      ...PlayWords.COUNTERS.filter((kind) => !has[kind]).map((kind) => ({
        text: PlayWords.counter(kind),
        stay: true,
        act: () => {
          page = null;
          M.count(id, kind, 1);
        },
      })),
      { node: form },
    ];
  }
  function rows(id, seen) {
    const zone = zoneOf(id);
    // It left while the menu was open: the menu goes with it.
    if (!zone || zone !== seen) return null;
    if (page) return { kinds, gives, more, choose, nth: counted }[page](id);
    if (isTheirs(id)) return PlayModes.cardRows(id, zone, { ways, counters, size, sized, goes });
    if (zone === "battlefield") return field(id);
    const flip = zone !== "library" && now().cards[id] && PlayGame.defOf(now(), now().cards[id]).faces.length > 1;
    const { companion, cast } = now().cards[id],
      { type, beside } = M.faceOf(id),
      isSpell = PlayCards.isSpell(type),
      // A card may let it be played from anywhere.
      play = { text: t(isSpell ? "play.cast" : "play.play"), act: () => M.play(id) };
    const first = {
      sideboard: companion && { main: true, text: t("play.join"), key: "Enter", act: () => M.join(id) },
      hand: { main: true, text: t("play.play"), key: "Enter", act: () => M.play(id) },
      command: { main: true, text: t("play.cast"), key: "Enter", act: () => M.play(id) },
      stack: { main: true, text: t("play.resolve"), key: "Enter", act: () => M.resolve(id) },
      exile: play,
      graveyard: play,
      library: play,
    }[zone];
    return [
      first,
      beside && zone !== "stack" && zone !== "sideboard" && { text: t("play.castName", { name: beside.name }), act: () => M.castBeside(id) },
      zone === "hand" &&
        isSpell && {
          text: PlayWords.zone("battlefield"),
          to: "battlefield",
          key: "B",
          act: () => M.send(id, "battlefield"),
        },
      zone === "hand" && {
        text: t("play.playDown"),
        act: () => PlayUI.act({ type: "move", ids: [id], zone: "battlefield", down: true }),
      },
      flip && { text: t("play.flip"), key: "F", stay: true, act: () => M.flip(id) },
      zone === "command" && {
        steps: {
          text: t("play.tax"),
          value: (now().seats[0].tax[id] || 0) * 2,
          change: (by) => PlayUI.act({ type: "tax", id, by }),
        },
      },
      ["hand", "command", "stack", "graveyard", "exile"].includes(zone) &&
        !isSpell && !cast?.beside && { text: t("play.clone"), act: () => M.clone(id) },
      zone === "stack" && (isSpell || cast?.beside) && { text: t("play.copySpell"), act: () => M.clone(id) },
      // A spell makes them when it resolves, and some cards from the graveyard.
      ["stack", "graveyard"].includes(zone) && token(id),
      ...ways(id, zone),
    ];
  }
  // `only` leaves just the ways to other zones, and `start` is the page it opens on.
  function open(id, at, focus = false, only = false, start = null) {
    const card = now().cards[id],
      zone = zoneOf(id);
    if (!card || !zone) return;
    if (now().step === "opening") return void M.main(id);
    page = start;
    nth = 2;
    brief = true;
    const item = itemOf(id),
      many = PlayGroup.of(id).length;
    item?.el.classList.add("is-current");
    PlayMenu.open({
      name: many > 1 ? plural("play.chosen", many, { n: many }) : PlayWords.nameOf(now(), id),
      card: { def: PlayGame.defOf(now(), card), side: card.side, many: many > 1 && plural("play.chosen", many, { n: many }) },
      rows: () => (only && !page ? (zoneOf(id) === zone ? ways(id, zone).slice(1) : null) : rows(id, zone)),
      at: at || boxOf(id),
      under: !!at?.under,
      focus,
      onClose: () => item?.el.classList.remove("is-current"),
    });
  }
  // Only the place to write its power and toughness.
  function openSize(id) {
    const item = PlayTable.item(id),
      card = now().cards[id];
    if (!item || !PlayGame.strengthOf(now(), card)) return;
    page = null;
    brief = false;
    item.el.classList.add("is-current");
    PlayMenu.open({
      name: `${PlayWords.nameOf(now(), id)}, ${t("art.stats")}`,
      card: { def: PlayGame.defOf(now(), card), side: card.side },
      rows: () => (PlayTable.zoneOf(id) === "battlefield" ? size(id) : null),
      at: boxOf(id),
      onClose: () => item.el.classList.remove("is-current"),
    });
    PlayMenu.el.querySelector(".play-size input")?.focus();
  }
  function boxOf(id) {
    const el = itemOf(id)?.el;
    if (!el) return { x: innerWidth / 2, y: innerHeight / 3 };
    const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect();
    return { x, y, w, h };
  }
  return { open, openSize, settle, tuck, boxOf };
})();
