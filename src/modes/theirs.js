/* What the person does to the cards of the other side. They have the menu that the person's
 * own cards have (play/card-menu.js), with the rows that are here, and they are chosen
 * together like those (play/group.js). An aura or an equipment is hung from one here too. */
window.PlayTheirs = (() => {
  const H = PlayHorde,
    S = PlayStage,
    M = PlayMoves,
    root = document.getElementById("play-mat"),
    ZONES = ["battlefield", "graveyard", "stack"],
    LONG = 380; // ms of a finger still on it, for when a tap chooses who it is blocked by
  const now = () => PlayUI.game,
    zones = () => (now()?.horde && now().seats[H.HORDE]?.zones) || null,
    // Where it lies, for one that the person can do something to.
    zoneOf = (id) => ZONES.find((zone) => zones()?.[zone].includes(id)) || null,
    isCreature = (id) => zoneOf(id) === "battlefield" && PlayGame.isCreature(now(), now().cards[id]),
    creatures = () => (zones()?.battlefield || []).filter(isCreature),
    cardsOf = (ids) => ids.map((id) => now().cards[id]);

  // Under the control of the person, wherever it was. It leaves from its place here.
  const take = (ids) => () =>
    PlayUI.act(
      { type: "move", ids, zone: "battlefield", seat: H.PERSON },
      { from: new Map(ids.flatMap((id) => (S.item(id) ? [[id, S.item(id).place]] : []))) },
    );
  function holds(ids) {
    const by = new Map(ids.map((id) => [id, H.keptBy(now(), id)])),
      hold = (text, those, on) =>
        those.length && { text: t(text), act: () => PlayUI.act({ type: "horde", do: "hold", ids: those, on }) },
      [only] = by.values();
    return [
      hold(
        "horde.hold",
        ids.filter((id) => !by.get(id)),
        true,
      ),
      hold(
        "horde.free",
        ids.filter((id) => by.get(id) === id),
        false,
      ),
      ids.length === 1 &&
        only &&
        only !== ids[0] && { text: t("horde.keptBy", { name: PlayWords.nameOf(now(), only) }), off: true },
    ];
  }
  function everyone() {
    const all = creatures();
    return all.length > 0 && { text: t("horde.all"), act: () => PlayGroup.set(all) };
  }
  // One that chance chooses, which is how the horde chooses.
  function anyone() {
    const all = creatures();
    return (
      all.length > 1 && {
        text: t("horde.any"),
        act() {
          PlayUI.act({ type: "pick", ids: all });
          const { record } = PlayUI;
          PlayGroup.set(record.toldAt(record.at - 1).find(({ what }) => what === "pick").ids);
        },
      }
    );
  }
  // The rows of its menu, made of the same parts as those of the person's cards.
  function rows(id, zone, { ways, counters, size, sized, goes }) {
    const ids = PlayGroup.of(id),
      to = ways(id, zone),
      mine = { text: t("horde.take"), act: take(ids) };
    if (zone !== "battlefield")
      return [
        ...(zone === "graveyard" && !PlayCards.isSpell(M.faceOf(id).type)
          ? [mine, { text: t("horde.raise"), act: () => PlayUI.act({ type: "move", ids, zone: "battlefield", seat: H.HORDE }) }]
          : []),
        ...to,
      ];
    const alive = ids.filter(isCreature);
    return [
      ...(alive.length ? holds(alive) : []),
      mine,
      ids.length === 1 && { text: t("play.several"), act: () => PlayGroup.toggle(id) },
      ids.length === 1 && everyone(),
      goes("more", t("play.more")),
      ...to,
      { rule: true },
      ...counters(id),
      goes("kinds", t("play.otherCounter")),
      ...(sized(ids) ? [{ rule: true }, ...size(id), goes("gives", t("play.give"))] : []),
    ];
  }
  // At the top of the page with what few cards ask for.
  function more(id) {
    const ids = PlayGroup.of(id);
    return [
      { text: cardsOf(ids).every((card) => card.tapped) ? t("play.untap") : t("play.tap"), act: () => M.tap(id) },
      {
        text: t("play.clone"),
        act: () => PlayUI.act({ type: "create", of: ids }, { from: { all: S.item(id)?.place } }),
      },
      ids.length === 1 && anyone(),
    ];
  }

  // It answers whether there was a menu to open.
  function open(id, at, focus = false) {
    if (now().step === "opening" || !(zoneOf(id) || PlayTable.zoneOf(id))) return false;
    // It waits for the person, as when they touch a card of their own.
    if (PlayHordeUI.state.running) PlayHordeUI.pause();
    PlayBig.close();
    PlayCardMenu.open(id, at, focus);
    return true;
  }
  // A click opens the menu, which shows the card large too: nothing else would say that there is one.
  const tap = (el, e) => open(el.dataset.horde, e.pointerType === "mouse" ? { x: e.clientX, y: e.clientY } : undefined, !e.pointerType);

  // Where a dragged card would hang.
  function dropAt(id, x, y) {
    const { cards } = now(),
      ids = PlayGroup.of(id),
      zone = PlayTable.zoneOf(id);
    if (!ids.every((each) => !cards[each].down && M.canAttach(each))) return null;
    const item = S.line().find(({ id: each, place }) => {
      const { w } = place;
      return zoneOf(each) && Math.abs(x - place.x) < w * 0.5 && Math.abs(y - place.y) < w * 0.7;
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
    press = { x: e.clientX, y: e.clientY, timer: setTimeout(() => (held = open(id)), LONG) };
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
      const id = cardOf(e)?.dataset.horde;
      if (!id) return;
      // With some already chosen a click adds another or leaves one out, and so does Shift.
      const joins = (e.shiftKey || e.ctrlKey || e.metaKey) && zoneOf(id) === "battlefield";
      if (PlayPointer.isAiming()) PlayPointer.aimAt(id);
      else if (joins || PlayGroup.takes(id)) PlayGroup.toggle(id);
      else return;
      e.stopPropagation();
    },
    true,
  );
  S.layer.addEventListener("contextmenu", (e) => {
    const card = cardOf(e);
    if (!card || (e.pointerType && e.pointerType !== "mouse") || PlayUI.isBusy()) return;
    e.preventDefault();
    if (open(card.dataset.horde, { x: e.clientX, y: e.clientY })) e.stopPropagation();
  });
  root.addEventListener("keydown", (e) => {
    const card = cardOf(e);
    if (!card || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!/^(m|ContextMenu)$/i.test(e.key) && !(e.key === "F10" && e.shiftKey)) return;
    e.preventDefault();
    open(card.dataset.horde, null, true);
  });

  Object.assign(PlayModes, {
    zoneOf,
    cardRows: rows,
    cardMore: more,
    item: (id) => S.item(id),
    items: () => S.items,
    strengthOf: H.strengthOf,
  });
  return { open, tap, dropAt, several: () => [everyone(), anyone()] };
})();
