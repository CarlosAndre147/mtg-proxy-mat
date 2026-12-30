/* The ghost in the sheet of who to play against (setup.js): off, or how hard it is, and which
 * answers it may have. It is here before anybody chooses it; the rules, the cards and what is
 * seen on the table come when it is turned on, and add their doors to this same object
 * (ghost-ui.js). */
window.PlayGhostUI = (() => {
  const { make, icon } = PlayMenu,
    KEPT = "proxy-mat-ghost",
    LEVELS = ["off", "easy", "normal", "hard"],
    icons = {
      spot: "M18 12a6 6 0 1 1-12 0a6 6 0 1 1 12 0M12 3v5M12 16v5M3 12h5M16 12h5",
      wipe: "M3.5 8h4v8h-4zM10 8h4v8h-4zM16.5 8h4v8h-4zM4 20.5L20 3.5",
      counter: "M20 12a8 8 0 1 1-16 0a8 8 0 1 1 16 0M6.34 6.34l11.32 11.32",
      hand: "M7 3h10v10.5H7zM12 16v5M9.5 18.5L12 21l2.5-2.5",
      hate: "M6 20.5V9.5a6 6 0 0 1 12 0v11M3.5 20.5h17M12 8v7M9.5 10.5h5",
      attack: "M5 4l11.5 11.5M19 4L7.5 15.5M14 19l5-5M10 19l-5-5M17 17l3 3M7 17l-3 3",
    },
    game = () => PlayUI.game;

  // The last choice, which is where it starts the next time.
  const kept = () => {
    try {
      return JSON.parse(localStorage.getItem(KEPT)) || {};
    } catch {
      return {};
    }
  };
  function remember(more) {
    try {
      localStorage.setItem(KEPT, JSON.stringify({ ...kept(), ...more }));
    } catch {}
  }
  async function choose(level = kept().level || "normal") {
    const { ghost } = game(),
      { record } = PlayUI;
    if (level === (ghost?.level || "off")) return;
    if (level === "off") return void PlayUI.act({ type: "ghost", level: null });
    try {
      await PlayModes.bring("ghost");
    } catch (error) {
      console.error("Ghost:", error);
      return PlayNote.show(t("main.playFailed"), {
        button: t("main.tryAgain"),
        act: () => choose(level).then(PlayMenu.render),
        needs: "site",
        stay: true,
        kind: "ghost",
      });
    }
    // The table was left meanwhile.
    if (PlayUI.record !== record) return;
    remember({ level });
    PlayUI.act({ type: "ghost", level, off: game().ghost?.off || kept().off || [] });
  }
  function toggle(kind) {
    const { off } = game().ghost,
      next = off.includes(kind) ? off.filter((each) => each !== kind) : [...off, kind];
    remember({ off: next });
    PlayUI.act({ type: "ghost", off: next });
  }
  function rows() {
    const { ghost } = game(),
      levels = make("div", "gh-levels"),
      kinds = make("div", "gh-kinds");
    for (const level of LEVELS) {
      const button = make("button", "", t("ghost.level." + level));
      button.type = "button";
      button.setAttribute("aria-pressed", String((ghost?.level || "off") === level));
      button.addEventListener("click", () => choose(level).then(PlayMenu.render));
      levels.append(button);
    }
    if (ghost)
      for (const kind of Object.keys(icons)) {
        const button = make("button");
        button.type = "button";
        button.setAttribute("aria-pressed", String(!ghost.off.includes(kind)));
        button.innerHTML = icon(icons[kind]);
        button.append(make("span", "", t("ghost.kind." + kind)));
        button.addEventListener("click", () => (toggle(kind), PlayMenu.render()));
        kinds.append(button);
      }
    return [{ title: t("ghost.name") }, { node: levels }, ...(ghost ? [{ node: kinds }] : [])];
  }
  // In the middle of a game, from the menu of the table.
  function menu() {
    const { left: x, top: y, width: w, height: h } = document.getElementById("play-more").getBoundingClientRect();
    PlayMenu.open({ name: t("ghost.name"), at: { x, y, w, h }, under: true, focus: true, rows });
  }
  return {
    icons,
    rows,
    choose,
    title: () => game().ghost && t("ghost.short"),
    more: () => (game().ghost && game().step === "play" ? [{ text: t("ghost.name"), act: menu }] : []),
  };
})();
