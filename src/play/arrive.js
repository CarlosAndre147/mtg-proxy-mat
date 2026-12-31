/* What a card asks as it enters: to pay life or show a card so that it does not enter tapped, or
 * to choose a color, a kind of creature or one of the words printed on it, or how much X was. The
 * counters that depend on what is on the table are counted here. It asks beside the card,
 * and whoever closes it without paying has it tapped, as the card says.
 *
 *   acted(before, now)   after each action: which cards came that ask something
 *   next()               asks the first of them, and tells whether one is being asked
 *   open(id)             asks again what was to choose, from the menu of the card
 *   clear()              forgets them all, as the game went back */
window.PlayArrive = (() => {
  const now = () => PlayUI.game,
    fieldOf = (game) => game.seats[0].zones.battlefield,
    asksOf = (game, id) => {
      const card = game.cards[id];
      return (!card.down && PlayGame.faceOf(game, card).enters) || {};
    };
  let queue = [],
    asked = null; // the card of the menu that is open

  function acted(before, game) {
    const were = new Set(fieldOf(before));
    for (const id of fieldOf(game)) {
      if (were.has(id)) continue;
      const { pay, reveal, choose } = asksOf(game, id);
      // One that something else put there tapped has nothing to pay for.
      if (((pay || reveal) && !game.cards[id].tapped) || choose || unknown(game, id).length) queue.push(id);
    }
  }
  // The counters it comes with that are not a printed number. A token was not paid for with any X.
  const unknown = (game, id) =>
    Object.entries(asksOf(game, id).counters || {}).filter(([, n]) => typeof n === "object" && !(n.x && PlayGame.defOf(game, game.cards[id]).token));
  const act = (id, then) => {
    const { def, side } = now().cards[id];
    PlayUI.act({ type: "answer", by: [{ def, side }], then });
  };
  const tapped = (id) => act(id, [{ type: "tap", ids: [id], on: true }]);
  const has = (type, kinds) => kinds.some((every) => every.every((kind) => PlayCards.has(type, kind)));
  const canShow = ({ types }) => now().seats[0].zones.hand.some((id) => has(PlayMoves.faceOf(id).type, types));

  /* The kinds of creature of the deck, the most common first: another one would change nothing. */
  function kinds() {
    const many = new Map();
    for (const { def } of Object.values(now().cards))
      for (const { type } of now().defs[def].faces.slice(0, 1))
        if (PlayCards.has(type, "Creature")) for (const kind of (type.split(" // ")[0].split(" — ")[1] || "").split(" ").filter(Boolean)) many.set(kind, (many.get(kind) || 0) + 1);
    return [...many].sort(([a, n], [b, m]) => m - n || a.localeCompare(b)).map(([kind]) => kind);
  }
  const OPTIONS = {
    type: () => kinds().map((value) => ({ value, text: value })),
    color: ({ not }) => [..."WUBRG"].filter((value) => value !== not).map((value) => ({ value, text: PlayWords.color(value) })),
    word: ({ options = [] }) => options.map((value) => ({ value, text: value })),
    land: () => ["Plains", "Island", "Swamp", "Mountain", "Forest"].map((value) => ({ value, text: value })),
  };
  function rowsOf(id) {
    const enters = asksOf(now(), id),
      { pay, reveal, choose } = enters,
      stay = { text: t("play.arrive.tapped"), act: () => ((asked = null), tapped(id)) };
    if (pay) return [{ main: true, text: t("play.arrive.pay", { n: pay.life }), act: () => ((asked = null), act(id, [{ type: "life", by: -pay.life }])) }, stay];
    if (reveal) return [{ main: true, text: t("play.arrive.reveal"), act: () => (asked = null) }, stay];
    const is = now().cards[id].chosen?.[choose];
    return (OPTIONS[choose]?.(enters) || []).map(({ value, text }) => ({
      text,
      now: value === is,
      act: () => ((asked = null), PlayUI.act({ type: "choose", ids: [id], what: choose, value })),
    }));
  }
  function landing(id) {
    const place = PlayTable.item(id)?.place;
    return place && PlayGhostPlace.around(place);
  }
  function open(id) {
    const list = rowsOf(id),
      { choose, pay, reveal } = asksOf(now(), id);
    if (!list.length) return false;
    const title = pay || reveal ? PlayWords.nameOf(now(), id) : t(["type", "color"].includes(choose) ? "play.arrive." + choose : "play.arrive.one");
    asked = id;
    PlayMenu.open({
      name: title,
      kind: "arrive",
      rows: () => (fieldOf(now()).includes(id) ? [{ title }, ...rowsOf(id)] : null),
      // It may still be on its way: beside where it is going to be.
      at: landing(id) || PlayCardMenu.boxOf(id),
      // It closes before what was pressed is done.
      onClose: () =>
        queueMicrotask(() => {
          if (asked !== id) return;
          asked = null;
          if ((pay || reveal) && fieldOf(now()).includes(id) && !now().cards[id].tapped) tapped(id);
          else PlaySuggest.render();
        }),
    });
    return true;
  }
  function grow(id, more) {
    const put = (x) => {
      asked = null;
      const then = more.flatMap(([kind, n]) => {
        const by = PlayOffers.amount(now(), n, { id, x });
        return by > 0 ? [{ type: "count", ids: [id], kind, by }] : [];
      });
      then.length ? act(id, then) : PlaySuggest.render();
    };
    if (!more.some(([, n]) => n.x)) return put(0);
    asked = id;
    PlayChoose.number({ title: PlayWords.nameOf(now(), id), at: landing(id), then: put, back: () => ((asked = null), PlaySuggest.render()) });
  }
  function next() {
    while (!asked && queue.length) {
      const id = queue.shift();
      if (!fieldOf(now()).includes(id)) continue;
      const { reveal } = asksOf(now(), id),
        more = unknown(now(), id);
      if (more.length) grow(id, more);
      else if (reveal && !canShow(reveal)) tapped(id);
      else open(id);
    }
    return !!asked;
  }
  function clear() {
    queue = [];
    if (!asked) return;
    asked = null;
    PlayMenu.close();
  }
  // What there is to choose from, for whoever else asks.
  const optionsOf = (what) => OPTIONS[what]({});
  const canChoose = (id) => !!OPTIONS[asksOf(now(), id).choose];
  return { acted, next, open, clear, canChoose, optionsOf };
})();
