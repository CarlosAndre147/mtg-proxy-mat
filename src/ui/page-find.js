/* The search of the browser (Ctrl+F) finds a card by the name written over its title
 * bar (edition-picker.js), and its own mark there is small. The names are kept hidden
 * until found, so the browser says at which one it stopped, and the whole card shows it. */
{
  let found = null;
  const leave = () => {
    if (!found) return;
    found.place.classList.remove("is-found");
    // Hidden again, or the browser would not say when it comes back to this one.
    if (found.layer.isConnected) found.layer.setAttribute("hidden", "until-found");
    found = null;
  };
  document.addEventListener("beforematch", (e) => {
    const layer = e.target.closest?.(".find-names"),
      place = layer?.closest(".card-tile, .pdf-slot, .spot");
    if (!place || found?.layer === layer) return;
    leave();
    found = { layer, place };
    place.classList.add("is-found");
  });
  for (const type of ["pointerdown", "keydown"])
    document.addEventListener(type, leave, true);
}
