/* The table before a game: the deck, who it is against and the format, with
 * nothing dealt yet. Each way of playing is the mat it is played on. What is chosen is a
 * plan (plan.js); the page of the game does the rest (play-ui.js). */
window.PlayLobby = (() => {
  const P = PlayPlan,
    { make, steps } = PlayMenu,
    root = document.getElementById("play-mat"),
    box = root.querySelector(".play-lobby"),
    part = (name) => box.querySelector(".pl-" + name),
    [cards, name, change, format, mats] = ["cards", "deck-name", "change", "format", "mats"].map(part),
    none = part("none"),
    start = document.getElementById("play-start"),
    resume = document.getElementById("play-resume");
  let on = false,
    bare = false, // there is no deck, and one is asked for in its place
    busy = false, // a game is about to begin
    deck = null, // null while it is on its way
    lines = null, // its list, as the game has it
    plan = null,
    left = null, // the game that was left, when it can go on
    came = null, // and the plan it is played by
    unwatch = null;

  /* ---- The deck ---- */

  const show = (el, text) => el.textContent !== text && (el.textContent = text);
  // Where the picture is wider than a card it is the art of it (play-lobby.css). A picture
  // somebody made has no art apart, and its upper half is shown.
  const ART = "(max-height: 500px), (min-width: 761px) and (max-width: 999px)",
    sized = (url, size) => url.replace(/\/(small|normal|large|art_crop)\//, `/${size}/`);
  // Its back is there until the picture comes, and stays if it never does.
  function face(urls) {
    const key = urls.join();
    if (cards.dataset.key === key) return;
    cards.dataset.key = key;
    cards.replaceChildren(
      ...(urls.length ? urls : [""]).map((url) => {
        const card = make("i");
        if (!url) return card;
        const picture = make("picture"),
          art = url.includes("cards.scryfall.io/"),
          image = Object.assign(new Image(), { alt: "", draggable: false });
        if (art) picture.append(Object.assign(make("source"), { media: ART, srcset: sized(url, "art_crop") }));
        card.classList.toggle("is-made", !art);
        image.addEventListener("load", () => image.classList.add("is-here"));
        Reconnect.hideMissing(image);
        picture.append(image);
        image.src = sized(url, "large");
        card.append(picture);
        return card;
      }),
    );
  }
  const pictureOf = (card) => cardPreviewUrl(card, 0) || "";
  // The name is the button that changes it.
  function call(title) {
    show(name, title);
    change.setAttribute("aria-label", [t("lobby.deck"), title].filter(Boolean).join(", "));
    change.title = t("lobby.deck");
  }
  // The others there are to play with: those of the table, those of the library that are not
  // on it, and those played a while ago.
  async function others() {
    const here = SessionUI.decks(),
      [played, saved] = await Promise.all([PlayDecks.list(), SessionUI.saved()]);
    return {
      mine: here.map(PlayDecks.face).filter(({ id, count }) => count && id !== deck?.id),
      library: saved
        .filter(({ id }) => id !== deck?.id && !here.some((one) => one.libraryId === id))
        .map(({ id, title, count, counts, updated }) => ({ id, title, count: counts ? counts.total : count, saved: updated })),
      recent: played.filter(({ id }) => id !== deck?.id && !here.some((one) => one.id === id)),
    };
  }
  // The decks of the library are big: each one is read for its picture when its line is seen.
  const arts = new Map(),
    seen = new IntersectionObserver((lines) => {
      for (const { isIntersecting, target } of lines) {
        if (!isIntersecting) continue;
        seen.unobserve(target);
        const { id, saved } = target.dataset,
          key = `${id} ${saved}`;
        if (!arts.has(key)) arts.set(key, SessionUI.savedArt(id).catch(() => (arts.delete(key), "")));
        arts.get(key).then((art) => art && target.isConnected && showArt(target, art));
      }
    });
  function showArt(picture, art) {
    const image = Object.assign(new Image(), { alt: "", src: art });
    Reconnect.hideMissing(image);
    picture.replaceChildren(image);
  }
  function rowOf({ id, title, count, art, saved }) {
    const button = make("button", "pl-other"),
      picture = make("i"),
      about = make("span");
    button.type = "button";
    if (art) showArt(picture, art);
    else if (saved) {
      Object.assign(picture.dataset, { id, saved });
      seen.observe(picture);
    }
    about.append(make("b", "", title), make("small", "", plural("imp.cards", count, { n: count })));
    button.append(picture, about);
    button.addEventListener("click", () => {
      PlayMenu.close();
      PlayUI.change(id);
    });
    return { node: button };
  }
  // A new one is asked for in the same field as on the pages of the ways to play. With no deck
  // it is on the paper, and to change the deck another one opens over the table.
  const pristine = none.querySelector("form").cloneNode(true),
    fieldOf = (form) =>
      DeckField(form, {
        say: (key, values) => t(key === "one" ? "lobby.single" : key, values),
        many: (key, n) => plural(key, n, { n }),
        word: (key) => (key && t(key) !== key ? t(key) : ""),
        mode: () => "",
        home: () => PlayDoor.home(),
        least: () => 2,
        found(id) {
          PlayMenu.close();
          PlayUI.change(id);
        },
      });
  const onPaper = fieldOf(none.querySelector("form"));
  function anotherField() {
    const form = pristine.cloneNode(true),
      field = form.querySelector("textarea");
    for (const el of form.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
    field.ariaLabel = t("imp.fieldLabel");
    field.placeholder = t("imp.placeholder");
    return [form, fieldOf(form)];
  }
  async function openDecks() {
    const now = deck,
      { mine, library, recent } = await others();
    if (!on || deck !== now) return;
    const [field, asked] = anotherField();
    menu(change, t("lobby.deck"), () => [
      { node: field },
      { rule: true },
      mine.length && { title: t("lobby.mine") },
      ...mine.map(rowOf),
      mine.length && library.length && { rule: true },
      library.length && { title: t("workspace.library") },
      ...library.map(rowOf),
      mine.length + library.length && recent.length && { rule: true },
      recent.length && { title: t("lobby.recent") },
      ...recent.map(rowOf),
    ], {
      kind: "decks",
      onClose: () => asked.isAsking() && asked.stop(),
    });
    // Under a finger the keyboard only comes when the field is touched.
    if (matchMedia("(hover: hover)").matches) field.querySelector("textarea").focus();
    else PlayMenu.el.focus();
  }

  /* ---- Its choices ---- */

  // Two numbers with their names: the line breaks between them and not inside one of them.
  const inParts = (text) => text.replace(/(?<!,) /g, "\u00a0");
  const boxOf = (el) => {
    const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect();
    return { x, y, w, h };
  };
  function menu(from, title, rows, more = {}) {
    // The menu keeps inside the table, which was not measured with nothing on it.
    PlayTable.measure();
    // From the side its name is on.
    PlayMenu.open({ name: title, at: { ...boxOf(from), ...(from.closest(".pl-sheet") && { w: 0 }) }, under: true, focus: true, rows, ...more });
  }
  function set(more) {
    plan = { ...plan, ...more };
    paint();
  }
  const option = (key, value) => set({ options: { ...plan.options, [key]: value } });
  function openFormat() {
    const check = (key, text) => ({ on: plan.options[key], text, change: (value) => option(key, value) });
    menu(format, t("play.options"), () => [
      { title: t("play.format") },
      ...PlayFormats.NAMES.map((each) => ({
        text: t("play.format." + each),
        now: plan.options.format === each,
        stay: true,
        // The format of the game that was left comes back with the numbers it had.
        act: () => set(came?.options.format === each ? { options: came.options, race: came.race } : P.inFormat(plan, each)),
      })),
      { rule: true },
      {
        steps: {
          text: t("play.handSize"),
          value: plan.options.hand,
          change: (by) => option("hand", Math.max(1, Math.min(20, plan.options.hand + by))),
        },
      },
      {
        steps: {
          text: t("play.life"),
          value: plan.options.life,
          less: -5,
          more: 5,
          change: (by) => option("life", Math.max(5, plan.options.life + by)),
        },
      },
      check("freeMulligan", t("play.freeMulligan")),
      check("firstDraw", t("play.firstDraw")),
    ]);
  }
  // What is written again keeps the focus where it was.
  function fill(place, ...nodes) {
    const all = () => [...place.querySelectorAll("button, input")],
      at = all().indexOf(document.activeElement);
    place.replaceChildren(...nodes.filter(Boolean));
    if (at >= 0) all()[at]?.focus({ preventScroll: true });
  }
  const setOf = (kind) => mats.querySelector(`[data-kind="${kind}"] .pl-set`);
  let told = {}; // how this deck did, by what was asked about it
  // The record of this deck in what is chosen, when there is one.
  function record(kind) {
    const line = make("p"),
      write = (text) => text && (line.textContent = text);
    if (!deck || plan.against !== kind) return line;
    const key = JSON.stringify([kind, deck.id, plan.level, plan.race, P.ghostOf(plan)]);
    if (key in told) write(told[key]);
    else
      PlayModes.bring(kind)
        .then(() => PlayModes.way(kind).best(plan))
        .then(
          (text) => {
            told[key] = text;
            if (line.isConnected) write(text);
          },
          () => {},
        );
    return line;
  }
  /* Every choice of a mat is a line of the same make: its name, and a control as wide as those of
   * the others. One of a few is a button with what is chosen, which opens the list of them. */
  function pick({ name, value, options, about = "", hint, change }) {
    const row = make("div", "pl-row"),
      title = make("span", "", name),
      button = make("button", "pl-list");
    button.type = "button";
    button.setAttribute("aria-haspopup", "dialog");
    const now = options.find((each) => each.value === value) || options[0];
    button.setAttribute("aria-label", `${name}, ${now.text}`);
    button.innerHTML = "<b></b>" + PlayMenu.icon("M6 9.5l6 6 6-6");
    button.firstChild.textContent = now.text;
    button.addEventListener("click", () =>
      menu(
        button,
        name,
        () => [
          { title: name },
          about && { node: make("p", "", about) },
          ...options.map((each) => ({ ...each, now: each === now, act: () => change(each.value) })),
        ],
        { kind: "pick" },
      ),
    );
    if (hint) title.append(hint);
    row.append(title, button);
    return row;
  }
  function number(about) {
    const row = steps(about);
    row.classList.add("pl-row");
    return row;
  }
  // The ghost goes along with any of them, with the answers it may have.
  function company() {
    const { on: there, level } = plan.ghost[plan.against];
    return [
      pick({
        name: t("lobby.with"),
        hint: PlayHint.mark(() => t("lobby.with"), () => t("ghost.about")),
        about: t("ghost.levels"),
        value: there ? level : "",
        options: [
          { value: "", text: t("lobby.without") },
          ...P.GHOSTS.map((value) => ({ value, text: t("ghost.level." + value) })),
        ],
        change: (value) => ghost(value ? { on: true, level: value } : { on: false }),
      }),
      there && PlayGhostUI.parts({ ghost: plan.ghost[plan.against], set: ghost }).kinds,
    ];
  }
  function ghost(more) {
    set({ ghost: P.withGhost(plan.ghost, plan.against, more) });
    if (P.ghostOf(plan)) PlayModes.bring("ghost").catch(() => {});
  }
  function paintMats() {
    for (const input of mats.querySelectorAll('[name="play-against"]')) {
      input.checked = input.value === plan.against;
      input.closest(".pl-mat").classList.toggle("has-ghost", plan.ghost[input.value].on);
    }
    fill(setOf("alone"), ...company());
    const levels = P.levelsFor(lines || { list: [{ zone: "command" }] });
    fill(
      setOf("horde"),
      pick({
        name: t("lobby.level"),
        value: plan.level,
        options: Object.keys(P.LEVELS.plain).map((value) => ({
          value,
          text: t("horde.level." + value),
          about: inParts(t("horde.levelN", levels[value])),
        })),
        change: (value) => set({ level: value }),
      }),
      ...company(),
      record("horde"),
    );
    const { foes, life } = plan.race,
      race = (more) => set({ race: { ...plan.race, ...more } });
    fill(
      setOf("race"),
      number({ text: t("race.foes"), value: foes, change: (by) => race({ foes: Math.max(1, Math.min(P.FOES, foes + by)) }) }),
      number({
        text: t("race.life"),
        value: life,
        less: -5,
        more: 5,
        change: (by) => race({ life: Math.max(5, Math.min(995, life + by)) }),
      }),
      ...company(),
      record("race"),
    );
  }

  /* ---- To the game ---- */

  // A game by its way: the ghost with nobody else has a name of its own.
  const wayOf = (plan) => (plan.against === "alone" && P.ghostOf(plan) ? "ghost" : plan.against);
  const startText = () => t(!left ? "lobby.start" : P.same(plan, came) ? "lobby.another" : "lobby.begin." + wayOf(plan));
  function paintGo() {
    const mayGoOn = !!left && !!plan,
      // Who changed something means another game, and then each button says which one is its own.
      goesOn = mayGoOn && P.same(plan, came);
    resume.hidden = !mayGoOn;
    if (mayGoOn) show(resume, t(goesOn ? "lobby.goOn" : "lobby.back." + wayOf(came), { n: left.turn }));
    show(start, startText());
    start.classList.toggle("primary", !goesOn);
    resume.classList.toggle("primary", goesOn);
    start.disabled = resume.disabled = !deck || busy;
    start.classList.toggle("is-waiting", !deck && !bare);
  }
  async function begin() {
    if (!deck || busy) return;
    const chosen = plan;
    busy = true;
    paintGo();
    try {
      await PlayUI.begin(chosen);
    } catch (error) {
      console.error("Play:", error);
      if (!on) return;
      Reconnect.doubt();
      PlayTable.measure();
      PlayNote.show(t(error.key || "main.playFailed"), { button: t("main.tryAgain"), act: begin, needs: "site", stay: true });
    } finally {
      busy = false;
      if (on) paintGo();
    }
  }
  function goOn() {
    if (!deck || busy) return;
    PlayUI.resume();
  }
  start.addEventListener("click", () => {
    if (!left) return begin();
    menu(start, t("lobby.drop", { n: left.turn }), () => [
      { title: t("lobby.drop", { n: left.turn }) },
      { text: startText(), act: begin },
      { text: t("dlg.cancel"), first: true, act() {} },
    ]);
  });
  resume.addEventListener("click", goOn);
  change.addEventListener("click", openDecks);
  format.addEventListener("click", openFormat);
  mats.addEventListener("change", (e) => {
    if (e.target.name === "play-against") set({ against: e.target.value });
  });
  // What the two games are is told beside their names.
  const hints = ["horde", "race"].map((kind) => {
    const hint = PlayHint.mark(() => t("modes." + kind), () => t("lobby." + kind));
    mats.querySelector(`[data-kind="${kind}"] .pl-name`).after(hint);
    return hint;
  });
  // Whoever points at a mat is about to choose it.
  for (const mat of mats.children)
    mat.addEventListener(
      "pointerenter",
      () => mat.dataset.kind !== "alone" && PlayModes.bring(mat.dataset.kind).catch(() => {}),
      { once: true },
    );
  root.addEventListener("keydown", (e) => {
    if (!on || PlayMenu.el.contains(e.target)) return;
    if (e.key === "Enter" && !e.target.closest("button, a, textarea")) {
      e.preventDefault();
      (resume.classList.contains("primary") && !resume.hidden ? resume : start).click();
    }
  });
  addEventListener(
    "keydown",
    (e) => {
      if (!on || e.key !== "Escape") return;
      if (PlayMenu.close()) (e.preventDefault(), e.stopImmediatePropagation());
    },
    true,
  );

  /* ---- Coming and going ---- */

  function paint() {
    if (!on) return;
    call(name.textContent);
    for (const hint of hints) hint.rename();
    if (plan) {
      paintMats();
      const { options } = plan;
      const [kind, numbered] = format.querySelectorAll("b, small");
      show(kind, t("play.format." + options.format));
      const numbers = plural("lobby.numbers", options.hand, { n: options.hand, life: options.life });
      show(numbered, inParts(numbers));
    }
    paintGo();
  }
  function appear(isBare = false) {
    on = true;
    bare = isBare;
    document.documentElement.classList.toggle("no-play-deck", bare);
    box.hidden = false;
    root.classList.add("is-lobby");
  }
  // There is no deck yet. The rest can be chosen before it comes.
  function empty({ against, kept }) {
    appear(true);
    unwatch?.();
    unwatch = deck = left = came = lines = null;
    plan = kept?.plan || P.fresh(PlayGame.optionsFor({ format: "commander" }));
    if (against) plan = P.toward(plan, against);
    call("");
    face([]);
    paint();
  }
  // The deck is on its way: what is known of it is already here, and the rest waits.
  function wait(id, against, kept) {
    appear();
    deck = left = came = lines = null;
    plan = kept?.plan || P.fresh(PlayGame.optionsFor({ format: "commander" }));
    if (against) plan = P.toward(plan, against);
    change.disabled = format.disabled = true;
    const look = (load) => {
      if (load?.id !== id) return;
      call(load.title || "");
      if (load.art) face([load.art]);
      start.style.setProperty("--done", load.done || 0);
    };
    face([]);
    call("");
    PlayDecks.about(id).then((about) => about && !deck && on && call(name.textContent || about.title), () => {});
    unwatch?.();
    unwatch = Loads.watch(look);
    look(Loads.get(id));
    paint();
  }
  // The deck is here. `saved` is its game, if there is one, `against` what was asked for and
  // `kept` what was already chosen with another deck.
  function open({ deck: now, dealt, saved, against, kept }) {
    unwatch?.();
    unwatch = null;
    // What was chosen while it was coming is not lost.
    const early = on && !deck && plan;
    appear();
    deck = now;
    change.disabled = format.disabled = false;
    lines = dealt;
    told = {};
    const last = saved?.last,
      playing = last?.step === "play";
    left = playing && !P.isOver(last) ? last : null;
    plan = last ? P.of(last) : P.fresh(PlayGame.optionsFor(dealt));
    came = left && plan;
    // What was chosen stays, and only a deck of another format brings its own.
    if (kept && !left) {
      const own = PlayGame.optionsFor(dealt);
      plan = kept.format === own.format ? kept.plan : P.inFormat(kept.plan, own.format);
    } else if (early && !last) plan = { ...plan, against: early.against, level: early.level, ghost: early.ghost };
    if (against) plan = P.toward(plan, against);
    call(deck.title);
    face(DeckFace.leadersOf(deck).slice(0, 2).map(pictureOf).filter(Boolean));
    paint();
  }
  function close() {
    on = false;
    PlayHint.close();
    if (onPaper.isAsking()) onPaper.stop();
    deck = left = came = null;
    unwatch?.();
    unwatch = null;
    box.hidden = true;
    root.classList.remove("is-lobby");
  }
  return {
    // For the next deck.
    chosen: () => plan && { plan, format: lines ? PlayGame.optionsFor(lines).format : "commander" },
    open,
    empty,
    isEmpty: () => on && bare,
    wait,
    close,
    paint,
    // It is the same deck, with the name it has on the table.
    moved(now) {
      if (on && deck) deck = now;
    },
    choose: (way) => plan && set(P.toward(plan, way)),
    isOpen: () => on,
    get plan() {
      return plan;
    },
  };
})();
