/* What a person does to a card, whatever it was done with: a click, a finger, a key or
 * an item of a menu. */
window.PlayMoves = (() => {
  const now = () => PlayUI.game,
    act = (action, how) => PlayUI.act(action, how),
    zoneOf = (id) => PlayTable.zoneOf(id),
    // What is done to one of the chosen is done to all of them.
    all = (id) => PlayGroup.of(id),
    faceOf = (id) => PlayGame.faceOf(now(), now().cards[id]);

  // A spell waits on the stack; everything else goes straight to its place.
  function play(id) {
    const spell = PlayCards.isSpell(faceOf(id).type) && zoneOf(id) !== "stack";
    PlayTable.unfold(false);
    act({ type: "move", ids: [id], zone: spell ? "stack" : "battlefield" });
  }
  // A signature spell goes back to the command zone, and an adventure waits in exile.
  const resolve = (id) => PlayResolve.spell(id) || act(PlayCosts.ends(now(), id));
  const join = (id) => act({ type: "move", ids: [id], zone: "hand" });
  // The sideboard is changed before a game and only looked at during it.
  const sideboard = () => (now().step === "opening" ? PlaySwap.open() : PlayPiles.open("sideboard"));
  // What all of them could make, each one by itself, as the colors of mana in a text.
  const makes = (ids) => PlayCosts.makes(now(), ids);
  // The damage of some lands comes with the mana, as one step to undo.
  function tapFor(id, mana) {
    const ids = all(id),
      up = ids.filter((each) => !now().cards[each].tapped),
      hurts = now().options.suggest === false ? 0 : PlayCosts.pain(now(), up, mana);
    act({ type: "tapFor", ids, mana, ...(hurts && { then: [{ type: "life", by: -hurts }] }) });
  }
  // Whoever counts the mana gets it with the tap, or the menu to choose which.
  function tap(id) {
    const ids = all(id),
      made = now().options.mana && ids.every((each) => !now().cards[each].tapped) ? makes(ids) : [];
    if (made.length > 1) return PlayCardMenu.open(id);
    made.length ? tapFor(id, made[0]) : act({ type: "tap", ids });
  }
  const draw = (n = 1) => act({ type: "draw", n });
  // What a click, two taps or Enter do, which depends on where the card is.
  function main(id) {
    if (PlayModes.main?.(id)) return;
    const zone = zoneOf(id);
    // Before the game a card is only read, and the sideboard changed.
    if (now().step === "opening")
      return zone === "sideboard" && !now().cards[id].companion ? sideboard() : zone !== "library" && PlayBig.show(id);
    if (zone === "battlefield") return tap(id);
    // One with something over it is not the next: its menu can still do it.
    if (zone === "stack") return PlaySuggest.isTop(id) ? resolve(id) : PlayCardMenu.open(id);
    if (zone === "library") return draw();
    if (zone === "hand" || zone === "command") return play(id);
    if (zone === "sideboard") return now().cards[id].companion ? join(id) : sideboard();
    PlayPiles.open(zone);
  }
  function send(id, zone, place, how) {
    const from = zoneOf(id);
    if (from === zone && zone !== "library") return;
    act({ type: "move", ids: all(id), zone, place }, how);
  }
  const canFlip = (id) => {
    const card = now().cards[id];
    return card.down || PlayGame.defOf(now(), card).faces.length > 1;
  };
  function flip(id) {
    const ids = all(id).filter(canFlip);
    if (ids.length) act({ type: "flip", ids });
  }
  const down = (id) => act({ type: "down", ids: all(id) });
  const count = (id, kind, by) => act({ type: "count", ids: all(id), kind, by });
  const clone = (id) => act({ type: "create", of: all(id) }, { from: { all: PlayTable.item(id)?.place } });
  const canAttach = (id) => /\b(Aura|Equipment|Fortification)\b/.test(faceOf(id).type);
  const shuffle = () => act({ type: "shuffle" });
  /* The end of the turn is not one of the stops, and most turns have nothing there. One with a
   * card that answers to it stops once more, however the turn was passed. */
  const phase = () => PlayUI.phase || now()?.phase,
    isEnding = () => phase() !== "end" && !PlayModes.away?.() && now()?.step === "play" && PlaySuggest.atEnd(),
    nextStop = () => PlayGame.nextStop(now(), phase()) || (isEnding() ? "end" : null);
  // The small button beside the yellow one, which passes the turn from wherever it is.
  function turn() {
    if (PlaySuggest.insists() || drawn()) return;
    if (isEnding()) {
      act({ type: "phase", to: "end" });
      // What was only for the table to do is done, and the turn goes on.
      if (PlaySuggest.isAsking()) return;
    }
    PlayModes.turn?.() || act({ type: "turn", ...(now().options.suggest !== false && PlayOffers.waits(now()) && { hold: true }) });
  }
  // What is left of the upkeep is passed over with the card of the turn.
  const drawn = () => !!now()?.holding && (act({ type: "draw", step: true }), true);
  // The yellow one: the next stop of the turn, and after the last of them the next turn.
  function step() {
    if (PlaySuggest.insists() || drawn()) return;
    if (PlayModes.step?.()) return;
    const to = nextStop();
    to ? act({ type: "phase", to }) : turn();
  }
  // The key of the steps. In the turn of the other side it does nothing.
  const forward = () => void (PlayModes.away?.() || step());
  function back() {
    if (PlayModes.away?.()) return;
    const { PHASES } = PlayGame,
      at = PHASES.indexOf(phase());
    if (at > 0) act({ type: "phase", to: PHASES[at - 1] });
  }
  return {
    play,
    resolve,
    join,
    sideboard,
    tap,
    tapFor,
    makes,
    draw,
    main,
    send,
    flip,
    canFlip,
    down,
    count,
    clone,
    canAttach,
    shuffle,
    turn,
    step,
    nextStop,
    forward,
    back,
    faceOf,
  };
})();
