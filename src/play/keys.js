/* One key for what is done often. A key acts on the card under the mouse, or on the one
 * with the focus. The arrows go from card to card. */
window.PlayKeys = (() => {
  const M = PlayMoves,
    T = PlayTable,
    root = document.getElementById("play-mat");
  let last = null, // the card with the focus
    pressed = 0;
  const byKeys = () =>
    document.activeElement?.classList.contains("play-card") && document.activeElement.matches(":focus-visible");
  const current = () => {
    const id = byKeys()
      ? document.activeElement.dataset.card
      : PlayPointer.hover || document.activeElement?.dataset?.pick || null;
    return id && T.zoneOf(id) ? id : PlayGroup.list()[0] || null;
  };
  const inField = (id) => T.zoneOf(id) === "battlefield";

  const page = (id, name) =>
    inField(id) && (name !== "gives" || PlayGame.strengthOf(PlayUI.game, PlayUI.game.cards[id])) && PlayCardMenu.open(id, null, true, false, name);

  // [key, words, what it does with the card, whether it needs one]
  const CARD = {
    t: (id) => inField(id) && M.tap(id),
    f: (id) => T.zoneOf(id) !== "library" && M.flip(id),
    v: (id) => inField(id) && M.down(id),
    c: (id) => inField(id) && M.count(id, "+1/+1", 1),
    C: (id) => inField(id) && M.count(id, "+1/+1", -1),
    k: (id) => inField(id) && M.clone(id),
    a: (id) =>
      inField(id) &&
      (PlayUI.game.cards[id].on ? PlayUI.act({ type: "attach", ids: [id], to: null }) : PlayPointer.aim(id)),
    b: (id) => M.send(id, "battlefield"),
    h: (id) => M.send(id, "hand"),
    g: (id) => M.send(id, "graveyard"),
    e: (id) => M.send(id, "exile"),
    y: (id) => M.send(id, "library", "top"),
    z: (id) => M.send(id, "library", "bottom"),
    m: (id) => PlayCardMenu.open(id, null, true),
    w: (id) => inField(id) && PlayGroup.toggle(id),
    i: (id) => page(id, "kinds"),
    A: (id) => page(id, "gives"),
    Y: (id) => PlayCardMenu.open(id, null, true, false, "nth"),
    Z: (id) => PlayCardMenu.tuck(id),
    H: (id) => PlayUI.game.cards[id].commander && M.send(id, "command"),
    T: (id) => inField(id) && PlayCardMenu.settle(id),
    K: (id) => PlayUI.makesTokens(id) && PlaySideMenus.tokens(null, id),
    "/": (id) => inField(id) && PlayCardMenu.openSize(id),
  };
  const TABLE = {
    d: () => M.draw(),
    u: () => PlayUI.act({ type: "untap" }),
    n: () => M.turn(),
    p: () => M.forward(),
    P: () => M.back(),
    s: () => M.shuffle(),
    l: () => PlaySideMenus.library(boxOf("library"), true),
    q: () => PlayPiles.open("library"),
    x: () => PlaySideMenus.tokens(document.getElementById("play-tokens")),
    "+": () => PlayUI.act({ type: "life", by: 1 }),
    "=": () => PlayUI.act({ type: "life", by: 1 }),
    "-": () => PlayUI.act({ type: "life", by: -1 }),
    r: () => PlayLuck.roll(),
    M: () => PlayMarks.open(),
    j: () => PlayLog.open(),
    o: () => PlaySuggest.take(),
    "?": () => PlaySideMenus.keys(),
  };
  const boxOf = (zone) => T.boxes()[zone];
  const list = () => [
    ["D", t("play.key.draw")],
    ["U", t("play.key.untapAll")],
    ["P", t("play.key.phase")],
    ["Shift P", t("play.key.phaseBack")],
    ["N", t("play.pass")],
    ["S", t("play.shuffle")],
    ["Q", t("play.search")],
    ["L", t("play.key.libraryMenu")],
    ["X", t("play.tokens")],
    ["+ \u2212", t("play.life")],
    ["R", t("play.again")],
    ["Shift M", t("play.marks")],
    ["O", t("play.do.take")],
    ["J", t("play.log")],
    ["Ctrl Z", t("play.undo")],
    ["Ctrl Shift Z", t("play.redo")],
    ["Enter", t("play.play")],
    ["T", `${t("play.tap")} / ${t("play.untap")}`],
    ["F", t("play.flip")],
    ["V", t("play.turnDown")],
    ["C", t("play.key.counter")],
    ["Shift C", t("play.key.counterOff")],
    ["I", t("play.otherCounter")],
    ["/", t("art.stats")],
    ["Shift A", t("play.give")],
    ["Shift T", t("play.settle")],
    ["A", t("play.attach")],
    ["K", t("play.clone")],
    ["Shift K", t("play.makeToken")],
    ["W", t("play.several")],
    ["Ctrl A", t("play.key.all")],
    ["B", PlayWords.zone("battlefield")],
    ["H", PlayWords.zone("hand")],
    ["G", PlayWords.zone("graveyard")],
    ["E", PlayWords.zone("exile")],
    ["Y", t("play.toTop")],
    ["Z", t("play.toBottom")],
    ["Shift Y", t("play.toNth")],
    ["Shift Z", t("play.shuffleIn")],
    ["Shift H", PlayWords.zone("command")],
    ["M", t("play.key.menu")],
    ["Space", t("play.key.big")],
  ];

  /* ---- From card to card ---- */

  // One card of each place is reached with Tab; the arrows do the rest.
  function rove() {
    const first = new Map();
    for (const [id, { el }] of T.items) {
      const zone = T.zoneOf(id);
      el.tabIndex = -1;
      const seen = first.get(zone);
      if (!seen || id === last || (seen !== last && before(id, seen))) first.set(zone, id);
    }
    for (const id of first.values()) T.item(id).el.tabIndex = 0;
  }
  const before = (a, b) => {
    const [one, two] = [T.item(a).place, T.item(b).place];
    return Math.abs(one.y - two.y) > 20 ? one.y < two.y : one.x < two.x;
  };
  function step(id, dx, dy) {
    const { place: own } = T.item(id),
      { hand } = T.boxes(),
      // A raised card of the hand is still counted from the hand.
      from = T.zoneOf(id) === "hand" ? { x: own.x, y: Math.max(own.y, hand.y + hand.h / 2) } : own;
    let best = null;
    for (const [each, { place, held, leaving }] of T.items) {
      if (each === id || held || leaving) continue;
      const along = (place.x - from.x) * dx + (place.y - from.y) * dy,
        aside = Math.abs((place.x - from.x) * dy) + Math.abs((place.y - from.y) * dx);
      // Up from the hand is the battlefield, never the next card of the fan.
      if (
        along < 4 ||
        (T.zoneOf(each) === T.zoneOf(id) && (T.zoneOf(id) === "library" || (dy && T.zoneOf(id) === "hand")))
      )
        continue;
      const cost = along + aside * 2.6;
      if (!best || cost < best.cost) best = { cost, id: each };
    }
    return best?.id;
  }
  function focus(id) {
    last = id;
    T.item(id)?.el.focus({ preventScroll: true, focusVisible: true });
    rove();
  }
  root.addEventListener("focusin", (e) => {
    const id = e.target.dataset?.card;
    if (!id) return;
    last = id;
    if (T.zoneOf(id) === "hand" && e.target.matches(":focus-visible")) T.raise(id);
  });
  root.addEventListener("focusout", (e) => {
    if (e.target.dataset?.card === T.raised && !PlayPointer.hover) T.raise(null);
  });

  /* ---- The keyboard ---- */

  // While the photo of the playmat is being placed, the keys are for it.
  function printing(e) {
    const back = (e.ctrlKey || e.metaKey) && /^z$/i.test(e.key);
    if (back) PlayMat.undo();
    else if (e.key === "Escape") PlayMat.close();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function down(e) {
    if (!PlayUI.isOpen()) return;
    const typing = e.target.matches?.('input:not([type="checkbox"]):not([type="range"]), textarea, select');
    if (PlayMat.isOpen()) return printing(e);
    if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key)) {
      if (typing) return;
      // The table has its own undo, which the game does not touch.
      e.preventDefault();
      e.stopImmediatePropagation();
      return e.shiftKey || /y/i.test(e.key) ? PlayUI.redo() : PlayUI.undo();
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && /^a$/i.test(e.key) && !typing) {
      e.preventDefault();
      if (PlayUI.game.step === "play" && !PlayMenu.isOpen()) PlayGroup.set(PlayUI.game.seats[0].zones.battlefield);
      return;
    }
    if (e.key === "Escape") {
      // The names offered under a field go away before what the field is in.
      if (e.target.closest?.("form")?.querySelector(".found-cards:popover-open")) return e.preventDefault();
      if (PlayChoose.isOn()) PlayChoose.stop();
      else if (PlayPointer.isAiming()) PlayPointer.aim(null);
      else if (PlayPointer.isDragging()) PlayPointer.cancel();
      else if (!PlayBig.close() && !PlayMenu.close() && !PlaySwap.close() && !PlayPiles.close() && !PlayLog.close())
        T.isOpen ? T.unfold(false) : PlaySuggest.close() || PlayGroup.clear();
      return e.preventDefault();
    }
    if (typing || e.ctrlKey || e.metaKey || e.altKey || PlayUI.isBusy()) return;
    if (PlayMenu.isOpen() || PlaySwap.isOpen()) return;
    const id = current(),
      onCard = byKeys(),
      control = e.target.closest?.("button, input, a");
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (arrow) {
      if (control && !e.target.dataset?.pick) return;
      e.preventDefault();
      if (e.target.dataset?.pick) return inList(e.target, arrow);
      const next = onCard
        ? step(id, ...arrow)
        : last && T.item(last)
          ? last
          : [...T.items.keys()].find((each) => T.item(each).el.tabIndex === 0 && T.zoneOf(each) === "hand") ||
            T.items.keys().next().value;
      return next && focus(next);
    }
    if (e.key === "Enter" || e.key === " ") {
      if (control) return;
      e.preventDefault();
      if (e.repeat) return;
      if (e.key === " ") {
        if (PlayBig.isOpen()) return PlayBig.close();
        pressed = performance.now();
        return id && PlayBig.show(id);
      }
      if (PlayPointer.isAiming()) return PlayPointer.aimAt(id);
      if (PlayUI.game.step === "opening")
        return id && T.zoneOf(id) === "hand"
          ? void PlayOpening.choose(id)
          : id && T.zoneOf(id) === "sideboard" && !PlayUI.game.cards[id].companion
            ? M.sideboard()
            : PlayOpening.take();
      return id && after(id, () => M.main(id));
    }
    if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
      e.preventDefault();
      return id && PlayCardMenu.open(id, null, true);
    }
    if (PlayUI.game.step === "opening") return;
    if (!e.repeat && PlayModes.key?.(e.key.toLowerCase())) return e.preventDefault();
    const key = e.key.length === 1 ? (e.shiftKey ? e.key : e.key.toLowerCase()) : e.key,
      run = CARD[key] || CARD[key.toLowerCase()];
    if (TABLE[key]) {
      e.preventDefault();
      if (e.repeat && !/[+=-]/.test(key)) return;
      return TABLE[key]();
    }
    if (run && id) {
      e.preventDefault();
      if (!e.repeat) after(id, () => run(id));
    }
  }
  // The focus stays where the card was when it goes to another place.
  function after(id, act) {
    const near = byKeys() && (step(id, 1, 0) || step(id, -1, 0)),
      zone = T.zoneOf(id);
    act();
    if (near && T.zoneOf(id) !== zone && !PlayMenu.isOpen()) focus(T.item(near) ? near : id);
  }
  function inList(el, [dx, dy]) {
    const all = [...(el.closest(".play-list") || el.parentElement).querySelectorAll("[data-pick]")],
      across = all.filter((each) => each.offsetTop === all[0].offsetTop).length;
    all[all.indexOf(el) + dx + dy * across]?.focus();
  }
  // Held, the large card is a glance; pressed once, it stays.
  function up(e) {
    if (e.key === " " && PlayBig.isOpen() && performance.now() - pressed > 350) PlayBig.close();
  }
  addEventListener("keydown", down, true);
  addEventListener("keyup", up, true);
  return { list, rove };
})();
