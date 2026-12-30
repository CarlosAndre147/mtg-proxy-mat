/* One card large enough to be read. */
window.PlayBig = (() => {
  const root = document.getElementById("play-mat");
  let box = null,
    shown = null;
  const make = () => {
    box = PlayMenu.make("div", "play-big");
    box.append(PlayMenu.make("div", "play-menu-card"));
    root.append(box);
    BackStep.opened(layer);
  };
  function show(id) {
    const game = PlayUI.game,
      card = game.cards[id];
    if (!card || (PlayTable.zoneOf(id) === "library" && !game.seats[0].topOpen)) return;
    read(id, PlayGame.defOf(game, card), card.side, PlayTable.item(id)?.place);
  }
  // Any card, of the game or not. `at` is where it is, and it is shown away from there.
  function read(key, def, side = 0, at = null) {
    if (!box) make();
    if (shown === key) return;
    shown = key;
    PlayImages.fill(box.firstChild, def, side, true);
    box.setAttribute("role", "img");
    box.setAttribute("aria-label", def.faces[side].name);
    box.classList.toggle("is-right", !!at && at.x < innerWidth / 2);
  }
  function close() {
    if (!box) return false;
    box.remove();
    box = shown = null;
    BackStep.closed(layer);
    return true;
  }
  const layer = { close: () => void close(), isOpen: () => !!box };
  // While it is open, it shows whatever the mouse passes over.
  return { show, read, close, isOpen: () => !!box, follow: (id) => box && id && show(id) };
})();
