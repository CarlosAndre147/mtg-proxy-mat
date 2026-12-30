/* How hard the horde is, chosen in the sheet of who to play against (setup.js). The last
 * level of each deck is remembered. The cards of the horde are a small file of the site
 * (data/horde-zombies.json, written by scripts/update-horde.mjs), kept in this browser so
 * that the next game does not need the network. */
window.PlayHordeSetup = (() => {
  const H = PlayHorde,
    KEPT = "proxy-mat-horde-cards",
    LEVELS = ["easy", "normal", "hard", "original"],
    { make } = PlayMenu;
  let deck = null,
    coming = null;

  async function cards() {
    try {
      const answer = await fetch("/data/horde-zombies.json");
      if (!answer.ok) throw Error(answer.status);
      const list = await answer.json();
      try {
        localStorage.setItem(KEPT, JSON.stringify(list));
      } catch {}
      return list;
    } catch (error) {
      const kept = localStorage.getItem(KEPT);
      if (!kept) throw error;
      return JSON.parse(kept);
    }
  }
  const ready = () =>
    (coming ||= cards().then(
      (list) => (deck = H.deckOf("zombies", list)),
      (error) => ((coming = null), Promise.reject(error)),
    ));

  const game = () => PlayUI.game;
  // The name of the level a game is on, or nothing for one that was set by hand.
  function levelOf(now = game()) {
    if (!now.horde) return null;
    const levels = H.levelsFor(now);
    return LEVELS.find((name) => JSON.stringify(levels[name]) === JSON.stringify(now.horde.set)) || "own";
  }
  async function choose(level = PlayResult.lastLevel() || "normal") {
    const { record } = PlayUI;
    try {
      await ready();
    } catch (error) {
      console.error("Horde:", error);
      Reconnect.doubt();
      return PlayNote.show(t("horde.noCards"), {
        button: t("main.tryAgain"),
        act: () => choose(level),
        needs: "site",
        stay: true,
        kind: "horde-cards",
      });
    }
    // The table was left, or the game is already under way with nobody on the other side.
    if (PlayUI.record !== record || game().turn > 1) return;
    PlayResult.remember(level);
    PlayUI.act({ type: "horde", do: "sit", deck, set: H.levelsFor(game())[level] });
    PlayImages.ahead(Object.values(deck.defs));
  }
  function rows() {
    const now = game(),
      level = levelOf(now),
      levels = H.levelsFor(now),
      list = make("div", "mz-levels");
    for (const name of LEVELS) {
      const button = make("button");
      button.type = "button";
      if (name === level) button.setAttribute("aria-current", "true");
      button.append(make("span", "", t("horde.level." + name)), make("small", "", t("horde.levelN", levels[name])));
      button.addEventListener("click", () => choose(name).then(PlayMenu.render));
      list.append(button);
    }
    const best = PlayResult.bestOf(level);
    return [{ node: list }, best && { node: make("p", "mz-best", t("horde.record", { n: best })) }];
  }
  return { levelOf, choose, rows };
})();
