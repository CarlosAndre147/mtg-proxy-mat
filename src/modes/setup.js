/* Who is on the other side, chosen with the first hand on the table: nobody, or the horde
 * and how hard it is. A choice is made at once, with the hand still there, and the last
 * level of each deck is remembered. The cards of the horde are a small file of the site
 * (data/horde-zombies.json, written by scripts/update-horde.mjs), kept in this browser so
 * that the next game does not need the network. */
window.PlayModeSetup = (() => {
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
  async function choose(level) {
    if (!level) return void (game().horde && PlayUI.act({ type: "horde", do: "leave" }));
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
  const pick = (kind, text, on, act) => {
    const button = make("button");
    button.type = "button";
    button.dataset.kind = kind;
    button.setAttribute("aria-pressed", String(on));
    button.append(make("i"), make("span", "", text));
    button.addEventListener("click", () => act().then(PlayMenu.render));
    return button;
  };
  function rows() {
    const now = game(),
      level = levelOf(now),
      levels = H.levelsFor(now),
      picks = make("div", "mz-picks"),
      list = make("div", "mz-levels");
    picks.append(
      pick("alone", t("play.alone"), !level, () => choose(null)),
      pick("horde", t("horde.zombies"), !!level, () => choose(level || PlayResult.lastLevel() || "normal")),
    );
    if (!level) return [{ title: t("horde.against") }, { node: picks }];
    for (const name of LEVELS) {
      const button = make("button");
      button.type = "button";
      if (name === level) button.setAttribute("aria-current", "true");
      button.append(make("span", "", t("horde.level." + name)), make("small", "", t("horde.levelN", levels[name])));
      button.addEventListener("click", () => choose(name).then(PlayMenu.render));
      list.append(button);
    }
    const best = PlayResult.bestOf(level);
    return [
      { title: t("horde.against") },
      { node: picks },
      { rule: true },
      { node: list },
      best && { node: make("p", "mz-best", t("horde.record", { n: best })) },
    ];
  }
  // `fresh` starts another game first: the choice is made before the first hand is kept.
  function open(button, fresh = false) {
    if (fresh || game().step !== "opening") PlayUI.restart();
    const from = document.getElementById("play-mode"),
      { left: x, top: y, width: w, height: h } = from.getBoundingClientRect();
    ready().catch(() => {});
    PlayMenu.open({ name: t("horde.against"), at: { x, y, w, h }, under: true, focus: true, rows });
  }
  return { open, levelOf, choose, ready };
})();
