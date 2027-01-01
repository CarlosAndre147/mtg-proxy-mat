/* The next spell of the stack, on a slip of paper beside the yellow button. The ones under it are the
 * cards themselves, which show their names and have their own menu. To resolve one only sends the
 * card to where it goes. What its text does is done by the person, with the tools of the table.
 *
 *   render()      what waits now, in its place
 *   take()        resolves the one on top, as its button
 *   isTop(id)     whether a spell is the next to resolve
 *   nameOf(id)    what was cast, which may be the spell beside a creature
 *   clear()       the game is over, or another one begins */
window.PlayStack = (() => {
  const root = document.getElementById("play-mat"),
    T = PlayTable,
    P = PlayGhostPlace,
    { make, ownClicks } = PlayMenu;
  let drawn = "", // what the slip shows
    stood = null; // where it lies, and for what sizes
  const slip = ownClicks(make("div", "play-cast")),
    say = make("p", "sr-only");
  slip.setAttribute("role", "group");
  slip.hidden = true;
  say.setAttribute("role", "status");
  root.querySelector(".play-stage").after(slip, say);

  const game = () => PlayUI.game,
    stack = () => game().seats[0].zones.stack,
    isTop = (id) => stack().at(-1) === id;
  function nameOf(id) {
    const card = game().cards[id],
      face = PlayGame.faceOf(game(), card);
    return card.cast?.beside ? face.beside.name : face.name;
  }
  const take = () => !slip.hidden && stack().length && PlayMoves.resolve(stack().at(-1));

  function artOf({ def, side }) {
    const art = make("i", "play-cast-art");
    art.ariaHidden = "true";
    art.append(...PlayLog.cropOf(game().defs[def], side || 0));
    return art;
  }
  function rowOf(id) {
    const row = make("div", "play-cast-row"),
      name = nameOf(id),
      yes = make("button", "is-yes", t("play.resolve"));
    yes.type = "button";
    yes.setAttribute("aria-label", `${name}. ${yes.textContent}`);
    yes.setAttribute("aria-keyshortcuts", "O");
    // Whoever was on it with the keyboard goes on from the one that took its place.
    yes.addEventListener("click", () => {
      const held = document.activeElement === yes && yes.matches(":focus-visible");
      PlayMoves.resolve(id);
      if (held) (slip.querySelector(".is-yes") || root).focus({ preventScroll: true });
    });
    row.append(artOf(game().cards[id]), make("b", "", name), yes);
    return row;
  }

  const shape = () => {
    const { how, W } = T.boxes();
    return how === "lying" ? "lying" : how === "upright" && W <= 760 ? "strip" : "beside";
  };
  const isSeen = (el) => el.checkVisibility() && el.offsetWidth,
    boxOf = (el) => {
      const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect();
      return { x, y, w, h };
    },
    boxesOf = (what) => [...root.querySelectorAll(what)].filter(isSeen).map(boxOf);

  function render() {
    if (!PlayUI.isOpen()) return;
    const how = shape(),
      // The cards being looked at are before this, and so is a question of the ghost where there is
      // only one place for both.
      waits = PlayPiles.isLooking() || (how !== "beside" && boxesOf(".gh-slip").length > 0);
    if (!stack().length || waits) return hide();
    const top = stack().at(-1),
      state = JSON.stringify([uiLang, how, top, nameOf(top)]),
      fresh = slip.hidden;
    if (state !== drawn || fresh) {
      drawn = state;
      slip.dataset.how = how;
      slip.replaceChildren(rowOf(top));
      say.textContent = nameOf(top);
    }
    slip.hidden = false;
    if (fresh) slip.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: "linear" });
    place(how);
  }
  function hide() {
    slip.hidden = true;
    say.textContent = drawn = "";
    stood = null;
  }
  /* Over the yellow button, or as near to it as there is a place with nothing under it. It stays
   * there until something comes to lie under it. On a phone it has its own place: over the foot
   * of the piles, and on its side over the graveyard and the exile (play-panels.css). */
  function place(how) {
    slip.style.cssText = "";
    if (how === "lying") return;
    const turns = boxOf(root.querySelector(".play-turns"));
    if (how === "strip") {
      slip.style.bottom = Math.round(root.getBoundingClientRect().bottom - turns.y + 4) + "px";
      return;
    }
    const w = slip.offsetWidth,
      h = slip.offsetHeight,
      sizes = [innerWidth, innerHeight, w, h].join(),
      others = boxesOf(
        ".mz-card, [data-keep-clear], [data-under-bar], .gh-slip, .gh-attack, .gh-card, .play-bar, .play-life, .play-turns, .play-tools, .play-panel",
      );
    for (const [id, { place }] of T.items)
      if (place && ["battlefield", "stack", "hand"].includes(T.zoneOf(id))) others.push(P.around(place));
    if (stood?.sizes !== sizes || others.some((box) => P.shared(box, { ...stood, w, h })))
      stood = {
        sizes,
        ...P.aside({
          area: { x: 6, y: 6, w: innerWidth - 12, h: innerHeight - 12 },
          w,
          h,
          want: { x: turns.x + turns.w - w, y: turns.y - h - 14 },
          others,
          light: boxesOf(".play-place, .mz-spot, .mz-name"),
        }),
      };
    slip.style.left = Math.round(stood.x) + "px";
    slip.style.top = Math.round(stood.y) + "px";
  }
  return { render, take, isTop, nameOf, clear: hide };
})();
