/* The words of the game: zones, counters and how a card is told to who does not see it. */
window.PlayWords = (() => {
  // In the order they are offered. Anything else is written as it was typed.
  const COUNTERS = ["+1/+1", "-1/-1", "loyalty", "charge", "lore", "time", "stun", "shield", "oil", "quest"];
  const SIGNS = { "+1/+1": "+1/+1", "-1/-1": "\u22121/\u22121" };
  const known = new Set(COUNTERS);
  const counter = (kind) => SIGNS[kind] || (known.has(kind) || kind === "defense" ? t("play.counter." + kind) : kind);
  const zone = (name) => t("play.zone." + name).replace("\u00ad", "");
  // Under zero it has the sign of the numbers, and not the hyphen of the words.
  const number = (n) => String(n).replace("-", "\u2212");
  const nameOf = (game, id) => PlayGame.faceOf(game, game.cards[id]).name;

  function card(game, id, where) {
    const it = game.cards[id];
    if (where === "library" && !game.seats[0].topOpen) return zone("library");
    const said = [it.down ? t("play.faceDown") : nameOf(game, id), zone(where)];
    if (it.tapped) said.push(t("play.isTapped"));
    if (where === "battlefield" && PlayGame.sick(game, id)) said.push(t("play.isSick"));
    const strength = where === "battlefield" && PlayGame.strengthOf(game, it);
    if (strength) said.push(strength.join("/"));
    for (const [kind, n] of Object.entries(it.counters)) said.push(`${counter(kind)} ${n}`);
    return said.join(", ");
  }
  return { COUNTERS, counter, zone, number, nameOf, card };
})();
