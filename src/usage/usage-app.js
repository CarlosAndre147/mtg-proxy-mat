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
      return SITES[hostname.split(".").slice(-2).join(".")] || "outro";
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
  document.addEventListener("deckimport", ({ detail }) => {
    const { decks, source, shared } = detail;
    for (const deck of decks) {
      if (source?.precon) opened.set(deck.id, source.precon);
      U.add("importou", {
        de:
          shared !== undefined
            ? shared
              ? "link"
              : "arquivo"
            : source?.precon
              ? "precon"
              : site(deck.source) || "lista",
        precon: preconOf(deck),
        cartas: copies(deck.cards) + copies(deck.deferredEntries),
      });
    }
  });
  const REASONS = {
    not_found: "naoachei",
    source_unavailable: "fora",
    rate_limited: "limite",
    offline: "semrede",
    empty: "vazio",
    url: "endereco",
    id: "endereco",
    moxfield: "moxfield",
  };
  function reason({ code, message = "" }) {
    if (REASONS[code]) return REASONS[code];
    if (message === t("err.parse")) return "ilegivel";
    if (message === t("status.nocard")) return "vazio";
    if (message === t("imp.linkGone")) return "naoachei";
    if (message === t("imp.linkDown")) return "fora";
    return /failed to fetch|networkerror|load failed/i.test(message)
      ? "semrede"
      : "outro";
  }
  document.addEventListener("deckimportfail", ({ detail }) => {
    const { error, source, shared } = detail;
    U.add("falhou", {
      de: shared
        ? "link"
        : source?.precon
          ? "precon"
          : site(source?.source || $("deck-url").value.trim()) || "lista",
      por: reason(error || {}),
    });
  });
  // A Moxfield link never opens: the page asks for the exported list instead.
  $("import-field").addEventListener("input", (e) => {
    if (/moxfield\.com\/decks\//i.test(e.target.value))
      U.addOnce("falhou", { de: "moxfield", por: "moxfield" });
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
        U.addOnce("busca", { onde: "inicio" });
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
    const from = site(deck.source);
    return {
      precon: preconOf(deck),
      de: deck.isCustom
        ? "avulsa"
        : preconOf(deck)
          ? "precon"
          : deck.ownCopy
            ? "link"
            : from || "lista",
      cartas: copies(own),
      cores: [..."WUBRG"].filter((c) => identity.has(c)).join(""),
      custo: spells ? Math.min(20, Math.round((mana / spells) * 100) / 100) : 0,
      comandante: bosses.length > 0,
      tipos: types,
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
  document.addEventListener("pdfdone", ({ detail }) => {
    if (!job) return;
    // Of what is on the sheets, which may be only the cards that changed.
    const decks = detail.summary.decks.filter((d) => d.cards);
    const { settings } = job,
      whole = !detail.preview && detail.only !== "changed";
    U.add("pdf", {
      previa: !!detail.preview,
      so: detail.only === "changed" ? "mudou" : "tudo",
      papel: settings.paper,
      tamanho: settings.size,
      linhas: settings.cutLines,
      fichas: settings.tokens,
      terrenos: settings.lands,
      dupla: job.doubleFaced ? settings.dfc : "nenhuma",
      folhas: detail.sheets,
      decks: decks.length,
      cartas: decks.reduce((n, d) => n + d.cards, 0),
      nitidas: job.sharper,
      demorou: Math.round(performance.now() - job.at),
      desde: Math.min(86400, Math.round(performance.now() / 1000)),
    });
    if (whole) {
      for (const deck of job.outlines) if (deck.cartas) U.add("deck", deck);
      for (const id of job.ids) counted.add(id);
      if (job.rows.length) U.cards(job.rows);
    }
    job = null;
  });
  const WHY = {
    "pdf.network": "rede",
    "workbench.resolvePending": "pendente",
    "workbench.popupBlocked": "janela",
  };
  document.addEventListener("pdferror", ({ detail }) => {
    const key = Object.keys(WHY).find((k) => t(k) === detail?.message);
    U.add("pdffim", { como: "falhou", em: WHY[key] || "outro" });
    job = null;
  });
  document.addEventListener("pdfcancel", () => {
    if (job) U.add("pdffim", { como: "cancelou", em: job.phase });
    job = null;
  });
  document.addEventListener("usageleave", () => {
    if (job) U.add("pdffim", { como: "saiu", em: job.phase });
    job = null;
  });

  /* ---- Tools ---- */

  // Each one counts once while the page is open.
  const TOOLS = [
    ["#open-library", "biblioteca"],
    ["#share-session, #menu-share", "compartilhar"],
    ["#copy-share", "link_copiado"],
    ["#native-share", "link_enviado"],
    ["#export-session", "copia_baixada"],
    ["#export-selected-decks", "arquivo_baixado"],
    ["#changed-download", "so_mudou"],
    ["#changed-ignore", "mudou_ignorado"],
    ["#print-panel:not(.is-open) #close-print-panel", "painel_fechado"],
    ["#test-sheet-link", "folha_teste"],
    ["#ready-again", "baixar_de_novo"],
    ['[data-deck-view="sheets"]', "folhas"],
    ['[data-deck-view="history"]', "historico"],
    ["#history-update, #history-paste button", "historico_atualizar"],
    ["#history-events [data-restore]", "historico_voltar"],
    ["#card-swap-undo, #card-scan button", "nitidez_desfeita"],
    ["#card-language button", "traducao"],
    ["#card-edit-text", "texto_editado"],
    ["#imp-custom", "carta_avulsa"],
    ["#add-submit", "carta_adicionada"],
    ["#card-remove", "carta_removida"],
    ["#apply-set", "troca_colecao"],
    [".imp-toast-action", "desfazer"],
    ["#open-help", "ajuda"],
    ["[data-sign-in]", "conta_entrar"],
    ["#account-leave", "conta_sair"],
    ["#account-delete-confirm", "conta_excluir"],
  ];
  document.addEventListener(
    "click",
    ({ target }) => {
      if (!target.closest) return;
      for (const [where, name] of TOOLS) if (target.closest(where)) U.tool(name);
      const edition = target.closest("#card-editions .thumb-item:not(.selected)");
      // A group only opens; an edition is a choice.
      if (edition && !edition.querySelector(".thumb-art-open"))
        U.tool("troca_edicao");
    },
    true,
  );
  $("price-a4").addEventListener("change", () => U.tool("preco"));
  $("price-a3").addEventListener("change", () => U.tool("preco"));
  new MutationObserver(() => {
    if ($("card-dialog").open) U.tool("carta_aberta");
  }).observe($("card-dialog"), { attributeFilter: ["open"] });
  const table = () => {
    if (document.documentElement.dataset.view === "table") U.addOnce("mesa");
  };
  new MutationObserver(table).observe(document.documentElement, {
    attributeFilter: ["data-view"],
  });
  table();
})();
