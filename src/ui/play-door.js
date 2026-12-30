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

  function bring(name) {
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

  // Against the horde, at the level of the last time. A game against it that was left there
  // goes on, and one already going without it starts over, which Undo takes back.
  async function sit() {
    await bring("play-horde");
    if (!PlayUI.isOpen() || PlayUI.game.horde) return;
    if (PlayUI.game.step !== "opening") PlayUI.restart();
    await PlayModeSetup.choose(PlayResult.lastLevel() || "normal");
  }
  // It is also what a button does, and then what comes says nothing of a way of playing.
  async function open({ mode } = {}) {
    if (opening) return;
    opening = true;
    try {
      if (!window.PlayUI) await bring("play");
      hideStatus();
      await PlayUI.enter();
      if (mode === "horde") await sit();
    } catch (error) {
      console.error("Play:", error);
      setStatus(t("main.playFailed"), null, true, () => open({ mode }));
    } finally {
      opening = false;
    }
  }
  const buttons = document.querySelectorAll("[data-play-open]");
  for (const button of buttons) {
    button.addEventListener("click", open);
    // Who points at the button is about to press it.
    for (const type of ["pointerenter", "pointerdown", "focus"])
      button.addEventListener(type, () => window.PlayUI || bring("play").catch(() => {}), { once: true });
  }
  opens("play", buttons);

  /* ---- From a page that asks for the game ---- */

  // A deck written down with the way to play it (core/loads.js) opens the game as soon as it
  // is on the table, in front of who waited for it.
  const SOON = 10 * 60e3,
    asked = (load) => load?.play && Date.now() - load.at < SOON;
  async function start({ id, failedEntries: missing = [] }, mode) {
    if (SessionUI.activeDeck()?.id !== id || document.documentElement.dataset.view !== "table") return;
    await open({ mode });
    if (missing.length && window.PlayUI?.isOpen())
      PlayNote.show(t("status.donefailed", { n: missing.length, list: missing.map(({ name }) => name).join(", ") }), { stay: true });
  }
  document.addEventListener("deckimport", ({ detail }) => {
    const [deck] = detail.decks,
      load = Loads.get(deck.id);
    if (!asked(load) || !deck.cards.length || SessionUI.isQuiet()) return;
    document.addEventListener("sessionfree", () => setTimeout(() => start(deck, load.play)), { once: true });
  });
  if (Loads.list().some(asked)) bring("play").catch(() => {});

  // With the deck already on the table the address says it: #play=horde.
  function sitByAddress() {
    if (!/^#play=horde\b/.test(location.hash)) return;
    if (!window.PlayUI?.isOpen() || PlayUI.isBusy()) return void setTimeout(sitByAddress, 50);
    history.replaceState(history.state, "", location.pathname + location.search + "#play");
    sit().catch((error) => {
      console.error("Play:", error);
      PlayNote.show(t("main.playFailed"));
    });
  }
  sitByAddress();
  return { open, bring, opens };
})();
