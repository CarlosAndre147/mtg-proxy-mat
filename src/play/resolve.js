/* A spell that resolves and an ability that is paid for: both do what their text says as the
 * answers of a card do (offers.js), and ask for what they point at in the same way (suggest.js).
 *
 *   spell(id)     resolves the one on the stack, and tells whether it was done here
 *   rows(id)      the abilities of a card as rows of its menu
 *
 * What the text does that is not known stays as it was: the spell goes to its place, and the rest
 * is for the person. */
window.PlayResolve = (() => {
  const now = () => PlayUI.game,
    isOn = () => now().options.suggest !== false,
    faceOf = (id) => PlayMoves.faceOf(id);

  // What it does in this game, or nothing when a part of it is not for the table.
  function known(id, does) {
    const part = does && PlayOffers.partOf(now(), id, does);
    return part && !PlayOffers.changed(now(), part) ? part : null;
  }
  const offerOf = (id, does, says, more) => {
    const { def, side, copy } = now().cards[id];
    return { id, def: copy || def, side, n: 1, does, says, ...more };
  };

  /* ---- A spell ---- */

  // Where it goes afterwards. One of the command zone goes back to it.
  const ends = (id) => ({ type: "move", ids: [id], zone: now().cards[id].commander ? "command" : "graveyard" });
  function spell(id) {
    const { spell } = faceOf(id);
    if (!isOn() || !spell || now().cards[id].seat !== 0) return false;
    if (!spell.modes) return cast(id, spell.does, spell);
    const { least, most, list, led = 0 } = spell.modes,
      parts = list.map(({ does }) => known(id, does));
    // One that is not known may be the one that the person wants.
    if (led || parts.some((part) => !part)) return false;
    PlayChoose.pick({
      title: t("play.chooseFor", { name: PlayWords.nameOf(now(), id) }),
      options: list.map(({ says }, i) => ({ text: says.replace(/^[•+]\s*/, ""), value: i })),
      least,
      most,
      at: PlayCardMenu.boxOf(id),
      then: (picked) =>
        cast(id, PlayEffects.joined([spell.does || [], ...picked.sort((a, b) => a - b).map((i) => list[i].does)]), spell),
    });
    return true;
  }
  function cast(id, does, { may }) {
    const part = known(id, does);
    if (!part) return false;
    PlaySuggest.run(offerOf(id, part, null, { gone: true, spell: true, last: ends(id), ...(may && { may }) }));
    return true;
  }

  /* ---- An ability with a cost ---- */

  // Whether there is what to pay with now.
  function canPay(id, { cost, zone }) {
    const game = now(),
      card = game.cards[id],
      count = (on) => PlayAims.among(game, { ...on, kind: on.choose }, { id }).length;
    if (cost.tap && (card.tapped || PlayGame.sick(game, id))) return false;
    if (cost.untap && !card.tapped) return false;
    if (cost.life > game.seats[0].life) return false;
    if (cost.counters && !((card.counters[cost.counters.kind] || 0) >= cost.counters.n)) return false;
    if (typeof cost.loyalty === "number" && cost.loyalty < 0 && !((card.counters.loyalty || 0) >= -cost.loyalty)) return false;
    return ["sacrifice", "discard", "exile"].every((what) => !cost[what]?.choose || count(cost[what]) >= (cost[what].n || 1)) && (zone || "battlefield") === PlayTable.zoneOf(id);
  }
  function press(id, { cost, does, says, may }) {
    const part = known(id, does);
    if (!part) return;
    PlaySuggest.run(offerOf(id, PlayEffects.joined([PlayEffects.priceOf(cost), part]), says, { gone: PlayTable.zoneOf(id) !== "battlefield", ...(may && { may }) }));
  }
  function rows(id) {
    if (!isOn() || now().cards[id].down || PlayGroup.of(id).length > 1) return [];
    const zone = PlayTable.zoneOf(id);
    return (faceOf(id).presses || [])
      .filter((each) => (each.zone || "battlefield") === zone && known(id, each.does))
      .map((each) => ({ node: rowOf(id, each) }));
  }
  function rowOf(id, each) {
    const button = PlayMenu.make("button", "play-press");
    button.type = "button";
    button.append(...PlayWords.withPips(each.says));
    button.disabled = !canPay(id, each);
    button.addEventListener("click", () => (PlayMenu.close(), press(id, each)));
    return button;
  }
  return { spell, rows };
})();
