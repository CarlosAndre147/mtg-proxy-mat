/* The counters of the players, in sight: what the person has is on a key by the life, and what
 * the other side has is on its library. The key opens the numbers of everybody at the table. */
window.PlayMarks = (() => {
  const key = document.getElementById("play-marks"),
    brief = document.getElementById("play-marks-now"), // by the life, where the key is put away
    { make } = PlayMenu;
  const ALWAYS = ["poison", "energy", "experience"], // the ones that have a row before there is any
    OTHER = ["rad", "ticket"],
    PERSON = 0;
  const now = () => PlayUI.game,
    had = (counters, kind) => (Object.hasOwn(counters, kind) ? counters[kind] : 0),
    // In the order of the menu, and those with a name of their own after them.
    held = (counters) =>
      [...new Set([...ALWAYS, ...OTHER, ...Object.keys(counters)])].filter((kind) => had(counters, kind) > 0),
    deadly = (kind, n) => kind === "poison" && n >= PlayFormats.POISON;

  // Writes them in a place, and what changed is felt.
  function show(place, counters) {
    const old = new Map([...place.children].map((el) => [el.dataset.kind, el.lastChild.textContent]));
    place.replaceChildren(
      ...held(counters).map((kind) => {
        const n = had(counters, kind),
          el = make("span", "play-mark"),
          sign = PlaySigns.make(kind);
        el.dataset.kind = kind;
        el.classList.toggle("is-full", deadly(kind, n));
        el.append(sign || make("i", "", PlayWords.player(kind)), make("b", "", n));
        return el;
      }),
    );
    for (const el of place.children) {
      const before = old.get(el.dataset.kind);
      if (old.size && before !== el.lastChild.textContent) PlayTable.beat(el.lastChild);
    }
  }
  const said = (counters) => held(counters).map((kind) => `${PlayWords.player(kind)} ${had(counters, kind)}`);
  function render() {
    const { counters } = now().seats[PERSON];
    show(key.lastElementChild, counters);
    key.classList.toggle("has-marks", !!key.lastElementChild.childElementCount);
    show(brief, counters);
    brief.hidden = !brief.childElementCount;
    for (const el of [key, brief]) el.setAttribute("aria-label", [t("play.marks"), ...said(counters)].join(", "));
  }

  /* ---- The numbers ---- */

  // Everybody who can have them. The other side comes from the way of playing.
  const sides = () => [
    {
      name: t("play.you"),
      counters: now().seats[PERSON].counters,
      kinds: ALWAYS,
      give: (kind, by) => PlayUI.act({ type: "player", kind, by, seat: PERSON }),
    },
    ...PlayModes.marks(),
  ];
  function open(at) {
    let page = null; // the side that gets one that is not there yet
    const { left: x, top: y, width: w, height: h } = (at?.getBoundingClientRect ? at : key).getBoundingClientRect();
    PlayMenu.open({
      name: t("play.marks"),
      kind: "marks",
      at: { x, y, w, h },
      under: true,
      focus: matchMedia("(pointer: fine)").matches,
      rows() {
        const all = sides(),
          grows = PlayOffers.growing(now());
        if (page != null && all[page]) return others(all[page], () => (page = null));
        return [
          ...all.flatMap((side, i) => [
            { rule: true },
            all.length > 1 && { title: side.name },
            ...[...new Set([...side.kinds, ...held(side.counters)])].map((kind) => ({
              steps: {
                text: PlayWords.player(kind),
                sign: PlaySigns.known(kind),
                value: had(side.counters, kind),
                full: deadly(kind, had(side.counters, kind)),
                change: (by) => side.give(kind, by),
              },
            })),
            !side.closed && { text: t("play.otherCounter"), page: "on", stay: true, act: () => (page = i) },
          ]),
          grows && { rule: true },
          grows && { text: t("play.proliferateAll"), stay: true, same: true, act: () => PlayUI.act(grows) },
        ];
      },
    });
  }
  function others(side, back) {
    const give = (kind) => (back(), side.give(kind, 1)),
      form = make("form", "play-own"),
      field = make("input"),
      add = make("button", "keycap", t("add.btn"));
    field.type = "text";
    field.maxLength = 24;
    field.placeholder = field.ariaLabel = t("play.ownCounter");
    form.append(field, add);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const typed = field.value.trim();
      if (!typed) return;
      give(PlayWords.playerKind(typed, Object.keys(side.counters)));
      PlayMenu.render(true);
    });
    return [
      { text: t("play.back"), page: "back", stay: true, act: back },
      { rule: true },
      ...[...ALWAYS, ...OTHER]
        .filter((kind) => !side.kinds.includes(kind) && !had(side.counters, kind))
        .map((kind) => ({ text: PlayWords.player(kind), stay: true, act: () => give(kind) })),
      { node: form },
    ];
  }
  key.addEventListener("click", () => open());
  brief.addEventListener("click", () => open(brief));
  return { render, show, said, open };
})();
