/* What the app tells usage.js: decks that came in, PDFs that came out and which
 * tools were used. It only listens to what the page already announces. Names,
 * addresses and texts of decks never leave here. */
(() => {
  const C = ProxyCore,
    U = Usage;
  const SITES = {
    "archidekt.com": "archidekt",
    "mtgtop8.com": "mtgtop8",
    "cubecobra.com": "cubecobra",
    "moxfield.com": "moxfield",
  };
  function site(address) {
    try {
      const { hostname } = new URL(address);
      return SITES[hostname.split(".").slice(-2).join(".")] || "other";
    } catch {
      return "";
    }
  }
  const copies = (list) => (list || []).reduce((n, c) => n + (c.qty || 0), 0);

  /* ---- Decks in ---- */

  // The precon each deck was opened from, while the page lasts. The list alone
  // may match more than one of them.
  const opened = new Map();
  const preconOf = (deck) => opened.get(deck.id) || deck.precon?.exact?.[0];
  // Where a deck that is here came from. One that was asked for only to be played has `ask`.
  U.origin = (deck, ask) => {
    const precon = ask?.fileName || preconOf(deck);
    return {
      precon,
      from: deck.isCustom
        ? "single"
        : precon
          ? "precon"
          : deck.ownCopy
            ? "link"
            : site(deck.source) || "list",
    };
  };
  document.addEventListener("deckimport", ({ detail }) => {
    const { decks, source, shared } = detail;
    for (const deck of decks) {
      if (source?.precon) opened.set(deck.id, source.precon);
      U.add("import", {
        from:
          shared !== undefined
            ? shared
              ? "link"
              : "file"
            : source?.precon
              ? "precon"
              : site(deck.source) || "list",
        precon: preconOf(deck),
        cards: copies(deck.cards) + copies(deck.deferredEntries),
      });
    }
  });
  const REASONS = {
    not_found: "not_found",
    source_unavailable: "unavailable",
    rate_limited: "rate_limited",
    offline: "offline",
    empty: "empty",
    url: "url",
    id: "url",
    moxfield: "moxfield",
  };
  function reason({ code, message = "" }) {
    if (REASONS[code]) return REASONS[code];
    if (message === t("err.parse")) return "unreadable";
    if (message === t("status.nocard")) return "empty";
    if (message === t("imp.linkGone")) return "not_found";
    if (message === t("imp.linkDown")) return "unavailable";
    return Reconnect.NO_ANSWER.test(message) ? "offline" : "other";
  }
  document.addEventListener("deckimportfail", ({ detail }) => {
    const { error, source, shared } = detail;
    U.add("import_failed", {
      from: shared
        ? "link"
        : source?.precon
          ? "precon"
          : site(source?.source || $("deck-url").value.trim()) || "list",
      reason: reason(error || {}),
    });
  });
  // A Moxfield link never opens: the page asks for the exported list instead.
  $("import-field").addEventListener("input", (e) => {
    if (/moxfield\.com\/decks\//i.test(e.target.value))
      U.addOnce("import_failed", { from: "moxfield", reason: "moxfield" });
  });
  // A name that no precon has, once the person stops typing it.
  let searching = 0;
  document.addEventListener("preconresults", () => {
    clearTimeout(searching);
    searching = setTimeout(() => {
      if (
        !PreconSearchUI.pending() &&
        $("precon-search-state").textContent === t("workbench.preconSearchEmpty")
      )
        U.addOnce("search", { where: "home" });
    }, 1500);
  });

  /* ---- PDFs out ---- */

  const TYPES = [
    "Creature",
    "Planeswalker",
    "Battle",
    "Artifact",
    "Enchantment",
    "Instant",
    "Sorcery",
    "Land",
  ];
  const typeOf = (card) => {
    const line = (card.type_line || card.card_faces?.[0]?.type_line || "").split("//")[0];
    return ["Land", ...TYPES].find((type) => line.includes(type));
  };
  // The outline of a deck: how many cards, which colors, which types.
  function outline(deck, printed) {
    const own = printed.filter((c) => c.section !== "tokens" && c.english),
      bosses = own.filter((c) => c.section === "commander"),
      identity = new Set(
        (bosses.length ? bosses : own).flatMap(
          (c) => c.english.color_identity || [],
        ),
      ),
      types = TYPES.map(() => 0);
    let spells = 0,
      mana = 0;
    for (const { english, qty } of own) {
      const type = typeOf(english);
      if (type) types[TYPES.indexOf(type)] += qty;
      if (type === "Land") continue;
      spells += qty;
      mana += (english.cmc || 0) * qty;
    }
    return {
      ...U.origin(deck),
      cards: copies(own),
      colors: [..."WUBRG"].filter((c) => identity.has(c)).join(""),
      cost: spells ? Math.min(20, Math.round((mana / spells) * 100) / 100) : 0,
      commander: bosses.length > 0,
      types,
    };
  }
  let job = null;
  // The decks that already counted here: printing one again is not another deck.
  const counted = new Set();
  function prepare() {
    const settings = SessionUI.options(),
      items = C.printableCards(SessionUI.decks(), settings),
      byDeck = new Map(),
      rows = new Map();
    for (const { card, deckId } of items) {
      if (!byDeck.has(deckId)) byDeck.set(deckId, []);
      byDeck.get(deckId).push(card);
    }
    const decks = SessionUI.decks().filter((d) => byDeck.has(d.id)),
      fresh = decks.filter((d) => !counted.has(d.id));
    for (const deck of fresh) {
      const seen = new Set(),
        led = new Set();
      for (const card of byDeck.get(deck.id)) {
        if (card.section === "tokens" || !card.english?.name) continue;
        const set = card.prints?.[card.printIndex]?.set || "",
          key = card.english.name + "|" + set,
          row = rows.get(key) || [card.english.name, set, 0, 0, 0];
        row[2] += card.qty;
        if (!seen.has(key)) row[3]++;
        if (card.section === "commander" && !led.has(key)) row[4]++;
        seen.add(key);
        if (card.section === "commander") led.add(key);
        rows.set(key, row);
      }
    }
    return {
      at: performance.now(),
      phase: "prepare",
      settings,
      sharper: items.filter((x) => x.card.scanSwap).length,
      doubleFaced: items.some((x) => x.card.faces.length > 1),
      ids: fresh.map((d) => d.id),
      outlines: fresh.map((d) => outline(d, byDeck.get(d.id))),
      // In the order of the alphabet, so it does not follow any list.
      rows: [...rows.values()].sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1)),
    };
  }
  document.addEventListener("pdfprogress", ({ detail }) => {
    if (detail.phase === "prepare") job = prepare();
    else if (job) job.phase = detail.phase;
  });
  // What is told of a PDF that is ready.
  function made(detail) {
    // Of what is on the sheets, which may be only the cards that changed.
    const decks = detail.summary.decks.filter((d) => d.cards);
    const { settings } = job,
      whole = !detail.preview && detail.only !== "changed";
    const events = [["pdf", {
      preview: !!detail.preview,
      scope: detail.only === "changed" ? "changed" : "all",
      paper: settings.paper,
      size: settings.size,
      lines: settings.cutLines,
      tokens: settings.tokens,
      lands: settings.lands,
      dfc: job.doubleFaced ? settings.dfc : "none",
      sheets: detail.sheets,
      decks: decks.length,
      cards: decks.reduce((n, d) => n + d.cards, 0),
      sharper: job.sharper,
      took: Math.round(performance.now() - job.at),
      since: Math.min(86400, Math.round(performance.now() / 1000)),
    }]];
    if (whole) for (const deck of job.outlines) if (deck.cards) events.push(["deck", deck]);
    return { events, cards: whole ? job.rows : [], ids: whole ? job.ids : [] };
  }
  document.addEventListener("pdfdone", ({ detail }) => {
    if (!job) return;
    const { events, cards, ids } = made(detail);
    for (const event of events) U.add(...event);
    for (const id of ids) counted.add(id);
    if (cards.length) U.cards(cards);
    job = null;
  });
  const WHY = {
    "pdf.network": "network",
    "workbench.resolvePending": "pending",
    "workbench.popupBlocked": "window",
  };
  document.addEventListener("pdferror", ({ detail }) => {
    const key = Object.keys(WHY).find((k) => t(k) === detail?.message);
    U.add("pdf_end", { how: "failed", at: WHY[key] || "other" });
    job = null;
  });
  document.addEventListener("pdfcancel", () => {
    if (job) U.add("pdf_end", { how: "cancel", at: job.phase });
    job = null;
  });
  document.addEventListener("usageleave", () => {
    const going = job && PdfJob.kept();
    // Finished by another page, which tells it then (loads-runner.js).
    if (going) {
      const { summary, load } = going;
      Loads.change(load.id, { usage: made({ summary, sheets: summary.sheets, only: load.only }) });
    } else if (job) U.add("pdf_end", { how: "left", at: job.phase });
    job = null;
  });

  /* ---- Tools ---- */

  // Each one counts once while the page is open.
  const TOOLS = [
    ["#open-library", "library"],
    ["#share-session, #menu-share", "share"],
    ["#copy-share", "link_copied"],
    ["#native-share", "link_sent"],
    ["#export-session", "copy_downloaded"],
    ["#export-selected-decks", "file_downloaded"],
    ["#changed-download", "changed_only"],
    ["#changed-ignore", "changed_ignored"],
    ["#print-panel:not(.is-open) #close-print-panel", "panel_closed"],
    ["[data-play-open]", "play"],
    ["#test-sheet-link", "test_sheet"],
    ["#ready-again", "download_again"],
    ['[data-deck-view="sheets"]', "sheets"],
    ['[data-deck-view="history"]', "history"],
    ["#history-update, #history-paste button", "history_update"],
    ["#history-events [data-restore]", "history_restore"],
    ["[data-undo-change]", "history_undo"],
    ["#card-swap-undo", "sharpness_undone"],
    ["#card-language button", "translation"],
    ["#card-edit-text", "text_edited"],
    ["#imp-custom", "single_card"],
    ["#add-submit", "card_added"],
    ["#card-remove", "card_removed"],
    ["#card-art", "art"],
    ["#art-save", "art_saved"],
    ["#card-lead", "commander_set"],
    ["#open-card-search", "card_search"],
    ["#pick-cards", "pick"],
    ["#pick-out", "pick_out"],
    ["#pick-only", "pick_only"],
    ["#translate-again", "translate_again"],
    ["#account-versions", "versions"],
    ["#check-precon", "precon_check"],
    ["#apply-set", "set_change"],
    [".imp-toast-action", "undo"],
    ["#open-help", "help"],
    ["[data-sign-in]", "sign_in"],
    ["#account-leave", "sign_out"],
    ["#account-delete-confirm", "account_delete"],
  ];
  document.addEventListener(
    "click",
    ({ target }) => {
      if (!target.closest) return;
      for (const [where, name] of TOOLS) if (target.closest(where)) U.tool(name);
      const edition = target.closest("#card-editions .thumb-item:not(.selected)");
      if (edition) U.tool("edition_swap");
    },
    true,
  );
  $("price-a4").addEventListener("change", () => U.tool("price"));
  $("price-a3").addEventListener("change", () => U.tool("price"));
  // How the cards of the table are laid out. The first choice of each list has no value.
  for (const [id, field] of [["table-view-by", "by"], ["table-view-sort", "sort"]])
    $(id).addEventListener("change", (e) => U.addOnce("view", { [field]: e.target.value || "deck" }));
  new MutationObserver(() => {
    if ($("card-dialog").open) U.tool("card_opened");
  }).observe($("card-dialog"), { attributeFilter: ["open"] });
  const table = () => {
    if (document.documentElement.dataset.view === "table") U.addOnce("table");
  };
  new MutationObserver(table).observe(document.documentElement, {
    attributeFilter: ["data-view"],
  });
  table();
})();
