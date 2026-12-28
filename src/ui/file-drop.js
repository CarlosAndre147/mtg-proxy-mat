"use strict";

/* Files dropped or pasted on the page: a picture goes to the card it lands on,
 * or to the open one, and a deck file is opened. */
(() => {
  const dialog = $("card-dialog"),
    stage = $("card-face");
  const carriesFiles = (e) => e.dataTransfer?.types.includes("Files");
  const decksIn = (list) =>
    [...list].filter((f) => /\.json$/i.test(f.name) || f.type === "application/json");
  let marked = null;
  function mark(target) {
    if (target === marked) return;
    marked?.classList.remove("is-drop-target");
    marked = target;
    marked?.classList.add("is-drop-target");
  }
  // While another dialog is open nothing behind it takes a picture.
  const placeOf = (e) => {
    if (dialog.open) return stage;
    if (document.querySelector("dialog[open]")) return null;
    return e.target.closest?.(".card-tile") || null;
  };

  // A click on a card that moves a little is a drag for the browser, and its own picture
  // would come back as a file. Rows that change places are still dragged by theirs.
  addEventListener("dragstart", (e) => {
    if (e.target.localName === "img" && !e.target.closest('[draggable="true"]')) e.preventDefault();
  });
  addEventListener("dragover", (e) => {
    if (!carriesFiles(e)) return;
    // Without this the browser would leave the page to show the file.
    e.preventDefault();
    const kinds = [...e.dataTransfer.items].map((item) => item.type),
      place = placeOf(e),
      takes = !sessionBusy() && (place || !kinds.some((k) => k.startsWith("image/")));
    e.dataTransfer.dropEffect = takes ? "copy" : "none";
    mark(takes ? place : null);
  });
  addEventListener("dragleave", (e) => {
    if (!e.relatedTarget) mark(null);
  });
  addEventListener("drop", (e) => {
    if (!carriesFiles(e)) return;
    e.preventDefault();
    const place = placeOf(e);
    mark(null);
    if (sessionBusy()) return;
    const files = e.dataTransfer.files,
      decks = decksIn(files),
      photo = CustomArtUI.imageIn(files);
    if (decks.length && !dialog.open) return SessionUI.openFiles(decks);
    if (!photo || !place) return;
    if (!dialog.open) CardDetail.open(tileCard.get(place));
    CardDetail.takePicture(photo);
  });
  addEventListener("paste", (e) => {
    const photo = CustomArtUI.imageIn(e.clipboardData?.files);
    if (!photo || !dialog.open || sessionBusy()) return;
    e.preventDefault();
    CardDetail.takePicture(photo);
  });
})();
