/* The game on the screen: opening and leaving it, what happens after each action, the
 * numbers around the cards and keeping the game in this browser. */
window.PlayUI = (() => {
  const $id = (id) => document.getElementById(id),
    root = $id("play-mat"),
    html = document.documentElement,
    T = PlayTable,
    KEPT = "proxy-mat-play";
  let record = null,
    deck = null, // the one this game was dealt from
    coming = false, // while that one is looked for
    dealt = null, // the same, as the game needs it
    tokens = null,
    side = null, // its sideboard, when it had to be looked for
    looking = null, // the search for tokens on its way
    scene = 0,
    visit = 0, // each time a game comes to the screen, the same deck or another
    busy = false,
    fighting = false, // an attack is being declared or struck: the marks show the combat
    opener = null,
    last = null, // the deck that was on the screen the last time
    saving = 0,
    failed = false;

  const partsOutside = () =>
    [...document.body.children].filter(
      (el) => el !== root && !el.matches("script, template, style, [popover], .imp-sr"),
    );

  /* ---- Coming in and going out ---- */

  const kindsOf = (list) =>
    [...list]
      .map(({ def, n, zone }) => `${def} ${n} ${zone}`)
      .sort()
      .join("\n");
  // A card with another edition, or another picture, is still that card in a game already
  // started: the game goes on with what the table shows now.
  function dress(saved, now) {
    const byOracle = new Map(Object.values(now.defs).map((def) => [def.key.split(":")[0], def]));
    const { first } = saved,
      defs = {};
    for (const [key, def] of Object.entries(first.defs))
      defs[key] = now.defs[key] || byOracle.get(key.split(":")[0]) || def;
    const dressed = (game) => game && { ...game, defs: { ...game.defs, ...defs } };
    return { ...saved, first: dressed(first), last: dressed(saved.last) };
  }
  const oracles = (list) => {
    const n = new Map();
    for (const line of list.filter(({ zone }) => zone !== "sideboard"))
      n.set(line.def.split(":")[0], (n.get(line.def.split(":")[0]) || 0) + line.n);
    return [...n]
      .map((pair) => pair.join(" "))
      .sort()
      .join();
  };
  // A sideboard that was left out of the pages is only a list of names in the deck. The game
  // looks for its cards by itself, and keeps them with the saved game.
  const namesAside = () =>
    deck.loadedSections?.sideboard === false
      ? (deck.originalEntries || []).filter((entry) => entry.section === "sideboard")
      : [];
  // How many cards the first place will have, told from the deck so that the places are
  // right before the game is dealt.
  function shapeFor(deck) {
    const names = (section) => (deck.cards || []).filter((card) => card.section === section).map(({ name }) => name),
      bosses = names("commander").length,
      aside = [...names("sideboard"), ...namesAside().map(({ name }) => name)];
    root.dataset.first = bosses || !aside.length ? "command" : "sideboard";
    root.dataset.command = Math.min(
      2,
      bosses
        ? bosses + aside.some((name) => JOINS.test(name))
        : aside.length && 1 + aside.some((name) => JOINS.test(name)),
    );
  }
  function addSide(found) {
    side = found;
    dealt = { ...dealt, defs: { ...found.defs, ...dealt.defs }, list: [...dealt.list, ...found.list] };
  }
  async function findSide() {
    const names = namesAside(),
      mine = deck;
    if (!names.length || side) return;
    const { found } = await resolveCards(names.map(({ name }) => name));
    hideStatus();
    const entries = names
      .map((entry) => ({ ...entry, card: found.get(entry.name.toLowerCase()) }))
      .filter((entry) => entry.card);
    if (deck !== mine || !entries.length) return;
    const { defs, list } = PlayCards.fromDeck({ cards: entries });
    addSide({ key: keyOf(names), defs, list });
    record.amend((game) => PlayGame.withSide(game, side));
    refresh();
    if (!busy) T.draw(record.game);
    save();
  }
  // The ten that may be a companion, told by name before their text is here.
  const JOINS = /^(Gyruda|Jegantha|Kaheera|Keruga|Lurrus|Lutri|Obosh|Umori|Yorion|Zirda)\b/;
  const keyOf = (names) => names.map(({ qty, name }) => `${qty} ${name}`).join("\n");
  async function deal() {
    dealt = PlayCards.fromDeck(deck, { nameOf: CustomArt.nameOf, mark: CustomArt.mark });
    PlayImages.use(deck);
    tokens = side = null;
    const mine = visit,
      saved = await PlayStore.get(deck).catch(trouble);
    await PlayModes.ready(saved);
    if (visit !== mine) return {};
    let other = false;
    if (saved?.side && saved.side.key === keyOf(namesAside())) addSide(saved.side);
    if (saved) {
      other = oracles(saved.first.list) !== oracles(dealt.list);
      // Nothing was played yet: the new list is dealt instead.
      if (!(other && saved.last.step === "opening")) record = PlayRecord.open(dress(saved, dealt));
      tokens = saved.tokens || null;
    }
    record ||= PlayRecord.start(dealt);
    return { again: !!saved && mine === visit, other: other && record.game.step === "play" };
  }
  // The deck in the address is one of the table, or one that was asked for only to be
  // played (play-decks.js). With none in it, it is the one open on the table.
  const asked = () => /^#play\b/.test(location.hash) && new URLSearchParams(location.hash.slice(1)).get("deck");
  const ofTable = (id) => SessionUI.decks().find((one) => one.id === id);
  // Its cards are on the way: their places are already there, and only leaving works.
  async function waitFor(id) {
    coming = true;
    root.classList.add("is-coming");
    holdGridPreviews(true);
    html.dataset.play = "";
    for (const el of partsOutside()) el.inert = true;
    $id("play-title").textContent = Loads.get(id)?.title || "";
    nameLeave();
    root.classList.add("is-opening");
    root.querySelector(".play-opening").hidden = false;
    T.clear();
    T.measure();
    const blank = { name: "", type_line: "Basic Land", layout: "normal" },
      { game } = PlayRecord.start(PlayCards.fromDeck({ cards: [{ name: "", qty: 60, section: "mainboard", english: blank }] }));
    for (const [, { x, y, w, r, z, zone }] of T.layOut(game)) {
      if (zone !== "hand") continue;
      const place = PlayMenu.make("i", "play-outline");
      place.style.cssText = `left:${x - w / 2}px;top:${y - w * 0.6984}px;width:${w}px;rotate:${r}deg;z-index:${z}`;
      root.querySelector(".play-stage").append(place);
    }
    try {
      return await PlayDecks.bring(id);
    } finally {
      coming = false;
      root.classList.remove("is-coming");
    }
  }
  root.addEventListener("click", (e) => coming && !e.target.closest("#play-leave") && e.stopPropagation(), true);
  async function enter({ still = false } = {}) {
    if (record || coming) return;
    const id = asked();
    let found = id ? ofTable(id) : SessionUI.activeDeck();
    if (id && !found) {
      found = await waitFor(id).catch((error) => error && console.error("Play:", error));
      // It was left before the cards came, or another one was asked for.
      if (html.dataset.play === undefined) return;
      if (asked() !== id) return enter({ still });
      // What went wrong is told on the start page, with a way to try again (loads-notice.js).
      if (!found) return goHome();
    }
    deck = found;
    if (!deck) return leave();
    visit++;
    opener = document.activeElement;
    // Another deck most likely starts from its first hand.
    if (last && last !== deck.id) {
      root.classList.add("is-opening");
      root.querySelector(".play-opening").hidden = false;
    }
    last = deck.id;
    if (!/^#play\b/.test(location.hash))
      history.pushState({ play: true }, "", location.pathname + location.search + "#play");
    shapeFor(deck);
    html.dataset.play = "";
    holdGridPreviews(true);
    for (const el of partsOutside()) el.inert = true;
    $id("play-title").textContent = deck.title;
    nameLeave();
    if (isGuest()) PlayDecks.touch(deck.id);
    const mine = visit;
    let other = false;
    try {
      ({ other } = await deal());
    } catch (error) {
      if (visit !== mine) return;
      // Its way of playing did not come. The game stays as it was saved, for another time.
      console.error("Play:", error);
      leave();
      return setStatus(t("main.playFailed"), null, true, PlayDoor.open);
    }
    if (visit !== mine) return;
    // What the last visit drew stays until the cards take its place.
    refresh();
    T.clear();
    T.measure();
    PlayMat.show();
    if (still || record.length || record.game.step === "play" || T.isCalm()) T.draw(record.game, { still: true });
    else await arrive();
    live = true;
    PlayKeys.rove();
    PlayModes.entered?.();
    root.focus({ preventScroll: true });
    if (other) PlayNote.show(t("play.otherDeck"), { button: t("play.restart"), act: restart, stay: true });
    // On the table the deck itself shows what is missing.
    const missing = isGuest() && record.game.step === "opening" ? deck.failedEntries || [] : [];
    if (missing.length)
      PlayNote.show(plural("status.donefailed", missing.length, { n: missing.length, list: missing.map(({ name }) => name).join(", ") }), { stay: true });
    save();
    findSide().catch((error) => {
      hideStatus();
      console.error("Sideboard:", error);
    });
    // The tokens of the deck are found while the first hand is being read.
    setTimeout(() => {
      if (!record) return;
      document.dispatchEvent(new CustomEvent("deckplay"));
      findTokens().catch(() => {});
      PlayStore.tidy().catch(() => {});
    }, 1200);
  }
  // The first hand comes out of the library.
  async function arrive() {
    const { game } = record,
      zones = game.seats[0].zones,
      mine = ++scene;
    busy = true;
    // The hand starts in the library here, and is still what is seen first.
    T.askForHand(game);
    T.draw(
      {
        ...game,
        seats: [
          { ...game.seats[0], zones: { ...zones, library: [...zones.hand, ...zones.library], hand: [] } },
          ...game.seats.slice(1),
        ],
      },
      { still: true },
    );
    // Nothing moves before the table has been painted once.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    if (mine === scene) await T.shuffle();
    if (mine !== scene) return;
    busy = false;
    T.draw(game);
  }
  const isGuest = () => !!deck && !ofTable(deck.id);
  // Opened from a page of the site, which leaves a word in this tab (site/page.js), leaving
  // the game goes back to it.
  try {
    if (sessionStorage.getItem("proxy-mat-from") && /^#play\b/.test(location.hash) && !history.state?.play && history.length > 1)
      history.replaceState({ ...history.state, cameFrom: true }, "", location.href);
    sessionStorage.removeItem("proxy-mat-from");
  } catch {}
  // The arrow says where it goes.
  function nameLeave() {
    const key = history.state?.cameFrom || coming || isGuest() ? "play.back" : "play.leave",
      button = $id("play-leave");
    button.dataset.i18nAria = button.dataset.i18nTitle = key;
    button.title = button.ariaLabel = t(key);
  }
  function goHome(view = "") {
    history.replaceState(null, "", location.pathname + location.search + view);
    dispatchEvent(new PopStateEvent("popstate"));
  }
  // Its cards go to the table as if they had been asked for there, and the game with them.
  async function toTable() {
    const old = deck.id,
      { ask, title } = (await PlayDecks.about(old)) || {};
    if (!ask || deck?.id !== old) return;
    const id = crypto.randomUUID(),
      game = { ...record.save(), tokens, side };
    goHome("#table");
    if (!(await SessionUI.bring(ask, title, id))) return;
    await PlayStore.put({ id }, game).then(() => PlayDecks.remove(old), trouble);
  }
  function leave() {
    if (html.dataset.play === undefined) return;
    const back = () => {
      if (history.state?.layer) return addEventListener("popstate", () => setTimeout(back), { once: true });
      if (!/^#play\b/.test(location.hash)) return;
      if (history.state?.play || history.state?.cameFrom) history.back();
      else if (coming || isGuest()) goHome();
      else {
        history.replaceState(null, "", location.pathname + location.search + "#table");
        shut();
      }
    };
    PlayPiles.close({ quiet: true });
    PlaySwap.close({ quiet: true });
    PlayLog.close({ quiet: true });
    PlayMat.close();
    PlayMenu.close();
    PlayBig.close();
    back();
  }
  function shut() {
    if (html.dataset.play === undefined) return;
    keep();
    PlayPointer.cancel();
    PlayPiles.close({ quiet: true });
    PlaySwap.close({ quiet: true });
    PlayMenu.close();
    PlayBig.close();
    PlayNote.close();
    scene++;
    busy = live = false;
    PlayLog.close({ quiet: true });
    PlayModes.shut?.();
    PlayLinks.shut();
    holdGridPreviews(false);
    PlayMat.close();
    PlayLuck.clear();
    PlayGroup.clear();
    record = deck = dealt = null;
    visit++;
    T.clear();
    delete html.dataset.play;
    for (const el of partsOutside()) el.inert = false;
    opener?.isConnected && opener.focus?.({ preventScroll: true });
  }
  // The address changed: another game, the same one, or none.
  function follow() {
    if (!/^#play\b/.test(location.hash)) return shut();
    if (record && asked() && asked() !== deck.id) shut();
    if (!record) enter({ still: true });
  }
  addEventListener("popstate", follow);
  addEventListener("hashchange", () => /^#play\b/.test(location.hash) && follow());

  /* ---- Each action ---- */

  async function act(action, how = {}) {
    if (!record) return;
    const before = record.game,
      told = record.do(action),
      mine = ++scene,
      said = (what) => told.find((each) => each.what === what);
    busy = false;
    refresh();
    PlayLog.note(record, told, before);
    save();
    if (said("mulligan") || said("deal")) {
      busy = true;
      T.raise(null);
      await T.gather(
        said("deal") ? PlayGame.ZONES.filter((zone) => !["library", "command", "sideboard"].includes(zone)) : ["hand"],
      );
      if (mine !== scene) return;
      await T.shuffle();
      if (mine !== scene) return;
      busy = false;
      T.draw(record.game);
    } else {
      T.draw(record.game, { from: how.from || fromList(told), gone: goneOf(told) });
      if (said("shuffle") || told.some((each) => each.tuck)) T.shuffle();
    }
    PlayGroup.sync();
    PlayKeys.rove();
    PlayPiles.render();
    PlayModes.acted?.(told, before, action);
    if (said("empty")) PlayNote.show(t("play.noMore"));
    // What ends a game for the rules is only said.
    const end = said("limit");
    if (end) PlayNote.show(t("play.limit." + end.kind, { n: end.n, who: end.from }), { stay: true, kind: "limit" });
    say(told, before);
  }
  const goneOf = (told) => new Map(told.filter((each) => each.what === "gone").map((each) => [each.id, each.zone]));
  // Cards seen in an open list leave from their place there.
  function fromList(told) {
    if (!PlayPiles.isOpen()) return null;
    const places = new Map();
    for (const { ids = [] } of told)
      for (const id of ids) {
        const place = PlayPiles.placeOf(id);
        if (place) places.set(id, place);
      }
    return places;
  }
  function go(to) {
    if (!record) return;
    PlayPointer.cancel();
    scene++;
    busy = false;
    to();
    refresh();
    save();
    T.raise(null);
    T.draw(record.game);
    PlayGroup.sync();
    PlayKeys.rove();
    PlayPiles.render();
    PlayLog.render();
    PlayMenu.render();
    PlayModes.went?.();
  }
  const undo = () => record?.canUndo && go(PlayModes.undo?.(record) || record.undo);
  const redo = () => record?.canRedo && go(record.redo);
  function restart() {
    const at = record.at;
    act({ type: "restart", deck: dealt, options: record.game.options, reads: true });
    Undo.push({ text: t("play.restarted"), undo: () => record && record.at > at && go(() => record.goTo(at)) });
  }
  // What a screen reader hears of each action.
  function say(told) {
    const line = root.querySelector(".play-say"),
      { game } = record;
    const names = (ids) =>
      ids
        .filter((id) => game.cards[id])
        .map((id) => PlayWords.nameOf(game, id))
        .join(", ");
    const text = told
      .map(({ what, ids = [], n, to, zone, sides, results }) => {
        if (what === "draw") return `${t("play.key.draw")}, ${names(ids)}`;
        if (what === "move" || what === "mill") return `${names(ids)}, ${PlayWords.zone(zone)}`;
        if (what === "tap") return `${names(ids)}, ${t("play.isTapped")}`;
        if (what === "untap") return `${names(ids)}, ${t("play.untap")}`;
        if (what === "turn") return t("play.turnN", { n });
        if (what === "life") return `${t("play.life")} ${to}`;
        if (what === "roll") return PlayLuck.say(sides, results[0]);
        if (what === "create") return `${t("play.tokens")}, ${names(ids)}`;
        return "";
      })
      .filter(Boolean)
      .join(". ");
    if (text) line.textContent = text;
  }

  /* ---- The numbers around the cards ---- */

  // A number that changes is felt, from the side it comes from.
  function write(el, text) {
    const old = el.textContent;
    if (old === String(text)) return false;
    el.textContent = text;
    return old !== "" && !T.isCalm() && live;
  }
  let live = false; // false while a game is only being put on the table
  let gained = null; // the life that went by in the last clicks
  function lifeMoved(old, now) {
    const up = now > old,
      number = $id("play-life-now").firstChild;
    number.animate(
      [
        { translate: `0 ${up ? 34 : -34}%`, opacity: 0.3 },
        { translate: "0 0", opacity: 1 },
      ],
      {
        duration: 150,
        easing: "cubic-bezier(0.2, 0.7, 0.2, 1)",
      },
    );
    const sum = (gained?.isConnected ? gained.sum : 0) + now - old;
    gained?.remove();
    if (!sum) return;
    gained = PlayMenu.make("span", "play-life-by", (sum > 0 ? "+" : "\u2212") + Math.abs(sum));
    gained.sum = sum;
    gained.setAttribute("aria-hidden", "true");
    root.querySelector(".play-life").append(gained);
    const mine = gained;
    mine.animate([{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], 1400).onfinish = () => mine.remove();
  }
  function refresh() {
    const { game } = record,
      [seat] = game.seats;
    for (const zone of ["library", "graveyard", "exile"]) {
      const n = seat.zones[zone].length,
        place = root.querySelector(`.play-place[data-zone="${zone}"]`);
      const count = place.querySelector(".play-count");
      if (write(count, n || "")) T.beat(count, 1.18);
      place.classList.toggle("is-empty", !n);
      place.lastElementChild.setAttribute("aria-label", `${PlayWords.zone(zone)}, ${n}`);
    }
    const shape = root.dataset.first + root.dataset.command,
      bosses = Object.values(game.cards).filter((card) => card.commander).length,
      { first, ids, others } = T.firstPlace(game),
      friends = Object.values(game.cards).filter((card) => card.companion).length;
    // Where one of them may come back to, the place does not close. The cards of a sideboard
    // still being looked for have theirs already.
    const coming = side || bosses ? [] : namesAside().map(({ name }) => JOINS.test(name)),
      waits = first === "command" && !bosses && !friends && coming.length;
    root.dataset.first = waits ? "sideboard" : first;
    root.dataset.command = waits
      ? 1 + coming.includes(true)
      : Math.min(2, Math.max(first === "command" ? bosses + friends : 0, ids.length));
    if (T.boxes() && shape !== root.dataset.first + root.dataset.command) T.measure();
    const place = root.querySelector('[data-zone="sideboard"]');
    write(place.querySelector(".play-count"), others || "");
    place.classList.toggle("is-empty", !others);
    place.lastElementChild.setAttribute("aria-label", `${PlayWords.zone("sideboard")}, ${others}`);
    root.querySelector('[data-zone="command"]').classList.toggle("is-empty", !ids.length);
    const life = $id("play-life-now").firstChild,
      had = Number(life.textContent.replace("\u2212", "-"));
    if (write(life, PlayWords.number(seat.life))) lifeMoved(had, seat.life);
    $id("play-life-now").setAttribute("aria-label", `${t("play.life")} ${seat.life}`);
    write($id("play-turn-now").firstElementChild, t("play.turnN", { n: Math.max(1, game.turn) }));
    markPhases();
    write($id("play-hand-open").lastElementChild, seat.zones.hand.length);
    $id("play-undo").disabled = !record.canUndo;
    $id("play-redo").disabled = !record.canRedo;
    PlayOpening.render();
    PlayModes.refresh?.();
  }

  const phaseNow = () => (fighting ? "combat" : record?.game.phase);
  function markPhases() {
    namePhase();
    if (!PlayModes.away?.()) offer();
    // In the turn of the other side there is no phase to change.
    const away = !!PlayModes.away?.();
    for (const button of root.querySelectorAll("#play-turn-now, [data-phase]")) button.disabled = away;
    for (const button of root.querySelectorAll("[data-phase]"))
      if (button.dataset.phase === phaseNow() && !away) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
  }
  function fight(on) {
    if (fighting === on) return;
    fighting = on;
    if (record) markPhases();
  }
  /* What the yellow button does now. With nothing told it is the next step of the turn, by its
   * name; after the last one it passes the turn. `alone` is when the small one beside it has
   * nothing of its own to do: the yellow one then takes the whole line. */
  const next = $id("play-next"),
    pass = $id("play-pass");
  function offer(own) {
    const to = own ? null : PlayGame.stopAfter(phaseNow()),
      { text, alone = !to, off = false, running = false } = own || { text: t(to ? "play.phase." + to : "play.pass") };
    if (next.textContent !== text) next.textContent = text;
    next.classList.toggle("is-step", !!to);
    next.classList.toggle("is-running", running);
    next.disabled = off;
    // Whoever is on it with the keyboard goes on from the one that took its place.
    if (alone && document.activeElement === pass) next.focus({ preventScroll: true });
    pass.hidden = alone;
  }
  function namePhase(phase = phaseNow()) {
    if (phase) write($id("play-turn-now").lastElementChild, PlayModes.away?.() || t("play.phase." + phase));
  }

  /* ---- Tokens ---- */

  const own = () => dealt.tokens.map((key) => dealt.defs[key]);
  const merge = (found) => {
    const seen = new Set();
    return [...own(), ...found].filter((def) => {
      const id = def.key.split(":")[0];
      return !seen.has(id) && seen.add(id);
    });
  };
  function findTokens() {
    if (tokens) return Promise.resolve(merge(tokens));
    looking ||= collectTokenEntries(
      (deck.cards || []).filter((card) => card.section !== "tokens").map((card) => card.english),
    )
      .then((entries) => {
        hideStatus();
        looking = null;
        if (!dealt) return [];
        tokens = entries.map((entry) => PlayCards.define(entry));
        save();
        return merge(tokens);
      })
      .catch((error) => {
        hideStatus();
        looking = null;
        console.error("Tokens:", error);
        return dealt ? own() : [];
      });
    return looking;
  }

  /* ---- Keeping the game ---- */

  function save() {
    clearTimeout(saving);
    saving = setTimeout(keep, 300);
  }
  function keep() {
    clearTimeout(saving);
    if (!record) return;
    sketch();
    PlayStore.put(deck, { ...record.save(), tokens, side }).then(() => (failed = false), trouble);
  }
  // The game goes on without it, and the person knows it once.
  function trouble(error) {
    console.error("Saving the game:", error);
    if (failed) return;
    failed = true;
    if (record) PlayNote.show(t("play.notSaved"), { stay: true, kind: "save" });
    else setTimeout(() => record && PlayNote.show(t("play.notSaved"), { stay: true, kind: "save" }), 800);
  }
  // Only places and numbers: what the first paint of #play draws (ui/play-sketch.js).
  function sketch() {
    const { game } = record,
      [seat] = game.seats,
      round = (n) => Math.round(n * 10) / 10;
    try {
      localStorage.setItem(
        KEPT,
        JSON.stringify({
          deck: deck.id,
          size: innerWidth + "x" + innerHeight,
          opening: game.step === "opening",
          command: root.dataset.command,
          first: root.dataset.first,
          bosses: T.firstPlace(game).ids.length,
          phase: PlayModes.away?.() ? null : game.phase,
          said: $id("play-turn-now").lastElementChild.textContent,
          next: [next.textContent, next.className, pass.hidden],
          back: [record.canUndo, record.canRedo],
          life: seat.life,
          turn: $id("play-turn-now").firstElementChild.textContent,
          hand: seat.zones.hand.length,
          counts: {
            library: seat.zones.library.length,
            graveyard: seat.zones.graveyard.length,
            exile: seat.zones.exile.length,
            sideboard: T.firstPlace(game).others,
          },
          format: t("play.format." + game.options.format),
          cards: [...T.layOut(game)]
            .slice(0, 200)
            .map(([id, { x, y, w, r, z, zone }]) => [
              ...[x, y, w, r].map(round),
              z,
              zone === "library" || (zone === "sideboard" && !game.cards[id].companion) ? 1 : 0,
            ]),
        }),
      );
    } catch {}
  }
  addEventListener("pagehide", keep);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && keep());

  /* ---- The buttons ---- */

  const press = (id, run) => $id(id).addEventListener("click", (e) => !busy && run(e.currentTarget));
  press("play-leave", leave);
  press("play-undo", undo);
  press("play-redo", redo);
  press("play-restart", restart);
  press("play-next", () => PlayMoves.step());
  press("play-pass", () => PlayMoves.turn());
  press("play-tokens", PlaySideMenus.tokens);
  press("play-luck", PlayLuck.menu);
  press("play-more", PlaySideMenus.more);
  press("play-life-now", PlaySideMenus.life);
  press("play-turn-now", PlaySideMenus.phases);
  press("play-hand-open", () => T.unfold(!T.isOpen));
  for (const button of root.querySelectorAll("[data-life]"))
    button.addEventListener("click", () => act({ type: "life", by: Number(button.dataset.life) }));
  for (const button of root.querySelectorAll("[data-phase]")) {
    button.addEventListener("click", () => act({ type: "phase", to: button.dataset.phase }));
    // Pointed at, a mark says its name where the one of now is.
    for (const type of ["pointerenter", "focus"]) button.addEventListener(type, () => namePhase(button.dataset.phase));
    for (const type of ["pointerleave", "blur"]) button.addEventListener(type, () => namePhase());
  }
  for (const name of root.querySelectorAll(".play-place-name"))
    name.addEventListener("click", () => {
      const { zone } = name.parentElement.dataset;
      if (busy) return;
      if (zone === "library") PlaySideMenus.library(T.boxes().library, true);
      else if (zone === "sideboard") PlayMoves.sideboard();
      else if (zone !== "command") PlayPiles.open(zone);
    });
  PlayImages.onMissing((n) => {
    if (n)
      PlayNote.show(plural("play.missing", n, { n }), {
        button: t("main.tryAgain"),
        act: PlayImages.retry,
        needs: Limits.isOut("scans") ? "scans" : "",
        stay: true,
        kind: "images",
      });
    else if (PlayNote.kind() === "images") PlayNote.close();
  });

  let turning = 0;
  addEventListener("resize", () => {
    if (!record) return;
    PlayPointer.cancel();
    T.measure();
    T.look({ k: 1, x: 0, y: 0 });
    T.draw(record.game, { still: true });
    PlayModes.resized?.();
    clearTimeout(turning);
    turning = setTimeout(keep, 300);
  });
  // The places are as wide as their names.
  document.addEventListener("uilangchange", () => {
    if (!record) return;
    refresh();
    T.measure();
    T.draw(record.game, { still: true });
  });

  const it = {
    get game() {
      return record.game;
    },
    get record() {
      return record;
    },
    // Of the table, or brought only for this game.
    get deck() {
      return deck;
    },
    isGuest,
    toTable,
    // The one the marks show, which in an attack is ahead of the game.
    get phase() {
      return phaseNow();
    },
    fight,
    offer,
    enter,
    leave,
    act,
    undo,
    redo,
    goTo: (n) => record && go(() => record.goTo(n)),
    restart,
    tokens: () => tokens && merge(tokens),
    findTokens,
    isOpen: () => !!record,
    isBusy: () => busy,
  };
  // Opened by its address: the deck comes first.
  const wake = () => (SessionUI.isReady() ? it.enter({ still: true }) : setTimeout(wake, 16));
  if (/^#play\b/.test(location.hash)) wake();
  return it;
})();
