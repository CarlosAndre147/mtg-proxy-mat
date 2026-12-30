/* The ways to play against something: a horde, and later a race and a ghost. Each one comes
 * only when somebody chooses it, or when a saved game needs it (the templates marked
 * `play-…` at the end of index.html). The table asks here, at a few doors, whether the way
 * of playing has something of its own to do; with nobody on the other side every door is
 * closed and the table is what it was.
 *
 *   main(id), tap(id)        a card was clicked or touched: true when it was taken
 *   aims(id, x, y)           a dragged card stays there and only points: true when it does
 *   dropAt(id, x, y)         where a dragged card would go: { key, run } or nothing
 *   dropEnd()                the drag is over
 *   more()                   rows for the menu of the table
 *   zoneOf(id)               where a card of the other side lies, or nothing for any other
 *   item(id), items()        that card as it is drawn, and all of them
 *   strengthOf(game, card)   its size, with what the others give to it
 *   cardRows(id, zone, parts), cardMore(id)   the rows of its menu, and of the page with more
 *   step()                   the yellow button: true when it was taken
 *   turn()                   the small one beside it, which passes the turn: the same
 *   away()                   whose turn it is, while it is not the person's: the phases wait
 *   undo(record)             how far one undo goes, as a function, or nothing
 *   acted(told, before), went(), refresh(), entered(), resized(), inset(), shut() */
window.PlayModes = (() => {
  const bring = (name) => PlayDoor.bring("play-" + name);
  const it = {
    bring,
    // What a saved game needs before its records are played again.
    ready: (saved) =>
      saved?.last?.horde || saved?.records?.some((record) => record.type === "horde")
        ? bring("horde")
        : Promise.resolve(),
  };
  // Who is on the other side, chosen with the first hand on the table.
  const button = document.getElementById("play-mode");
  function choose() {
    bring("horde").then(
      // Whoever kept the hand meanwhile is already playing.
      () => PlayUI.isOpen() && PlayUI.game.step === "opening" && PlayModeSetup.open(button),
      (error) => {
        console.error("Modes:", error);
        PlayNote.show(t("main.playFailed"), { button: t("main.tryAgain"), act: choose, needs: "site", stay: true });
      },
    );
  }
  button.addEventListener("click", choose);
  PlayDoor.opens("play-horde", [button]);
  return it;
})();
