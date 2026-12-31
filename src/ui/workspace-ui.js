/* The frame around the deck: header menus, paper and price, the PDF buttons
 * and what follows from them. The deck itself is in workbench-ui.js. */
window.WorkspaceUI = (() => {
  const C = ProxyCore,
    papers = ["a4", "a3"];
  const node = (tag, text, className = "") => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    return el;
  };
  // Portuguese says "0 folhas", though its plural rules group 0 with 1.
  const sheetsText = (n) => plural("main.sheets", n || 2, { n });
  // Nobody says in which currency the price was typed. In Portuguese it is the
  // real; elsewhere the number goes alone.
  const money = (cents) =>
    new Intl.NumberFormat(
      uiLangEntry(uiLang).tag,
      uiLang === "pt"
        ? { style: "currency", currency: "BRL" }
        : { minimumFractionDigits: 2, maximumFractionDigits: 2 },
    ).format(cents / 100);

  /* ---- The start and the table: two places of the same page ---- */

  const root = document.documentElement,
    review = document.querySelector(".review-workspace"),
    address = (view) =>
      location.pathname + location.search + (view === "table" ? "#table" : "");
  let view = root.dataset.view === "table" ? "table" : "home";
  // The block that adds a deck is part of the start page. On a table that
  // already has decks it opens in a dialog, over the cards.
  const importer = $("controls"),
    importDialog = $("import-dialog"),
    importHome = document.createComment("controls");
  importer.before(importHome);
  function placeImport(shown) {
    const over = shown && view === "table" && SessionUI.decks().length > 0;
    // Putting it where it already is would take the focus from the field, at every letter.
    if (over) {
      if (importer.parentNode !== importDialog) importDialog.append(importer);
      importer.hidden = false;
      if (!importDialog.open) importDialog.showModal();
      return;
    }
    if (importHome.nextSibling !== importer) importHome.after(importer);
    importer.hidden = !shown;
    if (importDialog.open) importDialog.close();
  }
  importDialog.addEventListener("close", () => {
    if (importDialog.contains(importer)) placeImport(false);
  });
  // The block is on the page itself at the start and on a table without decks.
  const hasImport = () =>
    view === "home" || !root.classList.contains("has-decks");
  function markView() {
    root.dataset.view = view;
    root.classList.toggle("has-import", hasImport());
    // At the address of the game that is the place the menu marks.
    if (root.dataset.page) return;
    for (const link of document.querySelectorAll(".site-nav a, .menu-nav a")) {
      const table = link.hasAttribute("data-table"),
        home = !table && link.pathname === location.pathname;
      if (table ? view === "table" : home && view === "home")
        link.setAttribute("aria-current", "page");
      else if (table || home) link.removeAttribute("aria-current");
    }
  }
  // Going from one to the other by hand leaves a step behind, so the back
  // button of the browser returns to where the person was.
  function go(next) {
    if (next === view || root.dataset.page) return false;
    view = next;
    history.pushState(null, "", address(view));
    markView();
    placeImport(hasImport());
    review.scrollTop = 0;
    scrollTo(0, 0);
    document.dispatchEvent(new CustomEvent("viewchange"));
    return true;
  }
  function followAddress(hash) {
    const next = /^#table\b/.test(hash)
      ? "table"
      : hash.length < 2
        ? "home"
        : null;
    if (!next || next === view) return;
    // What was open belonged to the screen that is left behind.
    for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
    printPanel(false);
    view = next;
    markView();
    placeImport(hasImport());
    SessionUI.refresh();
    document.dispatchEvent(new CustomEvent("viewchange"));
  }
  addEventListener("popstate", () => followAddress(location.hash));
  addEventListener("hashchange", (e) => {
    const hash = new URL(e.newURL).hash;
    if (/^#table\b/.test(hash)) followAddress(hash);
    else if (/[#&](precon|archidekt)=/.test(hash) && !/[#&]play\b/.test(hash)) {
      view = "table";
      markView();
      document.dispatchEvent(new CustomEvent("viewchange"));
    }
  });
  // The name of the site, Start and Table are links of this same page here.
  document.addEventListener("click", (e) => {
    const link = e.target.closest?.("a[href]");
    if (!link || e.defaultPrevented || e.button) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    // On an empty table the cover of a precon brings the deck instead of
    // opening its page.
    if (view === "table" && link.dataset.precon) {
      e.preventDefault();
      return SessionUI.bring(
        { type: "precon", fileName: link.dataset.precon },
        link.querySelector("b")?.textContent,
      );
    }
    if (view === "table" && link.id === "home-decks-all") {
      e.preventDefault();
      return openLibrary();
    }
    // The game that is opened there comes back here when it is left (src/play/play-ui.js).
    if (/^\/(?:[a-z]{2}\/)?play$/.test(link.pathname))
      try {
        sessionStorage.setItem("proxy-mat-from", location.pathname);
      } catch {}
    if (link.origin !== location.origin || link.pathname !== location.pathname)
      return;
    const next = link.hash === "#table" ? "table" : !link.hash ? "home" : null;
    if (!next || link.search !== location.search) return;
    e.preventDefault();
    link.closest("[popover]")?.hidePopover();
    if (link.dataset.deck) SessionUI.switchDeck(link.dataset.deck);
    if (go(next)) SessionUI.refresh();
    else if (next === "table" && hasImport()) $("import-field").focus();
  });

  // The pile of a deck: its commander, or its first card, on top.
  const stacks = new Map(),
    holdArt = (stack) => stack.querySelectorAll("img").forEach((img) => window.Slots?.hold(img));
  function stackOf(deck) {
    const [card] = DeckFace.leadersOf(deck),
      url = card ? cardPreviewUrl(card, 0) : "";
    let known = stacks.get(deck.id);
    if (known?.url !== url) {
      const el = node("span", null, "deck-stack");
      el.classList.toggle("has-plate", !!card?.customArt?.[0]?.name);
      el.append(node("i"), node("i"), node("i"));
      if (card) {
        const img = new Image();
        img.alt = "";
        img.draggable = false;
        img.decoding = "async";
        img.src = url;
        el.append(img);
      } else el.append(node("b"));
      stacks.set(deck.id, (known = { url, el, home: el.cloneNode(true) }));
      holdArt(el);
      holdArt(known.home);
    }
    return known;
  }
  // One of the two piles is often out of the page.
  document.addEventListener("picturesback", () => {
    for (const { el, home } of stacks.values())
      for (const pile of [el, home]) Reconnect.askPictures(pile.querySelectorAll("img"));
  });
  // Beside the block, the latest decks: on the start page those on the table,
  // each a way back to it; on an empty table those of the library.
  const BESIDE = 4;
  let saved = null; // until the library is read
  function renderBeside(decks, settings) {
    const home = view === "home",
      all = home ? decks : saved;
    if (!all) return;
    root.classList.toggle("has-beside", all.length > 0);
    $("home-decks").hidden = !all.length;
    $("home-decks-all").hidden = all.length <= BESIDE;
    if (!hasImport()) return;
    $("home-deck-list").replaceChildren(
      ...(home
        ? decks.slice(-BESIDE).map((deck) => openDeckSlip(deck, settings))
        : saved.slice(0, BESIDE).map(savedDeckSlip)),
    );
  }
  // `short` is said instead of the line where the slips are low.
  function slip(tag, art, title, line, short = line) {
    const item = node("li"),
      way = node(tag),
      about = node("span", null, "deck-about"),
      facts = node("span", null, "deck-facts");
    facts.append(node("small", line, "deck-line"), node("small", short, "deck-short"));
    about.append(node("b", title), facts);
    way.append(art, about);
    item.append(way);
    return [item, way, about];
  }
  // Who leads the deck, its colors and, where there is room, what its cards cost.
  function describe(about, deck) {
    const names = DeckFace.namesOf(deck),
      colors = DeckFace.colorsOf(deck),
      curve = DeckFace.curveOf(deck),
      title = about.querySelector("b");
    about.querySelectorAll(".deck-lead, .deck-colors, .deck-curve").forEach((el) => el.remove());
    if (names.length && names.join() !== title.textContent) {
      const lead = node("span", null, "deck-lead");
      lead.append(...names.map((name) => node("span", name)));
      title.after(lead);
    }
    if (colors.length) {
      const row = node("span", null, "deck-colors");
      row.append(
        ...colors.map((color) => {
          const image = new Image();
          image.src = CardSymbols.pictureOf(color);
          image.alt = color;
          image.draggable = false;
          return image;
        }),
      );
      about.querySelector(".deck-facts").prepend(row);
    }
    if (curve) about.append(curveOf(curve));
  }
  function curveOf(columns) {
    const chart = node("span", null, "deck-curve"),
      most = Math.max(...columns);
    chart.ariaHidden = "true";
    columns.forEach((n, cost) => {
      const bar = node("i");
      bar.style.setProperty("--part", n / most);
      chart.append(bar, node("small", cost === DeckFace.TOP_COST ? cost + "+" : cost));
    });
    return chart;
  }
  function openDeckSlip(deck, settings) {
    const cards = C.copyCounts([deck], settings).total,
      count = plural("main.cards", cards, { n: cards }),
      sheets = C.buildPages([{ ...deck, selected: true }], settings).length,
      [item, link, about] = slip(
        "a",
        stackOf(deck).home,
        deck.title,
        t("workspace.deckLine", {
          cards: count,
          sheets: `${sheetsText(sheets)} ${settings.paper.toUpperCase()}`,
        }),
        count,
      );
    link.href = address("table");
    link.dataset.deck = deck.id;
    describe(about, deck);
    return item;
  }
  function savedDeckSlip(row) {
    const cards = row.counts?.total ?? row.count,
      known = savedStack(row),
      [item, button, about] = slip(
        "button",
        known.el,
        row.title,
        plural("main.cards", cards, { n: cards }),
      );
    button.type = "button";
    if (known.read) describe(about, known.read);
    else {
      about.classList.add("is-reading");
      known.deck.then((deck) => {
        known.read = deck;
        about.classList.remove("is-reading");
        if (deck) describe(about, deck);
      });
    }
    button.addEventListener("click", () => SessionUI.openSavedDeck(row.id));
    return item;
  }
  // The list of the library has no cards: the deck is read apart.
  const savedStacks = new Map();
  function savedStack(row) {
    const last = savedStacks.get(row.id);
    if (last?.updated === row.updated) return last;
    const el = node("span", null, "deck-stack"),
      known = { updated: row.updated, el, deck: readSaved(row.id, el) };
    savedStacks.set(row.id, known);
    window.Slots?.wait(el);
    return known;
  }
  // Resolves with the deck as soon as it is read; its picture comes in its own time.
  async function readSaved(id, el) {
    const row = await ProxyStorage.get("decks", id).catch(() => null),
      deck = row?.deck;
    if (!deck?.cards?.length) {
      window.Slots?.end(el);
      return null;
    }
    window.CardImageRuntime?.normalizeDeck(deck);
    showLeader(deck, el).catch(() => window.Slots?.end(el));
    return deck;
  }
  async function showLeader(deck, el) {
    const [lead] = DeckFace.leadersOf(deck);
    // The record has the printed face: the picture of the person goes over it here.
    if (lead.customArt) lead.faces = await applyCustomArt(lead, lead.faces).catch(() => lead.faces);
    const { home } = stackOf(deck);
    el.classList.toggle("has-plate", home.classList.contains("has-plate"));
    el.append(...home.cloneNode(true).childNodes);
    holdArt(el);
  }
  function showSaved(rows) {
    saved = rows;
    try {
      // The column has its place before the library is read.
      if (rows.length) localStorage.setItem("proxy-mat-has-saved", String(rows.length));
      else localStorage.removeItem("proxy-mat-has-saved");
    } catch {}
    if (view === "table" && hasImport()) renderBeside([], null);
  }
  function renderStacks(decks) {
    for (const row of $("session-decks").querySelectorAll("[data-deck]")) {
      const deck = decks.find((d) => d.id === row.dataset.deck);
      if (!deck || row.querySelector(".deck-stack")) continue;
      row.prepend(stackOf(deck).el);
      const check = row.querySelector(".deck-check");
      if (check && !check.querySelector("span"))
        check.append(node("span", t("workspace.inPdf")));
    }
    for (const id of stacks.keys())
      if (!decks.some((d) => d.id === id)) stacks.delete(id);
  }

  /* ---- Importing ---- */

  let previousCount = null,
    wasOpening = false,
    wasReady = false;
  const openImport = () => {
    placeImport(true);
    $("import-field").focus();
    if (!importDialog.open) importer.scrollIntoView({ block: "nearest" });
  };
  const closeImport = () => {
    if (importDialog.open) importDialog.close();
  };
  function sourceBoards(boards) {
    const summary = $("source-board-summary");
    // Only what was found is said: a deck without a sideboard has nothing to choose.
    summary.hidden = !boards?.sideboard;
    $("source-board-details").hidden = !boards?.sideboard;
    $("source-board-title").textContent = t("workspace.showSideboard", {
      n: boards?.sideboardCount || 0,
    });
    $("source-board-list").replaceChildren(
      ...(boards?.sideboardEntries || []).map((e) =>
        node("li", `${e.qty} × ${e.name}`),
      ),
    );
    summary.textContent = boards?.sideboard
      ? t("workspace.sourceSideboard", { n: boards.sideboardCount || 0 })
      : "";
  }

  /* ---- Paper, sheets and price ---- */

  const priceKey = "proxy-mat-print-prices";
  const prices = () =>
    Object.fromEntries(
      ["a4", "a3"].map((paper) => {
        const input = $("price-" + paper),
          text = input.value.trim();
        const value = /^\d+(?:[.,]\d{1,2})?$/.test(text)
          ? Number(text.replace(",", "."))
          : null;
        const valid = !text || (value != null && value <= 1000000);
        input.setAttribute("aria-invalid", String(!valid));
        input.setCustomValidity(valid ? "" : t("workspace.costInvalid"));
        return [paper, valid ? value : null];
      }),
    );
  const choices = Object.fromEntries(
    papers.map((paper) => {
      const el = document.querySelector(`.paper-choice[data-paper="${paper}"]`);
      return [
        paper,
        {
          el,
          radio: el.querySelector("input"),
          sheets: el.querySelector(".paper-sheets"),
          cost: el.querySelector(".paper-cost"),
          saving: el.querySelector(".paper-saving"),
        },
      ];
    }),
  );
  function renderPapers(decks, settings) {
    const comparison = C.printCostComparison(decks, settings, prices());
    for (const paper of papers) {
      const choice = choices[paper],
        cents = comparison[paper]?.totalCents;
      choice.radio.checked = settings.paper === paper;
      choice.sheets.textContent = sheetsText(comparison[paper].sheets);
      choice.cost.textContent =
        comparison[paper].sheets && cents != null ? money(cents) : "";
      choice.saving.textContent =
        comparison.best === paper && comparison.savingsCents
          ? t("main.saving", { amount: money(comparison.savingsCents) })
          : "";
    }
    $("bar-paper").textContent = settings.paper.toUpperCase();
    $("bar-sheets").textContent = sheetsText(comparison[settings.paper].sheets);
  }
  function categoryTable(categories) {
    const table = node("table", null, "composition-table"),
      head = node("tr");
    for (const key of ["cards", "inPdf", "outsidePdf"]) {
      const th = node("th", t("workspace." + key));
      th.scope = "col";
      head.append(th);
    }
    table.append(node("thead"), node("tbody"));
    table.tHead.append(head);
    for (const c of categories) {
      const row = node("tr"),
        title = node("th", t("workspace.category." + c.key));
      title.scope = "row";
      row.append(title);
      for (const n of [c.included, c.excluded])
        row.append(node("td", n, n ? "" : "zero-count"));
      table.tBodies[0].append(row);
    }
    return table;
  }
  /* ---- How close the cards are looked at ---- */

  // Each step puts the cards on lines of the mat: millimetres from one card to
  // the next, and from one row to the next.
  const { ZOOM } = TableSketch,
    zoomer = $("card-zoom"),
    pane = document.querySelector(".review-workspace");
  function zoom(step) {
    const [across, down] = ZOOM[step] || ZOOM[1],
      root = document.documentElement.style;
    root.setProperty("--across", across);
    root.setProperty("--down", down);
    document.documentElement.classList.toggle("is-scaled", +step !== 1);
    zoomer.value = step;
  }
  try {
    const kept = localStorage.getItem("proxy-mat-zoom");
    if (kept in ZOOM) zoom(+kept);
  } catch {}
  zoomer.addEventListener("input", () => {
    // What was at the top of the view stays there.
    const bar = document.querySelector("#deck-section .deck-bar"),
      edge = bar.getBoundingClientRect().bottom,
      seen = [
        ...document.querySelectorAll(
          "#deck-section :is(.card-tile, .pdf-sheet)",
        ),
      ].find((el) => el.getBoundingClientRect().bottom > edge + 8),
      before = seen?.getBoundingClientRect().top;
    zoom(+zoomer.value);
    if (seen && before < edge + 40) {
      const by = seen.getBoundingClientRect().top - before;
      if (pane.scrollHeight > pane.clientHeight + 1) pane.scrollTop += by;
      else scrollBy(0, by);
    }
    try {
      localStorage.setItem("proxy-mat-zoom", zoomer.value);
    } catch {}
  });

  // Which decks are unfolded in "Sheets by deck".
  const unfolded = new Set();
  function renderSheets(decks, settings) {
    if (!$("sheet-breakdown").open) return;
    const summary = C.printingSummary(decks, settings),
      cost = prices()[settings.paper],
      rows = summary.decks.map((d) => [d.id, d.title, d.standaloneSheets, d]);
    if (rows.length > 1)
      rows.push(["all", t("main.together"), summary.sheets, summary]);
    $("sheet-summary").replaceChildren(
      ...rows.map(([id, title, sheets, part]) => {
        const box = node("details", null, "deck-sheets"),
          head = node("summary"),
          name = node("span", title, "deck-sheets-name");
        name.title = title;
        head.append(name, node("span", sheetsText(sheets)));
        if (cost != null)
          head.append(node("span", money(Math.round(cost * 100) * sheets)));
        box.append(head);
        box.open = unfolded.has(id);
        if (box.open) box.append(categoryTable(part.categories));
        box.addEventListener("toggle", () => {
          if (box.open === unfolded.has(id)) return;
          if (box.open) unfolded.add(id);
          else unfolded.delete(id);
          if (box.open && !box.querySelector("table"))
            box.append(categoryTable(part.categories));
        });
        return box;
      }),
    );
  }

  /* ---- Everything that follows an edit ---- */

  function render(decks, activeId, busy) {
    if (Limits.isOut("scans")) lookForPictures();
    const settings = SessionUI.options(),
      selected = decks.filter((d) => d.selected !== false);
    // A deck on its way already has its place on the screen.
    const opening = !!window.DeckGhost?.isOpen(),
      empty = !decks.length && !opening,
      ready = SessionUI.isReady();
    // A deck that arrives is looked at on the table.
    if (
      wasReady &&
      ((opening && !wasOpening) ||
        (decks.length > (previousCount ?? 0) && !SessionUI.isQuiet()))
    )
      go("table");
    else if (
      view === "table" &&
      location.hash !== "#table" &&
      !root.dataset.page &&
      !/[#&](precon|archidekt|share|d|library|paper|play)\b/.test(location.hash)
    )
      history.replaceState(null, "", address("table"));
    wasOpening = opening;
    wasReady = ready;
    if (decks.length > (previousCount ?? 0)) placeImport(false);
    if (!decks.length || view === "home") placeImport(true);
    previousCount = decks.length;
    $("close-import").hidden = !decks.length;
    document.body.classList.toggle("first-deck", !decks.length && opening);
    if (opening || ready) {
      document.body.classList.remove("is-booting");
      document.body.classList.add("is-started");
      TableSketch.end();
    }
    // Before the session is restored the list is always empty, and the page
    // stays as it was drawn from what the last visit knew.
    if (!empty || ready) {
      for (const count of document.querySelectorAll("[data-table-count]"))
        count.textContent =
          decks.length + Math.max(opening ? 1 : 0, Loads.waiting(decks.map((d) => d.id))) || "";
      document.body.classList.toggle("no-decks", empty);
      $("share-session").hidden = empty;
      $("export-session").disabled = $("reset-session").disabled = empty;
      root.classList.toggle("has-decks", !empty);
      // The block and the cards take turns, each seen from its top.
      if (root.classList.contains("has-import") !== hasImport()) {
        root.classList.toggle("has-import", hasImport());
        review.scrollTop = 0;
        scrollTo(0, 0);
      }
      try {
        // The other pages of the site show the same number beside Table.
        if (decks.length)
          localStorage.setItem("proxy-mat-has-decks", String(decks.length));
        else localStorage.removeItem("proxy-mat-has-decks");
      } catch {}
    }
    $("share-session").disabled =
      busy ||
      !decks.some(
        (d) => d.selected && (d.cards.length || d.deferredEntries?.length),
      );
    const doubleFaced = C.printableCards(decks, settings).some(
      (x) => x.card.faces.length > 1,
    );
    document.querySelector(".dfc-print-option").hidden = !doubleFaced;
    $("sheet-breakdown").hidden = !selected.length && !opening;
    renderPapers(decks, settings);
    renderSheets(decks, settings);
    renderStacks(decks);
    if (ready) renderBeside(decks, settings);
    if (finished && finished !== printSignature(decks, settings)) {
      finished = null;
      showResult("");
    }
    window.WorkbenchUI?.render(decks, activeId, busy);
    window.SheetsUI?.render(decks, activeId);
    window.ReadyUI?.render();
    $("bar-download").disabled = $("preview-pdf").disabled =
      $("generate-btn").disabled;
    renderBarNote();
    if (ready) keepSoon(decks, activeId, doubleFaced);
  }

  // What the table looks like, for the next time it opens. Nothing of what is on it is
  // kept, only how much and where.
  let keeping = 0;
  function keepSoon(decks, activeId, twoFaced) {
    clearTimeout(keeping);
    keeping = setTimeout(() => {
      const active = decks.find((d) => d.id === activeId) || decks[0];
      if (!active) return TableSketch.keep(null);
      const settings = SessionUI.options(),
        papersNow = C.printCostComparison(decks, settings, {}),
        rows = $("session-decks").children;
      TableSketch.keep({
        paper: settings.paper,
        a4: papersNow.a4.sheets,
        a3: papersNow.a3.sheets,
        twoFaced,
        decks: decks.map((deck, i) => {
          const waiting = deck.deferredEntries || [],
            total = C.copyCounts([{ ...deck, cards: [...deck.cards, ...waiting] }]).total,
            name = rows[i]?.querySelector(".deck-title"),
            lines = name?.offsetHeight / parseFloat(name && getComputedStyle(name).lineHeight);
          return {
            n: [total, C.copyCounts([deck], settings).total],
            lines: Math.round(lines) || 0,
            active: deck === active,
            off: deck.selected === false,
          };
        }),
        ...WorkbenchUI.outline(active),
        sheets: window.SheetsUI?.outline(decks),
      });
    }, 600);
  }

  /* ---- The PDF ---- */

  let finished = null, // what the last PDF held, while its message is shown
    making = null; // what the PDF being made holds: the decks at the click
  const printSignature = (decks, settings) =>
    JSON.stringify([
      settings,
      C.printableCards(decks, settings).map(({ card, deckId }) => [
        deckId,
        card.qty,
        // A sharper scan of the same card is no change to the deck.
        card.scanSwap?.from || card.prints?.[card.printIndex]?.id || card.name,
        card.backPrint?.id,
      ]),
    ]);
  // The bar of small screens repeats what the closed panel would say.
  function renderBarNote() {
    const note = $("bar-note"),
      blocked = $("print-blocked-note"),
      result = $("pdf-result");
    const text = blocked.hidden
        ? result.firstChild?.textContent || ""
        : $("print-blocked-text").textContent,
      ways = !blocked.hidden || result.querySelector("button");
    note.textContent = ways ? "" : text;
    // The ways out are in the panel, and the text takes there.
    if (ways) {
      const way = node("button", text);
      way.type = "button";
      way.addEventListener("click", () => $("open-print-panel").click());
      note.append(way);
    }
    note.classList.toggle(
      "error-text",
      !blocked.hidden || result.classList.contains("error-text"),
    );
  }
  function showResult(text, isError = false) {
    const el = $("pdf-result");
    el.textContent = text;
    el.classList.toggle("error-text", isError);
    renderBarNote();
  }
  const meters = [
    ["pdf-progress", "pdf-progress-text", "pdf-progress-bar"],
    ["bar-progress", "bar-progress-text", "bar-progress-bar"],
  ].map((ids) => ids.map($));
  const cancels = [$("cancel-pdf"), $("bar-cancel")],
    starters = [$("generate-btn"), $("bar-download"), $("preview-pdf")];
  function showProgress({ sheet = 0, total = 0, phase = "sheets" } = {}) {
    const starting = !document.body.classList.contains("pdf-running"),
      text =
        phase === "prepare" || phase === "save"
          ? t("main.pdf." + phase)
          : t("main.pdf.sheets", { n: sheet, total }),
      done = phase === "save" ? 1 : total ? Math.max(0, sheet - 1) / total : 0;
    const from = starters.indexOf(document.activeElement);
    document.body.classList.add("pdf-running");
    for (const [box, label, bar] of meters) {
      box.hidden = false;
      label.textContent = text;
      bar.style.width = Math.round(done * 100) + "%";
      const track = bar.parentElement;
      track.setAttribute("role", "progressbar");
      track.setAttribute("aria-label", t("workspace.print"));
      track.setAttribute("aria-valuenow", Math.round(done * 100));
      track.setAttribute("aria-valuetext", text);
    }
    if (starting) {
      finished = null;
      making = printSignature(SessionUI.decks(), SessionUI.options());
      showResult("");
      if (from >= 0) cancels[from === 1 ? 1 : 0].focus();
    }
  }
  function endProgress(text, isError) {
    const from = cancels.indexOf(document.activeElement);
    document.body.classList.remove("pdf-running");
    for (const [box] of meters) box.hidden = true;
    showResult(text, isError);
    if (from >= 0) starters[from].focus();
  }
  document.addEventListener("pdfprogress", (e) => showProgress(e.detail || {}));
  document.addEventListener("pdfdone", () => {
    const now = printSignature(SessionUI.decks(), SessionUI.options());
    endProgress(t(making === now ? "main.pdf.done" : "main.pdf.doneBefore"));
    finished = now;
  });
  document.addEventListener("pdferror", ({ detail = {} }) => {
    const text = t("main.pdf.failed", { msg: detail.message || "" }),
      again = () => PdfJob.running || PdfJob.start(detail),
      { card } = detail,
      deck = card && SessionUI.decks().find((d) => d.cards.includes(card));
    endProgress(text, true);
    tellWith($("pdf-result"), text, [
      ["main.tryAgain", again],
      ...(deck
        ? [
            [
              "main.otherEdition",
              () => {
                if (deck !== SessionUI.activeDeck())
                  SessionUI.switchDeck(deck.id);
                printPanel(false);
                window.CardDetail?.open(card);
              },
            ],
            [
              "main.without.one",
              () => {
                card.printExcluded = true;
                SessionUI.changed();
                again();
              },
            ],
          ]
        : []),
    ]);
  });
  document.addEventListener("pdfcancel", () => {
    const text = t("main.pdf.cancelled");
    endProgress(text);
    setTimeout(() => {
      if ($("pdf-result").textContent === text) showResult("");
    }, 4000);
  });
  // Without Scryfall only what has all its pictures here can be printed. Known before the
  // button is touched, and only looked for while it matters and what is printed changes.
  let lookedFor = "";
  async function lookForPictures() {
    const isOut = Limits.isOut("scans"),
      urls = isOut
        ? C.printableCards(SessionUI.decks(), SessionUI.options()).flatMap(({ card }) => card.faces || [])
        : [],
      now = Reconnect.out + urls.join();
    if (now === lookedFor) return;
    lookedFor = now;
    const lacks = isOut && !(await KeptPictures.areHere(new Set(urls)));
    if (now !== lookedFor) return;
    for (const button of [...starters, $("changed-download")]) button.dataset.needs = lacks ? "scans" : "";
  }
  document.addEventListener("connectionchange", lookForPictures);
  if (Reconnect.out) queueMicrotask(() => SessionUI.ready.then(lookForPictures));
  function startPdf(preview) {
    if (!PdfJob.running) PdfJob.start({ preview });
  }
  $("generate-btn").addEventListener("click", () => startPdf(false));
  $("bar-download").addEventListener("click", () => startPdf(false));
  $("preview-pdf").addEventListener("click", () => startPdf(true));
  for (const button of cancels)
    button.addEventListener("click", () => window.PdfJob?.cancel());

  /* ---- The panel as a drawer on small screens ---- */

  const panel = $("print-panel"),
    narrow = matchMedia("(max-width: 1000px)"),
    backdrop = node("div", null, "print-backdrop"),
    behind = () => [
      document.querySelector(".app-header"),
      document.querySelector(".deck-sidebar"),
      document.querySelector(".review-workspace"),
      document.querySelector(".print-bar"),
    ];
  backdrop.hidden = true;
  document.querySelector(".workspace").append(backdrop);
  // The back button of a phone closes it, as it closes a dialog.
  let closer = null;
  const drawerStep = { close: () => printPanel(false) };
  function printPanel(open) {
    if (panel.classList.contains("is-open") === open) return;
    closer?.destroy();
    closer = null;
    if (open && window.CloseWatcher)
      try {
        closer = new CloseWatcher();
        closer.onclose = () => printPanel(false);
      } catch {}
    if (open) window.BackStep?.opened(drawerStep);
    else window.BackStep?.closed(drawerStep);
    panel.classList.toggle("is-open", open);
    backdrop.hidden = !open;
    for (const el of behind()) el.inert = open;
    $("open-print-panel").setAttribute("aria-expanded", String(open));
    if (open) $("close-print-panel").focus();
    else if (narrow.matches) $("open-print-panel").focus();
  }
  $("open-print-panel").addEventListener("click", () =>
    narrow.matches ? printPanel(true) : sidePanel(true),
  );
  $("close-print-panel").addEventListener("click", () =>
    narrow.matches ? printPanel(false) : sidePanel(false),
  );

  /* ---- And put away on wide ones ---- */

  const bar = document.querySelector(".print-bar"),
    page = document.documentElement,
    tiles = "#deck-section :is(.card-tile, .pdf-sheet, .card-row)",
    GLIDE = { duration: 280, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" };
  // On the mat the bar is part of the mat; put away, it is a slip of paper.
  const asSlip = () =>
    bar.classList.toggle(
      "paper",
      !narrow.matches && page.dataset.panel === "closed",
    );
  function sidePanel(open) {
    if ((page.dataset.panel !== "closed") === open) return;
    for (const running of panel.getAnimations()) running.cancel();
    panel.removeAttribute("style");
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches,
      edge = document
        .querySelector("#deck-section .deck-bar")
        .getBoundingClientRect().bottom,
      before = new Map();
    for (const el of document.querySelectorAll(tiles)) {
      const r = el.getBoundingClientRect();
      if (r.width) before.set(el, r);
    }
    const seen = [...before].find(([, r]) => r.bottom > edge + 8),
      place = panel.getBoundingClientRect();
    if (open) delete page.dataset.panel;
    else page.dataset.panel = "closed";
    try {
      if (open) localStorage.removeItem("proxy-mat-panel");
      else localStorage.setItem("proxy-mat-panel", "closed");
    } catch {}
    asSlip();
    // The card at the top of the view stays in it.
    if (seen && pane.scrollTop > 0)
      pane.scrollTop += seen[0].getBoundingClientRect().top - seen[1].top;
    $(open ? "close-print-panel" : "open-print-panel").focus({
      preventScroll: true,
    });
    if (still) {
      (open ? panel : bar).animate({ opacity: [0, 1] }, 160);
      return;
    }
    // Cards slide on the mat to their new places, those in view and no more.
    const inView = (r) => r.bottom > 0 && r.top < innerHeight;
    for (const [el, was] of before) {
      const now = el.getBoundingClientRect(),
        x = was.left - now.left,
        y = was.top - now.top;
      if ((x || y) && (inView(was) || inView(now)))
        el.animate({ transform: [`translate(${x}px, ${y}px)`, "none"] }, GLIDE);
    }
    if (open) {
      const by = innerWidth - panel.getBoundingClientRect().left;
      panel.animate({ transform: [`translateX(${by}px)`, "none"] }, GLIDE);
    } else {
      Object.assign(panel.style, {
        display: "flex",
        position: "fixed",
        left: place.left + "px",
        top: place.top + "px",
        width: place.width + "px",
        height: place.height + "px",
        margin: 0,
        maxHeight: "none",
      });
      const leaving = panel.animate(
        { transform: ["none", `translateX(${innerWidth - place.left}px)`] },
        { duration: 220, easing: "ease-in" },
      );
      leaving.onfinish = leaving.oncancel = () =>
        panel.removeAttribute("style");
      bar.animate(
        { transform: [`translateY(${bar.offsetHeight + 40}px)`, "none"] },
        { ...GLIDE, delay: 120, fill: "backwards" },
      );
    }
  }
  asSlip();
  narrow.addEventListener("change", asSlip);
  backdrop.addEventListener("click", () => printPanel(false));
  narrow.addEventListener("change", () => printPanel(false));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") printPanel(false);
  });

  /* ---- Paper and price controls ---- */

  for (const paper of papers)
    choices[paper].radio.addEventListener("change", () => {
      $("print-paper").value = paper;
      $("print-paper").dispatchEvent(new Event("change", { bubbles: true }));
    });
  try {
    const stored = JSON.parse(localStorage.getItem(priceKey) || "{}");
    for (const paper of ["a4", "a3"])
      if (
        typeof stored[paper] === "number" &&
        Number.isFinite(stored[paper]) &&
        stored[paper] >= 0 &&
        stored[paper] <= 1000000
      )
        $("price-" + paper).value = stored[paper].toFixed(2);
  } catch {
    /* Browser storage may be unavailable. */
  }
  const refresh = () => {
    renderPapers(SessionUI.decks(), SessionUI.options());
    renderSheets(SessionUI.decks(), SessionUI.options());
  };
  for (const paper of ["a4", "a3"])
    $("price-" + paper).addEventListener("input", () => {
      try {
        localStorage.setItem(priceKey, JSON.stringify(prices()));
      } catch {
        /* Keep the calculator usable without storage. */
      }
      refresh();
    });
  $("sheet-breakdown").addEventListener("toggle", refresh);

  /* ---- Header menus ---- */

  // Menus open below their button and stay inside the window.
  function anchorMenu(menu, button, side = "right") {
    const place = () => {
      const r = button.getBoundingClientRect(),
        below = innerHeight - r.bottom > 300 || r.top < innerHeight / 2;
      // Still closed it has no size: it is laid out for a moment, against the right
      // edge, which is not the window's where the scrollbar has its own room.
      Object.assign(menu.style, { display: "block", left: "auto", right: 0 });
      const { width, right: edge } = menu.getBoundingClientRect();
      menu.style.display = "";
      Object.assign(menu.style, {
        left: side === "left" ? Math.max(12, Math.min(r.left, edge - width - 12)) + "px" : "auto",
        right:
          side === "left"
            ? "auto"
            : Math.max(12, Math.min(edge - r.right, edge - width - 12)) + "px",
        top: below ? r.bottom + 6 + "px" : "auto",
        bottom: below ? "auto" : innerHeight - r.top + 6 + "px",
        maxHeight: (below ? innerHeight - r.bottom : r.top) - 18 + "px",
      });
    };
    menu.addEventListener("beforetoggle", (e) => {
      if (e.target !== menu) return;
      button.setAttribute("aria-expanded", String(e.newState === "open"));
      if (e.newState === "open") place();
    });
    // A phone that turns takes the button to another place.
    addEventListener("resize", () => {
      if (menu.matches(":popover-open")) place();
    });
    menu.addEventListener("click", (e) => {
      if (e.target.closest("button") && menu.matches(":popover-open"))
        menu.hidePopover();
    });
  }
  const sessionMenu = $("session-tools-menu");
  anchorMenu(sessionMenu, $("open-session-menu"));
  anchorMenu($("account-menu"), $("account-open"));
  anchorMenu($("sign-in"), document.querySelector('[data-account="enter"]'));
  const forwards = [...sessionMenu.querySelectorAll("[data-forward]")];
  sessionMenu.addEventListener("beforetoggle", () => {
    for (const button of forwards) {
      const target = $(button.dataset.forward);
      button.hidden = target.hidden;
      button.disabled = target.disabled;
    }
  });
  for (const button of forwards)
    button.addEventListener("click", () =>
      // After the menu is gone, so closing it does not take the panel along.
      setTimeout(() => $(button.dataset.forward).click()),
    );
  $("open-help").addEventListener("click", () => $("help-dialog").showModal());
  const language = $("ui-language");
  language.append(...UI_LANGS.map((l) => new Option(l.name, l.code)));
  const showLanguage = () => {
    language.value = uiLang;
    $("ui-language-code").textContent = uiLang.toUpperCase();
  };
  showLanguage();
  language.addEventListener("change", async () => {
    if (!pageLang) return setUiLang(language.value);
    await openLanguage(
      language.value,
      language.value === "en" ? "/" : "/" + language.value,
    );
  });
  // The decks go to the disk before the page changes, and the table stays the table.
  async function openLanguage(code, address) {
    try {
      localStorage.setItem(UI_LANG_KEY, code);
    } catch {}
    await SessionUI.flushLibrary();
    await SessionUI.flush().catch(() => {});
    location.href = address + (view === "table" ? "#table" : "");
  }
  for (const link of document.querySelectorAll(".site-footer a[hreflang]"))
    link.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      openLanguage(link.hreflang, link.getAttribute("href"));
    });
  document.addEventListener("uilangchange", () => {
    showLanguage();
    if (!document.body.classList.contains("pdf-running")) showResult("");
  });
  function openLibrary() {
    if (!$("library-panel").matches(":popover-open"))
      $("library-panel").showPopover();
  }
  $("open-import").addEventListener("click", openImport);
  $("close-import").addEventListener("click", closeImport);

  // Saving works on its own; the line only shows up when it stopped working.
  const saveState = $("save-state");
  new MutationObserver(() => {
    if (saveState.querySelector(".error-actions")) return;
    const backup = ["session.export", () => $("export-session").click()],
      library = ["workspace.library", openLibrary],
      solve = {
        "session.storageFail": [backup, library],
        "imp.quota": [library, backup],
        "session.storageBlocked": [],
        "session.restoreFail": [
          ["main.tryAgain", () => location.reload()],
          library,
        ],
      },
      key = Object.keys(solve).find((k) => t(k) === saveState.textContent);
    saveState.hidden = !key;
    if (key) tellWith(saveState, saveState.textContent, solve[key]);
  }).observe(saveState, { childList: true });

  const api = {
    render,
    sourceBoards,
    openLibrary,
    openImport,
    closeImport,
    showSaved,
    anchorMenu,
  };
  markView();
  queueMicrotask(() => SessionUI.refresh());
  return api;
})();
