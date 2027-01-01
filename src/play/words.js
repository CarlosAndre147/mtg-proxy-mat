/* The words of the game: zones, counters and how a card is told to who does not see it. */
window.PlayWords = (() => {
  // In the order they are offered. Anything else is written as it was typed.
  const COUNTERS = ["+1/+1", "-1/-1", "loyalty", "charge", "lore", "time", "stun", "shield", "oil", "quest"].concat(
    ["+1/+0", "+0/+1", "-1/-0", "-0/-1"],
  );
  // The abilities that can be given to a card, as the rest of the game knows them.
  const GIVEN = ["flying", "first strike", "double strike", "deathtouch", "haste", "hexproof", "indestructible", "lifelink"].concat(
    ["menace", "reach", "trample", "vigilance", "unblockable"],
  );
  // "Protection from W" says the color as well.
  function ability(word) {
    const [, from] = /^protection from(?: (.+))?$/.exec(word) || [];
    if (!word.startsWith("protection")) return t("play.word." + word);
    return t("play.word.protection") + (/^[WUBRG]$/.test(from) ? ` (${color(from)})` : "");
  }
  // A counter that changes the size has its size for a name, with the sign of the numbers.
  const isSize = (kind) => /^[+-]\d+\/[+-]\d+$/.test(kind);
  const known = new Set([...COUNTERS, "level"]);
  const counter = (kind) =>
    isSize(kind) ? kind.replaceAll("-", "\u2212") : known.has(kind) || kind === "defense" ? t("play.counter." + kind) : kind;
  // An ability that is a counter goes by the name of the ability.
  const given = (kind) => (GIVEN.includes(kind) ? ability(kind) : counter(kind));
  // The kind that was typed for a card: "+1/0" is the one with +1/+0 on it.
  function cardKind(typed) {
    const [, a, p, b, n] = /^([+-]?)(\d{1,2})\s*\/\s*([+-]?)(\d{1,2})$/.exec(typed.replaceAll("\u2212", "-")) || [];
    if (p) return `${a || b || "+"}${Number(p)}/${b || a || "+"}${Number(n)}`;
    return COUNTERS.find((kind) => counter(kind).toLocaleLowerCase() === typed.toLocaleLowerCase()) || typed;
  }
  // What a player has on them. Any other kind was named by who plays.
  const PLAYER = ["poison", "energy", "experience", "rad", "ticket"];
  const player = (kind) => (PLAYER.includes(kind) ? t("play.player." + kind) : kind);
  // The kind that was typed: one of those above by either of its names, or one already had.
  function playerKind(typed, had = []) {
    const same = (word) => word.toLocaleLowerCase() === typed.toLocaleLowerCase();
    return PLAYER.find((kind) => same(kind) || same(player(kind))) || had.find(same) || typed;
  }
  const zone = (name) => t("play.zone." + name).replace("\u00ad", "");
  // Under zero it has the sign of the numbers, and not the hyphen of the words.
  const number = (n) => String(n).replace("-", "\u2212");
  // A color of mana by its name, and as the symbol of the cards.
  const color = (letter) => t("view.color." + letter.toLowerCase());
  function pip(letter) {
    const el = document.createElement("i");
    el.className = "play-pip";
    el.dataset.mana = letter;
    return el;
  }
  // The words of a card with its symbols drawn, where the site has them. The others stay written.
  const withPips = (text) =>
    text.split(/(\{[^}]+\})/).filter(Boolean).map((part) => {
      const [, letter] = /^\{([WUBRGC])\}$/.exec(part) || [];
      return letter ? Object.assign(pip(letter), { ariaLabel: color(letter), role: "img" }) : part.replace(/^\{(\w+)\}$/, "$1");
    });
  const nameOf = (game, id) => PlayGame.faceOf(game, game.cards[id]).name;

  // What lasts for a while and has no sign of its own is written over the card.
  const UNSIGNED = ["goaded", "can't attack", "can't block"],
    brief = (it) => [it.regen && t("play.word.regeneration"), ...UNSIGNED.filter((word) => word in (it.gains || {})).map(ability)].filter(Boolean);
  // What the person said of a card, in the order it is written over it.
  const said = (it) =>
    [it.note, it.regen && t("play.word.regeneration"), ...Object.keys(it.gains || {}).map(ability), (it.stay || it.frozen) && t("play.stay"), it.out && t("play.out")].filter(Boolean);

  // Until when a card of the exile or of the graveyard may be played, and whether it costs nothing.
  function plays(game, id) {
    const { till, free, cost } = game.cards[id]?.plays || {};
    if (till == null) return "";
    const until = till.while
      ? t("play.until.while", { name: nameOf(game, till.while) })
      : t("play.until." + (till === false ? "exiled" : till.from ? "next" : till.past > game.turn ? "nextEnd" : "turn"));
    if (!free && !cost) return until;
    const last = free ? t("play.until.free") : t("play.until.cost", { n: cost.replace(/[{}]/g, "") });
    return uiLang === "ja" ? until + "、" + last : until + ", " + last[0].toLocaleLowerCase() + last.slice(1);
  }

  function card(game, id, where) {
    const it = game.cards[id];
    if (where === "library" && !game.seats[0].topOpen) return zone("library");
    const words = [it.down ? t("play.faceDown") : nameOf(game, id), zone(where)];
    if (where === "battlefield" && it.token && !PlayGame.defOf(game, it).token) words.push(t("play.isToken"));
    else if (where === "battlefield" && it.copy) words.push(t("play.isCopy"));
    if (it.tapped) words.push(t("play.isTapped"));
    if (where === "battlefield" && PlayGame.sick(game, id)) words.push(t("play.isSick"));
    if (where === "battlefield" && game === PlayUI.game && PlaySuggest.waiting(id).length) words.push(t("play.isTodo"));
    const strength = where === "battlefield" && PlayGame.strengthOf(game, it);
    if (strength) words.push(strength.join("/"));
    words.push(...said(it));
    if (it.plays) words.push(t("play.canPlay"), plays(game, id));
    for (const [kind, n] of Object.entries(it.counters)) words.push(`${counter(kind)} ${n}`);
    return words.join(", ");
  }
  return { COUNTERS, GIVEN, ability, given, brief, said, plays, counter, isSize, cardKind, player, playerKind, zone, number, color, pip, withPips, nameOf, card };
})();
