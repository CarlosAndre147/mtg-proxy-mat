/* The keywords printed on a card that change what can be done to it or how it attacks:
 * its own, the ones it gives to what it is attached to and the ones it gives to the rest of
 * the table. Only what is always so: "until end of turn", "as long as" and abilities with a
 * cost are left to the person. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PlayKeywords = api;
})(globalThis, function () {
  "use strict";
  const PLAIN =
    "deathtouch|defender|double strike|fear|first strike|flash|flying|haste|hexproof|horsemanship|indestructible|" +
    "infect|intimidate|lifelink|menace|reach|shadow|shroud|skulk|trample|vigilance|wither";
  const WORD = `(?:${PLAIN}|toxic \\d+|ward ?(?:\\{[^,;. ]+|—[^,;.]+)|(?:protection|hexproof) from [a-z ]+(?:, (?:and )?from [a-z]+)*)`,
    LIST = `(${WORD}(?:(?:, and |,? and |[,;] )${WORD})*)`,
    ALONE = new RegExp(`^${LIST}\\.?$`),
    HOST = new RegExp(`^(?:equipped|enchanted) (?:creature|permanent) (?:.*\\band )?has ${LIST}(?: and .*)?\\.`),
    TEAM = new RegExp(`^(other )?(creatures|permanents) you control (?:.*\\band )?have ${LIST}\\.`),
    // "Goblins you control", "Other Sliver creatures you control", "Legendary creatures you control".
    KIN = new RegExp(`^(other )?([a-z'-]+)( creatures| permanents)? you control (?:.*\\band )?have ${LIST}\\.`),
    EACH = new RegExp(WORD.replace("|hexproof|", "|hexproof(?! from)|"), "g"),
    KINDS = new Set(PLAIN.split("|"));
  /* What keeps creatures from attacking, whole sentences only: one with a cost ("unless their
   * controller pays") or with a condition is left out. "You" is who has the card that says it. */
  const STAY = "can't attack(?: or block|, block, or crew vehicles)?( you(?: or (?:planeswalkers|permanents) you control)?)?",
    BOUND = new RegExp(
      `^(?:equipped|enchanted) (?:creature|permanent) ((?:.*(?:,| and) )?)${STAY}` +
        "(?:, and its activated abilities can't be activated(?: unless they're mana abilities)?)?\\.",
    ),
    BARRED = new RegExp(`^creatures( your opponents control)?(?: without ([a-z ]+))? ${STAY}\\.$`),
    MAYBE = /\b(?:if|unless|until|while|as long as)\b|\./;
  function barOf(line) {
    const bound = BOUND.exec(line);
    if (bound) return MAYBE.test(bound[1]) ? null : { host: true, ...(bound[2] && { you: true }) };
    const [all, theirs, without = "", you] = BARRED.exec(line) || [],
      free = without ? without.split(" or ") : [];
    if (!all || !free.every((word) => KINDS.has(word) || /^[a-z]+walk$/.test(word))) return null;
    return { ...(free.length && { free }), ...((theirs || you) && { you: true }) };
  }
  const ONE = new RegExp(`^${WORD}$`);
  // A line of abilities with one that is not known here ("Flying, prowess"): the known ones
  // still count. Every part has to be short, as the name of an ability is, so that a
  // sentence with a comma is not taken for a list.
  function someOf(line) {
    const parts = line.replace(/\.$/, "").split(/(?:, and |,? and |[,;] )/);
    if (parts.length < 2 || line.replace(/\.$/, "").includes(".")) return [];
    if (!parts.every((part) => ONE.test(part) || part.split(" ").length <= 3)) return [];
    return parts.filter((part) => ONE.test(part)).flatMap(wordsIn);
  }
  // A kind of card as its type line has it: "elves" is Elf, and "zombies" is Zombie.
  const oneOf = (kind) =>
    kind.endsWith("ves") ? [kind.slice(0, -3) + "f", kind.slice(0, -1)] : kind.endsWith("ies") ? [kind.slice(0, -1), kind.slice(0, -3) + "y"] : [kind.replace(/s$/, "")];
  const wordsIn = (text) => (text.match(EACH) || []).map((word) => word.replace(/[{}]/g, "").replace("—", " "));

  // Returns nothing for a card with none, so that most cards stay as small as they were.
  // What only comes at a level of the card is not told here (boosts.js has it), but the games
  // that began before that go on having it all from the start (`before`).
  const LATER = /^(?:\{[^:\n]*: Level \d|LEVEL \d|STATION \d|\d+\+)/m;
  function read(text) {
    const at = text ? text.search(LATER) : -1;
    // "Creatures you control that are enchanted ..." are only some of them (boosts.js).
    const plainOf = (text) => text.replace(/^.*\bcreatures you control that (?:are|have)\b.*$/gim, "");
    if (at < 0 && (!text || plainOf(text) === text)) return readAll(text);
    const now = readAll(plainOf(at < 0 ? text : text.slice(0, at))),
      before = readAll(text);
    return before && { ...now, ...(JSON.stringify(now) !== JSON.stringify(before) && { before }) };
  }
  // The words of a card for a game.
  const wordsFor = (game, face) => (game.reads < 6 && face.words?.before) || face.words;
  function readAll(text) {
    if (!text) return null;
    const found = {},
      add = (where, words) => words.length && (found[where] = [...(found[where] || []), ...words]);
    const lines = text
      .toLowerCase()
      .replace(/\([^)]*\)/g, "")
      .replace(/"[^"]*"/g, "")
      .split("\n")
      .map((line) => line.trim());
    for (const line of lines) {
      const alone = ALONE.exec(line),
        host = HOST.exec(line),
        team = TEAM.exec(line),
        kin = !team && KIN.exec(line),
        bar = barOf(line);
      if (bar) (found.bars ||= []).push(bar);
      if (bar?.host && /attack(?:,| or) block/.test(line)) add("host", ["can't block"]);
      if (alone) add("own", wordsIn(alone[1]));
      else if (host) add("host", wordsIn(host[1]));
      else if (team) {
        add("team", wordsIn(team[3]));
        found.others = !!team[1];
        found.all = team[2] === "permanents";
      } else if (kin) {
        const words = wordsIn(kin[4]);
        if (words.length) (found.kin ||= []).push({ kinds: kin[3] ? [kin[2]] : oneOf(kin[2]), others: !!kin[1], words });
      } else if (/^this spell can't be countered/.test(line)) add("own", ["uncounterable"]);
      else add("own", someOf(line));
    }
    return Object.keys(found).length ? found : null;
  }

  // What reads the rest of the text (boosts.js), which asks this file too, so only when needed.
  const boosts = () => (typeof module === "object" && module.exports ? require("./boosts.js") : globalThis.PlayBoosts);
  // Every keyword a card on the table has now: a set, with "ward 2" and the like whole.
  function on(game, id, tools) {
    const { faceOf } = tools,
      card = game.cards[id],
      all = new Set();
    if (!card) return all;
    if (game.reads >= 5) for (const word of boosts().given(game, id, tools)) all.add(word);
    const add = (words) => words?.forEach((word) => all.add(word)),
      face = faceOf(game, card);
    // What takes the abilities of a card takes the printed ones.
    const isMute = game.reads >= 6 && Object.values(game.cards).some((other) => other.on === id && !other.down && !other.out && faceOf(game, other).bends?.includes("host"));
    if (!card.down && !isMute) add(wordsFor(game, face)?.own);
    // What the person said it has.
    add(Object.keys(card.gains || {}));
    // A counter with the name of a keyword gives it.
    for (const kind of Object.keys(card.counters)) if (KINDS.has(kind.toLowerCase())) all.add(kind.toLowerCase());
    const near = new Set(game.seats.find(({ zones }) => zones.battlefield.includes(id))?.zones.battlefield);
    for (const other of game.seats.flatMap(({ zones }) => zones.battlefield)) {
      const from = game.cards[other];
      if (from.down || from.out) continue;
      const words = wordsFor(game, faceOf(game, from));
      if (!words) continue;
      // It may hang from a creature of the other side. The rest is for its own.
      if (from.on === id) add(words.host);
      if (!near.has(other)) continue;
      if (words.team && !(words.others && other === id) && (words.all || /\bCreature\b/.test(face.type)))
        add(words.team);
      for (const { kinds, others, words: given } of words.kin || [])
        if (!(others && other === id) && kinds.some((kind) => face.type.toLowerCase().split(/[^a-z'-]+/).includes(kind))) add(given);
    }
    return all;
  }
  // The card on the table that keeps this creature from attacking, or nothing. `has` tells
  // whether the creature has a keyword. The two sides only have each other to attack.
  function keeper(game, id, { faceOf }, has) {
    for (const { zones } of game.seats)
      for (const other of zones.battlefield) {
        const from = game.cards[other];
        if (from.down || from.out) continue;
        for (const { host, free = [], you } of wordsFor(game, faceOf(game, from))?.bars || [])
          if ((host ? from.on === id : !free.some(has)) && !(you && zones.battlefield.includes(id))) return other;
      }
    return null;
  }
  return { read, on, keeper };
});
