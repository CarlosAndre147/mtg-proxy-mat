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
    if (!box) make();
    if (shown === id) return;
    shown = id;
    PlayImages.fill(box.firstChild, PlayGame.defOf(game, card), card.side, true);
    box.setAttribute("role", "img");
    box.setAttribute("aria-label", PlayWords.nameOf(game, id));
    // Away from the card it shows.
    const at = PlayTable.item(id)?.place;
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
  return { show, close, isOpen: () => !!box, follow: (id) => box && id && show(id) };
})();
