/* Who is on the other side, chosen with the first hand on the table. The sheet has two
 * groups, because they are two questions: who to play against, which is one of them or
 * nobody, and the ghost, which goes with any. A choice is made at once, with the hand still
 * there, and what can be changed about it comes under it. */
window.PlayModeSetup = (() => {
  const { make } = PlayMenu,
    AGAINST = ["alone", "race", "horde"];

  async function choose(name) {
    const { record } = PlayUI;
    if (name !== "alone")
      try {
        await PlayModes.bring(name);
      } catch (error) {
        console.error("Modes:", error);
        return PlayNote.show(t("main.playFailed"), {
          button: t("main.tryAgain"),
          act: () => choose(name).then(PlayMenu.render),
          needs: "site",
          stay: true,
        });
      }
    // The table was left meanwhile, or the hand was kept.
    if (PlayUI.record !== record || PlayUI.game.step !== "opening") return;
    const now = PlayModes.now();
    if (now?.name === name) return;
    now?.leave();
    if (name !== "alone") await PlayModes.way(name).sit();
  }
  function picks() {
    const now = PlayModes.now()?.name || "alone",
      box = make("div", "mz-picks");
    for (const name of AGAINST) {
      const button = make("button");
      button.type = "button";
      button.dataset.kind = name;
      button.setAttribute("aria-pressed", String(name === now));
      button.append(make("i"), make("span", "", t(name === "alone" ? "play.alone" : "modes." + name)));
      button.addEventListener("click", () => choose(name).then(PlayMenu.render));
      // Who points at it is about to press it.
      if (name !== "alone")
        for (const type of ["pointerenter", "pointerdown", "focus"])
          button.addEventListener(type, () => PlayModes.bring(name).catch(() => {}), { once: true });
      box.append(button);
    }
    return box;
  }
  function rows() {
    const own = PlayModes.now()?.rows() || [],
      ghost = window.PlayGhostUI?.rows() || [];
    return [
      { title: t("modes.against") },
      { node: picks() },
      ...(own.length ? [{ rule: true }, ...own] : []),
      ...(ghost.length ? [{ rule: true }, ...ghost] : []),
    ];
  }
  // `fresh` starts another game first: the choice is made before the first hand is kept.
  function open(button, fresh = false) {
    if (fresh || PlayUI.game.step !== "opening") PlayUI.restart();
    const from = document.getElementById("play-mode"),
      { left: x, top: y, width: w, height: h } = from.getBoundingClientRect();
    PlayMenu.open({ name: t("modes.against"), at: { x, y, w, h }, under: true, focus: true, rows });
  }
  return { open, choose };
})();
