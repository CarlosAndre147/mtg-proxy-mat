/* The menus that are not about a card: library, life, turn, tokens and the rest. */
window.PlaySideMenus = (() => {
  const M = PlayMoves,
    root = document.getElementById("play-mat");
  const now = () => PlayUI.game,
    seat = () => now().seats[0],
    act = (action) => PlayUI.act(action);
  const under = (el) => {
    const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect();
    return { x, y, w, h };
  };

  /* ---- Library ---- */

  let many = 1,
    until = false, // choosing what to reveal the cards until
    most = 0; // the highest mana value that will do, or none
  const KINDS = {
    nonland: ({ type }) => !PlayCards.has(type, "Land"),
    creature: ({ type }) => PlayCards.has(type, "Creature"),
    land: ({ type }) => PlayCards.has(type, "Land"),
    artifact: ({ type }) => PlayCards.has(type, "Artifact"),
    spell: ({ type }) => PlayCards.isSpell(type),
  };
  function find(fits) {
    const { ids, found } = PlayGame.untilFound(
      now(),
      0,
      (def) => fits(def.faces[0]) && (!most || def.cmc < most),
    );
    if (ids.length) PlayPiles.look(ids.length, found ? ids.at(-1) : null);
  }
  const kinds = () => [
    { text: t("play.back"), page: "back", stay: true, act: () => (until = false) },
    { rule: true },
    { title: t("play.until") },
    ...Object.entries(KINDS).map(([kind, fits]) => ({ text: t("play.until." + kind), act: () => find(fits) })),
    { rule: true },
    {
      steps: {
        text: t("play.until.most"),
        value: most ? most - 1 : "\u221e",
        change: (by) => (most = Math.max(0, Math.min(17, most + by))),
      },
    },
  ];
  function library(at, focus) {
    many = 1;
    until = false;
    most = 0;
    const n = () => Math.min(many, seat().zones.library.length || 1);
    PlayMenu.open({
      name: PlayWords.zone("library"),
      at,
      focus,
      rows: () => until ? kinds() : [
        { text: t("play.search"), key: "Q", act: () => PlayPiles.open("library") },
        { text: t("play.shuffle"), key: "S", act: M.shuffle },
        { on: seat().topOpen, text: t("play.topOpen"), change: (on) => act({ type: "topOpen", on }) },
        { rule: true },
        {
          steps: {
            text: t("play.howMany"),
            value: n(),
            change: (by) => (many = Math.max(1, Math.min(seat().zones.library.length, n() + by))),
          },
        },
        { text: plural("play.drawN", n(), { n: n() }), act: () => M.draw(n()) },
        { text: plural("play.lookN", n(), { n: n() }), act: () => PlayPiles.look(n()) },
        { text: plural("play.millN", n(), { n: n() }), act: () => act({ type: "mill", n: n() }) },
        { text: plural("play.exileN", n(), { n: n() }), act: () => act({ type: "mill", n: n(), zone: "exile" }) },
        { text: t("play.until"), page: "on", stay: true, act: () => (until = true) },
      ],
    });
  }

  /* ---- Life and the counters of the player ---- */

  const PLAYER = ["poison", "energy", "experience"],
    OTHER = ["rad", "ticket"],
    // Nobody chooses these for themselves when proliferating all at once.
    UNWANTED = ["-1/-1", "stun", "poison", "rad"];
  const had = (kind) => (Object.hasOwn(seat().counters, kind) ? seat().counters[kind] : 0);
  const wanted = (counters) => Object.keys(counters).some((kind) => counters[kind] > 0 && !UNWANTED.includes(kind));
  // The action that proliferates everything of the person, if there is something to.
  function all() {
    const ids = seat().zones.battlefield.filter((id) => wanted(now().cards[id].counters)),
      player = wanted(seat().counters);
    return ids.length || player ? { type: "proliferate", ids, player, not: UNWANTED } : null;
  }
  function counterSteps(kind) {
    return {
      steps: {
        text: PlayWords.player(kind),
        value: had(kind),
        full: kind === "poison" && had(kind) >= PlayFormats.POISON,
        change: (by) => act({ type: "player", kind, by }),
      },
    };
  }
  // The second page of the life: the counters that are not there yet.
  function otherCounters(back) {
    const give = (kind) => {
      back();
      act({ type: "player", kind, by: 1 });
    };
    const form = PlayMenu.make("form", "play-own"),
      field = PlayMenu.make("input"),
      add = PlayMenu.make("button", "", t("add.btn"));
    field.type = "text";
    field.maxLength = 24;
    field.placeholder = field.ariaLabel = t("play.ownCounter");
    form.append(field, add);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const typed = field.value.trim();
      if (!typed) return;
      give(PlayWords.playerKind(typed, Object.keys(seat().counters)));
      PlayMenu.render(true);
    });
    return [
      { text: t("play.back"), page: "back", stay: true, act: back },
      { rule: true },
      ...OTHER.filter((kind) => !had(kind)).map((kind) => ({
        text: PlayWords.player(kind),
        stay: true,
        act: () => give(kind),
      })),
      { node: form },
    ];
  }
  function life(button) {
    let other = false;
    // Three opponents, and one more commander than those that already did some.
    const { damage } = seat(),
      foes = Math.max(3, ...Object.keys(damage).map((n) => (damage[n] ? Number(n) + 1 : 0)));
    PlayMenu.open({
      name: t("play.life"),
      at: under(button),
      under: true,
      // On a phone the keyboard would cover what was just opened.
      focus: matchMedia("(pointer: fine)").matches,
      rows: () => {
        if (other) return otherCounters(() => (other = false));
        const row = document.createElement("div");
        row.className = "play-life-row";
        for (const by of [-10, -5, 5, 10]) {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = (by > 0 ? "+" : "\u2212") + Math.abs(by);
          b.addEventListener("click", () => {
            act({ type: "life", by });
            PlayMenu.render();
          });
          row.append(b);
        }
        const form = document.createElement("form"),
          field = document.createElement("input");
        form.className = "play-own";
        field.type = "text";
        field.inputMode = "numeric";
        field.value = seat().life;
        field.ariaLabel = t("play.life");
        form.append(field);
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          PlayMenu.close();
        });
        field.addEventListener("change", () => {
          // "35", or "-7" and "+7" as in a sum.
          const text = field.value.trim().replace("\u2212", "-");
          if (!/^[+-]?\d{1,5}$/.test(text)) return void (field.value = seat().life);
          act({ type: "life", ...(/^[+-]/.test(text) ? { by: Number(text) } : { to: Number(text) }) });
          PlayMenu.render();
        });
        field.addEventListener("focus", () => field.select());
        return [
          { node: form },
          { node: row },
          { rule: true },
          ...[...PLAYER, ...Object.keys(seat().counters).filter((kind) => !PLAYER.includes(kind) && had(kind))].map(
            counterSteps,
          ),
          { text: t("play.otherCounter"), page: "on", stay: true, act: () => (other = true) },
          all() && { text: t("play.proliferateAll"), stay: true, same: true, act: () => act(all()) },
          ...(now().options.limit
            ? [
                { rule: true },
                { title: t("play.damage") },
                ...Array.from({ length: foes }, (_, i) => ({
                  steps: {
                    text: t("play.damageFrom", { n: i + 1 }),
                    value: seat().damage[i + 1] || 0,
                    full: seat().damage[i + 1] >= now().options.limit,
                    change: (by) => act({ type: "damage", from: i + 1, by }),
                  },
                })),
              ]
            : []),
          { rule: true },
          { title: t("play.mana") },
          ...PlayGame.COLORS.map((color) => ({
            steps: {
              text: PlayWords.color(color),
              pip: color,
              value: now().mana?.[color] || 0,
              change: (by) => act({ type: "mana", color, by }),
            },
          })),
        ];
      },
    });
  }

  /* ---- Turn, options and what does not fit in the bar ---- */

  function phases(button) {
    PlayMenu.open({
      name: t("play.phases"),
      at: under(button),
      under: true,
      focus: true,
      rows: () =>
        PlayGame.PHASES.map((to) => {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = t("play.phase." + to);
          if (PlayUI.phase === to) b.setAttribute("aria-current", "step");
          b.addEventListener("click", () => {
            PlayMenu.close();
            act({ type: "phase", to });
          });
          return { node: b };
        }),
    });
  }
  // `basic` is what it is while nobody said, which a game saved before it has for its own.
  const option = (key, text, basic = false) => ({
    on: now().options[key] ?? basic,
    text,
    change: (on) => act({ type: "options", set: { [key]: on } }),
  });
  // A game that is being played is not dealt again without asking. Undo still brings it back.
  function restart(button) {
    const { game } = PlayUI;
    if (game.step !== "play" || PlayPlan.isOver(game)) return PlayUI.restart();
    PlayMenu.open({
      name: t("play.restart"),
      at: under(button?.offsetParent ? button : document.getElementById("play-more")),
      under: true,
      focus: true,
      rows: () => [
        { title: t("play.restart.ask") },
        { text: t("play.restart.deal"), act: () => PlayUI.restart() },
        { text: t("play.setUp"), act: PlayUI.leave },
        { rule: true },
        { text: t("play.restart.keep"), first: true, act() {} },
      ],
    });
  }
  function more(button) {
    const hidden = (id) => {
      const el = document.getElementById(id);
      return !el.offsetParent && el;
    };
    // Of a deck with a commander it has no place of its own on the mat.
    const aside = seat().zones.sideboard.length > 0 && PlayTable.firstPlace(now()).first === "command";
    PlayMenu.open({
      name: t("play.more"),
      at: under(button),
      under: true,
      focus: true,
      rows: () => [
        ...["play-tokens", "play-luck", "play-redo", "play-restart"]
          .map(hidden)
          .filter(Boolean)
          .map((el) => ({
            text: el.getAttribute("aria-label") || el.textContent.trim(),
            off: el.disabled,
            act: () =>
              el.id === "play-luck" ? PlayLuck.menu(button) : el.id === "play-restart" ? restart(button) : el.click(),
          })),
        { text: t("play.setUp"), act: PlayUI.leave },
        now().step !== "opening" && { text: t("play.log"), key: "J", act: PlayLog.open },
        ...(PlayModes.more?.() || []),
        { text: t("play.changeMat"), act: PlayMat.choose },
        PlayUI.isGuest() && { text: t("play.toTable"), act: PlayUI.toTable },
        { rule: true },
        option("untap", t("play.autoUntap")),
        option("draw", t("play.autoDraw")),
        option("mana", t("play.countMana")),
        option("suggest", t("play.suggest"), true),
        aside && { rule: true },
        aside && {
          text: PlayWords.zone("sideboard"),
          act: () => PlayPiles.open("sideboard"),
        },
        { rule: true },
        { text: t("play.keys"), key: "?", act: keys },
      ],
    });
  }

  /* ---- Tokens ---- */

  // Tokens and cards with the typed name. A card comes to the table as a token that is a copy
  // of it, which an instant or a sorcery cannot be.
  const canBeToken = ({ key }) => !PlayCards.isSpell(resolvedNames.get(key)?.type_line || "");
  async function anyCard(typed, { lang, signal, show }) {
    const own = await ownRows(typed, { kind: "all", lang, signal });
    if (own) {
      const found = [...own.tokens.slice(0, 12), ...own.cards.filter(canBeToken)];
      return show(found.length ? found : (await guessedRows(typed, signal)).filter(canBeToken));
    }
    let named = [],
      cards = [];
    const put = () => show([...named, ...cards]);
    await Promise.all([
      tokenRows(typed, lang, signal).then((rows) => {
        named = rows.slice(0, 12);
        if (named.length && !signal.aborted) put();
      }),
      suggestCards(typed, {
        lang,
        signal,
        show: (rows) => {
          cards = rows.filter(canBeToken);
          if (cards.length) put();
        },
      }),
    ]);
    signal.throwIfAborted();
    put();
  }
  // The field is made once, as the list of names under it stays with it.
  let finder = null;
  function findAny(take) {
    if (!finder) {
      const form = PlayMenu.make("form", "play-own play-find"),
        label = PlayMenu.make("label", "sr-only"),
        field = PlayMenu.make("input");
      field.type = "text";
      field.id = label.htmlFor = "play-find-token";
      field.autocomplete = "off";
      field.spellcheck = false;
      field.enterKeyHint = "search";
      form.append(label, field);
      const names = FoundCards.bindSearch(field, { suggest: anyCard, host: form, eager: true });
      finder = { form, label, field, names, take };
      form.addEventListener("submit", (e) => (e.preventDefault(), names.open()));
      field.addEventListener("cardchosen", async () => {
        const row = names.chosen(),
          { left, top, width } = field.getBoundingClientRect(),
          card = row.card || resolvedNames.get(row.key) || (await fetchHelperCard(row.english));
        if (!card) return PlayNote.show(t("err.notfound"), { kind: "find" });
        field.value = "";
        finder.take(PlayCards.define({ card }), { x: left + width / 2, y: top, w: 96, r: 0, z: 5000 });
      });
    }
    finder.take = take;
    finder.field.value = "";
    finder.label.textContent = finder.field.placeholder = t("play.findToken");
    return finder;
  }
  // All of the deck, or with `of` the ones that card makes. A single one needs no choosing.
  function tokens(button, of) {
    const sift = (all) => (of && all ? PlayUI.madeBy(of, all) : all);
    let list = sift(PlayUI.tokens());
    const box = of && PlayTable.item(of)?.place;
    if (of && list?.length === 1) return void PlayUI.act({ type: "create", def: list[0] }, { from: { all: box } });
    const grid = PlayMenu.make("div", "play-tokens"),
      make = (def, all) => PlayUI.act({ type: "create", def }, { from: { all } });
    const fill = () => {
      grid.setAttribute("aria-busy", String(!list));
      if (!list)
        return grid.replaceChildren(...Array.from({ length: 4 }, () => PlayMenu.make("i", "play-face is-lit")));
      if (!list.length) return grid.replaceChildren(PlayMenu.make("p", "", t("play.noTokens")));
      grid.replaceChildren(
        ...list.map((def) => {
          const b = PlayMenu.make("button", "play-pick"),
            face = PlayMenu.make("span", "play-face");
          b.type = "button";
          b.setAttribute("aria-label", def.name);
          b.append(face);
          PlayImages.fill(face, def, 0);
          b.addEventListener("click", () => {
            const { left, top, width, height } = b.getBoundingClientRect();
            make(def, { x: left + width / 2, y: top + height / 2, w: width, r: 0, z: 5000 });
          });
          return b;
        }),
      );
    };
    fill();
    if (!list)
      PlayUI.findTokens().then((found) => {
        list = sift(found);
        if (grid.isConnected) {
          fill();
          PlayMenu.render();
        }
      });
    const any =
      !of &&
      findAny(async (def, from) => {
        make(def, from);
        await PlayUI.findTokens();
        PlayUI.keepToken(def);
        list = PlayUI.tokens();
        if (grid.isConnected) fill();
      });
    const at = box
      ? { x: box.x + box.w / 2, y: box.y - (box.w * PlayLayout.TALL) / 2 }
      : button?.offsetParent ? under(button) : under(root.querySelector("#play-more"));
    PlayMenu.open({
      name: t("play.tokens"),
      at,
      under: !box,
      focus: false,
      rows: () => [{ title: t("play.tokens") }, any && { node: any.form }, { node: grid }],
      onClose: () => any && any.names.close(),
    });
  }

  /* ---- The list of keys ---- */

  function keys() {
    const list = PlayMenu.make("dl", "play-keys");
    for (const [key, text] of PlayKeys.list()) {
      const row = PlayMenu.make("div");
      row.append(PlayMenu.make("dt", "", text), PlayMenu.make("dd"));
      row.lastChild.append(PlayMenu.make("kbd", "", key));
      list.append(row);
    }
    const { W } = PlayTable.boxes();
    PlayMenu.open({
      name: t("play.keys"),
      at: { x: W / 2 - 330, y: 64 },
      focus: false,
      rows: () => [{ title: t("play.keys") }, { node: list }],
    });
  }
  return { library, life, phases, restart, more, tokens, keys };
})();
