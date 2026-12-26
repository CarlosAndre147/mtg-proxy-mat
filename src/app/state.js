"use strict";

/* ============================================================
 * MtG Proxy Printer
 * - Load a decklist from Archidekt, MTGTop8 or CubeCobra (or pasted text)
 * - Fetch card images from Scryfall in a chosen language
 * - Fallback: English image + official translated text overlay
 * - Generate an A4 or A3 PDF, 9 or 16 cards per page, 62 x 87 or 63 x 88 mm each
 * ============================================================ */

const SCRYFALL = "https://api.scryfall.com";

// Layouts whose faces have separate images (both faces get printed as proxies).
const TWO_IMAGE_LAYOUTS = new Set([
  "transform",
  "modal_dfc",
  "double_faced_token",
  "reversible_card",
  "meld",
]);

// State: list of {name, qty, section, status, faces: [dataURL], printedName}
let cards = [];
let emptyDeck = false; // "start empty and add cards one by one" mode
let deckTitle = "";

const $ = (id) => document.getElementById(id);

// Native name of the currently selected CARD language ("Français"…), as
// written in the dropdown — used in the status line while searching prints.
const cardLangName = () =>
  $("language").selectedOptions[0]?.textContent || $("language").value;
