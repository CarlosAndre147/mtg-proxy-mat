window.WorkspaceUI = (() => {
  let previousCount = null,
    generatedSignature = null;
  const node = (tag, text) => {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    return el;
  };
  const openImport = () => {
    $("controls").hidden = false;
    $("open-import").hidden = true;
    $("workspace-empty").hidden = true;
    $("deck-url").focus();
    $("controls").scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  function sourceBoards(boards) {
    const summary = $("source-board-summary");
    summary.hidden = !boards;
    $("source-board-details").hidden = !boards?.sideboard;
    $("source-board-title").textContent = t("workspace.showSideboard", {
      n: boards?.sideboardCount || 0,
    });
    $("source-board-list").replaceChildren(
      ...(boards?.sideboardEntries || []).map((e) =>
        node("li", `${e.qty} × ${e.name}`),
      ),
    );

    if (boards)
      summary.textContent = boards.sideboard
        ? t("workspace.sourceSideboard", { n: boards.sideboardCount || 0 })
        : t("workspace.noSideboard");
  }
  function render(decks, activeId, busy) {
    const active = decks.find((d) => d.id === activeId),
      settings = SessionUI.options(),
      summary = ProxyCore.printingSummary(decks, settings);
    if (previousCount != null && decks.length > previousCount)
      $("controls").hidden = true;
    if (!decks.length) $("controls").hidden = false;
    previousCount = decks.length;
    $("open-import").hidden = !$("controls").hidden;
    $("close-import").hidden = !decks.length;
    $("workspace-empty").hidden = !!decks.length || !$("controls").hidden;
    const selected = decks.filter((d) => d.selected !== false);
    const eligible = ProxyCore.printableCards(decks, {
      ...settings,
      tokens: true,
    });
    const hasDfc = eligible.some((x) => x.card.faces.length > 1),
      hasTokens = selected.some((d) =>
        d.cards.some((c) => c.section === "tokens"),
      );
    $("print-dfc").hidden = !hasDfc || $("print-backs").checked;
    document.querySelector('label[for="print-dfc"]').hidden =
      $("print-dfc").hidden;
    $("print-tokens").closest("label").hidden = !hasTokens;
    $("share-session").hidden = !decks.length;
    if (active) {
      const p = active.precon;
      $("precon-panel").hidden = !!p && !p.error && !p.candidates?.length;
      $("check-precon").hidden = !!p && !p.error;
      $("undo-versions").hidden = !active.undo;
    }
    $("share-session").disabled =
      busy ||
      !decks.some(
        (d) => d.selected && (d.cards.length || d.deferredEntries?.length),
      );
    $("session-summary").replaceChildren();
    if (!summary.sheets)
      $("session-summary").append(node("span", t("workspace.noSelection")));
    else {
      $("session-summary").append(
        node(
          "strong",
          t("workspace.totalSheets", {
            n: summary.sheets,
            paper: settings.paper.toUpperCase(),
          }),
        ),
        node(
          "span",
          t("workspace.slots", {
            cards: summary.decks.reduce((n, d) => n + d.cards, 0),
            slots: summary.decks.reduce((n, d) => n + d.slots, 0),
          }),
        ),
      );
      if (summary.pages !== summary.sheets)
        $("session-summary").append(
          node("span", t("workspace.totalPages", { n: summary.pages })),
        );
    }
    const wrap = $("sheet-summary");
    wrap.replaceChildren();
    if (summary.decks.length) {
      const table = node("table");
      const thead = node("thead"),
        head = node("tr");
      for (const key of [
        "workspace.deck",
        "workspace.cards",
        "workspace.alone",
      ])
        head.append(node("th", t(key)));
      thead.append(head);
      table.append(thead);
      const body = node("tbody");
      for (const d of summary.decks) {
        const row = node("tr"),
          name = node("td", d.title),
          cards = node("td", d.cards),
          sheets = node("td", d.standaloneSheets);
        const detail = node(
          "small",
          `${new Intl.NumberFormat(uiLangEntry(uiLang).tag, { maximumFractionDigits: 2 }).format(d.equivalentSheets)} ${t("workspace.combined").toLowerCase()}`,
        );
        detail.title = t("workspace.pageRange", {
          first: d.pageRange[0],
          last: d.pageRange[1],
        });
        sheets.append(detail);
        row.append(name, cards, sheets);
        body.append(row);
      }
      table.append(body);
      wrap.append(table);
    }
    $("sheet-breakdown").hidden = !summary.decks.length;
    if (active) {
      const board = ProxyCore.boardSummary(
        active.originalEntries || [],
        [...active.cards, ...(active.deferredEntries || [])],
        active.failedEntries || [],
      );
      $("board-summary").textContent = board.found
        ? t("workspace.sideboardResult", board)
        : t("workspace.noSideboard");
      const deferred = active.deferredEntries || [];
      $("deferred-notice").hidden = !deferred.length;
      $("deferred-text").textContent = t("workspace.deferred", {
        n: deferred.reduce((n, e) => n + e.qty, 0),
      });
      const required = deferred.some(
        (e) =>
          !e.card ||
          settings.lands === "all" ||
          (settings.lands === "no-basic" && !ProxyCore.isLand(e.card, true)),
      );
      $("load-remaining").hidden = !required;
      $("load-remaining").disabled = busy;
    }
    const tokens = selected.reduce(
      (n, d) =>
        n +
        d.cards
          .filter((c) => c.section === "tokens")
          .reduce((q, c) => q + c.qty, 0),
      0,
    );
    const pt = document.documentElement.lang.startsWith("pt");
    $("token-summary").textContent = tokens
      ? pt
        ? `${tokens} ${tokens === 1 ? "ficha carregada" : "fichas carregadas"} · ${settings.tokens ? "incluídas no PDF" : "fora do PDF"}`
        : `${tokens} loaded ${tokens === 1 ? "token" : "tokens"} · ${settings.tokens ? "included in PDF" : "excluded from PDF"}`
      : "";
    $("token-summary").hidden = !tokens;
    const signature = JSON.stringify(summary);
    if (generatedSignature && signature !== generatedSignature)
      $("pdf-result").textContent = t("workspace.changedSincePdf");
  }
  function pdfGenerated(summary) {
    generatedSignature = JSON.stringify(summary);
    $("pdf-result").textContent = t("workspace.generated", {
      n: summary.sheets,
      pages: summary.pages,
    });
    $("sheet-breakdown").open = true;
  }
  function openLibrary() {
    if (!$("library-panel").matches(":popover-open"))
      $("library-panel").showPopover();
  }
  $("open-import").addEventListener("click", openImport);
  $("close-import").addEventListener("click", () => {
    $("controls").hidden = true;
    $("open-import").hidden = false;
  });
  $("toggle-versions").addEventListener("click", () => {
    const panel = $("version-tools");
    panel.hidden = !panel.hidden;
    $("toggle-versions").setAttribute("aria-expanded", String(!panel.hidden));
  });
  $("session-tools-menu").addEventListener("click", (e) => {
    if (
      e.target.closest("button") &&
      $("session-tools-menu").matches(":popover-open")
    )
      $("session-tools-menu").hidePopover();
  });
  $("session-tools-menu").addEventListener("beforetoggle", (e) => {
    if (e.newState === "open") {
      const r = document
        .querySelector('[popovertarget="session-tools-menu"]')
        .getBoundingClientRect();
      $("session-tools-menu").style.left =
        Math.min(r.left, innerWidth - 250) + "px";
      $("session-tools-menu").style.top = r.bottom + 8 + "px";
    }
  });
  $("library-panel").addEventListener("beforetoggle", (e) => {
    if (e.newState === "open") {
      $("library-panel").style.top = "70px";
      $("library-panel").style.left =
        Math.max(12, innerWidth - Math.min(600, innerWidth - 24) - 24) + "px";
    }
  });
  const api = { render, sourceBoards, pdfGenerated, openLibrary, openImport };
  queueMicrotask(() => SessionUI.refresh());
  return api;
})();
