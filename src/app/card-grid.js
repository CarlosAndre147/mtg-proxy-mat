"use strict";

/* ------------------------------------------------------------
 * Grid rendering
 * ---------------------------------------------------------- */

// What a card's status becomes on screen. Only what changes how the card
// prints gets a mark; a card already in its language gets none.
const STATUS_MARKS = {
  overlay: "translated",
  mt: "machine",
  english: "english",
};
const MARK_ICONS = {
  swapped: '<path d="M6 8h12l-3.5-3.5M18 16H6l3.5 3.5"/>',
  translated:
    '<path d="M4 6.5h9M8.5 4.5v2c0 3.5-2 6-4.5 7.5M6 9.5c1 2 3 3.5 5.5 4.5M12 20l4-9.5 4 9.5M13.5 17h5"/>',
  failed: '<path d="M12 5v9M12 18.2v.3"/>',
  art: '<path d="M4.5 5.5h15v13h-15zM5 16l4.5-4.5 3.5 3.5 2.5-2.5 3.5 3.5M15 9.2v.3"/>',
  artMissing: '<path d="M4.5 5.5h15v13h-15zM6 18 18 6"/>',
};
MARK_ICONS.machine = MARK_ICONS.translated;

function cardMarks(card) {
  const marks = [];
  if (card.customArt)
    marks.push(card.customArtState === "missing" ? "artMissing" : "art");
  if (card.scanSwap) marks.push("swapped");
  if (card.lowResScan || card.scanSoft) marks.push("low");
  if (STATUS_MARKS[card.status]) marks.push(STATUS_MARKS[card.status]);
  return marks;
}
function markElement(mark) {
  const el = document.createElement("span");
  el.className = "card-mark" + (mark === "failed" ? " is-warning" : "");
  el.title = t("main.mark." + mark);
  // No drawing says this one: it is written.
  if (mark === "low") {
    el.classList.add("is-text");
    el.textContent = t("main.mark.lowShort");
  } else if (MARK_ICONS[mark])
    el.innerHTML = `<svg viewBox="0 0 24 24" class="line" aria-hidden="true">${MARK_ICONS[mark]}</svg>`;
  else el.textContent = "EN";
  return el;
}

// The grid keeps, for the card on screen: its tile, the order shown (the open
// card walks through it) and the count beside each section name.
const tileOf = new WeakMap(),
  tileCard = new WeakMap();
let gridOrder = [],
  gridSections = [];

function clearCardGrid() {
  window.WorkbenchUI?.prepare([]);
  clearGridPreviews();
  gridOrder = [];
  gridSections = [];
  $("card-grid").replaceChildren();
  window.__cards__ = [];
  window.PickUI?.drawn();
}

function renderGrid({ notify = true } = {}) {
  const grid = $("card-grid"),
    review = window.Screens ? Screens.pane() : document.querySelector(".review-workspace"),
    scrollTop = review?.scrollTop,
    focused = document.activeElement,
    focusedCard =
      tileCard.get(focused?.closest?.(".card-tile")) || window.TableView?.cardAt(focused);
  window.WorkbenchUI?.prepare(cards);
  window.__cards__ = cards; // exposed for debugging / testing
  // The tiles of the cards that stay are used again, with the picture they
  // show: made anew, every card in sight would be blank for a moment.
  const kept = new Set();
  pauseGridPreviews();

  const visible = window.WorkbenchUI ? WorkbenchUI.filter(cards) : cards;
  const arranged = window.TableView || window.WorkbenchUI,
    grouped = arranged ? arranged.groups(visible) : [{ key: "main", cards: visible }],
    // Piles, names or rules take the place of the tiles (ui/table-view.js).
    drawn = !!window.TableView?.draws();
  const index = new Map(cards.map((card, i) => [card, i])),
    content = document.createDocumentFragment();
  gridOrder = [];
  gridSections = [];
  for (const group of drawn ? [] : grouped) {
    // Each section has rows of its own under its name. Split cards take two
    // columns and come right after the first card: the next ones then fill the
    // place they may leave at a row's end.
    const list = group.cards.filter((c) => !c.rotated);
    list.splice(
      list.length > 2 ? 1 : 0,
      0,
      ...group.cards.filter((c) => c.rotated),
    );
    const section = document.createElement("section"),
      row = document.createElement("div"),
      label = document.createElement("h3"),
      name = document.createElement("span"),
      count = document.createElement("small");
    section.className = "card-section";
    section.dataset.group = group.key;
    row.className = "card-grid";
    label.className = "section-label";
    name.textContent = group.title || t("main.section." + group.key);
    count.textContent = list.reduce((sum, c) => sum + c.qty, 0);
    label.append(name, count);
    gridSections.push({ cards: list, count });
    for (const card of list) {
      row.append(tileFor(card, index.get(card), kept));
      gridOrder.push(card);
    }
    section.append(label, row);
    content.append(section);
  }
  // A deck made card by card has its form right above the grid.
  if (!drawn && !$("card-search")?.value && !window.SessionUI?.activeDeck()?.isCustom) {
    let last = content.lastElementChild?.lastElementChild;
    if (!last) {
      last = document.createElement("div");
      last.className = "card-grid";
      content.append(last);
    }
    last.append(makeAddTile());
  }
  grid.replaceChildren(content);
  if (drawn) {
    gridOrder = grouped.flatMap((group) => group.cards);
    TableView.draw(grouped);
  }
  clearGridPreviews(kept);
  $("deck-name").textContent = deckTitle;
  $("deck-name").title = deckTitle;
  if (notify) window.SessionUI?.changed();
  else window.WorkbenchUI?.filters(cards);
  $("deck-section").classList.toggle(
    "hidden",
    cards.length === 0 && !emptyDeck,
  );
  window.PickUI?.drawn();
  if (review && scrollTop != null) review.scrollTop = scrollTop;
  if (focusedCard) focusTile(focusedCard);
}

function focusTile(card) {
  if (window.TableView?.draws()) return TableView.focus(card);
  const tile = tileOf.get(card);
  if (!tile?.isConnected) return false;
  tile.scrollIntoView({ block: "nearest" });
  tile.querySelector(".tile-open").focus({ preventScroll: true });
  return true;
}

// Counters that follow quantities and PDF inclusion, without rebuilding tiles.
function refreshGridCounts() {
  window.WorkbenchUI?.prepare(cards);
  for (const { cards: list, count } of gridSections) {
    let total = 0;
    for (const card of list) {
      total += card.qty;
      syncTile(tileOf.get(card), card);
    }
    count.textContent = total;
  }
  window.TableView?.follow();
  window.SessionUI?.changed();
}

function updateDeckStats() {
  window.SessionUI?.updateStats();
}

// After the image or the edition of a card changed: its tile and the counters.
function updateCardTile(card) {
  const tile = tileOf.get(card);
  if (tile) setCardPreview(tile.querySelector("img"), card, 0);
  refreshGridCounts();
}

// The image of a card is built by one change at a time: the last one to take
// the turn is the one that counts. The scan comparison takes turns too, but
// waits for the changes of the user (scan-quality.js).
const cardRebuilds = new WeakMap();
function takeCardTurn(card) {
  const turn = {
    isCurrent: () => cardRebuilds.get(card) === turn,
    end: () => turn.isCurrent() && cardRebuilds.delete(card),
  };
  cardRebuilds.set(card, turn);
  return turn;
}
function isCardRebuilding(card) {
  return cardRebuilds.has(card);
}

// Where an edition is among those of the card. The full catalog leaves out what
// it can replace (foil only), so a chosen one that is gone comes back.
function placePrint(card, chosen) {
  const index = card.prints.findIndex((print) => print.id === chosen.id);
  if (index >= 0) return index;
  card.prints = [...card.prints, chosen];
  return card.prints.length - 1;
}

// Repaint a card with other choices. Works on a draft, so a failure leaves
// the card as it was and edits made meanwhile (a quantity) are not lost.
async function rebuildCard(card, changes = {}) {
  const turn = takeCardTurn(card);
  try {
    const before = { ...card },
      draft = { ...before, ...changes };
    draft.faces = await buildFaces(draft);
    draft.status = computeStatus(draft);
    if (!turn.isCurrent()) return; // a newer choice took over
    for (const key of Object.keys(draft)) {
      if (draft[key] === before[key] || key === "printIndex") continue;
      if (draft[key] === undefined) delete card[key];
      else card[key] = draft[key];
    }
    // The full catalog may have arrived meanwhile, in another order.
    if (draft.printIndex !== before.printIndex) {
      card.printIndex = placePrint(card, draft.prints[draft.printIndex]);
    }
  } finally {
    turn.end();
  }
  updateCardTile(card);
}

// The editions on the two sides of a card, to tell two copies apart.
const sidesKey = (front, back) => printKey(front) + "/" + printKey(back || front);

// Use another edition, with `back` on the other side when it has one of its own.
// One that another copy of the card already uses joins the two: this entry goes
// and its quantity moves over. Returns the card that remains.
async function choosePrinting(card, chosen, back = card.backPrint) {
  const front = chosen !== card.printIndex;
  if (front) window.ScanQuality?.keep?.(card);
  const key = sidesKey(card.prints[chosen], back);
  const twin = cards.find(
    (c) =>
      c !== card &&
      c.english.oracle_id === card.english.oracle_id &&
      sidesKey(c.prints[c.printIndex], c.backPrint) === key &&
      // Two pictures for the same edition are two cards.
      CustomArt.mark(c) === CustomArt.mark(card),
  );
  if (twin) {
    window.ScanQuality?.keep?.(twin);
    twin.qty = Math.min(10000, twin.qty + card.qty);
    cards = cards.filter((c) => c !== card);
    renderGrid();
    return twin;
  }
  await rebuildCard(card, {
    printIndex: chosen,
    backPrint: back || undefined,
    ...(front ? { scanSwap: undefined, scanSoft: undefined } : {}),
  });
  return card;
}

// Lets the back have an edition of its own, starting from the one it shows, or
// makes it follow the front again.
async function setOwnBack(card, own) {
  // An edition on its way to the card is the one to start from.
  while (isCardRebuilding(card)) await sleep(30);
  if (!own) return rebuildCard(card, { backPrint: undefined });
  card.backPrint = printOn(card); // the images are the same
  window.SessionUI?.changed();
}

// Edit the texts painted over a translated card, then repaint its faces.
async function openEditDialog(card) {
  if (!printNeedsOverlay(card) || !card.overlayTexts) return false;
  const engFaces = card.english.card_faces?.length
    ? card.english.card_faces
    : [card.english];
  const wrap = $("edit-fields");
  wrap.innerHTML = "";
  const fields = card.overlayTexts.map((face, i) => {
    const engFace = engFaces[i] || card.english;
    // Offer only the fields the overlay actually paints on this face
    if (!overlayableFace(engFace)) return null; // dungeon map: nothing painted
    if (!printNeedsOverlay(asSide(card, i))) return null; // printed in the language
    const isHelper = /^Card\b/.test(engFace.type_line || "");
    const showName = true;
    const showType = !isHelper; // helper panels have no type line
    const showText = isHelper
      ? !!(HELPER_CARDS[engFace.name]?.some((look) => look.boxes) && engFace.oracle_text)
      : !!(face.text || engFace.oracle_text); // e.g. no text field on vanilla tokens
    if (!showName && !showType && !showText) return null;

    const fs = document.createElement("fieldset");
    if (card.overlayTexts.length > 1) {
      const lg = document.createElement("legend");
      lg.textContent = engFace.name || t("edit.face", { n: i + 1 });
      fs.appendChild(lg);
    }
    const mkField = (label, value, isArea) => {
      const lab = document.createElement("label");
      lab.textContent = label;
      const el = document.createElement(isArea ? "textarea" : "input");
      if (isArea) el.rows = 4;
      else el.type = "text";
      el.value = value || "";
      lab.appendChild(el);
      fs.appendChild(lab);
      return el;
    };
    const name = showName ? mkField(t("edit.name"), face.name, false) : null;
    const type = showType ? mkField(t("edit.type"), face.type, false) : null;
    const text = showText ? mkField(t("edit.text"), face.text, true) : null;
    wrap.appendChild(fs);
    return { name, type, text };
  });
  if (fields.every((f) => !f)) return false;

  const dlg = $("edit-dialog");
  const saved = await new Promise((resolve) => {
    dlg.addEventListener("close", () => resolve(dlg.returnValue === "save"), {
      once: true,
    });
    dlg.showModal();
  });
  if (!saved) return false;

  const overlayTexts = card.overlayTexts.map((face, i) => {
    const f = fields[i];
    if (!f) return face;
    return {
      ...face,
      name: f.name ? f.name.value.trim() || null : face.name,
      type: f.type ? f.type.value.trim() || null : face.type,
      text: f.text ? f.text.value.trim() || null : face.text,
    };
  });
  const [front, back] = overlayTexts.map((face) => face?.name);
  await rebuildCard(card, {
    overlayTexts,
    mtFailed: undefined, // the person wrote it
    printedName: front && back ? `${front} // ${back}` : front || card.printedName,
  });
  return true;
}
