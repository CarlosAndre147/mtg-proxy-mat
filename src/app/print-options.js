"use strict";

/* ------------------------------------------------------------
 * PDF options (the PDF itself is made in pdf.js)
 * ---------------------------------------------------------- */

// Paper formats offered for the PDF, in mm. Both fit the grid of either card
// size (up to 189 x 264 mm), which stays centered so mirrored card backs line
// up on duplex prints.
const PAPER_FORMATS = {
  a4: { jspdf: "a4", label: "A4", w: 210, h: 297 },
  a3: { jspdf: "a3", label: "A3", w: 420, h: 297 },
};

// Printed card sizes, in mm: slightly under a real card so the proxy slides
// into perfect fit inner sleeves (default), or the real Magic card size.
const CARD_SIZES = {
  sleeve: { w: 62, h: 87 },
  card: { w: 63, h: 88 },
};

// Ask whether double-sided cards should print both faces or only the front.
// No decklist given: propose starting an empty deck (cards added via "+").
function askEmptyDeck() {
  return new Promise((resolve) => {
    const dlg = $("empty-dialog");
    dlg.addEventListener("close", () => resolve(dlg.returnValue === "start"), {
      once: true,
    });
    dlg.showModal();
  });
}

// Resolves to "both" / "front", or null when the dialog was dismissed with
// the cross or Escape — the PDF is then not generated at all, rather than
// silently falling back to one of the two answers.
function askDfcChoice(count) {
  return new Promise((resolve) => {
    const dlg = $("dfc-dialog");
    $("dfc-text").innerHTML = plural("dlg.dfc.body", count, { n: count });
    dlg.addEventListener(
      "close",
      () => {
        const v = dlg.returnValue;
        resolve(v === "both" || v === "front" ? v : null);
      },
      { once: true },
    );
    dlg.showModal();
  });
}
