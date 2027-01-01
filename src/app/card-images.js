"use strict";

function faceImageUrls(card) {
  if (TWO_IMAGE_LAYOUTS.has(card.layout) && card.card_faces?.[0]?.image_uris) {
    return card.card_faces.map(
      (f) => f.image_uris.large || f.image_uris.normal,
    );
  }
  const uris = card.image_uris || card.card_faces?.[0]?.image_uris;
  return uris ? [uris.large || uris.normal] : [];
}

// The back shows the edition of the front until the person picks another one for
// it, kept whole in `backPrint`: the list of editions of a card comes and goes.
const printOn = (card, side = 0) =>
  (side && card.backPrint) || card.prints?.[card.printIndex];
const editionsOn = (card) =>
  card.backPrint ? [printOn(card, 0), card.backPrint] : [printOn(card, 0)];
// The card with only the edition of one side, for what reads a single one.
function asSide(card, side) {
  if (!card.backPrint) return card;
  const one = { ...card, backPrint: undefined };
  return side ? { ...one, prints: [card.backPrint], printIndex: 0 } : one;
}
// The scans of a card, each side from its own edition.
const cardImageUrls = (card) =>
  faceImageUrls(printOn(card)).map((url, side) =>
    side && card.backPrint ? faceImageUrls(card.backPrint)[side] || url : url,
  );
const isLowRes = (print) =>
  !!print.image_status && print.image_status !== "highres_scan";

// The place of a card takes the color of its frame.
function tintFor(place, card) {
  const face = card.english || card.card || {};
  Slots.tint(place, face.colors || face.card_faces?.[0]?.colors, face.type_line);
}

// Native scan memory runtime. Keep the original print URL as the durable
// face; cropping and JPEG encoding happen at PDF time.
function canUseNativeFaces(entry) {
  const print = entry.prints?.[entry.printIndex];
  if (!print || !entry.english || entry.rotated) return false;
  return !printNeedsOverlay(entry);
}

function preferNormalCardPrints(entry) {
  const selected = entry.prints?.[entry.printIndex];
  if (!selected) return;
  const eligible = ProxyCore.preferNonfoilPrints(
    entry.prints,
    editionsOn(entry).map((print) => print.id),
  );
  if (eligible.length === entry.prints.length) return;
  entry.prints = eligible;
  entry.printIndex = eligible.indexOf(selected);
}

function normalizeImageDeck(deck) {
  for (const entry of deck?.cards || []) {
    preferNormalCardPrints(entry);
    // A card with the person's own picture keeps the faces painted for it.
    if (entry.customArt && entry.plainFaces) continue;
    // Legacy snapshots omit private scan-verification flags. A corrected
    // localized raster may therefore look native after reload; keep it.
    if (entry.overlayTexts && !entry.forceEnglish && !entry.nativeFaces)
      continue;
    if (!canUseNativeFaces(entry)) continue;
    const urls = cardImageUrls(entry);
    if (!urls.length || urls.some((url) => !url)) continue;
    entry.faces = urls;
    entry.lowResScan = editionsOn(entry).some(isLowRes);
    entry.nativeFaces = true;
  }
  return deck;
}

function cardPreviewUrl(card, face = 0) {
  if (!card.nativeFaces) return card.faces[face];
  const print = printOn(card, face);
  const uris =
    TWO_IMAGE_LAYOUTS.has(print.layout) && print.card_faces?.[0]?.image_uris
      ? print.card_faces[face]?.image_uris
      : print.image_uris || print.card_faces?.[0]?.image_uris;
  return uris?.normal || card.faces[face];
}

window.CardImageRuntime = { normalizeDeck: normalizeImageDeck };

// Releasing src outside the viewport lets the browser discard decoded
// surfaces. Only URL strings remain in the card state; scrolling restores
// the same viewed face. A margin avoids visible loading during normal scroll.
// Card images stay hidden behind a skeleton until they finish loading. The
// class is reset only when the source really changes, since reassigning the
// same URL fires no new load event.
function showImageSource(img, url) {
  const current = img.getAttribute ? img.getAttribute("src") : img.src;
  if (current === url) return;
  const place = img.parentElement,
    hadAnother = !!img.classList?.contains("is-loaded");
  window.Slots?.end(place);
  img.classList?.remove("is-failed", "is-instant");
  img.src = url;
  // Already downloaded: it is simply there, with nothing to wait for.
  if (img.complete && img.naturalWidth)
    return img.classList?.add("is-loaded", "is-instant");
  window.Slots?.wait(place);
  // The picture before it only leaves if this one takes long.
  const leave = () => img.classList?.remove("is-loaded");
  if (!hadAnother) return leave();
  setTimeout(() => {
    if (img.getAttribute("src") === url && !img.complete) leave();
  }, window.Slots?.SOON);
}
function dropImageSource(img) {
  window.Slots?.end(img.parentElement);
  img.classList?.remove("is-loaded", "is-failed", "is-instant");
  img.removeAttribute("src");
}
if (
  typeof document !== "undefined" &&
  typeof document.addEventListener === "function" &&
  typeof HTMLImageElement === "function"
) {
  document.addEventListener(
    "load",
    (e) => {
      if (!(e.target instanceof HTMLImageElement)) return;
      e.target.classList.add("is-loaded");
      e.target.classList.remove("is-failed");
    },
    true,
  );
  document.addEventListener(
    "error",
    (e) => {
      if (e.target instanceof HTMLImageElement && e.target.getAttribute("src"))
        e.target.classList.add("is-failed");
    },
    true,
  );
}
const gridPreviewImages = new Set();
const gridPreviewSources = new WeakMap();
// Tiles use content-visibility, so the observer watches each tile (always
// laid out) rather than its image (skipped while offscreen).
const gridPreviewTargets = new WeakMap(),
  gridPreviewTarget = new WeakMap(); // and the other way
let gridHeld = false;
const showGridPreview = (img, url) => gridHeld || showImageSource(img, url);
// On a phone the page scrolls with the cards (styles/phone-table.css).
const gridScrollsPage =
  typeof matchMedia === "function"
    ? matchMedia("(max-width: 479px), (max-width: 700px) and (min-height: 501px)")
    : null;
const watchGrid = () =>
  typeof IntersectionObserver === "undefined"
    ? null
    : new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const img = gridPreviewTargets.get(entry.target) || entry.target;
            const state = gridPreviewSources.get(img);
            if (!state) continue;
            // A grid put away for the sheets or the history is not a card that
            // scrolled out: it keeps its pictures for when it comes back.
            if (!entry.isIntersecting && entry.boundingClientRect?.width === 0) continue;
            state.visible = entry.isIntersecting;
            if (state.visible) showGridPreview(img, state.url);
            else dropImageSource(img);
          }
        },
        // The grid scrolls inside the review pane, which would clip any
        // margin set on the viewport.
        {
          root:
            typeof document === "undefined" || gridScrollsPage?.matches
              ? null
              : document.querySelector(".review-workspace"),
          rootMargin: "600px 0px",
        },
      );
let gridPreviewObserver = watchGrid();
gridScrollsPage?.addEventListener?.("change", () => {
  gridPreviewObserver?.disconnect();
  gridPreviewObserver = watchGrid();
  for (const img of gridPreviewImages) gridPreviewObserver?.observe(gridPreviewTarget.get(img) || img);
});

function setCardPreview(img, card, face = 0) {
  const state = gridPreviewSources.get(img) || { visible: true };
  state.url = cardPreviewUrl(card, face);
  gridPreviewSources.set(img, state);
  if (state.visible) showGridPreview(img, state.url);
}

function watchCardPreview(img, target = img) {
  if (!gridPreviewObserver) return;
  const state = gridPreviewSources.get(img);
  state.visible = false;
  dropImageSource(img);
  gridPreviewImages.add(img);
  gridPreviewTargets.set(target, img);
  gridPreviewTarget.set(img, target);
  gridPreviewObserver.observe(target);
  img.addEventListener("focus", () => {
    state.visible = true;
    showGridPreview(img, state.url);
  });
}

// A tile that stays when the grid is built again is watched again, and keeps the
// picture it shows: taken and given back, the picture would blink.
function rewatchCardPreview(img, target = img) {
  gridPreviewImages.add(img);
  gridPreviewObserver?.observe(target);
}
// Stops watching every picture of the grid. Those in `kept` stay as they are;
// the others give their picture back.
function clearGridPreviews(kept = null) {
  if (!kept) gridPreviewObserver?.disconnect();
  for (const img of gridPreviewImages) {
    if (kept?.has(img)) continue;
    const state = gridPreviewSources.get(img);
    if (state) state.visible = false;
    dropImageSource(img);
    gridPreviewImages.delete(img);
  }
}
// While the game covers the grid, the pictures that are still on their way leave the line
// to those of the game, and no other is asked for.
function holdGridPreviews(on) {
  gridHeld = on;
  for (const img of gridPreviewImages) {
    const state = gridPreviewSources.get(img);
    if (on) {
      if (!img.complete) dropImageSource(img);
    } else if (state?.visible) showImageSource(img, state.url);
  }
}
function pauseGridPreviews() {
  gridPreviewObserver?.disconnect();
}
