/* The ways to play against something: a race, a horde, and a ghost that goes with any of
 * them or with none. Each one comes only when somebody chooses it, or when a saved game
 * needs it (the templates marked `play-…` at the end of index.html; `play-modes` is what
 * they share). The table asks here, at a few doors, whether a way of playing has something
 * of its own to do; with nobody on the other side every door is closed and the table is
 * what it was.
 *
 *   main(id), tap(id)        a card was clicked or touched: true when it was taken
 *   key(name)                a key was pressed: true when it was taken
 *   dropAt(id, x, y)         where a dragged card would go: { key, run } or nothing
 *   dropEnd()                the drag is over
 *   more()                   rows for the menu of the table
 *   turn()                   the yellow button: true when it was taken
 *   away()                   whose turn it is, while it is not the person's: the phases wait
 *   undo(record)             how far one undo goes, as a function, or nothing
 *   acted(told, before), went(), refresh(), entered(), resized(), inset(), shut()
 *
 * All of them may be missing. With more than one way at the table, the first that takes
 * something keeps it, and what is only told is told to all. Beside the doors, the sheet
 * where they are chosen (modes/setup.js) uses:
 *
 *   name                     "race", as in its template and in the game: game.race
 *   title()                  what the button of the opening says, or nothing while it is off
 *   rows()                   its rows in the sheet, while it is on
 *   sit(), leave()           puts it at the table and takes it away
 *
 * The ghost is not among those one plays against, so it does not come through `add`: it is
 * `window.PlayGhostUI`, with the same doors and with `rows()` for the group it has in the
 * sheet. Its rows are there before it is chosen, so they are a small file in `play-modes`,
 * and what they need is brought by `PlayModes.bring("ghost")`. */
window.PlayModes = (() => {
  const against = [],
    // It is asked first: what it holds out is over everything else on the table.
    ways = () => (window.PlayGhostUI ? [window.PlayGhostUI, ...against] : against);
  const bring = (name) => PlayDoor.bring("play-modes").then(() => PlayDoor.bring("play-" + name));
  const it = {
    bring,
    add: (way) => void against.push(way),
    way: (name) => against.find((way) => way.name === name) || null,
    // Who is on the other side now, the ghost aside.
    now: () => against.find((way) => way.title()) || null,
    // What a saved game needs before its records are played again.
    ready: (saved) =>
      Promise.all(
        ["race", "horde", "ghost"]
          .filter((name) => saved?.last?.[name] || saved?.records?.some((record) => record.type === name))
          .map(bring),
      ),
    more: () => ways().flatMap((way) => way.more?.() || []),
    refresh() {
      const names = [...against, window.PlayGhostUI].map((way) => way?.title?.()).filter(Boolean),
        text = names.join(" + ") || t("play.alone"),
        label = button.querySelector("span");
      if (label.textContent !== text) label.textContent = text;
      for (const way of ways()) way.refresh?.();
    },
  };
  for (const door of ["main", "tap", "key", "dropAt", "turn", "away", "undo"])
    it[door] = (...about) => {
      for (const way of ways()) {
        const taken = way[door]?.(...about);
        if (taken) return taken;
      }
      return null;
    };
  for (const door of ["dropEnd", "acted", "went", "entered", "resized", "inset", "shut"])
    it[door] = (...about) => {
      for (const way of ways()) way[door]?.(...about);
    };

  // Who is on the other side, chosen with the first hand on the table.
  const button = document.getElementById("play-mode");
  function choose() {
    PlayDoor.bring("play-modes").then(
      // Whoever kept the hand meanwhile is already playing.
      () => PlayUI.isOpen() && PlayUI.game.step === "opening" && PlayModeSetup.open(button),
      (error) => {
        console.error("Modes:", error);
        PlayNote.show(t("main.playFailed"), { button: t("main.tryAgain"), act: choose, needs: "site", stay: true });
      },
    );
  }
  button.addEventListener("click", choose);
  PlayDoor.opens("play-modes", [button]);
  return it;
})();
