/* What a person does to a card, whatever it was done with: a click, a finger, a key or
 * an item of a menu. */
window.PlayMoves = (() => {
  const now = () => PlayUI.game,
    act = (action, how) => PlayUI.act(action, how),
    zoneOf = (id) => PlayTable.zoneOf(id),
    faceOf = (id) => PlayGame.faceOf(now(), now().cards[id]);

  // A spell waits on the stack; everything else goes straight to its place.
  function play(id) {
    const spell = PlayCards.isSpell(faceOf(id).type) && zoneOf(id) !== "stack";
    PlayTable.unfold(false);
    act({ type: "move", ids: [id], zone: spell ? "stack" : "battlefield" });
  }
  const resolve = (id) => act({ type: "move", ids: [id], zone: "graveyard" });
  const tap = (id) => act({ type: "tap", ids: [id] });
  const draw = (n = 1) => act({ type: "draw", n });
  // What a click, two taps or Enter do, which depends on where the card is.
  function main(id) {
    const zone = zoneOf(id);
    if (zone === "battlefield") return tap(id);
    if (zone === "stack") return resolve(id);
    if (zone === "library") return draw();
    if (zone === "hand" || zone === "command") return play(id);
    PlayPiles.open(zone);
  }
  function send(id, zone, place, how) {
    const from = zoneOf(id);
    if (from === zone && zone !== "library") return;
    act({ type: "move", ids: [id], zone, place }, how);
  }
  const canFlip = (id) => {
    const card = now().cards[id];
    return card.down || PlayGame.defOf(now(), card).faces.length > 1;
  };
  const flip = (id) => canFlip(id) && act({ type: "flip", ids: [id] });
  const down = (id) => act({ type: "down", ids: [id] });
  const count = (id, kind, by) => act({ type: "count", ids: [id], kind, by });
  const clone = (id) => act({ type: "create", of: id }, { from: { all: PlayTable.item(id)?.place } });
  const canAttach = (id) => /\b(Aura|Equipment|Fortification)\b/.test(faceOf(id).type);
  const shuffle = () => act({ type: "shuffle" });
  const turn = () => act({ type: "turn" });
  function phase(by) {
    const { PHASES } = PlayGame,
      next = PHASES.indexOf(now().phase) + by;
    if (next >= PHASES.length) return turn();
    act({ type: "phase", to: PHASES[Math.max(0, next)] });
  }
  return {
    play,
    resolve,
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
    phase,
    faceOf,
  };
})();
