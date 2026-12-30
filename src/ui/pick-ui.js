/* Several cards of the open deck chosen at once, to leave them out of the PDF
 * or to print only them. It changes what the open card changes for one card
 * (printExcluded) and, where the options of the deck keep a chosen card out,
 * those options. Search and filter stay as they are: what is chosen is kept
 * while the cards in sight change. */
window.PickUI = (() => {
  const C = ProxyCore,
    grid = $("card-grid"),
    bar = $("pick-bar"),
    boards = ["tokens", "sideboard", "maybeboard"],
    LONG_PRESS = 450;
  let on = false,
    picked = new Set(),
    anchor = null,
    deckId = null,
    press = null,
    swallow = false;

  const copies = (list) => [...list].reduce((n, card) => n + card.qty, 0);
  const allInSight = () => gridOrder.length > 0 && gridOrder.every((card) => picked.has(card));
  // Every chosen card is already out: the button then puts them back.
  const allOut = () => picked.size > 0 && [...picked].every((card) => !WorkbenchUI.isPrinted(card));

  function enter(card = null) {
    if (on || !SessionUI.activeDeck() || !gridOrder.length) return false;
    const elsewhere = window.TableView?.draws();
    on = true;
    deckId = SessionUI.activeDeck().id;
    picked = new Set();
    anchor = null;
    document.body.classList.add("is-picking");
    bar.hidden = false;
    place();
    // The cards are chosen on the tiles, which take the place of another view.
    if (elsewhere) renderGrid({ notify: false });
    if (card) toggle(card);
    else draw();
    return true;
  }
  function leave() {
    if (!on) return;
    const inside = bar.contains(document.activeElement),
      back = anchor;
    on = false;
    picked = new Set();
    anchor = null;
    document.body.classList.remove("is-picking");
    bar.hidden = true;
    draw();
    if (window.TableView?.draws()) renderGrid({ notify: false });
    if (inside && !(back && focusTile(back))) $("open-deck-menu").focus();
  }
  function toggle(card, range = false) {
    const to = gridOrder.indexOf(card),
      from = range ? gridOrder.indexOf(anchor) : -1;
    if (from >= 0 && to >= 0) {
      // From the last card touched to this one, as that one was left.
      const state = picked.has(anchor);
      for (const c of gridOrder.slice(Math.min(from, to), Math.max(from, to) + 1))
        if (state) picked.add(c);
        else picked.delete(c);
    } else if (!picked.delete(card)) picked.add(card);
    anchor = card;
    draw();
  }
  function setAll(list, state) {
    for (const card of list)
      if (state) picked.add(card);
      else picked.delete(card);
    draw();
  }

  // The floating bar stays under the cards, between the decks and the PDF panel.
  function place() {
    const r = document.querySelector(".review-workspace").getBoundingClientRect();
    bar.style.setProperty("--pick-x", Math.round(r.left + r.width / 2) + "px");
  }
  function draw() {
    for (const { cards: list, count } of gridSections) {
      const label = count.parentNode;
      let box = label.querySelector(".pick-section");
      if (!on) {
        box?.remove();
        continue;
      }
      if (!box) {
        box = document.createElement("button");
        box.type = "button";
        box.className = "pick-section";
        box.setAttribute("aria-label", t("pick.section", { name: label.firstChild.textContent }));
        label.prepend(box);
      }
      box.setAttribute("aria-pressed", String(list.every((card) => picked.has(card))));
    }
    for (const card of gridOrder) {
      const tile = tileOf.get(card),
        open = tile?.firstElementChild;
      if (!tile) continue;
      tile.classList.toggle("is-picked", picked.has(card));
      if (on) open.setAttribute("aria-pressed", String(picked.has(card)));
      else open.removeAttribute("aria-pressed");
    }
    if (!on) return;
    const n = copies(picked);
    $("pick-count").textContent = n ? plural("main.cards", n, { n }) : "";
    $("pick-all").textContent = t(allInSight() ? "pick.none" : "pick.all");
    $("pick-out").textContent = t(allOut() ? "main.putIn" : "main.takeOut");
    $("pick-out").disabled = $("pick-only").disabled = !picked.size;
  }
  // After the grid was built again: what left the deck leaves the choice too.
  function drawn() {
    if (!on) return;
    const deck = SessionUI.activeDeck();
    if (!deck || deck.id !== deckId) return leave();
    const here = new Set(deck.cards);
    for (const card of picked) if (!here.has(card)) picked.delete(card);
    if (anchor && !here.has(anchor)) anchor = null;
    draw();
  }

  // A click on a card of the grid. Says whether it was taken as a choice.
  function click(event, card) {
    if (swallow) {
      swallow = false;
      return true;
    }
    if (!on) {
      if (!(event.shiftKey || event.ctrlKey || event.metaKey)) return false;
      return enter(card);
    }
    toggle(card, event.shiftKey);
    return true;
  }

  const offByLands = (card, lands) =>
    (lands === "none" && C.isLand(card)) || (lands === "no-basic" && C.isLand(card, true));
  async function apply(kind) {
    const deck = SessionUI.activeDeck();
    if (!deck || !picked.size || document.body.classList.contains("session-busy")) return;
    const chosen = new Set(picked),
      n = copies(chosen),
      before = {
        options: C.effectivePrintOptions(deck, SessionUI.options()),
        flags: new Map(deck.cards.map((card) => [card, card.printExcluded])),
        decks: SessionUI.decks().map((d) => [d, d.selected]),
      };
    leave();
    try {
      if (kind === "out") for (const card of chosen) card.printExcluded = true;
      else {
        // What the options of the deck keep out comes in with the chosen card,
        // and the rest of what they kept out is left out card by card.
        const opens = {};
        for (const key of boards)
          if (!before.options[key] && [...chosen].some((card) => card.section === key)) opens[key] = true;
        if ([...chosen].some((card) => offByLands(card, before.options.lands))) opens.lands = "all";
        for (const card of deck.cards)
          if (chosen.has(card)) card.printExcluded = false;
          else if (kind === "only" || opens[card.section] || (opens.lands && offByLands(card, before.options.lands)))
            card.printExcluded = true;
        if (kind === "only") for (const d of SessionUI.decks()) d.selected = d === deck;
        if (Object.keys(opens).length) {
          await SessionUI.configurePrint(deck.id, opens);
          // Lands that were waiting without an image arrived with the others.
          for (const card of deck.cards) if (!before.flags.has(card)) card.printExcluded = true;
        }
      }
    } catch (error) {
      setStatus(friendlyError(error), null, true);
    }
    refreshGridCounts();
    // Loading what the options kept out takes the focus away.
    if (document.activeElement === document.body) $("open-deck-menu").focus();
    Undo.push({
      text: plural({ out: "pick.leftOut", in: "pick.putBack", only: "pick.onlyLeft" }[kind], n, { n }),
      // Refused while the session is busy; the notice then keeps the action.
      undo: async () => {
        const open = SessionUI.decks();
        if (!open.includes(deck)) return;
        if (document.body.classList.contains("session-busy")) throw Error(t("session.busy"));
        for (const [d, selected] of before.decks) if (open.includes(d)) d.selected = selected;
        for (const card of deck.cards) {
          const flag = before.flags.get(card);
          if (flag === undefined) delete card.printExcluded;
          else card.printExcluded = flag;
        }
        const now = C.effectivePrintOptions(deck, SessionUI.options());
        if (Object.keys(now).some((key) => now[key] !== before.options[key]))
          await SessionUI.configurePrint(deck.id, before.options);
        refreshGridCounts();
      },
    });
  }

  $("pick-cards").addEventListener("click", () => {
    $("deck-menu").hidePopover();
    if (enter()) tileOf.get(gridOrder[0])?.firstElementChild.focus({ preventScroll: true });
  });
  $("pick-done").addEventListener("click", leave);
  $("pick-all").addEventListener("click", () => setAll(gridOrder, !allInSight()));
  $("pick-out").addEventListener("click", () => apply(allOut() ? "in" : "out"));
  $("pick-only").addEventListener("click", () => apply("only"));
  $("deck-menu").addEventListener("beforetoggle", () => {
    $("pick-cards").disabled = on || !gridOrder.length;
  });
  // The name of a group chooses the whole group.
  grid.addEventListener("click", (e) => {
    const label = on && e.target.closest(".section-label"),
      group = label && gridSections.find(({ count }) => count.parentNode === label);
    if (group) setAll(group.cards, !group.cards.every((card) => picked.has(card)));
  });
  // A finger held on a card starts choosing by it.
  const release = () => {
    clearTimeout(press?.timer);
    press = null;
  };
  grid.addEventListener("pointerdown", (e) => {
    swallow = false;
    release();
    const tile = e.target.closest(".tile-open")?.closest(".card-tile");
    if (on || !tile || e.pointerType === "mouse" || !e.isPrimary) return;
    press = {
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        press = null;
        swallow = enter(tileCard.get(tile));
      }, LONG_PRESS),
    };
  });
  grid.addEventListener("pointermove", (e) => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) release();
  });
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) grid.addEventListener(type, release);
  // The menu of the browser for an image would come up over the choice.
  grid.addEventListener("contextmenu", (e) => {
    if ((on || press) && e.pointerType !== "mouse" && e.target.closest(".card-tile")) e.preventDefault();
  });
  document.addEventListener("keydown", (e) => {
    if (!on || e.defaultPrevented || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (document.querySelector("dialog[open], [popover='auto']:popover-open")) return;
    if (e.key === "Escape") leave();
    else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "a") {
      e.preventDefault();
      setAll(gridOrder, true);
    }
  });
  for (const button of document.querySelectorAll("[data-deck-view]"))
    button.addEventListener("click", () => button.dataset.deckView !== "cards" && leave());
  addEventListener("resize", () => on && place());

  return { click, drawn, leave, isOn: () => on };
})();
