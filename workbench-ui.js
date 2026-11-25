window.WorkbenchUI = (() => {
  const C = ProxyCore;
  let query = "",
    category = "all",
    activeId = null,
    included = new Set();
  const $ = (id) => document.getElementById(id);
  const categories = [
    "commander",
    "main",
    "basicLands",
    "otherLands",
    "sideboard",
    "maybeboard",
    "tokens",
    "unresolved",
  ];
  const count = (items) => items.reduce((n, c) => n + c.qty, 0);
  const isLand = (c) => C.isLand(c.english || c.card || c);
  const matchesCategory = (c) =>
    category === "all" ||
    (category === "lands"
      ? isLand(c) && !["tokens", "sideboard", "maybeboard"].includes(c.section)
      : category === "deck"
        ? !isLand(c) &&
          !["tokens", "sideboard", "maybeboard"].includes(c.section)
        : c.section === category);
  function countLabel(c) {
    const parts = [];
    for (const key of ["deckCards", "individualCards", "tokens"])
      if (c[key]) parts.push(t("workbench.count." + key, { n: c[key] }));
    parts.push(t("workbench.count.total", { n: c.total }));
    return parts.join(" · ");
  }
  function prepare(items) {
    const active = SessionUI.activeDeck();
    if (active?.id !== activeId) {
      activeId = active?.id;
      query = "";
      category = "all";
      $("card-search").value = "";
    }
    included = new Set(
      active
        ? C.printableCards(
            [{ ...active, selected: true }],
            SessionUI.options(),
          ).map((x) => x.card)
        : [],
    );
  }
  function filter(items) {
    const normalized = C.normalize(query);
    return items.filter(
      (c) =>
        matchesCategory(c) &&
        (!normalized ||
          C.normalize(
            [
              c.name,
              c.printedName,
              c.prints?.[c.printIndex]?.set,
              c.prints?.[c.printIndex]?.set_name,
              c.prints?.[c.printIndex]?.collector_number,
            ].join(" "),
          ).includes(normalized)),
    );
  }
  function groups(items) {
    return categories
      .map((key) => ({
        key,
        cards: items.filter((c) => C.cardCategory(c) === key),
      }))
      .filter((x) => x.cards.length);
  }
  function filters(items) {
    const wrap = $("card-filters");
    wrap.replaceChildren();
    const types = [
      ["all", items],
      [
        "deck",
        items.filter(
          (c) =>
            !isLand(c) &&
            !["tokens", "sideboard", "maybeboard"].includes(c.section),
        ),
      ],
      [
        "lands",
        items.filter(
          (c) =>
            isLand(c) &&
            !["tokens", "sideboard", "maybeboard"].includes(c.section),
        ),
      ],
      ...["sideboard", "maybeboard", "tokens"].map((k) => [
        k,
        items.filter((c) => c.section === k),
      ]),
    ];
    if (!types.some(([key, list]) => key === category && list.length))
      category = "all";
    for (const [key, list] of types) {
      if (!list.length && key !== "all") continue;
      const b = document.createElement("button");
      b.type = "button";
      const n = document.createElement("span");
      n.className = "filter-count";
      n.textContent = count(list);
      b.append(t("workbench.filter." + key), " ", n);
      b.setAttribute("aria-pressed", String(category === key));
      b.addEventListener("click", () => {
        category = key;
        renderGrid({ notify: false });
      });
      wrap.append(b);
    }
    const result = filter(items);
    $("review-empty").hidden = !!result.length || !items.length;
    const current = SessionUI.activeDeck();
    $("review-result-count").textContent = countLabel(
      C.copyCounts([{ cards: result, isCustom: current?.isCustom }]),
    );
  }
  const backdrop = document.createElement("div");
  backdrop.className = "print-backdrop";
  backdrop.hidden = true;
  document.body.append(backdrop);
  function printPanel(open) {
    document.querySelector(".print-panel").classList.toggle("is-open", open);
    backdrop.hidden = !open;
    $("open-print-panel").setAttribute("aria-expanded", String(open));
    if (open) $("close-print-panel").focus();
    else $("open-print-panel").focus();
  }
  $("open-print-panel").addEventListener("click", () => printPanel(true));
  $("close-print-panel").addEventListener("click", () => printPanel(false));
  backdrop.addEventListener("click", () => printPanel(false));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (document.querySelector(".print-panel.is-open")) printPanel(false);
      hidePreview();
    }
  });
  $("card-search").addEventListener("input", (e) => {
    query = e.target.value;
    renderGrid({ notify: false });
  });
  $("back-to-deck").addEventListener("click", () => {
    const deck = SessionUI.decks().find((d) => !d.isCustom);
    if (deck) SessionUI.switchDeck(deck.id);
  });
  $("save-active-deck").addEventListener("click", () =>
    SessionUI.saveActiveDeck().catch(console.error),
  );
  for (const key of ["lands", "tokens", "sideboard", "maybeboard"])
    $("deck-print-" + key).addEventListener("change", async (e) => {
      const active = SessionUI.activeDeck();
      if (!active) return;
      try {
        await SessionUI.configurePrint(active.id, {
          [key]: key === "lands" ? e.target.value : e.target.checked,
        });
      } catch (error) {
        setStatus(t("session.importError", { msg: error.message }), null, true);
        SessionUI.refresh();
      }
    });
  const preview = document.createElement("div");
  preview.className = "card-hover-preview";
  preview.id = "card-hover-preview";
  preview.setAttribute("popover", "manual");
  preview.setAttribute("role", "tooltip");
  const previewImg = document.createElement("img"),
    previewCaption = document.createElement("p");
  preview.append(previewImg, previewCaption);
  document.body.append(preview);
  let previewTimer;
  const previewRequests = new WeakMap();
  let previewWork = null,
    pendingPreview = null;
  function clearPreviewImage(target) {
    previewRequests.delete(target);
    if (pendingPreview?.target === target) pendingPreview = null;
    target.removeAttribute("src");
  }
  function loadPreviewImage(target, card, source) {
    const token = {};
    target.src = source;
    previewRequests.set(target, token);
    pendingPreview = { target, card, source, token };
    drainPreviewWork();
  }
  function drainPreviewWork() {
    if (previewWork) return;
    // One enlarged image at a time; moving across cards replaces the queued
    // request rather than retaining a deck of enhanced scans.
    previewWork = (async () => {
      while (pendingPreview) {
        const { target, card, source, token } = pendingPreview;
        pendingPreview = null;
        try {
          const url = await window.CardImageRuntime?.previewSource(
            card,
            source,
          );
          if (url && previewRequests.get(target) === token) target.src = url;
        } catch {
          // The selected original scan remains visible if enhancement fails.
        }
      }
    })().finally(() => {
      previewWork = null;
      if (pendingPreview) drainPreviewWork();
    });
  }
  function hidePreview() {
    clearTimeout(previewTimer);
    if (preview.matches(":popover-open")) preview.hidePopover();
    clearPreviewImage(previewImg);
  }
  function showPreview(img, card, source) {
    if (!img.isConnected) return;
    loadPreviewImage(
      previewImg,
      card,
      source || img.dataset.previewSource || img.src,
    );
    previewImg.alt = card.name;
    previewCaption.textContent = card.name;
    const r = img.getBoundingClientRect(),
      height = Math.min(innerHeight - 40, 480),
      width = Math.min(
        345,
        card.rotated ? (height * 88) / 63 : (height * 63) / 88,
      );
    const left =
      r.right + 14 + width < innerWidth ? r.right + 14 : r.left - width - 14;
    preview.style.width = width + "px";
    preview.style.left =
      Math.max(10, Math.min(left, innerWidth - width - 10)) + "px";
    preview.style.top =
      Math.max(10, Math.min(r.top, innerHeight - height - 40)) + "px";
    preview.showPopover();
  }
  const zoomDialog = document.createElement("dialog");
  zoomDialog.className = "card-preview-dialog";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "dialog-close";
  close.textContent = "×";
  close.setAttribute("aria-label", "Close");
  const zoomImg = document.createElement("img");
  zoomDialog.append(close, zoomImg);
  document.body.append(zoomDialog);
  close.addEventListener("click", () => zoomDialog.close());
  zoomDialog.addEventListener("close", () => clearPreviewImage(zoomImg));
  zoomDialog.addEventListener("click", (e) => {
    if (e.target === zoomDialog) zoomDialog.close();
  });
  document.addEventListener(
    "scroll",
    () => {
      if (preview.matches(":popover-open")) hidePreview();
    },
    true,
  );
  window.addEventListener("resize", hidePreview);
  function attachPreview(target, img, card, source = null, keyboard = true) {
    target.addEventListener("mouseenter", () => {
      if (matchMedia("(hover:hover)").matches) {
        clearTimeout(previewTimer);
        previewTimer = setTimeout(() => showPreview(img, card, source), 650);
      }
    });
    target.addEventListener("mouseleave", hidePreview);
    if (keyboard) {
      img.addEventListener("focus", () => showPreview(img, card, source));
      img.addEventListener("blur", hidePreview);
    }
  }
  function decorateTile(tile, card) {
    tile.dataset.cardIndex = String(cards.indexOf(card));
    tile.classList.toggle("is-print-excluded", !included.has(card));
    const wrap = tile.querySelector(".img-wrap"),
      img = wrap.querySelector("img");
    img.tabIndex = 0;
    img.setAttribute("aria-describedby", "card-hover-preview");
    attachPreview(wrap, img, card);
    const printLabel = document.createElement("label");
    printLabel.className = "card-print-toggle";
    const check = document.createElement("input");
    check.type = "checkbox";
    const active = SessionUI.activeDeck();
    const allowed =
      !!active &&
      ProxyCore.printableCards(
        [
          {
            ...active,
            selected: true,
            cards: [{ ...card, printExcluded: false }],
          },
        ],
        SessionUI.options(),
      ).length > 0;
    check.checked = allowed && !card.printExcluded;
    check.disabled = !allowed;
    check.setAttribute(
      "aria-label",
      t("workbench.printCard", { name: card.name }),
    );
    const label = document.createElement("span");
    label.textContent = "PDF";
    printLabel.append(check, label);
    wrap.append(printLabel);
    check.addEventListener("change", () => {
      card.printExcluded = !check.checked;
      refreshGridCounts();
    });
    const zoom = document.createElement("button");
    zoom.type = "button";
    zoom.className = "card-zoom";
    zoom.title = t("workbench.zoom");
    zoom.setAttribute(
      "aria-label",
      t("workbench.zoomCard", { name: card.name }),
    );
    zoom.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5M7 10h6M10 7v6"/></svg>';
    zoom.addEventListener("click", () => {
      hidePreview();
      loadPreviewImage(zoomImg, card, img.dataset.previewSource || img.src);
      zoomImg.alt = card.name;
      zoomDialog.showModal();
    });
    wrap.append(zoom);
  }
  function render(decks, id, busy, summary) {
    const active = decks.find((d) => d.id === id);
    if (id !== activeId) {
      activeId = id;
      query = "";
      category = "all";
      $("card-search").value = "";
    }
    $("preview-pdf").disabled = $("generate-btn").disabled;
    if (!active) return;
    const effective = C.effectivePrintOptions(active, SessionUI.options()),
      all = [...active.cards, ...(active.deferredEntries || [])];
    const printed = C.printableCards(
      [{ ...active, selected: true }],
      SessionUI.options(),
    );
    $("active-deck-print-count").textContent = t("workbench.toPrint", {
      n: count(printed.map((x) => x.card)),
    });
    const lands = $("deck-print-lands");
    lands.value = effective.lands;
    lands.disabled = busy;
    for (const section of ["tokens", "sideboard", "maybeboard"]) {
      const loaded = count(all.filter((c) => c.section === section)),
        source = count(
          (active.originalEntries || []).filter((c) => c.section === section),
        );
      const possible =
        section === "tokens" &&
        active.cards.some(
          (c) =>
            (c.english?.all_parts || []).some((p) => p.component === "token") ||
            (typeof MECHANIC_HELPERS !== "undefined" &&
              MECHANIC_HELPERS.some((r) => r.test(c.english))),
        );
      $("deck-" + section + "-field").hidden = !(loaded || source || possible);
      $("deck-" + section + "-label").textContent =
        t("workspace.category." + section) +
        (loaded || source ? " · " + Math.max(loaded, source) : "");
      $("deck-print-" + section).checked = effective[section];
      $("deck-print-" + section).disabled = busy;
    }
    $("deck-stats").textContent = countLabel(
      C.copyCounts([{ ...active, selected: true }], SessionUI.options()),
    );
    $("active-deck-print-count").hidden = true;
    $("save-active-deck").disabled = busy;
    $("custom-add-panel").hidden = !active.isCustom;
    $("back-to-deck").hidden =
      !active.isCustom || !decks.some((d) => !d.isCustom);
    const notice = $("active-precon-notice");
    notice.hidden =
      !active.reference &&
      !active.precon?.candidates?.length &&
      !active.precon?.error;
    notice.textContent = active.reference
      ? t("workbench.preconMatched")
      : active.precon?.error
        ? t("workbench.preconUnavailable")
        : t("workbench.preconCandidate");
    $("board-summary").hidden = true;
    filters(active.cards);
    const missing = decks
      .filter((d) => d.selected !== false)
      .reduce((n, d) => n + (d.failedEntries || []).length, 0);
    $("print-blocked-note").hidden = !missing;
    $("print-blocked-note").textContent = t("workbench.failedPrint", {
      n: missing,
    });
  }
  queueMicrotask(() => SessionUI.refresh());
  return {
    countLabel,
    prepare,
    filter,
    groups,
    filters,
    decorateTile,
    attachPreview,
    render,
    isPrinted: (card) => included.has(card),
    hidePreview,
  };
})();
