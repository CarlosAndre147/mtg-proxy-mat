"use strict";

/* ------------------------------------------------------------
 * Wire up
 * ---------------------------------------------------------- */

$("load-btn").addEventListener("click", onLoadCards);
$("retry-btn").addEventListener("click", onRetryFailed);

// Print options, remembered in the browser (a per-viewer convenience)
for (const [id, key] of [["print-cutlines", "proxy-mat-print-cutlines"]]) {
  const box = $(id);
  try {
    const stored = localStorage.getItem(key);
    if (stored !== null) box.checked = stored === "1";
  } catch {
    /* private mode */
  }
  box.addEventListener("change", () => {
    try {
      localStorage.setItem(key, box.checked ? "1" : "0");
    } catch {
      /* private mode */
    }
    updateDeckStats();
  });
}
{
  const paper = $("print-paper");
  try {
    const stored = localStorage.getItem("proxy-mat-print-paper");
    if (stored in PAPER_FORMATS) paper.value = stored;
  } catch {
    /* private mode */
  }
  paper.addEventListener("change", () => {
    try {
      localStorage.setItem("proxy-mat-print-paper", paper.value);
    } catch {
      /* private mode */
    }
    updateDeckStats();
  });
  const size = $("print-size");
  try {
    const stored = localStorage.getItem("proxy-mat-print-size");
    if (stored in CARD_SIZES) size.value = stored;
  } catch {
    /* private mode */
  }
  size.addEventListener("change", () => {
    try {
      localStorage.setItem("proxy-mat-print-size", size.value);
    } catch {
      /* private mode */
    }
    updateDeckStats();
    window.SessionUI?.changed();
  });
}
// Which boards the deck currently entered actually has, or null while that is
// unknown (nothing entered, still loading, or the source could not be read).
let deckBoards = null;

// Which of the optional controls are relevant right now:
// - the translator and the version preference only matter when the cards are
//   not kept in English (in English the deck page's own printing is used, so
//   there is no version to prefer and nothing to translate),
// - the version preference needs a source that gives the printing of each
//   card (Moxfield, Archidekt, CubeCobra),
// - the sideboard and "Considering" filters are only offered once the deck
//   entered is known to have that board, so with nothing (or nothing
//   readable) entered only the tokens filter is left.
// The tokens filter is always shown: tokens are not a board, they are created
// by the deck's own cards and only known once every card is resolved.
function updateOptionalControls() {
  const rich = /moxfield\.com|archidekt\.com|cubecobra\.com/i.test(
    $("deck-url").value,
  );
  const translating = $("language").value !== "en";
  $("translator-wrap").classList.toggle("hidden", !translating);
  $("version-wrap").classList.remove("hidden");
  // A remembered "include" stays in reach even before the source is read.
  for (const board of ["sideboard", "maybeboard"])
    $(board + "-wrap").classList.toggle(
      "hidden",
      !deckBoards?.[board] && $("include-" + board).value !== "yes",
    );
  window.WorkspaceUI?.sourceBoards(deckBoards);
}

// Read the deck behind the current inputs to learn which boards it has. Runs
// debounced while typing, and only once the URL looks complete, so a
// half-typed address is not sent to the proxies. The fetch is the one
// "Load Cards" will reuse, so nothing is paid twice.
const DECK_URL_READY =
  /moxfield\.com\/decks\/[A-Za-z0-9_-]+|archidekt\.com\/decks\/\d+|mtgtop8\.com\/.*[?&]d=\d+|cubecobra\.com\/cube\/(?:deck\/[A-Za-z0-9_-]+|[a-z]+\/[^/?#]+)/i;
let boardsTimer = null;
let boardsToken = 0;

function refreshDeckBoards() {
  clearTimeout(boardsTimer);
  const token = ++boardsToken;
  const url = $("deck-url").value.trim();
  const pasted = $("deck-text").value.trim();
  // Several links import one by one; there is no single deck to preview.
  if (
    url.includes("\n") ||
    (url && !DECK_URL_READY.test(url)) ||
    (!url && !pasted)
  ) {
    deckBoards = null; // nothing usable to look at yet
    updateOptionalControls();
    return;
  }
  boardsTimer = setTimeout(async () => {
    let boards = null;
    try {
      const deck = await loadDecklist();
      if (deck) {
        boards = {
          sideboard: deck.entries.some((e) => e.section === "sideboard"),
          sideboardCount: deck.entries
            .filter((e) => e.section === "sideboard")
            .reduce((n, e) => n + e.qty, 0),
          sideboardEntries: deck.entries.filter(
            (e) => e.section === "sideboard",
          ),
          maybeboard: deck.entries.some((e) => e.section === "maybeboard"),
        };
      }
    } catch {
      /* unreadable for now: keep every filter available */
    }
    if (token !== boardsToken) return; // the inputs changed meanwhile
    deckBoards = boards;
    updateOptionalControls();
    window.ImportUI?.update();
  }, 600);
}

$("language").addEventListener("change", updateOptionalControls);

// The card language defaults to the interface language, and keeps following
// it until the user picks a card language explicitly.
let cardLangPinned = false;
$("language").addEventListener("change", () => {
  cardLangPinned = true;
});
const syncCardLang = () => {
  if (!cardLangPinned) $("language").value = "en";
  updateOptionalControls();
};
syncCardLang();

// Switching the interface language (flag picker in the top-right corner):
// i18n.js retranslates the static markup, the grid is rebuilt here because
// its tiles, section labels and tooltips are created in JS.
document.addEventListener("uilangchange", () => {
  syncCardLang();
  if (cards.length || emptyDeck) renderGrid();
});

// Nothing is persisted (no backend, no storage): warn before leaving once a
// deck has been loaded, so a built-up list isn't lost by accident.
window.addEventListener("beforeunload", (e) => {
  if (window.SessionUI?.isSaved()) return;
  if (cards.length === 0 && !emptyDeck) return;
  e.preventDefault();
  e.returnValue = ""; // required for the native prompt in some browsers
});
