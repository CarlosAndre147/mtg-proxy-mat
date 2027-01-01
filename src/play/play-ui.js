/* The game on the screen: opening and leaving it, what happens after each action, the
 * numbers around the cards and keeping the game in this browser. */
window.PlayUI = (() => {
  const $id = (id) => document.getElementById(id),
    root = $id("play-mat"),
    html = document.documentElement,
    T = PlayTable,
    KEPT = "proxy-mat-play";
  let record = null,
    browsing = false, // the history took the game back to look at it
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
    saved = null, // the game of this deck, as it was left
    starting = false,
    saving = 0,
    kept = null, // what was chosen before the deck was changed, and which one it was
    leaving = false, // on the way out of a game, whose step in the history goes first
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
  // What this deck left when it was last played, if it can be read.
  function openSaved() {
    if (!saved) return null;
    if (saved.side && !side && saved.side.key === keyOf(namesAside())) addSide(saved.side);
    const found = PlayRecord.open(dress(saved, dealt));
    if (found) tokens = saved.tokens || null;
    else saved = null;
    return found;
  }
  // The deck in the address is one of the table, or one that was asked for only to be
  // played (play-decks.js). With none in it, it is the one open on the table.
  const { isPage, isAsked, addressOf } = PlayDoor;
  // A deck that went to the table has another name there, and the steps of the history from
  // before still say the old one.
  const MOVED = "proxy-mat-play-moved";
  let moved = {};
  try {
    moved = JSON.parse(sessionStorage.getItem(MOVED)) || {};
  } catch {}
  function wasAt(old, id) {
    moved[old] = id;
    try {
      sessionStorage.setItem(MOVED, JSON.stringify(moved));
    } catch {}
  }
  const asked = () => {
    const id = isAsked() && new URLSearchParams(location.hash.slice(1)).get("deck");
    return id && moved[id] && ofTable(moved[id]) ? moved[id] : id;
  };
  const ofTable = (id) => SessionUI.decks().find((one) => one.id === id);
  // The address may also say who to play against: #play=horde&deck=ID. It is told once.
  function wanted() {
    const [, way] = /^#play=(\w+)/.exec(location.hash) || [];
    if (!way) return null;
    history.replaceState(history.state, "", addressOf(asked()));
    return way === "solo" ? "alone" : [...PlayPlan.AGAINST, "ghost"].includes(way) ? way : null;
  }
  // The table before a game is one step of the history and the game is the next, so going
  // back from a game is going to where the next one is chosen. BackStep keeps the mark.
  const inGame = () => !!history.state?.game;
  // What was just closed takes its own step back first.
  const steady = () =>
    new Promise((done) => {
      const look = () => (history.state?.layer ? setTimeout(look, 16) : done());
      look();
    });
  function appear() {
    html.dataset.play = "";
    holdGridPreviews(true);
    for (const el of partsOutside()) el.inert = true;
  }
  root.addEventListener("click", (e) => coming && !PlayLobby.isOpen() && !e.target.closest("#play-leave") && e.stopPropagation(), true);

  // At its own address nobody said with which deck: the one played last, wherever it is by now,
  // or else the one open on the table, the last one of the library or of those only played.
  async function lastDeck() {
    let last = {};
    try {
      last = JSON.parse(localStorage.getItem(KEPT)) || last;
    } catch {}
    const isLast = ({ id, libraryId }) => id === last.deck || (!!libraryId && libraryId === last.library),
      hasCards = (one) => one && PlayDecks.face(one).count > 0 && one,
      onTable = SessionUI.decks().find(isLast) || (await PlayDecks.get(last.deck));
    return (
      onTable ||
      (last.library && (await SessionUI.savedDeck(last.library))) ||
      hasCards(SessionUI.activeDeck()) ||
      SessionUI.decks().find(hasCards) ||
      (await SessionUI.savedDeck((await SessionUI.saved())[0]?.id)) ||
      (await PlayDecks.get((await PlayDecks.list())[0]?.id))
    );
  }
  // There is none: the same table, with the place of the deck empty and the ways to bring one.
  function choose(against, error) {
    coming = false;
    if (asked()) history.replaceState(history.state, "", addressOf());
    appear();
    nameLeave();
    PlayLobby.empty({ against, kept });
    kept = null;
    if (!error) return;
    PlayTable.measure();
    PlayNote.show(error.text || t(error.key || "err.unknown"), { stay: true });
  }

  // With `against`, somebody asked for that way of playing.
  async function enter({ against = wanted() } = {}) {
    if (deck || coming) return;
    const id = asked();
    let found = id && ofTable(id);
    if (!id && isPage) {
      coming = true;
      found = await lastDeck().catch((error) => console.error("Play:", error));
      coming = false;
      // Another one was asked for in the meantime.
      if (asked()) return enter({ against });
    } else if (!id) found = SessionUI.activeDeck();
    opener ||= document.activeElement;
    if (id && !found) {
      coming = true;
      appear();
      $id("play-title").textContent = Loads.get(id)?.title || "";
      nameLeave();
      if (inGame()) root.classList.add("is-coming");
      else PlayLobby.wait(id, against, kept);
      found =
        (await PlayDecks.bring(id).catch((error) => error && console.error("Play:", error))) || (await SessionUI.savedDeck(id));
      coming = false;
      root.classList.remove("is-coming");
      // It was left before the cards came, or another one was asked for.
      if (html.dataset.play === undefined) return;
      if (asked() !== id) return enter();
      // The one that was here comes back when the new one does not.
      if (!found && kept?.id) return refuse(id);
      // What went wrong is told on the start page, with a way to try again (loads-notice.js).
      if (!found && !isPage) return goHome();
      if (!found) {
        const { error = {} } = Loads.get(id) || {};
        if (Loads.get(id)) Loads.end(id);
        return choose(against, error || {});
      }
    }
    if (!found) return choose(against);
    deck = found;
    const mine = ++visit;
    if (!isAsked()) history.pushState({ play: true }, "", addressOf());
    appear();
    $id("play-title").textContent = deck.title;
    nameLeave();
    if (isGuest()) PlayDecks.touch(deck.id);
    paintAdd();
    dealt = PlayCards.fromDeck(deck, { nameOf: CustomArt.nameOf, mark: CustomArt.mark });
    PlayImages.use(deck);
    tokens = side = saved = null;
    const old = await PlayStore.get(deck).catch(trouble);
    if (visit !== mine) return;
    saved = old || null;
    // Loaded again in the middle of a game.
    if (inGame()) return resume();
    PlayLobby.open({ deck, dealt, saved, against: against || (PlayLobby.isOpen() && wanted()), kept });
    kept = null;
    if (!root.contains(document.activeElement)) root.focus({ preventScroll: true });
  }
  // For who counts how the site is used (src/usage/usage-play.js).
  const announce = (what, more) => document.dispatchEvent(new CustomEvent("playcount", { detail: { what, ...more } }));
  // The game that was left goes on.
  async function resume() {
    const mine = visit;
    if (starting) return;
    starting = true;
    try {
      await PlayModes.ready(saved);
      if (visit !== mine) return;
      const found = openSaved();
      if (!found) return lobby();
      const other = oracles(saved.first.list) !== oracles(dealt.list);
      record = found;
      announce("resume");
      await lay({ still: true });
      if (other && record?.game.step === "play")
        PlayNote.show(t("play.otherDeck"), { button: t("play.restart"), act: () => PlaySideMenus.restart(), stay: true });
    } catch (error) {
      if (visit !== mine) return;
      // Its way of playing did not come. The game stays as it was saved, for another time.
      console.error("Play:", error);
      if (inGame()) (Reconnect.doubt(), history.back());
      else lobby();
      PlayTable.measure();
      PlayNote.show(t("main.playFailed"), { button: t("main.tryAgain"), act: resume, needs: "site", stay: true });
    } finally {
      starting = false;
    }
  }
  // Another game, as the plan says. It comes after the one that was left, in the same record,
  // so Undo brings that one back.
  async function begin(plan) {
    const mine = visit;
    if (starting) return;
    starting = true;
    try {
      await PlayModes.ready(saved);
      if (visit !== mine) return;
      const older = saved && (saved.last.step === "play" || saved.records?.length) ? openSaved() : null,
        old = older?.game,
        then = await PlayModes.steps(plan, old, dealt);
      if (visit !== mine) return;
      PlayPlan.keep(plan);
      const options = PlayPlan.optionsOf(plan);
      if (!older) {
        record = PlayRecord.start(dealt, options, then);
        announce("begin");
        return await lay();
      }
      const { at } = older,
        action = { type: "restart", deck: dealt, options: { ...old.options, ...options }, reads: PlayGame.READS, then },
        told = older.do(action);
      record = older;
      announce("begin");
      await lay();
      if (record !== older) return;
      PlayModes.acted?.(told, old, action);
      if (old.step === "play") offerBack(at);
    } finally {
      starting = false;
    }
  }
  // The cards take the table.
  async function lay({ still = false } = {}) {
    const mine = visit;
    await steady();
    if (visit !== mine) return;
    PlayLobby.close();
    added = "";
    // With its deck in the address, a game opened again is the same one.
    if (!inGame()) history.pushState({ play: true, game: true }, "", isPage ? addressOf(deck.id) : location.href);
    // From here on, going back is leaving this game.
    starting = false;
    nameLeave();
    refresh();
    T.clear();
    T.measure();
    PlayMat.show();
    PlayModes.entered?.();
    if (still || T.isCalm()) T.draw(record.game, { still: true });
    else await arrive();
    if (visit !== mine || !record) return;
    live = true;
    PlayKeys.rove();
    root.focus({ preventScroll: true });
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
  // Back to where a game is chosen, with the one that was being played kept.
  function lobby() {
    if (record) {
      keep();
      saved = { ...record.save(), tokens, side };
      putAway();
      record = null;
    }
    nameLeave();
    PlayLobby.open({ deck, dealt, saved, against: wanted() });
    root.focus({ preventScroll: true });
  }
  // Another deck, chosen before the game.
  async function change(id) {
    await steady();
    if (!PlayLobby.isOpen() || id === deck?.id) return;
    kept = { ...PlayLobby.chosen(), id: deck?.id };
    // A deck of the table was opened from it, and going back is still going there.
    history.replaceState(history.state, "", addressOf(id));
    follow();
  }
  function refuse(id) {
    const { error } = Loads.get(id) || {};
    if (Loads.get(id)) Loads.end(id);
    history.replaceState(history.state, "", addressOf(kept.id));
    kept = { ...kept, id: null };
    enter().then(() => {
      PlayTable.measure();
      PlayNote.show(error?.text || t(error?.key || "err.unknown"), { stay: true });
    });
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
    // Where the browser tells which page was before, a word left by an older one is no word.
    const { activation } = window.navigation || {};
    if (sessionStorage.getItem("proxy-mat-from") && (!activation || activation.from) && isAsked() && !history.state?.play && history.length > 1)
      history.replaceState({ ...history.state, cameFrom: true }, "", location.href);
    sessionStorage.removeItem("proxy-mat-from");
  } catch {}
  // The arrow says where it goes.
  function nameLeave() {
    const key = isPage || inGame() || history.state?.cameFrom || coming || isGuest() ? "play.back" : "play.leave",
      button = $id("play-leave");
    button.dataset.i18nAria = button.dataset.i18nTitle = key;
    button.title = button.ariaLabel = t(key);
  }
  async function goHome(view = "") {
    // The step of the game goes first, and what comes next takes the place of the one before it.
    if (inGame()) {
      leaving = true;
      history.back();
      await new Promise((done) => addEventListener("popstate", done, { once: true }));
      leaving = false;
    }
    if (isPage) return location.replace(PlayDoor.home() + view);
    history.replaceState(null, "", location.pathname + location.search + view);
    dispatchEvent(new PopStateEvent("popstate"));
  }
  // It is not on the table, by itself or as the one of the library it is.
  const canAdd = () => isGuest() && !(deck.libraryId && SessionUI.decks().some((one) => one.libraryId === deck.libraryId));
  let adding = null, // the deck on its way there
    added = ""; // the one that got there while its game is chosen
  function paintAdd() {
    const isComing = !!adding && adding === deck,
      first = $id("play-add-first"),
      isDone = !!deck && added === deck.id;
    for (const button of [$id("play-add"), first]) {
      button.hidden = !isComing && !canAdd() && !(isDone && button === first);
      button.disabled = isComing;
      button.classList.toggle("is-coming", isComing);
    }
    // The line stays and opens the table, so that nothing moves under the hand that pressed it.
    first.classList.toggle("is-done", isDone);
    first.firstElementChild.dataset.i18n = isDone ? "play.onTable" : "play.toTable";
    first.firstElementChild.textContent = t(first.firstElementChild.dataset.i18n);
    root.classList.toggle("has-add", !$id("play-add").hidden);
  }
  // Its cards are asked for as if it had been from the table, behind the game.
  function land(ask, title) {
    const id = crypto.randomUUID();
    return new Promise((done, fail) => {
      const stop = Loads.watch((load, before) => {
        if (load?.id === id && load.state === "failed") {
          stop();
          Loads.end(id);
          fail(load.error);
        } else if (!load && before?.id === id) {
          stop();
          before.state === "landed" ? done(id) : fail(null);
        }
      });
      Loads.add({ id, kind: "deck", ask, title });
    });
  }
  // The deck goes to the table, to be printed, and the game goes on where it is. From then on
  // it is the game of the one that is there.
  async function toTable() {
    if (adding || !canAdd()) return;
    const mine = (adding = deck),
      isSaved = mine.libraryId === mine.id;
    paintAdd();
    try {
      let id;
      if (isSaved) {
        await SessionUI.openSavedDeck(mine.id);
        await SessionUI.flush();
        id = SessionUI.decks().find((one) => one.libraryId === mine.id)?.id;
      } else {
        const { ask, title } = (await PlayDecks.about(mine.id)) || {};
        if (ask) id = await land(ask, title);
      }
      if (!id) throw null;
      const game = deck === mine ? null : await PlayStore.get(mine).catch(() => null);
      const last = () => history.replaceState(history.state, "", addressOf(id));
      wasAt(mine.id, id);
      if (deck === mine) {
        deck = { ...mine, id };
        PlayLobby.moved(deck);
        added = PlayLobby.isOpen() ? id : "";
        if (asked() || isPage) last();
        nameLeave();
        // One of the library keeps its game wherever it is.
        if (record) keep();
        else if (saved) await PlayStore.put(deck, saved);
      } else if (game) await PlayStore.put({ ...mine, id }, game);
      if (!isSaved) await PlayDecks.remove(mine.id);
      // Before a game the line on the paper of the deck says it.
      if (html.dataset.play !== undefined && !added) {
        PlayTable.measure();
        PlayNote.show(t("play.onTable"), { button: t("imp.open"), act: () => goHome("#table") });
      }
    } catch (error) {
      if (error) console.error("To the table:", error);
      if (deck === mine) {
        PlayTable.measure();
        PlayNote.show(error?.text || t(error?.key || "err.unknown"), { button: t("main.tryAgain"), act: toTable, stay: true });
      }
    } finally {
      adding = null;
      if (deck) paintAdd();
    }
  }
  function leave() {
    if (html.dataset.play === undefined) return;
    const back = () => {
      if (history.state?.layer) return addEventListener("popstate", () => setTimeout(back), { once: true });
      if (!isAsked()) return;
      if (history.state?.play || history.state?.cameFrom) history.back();
      else if (isPage || coming || isGuest()) goHome();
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
    PlayNote.close();
    PlayBig.close();
    back();
  }
  // Whatever is over the table goes, and the cards.
  function putAway() {
    if (record) announce("leave");
    PlayPointer.cancel();
    PlayPiles.close({ quiet: true });
    PlaySwap.close({ quiet: true });
    PlayMenu.close();
    PlayBig.close();
    PlayNote.close();
    Undo.hide();
    scene++;
    busy = live = false;
    PlayLog.close({ quiet: true });
    PlayModes.shut?.();
    PlayLinks.shut();
    PlayMat.close();
    PlayLuck.clear();
    PlayGroup.clear();
    PlaySuggest.clear();
    T.clear();
  }
  function shut() {
    if (html.dataset.play === undefined) return;
    keep();
    putAway();
    PlayLobby.close();
    added = "";
    holdGridPreviews(false);
    record = deck = dealt = saved = null;
    if (!isAsked()) kept = null;
    visit++;
    delete html.dataset.play;
    for (const el of partsOutside()) el.inert = false;
    opener?.isConnected && opener.focus?.({ preventScroll: true });
    opener = null;
  }
  // The address changed: another deck, the game or the table before it, or neither.
  function follow() {
    if (leaving) return;
    if (!isAsked()) return shut();
    if (deck && asked() && asked() !== deck.id) shut();
    // Closing a list over it is not asking again.
    if (!deck) return PlayLobby.isEmpty() && !asked() ? undefined : enter();
    if (history.state?.layer || starting) return;
    if (record && !inGame()) return lobby();
    if (!record && inGame()) return saved ? resume() : history.back();
    const against = wanted();
    if (against) PlayLobby.choose(against);
  }
  addEventListener("popstate", follow);
  addEventListener("hashchange", () => isAsked() && follow());

  /* ---- Each action ---- */

  async function act(action, how = {}) {
    if (!record) return;
    const before = record.game,
      ahead = browsing && record.ahead(),
      told = record.do(action),
      { game, at } = record,
      mine = ++scene,
      said = (what) => told.find((each) => each.what === what);
    busy = false;
    refresh();
    PlayLog.note(record, told, before);
    // Before the table is drawn, which shows on each card what is left to do.
    PlaySuggest.acted(told, before, action, game, at);
    announce("act", { action, before });
    browsing = false;
    if (ahead?.turns) offerAhead(ahead);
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
    PlaySuggest.render();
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
  // Somebody who went back some turns to look, and then played, may not have meant to lose them.
  function offerAhead(ahead) {
    const mine = record;
    Undo.push({
      text: t("play.log.cut"),
      undo() {
        if (record !== mine) return;
        PlayLog.forget();
        browsing = true;
        go(() => record.putBack(ahead));
      },
    });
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
    PlaySuggest.went();
    PlaySuggest.render();
  }
  function undo() {
    if (!record?.canUndo) return;
    // The notice of a new game has nothing left to offer.
    Undo.hide();
    announce("undo", { action: record.save().records[record.at - 1] });
    go(PlayModes.undo?.(record) || record.undo);
  }
  const redo = () => record?.canRedo && (announce("redo"), go(record.redo));
  // `how` may have the seed of another game, and the deck in the order it had then.
  function restart({ seed, deck: list = dealt } = {}) {
    const at = record.at;
    act({ type: "restart", deck: list, options: record.game.options, reads: PlayGame.READS, ...(seed != null && { seed }) });
    offerBack(at);
  }
  const offerBack = (at) =>
    Undo.push({ text: t("play.restarted"), undo: () => record && record.at > at && go(() => record.goTo(at)) });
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
    markLand(game);
    markPhases();
    write($id("play-hand-open").lastElementChild, seat.zones.hand.length);
    write($id("play-tray-open").lastElementChild, seat.zones.library.length);
    PlayMarks.render();
    pool(game);
    $id("play-undo").disabled = !record.canUndo;
    $id("play-redo").disabled = !record.canRedo;
    PlayOpening.render();
    PlayModes.refresh?.();
  }

  // The mana that was made and is still to be spent, at the edge of the mat. Each one is a
  // button that spends one.
  function pool(game) {
    const box = root.querySelector(".play-pool"),
      has = PlayGame.COLORS.filter((color) => game.mana?.[color]);
    box.hidden = !has.length;
    // Its column stays for the rest of the game: the cards make room for it only once.
    const wide = root.matches(".has-pool");
    root.classList.toggle("has-pool", !!game.options.mana || !!has.length || (wide && game.step === "play"));
    if (wide !== root.matches(".has-pool") && T.boxes()) T.measure();
    const old = new Map([...box.children].map((el) => [el.dataset.mana, el]));
    for (const [color, el] of old) if (!has.includes(color)) el.remove();
    has.forEach((color, i) => {
      let el = old.get(color);
      if (!el) {
        el = PlayMenu.make("button");
        el.type = "button";
        el.dataset.mana = color;
        el.append(PlayWords.pip(color), PlayMenu.make("b"));
        el.addEventListener("click", () => act({ type: "mana", color, by: -1 }));
      }
      if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);
      if (write(el.lastChild, game.mana[color]) && old.has(color)) T.beat(el.lastChild, 1.18);
      el.ariaLabel = `${t("play.spend", { color: PlayWords.color(color) })}, ${game.mana[color]}`;
    });
  }

  // A land was played in this turn: "all" when no other one may be, "more" while a card lets it.
  function markLand({ played = 0, step }) {
    const button = $id("play-turn-now"),
      sign = button.firstElementChild,
      now = !played || step !== "play" ? "" : PlayCosts.landsAllowed(record.game) > played ? "more" : "all",
      isNew = now && now !== sign.dataset.land && live;
    if (now) sign.dataset.land = now;
    else delete sign.dataset.land;
    button.title = now && t("play.landPlayed");
    button.ariaDescription = now ? t("play.landPlayed") : null;
    if (isNew && !T.isCalm()) sign.animate([{ scale: 1.3 }, { scale: 1 }], { duration: 200, easing: "ease-out", pseudoElement: "::after" });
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
    if (!record) return;
    markPhases();
    if (on) PlaySuggest.came("combat");
    PlaySuggest.render();
  }
  /* What the yellow button does now. With nothing told it is the next step of the turn, by its
   * name; after the last one it passes the turn. `alone` is when the small one beside it has
   * nothing of its own to do: the yellow one then takes the whole line. */
  const next = $id("play-next"),
    pass = $id("play-pass");
  function offer(own) {
    const to = own ? null : PlayMoves.nextStop(),
      { text, alone = !to, off = false, running = false } = own || { text: t(to ? "play.phase." + to : record?.game.extra ? "play.extraTurn" : "play.pass") };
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

  // One that was looked for by its name stays with the others of this game.
  function keepToken(def) {
    tokens = [def, ...(tokens || [])];
    save();
  }
  // The ones a single card makes, which the deck has beside its name. With `every`, the cards
  // that remind of a rule too.
  function partsFor(def, every) {
    const card = (deck.cards || []).find(({ english }) => english.name === def.plain)?.english;
    return (card?.all_parts || []).filter(
      (part) => part.id !== card.id && (every || part.component === "token" || part.type_line?.startsWith("Emblem")),
    );
  }
  const partsOf = (id) => partsFor(PlayGame.defOf(record.game, record.game.cards[id]));
  const madeFrom = (from, list) => {
    // A saved game that was opened again only has their names to go by.
    const parts = partsFor(from).map((part) => ({ ...part, oracle: tokenPartOracle.get(part.id) }));
    return list.filter((def) =>
      parts.some(({ oracle, name, type_line: type = "" }) =>
        oracle ? def.key.split(":")[0] === oracle : name === def.plain && type.startsWith(def.faces[0].type),
      ),
    );
  };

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
          library: deck.libraryId,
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
  press("play-restart", (button) => PlaySideMenus.restart(button));
  press("play-next", () => PlayMoves.step());
  press("play-pass", () => PlayMoves.turn());
  press("play-tokens", PlaySideMenus.tokens);
  press("play-luck", PlayLuck.menu);
  press("play-more", PlaySideMenus.more);
  press("play-life-now", PlaySideMenus.life);
  press("play-turn-now", PlaySideMenus.phases);
  $id("play-add").addEventListener("click", toTable);
  // The second press of a double click is not one to leave.
  $id("play-add-first").addEventListener("click", (e) => (added ? e.detail < 2 && goHome("#table") : toTable()));
  press("play-hand-open", () => T.unfold(!T.isOpen));
  press("play-tray-open", () => T.lay(!T.hasTray));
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
    PlaySuggest.render();
    clearTimeout(turning);
    turning = setTimeout(keep, 300);
  });
  // The places are as wide as their names.
  document.addEventListener("uilangchange", () => {
    if (!record) return PlayLobby.paint();
    refresh();
    T.measure();
    T.draw(record.game, { still: true });
    PlaySuggest.render();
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
    canAdd,
    toTable,
    // The one the marks show, which in an attack is ahead of the game.
    get phase() {
      return phaseNow();
    },
    fight,
    // The deck as the game was dealt from it.
    get dealt() {
      return dealt;
    },
    offer,
    enter,
    begin,
    resume,
    change,
    leave,
    act,
    undo,
    redo,
    goTo(n) {
      if (!record) return;
      browsing = true;
      announce("log");
      go(() => record.goTo(n));
    },
    restart,
    tokens: () => tokens && merge(tokens),
    findTokens,
    keepToken,
    makesTokens: (id) => partsOf(id).length > 0,
    madeBy: (id, list) => madeFrom(PlayGame.defOf(record.game, record.game.cards[id]), list),
    partsFor,
    madeFrom,
    isOpen: () => !!record,
    isBusy: () => busy,
  };
  // Opened by its address: the deck comes first.
  const wake = () => (SessionUI.isReady() ? it.enter() : setTimeout(wake, 16));
  if (isAsked()) wake();
  return it;
})();
