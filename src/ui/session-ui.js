/* Session ownership, library and sharing. The existing card editor sees only the active deck. */
window.SessionUI = (() => {
  "use strict";
  const C = ProxyCore,
    S = ProxyStorage,
    H = DeckHistory;
  let decks = [],
    activeId = null,
    busy = false,
    booting = true,
    storageBlocked = false;
  let revision = 0,
    savedRevision = -1,
    saveTimer;
  const autosave = S.createSaveQueue({
    canWrite: () => !booting && !busy,
    shouldWrite: () => savedRevision !== revision,
    capture: () => ({ token: revision, value: autosaveState() }),
    write: async ({ token, value }) => {
      await S.saveSession(value);
      savedRevision = token;
      signSession();
      // A deck the library could not take is not reported as saved.
      if (savedRevision === revision)
        $("save-state").textContent = libraryProblem || t("session.saved");
    },
  });
  // Which page wrote the session last. A table that the browser kept and brings back
  // with its Back button may be older than that, and then it opens again.
  const SIGNED = "proxy-mat-session-by",
    readSigned = () => {
      try {
        return localStorage.getItem(SIGNED);
      } catch {
        return null;
      }
    };
  let signed = readSigned();
  function signSession() {
    signed = crypto.randomUUID();
    try {
      localStorage.setItem(SIGNED, signed);
    } catch {}
  }
  window.addEventListener("pageshow", (e) => {
    if (e.persisted && readSigned() !== signed) location.reload();
  });
  // Every deck with cards keeps a record in the library.
  const library = S.createLibrary(S);
  let libraryTimer,
    libraryProblem = "";
  const libraryQueue = S.createSaveQueue({
    canWrite: () => !booting && !busy,
    capture: () => {
      sync();
      return { list: decks, settings: options(), noted: note() };
    },
    write: async ({ list, settings, noted }) => {
      const before = basesOf(list);
      const result = await library.sync(list, settings);
      libraryNotice(result.full ? t("imp.full", { n: S.LIBRARY_MAX }) : "");
      if (result.renamed.length) {
        deckTitle = active()?.title || "";
        $("deck-name").textContent = deckTitle;
        render();
      }
      // The session remembers which record each deck now stands on. A tab where
      // nothing moved writes nothing: another one may have a newer session.
      if (noted || basesOf(list) !== before) persistSession();
      if (result.written || result.linked) await renderLibrary();
      if (result.joined) window.AccountUI?.follow();
      if (result.written) window.AccountUI?.changed();
    },
  });
  const basesOf = (list) =>
    JSON.stringify(
      list.map((d) => [
        d.id,
        d.title,
        d.libraryId,
        d.librarySig,
        d.libraryLocal,
        d.historyMark,
      ]),
    );
  // Writes down what changed in each deck since the last time it was seen.
  function note(list = decks, settings) {
    let changed = false;
    for (const deck of list) {
      const type = settings?.type || (deck.libraryId ? "start" : "edit");
      if (H.record(deck, { ...settings, type: deck.history ? settings?.type || "edit" : type }))
        changed = true;
    }
    if (changed) document.dispatchEvent(new CustomEvent("deckhistorychange"));
    return changed;
  }
  function persistSession() {
    revision++;
    autosave.request();
    flush().catch(() => {});
  }
  function libraryNotice(text) {
    const node = $("library-notice");
    node.textContent = text;
    node.hidden = !text;
    libraryProblem = text;
    if (text) $("save-state").textContent = text;
  }
  function flushLibrary() {
    clearTimeout(libraryTimer);
    // While an action runs the queue waits; it is flushed when it ends.
    if (booting || busy) return Promise.resolve();
    return libraryQueue.flush().catch((error) => {
      console.error("Library:", error);
      const full = error?.name === "QuotaExceededError";
      const text = t(full ? "imp.quota" : "session.storageFail"),
        already = libraryProblem === text;
      libraryNotice(text);
      // Said once: later tries must not cover what was said since.
      if (full && !already) setStatus(text, null, true);
    });
  }
  function saveToLibrary() {
    clearTimeout(libraryTimer);
    libraryTimer = setTimeout(flushLibrary, 1200);
  }
  let persistenceAsked = false;
  // Asks the browser not to clear the decks when space runs short.
  function requestPersistence() {
    if (persistenceAsked) return;
    persistenceAsked = true;
    navigator.storage
      ?.persisted?.()
      .then((granted) => granted || navigator.storage.persist())
      .catch(() => {});
  }
  let catalogPromise,
    catalog,
    pendingImport = null,
    lastOptions = "";
  const active = () => decks.find((d) => d.id === activeId);
  const id = () => crypto.randomUUID();
  const count = (deck) =>
    [...deck.cards, ...(deck.deferredEntries || [])]
      .filter((c) => c.section !== "tokens")
      .reduce((n, c) => n + c.qty, 0);
  const editSignature = (deck) =>
    C.cardEditSignature([...deck.cards, ...(deck.deferredEntries || [])]);
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const button = (label, action, cls = "") => {
    const b = el("button", label, cls);
    b.type = "button";
    b.addEventListener("click", () => {
      const go = () => Promise.resolve(action()).catch((e) => reportError(e, go));
      if (!busy) go();
    });
    return b;
  };
  // `again` repeats what failed, from a button beside the message.
  const reportError = (error, again = null) =>
    setStatus(friendlyError(error), null, true, again);
  function options() {
    return {
      paper: $("print-paper").value,
      size: $("print-size").value,
      lands: $("print-lands").value,
      dfc: $("print-dfc").checked ? "both" : "front",
      tokens: $("print-tokens").checked,
      cutLines: $("print-cutlines").checked,
    };
  }
  // Freeze legacy filters before import defaults can change.
  function initializePrint(deck, legacy = options()) {
    deck.printOptions = {
      lands: legacy.lands || "all",
      tokens: !!legacy.tokens,
      sideboard: true,
      maybeboard: true,
      ...deck.printOptions,
    };
    deck.cards ||= [];
    deck.cards.forEach(uprightAftermath);
    deck.deferredEntries ||= [];
    deck.failedEntries ||= [];
    const entries = [
      ...deck.cards,
      ...deck.deferredEntries,
      ...deck.failedEntries,
    ];
    deck.loadedSections = { ...deck.loadedSections };
    for (const section of ["sideboard", "maybeboard", "tokens"])
      if (deck.loadedSections[section] == null)
        deck.loadedSections[section] = entries.some(
          (e) => e.section === section,
        );
    return deck;
  }
  const effective = (deck, globals = options()) =>
    C.effectivePrintOptions(deck, globals);
  function entryIncluded(entry, settings) {
    if (entry.printExcluded || entry.custom?.printExcluded) return false;
    if (entry.section === "tokens" && !settings.tokens) return false;
    if (entry.section === "sideboard" && !settings.sideboard) return false;
    if (entry.section === "maybeboard" && !settings.maybeboard) return false;
    return (
      !entry.card ||
      !(
        (settings.lands === "none" && C.isLand(entry.card)) ||
        (settings.lands === "no-basic" && C.isLand(entry.card, true))
      )
    );
  }
  const loadable = (entries) =>
    entries.map((e) =>
      e.printExcluded == null
        ? e
        : { ...e, custom: { ...e.custom, printExcluded: e.printExcluded } },
    );
  function applyOptions(value = {}) {
    for (const [key, node] of [
      ["paper", "print-paper"],
      ["size", "print-size"],
      ["lands", "print-lands"],
    ])
      if (value[key] != null)
        $(node).value = value[key] === "letter" ? "a4" : value[key];
    for (const [key, node] of [
      ["tokens", "print-tokens"],
      ["cutLines", "print-cutlines"],
    ])
      if (value[key] != null) $(node).checked = value[key];
    if (value.dfc != null) $("print-dfc").checked = value.dfc !== "front";
  }
  function sync() {
    const deck = active();
    if (deck) {
      deck.cards = cards;
      deck.failedEntries = failedEntries;
      deck.title = deckTitle;
      deck.lang = currentLang;
      if (deck.undo && deck.undoSignature !== editSignature(deck)) {
        deck.undo = null;
        deck.undoSignature = null;
      }
    }
  }
  function currentState() {
    sync();
    S.sharePrints(decks);
    return S.snapshot(stateValue());
  }
  // Autosave runs after every edit. It snapshots only the session itself;
  // version catalogs are written once, when they first appear.
  function autosaveState() {
    sync();
    const captured = S.captureSession(stateValue());
    if (captured.fresh.length) S.sharePrints(decks);
    return captured;
  }
  function stateValue() {
    return {
      version: 1,
      decks,
      activeId,
      settings: options(),
      draft: {
        name: $("new-deck-name").value,
        ...draftParts(window.ImportUI?.value() || ""),
        language: $("language").value,
        languagePinned: cardLangPinned,
      },
      updated: Date.now(),
    };
  }
  // "url" and "text" keep an older version of the app able to read the draft.
  function draftParts(field) {
    const links = window.ImportUI?.detectImport(field).kind === "links";
    return { field, url: links ? field : "", text: links ? "" : field };
  }
  function changed() {
    if (booting) return;
    saveSoon();
    render();
  }
  // Records an edit without redrawing the panels, for changes that arrive on
  // their own while the user may be typing in one of them.
  function saveSoon() {
    if (booting) return;
    sync();
    // The history of a deck starts as it arrives: waiting for the library to
    // save it would lose what is edited in the meantime.
    const fresh = decks.filter((deck) => !deck.history);
    if (fresh.length) note(fresh);
    revision++;
    autosave.request();
    clearTimeout(saveTimer);
    $("save-state").textContent = t("session.saving");
    saveTimer = setTimeout(() => flush().catch(() => {}), 450);
    saveToLibrary();
  }
  function flush() {
    clearTimeout(saveTimer);
    if (booting) return Promise.resolve();
    return autosave.flush().catch((error) => {
      $("save-state").textContent = t("session.storageFail");
      console.error("Autosave:", error);
      throw error;
    });
  }
  // A copy of the way things were is a safety net: without room for it, what
  // the person asked goes on.
  const checkpoint = () =>
    keepCheckpoint().catch((error) => console.warn("Checkpoint:", error));
  async function keepCheckpoint() {
    sync();
    if (!decks.length) return;
    // Recovery points keep each card's chosen printing and a reference to its
    // version catalog, not the catalog itself: copying every catalog made each
    // import or removal slower as decks accumulated.
    await S.put("history", {
      id: id(),
      title: decks.map((d) => d.title).join(" + "),
      updated: Date.now(),
      value: S.captureSession(stateValue()).value,
    });
    const rows = (await S.list("history")).sort(
      (a, b) => b.updated - a.updated,
    );
    for (const row of rows.slice(5)) await S.remove("history", row.id);
    await renderLibrary();
  }
  async function run(action) {
    if (busy) throw Error(t("session.busy"));
    busy = true;
    setBusy();
    try {
      return await action();
    } finally {
      busy = false;
      endStatus();
      setBusy();
      render();
      flush().catch(() => {});
      saveToLibrary();
      document.dispatchEvent(new CustomEvent("sessionfree"));
    }
  }
  // Load full version catalogs for cards imported with only their exact
  // edition, in one batched pass, showing what is happening.
  async function ensureCatalogs(list) {
    const partial = list.filter((c) => c?.catalogPartial);
    if (!partial.length) return;
    setStatus(t("status.catalogs", { done: 0, n: partial.length }), 0);
    // Progress counts distinct cards; copies across decks share one lookup.
    await completePrintCatalogs(partial, (done, total) =>
      setStatus(
        t("status.catalogs", {
          done: Math.round((done / total) * partial.length),
          n: partial.length,
        }),
        done / total,
      ),
    );
    hideStatus();
  }
  // The set list in Versions & precon comes from the catalogs of the checked
  // decks; complete them the first time that list is opened.
  async function prepareSetChoices() {
    const list = decks.filter((d) => d.selected).flatMap((d) => d.cards);
    if (busy || !list.some((c) => c.catalogPartial)) return;
    try {
      await run(async () => {
        sync();
        await ensureCatalogs(list);
        changed();
      });
    } catch (error) {
      reportError(error);
    }
  }
  // Import several decks one after another. Each keeps its own autosave, so
  // an interrupted batch keeps the decks already done; a failure does not
  // stop the rest. Returns the jobs that added no deck.
  async function importBatch(jobs) {
    const failed = [],
      // All of them are written down now: leaving halfway loses none.
      loads = jobs.map((job) => askFor(job.ask, job.label));
    let added = 0;
    try {
      const runs = jobs.map((job, index) =>
        carry(loads[index], false, () => {
          importBatchLabel = t("status.batch", {
            i: index + 1,
            n: jobs.length,
            name: job.label,
          });
          importBatchStep = { i: index + 1, n: jobs.length };
        }),
      );
      for (const [index, job] of jobs.entries())
        if (await runs[index]) added++;
        else failed.push(job);
    } finally {
      importBatchLabel = "";
      importBatchStep = null;
    }
    if (failed.length) {
      setStatus(
        t("workbench.batchFailed", {
          ok: added,
          n: jobs.length,
          list: failed.map((job) => job.label).join(", "),
        }),
        1,
        true,
      );
      window.WorkspaceUI?.openImport();
    } else {
      const done = t("workbench.batchDone", { n: added });
      setStatus(done, 1);
      setTimeout(() => {
        if ($("status-text").textContent === done) hideStatus();
      }, 5000);
    }
    return failed;
  }
  function setBusy() {
    for (const selector of [
      "#controls",
      ".app-actions",
      ".deck-sidebar",
      "#session-decks",
      "#card-grid",
      "#precon-panel",
      "#library-panel",
      ".print-panel",
      ".session-tools",
    ])
      for (const node of document.querySelectorAll(selector)) node.inert = busy;
    for (const key of ["load-btn", "retry-btn", "generate-btn"])
      $(key).disabled = busy;
    document.body.classList.toggle("session-busy", busy);
    if (!busy && typeof updateImportButton === "function") updateImportButton();
  }
  function activate(deck) {
    sync();
    activeId = deck?.id || null;
    cards = deck?.cards || [];
    failedEntries = deck?.failedEntries || [];
    deckTitle = deck?.title || "";
    currentLang = deck?.lang || "en";
    emptyDeck = !!deck;
    if (deck) renderGrid();
    else {
      clearCardGrid();
      $("deck-section").classList.add("hidden");
    }
    render();
  }
  function appendDeck(deck) {
    DeckLeaders.settle(deck);
    S.sharePrints(deck);
    const title = C.uniqueDeckTitle(deck.title, decks);
    if (title !== deck.title && deck.libraryId) {
      deck.libraryTitle = deck.title;
      deck.sessionTitle = title;
    }
    deck.title = title;
    decks.push(deck);
  }
  const BASIC_NAME =
    /^(Snow-Covered )?(Plains|Island|Swamp|Mountain|Forest|Wastes)$/;
  // How decks are being imported, as the options say now.
  const choices = () => ({
    language: $("language").value,
    version: $("preferred-version").value || "language",
    translator: $("translator").value,
    lands: $("print-lands").value,
    tokens: $("include-tokens").value === "yes",
    sideboard: $("include-sideboard").value !== "no",
    maybeboard: $("include-maybeboard").value !== "no",
  });

  /* What is asked is written down first (core/loads.js) and belongs to nobody: this page
     works on it while it is here, and any other page of the site goes on from there. */
  function askFor(ask, title = "", id = crypto.randomUUID()) {
    const name = ask.type === "precon" ? "" : $("new-deck-name").value.trim();
    return Loads.add({
      id,
      kind: "deck",
      ask,
      options: { ...choices(), name },
      title: name || title || ask.title || "",
    });
  }
  const idle = () =>
    new Promise((free) => {
      if (!busy) return free();
      document.addEventListener("sessionfree", () => idle().then(free), { once: true });
    });
  // Whether the deck that arrives leaves the person where they are.
  let quiet = false;
  // Loads it here, after the ones that came before. True once its deck is saved.
  let turn = Promise.resolve();
  async function carry(load, isQuiet = false, onStart = null) {
    let done = false;
    const work = async () => {
      if (!Loads.get(load.id)) return;
      onStart?.();
      const asked = load.ask.type === "portable" ? loadPortableAsk : loadDeck;
      if (decks.some((deck) => deck.id === load.id)) done = true;
      else done = await Answers.during(() => asked(load, isQuiet));
      if (!done) return;
      await flush().catch(() => {});
      Loads.end(load.id, "landed");
    };
    const inTurn = () => (turn = turn.then(work).catch((error) => console.error(error)));
    await Loads.hold(load.id, inTurn, { isTied: true });
    return done;
  }
  // Leaving a page breaks what it was asking for, which looks like a lost connection:
  // that is only believed if the page is still here a moment later.
  const isStillHere = (error) => (Reconnect.isLost(error) ? sleep(400) : null);
  // Follows the load on the bar; gives it up when somebody no longer wants it.
  function track(load) {
    const { done = 0, state } = Loads.get(load.id) || {};
    loadTrack = {
      from: 0,
      to: 0.05,
      done,
      base: state === "ready" ? Math.min(done, 0.95) : 0,
      step: (done) => Loads.step(load.id, done),
    };
    let stop;
    const unwanted = new Promise((_, reject) => {
      stop = Loads.watch((now, before) => {
        if (!now && before?.id === load.id)
          reject(Object.assign(new Error("Cancelled"), { code: "cancelled" }));
      });
    });
    unwanted.catch(() => {});
    return {
      race: (work) => Promise.race([work, unwanted]),
      stop() {
        loadTrack = null;
        stop();
      },
    };
  }
  // It did not come. For want of a connection it stays written down, and is asked again
  // from the page the person is on; anything else was told here.
  function gaveUp(load, error) {
    if (!Loads.get(load.id)) return;
    // The game that waits for it tells the person (play-ui.js).
    if (!Reconnect.isLost(error) && !load.play) return Loads.end(load.id);
    if (!load.play) Loads.told.add(load.id);
    Loads.change(load.id, { state: "failed", error: { text: friendlyError(error) } });
  }
  // Asked for by the person.
  async function bring(ask, title, id) {
    const text = JSON.stringify(ask);
    // A second click while the same deck is coming brings nothing else.
    if (Loads.list().some((l) => l.state !== "failed" && JSON.stringify(l.ask) === text)) return false;
    return carry(askFor(ask, title, id));
  }
  // The loads nobody is working on, in the order they were asked for. On the start page
  // only what already came is put on the table; the rest is loaded behind the page
  // (loads-runner.js).
  let isCarrying = false;
  // The PDFs that another page finished are on paper: the history of their decks says so.
  function takePrinted() {
    for (const { id, kind, state, isGiven, isMarked } of Loads.list())
      if (kind === "pdf" && (state === "saved" || isGiven) && !(state !== "saved" && isMarked))
        Loads.hold(id, async () => {
          const { made } = (!isMarked && (await Loads.file(id).catch(() => null))) || {};
          if (made) pdfMade(made.left, made.summary, made.only);
          await flush().catch(() => {});
          if (state === "saved") Loads.end(id);
          else Loads.change(id, { isMarked: true });
        });
  }
  async function carryOn() {
    if (booting || document.hidden) return;
    takePrinted();
    if (isCarrying || busy) return;
    isCarrying = true;
    try {
      const tried = new Set();
      for (;;) {
        const here = document.documentElement.dataset.view === "table",
          load = Loads.list().find(
            (l) =>
              l.kind === "deck" &&
              !tried.has(l.id) &&
              !Loads.isHeld(l.id) &&
              Loads.isForHere(l.id) &&
              (l.state === "ready" || (here && l.state === "going")),
          );
        if (!load) return;
        tried.add(load.id);
        await carry(load, !here);
        const left = Loads.get(load.id);
        if (left && left.state !== "failed") Loads.whenFree(load.id, carryOn);
      }
    } finally {
      isCarrying = false;
      // The place held for one that another tab is bringing.
      if (!Loads.list().some((l) => Loads.isHeld(l.id))) {
        window.DeckGhost?.end();
        render();
      }
    }
  }
  Loads.watch((load, before) => {
    if (load && load.state === before?.state) return;
    if (!booting) render();
    setTimeout(carryOn);
  });
  for (const type of ["sessionfree", "viewchange", "loadfree"])
    document.addEventListener(type, () => setTimeout(carryOn));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) Loads.waitNoMore();
    else carryOn();
  });
  addEventListener("focus", () => carryOn());

  const addressOf = (ask) => (ask?.number ? `https://archidekt.com/decks/${ask.number}` : "");
  // Without a load it is the deck with nothing in it, where cards go one by one.
  async function loadDeck(load = null, isQuiet = false) {
    const { url = "", text = "" } = load?.ask || {},
      following = load && track(load),
      view = () => document.documentElement.dataset.view,
      from = view(),
      // Who went to the start page meanwhile stays there.
      isAside = () => isQuiet || !!load?.play || (from === "table" && view() === "home");
    let source = null;
    const failed = (error) => {
      if (error.code === "cancelled") return hideStatus();
      document.dispatchEvent(
        new CustomEvent("deckimportfail", {
          detail: { error, source: { precon: load?.ask.fileName, source: source?.source || url || addressOf(load?.ask) } },
        }),
      );
      if (load?.play) hideStatus();
      else if (error.code === "moxfield") {
        hideStatus();
        window.ImportUI?.moxfield(url);
      } else reportError(error, load && (() => bringAgain(load)));
      if (load) gaveUp(load, error);
    };
    if (load)
      try {
        setStatus(t("status.loadingdeck"), 0.02);
        // What was already read to show its boards is not asked for again.
        const known = deckCache?.key === `${url}\u0000${text}` ? deckCache.promise : null;
        source = await following.race(
          known ? known.then((deck) => ({ source: url, ...deck })) : loadAsked(load.ask),
        );
        deckCache = null;
        if (busy) await idle();
      } catch (error) {
        following.stop();
        await isStillHere(error);
        window.DeckGhost?.end();
        render();
        failed(error);
        return false;
      }
    return run(async () => {
      const before = active();
      sync();
      let added = false;
      try {
        if (!source && !(await askEmptyDeck())) {
          hideStatus();
          return false;
        }
        const originalEntries = source ? C.mergeEntries(source.entries) : [];
        const chosen = load?.options || { ...choices(), name: $("new-deck-name").value.trim() },
          options = load?.play ? Loads.forGame(chosen) : chosen;
        const { language, lands, tokens, sideboard, maybeboard } = options;
        const deck = {
          id: load?.id || id(),
          title: (options.name || load?.ask.title || source?.title || t("deck.custom")).slice(0, 200),
          source: source?.source || url,
          ...(source?.playFormat && { playFormat: source.playFormat }),
          originalEntries,
          cards: [],
          deferredEntries: [],
          selected: true,
          failedEntries: [],
          lang: language,
          printOptions: { lands, tokens, sideboard, maybeboard },
          loadedSections: { sideboard, maybeboard, tokens },
        };
        if (load) Loads.change(load.id, { title: deck.title });
        activeId = null;
        cards = [];
        failedEntries = [];
        deckTitle = deck.title;
        currentLang = language;
        if (source)
          failedEntries = await following.race(
            loadSource(source, options, {
              deferred: deck.deferredEntries,
              onEntries: (entries) => {
                if (isAside()) return;
                window.DeckGhost?.show(
                  deck.title,
                  lands === "all" ? entries : entries.filter((e) => !BASIC_NAME.test(e.name)),
                );
                render();
              },
              onKnown: (known, cardOf) => {
                window.DeckGhost?.known(known, cardOf);
                Loads.change(load.id, { art: coverOf(known, cardOf) });
              },
            }),
          );
        following?.stop();
        deck.cards = cards;
        deck.failedEntries = failedEntries;
        activate(before);
        if (!load?.play) await checkpoint().catch(() => {});
        // A pasted list has no name of its own: the one who leads it gives it.
        DeckLeaders.settle(deck);
        if (load?.ask.type === "list" && !options.name && deck.cards.some(DeckLeaders.leads))
          deck.title = DeckFace.namesOf(deck).join(" + ").slice(0, 200);
        // Only to be played: the table stays as it was.
        if (load?.play) {
          await PlayDecks.put(S.snapshot(deck, new Map()), load.ask);
          return true;
        }
        appendDeck(deck);
        activeId = deck.id;
        cards = deck.cards;
        failedEntries = deck.failedEntries;
        deckTitle = deck.title;
        currentLang = language;
        emptyDeck = true;
        added = true;
        quiet = isAside();
        window.DeckGhost?.listed();
        requestPersistence();
        await identify(deck, true);
        cards = deck.cards;
        failedEntries = deck.failedEntries;
        deckTitle = deck.title;
        window.DeckGhost?.end();
        renderGrid();
        reportLoadResult();
        if (!load) $("new-deck-name").value = "";
        changed();
        // A precon keeps the printings of the box; links and lists may get a
        // sharper image of the same card, in the background.
        if (source && !source.precon) improveScans(deck);
        document.dispatchEvent(new CustomEvent("deckimport", { detail: { decks: [deck], source, ask: load?.ask } }));
        return true;
      } catch (error) {
        await isStillHere(error);
        window.DeckGhost?.end();
        if (!added) activate(before);
        failed(error);
        return added;
      } finally {
        following?.stop();
        quiet = false;
      }
    });
  }
  // The try again of a load: the same one while it is written down, or it is asked anew.
  function bringAgain({ id: known, ask, title }) {
    if (busy) return;
    const load = Loads.change(known, { state: "going", error: null }) || askFor(ask, title);
    return carry(load);
  }
  // The picture of a deck in the notice: its commander, or its first card.
  function coverOf(entries, cardOf) {
    const first = C.frontEntry(entries, cardOf),
      card = first && cardOf(first);
    return (card && faceImageUrls(card)[0]?.replace("/large/", "/small/")) || "";
  }
  function improveScans(deck) {
    window.ScanQuality?.improve(deck, {
      // One tile at a time: the user may be busy elsewhere on the page.
      onChange: (card) => {
        refreshCardTile(card);
        saveSoon();
      },
    });
  }
  /* The history of a deck and what can be done from it. */
  const isLink = (text) => /^https?:\/\//i.test(text || "");
  function deckHistory(deckId = activeId) {
    sync();
    const deck = decks.find((d) => d.id === deckId);
    if (!deck) return null;
    if (!busy && !booting && note([deck])) saveSoon();
    return {
      canUpdate: isLink(deck.source),
      source: deck.source || "",
      events: H.view(deck.history),
    };
  }
  // Loads first and only then touches the deck: a network failure leaves it as
  // it was.
  async function applyPlan(deck, plan, { type, text, name, originalEntries }) {
    const previous = {
      cards: deck.cards.map((c) => [c, c.qty]),
      deferredEntries: deck.deferredEntries.map((e) => [e, e.qty]),
      failedEntries: (deck.failedEntries || []).map((e) => [e, e.qty]),
      originalEntries: deck.originalEntries,
    };
    const loaded = [],
      deferred = [],
      failed = [];
    if (plan.load.length)
      failed.push(
        ...(await loadEntries(plan.load, deck.lang || "en", false, loaded, {
          lands: effective(deck).lands,
          deferred,
        })),
      );
    let tokens = [];
    if (loaded.length && effective(deck).tokens)
      tokens = await collectTokenEntries(loaded.map((c) => c.english));
    const extra = [];
    if (tokens.length)
      failed.push(...(await loadEntries(tokens, deck.lang || "en", false, extra)));
    for (const [entry, qty] of plan.qty) entry.qty = qty;
    const kept = (list) => (list || []).filter((e) => e.qty > 0);
    // Another edition of a card takes the place of the one that leaves.
    const arriving = [...loaded];
    const next = deck.cards.flatMap((c) => {
      if (c.qty > 0) return c;
      const heir = arriving.findIndex(
        (e) =>
          e.section === c.section && C.normalize(e.name) === C.normalize(c.name),
      );
      return heir < 0 ? [] : arriving.splice(heir, 1);
    });
    const firstToken = next.findIndex((c) => c.section === "tokens");
    next.splice(firstToken < 0 ? next.length : firstToken, 0, ...arriving);
    cards = deck.cards = [...next, ...extra];
    if (typeof pruneOrphanTokens === "function") pruneOrphanTokens();
    deck.cards = cards;
    deck.deferredEntries = [...kept(deck.deferredEntries), ...deferred];
    failedEntries = deck.failedEntries = [...kept(deck.failedEntries), ...failed];
    if (originalEntries) deck.originalEntries = originalEntries;
    note([deck], { type });
    renderGrid();
    changed();
    hideStatus();
    if (loaded.length && !deck.precon?.exact?.length) improveScans(deck);
    window.Undo?.push({
      text: t(text, { name: name || deck.title }),
      undo: () =>
        run(async () => {
          sync();
          if (!decks.includes(deck)) return;
          for (const key of ["cards", "deferredEntries", "failedEntries"])
            deck[key] = previous[key].map(([entry, qty]) => {
              entry.qty = qty;
              return entry;
            });
          deck.originalEntries = previous.originalEntries;
          if (activeId === deck.id) {
            cards = deck.cards;
            failedEntries = deck.failedEntries;
            renderGrid();
          }
          changed();
        }),
    });
    return {
      changes: H.view(deck.history)[0]?.changes || [],
      failed: failed.map((e) => e.name),
    };
  }
  const NOTHING = { changes: [], failed: [] };
  const isEmptyPlan = (plan) => !plan.qty.size && !plan.load.length;
  function openForChange(deckId) {
    sync();
    const deck = decks.find((d) => d.id === deckId);
    if (!deck) throw Error("Unknown deck");
    note([deck]);
    if (activeId !== deck.id) activate(deck);
    return deck;
  }
  // The same link again, or the list as it is now: what changed there reaches
  // the deck, and what was changed here stays.
  async function updateDeck(deckId, text = "") {
    return run(async () => {
      const deck = openForChange(deckId);
      try {
        if (!text && !isLink(deck.source)) throw Error(t("err.url"));
        setStatus(t("status.loadingdeck"), 0.02);
        const link = isLink(text.trim()) ? text.trim() : text ? "" : deck.source;
        const found = await fetchDecklist(link, link ? "" : text);
        const after = C.mergeEntries(found?.entries || []);
        if (!after.length) throw Error(t("err.parse"));
        const before = deck.originalEntries?.length
          ? deck.originalEntries
          : H.listNow(deck);
        const plan = H.planUpdate(deck, before, after);
        if (link && link !== deck.source) deck.source = link;
        if (found.playFormat) deck.playFormat = found.playFormat;
        if (isEmptyPlan(plan)) {
          deck.originalEntries = after;
          hideStatus();
          changed();
          return NOTHING;
        }
        return await applyPlan(deck, plan, {
          type: "update",
          text: "undo.listUpdated",
          originalEntries: after,
        });
      } catch (error) {
        hideStatus();
        throw error;
      }
    });
  }
  async function restoreVersion(deckId, eventId) {
    return run(async () => {
      const deck = openForChange(deckId);
      const plan = H.planRestore(deck, eventId);
      if (!plan) throw Error("Unknown event");
      if (isEmptyPlan(plan)) return NOTHING;
      try {
        return await applyPlan(deck, plan, {
          type: "restore",
          text: "undo.listRestored",
        });
      } catch (error) {
        hideStatus();
        throw error;
      }
    });
  }
  // Whether going back to an event, or taking back one change of it, asks for cards.
  function goingBackLoads(deckId, eventId, key = "") {
    const deck = decks.find((d) => d.id === deckId),
      plan = deck && (key ? H.planUndo(deck, eventId, key) : H.planRestore(deck, eventId));
    return !!plan?.load.length && !(key && swapOf(deck, plan));
  }
  // Takes one change back and leaves the rest of the deck alone. Going back is
  // written down too, so the history never loses what happened.
  async function undoChange(deckId, eventId, key, ofPaper = false) {
    return run(async () => {
      const deck = openForChange(deckId);
      if (ofPaper) return undoOut(deck, eventId, key);
      const plan = H.planUndo(deck, eventId, key);
      if (!plan) throw Error("Unknown change");
      if (isEmptyPlan(plan)) return NOTHING;
      const name = key.slice(key.indexOf("|") + 1),
        told = { type: "undo", text: "undo.changeUndone", name };
      try {
        return (
          (await swapBack(deck, plan, told)) || (await applyPlan(deck, plan, told))
        );
      } catch (error) {
        hideStatus();
        throw error;
      }
    });
  }
  // Puts a card back in the PDF, or takes it out again. The list is not touched.
  function undoOut(deck, eventId, key) {
    const plan = H.planOut(deck, eventId, key);
    if (!plan) throw Error("Unknown change");
    if (!plan.size) return NOTHING;
    const mark = (outOf) => {
      for (const card of plan.keys()) card.printExcluded = outOf(card);
      note([deck], { type: "undo" });
      if (activeId === deck.id) refreshGridCounts();
      changed();
    };
    mark((card) => plan.get(card));
    window.Undo?.push({
      text: t("undo.changeUndone", { name: key.slice(key.indexOf("|") + 1) }),
      undo: () =>
        run(async () => {
          sync();
          if (decks.includes(deck)) mark((card) => !plan.get(card));
        }),
    });
    return { changes: H.view(deck.history)[0]?.out || [], failed: [] };
  }
  // The only copy of a card going back to an edition it already knows stays the
  // same card, with the language and the text chosen for it.
  function swapOf(deck, plan) {
    const [[card, left] = []] = plan.qty,
      [wanted] = plan.load;
    if (plan.qty.size !== 1 || plan.load.length !== 1) return null;
    if (left || wanted.qty !== card.qty || !card.prints) return null;
    const alike = deck.cards.filter(
      (c) => c.english?.oracle_id === card.english?.oracle_id,
    );
    const index = card.prints.findIndex((p) => p.id === wanted.print?.id);
    const back = wanted.custom?.back,
      backPrint =
        back &&
        [card.backPrint, ...card.prints].find((p) => p?.id === back.id);
    if (index < 0 || alike.length !== 1 || (back && !backPrint)) return null;
    return { card, index, backPrint: backPrint || null };
  }
  async function swapBack(deck, plan, { type, text, name }) {
    const swap = swapOf(deck, plan);
    if (!swap) return null;
    const { card, index, backPrint } = swap,
      previous = { ...card };
    await choosePrinting(card, index, backPrint);
    note([deck], { type });
    changed();
    window.Undo?.push({
      text: t(text, { name }),
      undo: () =>
        run(async () => {
          sync();
          if (!deck.cards.includes(card)) return;
          const { qty } = card;
          for (const key of Object.keys(card))
            if (!(key in previous)) delete card[key];
          Object.assign(card, previous, { qty });
          if (activeId === deck.id) renderGrid();
          changed();
        }),
    });
    return { changes: H.view(deck.history)[0]?.changes || [], failed: [] };
  }
  // What the last PDF of the chosen decks did not have. Null when none of them
  // was in a PDF yet, or when everything is new.
  function changedSincePdf() {
    sync();
    const settings = options(),
      left = H.missing(decks, settings);
    if (!left.known) return null;
    const cards = C.printableCards(decks, settings).reduce(
      (n, x) => n + x.card.qty,
      0,
    );
    if (left.cards === cards) return null;
    return {
      cards: left.cards,
      sheets: C.buildPages(left.decks, settings).length,
      all: { cards, sheets: C.buildPages(decks, settings).length },
      // When the last of those PDFs was made.
      since: Math.max(
        0,
        ...decks
          .filter((d) => d.selected !== false)
          .flatMap((d) => d.history?.events || [])
          .filter((e) => e.type === "pdf")
          .map((e) => e.to),
      ),
    };
  }
  // Called by pdf.js once the file was saved.
  function pdfMade(left, summary, only) {
    note();
    const at = Date.now();
    let marked = false;
    for (const made of summary.decks) {
      const deck = decks.find((d) => d.id === made.id);
      if (!deck || !made.cards) continue;
      if (H.printed(deck, left, { at, sheets: summary.sheets, only, cards: made.cards }))
        marked = true;
    }
    if (!marked) return;
    document.dispatchEvent(new CustomEvent("deckhistorychange"));
    saveSoon();
  }
  async function createCustomDeck() {
    return run(async () => {
      sync();
      const empty = decks.find(
        (deck) =>
          deck.isCustom &&
          !deck.cards.length &&
          !deck.failedEntries?.length &&
          !deck.deferredEntries?.length &&
          !deck.originalEntries?.length,
      );
      if (empty) {
        empty.selected = true;
        activate(empty);
        changed();
        return empty;
      }
      await checkpoint();
      const deck = {
        id: id(),
        title: t("workbench.customCards"),
        lang: "en",
        selected: true,
        isCustom: true,
        source: "",
        cards: [],
        failedEntries: [],
        deferredEntries: [],
        originalEntries: [],
        printOptions: {
          lands: "all",
          tokens: true,
          sideboard: false,
          maybeboard: false,
        },
        loadedSections: { sideboard: true, maybeboard: true, tokens: true },
      };
      appendDeck(deck);
      activate(deck);
      changed();
      return deck;
    });
  }
  // Cards the PDF is waiting for: they belong in it and did not load.
  const missingIn = (deck) =>
    [...(deck.deferredEntries || []), ...(deck.failedEntries || [])].filter(
      (e) => entryIncluded(e, effective(deck)),
    );
  const missing = () =>
    decks
      .filter((d) => d.selected !== false)
      .flatMap((deck) => missingIn(deck).map((entry) => ({ deck, entry })));
  const hasMissingSelected = () => missing().length > 0;
  // Asks again for everything that did not load in the selected decks.
  async function retryMissing() {
    return run(async () => {
      sync();
      try {
        for (const deck of decks.filter((d) => d.selected !== false)) {
          const groups = new Map();
          for (const entry of deck.failedEntries || []) {
            const lang = entry.lang || deck.lang || "en";
            if (!groups.has(lang)) groups.set(lang, []);
            groups.get(lang).push(entry);
          }
          for (const [lang, entries] of groups) {
            const loaded = [],
              left = await loadEntries(loadable(entries), lang, false, loaded),
              firstToken = deck.cards.findIndex((c) => c.section === "tokens");
            deck.cards.splice(
              firstToken < 0 ? deck.cards.length : firstToken,
              0,
              ...loaded,
            );
            deck.failedEntries = [
              ...deck.failedEntries.filter((e) => !entries.includes(e)),
              ...left,
            ];
          }
          await loadDeferredDeck(deck);
        }
      } finally {
        if (active()) {
          cards = active().cards;
          failedEntries = active().failedEntries;
        }
        renderGrid();
        changed();
      }
      if (!hasMissingSelected()) hideStatus();
    });
  }
  // The person decided the PDF goes without these.
  function leaveOut(list) {
    for (const { entry } of list) entry.printExcluded = true;
    changed();
  }
  // Another card was chosen for a name nobody knows.
  function dropMissing(entry) {
    for (const deck of decks)
      deck.failedEntries = (deck.failedEntries || []).filter((e) => e !== entry);
    failedEntries = active()?.failedEntries || [];
    changed();
  }
  async function loadDeferredDeck(deck, destination = effective(deck)) {
    if (!deck.deferredEntries?.length) return;
    const loaded = [],
      deferred = [],
      failures = [],
      groups = new Map();
    for (const entry of deck.deferredEntries) {
      if (!entryIncluded(entry, destination)) {
        deferred.push(entry);
        continue;
      }
      const lang = entry.lang || deck.lang || "en";
      if (!groups.has(lang)) groups.set(lang, []);
      groups.get(lang).push(entry);
    }
    for (const [lang, entries] of groups)
      failures.push(
        ...(await loadEntries(loadable(entries), lang, false, loaded, {
          lands: destination.lands,
          deferred,
        })),
      );
    const firstToken = deck.cards.findIndex((c) => c.section === "tokens");
    deck.cards.splice(
      firstToken < 0 ? deck.cards.length : firstToken,
      0,
      ...loaded,
    );
    deck.deferredEntries = [...deferred, ...failures];
    if (deck.report) {
      const names = new Set(loaded.map((c) => c.name));
      deck.report.pending = deck.report.pending.filter(
        (p) => !p.deferred || !names.has(p.name),
      );
      for (const c of loaded)
        if (c.collectionPending)
          deck.report.pending.push({
            name: c.name,
            reason: t("session.noSet"),
          });
    }
    if (failures.length)
      setStatus(
        t("workspace.deferredFailed", { n: failures.length }),
        null,
        true,
      );
  }
  async function ensureDeferred() {
    sync();
    for (const d of decks.filter((d) => d.selected)) await loadDeferredDeck(d);
  }
  // Whether printing this too asks for cards that are not here yet.
  function wouldLoad(deck, partial) {
    initializePrint(deck);
    const next = effective({ ...deck, printOptions: { ...deck.printOptions, ...partial } });
    return (
      (deck.deferredEntries || []).some((entry) => entryIncluded(entry, next)) ||
      ["sideboard", "maybeboard"].some(
        (section) =>
          partial[section] &&
          !deck.loadedSections[section] &&
          (deck.originalEntries || []).some((entry) => entry.section === section),
      ) ||
      (!!partial.tokens && !deck.loadedSections.tokens && !deck.cards.some((c) => c.section === "tokens"))
    );
  }
  async function configurePrint(deckId, partial) {
    return run(async () => {
      sync();
      const deck = decks.find((d) => d.id === deckId);
      if (!deck) throw Error("Unknown deck");
      initializePrint(deck);
      const previous = effective(deck),
        next = { ...deck.printOptions };
      if (partial.lands != null) {
        if (!["all", "no-basic", "none"].includes(partial.lands))
          throw Error("Invalid land setting");
        next.lands = partial.lands;
      }
      for (const key of ["tokens", "sideboard", "maybeboard"])
        if (partial[key] != null) {
          if (typeof partial[key] !== "boolean")
            throw Error("Invalid print setting");
          next[key] = partial[key];
        }
      deck.printOptions = next;
      try {
        for (const section of ["sideboard", "maybeboard"]) {
          if (
            !next[section] ||
            previous[section] ||
            deck.loadedSections[section]
          )
            continue;
          const source = (deck.originalEntries || []).filter(
            (e) => e.section === section,
          );
          const present = [
            ...deck.cards,
            ...deck.deferredEntries,
            ...deck.failedEntries,
          ];
          const missing = source.filter(
            (e) =>
              !present.some(
                (c) =>
                  c.section === section &&
                  c.name === e.name &&
                  (!e.print?.id ||
                    c.prints?.[c.printIndex]?.id === e.print.id ||
                    c.print?.id === e.print.id),
              ),
          );
          const deferred = [];
          deck.failedEntries.push(
            ...(await loadEntries(
              loadable(missing),
              deck.lang || "en",
              false,
              deck.cards,
              { lands: next.lands, deferred },
            )),
          );
          deck.deferredEntries.push(...deferred);
          deck.loadedSections[section] = true;
        }
        await loadDeferredDeck(deck, effective(deck));
        if (
          next.tokens &&
          !previous.tokens &&
          !deck.loadedSections.tokens &&
          !deck.cards.some((c) => c.section === "tokens")
        ) {
          // Discovery deduplicates against the editor's global cards array.
          const editorCards = cards;
          let tokens;
          try {
            cards = deck.cards;
            tokens = await collectTokenEntries([
              ...deck.cards.map((c) => c.english),
              ...deck.deferredEntries.map((e) => e.card).filter(Boolean),
            ]);
          } finally {
            cards = editorCards;
          }
          deck.failedEntries.push(
            ...(await loadEntries(
              tokens,
              deck.lang || "en",
              false,
              deck.cards,
            )),
          );
          deck.loadedSections.tokens = true;
        }
      } finally {
        if (deck.id === activeId) {
          cards = deck.cards;
          failedEntries = deck.failedEntries;
          renderGrid();
        }
        changed();
      }
      return deck;
    });
  }
  function updateStats() {
    if (isWaiting()) return;
    sync();
    $("generate-btn").disabled =
      busy ||
      !C.printableCards(decks, options()).length ||
      hasMissingSelected();
    window.WorkspaceUI?.render(decks, activeId, busy);
  }
  // The deck list is rebuilt on every edit; this keeps the keyboard and the
  // sideways scroll where they were, and shows the open deck when it changes.
  let shownDeck = null;
  function keepListPlace(list) {
    const row = document.activeElement?.closest?.(".session-deck"),
      control = row && document.activeElement.dataset.control,
      deckId = row?.dataset.deck,
      pane = list.parentElement,
      left = pane.scrollLeft,
      top = pane.scrollTop;
    return () => {
      pane.scrollLeft = left;
      pane.scrollTop = top;
      if (shownDeck !== activeId)
        list
          .querySelector(".session-deck.active")
          ?.scrollIntoView({ block: "nearest", inline: "center" });
      shownDeck = activeId;
      if (control)
        list
          .querySelector(
            `[data-deck="${CSS.escape(deckId)}"] [data-control="${control}"]`,
          )
          ?.focus({ preventScroll: true });
    };
  }
  // Until the decks are read the table stays as it was drawn from the last visit.
  const isWaiting = () =>
    booting && !!window.TableSketch?.isShown() && !window.DeckGhost?.isOpen();
  // The deck goes to the place of the other, and those between them move one place.
  function moveDeck(deckId, placeId) {
    const from = decks.findIndex((d) => d.id === deckId),
      to = decks.findIndex((d) => d.id === placeId);
    if (busy || from < 0 || to < 0 || from === to) return render();
    sync();
    decks.splice(to, 0, ...decks.splice(from, 1));
    changed();
  }
  window.DeckSorter?.whenMoved(moveDeck);
  function render() {
    if (isWaiting() || window.DeckSorter?.holds(render)) return;
    sync();
    if (!active()) clearCardGrid();
    const list = $("session-decks"),
      keepPlace = keepListPlace(list);
    list.replaceChildren();
    decks.forEach((deck, index) => {
      const row = el(
        "div",
        null,
        "session-deck" + (deck.id === activeId ? " active" : ""),
      );
      row.dataset.deck = deck.id;
      const check = el("input");
      check.type = "checkbox";
      check.dataset.control = "check";
      check.checked = deck.selected;
      check.setAttribute(
        "aria-label",
        t("session.selected", { name: deck.title }),
      );
      check.disabled = busy;
      check.addEventListener("change", () => {
        deck.selected = check.checked;
        changed();
        if (deck.selected)
          run(async () => {
            await ensureDeferred();
            renderGrid();
            changed();
          }).catch(reportError);
      });
      const title = el("input");
      title.type = "text";
      title.value = deck.title;
      title.maxLength = 200;
      title.setAttribute("aria-label", t("session.rename"));
      title.disabled = busy;
      title.addEventListener("change", () => {
        deck.title = title.value.trim() || deck.title;
        if (deck.id === activeId) {
          deckTitle = deck.title;
          $("deck-name").textContent = deckTitle;
        }
        changed();
      });
      const total = C.copyCounts([
          {
            ...deck,
            cards: [...deck.cards, ...(deck.deferredEntries || [])],
          },
        ]).total,
        printed = C.copyCounts([deck], options()).total;
      const meta = el(
        "span",
        printed === total
          ? plural("main.cards", total, { n: total })
          : `${printed}/${total}`,
        "deck-count",
      );
      if (printed !== total)
        meta.title = t("main.deckPrints", { included: printed, total });
      const actions = el("div", null, "deck-actions");
      const moveBy = (by) => () => DeckSorter.slide(() => moveDeck(deck.id, decks[index + by].id));
      const up = button(t("session.up"), moveBy(-1));
      up.disabled = busy || index === 0;
      const down = button(t("session.down"), moveBy(1));
      down.disabled = busy || index === decks.length - 1;
      // A deck by itself has no order to change.
      up.hidden = down.hidden = decks.length < 2;
      const exportFile = button(t("main.exportDeck"), () =>
        exportDeckFile(deck),
      );
      actions.append(
        exportFile,
        up,
        down,
        el("hr"),
        button(
          t("session.remove"),
          () => removeDeck(deck),
          "danger-text",
        ),
      );
      const select = button(
        "",
        () => {
          activate(deck);
          changed();
        },
        "deck-select",
      );
      // The row-wide click area sits above the text, so the tooltip with the
      // full name belongs to the button itself.
      select.title = deck.title;
      select.dataset.control = "select";
      select.append(el("span", deck.title, "deck-title"), meta);
      if (deck.failedEntries?.length) row.classList.add("has-missing");
      select.setAttribute("aria-pressed", String(deck.id === activeId));
      row.classList.toggle("is-excluded", !deck.selected);
      const rename = button(t("session.renameAction"), () => {
        title.hidden = false;
        title.focus();
        title.select();
      });
      title.hidden = true;
      title.addEventListener("blur", () => {
        title.hidden = true;
      });
      actions.prepend(rename);
      // The menu of the open deck reaches these by name.
      for (const [name, action] of Object.entries({
        rename,
        export: exportFile,
        up,
        down,
        remove: actions.querySelector(".danger-text"),
      }))
        if (action) action.dataset.action = name;
      // On the strip of a phone the places are to the sides.
      actions.addEventListener("beforetoggle", () => {
        const strip = DeckSorter.isStrip();
        up.textContent = t(strip ? "session.left" : "session.up");
        down.textContent = t(strip ? "session.right" : "session.down");
      });
      actions.classList.add("workspace-menu");
      actions.setAttribute("popover", "auto");
      actions.id = "deck-actions-" + deck.id;
      const menu = button("", () => {});
      menu.className = "deck-menu-trigger icon-button";
      menu.dataset.control = "menu";
      menu.title = t("workspace.actions");
      menu.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>';
      menu.popoverTargetElement = actions;
      menu.setAttribute(
        "aria-label",
        t("workspace.deckActions", { name: deck.title }),
      );
      window.WorkspaceUI?.anchorMenu(actions, menu, "left");
      const box = el("label", null, "deck-check");
      box.append(check);
      row.append(box, select, menu, title, actions);
      list.append(row);
    });
    const coming = window.DeckGhost?.row();
    if (coming) list.append(coming);
    updateStats();
    keepPlace();
    renderPrecon();
    renderSets();
    $("deck-section").classList.toggle("hidden", !active());
    $("retry-btn").classList.toggle("hidden", !failedEntries.length);
  }
  // Both belong to Versions & precon and are only worked out while it is open.
  function renderSets() {
    if ($("version-tools").hidden) return;
    const select = $("preferred-set"),
      previous = select.value;
    const codes = [];
    for (const d of decks.filter((d) => d.selected)) {
      const key =
        d.reference ||
        (d.precon?.exact?.length === 1 ? d.precon.exact[0] : null);
      const reference = catalog?.decks.find((r) => r.fileName === key);
      if (reference?.cards)
        codes.push(...reference.cards.map((c) => c.set));
    }
    // Say exactly where a set switch lands: this tool covers every checked
    // deck, not only the one open in the editor.
    const checked = decks.filter((d) => d.selected);
    $("apply-set").textContent =
      checked.length === 1
        ? t("session.applySetOne", { name: checked[0].title })
        : t("session.applySetMany", { n: checked.length });
    const choices = C.collectionChoices(decks, codes);
    select.replaceChildren(
      new Option(t("session.chooseSet"), ""),
      ...choices.map(
        (c) => new Option(`${c.code.toUpperCase()}, ${c.name}`, c.code),
      ),
    );
    if (choices.some((c) => c.code === previous)) select.value = previous;
    window.CollectionPicker?.update(choices);
    if (!checked.length) $("apply-set").disabled = true;
  }
  // The catalog is the light index. An entry gets its cards, tokens and source when
  // the file of that precon is downloaded (loadReference).
  const fetchCatalog = async (url) => {
    const r = await fetch(url);
    if (!r.ok) throw Error(t("session.catalogFail"));
    return r.json();
  };
  async function getCatalog() {
    if (!catalogPromise)
      catalogPromise = fetchCatalog("/data/precons-index.json")
        .then((data) => {
          catalog = data;
          return data;
        })
        .catch((error) => {
          catalogPromise = null;
          throw error;
        });
    return catalogPromise;
  }
  const referenceLoads = new Map();
  async function loadReference(entry) {
    if (!entry || entry.cards) return entry;
    if (!referenceLoads.has(entry))
      referenceLoads.set(
        entry,
        fetchCatalog(
          `/data/precons/${encodeURIComponent(entry.fileName)}.json`,
        )
          .then((deck) => Object.assign(entry, deck))
          .finally(() => referenceLoads.delete(entry)),
      );
    return referenceLoads.get(entry);
  }
  // The files the precon panel uses for a deck that was already identified.
  const shownReferences = (deck) =>
    [
      deck.reference,
      ...(deck.precon?.candidates || []).map((c) => c.fileName),
    ].map((name) => catalog?.decks.find((d) => d.fileName === name));
  const referencesReady = (deck) =>
    !!catalog && shownReferences(deck).every((d) => !d || d.cards);
  async function loadReferences(deck) {
    await getCatalog();
    await Promise.all(shownReferences(deck).map(loadReference));
  }
  let signaturePromise;
  async function getSignatures() {
    if (!signaturePromise)
      signaturePromise = fetchCatalog("/data/precons-signatures.json")
        .then(PreconIndex.decode)
        .catch((error) => {
          signaturePromise = null;
          throw error;
        });
    return signaturePromise;
  }
  const preconQuery = (value) =>
    String(value || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim()
      .replace(/\s+/g, " ");
  async function searchPrecons(query) {
    const normalized = preconQuery(query);
    if (normalized.length < 2) return [];
    const [data, faceOf] = await Promise.all([getCatalog(), PreconFace.all()]);
    return data.decks
      .filter((deck) =>
        preconQuery(`${deck.name} ${deck.code}`).includes(normalized),
      )
      .slice(0, 15)
      .map((deck) => ({
        fileName: deck.fileName,
        name: deck.name,
        code: deck.code,
        type: deck.type,
        count: deck.count,
        ...faceOf(deck.fileName, uiLang),
      }));
  }
  async function identify(deck, automatic = false) {
    try {
      const entries = deck.originalEntries?.length
        ? deck.originalEntries
        : deck.cards;
      const [data, signatures] = await Promise.all([
        getCatalog(),
        getSignatures(),
      ]);
      // Only the candidates are downloaded: matchPrecons gives them the same result it
      // would give over the whole catalog.
      const references = await Promise.all(
        PreconIndex.candidates(entries, signatures, data.decks).map((i) =>
          loadReference(data.decks[i]),
        ),
      );
      const result = C.matchPrecons(entries, references);
      deck.precon = {
        exact: result.exact.map((c) => c.reference.fileName),
        candidates: result.candidates.map((c) => ({
          fileName: c.reference.fileName,
          score: c.score,
          differences: c.differences,
        })),
      };
      if (
        automatic &&
        result.exact.length === 1 &&
        !deck.failedEntries.length
      ) {
        await applyReference(deck, result.exact[0].reference, true);
      }
      renderPrecon();
    } catch (error) {
      deck.precon = { error: friendlyError(error) };
    }
  }
  function renderPrecon() {
    const deck = active();
    if (!deck || $("version-tools").hidden) return;
    const info = deck.precon;
    $("precon-panel").hidden =
      !!info && !info.error && !info.candidates?.length;
    $("check-precon").hidden = !!info && !info.error;
    $("undo-versions").hidden = !deck.undo;
    $("catalog-info").textContent = catalog
      ? t("session.catalog", { n: catalog.decks.length, date: catalog.updated })
      : "";
    const out = $("precon-result"),
      choices = $("precon-candidates");
    choices.replaceChildren();
    if (info?.candidates?.length && !referencesReady(deck)) {
      out.textContent = t("session.loading");
      loadReferences(deck)
        .then(() => {
          renderPrecon();
          renderSets();
        })
        .catch((error) => {
          tellWith(out, friendlyError(error), [["main.tryAgain", renderPrecon]]);
        });
      return;
    }
    if (!info) {
      out.textContent = "";
    } else if (info.error) {
      out.textContent = info.error;
    } else if (!info.candidates.length) {
      out.textContent = t("session.noMatch");
    } else {
      const exact =
        info.exact.length === 1
          ? catalog?.decks.find((d) => d.fileName === info.exact[0])
          : null;
      const applied = deck.reference
        ? catalog?.decks.find((d) => d.fileName === deck.reference)
        : null;
      out.textContent = applied
        ? t("session.usingPrecon", { name: applied.name, code: applied.code })
        : exact
          ? t("session.exact", { name: exact.name, code: exact.code })
          : info.exact.length > 1
            ? t("session.ambiguous")
            : t("session.partial", {
                name:
                  catalog?.decks.find(
                    (d) => d.fileName === info.candidates[0].fileName,
                  )?.name || "",
                percent: Math.round(info.candidates[0].score * 100),
              });
      const select = el("select");
      select.setAttribute("aria-label", t("session.chooseReference"));
      for (const candidate of info.candidates) {
        const ref = catalog?.decks.find(
          (d) => d.fileName === candidate.fileName,
        );
        if (ref)
          select.add(
            new Option(
              `${ref.name} (${ref.code}), ${Math.round(candidate.score * 100)}%`,
              ref.fileName,
            ),
          );
      }
      const details = el("ul", null, "reference-differences");
      const link = el("a", t("session.reference"));
      link.target = "_blank";
      link.rel = "noopener";
      const refresh = () => {
        const candidate = info.candidates.find(
          (c) => c.fileName === select.value,
        );
        details.replaceChildren(
          ...(candidate?.differences || [])
            .slice(0, 20)
            .map((d) => el("li", t("session.haveWant", d))),
        );
        const ref = catalog.decks.find((d) => d.fileName === select.value);
        link.href = /^https:\/\//.test(ref?.source || "")
          ? ref.source
          : "https://mtgjson.com";
      };
      if (
        deck.reference &&
        info.candidates.some((c) => c.fileName === deck.reference)
      )
        select.value = deck.reference;
      // A single candidate needs no chooser; its name is in the sentence.
      select.hidden = info.candidates.length < 2;
      const apply = button("", () =>
        run(async () => {
          await applyReference(
            deck,
            catalog.decks.find((d) => d.fileName === select.value),
          );
          cards = deck.cards;
          renderGrid();
          changed();
        }),
      );
      const applyLabel = () => {
        apply.textContent = t(
          deck.reference === select.value
            ? "session.reapplyReference"
            : "session.applyReference",
        );
      };
      select.addEventListener("change", () => {
        refresh();
        applyLabel();
      });
      refresh();
      applyLabel();
      const actions = el("div", null, "precon-actions");
      actions.append(apply, link);
      choices.append(select, actions, details);
    }
    $("undo-versions").disabled = busy || !deck.undo;
    const report = $("version-report-content");
    report.replaceChildren();
    $("version-report").hidden = !deck.report;
    if (deck.report)
      $("version-report-title").textContent = t("session.reportSummary", {
        changed: deck.report.changed,
        pending: deck.report.pending.length,
      });
    if (deck.report) {
      report.append(
        el("p", t("session.applied", { n: deck.report.changed })),
        el("p", t("session.pending", { n: deck.report.pending.length })),
      );
      const ul = el("ul");
      for (const item of deck.report.changes || [])
        ul.append(
          el("li", `${item.name}: ${item.from} → ${item.to} ×${item.qty}`),
        );
      for (const item of deck.report.pending)
        ul.append(el("li", `${item.name}: ${item.reason}`));
      report.append(ul);
    }
  }
  const printingLabel = (c) => {
    const p = c.prints[c.printIndex];
    return `${p.set.toUpperCase()} #${p.collector_number}`;
  };
  async function changedPrinting(card, index) {
    const draft = { ...card, printIndex: index };
    draft.faces = await buildFaces(draft);
    draft.status = computeStatus(draft);
    return draft;
  }
  async function applyReference(deck, reference, automatic = false) {
    if (!reference) return;
    const undo = S.snapshot(deck.cards);
    const undoDeferred = S.snapshot(deck.deferredEntries || []);
    const result = [],
      report = { changed: 0, pending: [], changes: [] };
    const regular = C.preconAssignments(
      deck.cards.filter((c) => c.section !== "tokens"),
      reference,
    );
    const tokens = deck.cards
      .filter((c) => c.section === "tokens")
      .map((card) => {
        const ref = C.tokenReference(card, reference.tokens).find((r) =>
          card.prints.some(
            (p) =>
              p.set === r.set && String(p.collector_number) === String(r.cn),
          ),
        );
        return {
          card,
          qty: automatic && ref && !card.manual ? ref.qty : card.qty,
          set: ref?.set,
          cn: ref?.cn,
        };
      });
    // Cards imported with only their exact edition load their full catalog
    // here, all at once, when a reference edition is not among them.
    if (
      [...regular, ...tokens].some(
        (a) =>
          a.set &&
          a.card.catalogPartial &&
          !a.card.prints.some(
            (p) =>
              p.set === a.set &&
              String(p.collector_number) === String(a.cn) &&
              p.lang === a.card.lang,
          ),
      )
    )
      await ensureCatalogs(deck.cards);
    for (const assignment of [...regular, ...tokens]) {
      const c = { ...assignment.card, qty: assignment.qty };
      if (!assignment.set) {
        if (c.section === "tokens")
          report.pending.push({
            name: c.name,
            reason: t("workspace.tokenUnconfirmed"),
          });
        result.push(c);
        continue;
      }
      const findTarget = () =>
        c.prints.findIndex(
          (p) =>
            p.set === assignment.set &&
            String(p.collector_number) === String(assignment.cn) &&
            p.lang === c.lang,
        );
      const target = findTarget();
      if (target < 0) {
        report.pending.push({
          name: c.name,
          reason: t("session.missingPrint", {
            set: assignment.set.toUpperCase(),
            cn: assignment.cn,
          }),
        });
        result.push(c);
        continue;
      }
      if (target === c.printIndex) {
        result.push(c);
        continue;
      }
      try {
        const updated = await changedPrinting(c, target);
        report.changed++;
        report.changes.push({
          name: c.name,
          qty: c.qty,
          from: printingLabel(c),
          to: printingLabel(updated),
        });
        result.push(updated);
      } catch {
        report.pending.push({ name: c.name, reason: t("session.imageFail") });
        result.push(c);
      }
    }
    deck.deferredEntries = C.preconAssignments(
      deck.deferredEntries || [],
      reference,
    ).map((a) => ({
      ...a.card,
      qty: a.qty,
      ...(a.set ? { print: { set: a.set, cn: a.cn } } : {}),
    }));
    deck.undoDeferred = undoDeferred;
    deck.cards = result;
    if (deck.id === activeId) cards = result;
    deck.undo = undo;
    deck.undoSignature = editSignature(deck);
    deck.report = report;
    deck.reference = reference.fileName;
  }
  async function applySet() {
    const set = $("preferred-set").value;
    if (!set) return;
    return run(async () => {
      sync();
      await ensureCatalogs(
        decks.filter((d) => d.selected).flatMap((d) => d.cards),
      );
      for (const d of decks.filter((d) => d.selected)) {
        const undo = S.snapshot(d.cards);
        d.undoDeferred = S.snapshot(d.deferredEntries || []);
        d.deferredEntries = (d.deferredEntries || []).map((e) => ({
          ...e,
          preferredSet: set,
        }));
        d.report = { changed: 0, pending: [], changes: [] };
        for (const e of d.deferredEntries)
          d.report.pending.push({
            name: e.name,
            deferred: true,
            reason: t("workspace.deferredSet", { set: set.toUpperCase() }),
          });
        const next = [];
        for (const c of d.cards) {
          const index = C.preferredPrint(c, set);
          if (index < 0) {
            d.report.pending.push({ name: c.name, reason: t("session.noSet") });
            next.push(c);
          } else if (index === c.printIndex) next.push(c);
          else
            try {
              const updated = await changedPrinting(c, index);
              d.report.changed++;
              d.report.changes.push({
                name: c.name,
                qty: c.qty,
                from: printingLabel(c),
                to: printingLabel(updated),
              });
              next.push(updated);
            } catch {
              d.report.pending.push({
                name: c.name,
                reason: t("session.imageFail"),
              });
              next.push(c);
            }
        }
        d.cards = next;
        if (d.id === activeId) cards = next;
        d.undo = undo;
        d.undoSignature = editSignature(d);
      }
      const d = active();
      if (d) cards = d.cards;
      renderGrid();
      changed();
      $("version-report").open = true;
    });
  }
  // A deck leaves the session only if something else still holds it: the
  // library, or a recovery point when the library is merely behind.
  async function canDiscard(list, whole = false) {
    let copied = true;
    try {
      await checkpoint();
    } catch (error) {
      console.error(error);
      copied = false;
    }
    let rows;
    try {
      rows = await S.list("decks");
    } catch {
      copied = false;
    }
    const behind = list.filter((d) => !library.isCurrent(d, rows));
    if (!behind.length) return true;
    const full = rows?.length >= S.LIBRARY_MAX;
    if (copied && !full) return true;
    const whenFull = whole
        ? t("imp.keptSessionFull")
        : t("imp.keptDeckFull"),
      noCopy = whole
        ? t("imp.keptSessionNoCopy")
        : t("imp.keptDeckNoCopy");
    setStatus(copied ? whenFull : noCopy, null, true);
    return false;
  }
  async function removeDeck(
    deck,
    text = t("undo.deckRemoved", { name: deck.title }),
  ) {
    await flushLibrary();
    return run(async () => {
      sync();
      const index = decks.indexOf(deck);
      if (index < 0) return;
      if (!(await canDiscard([deck]))) return;
      const next = decks.filter((d) => d !== deck);
      if (activeId === deck.id) {
        sync();
        decks = next;
        activeId = null;
        activate(decks[0]);
      } else decks = next;
      changed();
      Undo.push({
        text,
        undo: () =>
          run(async () => {
            sync();
            // It may have come back from the library or a recent session.
            const back = decks.find((d) => S.sameDeck(d, deck));
            if (back) {
              activate(back);
              changed();
              return;
            }
            const title = C.uniqueDeckTitle(deck.title, decks);
            deck.title = title;
            decks.splice(Math.min(index, decks.length), 0, deck);
            activate(deck);
            changed();
          }),
      });
    });
  }
  async function resetSession() {
    await flushLibrary();
    return run(async () => {
      sync();
      if (!decks.length) return;
      if (!(await canDiscard(decks, true))) return;
      const previous = {
        decks,
        activeId,
        name: $("new-deck-name").value,
        field: window.ImportUI?.value() || "",
      };
      activeId = null;
      decks = [];
      cards = [];
      failedEntries = [];
      emptyDeck = false;
      deckTitle = "";
      $("new-deck-name").value = "";
      window.ImportUI?.setField("");
      history.replaceState(
        null,
        "",
        location.pathname + location.search,
      );
      render();
      changed();
      Undo.push({
        text: t("undo.sessionCleared"),
        undo: () =>
          run(async () => {
            sync();
            const merged = S.mergeSessions(previous.decks, decks);
            decks = merged.decks;
            for (const deck of merged.added) appendDeck(deck);
            S.separateDecks(decks, id);
            $("new-deck-name").value = previous.name;
            window.ImportUI?.setField(previous.field);
            activate(
              decks.find((d) => d.id === previous.activeId) || decks[0],
            );
            changed();
          }),
      });
    });
  }
  // A stored record in the place of the deck that held an older state of it,
  // or at the end of the session.
  function readRecord(stored) {
    C.slimScryfallDeep(stored.deck);
    const deck = initializePrint(stored.deck, stored.settings || options());
    window.CardImageRuntime?.normalizeDeck(deck);
    return deck;
  }
  // One of the library to be played: it stays there, and nothing goes to the table.
  async function savedDeck(rowId) {
    const stored = rowId && (await S.get("decks", rowId).catch(() => null));
    if (!stored?.deck) return null;
    const deck = Object.assign(readRecord(stored), { id: rowId, libraryId: rowId, title: stored.title || stored.deck.title });
    await CustomArtDecks.settle([deck]);
    return deck;
  }
  function placeRecord(rowId, stored, open) {
    const at = open ? decks.indexOf(open) : -1;
    if (at >= 0) decks.splice(at, 1);
    const deck = readRecord(stored);
    deck.id = at >= 0 ? open.id : id();
    deck.libraryId = rowId;
    delete deck.libraryTitle;
    delete deck.sessionTitle;
    deck.selected = at >= 0 ? open.selected : true;
    deck.undo = null;
    appendDeck(deck);
    if (at >= 0) decks.splice(at, 0, decks.pop());
    CustomArtDecks.settle([deck]);
    return deck;
  }
  // Records another device changed: decks open here with nothing of their own
  // to keep follow them. Waits while the person is in the middle of something.
  async function followLibrary() {
    await renderLibrary();
    if (booting || busy || document.querySelector("dialog[open]")) return false;
    sync();
    const rows = new Map((await S.list("decks")).map((r) => [r.id, r]));
    if (!decks.some((d) => library.isStale(d, rows.get(d.libraryId))))
      return true;
    await run(async () => {
      const view = document.querySelector(".review-workspace"),
        top = view?.scrollTop;
      for (const open of [...decks]) {
        if (!library.isStale(open, rows.get(open.libraryId))) continue;
        const stored = await S.get("decks", open.libraryId);
        if (!stored?.deck || S.openChoice(open, stored) !== "refresh") continue;
        const signature = S.rowSignature(stored);
        const wasActive = activeId === open.id;
        if (wasActive) activeId = null;
        const deck = placeRecord(open.libraryId, stored, open);
        library.opened(deck, signature);
        if (wasActive) activate(deck);
      }
      if (top) view.scrollTop = top;
      changed();
    });
    return true;
  }
  function deckRemoved(rowId) {
    for (const deck of decks)
      if (deck.libraryId === rowId) library.removed(deck);
    persistSession();
  }
  function deckMoved(move) {
    sync();
    for (const deck of decks)
      if (deck.libraryId === move.from) library.moved(deck, move);
    deckTitle = active()?.title || "";
    $("deck-name").textContent = deckTitle;
    persistSession();
    render();
  }
  // A record was put in the place of another (account/versions-ui.js): the deck that stood
  // on it goes on with the other, or leaves the table when that one is there already.
  // Returns whether one went on.
  function deckPassed(from, to) {
    sync();
    const there = decks.find((d) => d.libraryId === to),
      isActive = active()?.libraryId === from;
    let moved = 0;
    if (there) {
      decks = decks.filter((d) => d.libraryId !== from);
      if (isActive) {
        activeId = null;
        activate(there);
      }
    } else
      for (const deck of decks)
        if (deck.libraryId === from) {
          deck.libraryId = to;
          delete deck.libraryKept;
          delete deck.libraryRemoved;
          moved++;
        }
    persistSession();
    render();
    return moved > 0;
  }
  async function openSavedDeck(rowId) {
    const panel = $("library-panel");
    await flushLibrary();
    await run(async () => {
      sync();
      const open = decks.find((d) => d.libraryId === rowId);
      const stored = await S.get("decks", rowId);
      const choice = S.openChoice(open, stored);
      if (choice === "activate") {
        panel.hidePopover();
        activate(open);
        changed();
        return;
      }
      if (!stored?.deck) throw Error("Saved deck is no longer available");
      // Read now: opening may complete the stored deck.
      const storedSignature = S.rowSignature(stored);
      await checkpoint();
      // The session holds an older state of this record. Untouched, it is
      // brought up to date; edited, it goes on as a deck of its own.
      if (choice === "separate") {
        delete open.libraryId;
        delete open.librarySig;
        delete open.libraryLocal;
        open.ownCopy = true;
      }
      const refreshed = choice === "refresh" ? open : null;
      panel.hidePopover();
      if (refreshed && activeId === open.id) activeId = null;
      const deck = placeRecord(rowId, stored, refreshed);
      activate(deck);
      await ensureDeferred();
      library.opened(deck, storedSignature);
      cards = deck.cards;
      renderGrid();
      changed();
    });
  }
  async function deleteSavedDeck(rowId, title) {
    await flushLibrary();
    const record = await S.get("decks", rowId);
    await window.AccountUI?.dropped(rowId, true);
    await S.remove("decks", rowId);
    libraryNotice("");
    await renderLibrary();
    window.AccountUI?.changed();
    if (!record) return;
    Undo.push({
      text: t("undo.libraryDeleted", { name: title }),
      undo: async () => {
        // Another device may have brought it back, with newer changes.
        await S.update("decks", rowId, (row) => (row ? null : record));
        await window.AccountUI?.dropped(rowId, false);
        await renderLibrary();
        window.AccountUI?.changed();
      },
    });
  }
  const day = (time) =>
    new Date(time).toLocaleDateString(uiLangEntry(uiLang).tag, {
      day: "numeric",
      month: "short",
      ...(new Date(time).getFullYear() === new Date().getFullYear()
        ? {}
        : { year: "numeric" }),
    });
  function libraryLabel(title, ...meta) {
    const label = el("div", null, "imp-row-label");
    const name = el("span", title, "imp-row-title");
    name.title = title;
    const details = el("span", null, "imp-row-meta");
    details.append(...meta.map((text) => el("span", text)));
    label.append(name, details);
    return label;
  }
  function deckMenu(row) {
    const menu = el("div", null, "imp-menu");
    menu.id = "library-menu-" + row.id;
    menu.setAttribute("popover", "auto");
    const trigger = el("button", null, "imp-more");
    trigger.type = "button";
    trigger.popoverTargetElement = menu;
    trigger.setAttribute("aria-label", t("imp.more", { name: row.title }));
    trigger.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>';
    menu.addEventListener("beforetoggle", (event) => {
      if (event.newState !== "open") return;
      const r = trigger.getBoundingClientRect(),
        below = r.bottom + 100 < innerHeight;
      menu.style.left = Math.max(8, r.right - 190) + "px";
      menu.style.top = below ? r.bottom + 4 + "px" : "auto";
      menu.style.bottom = below ? "auto" : innerHeight - r.top + 4 + "px";
    });
    menu.append(
      button(t("imp.download"), async () => {
        menu.hidePopover();
        const stored = await S.get("decks", row.id);
        if (!stored?.deck) throw Error("Saved deck is no longer available");
        exportDeckFile(stored.deck, stored.settings || options());
      }),
      button(
        t("imp.delete"),
        () => {
          menu.hidePopover();
          return deleteSavedDeck(row.id, row.title);
        },
        "imp-danger",
      ),
    );
    return [trigger, menu];
  }
  function filterLibrary() {
    const query = preconQuery($("library-search").value);
    let shown = 0;
    for (const row of $("saved-decks").querySelectorAll(".imp-row")) {
      row.hidden = !!query && !row.dataset.name.includes(query);
      if (!row.hidden) shown++;
    }
    $("saved-decks").querySelector(".imp-empty-search")?.remove();
    if (query && !shown)
      $("saved-decks").append(
        el("p", t("imp.noMatch"), "imp-note imp-empty-search"),
      );
  }
  async function renderLibrary() {
    try {
      const rows = (await S.list("decks")).sort(
        (a, b) => b.updated - a.updated,
      );
      const histories = (await S.list("history")).sort(
        (a, b) => b.updated - a.updated,
      );
      window.WorkspaceUI?.showSaved(rows);
      const wrap = $("saved-decks");
      wrap.replaceChildren();
      $("library-search").hidden = rows.length <= 8;
      if (rows.length <= 8) $("library-search").value = "";
      if (!rows.length)
        wrap.append(el("p", t("session.libraryEmpty"), "imp-note"));
      for (const row of rows) {
        const item = el("div", null, "imp-row");
        item.dataset.name = preconQuery(row.title);
        const n = row.counts ? row.counts.total : row.count;
        item.append(
          libraryLabel(
            row.title,
            plural("imp.cards", n, { n }),
            day(row.updated),
          ),
          button(t("imp.open"), () => openSavedDeck(row.id), "keycap"),
          ...deckMenu(row),
        );
        wrap.append(item);
      }
      filterLibrary();
      const recent = $("recent-sessions");
      recent.replaceChildren();
      // Without one to go back to, the list has no title either.
      $("recent-title").hidden = !histories.length;
      for (const row of histories) {
        const item = el("div", null, "imp-row");
        item.append(
          libraryLabel(
            row.title.slice(0, 140),
            new Date(row.updated).toLocaleString(uiLangEntry(uiLang).tag, {
              dateStyle: "medium",
              timeStyle: "short",
            }),
          ),
          button(t("imp.open"), () =>
            run(async () => {
              // Fetch first: checkpoint pruning may remove this oldest entry.
              const stored = await S.get("history", row.id);
              if (!stored?.value)
                throw Error("Saved session is no longer available");
              await checkpoint();
              await S.restoreCatalogs(stored.value);
              $("library-panel").hidePopover();
              restore(stored.value);
              await library.baseline(decks);
              await library.keepOld(decks);
              changed();
            }),
          "keycap"),
        );
        recent.append(item);
      }
    } catch (error) {
      tellWith($("saved-decks"), t("err.libraryRead"), [
        ["main.tryAgain", renderLibrary],
      ]);
      console.error(error);
    }
  }
  function restore(state) {
    if (state.version !== 1 || !Array.isArray(state.decks))
      throw Error("Unsupported saved session");
    activeId = null;
    C.slimScryfallDeep(state.decks);
    decks = state.decks.map((deck) => {
      window.CardImageRuntime?.normalizeDeck(deck);
      initializePrint(deck, state.settings || options());
      DeckLeaders.settle(deck);
      return deck;
    });
    S.separateDecks(decks, id);
    S.sharePrints(decks);
    applyOptions(state.settings);
    const draft = state.draft || {};
    $("new-deck-name").value = draft.name || "";
    // Older sessions saved the link and the list apart.
    $("import-field").value =
      draft.field ?? [draft.url, draft.text].filter(Boolean).join("\n");
    cardLangPinned = !!draft.languagePinned;
    $("language").value =
      cardLangPinned && draft.language ? draft.language : "en";
    window.ImportUI?.applyPreferences();
    window.ImportUI?.refresh();
    activate(decks.find((d) => d.id === state.activeId) || decks[0]);
    CustomArtDecks.settle(decks);
  }
  async function downloadDeckFile(sourceDecks, filename, settings = options()) {
    sync();
    const data = C.validatePortable(C.portableSession(sourceDecks, settings));
    const json = JSON.stringify(data, null, 2);
    if (new Blob([json]).size > S.MAX_BYTES)
      throw Error(t("workbench.fileTooLarge"));
    // The person's own pictures go inside; a file without them stays as it
    // always was, one that can be read.
    const own = sourceDecks.some((d) => d.cards.some((c) => c.customArt)),
      blob = new Blob(
        [own ? JSON.stringify(await CustomArtDecks.pack(data, sourceDecks)) : json],
        { type: "application/json" },
      );
    const url = URL.createObjectURL(blob),
      link = el("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  // Files carry the name of the deck, or of the first one and how many more.
  function decksName(list) {
    const title = [...(list[0]?.title || "")].slice(0, 70).join("").trim();
    return (title || "deck") + (list.length > 1 ? ` +${list.length - 1}` : "");
  }
  function pdfName(list, only) {
    return C.fileName(
      t(only ? "file.changed" : "file.pdf", {
        name: decksName(list),
        paper: (options().paper || "a4").toUpperCase(),
      }),
      "pdf",
    );
  }
  function exportDeckFile(deck, settings = options()) {
    return downloadDeckFile(
      [{ ...deck, selected: true }],
      C.fileName(decksName([deck]), "json"),
      settings,
    );
  }
  function exportBackup() {
    const now = new Date(),
      day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
        .map((n) => String(n).padStart(2, "0"))
        .join("-");
    return downloadDeckFile(
      decks,
      C.fileName(t("file.backup", { day }), "json"),
    );
  }
  function exportSelected() {
    sync();
    const selected = decks.filter((d) => d.selected);
    if (!selected.length) throw Error(t("session.noSelection"));
    if (selected.length === 1) return exportDeckFile(selected[0]);
    return downloadDeckFile(selected, C.fileName(decksName(selected), "json"));
  }
  // Decks opened from someone's link become items of their own.
  let pendingShared = false;
  // `art` is what came with files about the person's own pictures.
  let pendingArt = null;
  function showImport(data, shared = false, art = null) {
    pendingImport = C.validatePortable(data);
    pendingShared = shared;
    pendingArt = art;
    const all = data.decks.map((d) => ({
      ...d,
      cards: [...d.cards, ...(d.deferredEntries || [])],
    }));
    $("import-preview").replaceChildren(
      ...all.map((d) => {
        const item = el("li");
        const n = C.copyCounts([d]).total;
        item.append(
          el("span", d.title),
          el("span", plural("imp.cards", n, { n })),
        );
        return item;
      }),
    );
    $("import-message").textContent = "";
    $("merge-import").disabled = !data.decks.length;
    $("replace-import").disabled = !data.decks.length;
    offerImport();
  }
  function clearImport() {
    pendingImport = null;
    pendingArt = null;
    $("merge-import").disabled = true;
    $("replace-import").disabled = true;
    $("import-preview").replaceChildren();
    $("import-message").textContent = "";
    offerImport();
  }
  const SHARED = /[#&](share|d)=/;
  // What can be done now: keep the decks that came, or check what was written, which
  // a share link does by itself.
  function offerImport() {
    const text = $("shared-link").value.trim();
    $("import-choices").hidden = !pendingImport?.decks.length;
    $("preview-import").hidden = !!pendingImport || !text || SHARED.test(text);
  }
  let previewSequence = 0;
  async function previewLink(text) {
    clearImport();
    const sequence = ++previewSequence;
    try {
      const url = new URL(text, location.href);
      const hash = new URLSearchParams(url.hash.slice(1));
      const short = hash.get("d"),
        encoded = hash.get("share");
      let data;
      if (short && /^[\w-]{4,64}$/.test(short)) {
        $("import-message").textContent = t("session.loading");
        const response = await fetch("/api/links/" + short, {
          signal: AbortSignal.timeout(15000),
        }).catch(() => null);
        if (response?.status === 404) 
          throw Object.assign(Error(t("imp.linkGone")), { lasting: true });
        data = response?.ok ? await response.json().catch(() => null) : null;
        if (!data) throw Error(t("imp.linkDown"));
      } else if (encoded)
        data = await S.decode(encoded).catch(() => {
          throw Error("Invalid share link"); // cut short on its way here
        });
      else throw Error("Missing share data");
      if (sequence === previewSequence) showImport(data, true);
    } catch (error) {
      document.dispatchEvent(new CustomEvent("deckimportfail", { detail: { error, shared: true } }));
      if (sequence === previewSequence)
        tellWith(
          $("import-message"),
          friendlyError(error),
          // A link that is wrong or gone will not get better by asking again.
          error.lasting || friendlyError(error) === t("err.badLink")
            ? []
            : [["main.tryAgain", () => previewLink(text)]],
        );
    }
  }
  function openImportLink(link) {
    const dialog = $("session-import-dialog");
    if (!dialog.open) dialog.showModal();
    $("shared-link").value = link;
    return previewLink(link);
  }
  async function shortLink(data) {
    try {
      const body = JSON.stringify(data);
      if (new TextEncoder().encode(body).length > 2000000) return null;
      const response = await fetch("/api/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) return null;
      const { id } = await response.json();
      return /^[\w-]{4,64}$/.test(id) ? id : null;
    } catch {
      return null;
    }
  }
  // Pictures make a file far larger than the decks alone.
  const MAX_FILE = 200e6;
  let shareSequence = 0;
  async function share() {
    sync();
    const selected = decks.filter(
      (d) => d.selected && (d.cards.length || d.deferredEntries?.length),
    );
    if (!selected.length) throw Error(t("session.noSelection"));
    const sequence = ++shareSequence;
    const pictures = CustomArtDecks.usedBy(selected).length > 0;
    $("share-art-note").hidden = !selected.some((d) => d.cards.some((c) => c.customArt));
    $("export-selected-decks").textContent = t(
      pictures ? "art.exportWith" : "workbench.exportFile",
    );
    if (!$("session-share-dialog").open) $("session-share-dialog").showModal();
    $("share-link").value = "";
    $("share-message").textContent = t("imp.making");
    $("copy-share").disabled = true;
    $("native-share").hidden = true;
    const data = C.portableSession(selected, options());
    // Signed in, the link shows the decks as they are when someone opens it.
    const live = await window.AccountUI?.link(selected, options());
    const short = live || (Limits.isOut("site") ? null : await shortLink(data));
    const url = new URL(location.href);
    url.search = "";
    if (short) url.hash = "d=" + short;
    else {
      const encoded = await S.encode(data);
      if (sequence !== shareSequence) return;
      if (encoded.length > S.MAX_LINK) {
        $("share-message").textContent = t("session.tooLong");
        return;
      }
      url.hash = "share=" + encoded;
    }
    if (sequence !== shareSequence) return;
    $("share-message").textContent = live
      ? t("imp.liveNote")
      : short
        ? t("imp.shortNote")
        : "";
    $("share-link").value = url.href;
    $("copy-share").disabled = false;
    $("native-share").hidden = !(
      navigator.share && matchMedia("(pointer: coarse)").matches
    );
  }
  // Exact printings of every deck in a shared link or backup, fetched in one
  // batched pass (75 per request) before the decks are built.
  async function hydrate(
    portable,
    deckId = id(),
    destination = options(),
    known = null,
    sides = [],
  ) {
    const has = (c) => !c.print?.id || known?.has(c.print.id),
      prints = portable.cards.every(has) ? known || new Map() : await fetchPortablePrints([portable]);
    const deck = {
      id: deckId,
      title: portable.title,
      source: portable.source || "",
      selected: portable.selected !== false,
      isCustom: !!portable.isCustom,
      cards: [],
      originalEntries: portable.originalEntries || [],
      deferredEntries: portable.deferredEntries || [],
      failedEntries: portable.failedEntries || [],
      printOptions: portable.printOptions
        ? { ...portable.printOptions }
        : undefined,
      loadedSections: portable.loadedSections
        ? { ...portable.loadedSections }
        : undefined,
      lang:
        portable.cards[0]?.lang || portable.deferredEntries?.[0]?.lang || "en",
    };
    initializePrint(deck, destination);
    // Portable cards are built below; infer legacy loaded sections from the
    // portable content rather than the initially empty destination array.
    for (const section of ["sideboard", "maybeboard", "tokens"])
      if (
        portable.loadedSections?.[section] == null &&
        portable.cards.some((c) => c.section === section)
      )
        deck.loadedSections[section] = true;
    destination = effective(deck, destination);
    {
      const { loaded, deferred: deferredFromCards } = await loadPortable(portable, {
        lands: destination.lands,
        known: prints,
        sides,
      });
      deck.cards = loaded;
      if (
        deck.cards.length !==
        portable.cards.length - deferredFromCards.length
      )
        throw Error(t("session.networkPending"));
      for (let i = 0; i < portable.cards.length; i++) {
        const expected = portable.cards[i];
        if (
          deferredFromCards.some(
            (e) =>
              e.print?.id === expected.print.id && e.name === expected.name,
          )
        )
          continue;
        if (
          !deck.cards.some(
            (c) =>
              c.name === expected.name &&
              c.prints[c.printIndex].id === expected.print.id,
          )
        )
          throw Error(t("session.networkPending"));
      }
      deck.deferredEntries.push(...deferredFromCards);
      await loadDeferredDeck(deck, destination);
      return deck;
    }
  }
  // The decks of a file or of a shared link, once the person says to keep them.
  async function importPending(replace = false) {
    if (!pendingImport) return;
    const data = C.validatePortable(pendingImport),
      file = { data, art: pendingArt },
      titles = data.decks.map((d) => d.title);
    const load = Loads.add({
      kind: "deck",
      ask: { type: "portable", replace, shared: pendingShared, titles },
      title: decksName(data.decks),
      n: titles.length,
    });
    files.set(load.id, file);
    // Without room for a copy they still open here.
    await Loads.keep(load.id, file).catch((error) => console.warn("Load:", error));
    await carry(load);
    files.delete(load.id);
  }
  const files = new Map();
  // The number of each deck comes from the one of the load, so none comes twice.
  const deckIdOf = (load, index) =>
    index ? load.id.slice(0, -4) + (parseInt(load.id.slice(-4), 16) ^ index).toString(16).padStart(4, "0") : load.id;
  async function loadPortableAsk(load, isQuiet = false) {
    const { replace, shared } = load.ask,
      dialog = $("session-import-dialog"),
      following = track(load);
    if (busy) await idle();
    return run(async () => {
      try {
        const file = files.get(load.id) || (await Loads.file(load.id));
        if (!file) throw Error(t("err.gone"));
        const { data, art } = file;
        if (art) await CustomArtDecks.keepPhotos(art.photos);
        const imported = [],
          failed = [];
        const destination = replace
          ? { ...options(), ...data.settings }
          : options();
        // One deck that cannot load does not hold back the others; whatever
        // fails stays in the dialog, ready to try again.
        let known = null;
        try {
          known = await following.race(fetchPortablePrints(data.decks));
        } catch (error) {
          if (error.code === "cancelled") throw error;
          console.error(error);
        }
        try {
          for (const [index, d] of data.decks.entries()) {
            const part = { i: index + 1, n: data.decks.length };
            importBatchLabel = t("status.batch", { ...part, name: d.title });
            loadTrack.from = 0.1 + (0.9 * index) / part.n;
            loadTrack.to = 0.1 + (0.9 * part.i) / part.n;
            try {
              imported.push(
                await following.race(
                  hydrate(
                    d,
                    deckIdOf(load, index),
                    { ...destination, ...data.settings },
                    known,
                    art?.sides[index],
                  ),
                ),
              );
            } catch (error) {
              if (error.code === "cancelled") throw error;
              console.error(error);
              failed.push({ deck: d, error, sides: art?.sides[index] });
            }
          }
        } finally {
          importBatchLabel = "";
        }
        following.stop();
        if (!imported.length) {
          hideStatus();
          throw failed[0]?.error || Error(t("session.networkPending"));
        }
        window.DeckGhost?.end();
        await checkpoint();
        sync();
        if (replace) {
          activeId = null;
          decks = [];
          applyOptions(data.settings);
        }
        for (const deck of imported) {
          if (shared) deck.ownCopy = true;
          appendDeck(deck);
        }
        quiet = isQuiet;
        requestPersistence();
        document.dispatchEvent(new CustomEvent("deckimport", { detail: { decks: imported, shared: !!shared } }));
        activate(imported[0] || active());
        changed();
        hideStatus();
        if (SHARED.test(location.hash))
          history.replaceState(null, "", location.pathname + location.search);
        if (failed.length) {
          showImport(
            { ...data, decks: failed.map((f) => f.deck) },
            shared,
            art && { photos: art.photos, sides: failed.map((f) => f.sides) },
          );
          $("import-message").textContent = t("workbench.importPartial", {
            ok: imported.length,
            n: data.decks.length,
            reason: friendlyError(failed[0].error),
          });
          // The session already holds the imported decks; add the rest to it.
          $("replace-import").disabled = true;
          if (!dialog.open) dialog.showModal();
        } else if (dialog.open) {
          dialog.close();
          clearImport();
        }
        return true;
      } catch (error) {
        await isStillHere(error);
        window.DeckGhost?.end();
        if (error.code === "cancelled") {
          hideStatus();
          return false;
        }
        console.error(error);
        gaveUp(load, error);
        if (dialog.open) $("import-message").textContent = friendlyError(error);
        else reportError(error, Loads.get(load.id) ? () => bringAgain(load) : null);
        return false;
      } finally {
        following.stop();
        quiet = false;
      }
    });
  }
  // The session that did not open goes to the recent ones before a new one is
  // written in its place.
  async function keepUnread() {
    try {
      const value = (await S.get("state", "current"))?.value;
      if (!value?.decks?.length) return;
      await S.put("history", {
        id: "unread-" + (value.updated || 0),
        title: value.decks.map((d) => d?.title || "").join(" + "),
        updated: Date.now(),
        value,
      });
    } catch (error) {
      console.error("Unread session:", error);
    }
  }
  // Whether this opens with a deck on its way to the table.
  const isBringing = () =>
    /[#&](precon|archidekt)=/.test(location.hash) ||
    (document.documentElement.dataset.view === "table" && Loads.waiting() > 0);
  async function boot() {
    busy = true;
    setBusy();
    // Coming from the page of a precon, its cards are on the way. The scripts
    // that draw them run after this one.
    if (isBringing()) {
      await new Promise((ready) =>
        document.addEventListener("DOMContentLoaded", ready, { once: true }),
      );
      window.DeckGhost?.show("", [
        { name: "", qty: 0, section: "commander" },
        ...Array.from({ length: 60 }, () => ({
          name: "",
          qty: 0,
          section: "mainboard",
        })),
      ]);
    }
    try {
      const saved = await S.loadSession();
      if (saved?.value) {
        restore(saved.value);
        $("save-state").textContent = t("session.restored");
      }
      savedRevision = revision;
      // Only a deck changed since the record it stands on is written.
      if (await library.baseline(decks)) revision++;
    } catch (error) {
      console.error(error);
      await keepUnread();
      $("save-state").textContent = t("session.restoreFail");
    } finally {
      booting = false;
      busy = false;
      setBusy();
      render();
    }
    window.ImportUI?.applyPreferences();
    await renderLibrary();
    saveToLibrary();
    openHashLink();
    carryOn();

    CustomArtDecks.tidySoon(decks);
  }
  function openHashLink() {
    const params = new URLSearchParams(location.hash.slice(1));
    if (params.has("share") || params.has("d")) openImportLink(location.href);
    // The button on the page of a precon. The address is cleaned first, so a
    // reload does not add the deck again.
    if (params.has("library")) {
      history.replaceState(
        null,
        "",
        location.pathname + location.search,
      );
      if (!$("library-panel").matches(":popover-open"))
        $("library-panel").showPopover();
    }
    // From the page that compares the two papers: the chosen one comes along.
    const paper = params.get("paper");
    if (paper === "a4" || paper === "a3") {
      history.replaceState(null, "", location.pathname + location.search + "#table");
      $("print-paper").value = paper;
      $("print-paper").dispatchEvent(new Event("change", { bubbles: true }));
    }
    const precon = params.get("precon"),
      archidekt = params.get("archidekt");
    if (!precon && !/^\d{1,10}$/.test(archidekt)) return;
    // To be played, and asked for with this page already open.
    if (params.has("play")) {
      const ask = precon ? { type: "precon", fileName: precon } : { type: "archidekt", number: archidekt };
      return location.replace(Loads.addressOf(Loads.toPlay(ask, params.get("play"))));
    }
    // Already written down as the page opened (loads-notice.js).
    const known = history.state?.load;
    history.replaceState(
        null,
        "",
        location.pathname + location.search,
      );
    if (!known) bring(precon ? { type: "precon", fileName: precon } : { type: "archidekt", number: archidekt });
    else carryOn();
  }
  window.addEventListener("hashchange", openHashLink);
  const startShare = () =>
    share().catch((error) => {
      if (!$("session-share-dialog").open) return reportError(error);
      tellWith($("share-message"), friendlyError(error), [
        ["main.tryAgain", startShare],
      ]);
    });
  $("share-session").addEventListener("click", startShare);
  $("menu-share").addEventListener("click", startShare);
  $("export-session").addEventListener("click", () => {
    exportBackup().catch(reportError);
  });
  $("export-selected-decks").addEventListener("click", async () => {
    try {
      await exportSelected();
    } catch (error) {
      $("share-message").textContent = error.message;
    }
  });
  $("import-session").addEventListener("click", () => {
    $("shared-link").value = "";
    clearImport();
    $("session-import-dialog").showModal();
  });
  $("preview-import").addEventListener("click", () =>
    previewLink($("shared-link").value.trim()),
  );
  // A pasted share link previews by itself.
  let linkPreviewTimer;
  $("shared-link").addEventListener("input", () => {
    clearTimeout(linkPreviewTimer);
    clearImport();
    const text = $("shared-link").value.trim();
    if (!SHARED.test(text)) return;
    linkPreviewTimer = setTimeout(() => previewLink(text), 250);
  });
  $("import-file").addEventListener("change", async (event) => {
    clearImport();
    const files = [...event.target.files];
    event.target.value = "";
    await previewFiles(files);
  });
  // One file or those of several people, opened as a single list of decks.
  async function previewFiles(files) {
    if (!files.length) return;
    clearTimeout(linkPreviewTimer); // the files win over a link still waiting
    clearImport();
    const sequence = ++previewSequence;
    $("import-message").textContent = t("session.loading");
    try {
      const read = [];
      for (const file of files) {
        if (file.size > MAX_FILE) throw Error("File too large");
        read.push(JSON.parse(await file.text()));
      }
      const portable = read.map((data) => C.validatePortable(data)),
        art = read.map((data) => CustomArtDecks.unpack(data));
      if (sequence !== previewSequence) return;
      showImport(
        portable.length === 1
          ? portable[0]
          : { version: 1, decks: portable.flatMap((data) => data.decks) },
        false,
        {
          photos: new Map(art.flatMap((a) => [...a.photos])),
          sides: art.flatMap((a) => a.sides),
        },
      );
    } catch (error) {
      if (sequence === previewSequence)
        $("import-message").textContent = friendlyError(error);
    }
  }
  function openFiles(files) {
    if (!$("session-import-dialog").open) $("session-import-dialog").showModal();
    return previewFiles(files);
  }
  // The buttons that import stay right below, ready for another try.
  for (const [button, replace] of [
    ["merge-import", false],
    ["replace-import", true],
  ])
    $(button).addEventListener("click", () =>
      importPending(replace).catch((error) => {
        $("import-message").textContent = friendlyError(error);
      }),
    );
  let copiedTimer;
  $("copy-share").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("share-link").value);
      $("copy-share").textContent = t("imp.copied");
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => {
        $("copy-share").textContent = t("imp.copy");
      }, 2000);
    } catch {
      $("share-link").select();
    }
  });
  $("native-share").addEventListener("click", () =>
    navigator
      .share({ title: "Proxy Mat", url: $("share-link").value })
      .catch(() => {}),
  );
  $("library-search").addEventListener("input", filterLibrary);
  $("reset-session").addEventListener("click", () =>
    resetSession().catch(reportError),
  );
  $("check-precon").addEventListener("click", () =>
    run(async () => {
      sync();
      if (active()) await identify(active());
      changed();
    }).catch(reportError),
  );
  $("undo-versions").addEventListener("click", () => {
    const deck = active();
    if (!deck?.undo || busy) return;
    cards = deck.undo;
    deck.cards = cards;
    if (deck.undoDeferred) deck.deferredEntries = deck.undoDeferred;
    deck.undoDeferred = null;
    deck.undo = null;
    deck.report = null;
    renderGrid();
    changed();
  });
  $("apply-set").addEventListener("click", () => applySet().catch(reportError));
  $("collection-search").addEventListener("focus", prepareSetChoices);
  for (const key of [
    "print-paper",
    "print-size",
    "print-dfc",
    "print-tokens",
    "print-cutlines",
  ])
    $(key).addEventListener("change", () => {
      changed();
    });
  $("print-lands").addEventListener("change", changed);
  $("load-remaining")?.addEventListener("click", () =>
    run(async () => {
      await ensureDeferred();
      if (active()) cards = active().cards;
      renderGrid();
      changed();
    }).catch(reportError),
  );
  for (const key of ["new-deck-name", "import-field", "language"])
    $(key).addEventListener("input", () => {
      if (!booting) changed();
    });
  // The person's own pictures go over a scan that may not have come before.
  document.addEventListener("picturesback", () => CustomArtDecks.settle(decks));
  document.addEventListener("uilangchange", () => {
    if (storageBlocked)
      $("save-state").textContent = t("session.storageBlocked");
    render();
    renderLibrary();
  });
  window.addEventListener("proxystorageblocked", (event) => {
    storageBlocked = event.detail.blocked;
    $("save-state").textContent = storageBlocked
      ? t("session.storageBlocked")
      : "";
  });
  const flushAll = () => {
    flushLibrary();
    flush().catch(() => {});
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flushAll();
  });
  window.addEventListener("pagehide", flushAll);
  const api = {
    isReady: () => !booting,
    loadDeck,
    importBatch,
    searchPrecons,
    bring,
    // Whether the deck that just arrived leaves the person on the start page.
    isQuiet: () => quiet,
    savedDeck,
    // What the library says of its decks, from the last one that changed.
    saved: () => S.list("decks").then((rows) => rows.sort((a, b) => b.updated - a.updated), () => []),
    // The picture of one of them, which is in the deck itself and not in what the list says.
    savedArt: async (rowId) => {
      const stored = await S.get("decks", rowId);
      return stored?.deck ? PlayDecks.face(stored.deck).art : "";
    },
    openSavedDeck: (rowId) => busy || openSavedDeck(rowId).catch(reportError),
    createCustomDeck,
    hasMissingSelected: () => {
      sync();
      return hasMissingSelected();
    },
    missing: () => {
      sync();
      return missing();
    },
    retryMissing,
    leaveOut,
    dropMissing,
    configurePrint,
    wouldLoad,
    goingBackLoads,
    history: deckHistory,
    updateDeck,
    restoreVersion,
    undoChange,
    changedSincePdf,
    keepData: requestPersistence,
    openFiles,
    pdfMade,
    pdfName,
    switchDeck: (deckId) => {
      const deck = decks.find((d) => d.id === deckId);
      if (!busy && deck) {
        activate(deck);
        hideStatus();
        changed();
      }
    },
    activeDeck: () => {
      sync();
      return active();
    },
    removeDeck,
    openImportLink,
    changed,
    flush,
    flushLibrary,
    followLibrary,
    deckMoved,
    deckPassed,
    deckRemoved,
    updateStats,
    options,
    decks: () => {
      sync();
      return decks;
    },
    isSaved: () => savedRevision === revision,
    ready: null,
    run,
    deferredCards: () =>
      active()
        ?.deferredEntries?.map((e) => e.card)
        .filter(Boolean) || [],
    refresh: render,
  };
  // Start after assignment of window.SessionUI so editor callbacks can see it.
  queueMicrotask(() => {
    api.ready = boot();
  });
  return api;
})();
