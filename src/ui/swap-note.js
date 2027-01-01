"use strict";

/* The HD mark of a card whose image the site swapped for a sharper one (scan-quality.js), and
 * the slip that says so. The slip opens for the mouse that stops on the mark and for a press,
 * which keeps it open. Dismissed there or in the open card, the mark does not come back for
 * that swap: `card.scanSwap.seen` is saved with the deck. */
window.SwapNote = (() => {
  const grid = $("card-grid"),
    slip = document.createElement("div"),
    text = document.createElement("p"),
    dismissButton = document.createElement("button"),
    EDGE = 8, // px left at each side of the window
    AWAY = 9, // between the slip and the mark
    OPENS = 150, // ms the mouse stays before it opens
    CLOSES = 250; // and what it has to go from the mark to the slip
  // H and D, drawn around the middle.
  const ICON =
    '<svg viewBox="0 0 24 24" class="line" aria-hidden="true"><path d="M4.5 7.5v9M10 7.5v9M4.5 12H10M14 7.5v9h1.5a4 4 0 0 0 4-4v-1a4 4 0 0 0-4-4z"/></svg>';
  let of = null, // the mark it is open for
    kept = false, // it was pressed, and the mouse may go
    timer = 0;
  slip.className = "swap-note paper";
  slip.id = "swap-note";
  slip.popover = "auto";
  slip.setAttribute("role", "group");
  text.id = "swap-note-text";
  slip.setAttribute("aria-labelledby", text.id);
  dismissButton.type = "button";
  dismissButton.className = "keycap";
  slip.append(text, dismissButton);
  document.body.append(slip);

  const isShown = (card) => !!card.scanSwap && !card.scanSwap.seen;

  // The mark of a tile, made and taken away as the card needs it.
  function sync(tile, on) {
    let mark = tile.querySelector(".tile-swap");
    if (!on) {
      if (of && of === mark) slip.hidePopover();
      return mark?.remove();
    }
    if (!mark) {
      mark = document.createElement("button");
      mark.type = "button";
      mark.className = "tile-swap";
      mark.innerHTML = ICON;
      mark.setAttribute("aria-expanded", "false");
      tile.append(mark);
    }
    mark.setAttribute("aria-label", t("main.mark.swapped"));
  }

  function place() {
    const { left, top, bottom, width } = of.getBoundingClientRect(),
      { offsetWidth: w, offsetHeight: h } = slip,
      x = Math.max(EDGE, Math.min(left, innerWidth - w - EDGE)),
      over = top - AWAY - h >= EDGE;
    slip.dataset.side = over ? "over" : "under";
    slip.style.left = x + "px";
    slip.style.top = (over ? top - AWAY - h : bottom + AWAY) + "px";
    slip.style.setProperty("--tail", Math.max(13, Math.min(left + width / 2 - x, w - 13)) + "px");
  }
  function open(mark) {
    clearTimeout(timer);
    if (of === mark) return;
    if (of) slip.hidePopover();
    text.textContent = t("main.swapped");
    dismissButton.textContent = t("main.swapSeen");
    slip.showPopover();
    of = mark;
    mark.setAttribute("aria-expanded", "true");
    place();
  }
  // Closed in any way: with Escape, with a press somewhere else or from here.
  slip.addEventListener("beforetoggle", (e) => {
    if (e.newState === "open" || !of) return;
    clearTimeout(timer);
    of.setAttribute("aria-expanded", "false");
    of = null;
    kept = false;
  });

  function dismiss(card) {
    if (!card?.scanSwap || sessionBusy()) return;
    card.scanSwap = { ...card.scanSwap, seen: true };
    refreshGridCounts(); // which also saves the deck
  }
  dismissButton.addEventListener("click", () => {
    const tile = of?.closest(".card-tile"),
      card = tile && tileCard.get(tile);
    if (of) slip.hidePopover();
    if (!card) return;
    dismiss(card);
    tile.querySelector(".tile-open").focus({ preventScroll: true });
  });

  const markAt = (e) => e.target.closest?.(".tile-swap");
  // A press on the mark first closes what was open, so what it was is kept from before.
  let again = false;
  grid.addEventListener("pointerdown", (e) => {
    const mark = markAt(e);
    again = !!mark && mark === of && kept;
  }, true);
  grid.addEventListener("click", (e) => {
    const mark = markAt(e);
    if (!mark) return;
    const byKey = !e.detail;
    if (byKey ? mark === of : again) {
      again = false;
      if (of) slip.hidePopover();
      return;
    }
    open(mark);
    kept = true;
    if (byKey) dismissButton.focus();
  });
  const leave = () => {
    clearTimeout(timer);
    if (of && !kept) timer = setTimeout(() => of && slip.hidePopover(), CLOSES);
  };
  grid.addEventListener("pointerover", (e) => {
    const mark = e.pointerType === "mouse" && markAt(e);
    if (!mark) return;
    clearTimeout(timer);
    // A menu or a slip somebody opened is not closed by the mouse passing here.
    if (mark === of || document.querySelector("[popover='auto']:popover-open")) return;
    timer = setTimeout(() => mark.isConnected && mark.matches(":hover") && open(mark), OPENS);
  });
  grid.addEventListener("pointerout", (e) => {
    const mark = e.pointerType === "mouse" && markAt(e);
    if (mark && !mark.contains(e.relatedTarget)) leave();
  });
  slip.addEventListener("pointerenter", () => clearTimeout(timer));
  slip.addEventListener("pointerleave", (e) => e.pointerType === "mouse" && leave());
  const close = () => of && slip.hidePopover();
  addEventListener("scroll", close, { capture: true, passive: true });
  addEventListener("resize", close);

  return { sync, isShown, dismiss };
})();
