/* The size a card gives to creatures all the time it is on the table, read from its text:
 * "Equipped creature gets +2/+2.", "Other Elves you control get +1/+1.", "Creatures you control
 * get +1/+0 for each experience counter you have." Nothing of this uses the stack, so nobody is
 * asked. What only counts under a condition ("as long as", "during your turn") is left to the
 * person, who can always write the number.
 *
 *   { to: "host" | "self" | "team", kinds, side, other, only, pt: [1, 0], per }
 *
 * `kinds` are lists of words, and one of the lists has to be all true of a card. A sentence with
 * a word that is not known here is not read. `per` is what the size is multiplied by. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(node ? require("./keywords.js") : root.PlayKeywords, node ? require("./answers.js") : root.PlayAnswers);
  if (node) module.exports = api;
  else root.PlayBoosts = api;
})(globalThis, function (Keywords, Answers) {
  "use strict";
  const COLORS = { white: "W", blue: "U", black: "B", red: "R", green: "G" },
    // The words that are not a kind of creature, even with the capital of a sentence.
    PLAIN =
      /^(?:creature|token|permanent|card|commander|artifact|enchantment|land|planeswalker|battle|instant|sorcery|kindred|legendary|basic|snow|white|blue|black|red|green|colorless|multicolored)$/i,
    // Words with a capital only for being the first ones, which ask for something else.
    ASKS =
      /^(?:(?:un)?tapped|attacking|blocking|equipped|enchanted|modified|historic|goaded|suspected|saddled|renowned|paired|transformed|target|that|those|another|noble|outlaws?|if|it|you|for|during|otherwise)$/i,
    LANDS = ["Plains", "Island", "Swamp", "Mountain", "Forest"];

  /* ---- Reading ---- */

  /* The kinds of creature keep their capital, which is how they are told from the other words:
   * "Goblins and Orcs", "artifact creatures", "nonland permanent". */
  function kindsOf(said) {
    const lists = said
      .replace(/(\bnon[a-z]+), (?=non)/gi, "$1 ")
      .split(/,? and\/or |,? and |,? or |, /)
      .map((each) => each.replace(/^an? /, "").trim().split(" "));
    let known = true;
    const kinds = lists.map((words) =>
      words.map((said) => {
        const [, not = "", bare] = /^(non-?)?(.+)$/i.exec(said) || [, "", ""],
          word = Answers.one(bare),
          plain = PLAIN.test(word);
        known &&= plain || (/^[A-Z][a-z'-]+$/.test(word) && !ASKS.test(word));
        return (not && "non-") + (plain ? word.toLowerCase() : word);
      }),
    );
    return known ? kinds : null;
  }
  // "creature card in your graveyard", "artifacts you control": what there is to count.
  function perOf(said, itself) {
    const what = said.replace(/^the number of /, ""),
      onto = (words) => (/^(?:it|them)$/.test(words) ? "it" : itself(words) ? "source" : null),
      many = (words, more) => {
        const kinds = words && kindsOf(words);
        return kinds && { kinds, ...more };
      };
    let found = /^(\S+(?: strike)?) counters? on (.+)$/.exec(what);
    if (found) return onto(found[2]) && { count: "counter", counter: found[1], on: onto(found[2]) };
    found = /^(experience|energy) counters? you have$/.exec(what);
    if (found) return { count: "player", counter: found[1] };
    if (/^cards? in your hand$/.test(what)) return { count: "hand" };
    if (/^basic land types? among lands you control$/.test(what)) return { count: "domain" };
    found = /^(.*?cards?) in (your graveyard|all graveyards)$/.exec(what);
    if (found) return many(found[1], { count: "graveyard", ...(found[2] === "all graveyards" && { all: true }) });
    found = /^(.+) attached to (.+)$/.exec(what);
    if (found) return onto(found[2]) && many(found[1], { count: "worn", on: onto(found[2]) });
    found = /^(other )?(.+) (you control|on the battlefield)$/.exec(what);
    return found && many(found[2], { count: "battlefield", ...(found[1] && { other: true }), ...(found[3] !== "you control" && { all: true }) });
  }
  const SIZE = /^(.+?)(?: also)? gets? ([+-])(\d+|X)\/([+-])(\d+|X)(.*)\.$/,
    // What else the sentence gives, after the size.
    MORE = /(?:,? and|,) (?:has|have|is|are|can|can't|loses?|gains?|attacks?|blocks?|assigns?|must|doesn't|don't)\b.*$/,
    MAYBE = /\b(?:as long as|while|until|unless it|if (?!able))\b/i,
    // A name before the ability says nothing, but for those that are a condition.
    NAMED = /^(?!Max speed|Solved|[IVX, ]+ — )[A-Z][^—.:]+ — /,
    HOST = /^(?:Enchanted|Equipped) [A-Za-z]+(?: has [a-z, ]+ and)?$/,
    HAS = "flying|defender|first strike|deathtouch|trample|vigilance|menace|reach|lifelink|haste",
    THEIRS = "your opponents control|an opponent controls",
    TEAM = new RegExp(`^(?:Each |All )?([Oo]ther )?([A-Za-z', -]+?)(?: (you control|${THEIRS}))?(?: (with|without) (${HAS}))?(?: (you control|${THEIRS}))?(?: that's (an? .+))?$`);
  function read(text, name, type = "") {
    if (!/\bgets? [+-]/.test(text || "") || /\b(?:Instant|Sorcery|Room)\b/.test(type)) return [];
    const itself = (words) =>
      /^(?:~|[Tt]his [A-Za-z]+)$/.test(words) ||
      (/^[A-Z]/.test(words) && !/^(?:The|A|An)$/.test(words) && (name.startsWith(words + " ") || name.startsWith(words + ",")));
    const found = [];
    for (const whole of text.replace(/\s*\([^)]*\)/g, "").replace(/"[^"]*"/g, "").split("\n")) {
      if (Answers.LATER.test(whole)) break;
      if (/^(?:When|Whenever|At the|As|\{|\[|•|[+−-]?\d)/.test(whole)) continue;
      for (const sentence of whole.trim().split(name).join("~").split(/(?<=\.)\s+/)) {
        const [, who, plus, power, more, tough, rest] = SIZE.exec(sentence.replace(/([^.])$/, "$1.").replace(NAMED, "")) || [];
        if (!who || MAYBE.test(sentence)) continue;
        const each = rest.replace(MORE, ""),
          [, counted] = /^(?: for each |, where X is )(.+)$/.exec(each) || [],
          hasX = power === "X" || tough === "X",
          per = counted && perOf(counted, itself);
        if (each ? !per || hasX !== each.startsWith(",") : hasX) continue;
        const size = (sign, n) => Number(sign + (n === "X" ? 1 : n)) || 0,
          // A number beside an X is not multiplied by it.
          plain = hasX ? [power === "X" ? 0 : size(plus, power), tough === "X" ? 0 : size(more, tough)] : [0, 0],
          pt = [hasX && power !== "X" ? 0 : size(plus, power), hasX && tough !== "X" ? 0 : size(more, tough)],
          add = (to) => {
            if (pt.some(Boolean)) found.push({ ...to, pt, ...(per && { per }) });
            if (plain.some(Boolean)) found.push({ ...to, pt: plain });
          };
        if (HOST.test(who)) add({ to: "host" });
        else if (itself(who)) add({ to: "self" });
        else {
          const [, other, plain, one, way, word, two, are] = TEAM.exec(who) || [],
            side = one || two,
            kinds = plain && !(one && two) && !(are && !/^creatures?$/.test(plain)) && kindsOf(are || plain);
          if (!kinds) continue;
          add({
            to: "team",
            kinds,
            ...(other && { other: true }),
            ...(side && { side: side === "you control" ? "mine" : "theirs" }),
            ...(word && { [way]: word }),
          });
        }
      }
    }
    return found;
  }

  /* ---- On the table ---- */

  // Whether all the words are true of a card. `tools` is the engine, which knows what a card is.
  function are(game, id, words, { faceOf, defOf, isCreature }) {
    const card = game.cards[id],
      def = defOf(game, card),
      face = faceOf(game, card),
      type = card.down ? "" : face.type.split("//")[0].toLowerCase(),
      colors = card.down ? [] : face.tint || (def.token ? def.colors : [...new Set((face.cost || "").match(/[WUBRG]/g))]);
    return words.every((said) => {
      const not = said.startsWith("non-"),
        word = said.replace(/^non-/, "");
      let is;
      if (word === "permanent" || word === "card") is = true;
      else if (word === "creature") is = isCreature(game, card);
      else if (word === "token") is = !!(card.token || def.token);
      else if (word === "commander") is = !!card.commander;
      else if (word === "colorless") is = !colors.length;
      else if (word === "multicolored") is = colors.length > 1;
      else if (COLORS[word]) is = colors.includes(COLORS[word]);
      else is = type.split(/[^a-z'-]+/).includes(word.toLowerCase()) || (!!face.every && !card.down && /^[A-Z]/.test(word));
      return is !== not;
    });
  }
  const some = (game, id, kinds, tools) => kinds.some((words) => are(game, id, words, tools));
  // "Equipped creature gets +1/+1 for each other artifact": other than the equipment.
  const isThing = (kinds) => kinds.every((words) => !words.includes("creature") && words.some((word) => /^(?:artifact|enchantment|Aura|Equipment)$/.test(word)));
  function timesOf(game, { to, per }, { id, seat, from }, tools) {
    const { zones, counters } = game.seats[seat],
      at = per.on === "it" ? id : from,
      all = (zone) => (per.all ? game.seats.flatMap((one) => one.zones[zone]) : zones[zone]),
      here = () => all("battlefield").filter((one) => !game.cards[one].out && !(per.other && one === (to === "host" && isThing(per.kinds) ? from : id)));
    if (per.count === "counter") return game.cards[at]?.counters[per.counter] || 0;
    if (per.count === "player") return counters[per.counter] || 0;
    if (per.count === "hand") return zones.hand.length;
    if (per.count === "domain") return LANDS.filter((land) => here().some((one) => are(game, one, [land], tools))).length;
    const ids =
      per.count === "graveyard" ? all("graveyard") : per.count === "worn" ? tools.attachedTo(game, at).flatMap((card) => (card.out ? [] : [card.id])) : here();
    return ids.filter((one) => some(game, one, per.kinds, tools)).length;
  }
  // What the cards on the table add to the power and to the toughness of one of them.
  function on(game, id, tools) {
    const sum = [0, 0],
      // Games that began before this have the numbers the person wrote for it.
      home = game.reads >= 4 ? game.seats.findIndex(({ zones }) => zones.battlefield.includes(id)) : -1;
    if (home < 0) return sum;
    for (const [seat, { zones }] of game.seats.entries()) {
      // The cards of the horde have their rules written one by one (horde-cards.js).
      if (seat && game.horde) continue;
      for (const from of zones.battlefield) {
        const card = game.cards[from];
        if (card.down || card.out) continue;
        const { boosts } = tools.faceOf(game, card);
        if (!boosts || tools.attachedTo(game, from).some((worn) => !worn.down && !worn.out && tools.faceOf(game, worn).bends?.includes("host"))) continue;
        for (const each of boosts) {
          if (each.to === "host" ? card.on !== id : each.to === "self" ? from !== id : !reaches(game, each, { id, home, from, seat }, tools)) continue;
          const n = each.per ? timesOf(game, each, { id, seat, from }, tools) : 1;
          sum[0] += each.pt[0] * n;
          sum[1] += each.pt[1] * n;
        }
      }
    }
    return sum;
  }
  function reaches(game, each, { id, home, from, seat }, tools) {
    if ((each.other && from === id) || (each.side && (each.side === "mine") !== (home === seat))) return false;
    if (!tools.isCreature(game, game.cards[id]) || !some(game, id, each.kinds, tools)) return false;
    const word = each.with || each.without;
    return !word || Keywords.on(game, id, tools).has(word) === !!each.with;
  }

  // What a face says, or nothing at all, so that most cards stay as small as they were.
  function of(face, card) {
    const boosts = read(face.oracle_text, face.name || card.name, face.type_line || card.type_line);
    return boosts.length ? { boosts } : {};
  }
  return { read, on, of };
});
