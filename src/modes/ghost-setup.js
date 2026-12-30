/* The choices of the ghost: how hard it is and which answers it may have. They are
 * on the table before a game (play/lobby.js) and in its menu during one. The rules, the cards
 * and what is seen on the table come when it is turned on, and add their doors to this same
 * object (ghost-ui.js). */
window.PlayGhostUI = (() => {
  const { make, choice } = PlayMenu,
    icons = {
      spot: "M18 12a6 6 0 1 1-12 0a6 6 0 1 1 12 0M12 3v5M12 16v5M3 12h5M16 12h5",
      wipe: "M3.5 8h4v8h-4zM10 8h4v8h-4zM16.5 8h4v8h-4zM4 20.5L20 3.5",
      counter: "M20 12a8 8 0 1 1-16 0a8 8 0 1 1 16 0M6.34 6.34l11.32 11.32",
      hand: "M7 3h10v10.5H7zM12 16v5M9.5 18.5L12 21l2.5-2.5",
      hate: "M6 20.5V9.5a6 6 0 0 1 12 0v11M3.5 20.5h17M12 8v7M9.5 10.5h5",
      attack: "M5 4l11.5 11.5M19 4L7.5 15.5M14 19l5-5M10 19l-5-5M17 17l3 3M7 17l-3 3",
    },
    game = () => PlayUI.game;

  // `ghost` has the level, or "off", and the kinds that are left out; `set` takes a new one.
  function parts({ ghost: { level, off }, set, levels: list = PlayPlan.GHOSTS }) {
    const levels = choice({
        name: "play-ghost",
        label: t("ghost.name"),
        value: level,
        options: list.map((value) => ({ value, text: t("ghost.level." + value) })),
        change: (value) => set({ level: value }),
      }),
      kinds = make("div", "gh-kinds");
    for (const kind of Object.keys(icons)) {
      const line = make("label"),
        box = make("input");
      Object.assign(box, { type: "checkbox", disabled: level === "off", checked: level !== "off" && !off.includes(kind) });
      box.addEventListener("change", () => set({ off: box.checked ? off.filter((each) => each !== kind) : [...off, kind] }));
      line.append(box, make("span", "", t("ghost.kind." + kind)));
      kinds.append(line);
    }
    return { levels, kinds };
  }
  // In the middle of a game.
  async function change({ level = game().ghost?.level, off }) {
    const { record } = PlayUI,
      way = PlayPlan.wayOf(game());
    if (level === "off") PlayUI.act({ type: "ghost", level: null });
    else {
      try {
        await PlayModes.bring("ghost");
      } catch (error) {
        console.error("Ghost:", error);
        return PlayNote.show(t("main.playFailed"), {
          button: t("main.tryAgain"),
          act: () => change({ level, off }),
          needs: "site",
          stay: true,
            });
      }
      // The table was left meanwhile.
      if (PlayUI.record !== record) return;
      PlayUI.act({ type: "ghost", level, off: off || game().ghost?.off || PlayPlan.ghosts()[way].off });
    }
    const { ghost } = game();
    PlayPlan.remember({
      ghost: PlayPlan.withGhost(PlayPlan.ghosts(), way, { on: !!ghost, ...(ghost && { level: ghost.level, off: ghost.off }) }),
    });
    PlayMenu.render();
  }
  function open() {
    const { left: x, top: y, width: w, height: h } = document.getElementById("play-more").getBoundingClientRect();
    PlayMenu.open({
      name: t("ghost.name"),
      at: { x, y, w, h },
      under: true,
      focus: true,
      kind: "ghost",
      rows() {
        const { levels, kinds } = parts({
          ghost: game().ghost || { level: "off", off: PlayPlan.ghosts()[PlayPlan.wayOf(game())].off },
          set: change,
          levels: ["off", ...PlayPlan.GHOSTS],
        });
        const title = make("h3", "", t("ghost.name"));
        title.append(PlayHint.mark(() => t("ghost.name"), () => t("ghost.about")));
        return [{ node: title }, { node: levels }, { node: kinds }];
      },
    });
  }
  return {
    icons,
    parts,
    more: () => (game().step === "play" ? [{ text: t("ghost.name"), act: open }] : []),
  };
})();
