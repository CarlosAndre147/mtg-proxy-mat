/* The way into the game. Its page, styles and scripts are only taken out of the template
 * at the end of index.html when somebody is about to play, so the table does not wait
 * for them, and the same goes for each way of playing. By the address (#play) the game is
 * already in the page. */
window.PlayDoor = (() => {
  // Looked for when it is needed: served from the source, this file runs before the template is read.
  const partOf = (name) => {
    const parts = document.importNode(document.querySelector(`[data-later="${name}"]`).content, true);
    return { parts, files: [...parts.querySelectorAll("script[src], link")] };
  };
  const coming = new Map(),
    here = new Set(),
    doors = [];
  let opening = false;

  /* Where the game is: at #play in the page of the table, or at an address of its own, /play,
   * which is the same page with nothing but the game (site/generate.cjs). From there, going
   * to the table is going to another page. */
  const { page, home: start } = document.documentElement.dataset,
    isPage = page === "play",
    isAsked = () => isPage || /^#play\b/.test(location.hash),
    home = () => (isPage ? start : location.pathname),
    // With a deck of the table, or of the ones that were only played.
    addressOf = (id) => location.pathname + location.search + (isPage ? (id ? "#deck=" + id : "") : "#play" + (id ? "&deck=" + id : ""));

  function bring(name) {
    // Opened by its address the game came with the page, and a second one would run over it.
    if (isHere(name)) return Promise.resolve();
    if (!coming.has(name))
      coming.set(
        name,
        new Promise((resolve, reject) => {
          const { parts, files } = partOf(name);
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
          Promise.all(waits).then(
            () => {
              here.add(name);
              tellNeeds();
              resolve();
            },
            (error) => {
              coming.delete(name);
              for (const el of added) el.remove();
              Reconnect.doubt();
              reject(error);
            },
          );
        }),
      );
    return coming.get(name);
  }

  // What opens a part needs the site while its files are neither here nor kept in the
  // browser (offline/limits.js).
  const isHere = (name) => here.has(name) || (name === "play" && !!window.PlayUI);
  async function isKept(name) {
    try {
      const found = await Promise.all(partOf(name).files.map(({ src, href }) => caches.match(src || href)));
      return found.every(Boolean);
    } catch {
      return false;
    }
  }
  async function tellNeeds() {
    for (const { name, buttons } of doors) {
      const needs = isHere(name) || (await isKept(name)) ? "" : "site";
      for (const button of buttons) button.dataset.needs = needs;
    }
  }
  function opens(name, buttons) {
    doors.push({ name, buttons });
    tellNeeds();
  }
  document.addEventListener("connectionchange", tellNeeds);

  // The table before a game. A button says nothing of who to play against.
  async function open() {
    if (opening) return;
    opening = true;
    try {
      if (!window.PlayUI) await bring("play");
      hideStatus();
      await PlayUI.enter();
    } catch (error) {
      console.error("Play:", error);
      setStatus(t("main.playFailed"), null, true, open);
    } finally {
      opening = false;
    }
  }
  const buttons = document.querySelectorAll("[data-play-open]");
  for (const button of buttons) {
    button.addEventListener("click", () => open());
    // Who points at the button is about to press it.
    for (const type of ["pointerenter", "pointerdown", "focus"])
      button.addEventListener(type, () => window.PlayUI || bring("play").catch(() => {}), { once: true });
  }
  opens("play", buttons);

  // The address says it too, with the deck and who to play against: #play=horde&deck=ID, or the
  // open deck of the table without one. The game reads it (play-ui.js) once it is here.
  addEventListener("hashchange", () => {
    if (!isAsked()) return;
    bring("play").catch((error) => {
      console.error("Play:", error);
      setStatus(t("main.playFailed"));
    });
  });
  return { open, bring, opens, isPage, isAsked, home, addressOf };
})();
