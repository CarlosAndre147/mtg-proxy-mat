/* The frame around the deck: header menus, paper and price, the PDF buttons
 * and what follows from them. The deck itself is in workbench-ui.js. */
window.WorkspaceUI = (() => {
  const C = ProxyCore,
    papers = ["a4", "a3", "letter"];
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

  /* ---- Importing ---- */

  let previousCount = null;
  const openImport = () => {
    $("controls").hidden = false;
    $("workspace-empty").hidden = true;
    $("import-field").focus();
    $("controls").scrollIntoView({ block: "nearest" });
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

  /* ---- Paper, sheets and price ---- */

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
    // Letter holds the same grid as A4, so it is only laid out when looked at.
    const wantsLetter =
      settings.paper === "letter" || $("other-paper").open;
    const sheets = {
      a4: comparison.a4.sheets,
      a3: comparison.a3.sheets,
      letter: wantsLetter
        ? C.buildPages(decks, { ...settings, paper: "letter" }).length
        : 0,
    };
    for (const paper of papers) {
      const choice = choices[paper],
        cents = comparison[paper]?.totalCents;
      choice.radio.checked = settings.paper === paper;
      choice.sheets.textContent = sheetsText(sheets[paper]);
      choice.cost.textContent =
        sheets[paper] && cents != null ? money(cents) : "";
      choice.saving.textContent =
        comparison.best === paper && comparison.savingsCents
          ? t("main.saving", { amount: money(comparison.savingsCents) })
          : "";
    }
    if (settings.paper === "letter") $("other-paper").open = true;
    $("bar-paper").textContent =
      { a4: "A4", a3: "A3" }[settings.paper] || "Letter";
    $("bar-sheets").textContent = sheetsText(sheets[settings.paper]);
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
    const settings = SessionUI.options(),
      selected = decks.filter((d) => d.selected !== false);
    if (previousCount != null && decks.length > previousCount)
      $("controls").hidden = true;
    if (!decks.length) $("controls").hidden = false;
    previousCount = decks.length;
    $("close-import").hidden = !decks.length;
    $("workspace-empty").hidden = !!decks.length || !$("controls").hidden;
    // A deck on its way already has its place on the screen.
    const opening = !!window.DeckGhost?.isOpen(),
      empty = !decks.length && !opening;
    document.body.classList.toggle("no-decks", empty);
    document.body.classList.toggle("first-deck", !decks.length && opening);
    if (opening || SessionUI.isReady())
      document.body.classList.remove("is-booting");
    // Before the session is restored the list is always empty.
    if (!empty || SessionUI.isReady()) {
      document.documentElement.classList.toggle("has-decks", !empty);
      try {
        if (decks.length) localStorage.setItem("proxy-table-has-decks", "1");
        else localStorage.removeItem("proxy-table-has-decks");
      } catch {}
    }
    $("share-session").hidden = empty;
    $("share-session").disabled =
      busy ||
      !decks.some(
        (d) => d.selected && (d.cards.length || d.deferredEntries?.length),
      );
    const doubleFaced = C.printableCards(decks, settings).some(
      (x) => x.card.faces.length > 1,
    );
    document.querySelector(".dfc-print-option").hidden = !doubleFaced;
    $("sheet-breakdown").hidden = !selected.length;
    renderPapers(decks, settings);
    renderSheets(decks, settings);
    if (finished && finished !== printSignature(decks, settings)) {
      finished = null;
      showResult("");
    }
    window.WorkbenchUI?.render(decks, activeId, busy);
    $("bar-download").disabled = $("preview-pdf").disabled =
      $("generate-btn").disabled;
    renderBarNote();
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
        card.scanSwap?.from ||
          card.prints?.[card.printIndex]?.id ||
          card.name,
      ]),
    ]);
  // The bar of small screens repeats what the closed panel would say.
  function renderBarNote() {
    const note = $("bar-note"),
      blocked = $("print-blocked-note"),
      result = $("pdf-result");
    note.textContent = blocked.hidden ? result.textContent : blocked.textContent;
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
      done =
        phase === "save" ? 1 : total ? Math.max(0, sheet - 1) / total : 0;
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
  document.addEventListener("pdferror", (e) =>
    endProgress(t("main.pdf.failed", { msg: e.detail?.message || "" }), true),
  );
  document.addEventListener("pdfcancel", () => {
    const text = t("main.pdf.cancelled");
    endProgress(text);
    setTimeout(() => {
      if ($("pdf-result").textContent === text) showResult("");
    }, 4000);
  });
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
  function printPanel(open) {
    if (panel.classList.contains("is-open") === open) return;
    panel.classList.toggle("is-open", open);
    backdrop.hidden = !open;
    for (const el of behind()) el.inert = open;
    $("open-print-panel").setAttribute("aria-expanded", String(open));
    if (open) $("close-print-panel").focus();
    else if (narrow.matches) $("open-print-panel").focus();
  }
  $("open-print-panel").addEventListener("click", () => printPanel(true));
  $("close-print-panel").addEventListener("click", () => printPanel(false));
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
  for (const id of ["sheet-breakdown", "other-paper"])
    $(id).addEventListener("toggle", refresh);

  /* ---- Header menus ---- */

  // Menus open below their button and stay inside the window.
  function anchorMenu(menu, button, side = "right") {
    menu.addEventListener("beforetoggle", (e) => {
      if (e.target !== menu) return;
      button.setAttribute("aria-expanded", String(e.newState === "open"));
      if (e.newState !== "open") return;
      const r = button.getBoundingClientRect(),
        below = innerHeight - r.bottom > 300 || r.top < innerHeight / 2;
      Object.assign(menu.style, {
        left: side === "left" ? Math.max(12, r.left) + "px" : "auto",
        right:
          side === "left"
            ? "auto"
            : Math.max(12, document.documentElement.clientWidth - r.right) +
              "px",
        top: below ? r.bottom + 6 + "px" : "auto",
        bottom: below ? "auto" : innerHeight - r.top + 6 + "px",
        maxHeight: (below ? innerHeight - r.bottom : r.top) - 18 + "px",
      });
    });
    menu.addEventListener("click", (e) => {
      if (e.target.closest("button") && menu.matches(":popover-open"))
        menu.hidePopover();
    });
  }
  const sessionMenu = $("session-tools-menu");
  anchorMenu(sessionMenu, $("open-session-menu"));
  anchorMenu($("account-menu"), $("account-open"));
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
  language.value = uiLang;
  language.addEventListener("change", async () => {
    if (!pageLang) return setUiLang(language.value);
    await openLanguage(language.value, language.value === "en" ? "/" : "/" + language.value);
  });
  // The decks go to the disk before the page changes.
  async function openLanguage(code, address) {
    try {
      localStorage.setItem(UI_LANG_KEY, code);
    } catch {}
    await SessionUI.flushLibrary();
    await SessionUI.flush().catch(() => {});
    location.href = address;
  }
  for (const link of document.querySelectorAll(".site-footer a[hreflang]"))
    link.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      openLanguage(link.hreflang, link.getAttribute("href"));
    });
  document.addEventListener("uilangchange", () => {
    language.value = uiLang;
    if (!document.body.classList.contains("pdf-running")) showResult("");
  });
  function openLibrary() {
    if (!$("library-panel").matches(":popover-open"))
      $("library-panel").showPopover();
  }
  $("open-import").addEventListener("click", openImport);
  $("close-import").addEventListener("click", () => {
    $("controls").hidden = true;
  });

  // Saving works on its own; the line only shows up when it stopped working.
  const saveState = $("save-state");
  new MutationObserver(() => {
    saveState.hidden = ![
      "session.storageFail",
      "session.storageBlocked",
      "session.restoreFail",
    ].some((key) => t(key) === saveState.textContent);
  }).observe(saveState, { childList: true });

  const api = {
    render,
    sourceBoards,
    openLibrary,
    openImport,
    anchorMenu,
  };
  queueMicrotask(() => SessionUI.refresh());
  return api;
})();
