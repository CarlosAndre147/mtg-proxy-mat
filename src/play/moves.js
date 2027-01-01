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
    PlayTable.unfold(false);
    const isSpell = PlayCards.isSpell(faceOf(id).type);
    act({ type: "move", ids: [id], zone: isSpell ? "stack" : "battlefield", ...(!isSpell && { played: true }) });
  }
  // The spell beside a creature, as an adventure is.
  const castBeside = (id) => act({ type: "move", ids: [id], zone: "stack", beside: true });
  // The card goes to where a spell that resolved goes, and what it does is for the person. A
  // signature spell goes back to the command zone, and an adventure waits in exile.
  function resolve(id) {
    const { commander, cast } = now().cards[id],
      { type, beside, again } = faceOf(id),
      end = (zone, more) => act({ type: "move", ids: [id], zone, ...more });
    if (!PlayCards.isSpell(type) && !cast?.beside) return end("battlefield");
    if (commander && !cast?.beside) return end("command");
    if (cast?.beside) return beside.way === "omen" ? end("library", { tuck: true }) : end("exile");
    end(cast?.from === "graveyard" && again ? "exile" : "graveyard");
  }
  const join = (id) => act({ type: "move", ids: [id], zone: "hand" });
  // The sideboard is changed before a game and only looked at during it.
  const sideboard = () => (now().step === "opening" ? PlaySwap.open() : PlayPiles.open("sideboard"));
  /* What each one gives when it is tapped, with what others give to it (boosts.js), as the colors
   * of mana in a text. */
  function madeOf(id) {
    const card = now().cards[id];
    if (card.down) return [];
    const led = Object.values(now().cards).flatMap((one) => (one.commander && !one.seat ? now().defs[one.def].colors : [])),
      own = PlayBoosts.isMute(now(), id) ? [] : (faceOf(id).makes || []).flatMap((each) => (each === "id" ? led : [each]));
    return [...new Set([...own, ...PlayBoosts.madeBy(now(), id)])];
  }
  // What all of them could make, each one by itself.
  function makes(ids) {
    const [first = [], ...rest] = ids.map(madeOf);
    return first.filter((each) => rest.every((list) => list.includes(each)));
  }
  const tapFor = (id, mana) => act({ type: "tapFor", ids: all(id), mana });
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
    if (zone === "stack") return PlayStack.isTop(id) ? resolve(id) : PlayCardMenu.open(id);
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
  // The copy of a spell goes to the stack, over it.
  const clone = (id) =>
    act({ type: "create", of: all(id), ...(zoneOf(id) === "stack" && { zone: "stack" }) }, { from: { all: PlayTable.item(id)?.place } });
  // One more of every counter that the person has somewhere and would want more of.
  const UNWANTED = ["-1/-1", "-1/-0", "-0/-1", "stun", "poison", "rad"];
  function growth() {
    const some = (has) => Object.keys(has).some((kind) => has[kind] > 0 && !UNWANTED.includes(kind)),
      { counters, zones } = now().seats[0],
      ids = zones.battlefield.filter((id) => some(now().cards[id].counters)),
      player = some(counters),
      rivals = now().seats.some(({ counters: has }, i) => i && (has.poison > 0 || has.rad > 0));
    return ids.length || player || rivals ? { type: "proliferate", ids, player, ...(rivals && { rivals }), not: UNWANTED } : null;
  }
  const canAttach = (id) => /\b(Aura|Equipment|Fortification)\b/.test(faceOf(id).type);
  const shuffle = () => act({ type: "shuffle" });
  const phase = () => PlayUI.phase || now()?.phase,
    nextStop = () => PlayGame.nextStop(now(), phase());
  // The small button beside the yellow one, which passes the turn from wherever it is.
  const turn = () => void (PlayModes.turn?.() || act({ type: "turn" }));
  // The yellow one: the next stop of the turn, and after the last of them the next turn.
  function step() {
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
    castBeside,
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
    growth,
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
