/* The ways to play against something: a horde, and later a race and a ghost. Each one comes
 * only when somebody chooses it, or when a saved game needs it (the templates marked
 * `play-…` at the end of index.html). The table asks here, at a few doors, whether the way
 * of playing has something of its own to do; with nobody on the other side every door is
 * closed and the table is what it was.
 *
 *   main(id), tap(id)        a card was clicked or touched: true when it was taken
 *   dropAt(id, x, y)         where a dragged card would go: { key, run } or nothing
 *   dropEnd()                the drag is over
 *   turn()                   the yellow button: true when it was taken
 *   undo(record)             how far one undo goes, as a function, or nothing
 *   acted(told, before), went(), refresh(), entered(), resized(), inset(), shut() */
window.PlayModes = (() => {
  const coming = new Map();
  function bring(name) {
    if (!coming.has(name))
      coming.set(
        name,
        new Promise((resolve, reject) => {
          const template = document.querySelector(`[data-later="play-${name}"]`),
            parts = document.importNode(template.content, true),
            files = [...parts.querySelectorAll("script[src], link")];
          const waits = files.map(
            (file) =>
              new Promise((done, fail) => {
                file.onload = done;
                file.onerror = () => fail(Error(file.src || file.href));
                if (file.src) file.async = false; // in the order they come
              }),
          );
          const added = [...parts.children];
          document.body.append(parts);
          Promise.all(waits).then(resolve, (error) => {
            coming.delete(name);
            for (const el of added) el.remove();
            reject(error);
          });
        }),
      );
    return coming.get(name);
  }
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
  button.addEventListener("click", () =>
    bring("horde").then(
      () => PlayModeSetup.open(button),
      (error) => {
        console.error("Modes:", error);
        PlayNote.show(t("main.playFailed"));
      },
    ),
  );
  return it;
})();
