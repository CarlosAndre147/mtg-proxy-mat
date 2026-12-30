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
  // A signature spell goes back to the command zone.
  const resolve = (id) => act({ type: "move", ids: [id], zone: now().cards[id].commander ? "command" : "graveyard" });
  const join = (id) => act({ type: "move", ids: [id], zone: "hand" });
  // The sideboard is changed before a game and only looked at during it.
  const sideboard = () => (now().step === "opening" ? PlaySwap.open() : PlayPiles.open("sideboard"));
  const tap = (id) => act({ type: "tap", ids: all(id) });
  const draw = (n = 1) => act({ type: "draw", n });
  // What a click, two taps or Enter do, which depends on where the card is.
  function main(id) {
    if (PlayModes.main?.(id)) return;
    const zone = zoneOf(id);
    // Before the game a card is only read, and the sideboard changed.
    if (now().step === "opening")
      return zone === "sideboard" && !now().cards[id].companion ? sideboard() : zone !== "library" && PlayBig.show(id);
    if (zone === "battlefield") return tap(id);
    if (zone === "stack") return resolve(id);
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
  // The small button beside the yellow one, which passes the turn from wherever it is.
  const turn = () => PlayModes.turn?.() || act({ type: "turn" });
  // The yellow one: the next stop of the turn, and after the last of them the next turn.
  function step() {
    if (PlayModes.step?.()) return;
    const to = PlayGame.stopAfter(PlayUI.phase || now().phase);
    to ? act({ type: "phase", to }) : turn();
  }
  // The key of the steps. In the turn of the other side it does nothing.
  const forward = () => void (PlayModes.away?.() || step());
  function back() {
    if (PlayModes.away?.()) return;
    const { PHASES } = PlayGame,
      at = PHASES.indexOf(PlayUI.phase || now().phase);
    if (at > 0) act({ type: "phase", to: PHASES[at - 1] });
  }
  return {
    play,
    resolve,
    join,
    sideboard,
    tap,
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
    forward,
    back,
    faceOf,
  };
})();
