/* What the person does to one card of the other side: its menu, by the right button, a finger
 * or the keyboard, and hanging an aura or an equipment of theirs from it. */
window.PlayTheirs = (() => {
  const H = PlayHorde,
    S = PlayStage,
    M = PlayMoves,
    root = document.getElementById("play-mat"),
    LONG = 380; // ms of a finger still on it, for when a tap chooses who it is blocked by
  const now = () => PlayUI.game,
    isIn = (id, seat) => now().seats[seat]?.zones.battlefield.includes(id),
    isCreature = (id) => isIn(id, H.HORDE) && PlayGame.isCreature(now(), now().cards[id]);

  function rows(id) {
    if (!isCreature(id)) return null;
    const by = H.keptBy(now(), id),
      hold = (on) => () => PlayUI.act({ type: "horde", do: "hold", ids: [id], on });
    if (!by) return [{ text: t("horde.hold"), act: hold(true) }];
    if (by === id) return [{ text: t("horde.free"), act: hold(false) }];
    return [{ text: t("horde.keptBy", { name: PlayWords.nameOf(now(), by) }), off: true }];
  }
  // It answers whether there was a menu to open. A click of the mouse already makes the card
  // large; a finger has only the menu, which then shows it too.
  function open(id, { at, focus = false, read = false } = {}) {
    const item = S.item(id);
    if (!item || now().step === "opening") return false;
    const { x, y, width: w, height: h } = item.el.getBoundingClientRect(),
      from = at || { x, y, w, h };
    // Hanging from its card, it is still the person's.
    if (isIn(id, H.PERSON)) return (PlayCardMenu.open(id, from, focus), true);
    if (!isCreature(id)) return false;
    // It waits for the person, as when they touch a card of their own.
    if (PlayHordeUI.state.running) PlayHordeUI.pause();
    PlayBig.close();
    const card = now().cards[id];
    item.el.classList.add("is-current");
    PlayMenu.open({
      name: PlayWords.nameOf(now(), id),
      card: read ? { def: PlayGame.defOf(now(), card), side: card.side } : null,
      rows: () => rows(id),
      at: from,
      focus,
      onClose: () => item.el.classList.remove("is-current"),
    });
    return true;
  }
  const tap = (el, e) => /touch|pen/.test(e.pointerType) && open(el.dataset.horde, { read: true });

  // Where a dragged card would hang.
  function dropAt(id, x, y) {
    const { cards } = now(),
      ids = PlayGroup.of(id),
      zone = PlayTable.zoneOf(id);
    if (!ids.every((each) => !cards[each].down && M.canAttach(each))) return null;
    const item = S.line().find(({ id: each, place }) => {
      const { w } = place;
      return isIn(each, H.HORDE) && Math.abs(x - place.x) < w * 0.5 && Math.abs(y - place.y) < w * 0.7;
    });
    return item
      ? {
          zone: "battlefield",
          host: item.id,
          el: item.el,
          action:
            zone === "battlefield"
              ? { type: "attach", ids, to: item.id }
              : { type: "move", ids, zone: "battlefield", on: item.id },
        }
      : null;
  }

  /* ---- The events ---- */

  let press = null,
    held = false; // the finger opened the menu, and lifting it is not a tap on what is there now
  const cardOf = (e) => e.target.closest(".mz-card:not([data-in='library'])"),
    lift = () => (clearTimeout(press?.timer), (press = null));
  addEventListener("pointerdown", () => (held = false), true);
  S.layer.addEventListener("pointerdown", (e) => {
    lift();
    const id = cardOf(e)?.dataset.horde;
    if (!id || e.pointerType === "mouse" || PlayPointer.isAiming()) return;
    press = { x: e.clientX, y: e.clientY, timer: setTimeout(() => (held = open(id, { read: true })), LONG) };
  });
  S.layer.addEventListener("pointermove", (e) => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 9) lift();
  });
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, lift, true);
  addEventListener(
    "click",
    (e) => {
      if (!held) return;
      held = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  S.layer.addEventListener(
    "click",
    (e) => {
      const card = cardOf(e);
      if (!card || !PlayPointer.isAiming()) return;
      e.stopPropagation();
      PlayPointer.aimAt(card.dataset.horde);
    },
    true,
  );
  S.layer.addEventListener("contextmenu", (e) => {
    const card = cardOf(e);
    if (!card || (e.pointerType && e.pointerType !== "mouse") || PlayUI.isBusy()) return;
    e.preventDefault();
    if (open(card.dataset.horde, { at: { x: e.clientX, y: e.clientY } })) e.stopPropagation();
  });
  root.addEventListener("keydown", (e) => {
    const card = cardOf(e);
    if (!card || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!/^(m|ContextMenu)$/i.test(e.key) && !(e.key === "F10" && e.shiftKey)) return;
    e.preventDefault();
    open(card.dataset.horde, { focus: true });
  });

  return { open, tap, dropAt };
})();
