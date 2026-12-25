window.WorkspaceUI = (() => {
  let previousCount = null,
    generatedSignature = null;
  const node = (tag, text, className = "") => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    return el;
  };
  const openImport = () => {
    $("controls").hidden = false;
    $("open-import").hidden = true;
    $("workspace-empty").hidden = true;
    $("import-field").focus();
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
  const priceKey = "proxy-table.print-prices.v1";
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
  function categoryTable(categories, caption) {
    const table = node("table");
    table.className = "composition-table";
    if (caption) table.append(node("caption", caption));
    const head = node("thead"),
      row = node("tr");
    for (const text of [
      t("workspace.cards"),
      t("workspace.inPdf"),
      t("workspace.outsidePdf"),
    ]) {
      const th = node("th", text);
      th.scope = "col";
      row.append(th);
    }
    head.append(row);
    table.append(head);
    const body = node("tbody");
    for (const c of categories) {
      const tr = node("tr"),
        title = node("th", t("workspace.category." + c.key));
      title.scope = "row";
      const included = node("td", c.included),
        excluded = node("td", c.excluded);
      if (!c.included) included.className = "zero-count";
      if (!c.excluded) excluded.className = "zero-count";
      tr.append(title, included, excluded);
      body.append(tr);
    }
    table.append(body);
    return table;
  }
  function renderCosts(decks, settings) {
    const comparison = ProxyCore.printCostComparison(decks, settings, prices());
    const money = (cents) =>
      new Intl.NumberFormat(uiLangEntry(uiLang).tag, {
        style: "currency",
        currency: "BRL",
      }).format(cents / 100);
    const wrap = $("cost-comparison");
    wrap.replaceChildren();
    if (comparison.a4.sheets) {
      const list = node("dl");
      list.className = "cost-totals";
      for (const paper of ["a4", "a3"]) {
        const item = node("div"),
          value = comparison[paper];
        if (comparison.best === paper) item.className = "best-cost";
        item.append(
          node(
            "dt",
            paper.toUpperCase() +
              " · " +
              t("workspace.costSheets", { n: value.sheets }),
          ),
          node("dd", value.totalCents == null ? "—" : money(value.totalCents)),
        );
        list.append(item);
      }
      wrap.append(list);
    }
    const jobs = $("cost-per-deck");
    jobs.replaceChildren();
    const selected = decks.filter((d) => d.selected !== false);
    function costJob(group, title) {
      const cost = ProxyCore.printCostComparison(group, settings, prices()),
        job = node("div");
      job.className = "cost-deck-job";
      job.append(node("h4", title));
      const quantities = node(
        "p",
        WorkbenchUI.countLabel(ProxyCore.copyCounts(group, settings)),
      );
      quantities.className = "field-hint";
      job.append(quantities);
      const list = node("dl");
      list.className = "cost-totals";
      for (const paper of ["a4", "a3"]) {
        const line = node("div");
        if (cost.best === paper) line.className = "best-cost";
        line.append(
          node(
            "dt",
            `${paper.toUpperCase()} · ${t("workspace.costSheets", { n: cost[paper].sheets })}`,
          ),
          node(
            "dd",
            cost[paper].totalCents == null
              ? "—"
              : money(cost[paper].totalCents),
          ),
        );
        list.append(line);
      }
      job.append(list);
      jobs.append(job);
    }
    if (selected.length) {
      const regular = selected.filter((d) => !d.isCustom),
        individual = selected.filter((d) => d.isCustom);
      if (regular.length) {
        jobs.append(node("h3", t("workbench.costByDeck")));
        for (const d of regular) costJob([d], d.title);
      }
      if (individual.length) costJob(individual, t("workbench.individualCost"));
      const title = node("h3", t("workbench.combinedCost"));
      title.className = "cost-job-title";
      wrap.prepend(title);
    }
    const best = comparison.best;
    $("cost-recommendation").textContent = !comparison.a4.sheets
      ? t("workspace.costEmpty")
      : !best
        ? t("workspace.costMissing")
        : best === "tie"
          ? t("workspace.costTie")
          : t("workspace.costBest", {
              paper: best.toUpperCase(),
              amount: money(comparison.savingsCents),
            });
    const button = $("use-cheaper-paper");
    button.hidden = !best || best === "tie" || settings.paper === best;
    button.dataset.paper = best || "";
    button.textContent = t("workspace.usePaper", {
      paper: best?.toUpperCase() || "",
    });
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
    $("print-dfc").hidden = !hasDfc;
    document.querySelector('label[for="print-dfc"]').hidden =
      $("print-dfc").hidden;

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
          window.WorkbenchUI?.countLabel(summary.counts) ||
            t("workspace.slots", {
              cards: summary.counts.total,
              slots: summary.decks.reduce((n, d) => n + d.slots, 0),
            }),
        ),
      );
      const printedFaces = summary.decks.reduce((n, deck) => n + deck.slots, 0);
      const extraFaces = Math.max(0, printedFaces - summary.counts.total);
      $("session-summary").append(
        node(
          "span",
          t(hasDfc ? "workspace.dfcFaceCount" : "workspace.faceCount", {
            n: printedFaces,
            backs: extraFaces,
          }),
          "print-face-count",
        ),
      );
      if (summary.pages !== summary.sheets)
        $("session-summary").append(
          node("span", t("workspace.totalPages", { n: summary.pages })),
        );
    }
    $("print-composition").replaceChildren(
      ...(summary.categories.length
        ? [categoryTable(summary.categories, t("workspace.composition"))]
        : []),
    );
    const wrap = $("sheet-summary");
    wrap.replaceChildren();
    for (const d of summary.decks) {
      const section = node("details");
      section.className = "deck-print-breakdown";
      const heading = node("summary"),
        title = node("span", d.title);
      title.className = "breakdown-title";
      const sheets = node(
        "span",
        t("workspace.costSheets", { n: d.standaloneSheets }),
      );
      sheets.className = "breakdown-sheets";
      heading.append(title, sheets);
      section.append(heading);
      const use = node(
        "p",
        (window.WorkbenchUI?.countLabel(d.counts) || d.cards) +
          " · " +
          t("workspace.costSheets", { n: d.standaloneSheets }),
      );
      section.append(use);
      if (d.slots)
        section.append(
          node(
            "p",
            t("workspace.pageRange", {
              first: d.pageRange[0],
              last: d.pageRange[1],
            }),
          ),
        );
      section.append(categoryTable(d.categories));
      wrap.append(section);
    }
    renderCosts(decks, settings);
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
          ProxyCore.effectivePrintOptions(active, settings).lands === "all" ||
          (ProxyCore.effectivePrintOptions(active, settings).lands ===
            "no-basic" &&
            !ProxyCore.isLand(e.card, true)),
      );
      $("load-remaining").hidden = !required;
      $("load-remaining").disabled = busy;
    }
    window.WorkbenchUI?.render(decks, activeId, busy, summary);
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
  // The help card floats over the workspace; a click elsewhere or Escape
  // closes it like any other popup.
  const footerHelp = document.querySelector(".footer-disclosure");
  document.addEventListener("click", (e) => {
    if (footerHelp?.open && !footerHelp.contains(e.target))
      footerHelp.open = false;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && footerHelp?.open) {
      footerHelp.open = false;
      footerHelp.querySelector("summary").focus();
    }
  });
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
  for (const paper of ["a4", "a3"])
    $("price-" + paper).addEventListener("input", () => {
      try {
        localStorage.setItem(priceKey, JSON.stringify(prices()));
      } catch {
        /* Keep the calculator usable without storage. */
      }
      renderCosts(SessionUI.decks(), SessionUI.options());
    });
  $("use-cheaper-paper").addEventListener("click", () => {
    $("print-paper").value = $("use-cheaper-paper").dataset.paper;
    $("print-paper").dispatchEvent(new Event("change", { bubbles: true }));
  });
  const api = { render, sourceBoards, pdfGenerated, openLibrary, openImport };
  queueMicrotask(() => SessionUI.refresh());
  return api;
})();
