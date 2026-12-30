/* The open deck: its bar (search, filters, menu), its notices and what the
 * grid shows. The grid itself is built in src/app/card-grid.js. */
window.WorkbenchUI = (() => {
  const C = ProxyCore;
  let query = "",
    category = "all",
    activeId = null,
    included = new Set();
  const sections = [
    "commander",
    "main",
    "basicLands",
    "otherLands",
    "sideboard",
    "maybeboard",
    "tokens",
    "unresolved",
  ];
  const boards = ["sideboard", "maybeboard", "tokens"];
  const count = (items) => items.reduce((n, c) => n + c.qty, 0);
  // What a deck prints until someone chooses otherwise. One made card by card
  // has its tokens because they were asked for.
  const usualOptions = (deck) => ({
    lands: "all",
    tokens: !!deck.isCustom,
    sideboard: false,
    maybeboard: false,
  });
  const isLand = (c) => C.isLand(c.english || c.card || c);
  const inCategory = (c, key) =>
    key === "all" ||
    (boards.includes(key)
      ? c.section === key
      : !boards.includes(c.section) && isLand(c) === (key === "lands"));

  // "100 cards", "98 cards and 5 tokens"
  function countLabel(c) {
    const n = c.deckCards + c.individualCards,
      cardText = plural("main.cards", n, { n }),
      tokenText = plural("main.tokens", c.tokens, { n: c.tokens });
    if (!c.tokens) return cardText;
    return n
      ? t("main.cardsAndTokens", { cards: cardText, tokens: tokenText })
      : tokenText;
  }
  function follow(id) {
    if (id === activeId) return;
    activeId = id;
    query = "";
    category = "all";
    $("card-search").value = "";
  }
  function prepare() {
    const active = SessionUI.activeDeck();
    follow(active?.id);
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
    const text = C.normalize(query);
    return items.filter((c) => {
      if (!inCategory(c, category)) return false;
      if (!text) return true;
      const p = c.prints?.[c.printIndex];
      return C.normalize(
        [
          CustomArt.nameOf(c),
          c.name,
          c.printedName,
          p?.set,
          p?.set_name,
          p?.collector_number,
        ].join(" "),
      ).includes(text);
    });
  }
  function groups(items) {
    const found = new Map(sections.map((key) => [key, []]));
    for (const c of items) found.get(C.cardCategory(c)).push(c);
    return [...found]
      .map(([key, cards]) => ({ key, cards }))
      .filter((x) => x.cards.length);
  }
  function show(key) {
    category = key;
    renderGrid({ notify: false });
    document.querySelector(".review-workspace").scrollTop = 0;
  }
  // How many cards of each kind there are and, for a kind that does not all go
  // in the PDF, how many of them do: "Lands 0/36".
  function kindsOf(items, { isIn = (c) => included.has(c), waiting } = {}) {
    // Lands left out when the deck was opened wait without an image.
    waiting ||= SessionUI.activeDeck()?.deferredEntries || [];
    return ["all", "deck", "lands", ...boards]
      .map((key) => {
        const here = items.filter((c) => inCategory(c, key)),
          name = t("workbench.filter." + key);
        if (key === "all")
          return {
            key,
            n: count(here),
            total: count(here),
            shown: true,
            text: `${name} ${count(here) || ""}`.trim(),
            label: "",
          };
        const n = count(here.filter(isIn)),
          total = count(here) + count(waiting.filter((c) => inCategory(c, key)));
        return {
          key,
          n,
          total,
          shown: here.length > 0,
          text: `${name} ${n === total ? total : `${n}/${total}`}`,
          label:
            n === total ? "" : `${name}, ${t("workbench.partInPdf", { n, total })}`,
        };
      })
      .filter((kind) => kind.shown);
  }
  // A deck on its way: what the bar will offer once its cards are here.
  function expect(items) {
    filters(items, kindsOf(items, { isIn: (c) => !boards.includes(c.section), waiting: [] }));
  }
  // The open deck in numbers, for the next time the table is drawn (table-sketch.js).
  function outline(deck) {
    // Only the tiles have places that can be drawn ahead of the cards.
    const shown = window.TableView?.draws() ? [] : (window.TableView || { groups }).groups(deck.cards);
    return {
      kinds: kindsOf(deck.cards).map(({ key, n, total }) => [key, n, total]),
      groups: shown.map(({ key, cards }) => [
        key,
        count(cards),
        cards.length,
        cards.filter((c) => c.rotated).length,
      ]),
    };
  }
  function filters(items, kinds = kindsOf(items)) {
    if (!kinds.some(({ key }) => key === category)) category = "all";
    const wrap = $("card-filters"),
      select = $("card-filter-select"),
      focused = wrap.contains(document.activeElement);
    wrap.replaceChildren(
      ...kinds.map(({ key, text, label }) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = text;
        if (label) {
          b.setAttribute("aria-label", label);
          b.title = label;
        }
        b.setAttribute("aria-pressed", String(category === key));
        b.addEventListener("click", () => show(key));
        return b;
      }),
    );
    if (focused) wrap.querySelector('[aria-pressed="true"]').focus();
    select.replaceChildren(
      ...kinds.map(({ key, text }) => new Option(text, key)),
    );
    select.value = category;
    // The bar shows them side by side while they fit.
    wrap.dataset.kinds = String(kinds.length);
    wrap.hidden = select.hidden = kinds.length < 2;
    const found = query ? count(filter(items)) : 0;
    $("review-empty").hidden = !query || !!found;
    // A name that is not in the deck is most often a card to bring to it.
    $("review-add").textContent = t("main.addNamed", { name: query.trim().slice(0, 60) });
    $("review-result-count").textContent = query
      ? plural("main.found", found, { n: found })
      : "";
  }

  function renderOptions(active, busy) {
    const effective = C.effectivePrintOptions(active, SessionUI.options()),
      all = [...active.cards, ...(active.deferredEntries || [])],
      ofSection = (list, section) =>
        count((list || []).filter((c) => c.section === section)),
      usual = usualOptions(active),
      changed = [];
    if (effective.lands !== usual.lands)
      changed.push(t(effective.lands === "none" ? "session.noLands" : "session.noBasic"));
    const waits = (choice) => Limits.isOut("net") && SessionUI.wouldLoad(active, choice);
    $("deck-print-lands").value = effective.lands;
    $("deck-print-lands").disabled = busy;
    for (const option of $("deck-print-lands").options)
      option.disabled = !option.selected && waits({ lands: option.value });
    $("print-all").dataset.needs = waits({ lands: "all" }) ? "net" : "";
    for (const section of ["tokens", "sideboard", "maybeboard"]) {
      const n = Math.max(
        ofSection(all, section),
        ofSection(active.originalEntries, section),
      );
      const possible =
        section === "tokens" &&
        active.cards.some(
          (c) =>
            (c.english?.all_parts || []).some((p) => p.component === "token") ||
            MECHANIC_HELPERS.some((r) => r.test(c.english)),
        );
      $("deck-" + section + "-field").hidden = !(n || possible);
      $("deck-" + section + "-label").textContent =
        t("workspace.category." + section) + (n ? ` ${n}` : "");
      $("deck-print-" + section).checked = effective[section];
      $("deck-print-" + section).disabled = busy;
      $("deck-" + section + "-field").dataset.needs = !effective[section] && waits({ [section]: true }) ? "net" : "";
      if (n && effective[section] && !usual[section])
        changed.push(t("imp.tag." + section));
    }
    // A choice made inside the menu shows on its button.
    const button = $("open-deck-menu"),
      name = [t("main.deckMenu"), ...changed.map((x) => x[0].toLowerCase() + x.slice(1))].join(", ");
    button.classList.toggle("is-changed", changed.length > 0);
    button.setAttribute("aria-label", name);
    button.title = name;
  }
  // A card fails for one of two reasons: no answer, and asking again solves
  // it, or a name that does not exist, and then another card has to be chosen.
  const unknown = (e) => !e.card && unknownNames.has(e.name.toLowerCase()),
    allUnknown = (list) => list.every(unknown);
  let tried = false,
    autoTried = false;
  function missingText(list) {
    const names = [...new Set(list.map((e) => e.name))];
    // A name is one whatever the number of copies.
    const none = allUnknown(list),
      n = none ? names.length : count(list);
    return plural(none ? "main.unknown" : "main.missing", n, {
      n,
      list: new Intl.ListFormat(uiLangEntry(uiLang).tag).format(
        names.slice(0, 2),
      ),
    });
  }
  function solve(prefix, list, busy) {
    const find = list.length > 0 && allUnknown(list);
    $(prefix + "-retry").hidden = find;
    $(prefix + "-find").hidden = !find;
    for (const part of ["-retry", "-find"]) $(prefix + part).disabled = busy;
  }
  async function retry() {
    $("print-blocked-text").textContent = t("main.retrying");
    for (const id of ["print-blocked-retry", "missing-retry"])
      $(id).disabled = true;
    try {
      await SessionUI.retryMissing();
    } catch (error) {
      console.error(error);
      hideStatus();
    } finally {
      tried = true;
      SessionUI.updateStats();
    }
  }
  function find() {
    const held = SessionUI.missing().find(({ entry }) => unknown(entry)) || {
      deck: SessionUI.activeDeck(),
      entry: SessionUI.activeDeck()?.failedEntries?.find(unknown),
    };
    if (!held.entry) return;
    if (held.deck.id !== activeId) SessionUI.switchDeck(held.deck.id);
    window.CardDetail?.add(held.entry);
  }
  for (const [target, type] of [
    [window, "online"],
    [document, "connectionchange"],
  ])
    target.addEventListener(type, () => {
      autoTried = false;
      SessionUI.updateStats();
    });
  function renderNotices(decks, active, busy) {
    const failed = active.failedEntries || [];
    $("missing-notice").hidden = !failed.length;
    $("missing-text").textContent = failed.length ? missingText(failed) : "";
    solve("missing", failed, busy);
    const english = active.cards.filter(
      (c) => c.mtFailed && printNeedsOverlay(c),
    );
    $("english-notice").hidden = !english.length;
    $("english-text").textContent = plural(
      "main.keptEnglish",
      english.length || 1,
      { n: english.length },
    );
    $("translate-again").disabled = busy;
    // Lands left out of the PDF wait without an image; that needs no notice.
    const lands = C.effectivePrintOptions(active, SessionUI.options()).lands,
      pending = count(
        (active.deferredEntries || []).filter(
          (e) =>
            !e.card ||
            lands === "all" ||
            (lands === "no-basic" && !C.isLand(e.card, true)),
        ),
      );
    $("deferred-notice").hidden = !pending;
    $("deferred-text").textContent = plural("main.pending", pending, {
      n: pending,
    });
    $("load-remaining").disabled = busy;
    const held = SessionUI.missing().map((m) => m.entry);
    $("print-blocked-note").hidden = !held.length;
    $("print-blocked-text").textContent = !held.length
      ? ""
      : allUnknown(held)
        ? missingText(held)
        : tried
          ? t("main.stillOut")
          : plural("main.blocked", count(held), { n: count(held) });
    solve("print-blocked", held, busy);
    if (!held.length) tried = false;
    $("print-empty-note").hidden =
      busy ||
      !!held.length ||
      !active.cards.length ||
      !!C.printableCards(decks, SessionUI.options()).length;
    $("print-blocked-skip").textContent = plural("main.without", count(held));
    // A bad moment of the network should not need a click.
    if (!autoTried && !busy && navigator.onLine && !Reconnect.out && held.some((e) => !unknown(e))) {
      autoTried = true;
      setTimeout(() => {
        if (!sessionBusy() && SessionUI.missing().length) retry();
      }, 1500);
    }
  }
  function render(decks, id, busy) {
    follow(id);
    const active = decks.find((d) => d.id === id);
    if (!active) return;
    renderOptions(active, busy);
    renderNotices(decks, active, busy);
    $("custom-add-panel").hidden = !active.isCustom;
    filters(active.cards);
  }

  $("card-search").addEventListener("input", (e) => {
    query = e.target.value;
    renderGrid({ notify: false });
  });
  $("card-filter-select").addEventListener("change", (e) =>
    show(e.target.value),
  );
  $("add-card").addEventListener("click", () => window.CardDetail?.add());
  $("review-add").addEventListener("click", () => window.CardDetail?.add(null, query.trim()));
  for (const prefix of ["missing", "print-blocked"]) {
    $(prefix + "-retry").addEventListener("click", retry);
    $(prefix + "-find").addEventListener("click", find);
  }
  $("translate-again").addEventListener("click", () =>
    SessionUI.run(async () => {
      const list = SessionUI.activeDeck().cards.filter((c) => c.mtFailed);
      for (const [i, card] of list.entries()) {
        setStatus(
          t("status.images", { done: i + 1, total: list.length }),
          (i + 1) / list.length,
        );
        await rebuildCard(card);
        // One that fails again says the translator is still out.
        if (card.mtFailed) break;
      }
      hideStatus();
      SessionUI.changed();
    }).catch(console.error),
  );
  $("print-all").addEventListener("click", async () => {
    const active = SessionUI.activeDeck();
    active.selected = true;
    for (const card of active.cards) card.printExcluded = false;
    try {
      await SessionUI.configurePrint(active.id, { lands: "all" });
    } catch (error) {
      setStatus(friendlyError(error), null, true);
    }
  });
  $("print-blocked-skip").addEventListener("click", () => {
    SessionUI.leaveOut(SessionUI.missing());
    if (!$("generate-btn").disabled) $("generate-btn").click();
  });
  for (const key of ["lands", "tokens", "sideboard", "maybeboard"])
    $("deck-print-" + key).addEventListener("change", async (e) => {
      const active = SessionUI.activeDeck();
      if (!active) return;
      try {
        await SessionUI.configurePrint(active.id, {
          [key]: key === "lands" ? e.target.value : e.target.checked,
        });
      } catch (error) {
        setStatus(friendlyError(error), null, true);
        SessionUI.refresh();
      }
    });

  function versions(open) {
    Fold.show($("version-tools"), open);
    $("toggle-versions").setAttribute("aria-expanded", String(open));
    if (open) {
      SessionUI.refresh();
      // Its top goes right under the bar, which stays over the page.
      const bar = document.querySelector("#deck-section .deck-bar").offsetHeight;
      $("version-tools").style.scrollMarginTop = bar + 10 + "px";
      $("version-tools").scrollIntoView({ block: "nearest" });
      $("close-versions").focus({ preventScroll: true });
    } else $("open-deck-menu").focus();
  }
  $("toggle-versions").addEventListener("click", () =>
    versions($("version-tools").hidden),
  );
  $("close-versions").addEventListener("click", () => versions(false));

  // The deck menu repeats, for the open deck, what its row in the list offers.
  for (const button of document.querySelectorAll("[data-deck-action]"))
    button.addEventListener("click", () =>
      setTimeout(() =>
        document
          .querySelector(
            `.session-deck.active [data-action="${button.dataset.deckAction}"]`,
          )
          ?.click(),
      ),
    );
  const deckMenu = $("deck-menu");
  WorkspaceUI.anchorMenu(deckMenu, $("open-deck-menu"));
  deckMenu.addEventListener("beforetoggle", () => {
    for (const button of deckMenu.querySelectorAll("[data-deck-action]")) {
      const source = document.querySelector(
        `.session-deck.active [data-action="${button.dataset.deckAction}"]`,
      );
      button.disabled = !source || source.disabled;
      button.hidden = !!source?.hidden;
      if (/^(up|down)$/.test(button.dataset.deckAction)) {
        const strip = { up: "session.left", down: "session.right" };
        button.textContent = t(DeckSorter.isStrip() ? strip[button.dataset.deckAction] : button.dataset.i18n);
      }
    }
  });

  queueMicrotask(() => SessionUI.refresh());
  return {
    countLabel,
    prepare,
    filter,
    groups,
    expect,
    outline,
    filters,
    render,
    isPrinted: (card) => included.has(card),
  };
})();
