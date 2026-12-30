/* A coin and dice. The result is drawn on the mat for a moment and stays in the history. */
window.PlayLuck = (() => {
  const root = document.getElementById("play-mat"),
    { make } = PlayMenu;
  const COMMON = [6, 20];
  // What each one looks like from above, in a square of 100.
  const SHAPE = {
    2: '<circle cx="50" cy="50" r="46"/><circle cx="50" cy="50" r="39"/>',
    6: '<rect x="8" y="8" width="84" height="84" rx="12"/>',
    20: '<path d="M50 3 91 26.500V73.500L50 97 9 73.500V26.500Z"/><path d="M50 16 80 69H20ZM50 3v13M91 26.500 50 16 9 26.500M91 26.500 80 69 91 73.500M9 26.500 20 69 9 73.500M80 69 50 97 20 69"/>',
    any: '<path d="M50 4 94 50 50 96 6 50Z"/>',
  };
  let sides = 20, // the last one, thrown again with its key
    own = 10,
    shown = null,
    timer = 0;

  const die = (n) => t("play.die", { n });
  const say = (sides, n) =>
    sides === 2 ? t(n === 1 ? "play.heads" : "play.tails") : t("play.rolled", { die: die(sides), n });
  function roll(n = sides) {
    sides = n;
    PlayUI.act({ type: "roll", sides });
    show(sides, PlayUI.game.rolled.results[0]);
  }
  function show(sides, n) {
    clear();
    const { field } = PlayTable.boxes();
    shown = make("div", "play-roll");
    shown.setAttribute("aria-hidden", "true");
    shown.style.left = field.x + field.w / 2 + "px";
    shown.style.top = field.y + field.h / 2 + "px";
    const face = make("div", "is-" + sides);
    face.innerHTML = `<svg viewBox="0 0 100 100">${SHAPE[sides] || SHAPE.any}</svg>`;
    face.append(make("b", "", sides === 2 ? "" : n));
    shown.append(face, make("p", "", say(sides, n)));
    root.append(shown);
    const mine = shown;
    timer = setTimeout(() => {
      const away = mine.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: "forwards" });
      away.onfinish = () => mine.remove();
    }, 1900);
    if (PlayTable.isCalm()) return void shown.animate([{ opacity: 0 }, { opacity: 1 }], 140);
    // Thrown from the hand, it turns less and less and stops with its number up.
    const S = "cubic-bezier(0.15, 0.7, 0.25, 1)";
    face.animate(
      sides === 2
        ? [
            { transform: "perspective(400px) translateY(90px) rotateX(0) scale(0.7)", opacity: 0 },
            { transform: "perspective(400px) translateY(-46px) rotateX(720deg) scale(1.16)", opacity: 1, offset: 0.5 },
            { transform: "perspective(400px) translateY(0) rotateX(1440deg) scale(1)" },
          ]
        : [
            { transform: "translate(-90px, 120px) rotate(-420deg) scale(0.7)", opacity: 0 },
            { opacity: 1, offset: 0.25 },
            { transform: "none" },
          ],
      { duration: 460, easing: S },
    );
    // Its number and its name come when it is about to stop.
    for (const el of [face.lastChild, shown.lastChild])
      el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.62 }, { opacity: 1 }], 460);
  }
  // One card of the hand, chosen by luck: its menu opens, and what happens to it is up to who
  // plays.
  function card() {
    PlayUI.act({ type: "pick" });
    const { record } = PlayUI,
      [id] = record.toldAt(record.at - 1).find(({ what }) => what === "pick")?.ids || [];
    if (id) PlayCardMenu.open(id);
  }
  function menu(button) {
    const { left: x, top: y, width: w, height: h } = button.getBoundingClientRect();
    PlayMenu.open({
      name: t("play.luck"),
      at: { x, y, w, h },
      under: true,
      focus: true,
      rows: () => [
        { text: t("play.coin"), act: () => roll(2) },
        ...COMMON.map((n) => ({ text: die(n), act: () => roll(n) })),
        { rule: true },
        {
          steps: {
            text: t("play.sides"),
            value: own,
            change: (by) => (own = Math.max(3, Math.min(100, own + by))),
          },
        },
        { text: die(own), act: () => roll(own) },
        PlayUI.game.seats[0].zones.hand.length && PlayUI.game.step === "play" && { rule: true },
        PlayUI.game.seats[0].zones.hand.length &&
          PlayUI.game.step === "play" && { text: t("play.randomCard"), act: card },
      ],
    });
  }
  function clear() {
    clearTimeout(timer);
    shown?.remove();
    shown = null;
  }
  return { roll, menu, say, clear };
})();
