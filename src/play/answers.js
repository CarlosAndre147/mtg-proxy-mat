/* What a card answers by itself to something that happens, read from its text: "When this
 * creature enters, create a Treasure token.", "Whenever another creature dies, you gain 1
 * life." Only whole abilities are read, and one that has a single word that is not known here is
 * left alone: every pattern goes from the first letter to the last. When it answers is read here,
 * and what it does in effects.js.
 *
 *   { when: [{ what, ... }], does: [{ do, ... }], may, turn, if, modes, zone, unless }
 *
 * `turn` is once each turn, `if` what has to be true then (conditions.js), and `modes` what there is
 * to choose from, { least, most, fresh, list: [{ says, does, may }] }, as a spell has them. `zone`
 * is where it is heard from when that is not the battlefield, "graveyard" or "command", and
 * `unless` what an opponent may pay for it not to be done, which leaves it to be asked.
 *
 * A moment is about cards, as a kind of conditions.js with `side`, `self`, `host` or `other`, or about
 * a player. `whose` is "theirs" or "each" where it is not only the person, `once` is for all of
 * them together, `nth` which one of the turn, `first` that it is the first time, and `during` whose
 * turn it has to be, "mine" or "theirs". What the text says of that card or of that player goes in
 * `does` as { came: "card" } and { came: "player" }.
 *
 * "gathered" is when there come to be `least` of a kind, `led` an attack of the card or of the
 * commander, `step` what the untap step untapped, and mana may be of the "chosen" color (`made`) or of a
 * land with the same name as the card that this one exiled (`twin`).
 *
 * An attack has `soon` when what it does has to be done before the damage, which comes with the
 * attack itself: it is only offered to whoever tells of the attack before it is made (offers.js). So
 * has an upkeep what comes before the card of the turn, for who passes the turn with `hold` (game.js).
 *
 * `bends` has what a card changes in what others do ("If one or more tokens would be
 * created..."). While one of those is on the table, nobody knows the number from here. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(node ? require("./effects.js") : root.PlayEffects);
  if (node) module.exports = api;
  else root.PlayAnswers = api;
})(globalThis, function (Effects) {
  "use strict";
  const { one, capital, countOf, COLORS, HOSTED, LATER, SAYS_NOTHING, itselfOf, lineOf } = Effects,
    // A spell is told by them too.
    TYPES = [...Effects.TYPES, "Instant", "Sorcery"];

  /* ---- What happened ---- */

  /* A word before the ability that says nothing of its own ("Landfall — Whenever...", "Keen
   * Senses — When..."). A few of them are a condition, which the card then explains in another
   * place ("Max speed is 4."): a word that is not known and comes again is not read, and neither
   * is a chapter, a choice made before ("• Khans") or a number. */
  const CONDITION = /^(?:Max speed|Solved|To solve|∞|[IVX]+(?:, [IVX]+)*)$/i;
  function opened(line, text) {
    if (SAYS_NOTHING.test(line)) return line.replace(SAYS_NOTHING, "");
    // "Descend 4": the ability itself says how many cards it wants.
    if (/^(?:Descend \d+|Fathomless descent) — .*\bpermanent cards? in your graveyard\b/.test(line)) return line.replace(/^[^—]+— /, "");
    // "10,000 Needles", "Nitro-9", "I. AM. TALKING!", and never "Descend 4" or a chapter.
    const [all, word] = /^((?:\.\.\. )?[A-Z][^—«".:{}\d•]{1,60}[!?]?|\d{1,3}(?:,\d{3})* [A-Z][a-z]+|[A-Z][a-z]+-\d|(?:[A-Z]+\. ){2,}[A-Z]+!) — (?=When|At )/.exec(line) || [];
    if (!all || CONDITION.test(word) || text.toLowerCase().split(word.toLowerCase()).length > 2) return line;
    return line.slice(all.length);
  }
  // "creature", "nontoken artifact creature", "Elf or Warrior", "creature token": the words that
  // have to be in a line of types, or nothing when it asks for more than that. Before them may
  // come how it has to be ("tapped", "nonblack", "multicolored"), and after them "with power 4
  // or greater". A color is a letter, "C" for none and "M" for more than one.
  const STATES = { tapped: ["tapped", true], untapped: ["tapped", false], attacking: ["attacking", true] },
    HUES = { ...COLORS, colorless: "C", multicolored: "M" },
    WORDS = "(flying|reach|defender|haste|first strike|double strike|deathtouch|lifelink|menace|trample|vigilance|indestructible|infect|decayed|shadow|hexproof|shroud|skulk|fear|intimidate|horsemanship)",
    // What comes after the types, each with what it adds to the kind.
    TAILS = [
      [/ with (power|toughness|mana value) (\d+) or (greater|less)$/, ([, what, n, way]) => ({ [MEASURE[what]]: { [way === "less" ? "most" : "least"]: Number(n) } })],
      [/ with (power|toughness|mana value) (\d+)$/, ([, what, n]) => ({ [MEASURE[what]]: { least: Number(n), most: Number(n) } })],
      [/(?: each)? with power greater than its base power$/, () => ({ grown: true })],
      [/(?: with| that each have) toughness greater than (?:its|their) power$/, () => ({ tall: true })],
      [/ with base power (\d+)$/, ([, n]) => ({ base: [Number(n), null] })],
      [/ with base power and toughness (\d+)\/(\d+)$/, ([, p, t]) => ({ base: [Number(p), Number(t)] })],
      [/ with (power|toughness|mana value) (\d+), (\d+), or (\d+)$/, ([, what, a, b, c]) => (Number(b) - a === 1 && c - b === 1 ? { [MEASURE[what]]: { least: Number(a), most: Number(c) } } : null)],
      [new RegExp(` with ${WORDS}$`), ([, word]) => ({ has: [word] })],
      [new RegExp(` without ${WORDS}$`), ([, word]) => ({ lacks: [word] })],
      [/ with (?:an? |one or more )?(?:(\S+) )?counters? on (?:it|them)$/, ([, kind]) => (/^(?:more|other|additional)$/.test(kind) ? null : { counter: kind || "any" })],
      [/ of the chosen (type|color)$/, ([, what]) => ({ chosen: what })],
      [/ that's enchanted or equipped$/, () => ({ state: ["enchanted", "equipped"] })],
      [/ with \{X\} in (?:its|their) mana costs?$/, () => ({ inCost: "{X}" })],
      [/ (?:you|but) don't own$/, () => ({ stolen: true })],
      [/ you own$/, () => ({ stolen: false, side: "mine" })],
      [/ that's both (white|blue|black|red|green) and (white|blue|black|red|green)$/, ([, ...words]) => ({ hues: words.map((word) => COLORS[word]), both: true })],
      [/ that's (white|blue|black|red|green), (white|blue|black|red|green), (white|blue|black|red|green), or (white|blue|black|red|green)$/, ([, ...words]) => ({ hues: words.map((word) => COLORS[word]) })],
      [/ that has an Adventure$/, () => ({ adventure: true })],
      [/ (?:that has|with) (convoke|cascade)$/, ([, mark]) => ({ mark })],
    ],
    MEASURE = { power: "power", toughness: "toughness", "mana value": "mv" };
  const HUE = "(?:white|blue|black|red|green)";
  function kindOf(said) {
    let left = said,
      token = null,
      found;
    const without = [],
      more = {};
    for (let again = true; again; ) {
      again = false;
      for (const [how, make] of TAILS) {
        if (!(found = how.exec(left))) continue;
        const tail = make(found);
        if (!tail || Object.keys(tail).some((key) => key in more)) return null;
        Object.assign(more, tail);
        left = left.slice(0, found.index);
        again = true;
      }
    }
    const before = left.length;
    // "A 1/1 creature"
    left = left.replace(/^(\d+)\/(\d+) (?=[a-z])/, (_, ...size) => {
      for (const [i, what] of ["power", "toughness"].entries()) more[what] = { least: Number(size[i]), most: Number(size[i]) };
      return "";
    });
    if (/^renowned /.test(left) && !more.has) [more.has, left] = [["renowned"], left.slice(9)];
    left = left.replace(/^nontoken,? /, () => ((token = false), ""));
    // "A blue, black, or red spell"
    const [listed, first] = new RegExp(`^((?:${HUE}, )*${HUE},? or ${HUE}) (?=[a-z])`).exec(left) || [];
    if (listed && !more.hues) {
      more.hues = first.split(/,? or |, /).map((word) => COLORS[word]);
      left = left.slice(listed.length);
    }
    // A comma goes between two of them: "a noncreature, nonland card".
    while ((found = /^(tapped|untapped|attacking|modified|enchanted|equipped|face-down|colorless|multicolored|white|blue|black|red|green|non-?(?:white|blue|black|red|green)),? /.exec(left))) {
      const [all, word] = found,
        [key, value] = STATES[word] || (/^(?:modified|enchanted|equipped|face-down)$/.test(word) ? ["state", [word]] : ["color", HUES[word]]);
      if (value === undefined) without.push(COLORS[word.replace(/^non-?/, "")]);
      else if (key in more) return null;
      else more[key] = value;
      left = left.slice(all.length);
    }
    const described = left.length < before;
    left = left.replace(/^nontoken,? /, () => ((token = false), ""));
    left = left.replace(/ tokens?$|^tokens?$/, () => ((token = true), ""));
    while ((found = /^non-?(land|creature|artifact|enchantment|basic|legendary|[A-Z][a-z]+),? /.exec(left))) {
      without.push(capital(found[1]));
      left = left.slice(found[0].length);
    }
    // Historic is what is legendary, an artifact or a Saga.
    left = left.replace(/^historic(?= permanents?$|$)/, "legendary, artifact, or Saga").replace(/^outlaws?(?= permanents?$|$)/, "Assassin, Mercenary, Pirate, Rogue, or Warlock");
    const types = [];
    for (const each of left.split(/,? (?:and\/)?or |, /)) {
      if (!each && (token != null || Object.keys(more).length)) continue;
      const words = [];
      for (const word of each.split(" ")) {
        const plain = one(word);
        if (/^permanents?$/.test(word)) continue;
        else if (/^commanders?$/.test(word)) more.commander = true;
        else if (TYPES.includes(capital(plain)) && /^[a-z]/.test(word)) words.push(capital(plain));
        else if (/^(legendary|basic|snow)$/.test(word)) words.push(capital(word));
        else if (/^[A-Z][a-z]+$/.test(word)) words.push(plain);
        else return null;
      }
      types.push(words);
    }
    // "An enchanted creature or enchantment creature": the first word is only of one of them.
    if (described && types.filter((words) => words.includes("Creature")).length > 1) return null;
    // "Ninja or Rogue creatures": the type at the end is of every kind that was named before it.
    const noun = types.length > 1 && types.at(-1).length === 2 && types.at(-1)[1];
    if (TYPES.includes(noun) && types.slice(0, -1).every((words) => words.length === 1 && !TYPES.includes(words[0]) && !/^(?:Legendary|Basic|Snow)$/.test(words[0])))
      for (const words of types.slice(0, -1)) words.push(noun);
    return {
      ...(types.some((words) => words.length) && { types }),
      ...(token != null && { token }),
      ...(without.length && { without }),
      ...more,
    };
  }
  // The words of this list that come before other cards keep more than one kind apart.
  const FROM_THERE = "(?: under (your|an opponent's) control)?(?: from (your graveyard|a graveyard|exile))?",
    PLAYERS = /^(?:a player|an opponent|a player or planeswalker|an opponent or planeswalker|a player or battle|one of your opponents|one or more of your opponents|one or more opponents|one or more players)$/;
  /* What a card does or what happens to it, each with how it is written, and what else it tells. The
   * attacks and the blows of the others are only at the person: there is nobody else here. */
  const VERBS = [
    [new RegExp(`^enters?(?: the battlefield)?( tapped| untapped)?${FROM_THERE}$`), ([, how, under, from]) => ({
      what: "enters",
      ...(how && { tapped: how === " tapped" }),
      ...(under && { side: under === "your" ? "mine" : "theirs" }),
      ...(from && { from: from === "exile" ? from : "graveyard" }),
    })],
    [/^(?:dies?|(?:is|are) put into a graveyard(?: from the battlefield)?)$/, () => ({ what: "dies" })],
    // "your graveyard" is where the cards of the person go.
    [/^(?:is|are) put into your graveyard from the battlefield$/, () => ({ what: "dies", side: "mine" })],
    [/^(?:is|are) put into an opponent's graveyard from the battlefield$/, () => ({ what: "dies", side: "theirs" })],
    [/^leaves? the battlefield$/, () => ({ what: "leaves" })],
    [/^leaves? the battlefield without dying$/, () => ({ what: "leaves", to: "elsewhere" })],
    [/^(?:is|are) (?:put into exile(?: from the battlefield)?|exiled from the battlefield)$/, () => ({ what: "leaves", to: "exile" })],
    [/^(?:is|are) put into a graveyard from anywhere$/, () => ({ what: "buried" })],
    [/^attacks?( a player| you(?: or a planeswalker you control| and\/or one or more planeswalkers you control)?| one of your opponents(?: or a planeswalker they control)?| an opponent)?$/, ([, whom = ""]) => ({
      what: "attacks",
      ...(whom.startsWith(" you") && { side: "theirs" }),
      ...(/opponent/.test(whom) && { side: "mine" }),
      ...(whom === " a player" && { per: "player" }),
    })],
    [/^attacks? alone$/, () => ({ what: "attacks", alone: true })],
    /* Nobody blocks in the race and the horde does not either, but the cards of whoever plays along
     * may: it is only known to the person (`blocked`). */
    [/^becomes? blocked$/, () => ({ what: "attacks", blocked: true })],
    [/^attacks? and (?:isn't|aren't) blocked$/, () => ({ what: "attacks", blocked: false })],
    [/^becomes? monstrous$/, () => ({ what: "monstrous" })],
    [/^becomes? the target of a spell(?: or ability)?( you control| an opponent controls)?$/, ([, whose = ""]) => ({ what: "cast", aims: true, ...(!/you/.test(whose) && { whose: whose ? "theirs" : "each" }) })],
    // Who blocks the person is never known: only the horde attacks, and it is them who block.
    [/^blocks?$/, () => ({ what: "blocks" })],
    [/^becomes? (tapped|untapped)$/, ([, what]) => ({ what })],
    // The damage that is not of a combat is written nowhere, so that part of it is not heard.
    [/^deals? (?:combat )?damage to (.+)$/, ([, whom]) =>
      whom === "you" ? { what: "hits", side: "theirs" } : PLAYERS.test(whom) && { what: "hits", ...(/opponent/.test(whom) && { side: "mine" }), ...(/^one or more/.test(whom) && { joint: true }) }],
    [/^deals? (?:combat )?damage$/, () => ({ what: "hits", any: true })],
    [/^(?:is|are) turned face up$/, () => ({ what: "up" })],
    // The other side has the ability, and it is there with the name it has now.
    [/^transforms?(?: into ~)?$/, () => ({ what: "turned" })],
    [/^(?:is|are) sacrificed$/, () => ({ what: "sacrificed" })],
    [/^is dealt (?:combat )?damage$/, () => ({ what: "hurt" })],
  ];
  const VERB = /(?:enters?|dies?|leaves?|attacks?|blocks?|becomes?|deals?|transforms?|is|are)\b/;
  // "enters or attacks", "dies or is put into exile": nothing when one of them is not known.
  function verbsOf(said) {
    for (const [how, make] of VERBS) {
      const found = how.exec(said),
        verb = found && make(found);
      if (verb) return [verb];
    }
    const [, first, rest] = /^(.+?),? or (.+)$/.exec(said) || [];
    const all = first && [verbsOf(first), verbsOf(rest)];
    if (!all?.every(Boolean)) {
      const parts = said.split(/, or |, /);
      return parts.length > 2 && parts.every((part) => VERBS.some(([how]) => how.test(part))) ? parts.flatMap(verbsOf) : null;
    }
    return all.flat();
  }
  /* The steps, and whose turn they are of: the person's when nothing is told, anybody's with
   * "each" and the other side's with "theirs". */
  const STEPS = [
    ["upkeep", /^your upkeep$/],
    ["upkeep", /^each(?: player's)? upkeep$/, "each"],
    ["upkeep", /^each (?:opponent's|other player's) upkeep$/, "theirs"],
    ["upkeep", /^the upkeep of (?:enchanted|equipped) \w+'s controller$/, "host"],
    ["draw", /^your draw step$/],
    ["draw", /^each player's draw step$/, "each"],
    ["draw", /^the draw step of (?:enchanted|equipped) \w+'s controller$/, "host"],
    ["draw", /^each (?:opponent's|other player's) draw step$/, "theirs"],
    ["main", /^your (?:first|precombat) main phase$/],
    ["main", /^each player's (?:first|precombat) main phase$/, "each"],
    ["main second", /^each of your main phases$/],
    ["combat", /^combat on your turn$/],
    ["combat", /^(?:each combat|combat on each player's turn)$/, "each"],
    ["combat", /^combat on each opponent's turn$/, "theirs"],
    ["second", /^(?:your (?:second|postcombat) main phase|each of your postcombat main phases)$/],
    ["end", /^your end step$/],
    ["end", /^(?:the|each(?: player's)?) end step$/, "each"],
    ["end", /^each (?:opponent's|other player's) end step$/, "theirs"],
    ["end", /^the end step of (?:enchanted|equipped) \w+'s controller$/, "host"],
  ];
  const NTHS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"],
    nth = (word) => NTHS.indexOf(word) + 1;
  /* Who something is told of: the card itself, what it is on, or a kind of card, and with
   * "~ or another Elf you control" both the card and the kind. Nothing when it is none of them. */
  const SIDE = / (you control|an opponent controls|your opponents control|you don't control)(?= |$)/;
  function subjectOf(said, itself) {
    if (itself(said)) return [{ self: true }];
    const [, some, but] = /^((?:an?|one or more) .+) other than (.+)$/.exec(said) || [];
    if (but) return itself(but) ? subjectOf(some, itself)?.map((each) => ({ ...each, other: true })) || null : null;
    if (HOSTED.test(said)) return [{ host: true }];
    const [, own, on] = /^(.+?) or ((?:enchanted|equipped) \w+)$/.exec(said) || [];
    if (on && itself(own) && HOSTED.test(on)) return [{ self: true }, { host: true }];
    if (said === "your commander") return [{ commander: true, side: "mine" }];
    const [, me, many, rest] = /^(?:(.+?) or )?(another|an?|one or more(?: other)?) (.+)$/.exec(said) || [];
    if (!many || (me && !itself(me))) return null;
    const [, whose] = SIDE.exec(rest) || [],
      kind = kindOf(whose ? rest.replace(SIDE, "") : rest);
    if (!kind) return null;
    const whoEver = {
      ...kind,
      ...(/another|other/.test(many) && !me && { other: true }),
      ...(/more/.test(many) && { once: true }),
      ...(whose && { side: whose === "you control" ? "mine" : "theirs" }),
    };
    return me ? [{ self: true }, { ...whoEver, other: true }] : [whoEver];
  }
  /* The kind of the cards of a spell, a discard or a sacrifice. "noncreature" or "blue" with no
   * type after it is said of any card. */
  const BARE = /^(?:non-?[A-Za-z]+(?:,? non-?[A-Za-z]+)*|(?:(?:white|blue|black|red|green),? (?:or )?)*(?:white|blue|black|red|green)|colorless|multicolored)$/;
  function namedKind(said, tail = "") {
    if (!said && !tail) return {};
    const kind = kindOf((!said || BARE.test(said) ? (said ? said + " " : "") + "permanent" : said) + tail);
    return kind && !("tapped" in kind) && !kind.attacking && !kind.state && !kind.commander && !kind.counter && !(kind.stolen && !tail) ? kind : null;
  }
  // The same of a card that is nowhere on the table: a permanent card is one that may get there.
  function cardKind(said) {
    const kind = namedKind(said);
    return kind && /\bpermanent$/.test(said || "") ? { ...kind, without: [...(kind.without || []), "Instant", "Sorcery"] } : kind;
  }
  const KIN = (said, itself, what, more = {}) => {
    const who = subjectOf(said, itself);
    return who && who.map((each) => ({ what, ...each, ...more }));
  };
  const ONCE = / for the first time (?:each turn|during each of (your|their) turns)$/,
    ONES = { you: undefined, "a player": "each", "an opponent": "theirs", "another player": "theirs" },
    // Whose it is, as a moment has it.
    by = (who) => ONES[who] && { whose: ONES[who] },
    SPELL_FROM = { "from anywhere other than your hand": "elsewhere", "from anywhere other than their hand": "elsewhere", "from your hand": "hand", "from their hand": "hand", "from your graveyard": "graveyard", "from a graveyard": "graveyard", "from exile": "exile", "from your library": "library" };
  /* The moments that are not a card coming, going or attacking, each with how it is written. */
  const MOMENTS = [
    [/^you gain life$/, () => [{ what: "life" }]],
    [/^you lose life$/, () => [{ what: "lost" }]],
    [/^you gain or lose life$/, () => [{ what: "life" }, { what: "lost" }]],
    [/^you attack$/, () => [{ what: "attacks", you: true }]],
    // What a curse is on is not written anywhere, so whether it was that one is asked.
    [/^(?:enchanted player is attacked|a player attacks enchanted player(?: with one or more creatures)?)$/, () => [{ what: "attacks", you: true, per: "player", cursed: true }]],
    [/^you attack a player$/, () => [{ what: "attacks", you: true, per: "player" }]],
    [/^you attack with creatures with total power (\d+) or greater$/, ([, n]) => [{ what: "attacks", you: true, total: Number(n) }]],
    [/^(?:a player attacks|you attack) one of your opponents$/, () => [{ what: "attacks", you: true, per: "player" }]],
    [/^(?:a player attacks|you attack) one or more of your opponents$/, () => [{ what: "attacks", you: true }]],
    // Either of the two is enough, and it comes once for both.
    [/^you attack with (.+) and\/or your commander$/, ([, me], itself) => itself(me) && [{ what: "attacks", you: true, led: true }]],
    [/^you attack with (.+) and another (.+)$/, ([, me, said], itself) => { const kind = itself(me) && kindOf(said); return kind && [{ what: "attacks", self: true, with: 1, among: kind }]; }],
    [
      /^(you|a player|another player|an opponent) attacks?( you)?(?: with (one|two|three|four|five|six|seven|eight) or more (.+)| with creatures)$/,
      ([, who, at, n = "one", said = "creatures"]) => {
        const kind = said === "creatures" ? {} : kindOf(said),
          least = countOf(n) > 1 && { least: countOf(n) };
        if (!kind || (at && who === "you")) return null;
        const own = { what: "attacks", you: true, ...kind, ...least },
          theirs = { what: "attacks", side: "theirs", once: true, ...kind, ...least };
        return who === "you" ? [own] : who === "a player" && !at ? [own, theirs] : [theirs];
      },
    ],
    [/^you attack a player with (one|two|three|four|five) or more (.+)$/, ([, n, said]) => {
      const kind = said === "creatures" ? {} : kindOf(said);
      return kind && [{ what: "attacks", you: true, per: "player", ...kind, ...(countOf(n) > 1 && { least: countOf(n) }) }];
    }],
    [/^(?:an opponent|a player|another player) attacks you(?: or a planeswalker you control| and\/or one or more planeswalkers you control)?$/, () => [{ what: "attacks", side: "theirs", once: true }]],
    [/^a player attacks$/, () => [{ what: "attacks", you: true }, { what: "attacks", side: "theirs", once: true }]],
    [/^(.+?) attacks for the first time each turn$/, ([, who], itself) => KIN(who, itself, "attacks", { first: true })],
    [
      /^(two|three|four|five) or more (.+) you control attack$/,
      ([, n, said]) => {
        const kind = said === "creatures" ? {} : kindOf(said);
        return kind && [{ what: "attacks", you: true, ...kind, least: countOf(n) }];
      },
    ],
    [
      /^(.+?) and at least (one|two|three) (?:other )?(.+) attack$/,
      ([, me, n, said], itself) => {
        const kind = kindOf(said),
          who = kind && (itself(me) || HOSTED.test(me)) && subjectOf(me, itself);
        return who && who.map((each) => ({ what: "attacks", ...each, with: countOf(n), ...(!/^creatures?$/.test(said) && { among: kind }) }));
      },
    ],
    // Which they are the person knows.
    [/^(.+?) (blocks or )?becomes blocked by (one or more|an?) (.+)$/, ([, who, also, many, said], itself) => {
      const against = kindOf(said),
        all = against && !(also && many !== "one or more") && (itself(who) || HOSTED.test(who)) && subjectOf(who, itself);
      // By "a creature" it comes as many times as there are of them, and only the person can count.
      return all && all.flatMap((each) => [...(also ? [{ what: "blocks", ...each, against, once: true }] : []), { what: "attacks", ...each, blocked: true, ...(many !== "one or more" && { apart: true }) }]);
    }],
    [/^(.+?) blocks or becomes blocked$/, ([, who], itself) => { const all = KIN(who, itself, "blocks"); return all && [...all, ...KIN(who, itself, "attacks", { blocked: true })]; }],
    [/^you control no (other )?([A-Z][a-z]+?|creature|artifact|enchantment|land)s?$/, ([, other, said]) => { const kind = kindOf(said); return kind && [{ what: "none", ...kind, ...(other && { other: true }) }]; }],
    [/^you control (an?|[a-z]+ or more) ([^,]+)$/, ([, n, said]) => {
      const kind = kindOf(n.length > 2 ? said.split(" ").map((word, i, all) => (i === all.length - 1 || TYPES.includes(capital(one(word))) ? one(word) : word)).join(" ") : said),
        least = n.length > 2 ? manyOf(n.split(" ")[0]) : 1;
      return kind && least > 0 && [{ what: "gathered", ...kind, least }];
    }],
    [/^(?:there are no (creature|land)s on the battlefield|no (creature|land)s are on the battlefield)$/, ([, one, two]) => [{ what: "none", ...kindOf(one || two), side: "any" }]],
    [/^the last (\S+) counter is removed from (.+)$/, ([, kind, who], itself) => itself(who) && [{ what: "emptied", self: true, kind }]],
    [new RegExp(`^the (${NTHS.slice(1).join("|")}) (\\S+) counter is put on (.+)$`), ([, n, kind, who], itself) => itself(who) && [{ what: "counters", self: true, kind, to: nth(n) }]],
    // Said of how it is, it comes when it gets there.
    [/^(.+?) has no (\S+) counters on it$/, ([, who, kind], itself) => itself(who) && [{ what: "emptied", self: true, kind }]],
    [/^(.+?) has (\S+) or more (\S+) counters on it$/, ([, who, n, kind], itself) => itself(who) && manyOf(n) > 0 && [{ what: "counters", self: true, kind, to: manyOf(n) }]],
    [/^there are (\S+) or more (\S+) counters on (.+)$/, ([, n, kind, who], itself) => itself(who) && manyOf(n) > 0 && [{ what: "counters", self: true, kind, to: manyOf(n) }]],
    // A look at the top cards may have been for something else.
    [/^you scry or surveil$/, () => [{ what: "looked" }]],
    [/^you (scry|surveil)$/, ([, how]) => [{ what: "looked", how }]],
    [/^you get one or more \{E\}$/, () => [{ what: "energy" }]],
    [/^you attack with your commander$/, () => [{ what: "attacks", you: true, commander: true }]],
    [/^you play a card$/, () => [{ what: "landed", types: [["Land"]] }, { what: "cast" }]],
    [/^you cast or cycle (.+)$/, ([, me], itself) => itself(me) && [{ what: "cast", self: true }, { what: "cycled", self: true }]],
    // Whether it was kicked is asked, of the ones that can be.
    // Of the two halves only one is so of any spell.
    [/^you cast a noncreature or ([A-Z][a-z]+) spell$/, ([, kind]) => [{ what: "cast", without: ["Creature"] }, { what: "cast", types: [["Creature", kind]] }]],
    [/^you cast a kicked spell$/, () => [{ what: "cast", kicked: true }]],
    /* An aura or an equipment that comes to a card or goes from it. Which of the two is told in
     * `against`, and then it is that one that came with the moment. */
    [/^(.+?) becomes (attached to|unattached from) an? (creature|permanent)$/, ([, me, how, said], itself) => itself(me) && [{ what: how === "attached to" ? "attached" : "unattached", self: true, against: kindOf(said) }]],
    [/^an Aura becomes attached to (.+)$/, ([, me], itself) => itself(me) && [{ what: "attached", types: [["Aura"]], onto: "self" }]],
    [/^an Aura you control becomes attached to a creature you control$/, () => [{ what: "attached", types: [["Aura"]], side: "mine", against: { types: [["Creature"]], side: "mine" } }]],
    [/^you choose a creature as your Ring-bearer$/, () => [{ what: "tempted", bearer: true }]],
    [/^one or more cards are put into exile from your library and\/or your graveyard$/, () => [{ what: "banished", once: true }]],
    // Whose life is the greatest is asked.
    [/^(.+?) attacks the player with the most life or tied for most life$/, ([, who], itself) => (itself(who) || HOSTED.test(who)) && [{ what: "attacks", ...subjectOf(who, itself)[0], most: true }]],
    [
      /^(two|three|four|five) or more (.+) you control attack a player$/,
      ([, n, said]) => {
        const kind = said === "creatures" ? {} : kindOf(said);
        return kind && [{ what: "attacks", you: true, per: "player", ...kind, least: countOf(n) }];
      },
    ],
    [
      /^(an?|one or more) (?:(.+?) )?cards? (?:is|are) put into (?:a graveyard|graveyards) from anywhere( other than the battlefield)?$/,
      ([, many, said, but]) => {
        const kind = cardKind(said);
        return kind && [{ what: "buried", ...kind, ...(but && { from: "elsewhere" }), ...(/more/.test(many) && { once: true }) }];
      },
    ],
    [/^this Class becomes level (\d)$/, ([, n]) => [{ what: "counters", self: true, kind: "level", to: Number(n) }]],
    [/^(?:you win|a player wins) a coin flip$/, () => [{ what: "flipped" }]],
    // What a spell is pointed at is asked. Of the abilities that do the same nothing is heard.
    [/^you commit a crime$/, () => [{ what: "cast", aims: "other" }]],
    [
      /^(.+?) becomes? the target of (?:a|an) (?:([A-Za-z]+(?: or [A-Za-z]+)?) )?spell(?: or ability)?( you control| an opponent controls)?$/,
      ([, whom, kind, whose = ""], itself) => {
        const aims = itself(whom) ? "self" : HOSTED.test(whom) ? "host" : /^(?:you (?:or|and\/or) )?(?:an?|another|one or more|at least one) [A-Za-z -]+ you control$|^you$/.test(whom) && "other",
          said = kind ? namedKind(kind) : {};
        return aims && said && [{ what: "cast", aims, ...said, ...(!/you/.test(whose) && { whose: whose ? "theirs" : "each" }) }];
      },
    ],
    // Only of those that fell in the same fight it is known who hit them.
    [/^a creature dealt damage by (.+?) this turn dies$/, ([, who], itself) => (itself(who) || HOSTED.test(who)) && subjectOf(who, itself).map((each) => ({ what: "slain", ...each }))],
    [/^(?:you're dealt (?:combat )?damage|combat damage is dealt to you(?: or a planeswalker you control)?|a source(?: an opponent controls)? deals (?:combat )?damage to you)$/, () => [{ what: "hits", side: "theirs", once: true }]],
    // The horde attacks and the person blocks, and only that is told blow by blow.
    [/^(.+?) deals (?:combat )?damage to (?:a|one or more) creatures?$/, ([, who], itself) => (itself(who) || HOSTED.test(who)) && subjectOf(who, itself).map((each) => ({ what: "struck", ...each }))],
    // Whose damage it was is not told, so of that one nothing can be said.
    [/^a (?:source|creature) deals (?:combat )?damage to (.+)$/, ([, who], itself) => itself(who) && [{ what: "hurt", self: true }]],
    [/^(.+?) is dealt (?:combat )?damage$/, ([, who], itself) => (itself(who) || HOSTED.test(who) || /^an? .+ you control$/.test(who)) && subjectOf(who, itself)?.map((each) => ({ what: "hurt", ...each }))],
    // Who is blocked by them is not known here, but for the ones of the horde.
    [/^(.+?) blocks(?: or becomes blocked by)? (?:an? )(.+)$/, ([, who, said], itself) => {
      const against = kindOf(said),
        all = against && (itself(who) || HOSTED.test(who)) && subjectOf(who, itself);
      return all && all.map((each) => ({ what: "blocks", ...each, against }));
    }],
    [
      /^(you put )?(one or more|an?) (?:([+-]1\/[+-]1|[a-z]+) )?counters? (?:are|is) put on (.+)$/,
      ([, you, many, kind, on], itself) => eachCounter(!!you, many, kind, on, itself),
    ],
    // "Whenever you put one or more +1/+1 counters on a creature you control"
    [
      /^(you) put (one or more|an?) (?:([+-]1\/[+-]1|[a-z]+) )?counters? on (.+)$/,
      ([, , many, kind, on], itself) => eachCounter(true, many, kind, on, itself),
    ],
    [
      /^(you|a player|an opponent) draws? (?:(a|one or more) cards?|(?:your|their) (first or second|second|third|fourth|fifth) card( (?:each|in a) turn)?)( except the first one they draw in each of their draw steps)?$/,
      ([, who, many, which, each, but]) =>
        (which === "first or second" ? [1, 2] : [which && nth(which)]).map((at) => ({
          what: "drawn",
          ...by(who),
          ...(at ? { nth: at } : many !== "a" && { once: true }),
          ...(but && { but: "step" }),
          ...(at && !each && { turnOnly: true }),
        })),
    ],
    [/^(an opponent|a player) loses life$/, ([, who]) => [{ what: "lost", ...by(who) }]],
    [/^one or more (?:of your opponents|opponents) are dealt combat damage$/, () => [{ what: "hits", side: "mine", once: true, joint: true }]],
    [/^you turn (an?|another) (.+) face up$/, ([, many, said]) => { const kind = kindOf(said); return kind && [{ what: "up", ...kind, side: "mine", ...(many === "another" && { other: true }) }]; }],
    // "a noncreature spell or a Dragon spell"
    [/^(you cast )(an? [^ ]+ spell) or (an? [^ ]+ spell)$/, ([, who, ...each], itself) => { const all = each.map((said) => eventsOf(who + said, itself)); return all.every(Boolean) && all.flat(); }],
    [/^(?:an opponent is dealt|a source you control deals|you deal) combat damage(?: to an opponent)?$/, () => [{ what: "hits", side: "mine" }]],
    [
      /^(?:you|a player) (?:cycles? or )?discards? (a|an|another|one or more) (?:(.+?) )?cards?$/,
      ([, many, said]) => {
        const kind = cardKind(said);
        return kind && [{ what: "discard", ...kind, ...(many === "one or more" && { once: true }) }];
      },
    ],
    [/^(?:you|a player) cycles? (.+)$/, ([, me], itself) => (itself(me) || me === "this card" ? [{ what: "cycled", self: true }] : /^(?:a|another) card$/.test(me) && [{ what: "cycled" }])],
    // Of what an opponent sacrifices nothing is told here, so of "a player" it is the person.
    [
      /^(you|a player) sacrifices? (another|an?|one or more(?: other)?) (.+)$/,
      ([, , many, said]) => {
        const kind = namedKind(said);
        return kind && [{ what: "sacrificed", ...kind, ...(/another|other/.test(many) && { other: true }), ...(/more/.test(many) && { once: true }) }];
      },
    ],
    [
      /^you create (a|one or more) (?:(.+?) )?tokens?$/,
      ([, many, said]) => {
        const kind = said ? kindOf(said) : {};
        return kind && [{ what: "made", ...kind, ...(many !== "a" && { once: true }) }];
      },
    ],
    [/^you create or sacrifice a token$/, () => [{ what: "made" }, { what: "sacrificed", token: true }]],
    // A land that something puts there is not played, and one that comes from another place than the
    // hand may be either.
    [
      /^(?:you|a player) plays? (an?|another) (?:(.+?) )?land$/,
      ([, many, said]) => {
        const kind = namedKind(said ? said + " land" : "land");
        return kind && [{ what: "landed", ...kind, ...(many === "another" && { other: true }) }];
      },
    ],
    [/^(?:you play|a player plays) a land from exile$/, () => [{ what: "landed", types: [["Land"]], from: "exile" }]],
    [/^you play a card from exile$/, () => [{ what: "landed", types: [["Land"]], from: "exile" }, { what: "cast", from: "exile" }]],
    [
      /^(an?|one or more) (?:(.+?) )?cards? (?:is|are) put into (your|an opponent's) graveyard from (anywhere(?: other than the battlefield)?|(?:your|their) library)$/,
      ([, many, said, whose, from]) => {
        const kind = cardKind(said);
        return kind && [{ what: "buried", ...kind, side: whose === "your" ? "mine" : "theirs", ...(from !== "anywhere" && { from: /library/.test(from) ? "library" : "elsewhere" }), ...(/more/.test(many) && { once: true }) }];
      },
    ],
    [
      /^(an?|one or more) (?:(.+?) )?cards? leaves? your graveyard$/,
      ([, many, said]) => {
        const kind = cardKind(said);
        return kind && [{ what: "dug", ...kind, ...(/more/.test(many) && { once: true }) }];
      },
    ],
    [
      /^(?:(one or more) (?:(.+?) )?cards are milled|(you|a player) mills? (an?|one or more) (?:(.+?) )?cards?)$/,
      ([, all, said1, who, many, said2]) => {
        const kind = cardKind(said1 || said2);
        return kind && [{ what: "milled", ...kind, ...(who === "you" && { side: "mine" }), ...(all || /more/.test(many) ? { once: true } : {}) }];
      },
    ],
    [/^the Ring tempts you$/, () => [{ what: "tempted" }]],
    [/^you proliferate$/, () => [{ what: "proliferated" }]],
    [/^you roll one or more dice$/, () => [{ what: "rolled" }]],
    [/^you untap one or more permanents during your untap step$/, () => [{ what: "untapped", once: true, side: "mine", step: true }]],
    // Only what is tapped for its mana at this table is heard, and not one that is just tapped.
    [
      /^(?:you tap|a player taps) (.+?) for (mana|\{[WUBRGC]\})$/,
      ([, who, what], itself) => {
        const all = subjectOf(who, itself);
        return all && all.map((each) => ({ what: "mana", ...each, ...(!each.self && !each.host && { side: "mine" }), ...(what !== "mana" && { made: what[1] }) }));
      },
    ],
    [/^(?:an? (land|basic land|[A-Z][a-z]+) is tapped|you tap an? (land|basic land|[A-Z][a-z]+)) for mana of the chosen color$/, ([, one, two]) => [{ what: "mana", ...kindOf(one || two), side: "mine", made: "chosen" }]],
    [/^a land's ability causes you to add one or more mana of the chosen color$/, () => [{ what: "mana", types: [["Land"]], side: "mine", made: "chosen" }]],
    // Which card it exiled is known to the table (`by` of the card).
    [/^a land with the same name as the exiled card is tapped for mana$/, () => [{ what: "mana", types: [["Land"]], side: "mine", twin: true }]],
    [/^(enchanted [A-Za-z]+) is tapped for mana$/, () => [{ what: "mana", host: true }]],
    [/^an? ([A-Z][a-z]+|land|basic land) is tapped for mana$/, ([, said]) => [{ what: "mana", ...kindOf(said), side: "mine" }]],
    [/^you play an? (Plains|Island|Swamp|Mountain|Forest)$/, ([, said]) => [{ what: "landed", types: [["Land", said]] }]],
    [/^you sacrifice (.+?) or another (.+)$/, ([, me, said], itself) => { const kind = itself(me) && namedKind(said); return kind && [{ what: "sacrificed", self: true }, { what: "sacrificed", ...kind, other: true }]; }],
    [/^you sacrifice (.+)$/, ([, me], itself) => itself(me) && [{ what: "sacrificed", self: true }]],
    /* "you cast a noncreature spell", "an Aura, Equipment, or Vehicle spell", "your second spell
     * each turn". What it points at is not known. A copy is never told here, so "cast or copy" is
     * heard of when it is cast. */
    [
      /^(you|a player|an opponent|another player) casts?(?: or copy)? (?:(an?|another)|(?:your|their) (first|second|third|fourth|fifth)) (?:(.+?) )?spell((?: with (?:mana value|power|toughness) (?:\d+ or (?:greater|less)|\d+, \d+, or \d+)| with \{X\} in its mana cost| of the chosen (?:type|color)| you don't own| that's (?:both )?[a-z, ]+| that has (?:an Adventure|convoke)| with cascade)?)(?: (from .+?))?( each turn| in a turn)?$/,
      ([, who, many, which, said = "", tail = "", place, each]) => {
        // "Your first spell during each opponent's turn" is said without "each turn" (during).
        if (!which && each) return null;
        const permanent = /(?:^| )permanent$/.test(said),
          kind = namedKind(said.replace(/(?:^| )permanent$/, ""), tail),
          from = place && SPELL_FROM[place];
        if (!kind || (place && !from)) return null;
        const without = [...(kind.without || []), ...(permanent ? ["Instant", "Sorcery"] : [])];
        return [
          {
            what: "cast",
            ...by(who),
            ...kind,
            ...(without.length && { without }),
            ...(many === "another" && { other: true }),
            ...(from && { from }),
            ...(which && { nth: nth(which) }),
            ...(which && !each && { turnOnly: true }),
          },
        ];
      },
    ],
    // What a spell is pointed at is only known by the person.
    [/^(you cast .+? spell) that targets (?:only )?(.+)$/, ([, before, whom], itself) => {
      const all = (itself(whom) || HOSTED.test(whom) || /^(?!.* activate )(?:an?|one or more|only a single) [a-z, -]+$/.test(whom)) && eventsOf(before, itself);
      return all && all.every(({ what }) => what === "cast") && all.map((each) => ({ ...each, aims: itself(whom) ? "self" : "other" }));
    }],
    [/^you cast (?:this spell|(.+))$/, ([, me], itself) => (!me || itself(me)) && [{ what: "cast", self: true }]],
  ];
  /* Counters that came to a card: "one or more ... on a creature you control" counts once for
   * each card that got them, "on one or more creatures" once for all of them, and "a counter"
   * once for each counter. */
  function eachCounter(you, many, kind, on, itself) {
    // Who else puts them is only the horde, and only the ones that weaken.
    if (kind && /^(?:more|additional|other|new)$/.test(kind)) return null;
    return KIN(on, itself, "counters", { ...(kind && { kind }), ...(you && kind !== "+1/+1" && { yours: true }), ...(/^an?$/.test(many) && { each: true }) });
  }
  // The turn that it has to be, said after the rest.
  const DURING = [
    [/ during (?:your turn|each of your turns)$/, "mine"],
    [/ during (?:each opponent's turn|an opponent's turn|each of their turns|their turn)$/, "theirs"],
  ];
  /* The moments of the first part of an ability, up to its comma. */
  function whenOf(said, itself) {
    const [, step] = /^At the beginning of (.+)$/.exec(said) || [];
    if (step) {
      const [name, , whose] = STEPS.find(([, how]) => how.test(step)) || [];
      return name ? name.split(" ").map((what) => ({ what, ...(whose && { whose }) })) : null;
    }
    const [, happens] = /^When(?:ever)? (.+)$/.exec(said) || [];
    return happens ? eventsOf(happens, itself) : null;
  }
  function eventsOf(said, itself, within = false) {
    const [how, during] = (!ONCE.test(said) && DURING.find(([how]) => how.test(said))) || [];
    if (during) {
      const all = eventsOf(said.replace(how, ""), itself, true);
      // "A player draws their second card during their turn": each one in the turn of that one.
      return (
        all &&
        all.flatMap(({ turnOnly, ...each }) => {
          const { whose, ...own } = each;
          return whose === "each" && / during their turn$/.test(said) ? [{ ...own, during: "mine" }, { ...own, whose: "theirs", during }] : [{ ...each, during }];
        })
      );
    }
    if (ONCE.test(said) && !/ attacks for the first/.test(said)) {
      const [, whose] = ONCE.exec(said),
        all = eventsOf(said.replace(ONCE, ""), itself);
      // Whoever says that it was pointed at also knows whether it was the first time.
      if (all?.every(({ aims }) => aims)) return all;
      // Only of these there is a count of the turn.
      return all?.every(({ what }) => /^(?:life|lost|discard)$/.test(what)) ? all.map((each) => ({ ...each, first: true, ...(whose && { during: whose === "your" ? "mine" : "theirs" }) })) : null;
    }
    for (const [how, make] of MOMENTS) {
      const found = how.exec(said),
        when = found && make(found, itself);
      if (when) return when.some(({ turnOnly }) => turnOnly) && !within ? null : when;
    }
    // "this creature enters or attacks", "another creature you control with power 4 or greater enters"
    for (const { index } of said.matchAll(new RegExp(" (?=" + VERB.source + ")", "g"))) {
      const verbs = verbsOf(said.slice(index + 1)),
        who = verbs && subjectOf(said.slice(0, index), itself);
      if (who) return verbs.flatMap((verb) => who.map((each) => joinedTo(each, verb))).every(Boolean) ? verbs.flatMap((verb) => who.map((each) => joinedTo(each, verb))) : null;
    }
    const all = shared(said, itself);
    if (all) return all;
    // Two of them, each with all its words: "you cast a spell from exile or a land you control enters".
    for (const { index, 0: cut } of said.matchAll(/,? or (?=(?:an?|another|you|one or more) )/g)) {
      const two = [said.slice(0, index), said.slice(index + cut.length)].map((each) => eventsOf(each, itself));
      if (two.every(Boolean)) return two.flat();
    }
    return null;
  }
  // Who it is about and what happens, or nothing when the two do not go together.
  function joinedTo(who, verb) {
    const own = who.self || who.host,
      { side, ...rest } = verb;
    if (who.side && side && who.side !== side) return null;
    if (own && side === "theirs") return null;
    const one = { ...rest, ...who, ...(!own && side && { side }) };
    if (one.what === "blocks" && !own && one.side !== "mine") return null;
    if ((one.what === "sacrificed" && !who.self) || (one.what === "hurt" && !own)) return null;
    // Of the others it is the person who blocks, and that is told in another way.
    if (one.blocked != null && !own && one.side !== "mine") return null;
    // It is not face down any more.
    if (one.what === "up" && who.state?.[0] === "face-down") delete who.state;
    if (one.what === "buried" && !who.self) return null;
    // A spell of the person at the card itself, or at one that it is on.
    if (one.aims) return own ? { what: "cast", aims: who.self ? "self" : "host", ...(one.whose && { whose: one.whose }) } : null;
    return one;
  }
  /* What the same one does, or what is done to the same thing: "you play a land or cast a spell",
   * "an opponent attacks you with two or more creatures, draws their second card each turn, or
   * casts their second spell each turn". */
  function shared(said, itself) {
    const [, who, rest] = /^(you|a player|an opponent|another player) (.+)$/.exec(said) || [];
    if (!who) return null;
    const cuts = [rest.split(/, or |, /), ...[...rest.matchAll(/ or /g)].map(({ index }) => [rest.slice(0, index), rest.slice(index + 4)])];
    for (const parts of cuts) {
      if (parts.length < 2) continue;
      const all = parts.map((part) => MOMENTS.map(([how, make]) => [how.exec(`${who} ${part}`), make]).map(([found, make]) => found && make(found, itself)).find(Boolean));
      if (!all.every(Boolean)) continue;
      // "You play a land or cast a spell from anywhere other than your hand" says it of both.
      const { from } = all.at(-1)[0];
      return all.flat().map((one) => (from === "elsewhere" && one.what === "landed" && !one.from ? { ...one, from } : one));
    }
    return null;
  }

  /* Where the moment ends and what it does begins. A moment may have commas of its own ("an
   * Aura, Equipment, or Vehicle spell"): it ends at the first comma that leaves one that is
   * known before it. */
  function headOf(line, itself) {
    if (!/^(?:When|Whenever|At the beginning) /.test(line)) return [];
    let first = [];
    for (const { index } of line.matchAll(/, /g)) {
      const moments = momentsOf(line.slice(0, index), itself),
        rest = line.slice(index + 2);
      if (!moments) continue;
      // "Whenever this creature attacks, blocks, or becomes the target of a spell, ..."
      if (!/^(?:[a-z]+, )?or /.test(rest)) {
        // "Whenever an opponent attacks you, draws their second card each turn, or casts ..., ..."
        const [list] = (!first.length && /^(?:attack|draw|cast|play|discard|sacrifice|gain|lose)s? [^,.]+, or [^,.]+(?=, )/.exec(rest)) || [],
          longer = list && momentsOf(line.slice(0, index + 2 + list.length), itself);
        if (longer?.whole) return [longer, rest.slice(list.length + 2)];
        return first.length && !moments.whole ? first : [moments, rest];
      }
      if (!first.length) first = [moments, rest];
    }
    return first;
  }

  /* All the moments of an ability: "When ~ enters and whenever you gain life". One that is not
   * known only leaves less to tell, and `whole` says whether there was none of those. */
  function momentsOf(head, itself) {
    // "attacks while you control a creature with power 4 or greater"
    const [, before, asked] = /^(When(?:ever)? .+) (?:while|during) ((?<=while ).+|the declare attackers step|combat)$/.exec(head) || [];
    if (asked) {
      const moments = momentsOf(before, itself),
        // Who saddles it is not told, and neither is the step that it is.
        condition = moments?.whole && (asked === "combat" ? { phase: "combat" } : /^(?:saddled|the declare attackers step)$/.test(asked) ? { told: true } : conditionOf(asked, { itself, own: moments.when.every(({ self }) => self) }));
      return condition ? { ...moments, asked: condition } : null;
    }
    // Which creature a card in exile haunts is not known to this table, so only the first half is heard.
    const [, enters] = /^(When .+ enters) or the creature it haunts dies$/.exec(head) || [];
    // "When ~ enters and whenever it attacks", which is itself while nothing else was named.
    const all = (enters ? enters + " and when it haunts" : head).split(/ (?:and|or) (?=when(?:ever)? |at the beginning of )/).reduce((found, each) => {
        const own = found.length && found.every((one) => one?.every(({ self }) => self));
        return [...found, whenOf(capital(own ? each.replace(/\bit\b/, "~") : each), itself)];
      }, []),
      known = all.filter(Boolean).flat();
    return known.length ? { when: known, whole: all.every(Boolean) } : null;
  }

  /* ---- What it asks for ---- */

  // How many: "a", "another", "no", "three or more", "at least two", "five or fewer", "exactly ten".
  const AMOUNT = "(an?|another|no|(?:at least|exactly|fewer than|more than) \\S+|\\S+ or (?:more|greater|fewer|less))",
    TENS = { 1000: 1000, eleven: 11, twelve: 12, thirteen: 13, fifteen: 15, twenty: 20, thirty: 30 },
    manyOf = (word) => TENS[word] ?? countOf(word);
  function amountOf(said) {
    if (said === "no") return { most: 0 };
    if (/^(?:an?|another)$/.test(said)) return { least: 1 };
    const [, floor, only, n, way] = /^(?:(at least|exactly|fewer than|more than) (\S+)|(\S+) or (more|greater|fewer|less))$/.exec(said) || [],
      found = only || n ? manyOf(only || n) : -1;
    if (found < 0) return null;
    if (floor === "exactly") return { least: found, most: found };
    if (floor === "fewer than") return { most: found - 1 };
    if (floor === "more than") return { least: found + 1 };
    return way === "fewer" || way === "less" ? { most: found } : { least: found };
  }
  // The permanents that somebody controls may be told by how they are.
  const heldKind = (said) => namedKind(said) || (said && !/\bcommanders?\b/.test(said) ? kindOf(said) : null);
  const HAS = { "you have the city's blessing": "blessing", "you're the monarch": "monarch", "you have the initiative": "initiative" };
  /* Each condition with how it is written. The first words of one that is about the card
   * itself are its name, "this creature" or, when no other card was named, "it". */
  const IFS = [
    [/^a permanent (?:you controlled left the battlefield|left the battlefield under your control) this turn$/, () => "left"],
    [/^a creature died this turn$/, () => "died"],
    [/^you(?:'ve)? gained life this turn$/, () => "gained"],
    [new RegExp("^you(?:'ve)? gained " + AMOUNT + " life this turn$"), ([, n]) => counted("gained", n)],
    [/^you(?:'ve)? lost life this turn$/, () => ({ turn: "lost" })],
    [/^you attacked(?: with a creature)? this turn$/, () => ({ turn: "attacked" })],
    [new RegExp("^you attacked with " + AMOUNT + " creatures this turn$"), ([, n]) => counted("attacked", n)],
    [new RegExp("^you(?:'ve)? cast " + AMOUNT + " (?:(.+?) )?spells? this turn$"), ([, n, said = ""]) => counted("cast", n, said)],
    [new RegExp("^you(?:'ve)? drawn " + AMOUNT + " cards? this turn$"), ([, n]) => counted("drew", n)],
    [/^(?:a land (?:entered the battlefield under your control|you controlled entered(?: the battlefield)?)|you had a land enter(?: the battlefield under your control)?) this turn$/, () => ({ turn: "landed" })],
    [/^a creature died under your control this turn$/, () => ({ turn: "diedMine" })],
    [new RegExp("^you(?:'ve)? sacrificed " + AMOUNT + " (.+?) this turn$"), ([, n, said]) => counted("sacrificed", n, said)],
    [/^you(?:'ve)? discarded a card this turn$/, () => ({ turn: "discarded" })],
    [/^you gained and lost life this turn$/, () => ({ both: ["gained", { turn: "lost" }] })],
    [/^you didn't lose life this turn$/, () => ({ not: { turn: "lost" } })],
    [new RegExp("^(an opponent|a player) lost " + AMOUNT + " life this turn$"), ([, who, n]) => amountOf(n) && { turn: "lost", whose: who === "a player" ? "each" : "theirs", ...amountOf(n) }],
    [/^an opponent lost life this turn$/, () => ({ turn: "lost", whose: "theirs", least: 1 })],
    [/^you created a token this turn$/, () => ({ turn: "made", least: 1 })],
    [new RegExp("^" + AMOUNT + " creatures died this turn$"), ([, n]) => counted("died", n)],
    [/^you descended this turn$/, () => ({ turn: "descended" })],
    [/^(?:an opponent|that player) controls more (.+) than you$/, ([, said]) => {
      const kind = namedKind(said);
      return kind && { more: kind };
    }],
    [new RegExp("^an opponent controls " + AMOUNT + " (.+)$"), ([, n, said]) => {
      const amount = amountOf(n),
        kind = amount && namedKind(said);
      return kind && { control: kind, side: "theirs", ...amount };
    }],
    [new RegExp("^" + AMOUNT + " (.+) are on the battlefield$"), ([, n, said]) => {
      const amount = amountOf(n),
        kind = amount && namedKind(said);
      return kind && { control: kind, side: "any", ...amount };
    }],
    [/^(?:a card is|there is a card|there are cards) exiled with (.+)$/, ([, who], self) => self(who) && { kept: true, least: 1 }],
    [new RegExp("^there are " + AMOUNT + " cards exiled with (.+)$"), ([, n, who], self) => self(who) && amountOf(n) && { kept: true, ...amountOf(n) }],
    // Only an ability that waits for its moment is counted (offers.js), and it says so of itself.
    [/^(?:this is|it's) the (first|second|third|fourth|first or second) time(?: this ability has resolved this turn)?$/, ([, word], self) => self("this ability") && { resolved: word.split(" or ").map(nth) }],
    // Of the attack that set it off, which is where the whole ability begins.
    [/^you attacked with creatures with total power (\d+) or greater this combat$/, ([, n], self) => !self("this ability") && { sent: Number(n) }],
    [/^you have a full party$/, () => ({ party: true, least: 4 })],
    [/^it's your main phase$/, () => ({ phase: ["main", "second"] })],
    [/^it's the first combat phase of (?:the|your) turn$/, () => ({ phase: "first" })],
    [/^(.+?) is in the command zone or on the battlefield$/, ([, who], self) => (self(who) || /^(?:~|this \w+)$/.test(who)) && { yourself: true }],
    [/^(?:~|this card) is in your graveyard$/, () => ({ buried: true })],
    // Of the card that came with the moment, or of the card itself.
    [/^(.+?) (?:was|were) kicked$/, ([, who], self) => self(who) && { self: "kicked" }],
    [/^(.+?) (?:was|were) cast$/, ([, who], self) => self(who) && { self: "cast" }],
    [/^(.+?) wasn't cast$/, ([, who], self) => self(who) && { not: { self: "cast" } }],
    // Of a spell that is being cast, and of nothing else.
    [/^this spell was cast from (a graveyard|exile)$/, ([, from]) => ({ self: "cast", from: from === "exile" ? from : "graveyard" })],
    [/^there (?:is|are) an? (.+?) card and an? (.+?) card in your graveyard$/, ([, ...each]) => {
      const kinds = each.map(cardKind);
      return kinds.every(Boolean) && { both: kinds.map((kind) => ({ zone: "graveyard", kind, least: 1 })) };
    }],
    [/^you didn't cast (.+?) from your hand$/, ([, who], self) => self(who) && { not: { self: "cast", from: "hand" } }],
    [/^(.+?)(?:'s| is| was)( not|n't)? an? (.+)$/, ([, who, not, said], self) => {
      const kind = self(who) && kindOf(said),
        is = kind && (kind.token || kind.types) && { is: kind };
      return is && (not ? { not: is } : is);
    }],
    [/^(.+?) (?:had|has) counters on it$/, ([, who], self) => self(who) && { counters: null, least: 1 }],
    [/^that creature has greater power or toughness than (.+)$/, ([, who], self) => self(who) && { outgrown: true }],
    [/^another creature with greater power is attacking$/, () => ({ led: true })],
    [/^(.+?)(?: is|'s)(n't| not)? (renowned|monstrous)$/, ([, who, not, word], self) => { const is = self(who) && { is: { has: [word] } }; return is && (not ? { not: is } : is); }],
    [/^your library has no cards in it$/, () => ({ zone: "library", most: 0 })],
    [/^(.+?) didn't have decayed$/, ([, who], self) => self(who) && { not: { is: { has: ["decayed"] } } }],
    [/^its (power|toughness) was less than (\d+)$/, ([, of, n], self) => self("it") && { of, most: Number(n) - 1 }],
    [/^two or more of those creatures are attacking you(?: and\/or planeswalkers you control)?$/, () => ({ came: true, least: 2 })],
    [/^you control (your|a) commander$/, ([, whose]) => ({ commander: whose === "a" ? "any" : "yours" })],
    [
      new RegExp("^you control " + AMOUNT + " (other )?(.+)$"),
      ([, n, other, said], self) => {
        const amount = amountOf(n),
          names = / with different names$/.test(said),
          powers = / with different powers$/.test(said),
          others = / other than (.+)$/.exec(said),
          kind = amount && !(others && !self(others[1])) && heldKind(said.replace(/ or an? /g, " or ").replace(/ with different (?:names|powers)$/, "").replace(/ other than .+$/, ""));
        return kind && { control: kind, ...amount, ...((other || others || n === "another") && { other: true }), ...(names && { names }), ...(powers && { powers }) };
      },
    ],
    [/^you control (an? .+) and (an? .+)$/, ([, ...each]) => {
      const kinds = each.map((said) => heldKind(said.replace(/^an? /, "")));
      return kinds.every(Boolean) && { both: kinds.map((control) => ({ control, least: 1 })) };
    }],
    [/^you (?:don't control|control no) (?:an? |(another |other ))?(.+)$/, ([, other, said]) => {
      const kind = heldKind(said);
      return kind && { control: kind, most: 0, ...(other && { other: true }) };
    }],
    [/^you gained or lost life this turn$/, () => ({ either: ["gained", { turn: "lost" }] })],
    [/^a card left your graveyard this turn$/, () => ({ turn: "dug" })],
    [/^you (haven't cast|didn't cast|cast|'ve cast) a spell(?: (from your hand))? this turn$/, ([, how, hand]) => {
      const cast = { turn: "cast", ...(hand && { from: "hand" }) };
      return /n't/.test(how) ? { not: cast } : cast;
    }],
    [/^you didn't attack(?: with a creature)? this turn$/, () => ({ not: { turn: "attacked" } })],
    [/^(.+?) (attacked|didn't attack) this turn$/, ([, who, how], self) => self(who) && (how === "attacked" ? { self: "attacked" } : { not: { self: "attacked" } })],
    [/^(.+?) is on the battlefield$/, ([, who], self) => self(who) && { here: true }],
    [/^it's on the battlefield$/, (found, self) => self("it") && { here: true }],
    [new RegExp("^" + AMOUNT + " (?:(other) )?(.+?) entered(?: the battlefield)? under your control this turn$"), ([, n, other, said]) => {
      const found = counted("entered", n === "another" ? "a" : n, said);
      return found && { ...found, ...((other || n === "another") && { other: true }) };
    }],
    [/^(enchanted|equipped) (creature|permanent|land)(?:('s .+)| (is .+))$/, ([, , , of, is]) => {
      const host = conditionOf("it" + (of || " " + is), { own: true });
      return host && { host };
    }],
    // How it was paid for is written nowhere, so the person is the one who knows.
    [/^(.+?) wasn't kicked$/, ([, who], self) => self(who) && { not: { self: "kicked" } }],
    [/^(.+?) was (?:bargained|kicked twice|kicked with its .+ kicker)$/, ([, who], self) => self(who) && { self: "kicked" }],
    [/^(its|his|her|their) (?:[a-z]+) cost was paid$/, (found, self) => self("it") && { self: "kicked" }],
    [/^(?:the gift was promised|evidence was collected)$/, (found, self) => self("it") && { self: "kicked" }],
    [/^(?!no |less |the amount )[^,]+ (?:was|were) spent to cast (.+)$/, ([, who], self) => self(who) && { self: "kicked" }],
    [/^no mana was spent to cast (.+)$/, ([, who], self) => self(who) && { either: [{ not: { self: "cast" } }, { self: "kicked" }] }],
    [/^creatures you control have total (power|toughness) (\d+) or greater$/, ([, total, n]) => ({ control: { types: [["Creature"]] }, total, least: Number(n) })],
    [/^you have at least (\d+) life more than your starting life total$/, ([, n]) => ({ life: "you", over: Number(n) })],
    [/^your life total is greater than your starting life total$/, () => ({ life: "you", over: 1 })],
    [new RegExp("^you have " + AMOUNT + " life$"), ([, n]) => amountOf(n) && { life: "you", ...amountOf(n) }],
    [new RegExp("^an opponent has " + AMOUNT + " life$"), ([, n]) => amountOf(n) && { life: "opponent", ...amountOf(n) }],
    [/^you have the most life or are tied for most life$/, () => ({ not: { behind: true } })],
    [/^you have more life than an opponent$/, () => ({ ahead: true })],
    [/^(?:an opponent has more life than you|you have less life than an opponent)$/, () => ({ behind: true })],
    [new RegExp("^an opponent has " + AMOUNT + " poison counters$"), ([, n]) => amountOf(n) && { poison: "opponent", ...amountOf(n) }],
    [new RegExp("^you have " + AMOUNT + " cards in (?:your )?hand$"), ([, n]) => amountOf(n) && { zone: "hand", ...amountOf(n) }],
    [new RegExp("^(?:there are|there is|there's|you have) " + AMOUNT + " (?:(.+?) )?cards? in your (graveyard|library)$"), ([, n, said, zone]) => inZone(zone, n, said)],
    [new RegExp("^" + AMOUNT + " (?:(.+?) )?cards are in your graveyard$"), ([, n, said]) => inZone("graveyard", n, said)],
    [new RegExp("^there are " + AMOUNT + " card types among cards in your graveyard$"), ([, n]) => amountOf(n) && { zone: "graveyard", types: true, ...amountOf(n) }],
    [/^it's your turn$/, () => ({ yourTurn: true })],
    [/^it(?:'s not| isn't) your turn$/, () => ({ yourTurn: false })],
    [new RegExp("^(?:" + Object.keys(HAS).join("|") + ")$"), ([all]) => ({ has: HAS[all] })],
    [/^you cast (.+?)( from your hand)?$/, ([, who, hand], self) => self(who) && { self: "cast", ...(hand && { from: "hand" }) }],
    [
      new RegExp("^(.+?) (?:has|had) " + AMOUNT + " (?:(\\S+) )?counters? on (?:it|him|her|them)$"),
      ([, who, n, kind], self) => self(who) && ofCounters(n, kind),
    ],
    [new RegExp("^there (?:is|are) " + AMOUNT + " (?:(\\S+) )?counters? on (.+)$"), ([, n, kind, who], self) => self(who) && ofCounters(n, kind)],
    [
      /^(?:(.+?)'s (power|toughness) is|(its) (power|toughness) is|(.+?) has (power|toughness)) (\d+) or (greater|less)$/,
      ([, named, one, its, other, holder, third, n, way], self) =>
        self(named || (its ? "it" : holder)) && { of: one || other || third, [way === "less" ? "most" : "least"]: Number(n) },
    ],
    [
      /^(?:(.+?) (?:is|was)|(it|he|she)'s) (tapped|untapped|attacking|equipped|enchanted|modified)$/,
      ([, who, it, how], self) => self(who || it) && { self: how },
    ],
  ];
  function counted(turn, n, said = "") {
    const amount = amountOf(n),
      kind = said && namedKind(said);
    if (!amount || kind === null || /^another$/.test(n)) return null;
    return { turn, ...(said && { kind }), ...amount };
  }
  function inZone(zone, n, said) {
    const amount = amountOf(n),
      // "Two or more instant and/or sorcery cards" are counted together.
      kind = said && cardKind(said.replace(/ and(?:\/or)? /g, " or "));
    return amount && kind !== null ? { zone, ...(said && { kind }), ...amount } : null;
  }
  function ofCounters(n, kind) {
    if (kind && /^(?:more|additional|other)$/.test(kind)) return null;
    const amount = amountOf(n);
    return amount && { counters: kind || null, ...amount };
  }
  /* The condition written after "if" or "as long as", or nothing when it is not one that the
   * table can check (conditions.js). */
  function conditionOf(said, { itself = () => false, own = false, came = null } = {}) {
    const plain = said.replace(/^(?:if|as long as) /, ""),
      find = (self) => {
        for (const [how, make] of IFS) {
          const found = how.exec(plain),
            condition = found && make(found, self);
          if (condition) return condition;
        }
        return null;
      },
      IT = /^(?:it|he|she|him|her|them)$/,
      found = find((words) => itself(words) || (own && IT.test(words)));
    if (found) return found;
    for (const [word, key] of [[" or ", "either"], [" and ", "both"]])
      for (const { index } of plain.matchAll(new RegExp(word, "g"))) {
        const all = [plain.slice(0, index), plain.slice(index + word.length)].map((each) => conditionOf(each, { itself, own }));
        if (all.every(Boolean)) return { [key]: all };
      }
    if (came !== "one") return null;
    // "If it had counters on it", of the card that came with the moment.
    const other = find((words) => IT.test(words) || /^that (?:creature|permanent|card|land|artifact)$/.test(words));
    return other && { it: other };
  }
  // "if ..., draw a card": what it asks for, and what is left of the sentence.
  function askedOf(rest, about) {
    // With something else for when it was not so, it comes either way.
    if (rest.startsWith("if ") && !/^[^.]+\. Otherwise, /.test(rest))
      for (const { index } of rest.matchAll(/, /g)) {
        const asked = conditionOf(rest.slice(0, index), about);
        if (asked) return [asked, rest.slice(index + 2)];
      }
    return [null, rest];
  }

  // The moments that name a card, and "it" after one of them is that card.
  const ABOUT_A_CARD =
      /^(?:enters|dies|leaves|attacks|blocks|hits|struck|slain|hurt|tapped|untapped|up|turned|counters|cast|drawn|discard|sacrificed|made|landed|buried|dug|milled|mana)$/,
    // The ones of which nothing else is said: it is on nobody's side of the table.
    NO_CARD = /^(?:drawn|mana|landed|dug|milled)$/,
    STEP = /^(?:upkeep|draw|main|combat|second|end)$/;
  /* What "it" is after some moments: "one" card that came with them, "many", a "spell", or nothing
   * when they are of the card itself or do not agree. */
  function cameWith(when) {
    // "That creature" may be the one that hit, or the one that was hit.
    if (when.some(({ what, host }) => what === "slain" && host)) return null;
    // "It" may be the spell or what it is pointed at.
    if (when.some(({ aims }) => aims)) return null;
    if (when.some(({ against, what }) => against || /^(?:struck|slain)$/.test(what))) return when.length === 1 ? "that" : null;
    if (when.every(({ self }) => self) || !when.every(({ what }) => ABOUT_A_CARD.test(what) && !NO_CARD.test(what))) return null;
    if (when.some(({ what }) => what === "cast")) return when.every(({ what }) => what === "cast") ? "spell" : null;
    // "When this creature enters and when you discard a card": "it" may be either of them.
    if (when.some(({ self }) => self) && new Set(when.map(({ what }) => what)).size > 1) return null;
    const many = when.map(({ once, you }) => !!(once || you));
    return many.every(Boolean) ? "many" : many.some(Boolean) ? null : "one";
  }
  // With something else that it points at, only "that spell" is surely the one that was cast.
  const spellWith = (when, rest) => (when.every(({ what, aims, whose }) => what === "cast" && aims && !whose) && /\bthat spell\b/.test(rest) && !/\b(?:it|its|them|those|that (?!spell\b)[a-z]+)\b/.test(rest) ? "spell" : null);
  const ENTERS_WITH = /^that creature enters with (an|X|two|three) additional \+1\/\+1 counter(s?) on it/,
    isCreatureCast = (when) => when.every(({ what, whose, aims, self, types }) => what === "cast" && !whose && !aims && !self && types?.every((words) => words.includes("Creature")));
  // Whether they are about a player, who is "that player" in what follows.
  const playerWith = (when) => when.every(({ what, whose, self, host, side, per, you, once, joint }) => (whose && (STEP.test(what) || /^(?:cast|drawn|lost)$/.test(what))) || (what === "hits" && !joint && (self || host || side === "mine")) || (what === "attacks" && side !== "theirs" && (per || !(you || once))))
    // Whose the card is that came: "Whenever a creature an opponent controls dies, that player loses 2 life."
    || when.every(({ what, side, once }) => side === "theirs" && !once && /^(?:enters|dies|leaves|tapped|buried)$/.test(what));

  // One that leaves everything to the person is as if it was not read.
  const readOf = (said, about) => {
    const read = Effects.read(said, about);
    return read && Effects.isDone(read.does) ? read : null;
  };

  /* "Whenever ..., if you've been to the moon, draw a card. You gain 1 life." does nothing at all
   * when it was not so, and here the person is asked: all of it hangs from that answer. */
  function wholly(said, read) {
    if (!read || !/^if /.test(said) || read.does[0].do !== "ask" || read.does.some(({ hang, not }) => hang === 0 && not)) return read;
    return { ...read, does: read.does.map((each, i) => (i && each.hang == null ? { ...each, hang: 0 } : each)) };
  }

  /* ---- The whole card ---- */

  const MEASURED = /\b(?:gains? life|loses? life|deals? (?:combat |noncombat )?damage|dealt (?:combat |noncombat )?damage|one or more(?! (?:\S+ )?counters? on it dies))\b/;
  const read = (text, name, type, cost) => split(text, name, type, cost).answers;
  const CHOICES = {
    "choose one": { least: 1, most: 1 },
    "choose two": { least: 2, most: 2 },
    "choose three": { least: 3, most: 3 },
    "choose one or both": { least: 1, most: 2 },
    "choose one or more": { least: 1, most: Infinity },
    "choose any number": { least: 0, most: Infinity },
    "you may choose two": { least: 2, most: 2, may: true },
    "choose up to one": { least: 0, most: 1 },
    "choose up to two": { least: 0, most: 2 },
    "choose one that hasn't been chosen this turn": { least: 1, most: 1, fresh: "turn" },
    "choose one that hasn't been chosen": { least: 1, most: 1, fresh: "game" },
  };
  /* What there is to choose from, in the lines after the ability. Nothing when none of the choices
   * is understood; one that is not keeps its words, for the person to do it by hand. */
  const isTold = ({ what, self, side }, does) => !Effects.isLate(what, self, does, side),
    isAttack = ({ what, side }) => what === "attacks" && side !== "theirs",
    // The attack taps, so what untaps an attacker comes after it and the rest of it before.
    isUpkeep = ({ what }) => what === "upkeep",
    isTorn = (does) => does.some(({ do: what, on }) => what === "untap" && !(on?.target || on?.all)?.types?.every((words) => words.includes("Land")));
  function modesOf(body, lines, name, about, when) {
    const [, fewer, asked, free] = /^(choose one)\. If (.+?), (you may )?choose both(?: instead)?\.$/.exec(body) || [],
      wider = asked && conditionOf(asked, about),
      choice = CHOICES[fewer || /^(.+?)(?: —|(?<=chosen this turn)\.|\. Each mode must target a different player\.)$/.exec(body)?.[1]];
    if (!choice || lines.length < 2 || (asked && (!wider || lines.length !== 2))) return null;
    const list = lines.map((whole) => {
      const quotes = [],
        line = lineOf(whole.replace(/^• /, ""), name, quotes).replace(/^[A-Z][^—.:«]{1,40} — /, ""),
        read = Effects.read(line, { ...about, quotes, opens: true }),
        does = read && !read.turn && when.every((each) => isTold(each, read.does) || isUpkeep(each) || (isAttack(each) && !isTorn(read.does))) ? read.does : null;
      return { says: whole.replace(/^• /, ""), does, ...(does && read.may && { may: true }), ...(does && when.some((each) => isUpkeep(each) && !isTold(each, does)) && { early: true }) };
    });
    return list.some(({ does }) => does && Effects.isDone(does)) ? { ...choice, most: Math.min(choice.most, list.length), ...(wider && { wider: { if: wider, least: free ? 1 : 2, most: 2 } }), list } : null;
  }
  /* Whether X is a number that was paid, which the person knows: for the card, for what it was
   * kicked or cycled with, or for the ability that made it monstrous or turned it up. */
  const isPaidX = ({ self, what, inCost, whose }, asked, cost, text) => {
    const has = (word) => new RegExp("\\b" + word + "[^\\n.(]*\\{X\\}", "i").test(text);
    // "Whenever you cast a spell with {X} in its cost": that X was paid by the person just now.
    if (!self && what === "cast" && inCost === "{X}" && !whose) return true;
    if (!self) return false;
    if (what === "enters" || what === "cast") return asked?.self === "kicked" ? has("kicker") : cost.includes("{X}") && !has("kicker");
    return what === "cycled" ? has("cycling") : what === "up" ? has("(?:morph|disguise)") : what === "monstrous" && /\bMonstrosity X\b/.test(text);
  };
  /* The mana that comes with what was tapped for mana: "add an additional {G}". The colors may be
   * the one that was chosen or the ones that came with the tapping. */
  function manaWith(body, when) {
    const [, what] = /^(?:its controller adds|that player adds|you add|add) (?:an additional )?(.+)\.$/.exec(body) || [],
      one = (colors) => ({ does: [{ do: "mana", n: 1, colors }] });
    if (!what) return null;
    if (/^(?:\{[WUBRGC]\})+$/.test(what)) return one([what.replace(/[{}]/g, "")]);
    if (/^one mana of any type that .+ produced$/.test(what)) return one(["came"]);
    if (what === "one mana of the chosen color" || (what === "one mana of that color" && when.every(({ made }) => made === "chosen"))) return one(["chosen"]);
    return what === "one mana of any color" ? one([..."WUBRG"]) : null;
  }
  /* "Draw a card unless that player pays {1}", "that player may pay {2}. If the player doesn't, you
   * create a Treasure token": the person knows whether it was paid, so it is asked. */
  function unpaid(body, about) {
    const WHO = "(?:that player|they)",
      [, before, price] = new RegExp(`^(.+) unless ${WHO} pays? ((?:\\{[^}]+\\})+)\\.$`).exec(body) || [],
      [, cost, after] = new RegExp(`^${WHO} may pay ((?:\\{[^}]+\\})+)\\. If (?:the player|that player|they) (?:doesn't|don't), (.+)$`).exec(body) || [],
      read = (before || after) && readOf(before ? before + "." : after, about);
    return read ? { ...read, may: true, unless: price || cost } : null;
  }
  // "They" and "them", where the moment is about a player, said as the cards say it elsewhere.
  const named = (body) => body.replace(/^(you may have )?they (?=(?:lose|draw|mill|gain)s? )/, "$1that player ").replace(/ to them(?=[.,]| and )/g, " to that player").replace(/\b(?:the )?defending player\b/g, "that player")
      // Who is attacked is a player here: nobody on the other side has a planeswalker.
      .replace(/\bthe player or planeswalker (?:it's|~ is|that creature is) attacking\b/g, "that player");
  /* An aura that brings back what it is on: what it says of itself, to be able to stay there, is of
   * no use here, and the rest is said as the other cards say it. */
  const raisedWith = (body) =>
    body.replace(
      /^it (?:loses «\d+» and gains «\d+»|(becomes an Aura) with «\d+»)\.? (?:Return enchanted creature card to|Put (?:enchanted|target) creature card(?: from a graveyard)? onto) the battlefield( tapped)? under your control and attach (?:~|this \w+) to it\. When (?:~|this \w+) leaves the battlefield, that creature's controller sacrifices it\.$/,
      (_, aura, tapped = "") => `return target creature card from a graveyard to the battlefield${tapped} under your control. Attach ~ to it.${aura ? " ~ becomes an Aura in addition to its other types." : ""} When ~ leaves the battlefield, that creature's controller sacrifices it.`,
    );
  /* The same thing said in another way, as the sentences of effects.js have it. */
  const lowered = (said) => said.replace(/^[A-Z]/, (letter) => letter.toLowerCase());
  const SAME = [
    // What was looked at is there to be seen, and whether it was shown is for the person to say.
    [/^(?:you may )?look at the top card of your library\. If it shares a creature type with (~|this creature), you may reveal it\. If you do, /, "look at the top card of your library. If you revealed a card that shares a creature type with $1, "],
    [/^look at the top card of your library\. You may reveal that card\. If (an? [^,.]+?) is revealed this way, /, "look at the top card of your library. If you revealed $1 this way, "],
    [/^look at the top card of your library\. You may reveal it if it's (an? [a-z]+ card)\. ([^.]+?) if you revealed it this way\./, (_, which, what) => `look at the top card of your library. If you revealed ${which} this way, ${lowered(what)}.`],
    // "X if it has a counter on it. If it doesn't, Y."
    [/(^|\. )(?!If |When )([^.«]+?) if ([^.,«]+)\. (?:Otherwise|If it doesn't|If you don't control it), /g, (_, before, what, asked) => `${before}${before ? "If" : "if"} ${asked}, ${before ? lowered(what.replace(/^Then /, "")) : what}. Otherwise, `],
    [/(\bcounters? on (~|this [a-z]+)\. )If it has (?=[^,.]+ counters on it, )/g, "$1If $2 has "],
    [/\bdraw that many cards and add that much (\{[WUBRGC]\})\./g, "draw that many cards. Add $1 for each card discarded this way."],
    [/\bThe token created this way gains\b/g, "It gains"],
    [/\b(Exile|Sacrifice) that token (?=at the beginning of )/g, "$1 it "],
    [/^((?:you may )?copy )it, except the copy isn't legendary\./, "$1that spell. The copy isn't legendary."],
    [/^(copy )it (?=for each )/, "$1that spell "],
    [/^choose ((?:[a-z]+(?: strike)?, )+or [a-z]+(?: strike)?)\. ([^.,]+?) (gains?) that ability until end of turn\./, "$2 $3 your choice of $1 until end of turn."],
    [/^(create [^.,]+? tokens), then it deals (?=X damage )/, "$1. ~ deals "],
    [/^it and ([^.,]+ you control) (gain [^.]+? until end of turn)\./, (_, others, what) => `it ${what.replace("gain", "gains")}. ${capital(others)} ${what}.`],
    [/^(creatures you control) (gain [^.]+? until end of turn) and (can't be blocked by [^.]+)\./, (_, who, what, more) => `${who} ${what}. ${capital(who)} ${more}.`],
    [/^(put an? \S+ counter on) (that creature) and (each other creature you control that shares [^.]+)\./, (_, put, one, others) => `${put} ${one}. ${capital(put)} ${others}.`],
    [/^you may pay \{X\}, where X is less than or equal to ([^.]+)\. (If you do, .+)$/, "X can't be greater than $1. You may pay {X}. $2"],
    [/^add that much (\{[WUBRGC]\})(?=[.,])/, "add an amount of $1 equal to that damage"],
    [/^add twice that much (\{[WUBRGC]\})(?=[.,])/, "add an amount of $1 equal to twice that much"],
    [/\bdraw a card for each card you've discarded this turn\b/g, "draw cards equal to the number of cards you've discarded this turn"],
    [/\b([Dd])raw another card\b/g, "$1raw a card"],
    [/\b[Ii]nstead only you draw\b/g, "instead you draw"],
    [/^(you may pay (?:\{[^}]+\})+\. If you do, |you may |)copy it(?=[.,])/, "$1copy that spell"],
    [/^((?:you may )?return this card from your graveyard to the battlefield), then attach it to that creature\./, "$1. If you do, attach ~ to that creature."],
    [/\byou and target opponent each create ([^.]+)\./g, "create $1. Target opponent creates $1."],
    [/\breturn this card from your graveyard to the battlefield attached to that creature\./g, "return this card from your graveyard to the battlefield. If you do, attach ~ to that creature."],
    [/^exile up to one target creature you own, then search your library for a basic land card\. Put both cards onto the battlefield under your control, then shuffle\./, "exile up to one target creature you own, then return it to the battlefield under your control. Search your library for a basic land card, put it onto the battlefield, then shuffle."],
    [/\btokens and (?=X [A-Z][a-z]+ tokens\b)/g, "tokens. Create "],
    [/^manifest dread twice\./, "manifest dread. Manifest dread."],
    [/\b(creatures?|permanents?) you control named ([A-Z][A-Za-z'-]*(?: (?:of |the )*[A-Z][A-Za-z'-]*)*)/g, "$1 named $2 you control"],
    [/\bcontrol with ([a-z]+|\+1\/\+1) counters on them\b/g, (_, kind) => `control with ${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind} counter on them`],
    // Whether the card was shown, or the food eaten, is for the person to say, who does it by hand.
    [/^you may reveal (an? [A-Z][a-z]+ card) from your hand\. (?:If|When) you do, /, "if you revealed $1 from your hand, "],
    [/^you may forage\. (?:If|When) you do, /, "if you foraged, "],
    [/\bproliferate, then proliferate again\./g, "proliferate twice."],
    [/\byou get (five|six|seven|eight|nine|ten) \{E\}(?=[.,]| and )/g, (_, n) => "you get " + "{E}".repeat(WORDED.indexOf(n))],
    [/\bto the battlefield (?:converted|flipped) under\b/g, "to the battlefield transformed under"],
    // "Each opponent loses X life and you gain X life, where X is its power."
    [/\b(loses?) X life and you gain X life, where X is (its (?:power|toughness)|the number of \S+ counters on it)\./g, "$1 life equal to $2 and you gain life equal to $2."],
    [/\bdeals X damage to (target [a-z]+|any target|each opponent|that player) and you gain X life, where X is (its (?:power|toughness))\./g, "deals damage equal to $2 to $1 and you gain life equal to $2."],
    [/^you may pay X life, where X is (its (?:power|toughness))\. If you do, draw X cards\./, "you may pay life equal to $1. If you do, draw cards equal to $1."],
    [/\bput its \+1\/\+1 counters on (target [^.]+)\./g, "put a number of +1/+1 counters on $1 equal to the number of +1/+1 counters on it."],
    [/\b(mills? (?:[a-z]+ cards|a card))\. Put (an?|up to one) ([^.]+? cards?) milled this way into your hand\./g, (_, mill, n, what) => `${mill}. ${n === "a" || n === "an" ? "Put " + n : "You may put " + (/^[aeiou]/i.test(what) ? "an" : "a")} ${what} from among them into your hand.`],
    [/, put it into your hand, shuffle, then discard a card at random\./g, ", put it into your hand, then shuffle. Discard a card at random."],
    [/\bsacrifice a permanent for each 1 life you lost\./g, "sacrifice that many permanents."],
    [/\. If a (land|creature|permanent) card is revealed this way, (?=put it )/g, ". If it's a $1 card, "],
    [/^(attacking [a-z]+ creatures get [+-]\d\/[+-]\d) and (attacking [a-z]+ creatures get [+-]\d\/[+-]\d) until end of turn\./, (_, one, two) => `${one} until end of turn. ${capital(two)} until end of turn.`],
    [/\breturn that card under your control with an? (\S+) counter on it\./g, "return that card to the battlefield under your control with a $1 counter on it."],
    [/\b((?:return|sacrifice|put|exile|choose|up to one)(?: up to one| another)? target(?: attacking)?) outlaw (creature|permanent)?/g, (_, before, what) => `${before} Assassin, Mercenary, Pirate, Rogue, or Warlock ${what || ""}`],
    // Looked at as in a scry, and how many of them may stay on top is told.
    [/\blook at the top (X|two|three|four|five|six|seven) cards of your library(, where X is [^.]+)?\. (?=Put (?:up to )?one of (?:them|those cards) on top of your library and the rest on the bottom )/g, (_, n, x = "") => `scry ${n === "X" ? n : WORDED.indexOf(n)}${x}. `],
    [/\blook at the top X cards of your library(, where X is [^.]+)\. If you do, (?=put one of those cards on top of your library and the rest on the bottom )/g, "scry X$1. If you do, "],
    [/\bthe mana value of that (spell|card|creature|permanent)\b/g, "that $1's mana value"],
    [/\bfrom among the (?:milled cards|cards milled this way)\b/g, "from among them"],
    [/\byou gain life and draw cards equal to (its power|its toughness)\./g, "you gain life equal to $1 and draw cards equal to $1."],
    [/\bput a number of (\S+) counters equal to ([^,.]+?) on ([^,.]+)\./g, "put a number of $1 counters on $3 equal to $2."],
    [/\bput X (\S+) counters on (target [^,.]+), where X is (that creature's (?:power|toughness|mana value))\./g, "put a number of $1 counters on $2 equal to $3."],
    [/\bblight (\d)\b/g, (_, n) => (n === "1" ? "put a -1/-1 counter on a creature you control" : `put ${WORDED[n]} -1/-1 counters on a creature you control`)],
    [/(\btokens?) and exile the top card of that player's library\./g, "$1. Exile the top card of that player's library."],
    [/(^|, |\. )(?:then )?look at the top card of that player's library(?: and|, then) exile it face down\./gi, (_, before) => `${before === ", " ? ". " : before}Exile the top card of that player's library face down.`],
    [/\bwhere X is the amount of damage (?:those creatures|this creature|~|it) dealt to that player\b/g, "where X is that much"],
    [/\b(look at|reveal|exile) that many cards from the top of your library\./g, "$1 the top X cards of your library, where X is that much."],
    // It is there when the attack is, and the person puts it among the ones that attack.
    [/(from your hand onto the battlefield[^.]*\. )Return (?:that creature|it) to your hand /g, "$1Return it to its owner's hand "],
    [/\bon the bottom in a random order\b/g, "on the bottom of your library in a random order"],
    [/\bPut the rest of (?:those|the) cards on the bottom\b/g, "Put the rest on the bottom"],
    [/^(look at the top .+? tapped and attacking\. )(It gains [^.]+\.) (Put the rest [^.]+\.)$/, "$1$3 $2"],
    [/^choose target (.+?) that's attacking that player\. Create a token that's a copy of that creature, (except [^.]+)\. The token enters tapped and attacking that player\./, "create a token that's a copy of target attacking $1, $2. The token enters tapped and attacking."],
    [/^(for each creature token you control that entered this turn, create a) tapped and attacking (token that's a copy of that token\. )At the beginning of the next end step, sacrifice those tokens\./, "$1 $2The tokens enter tapped and attacking. Sacrifice those tokens at the beginning of the next end step."],
    [/\b(return [^.]+ to your hand), then choose an opponent\. That player (returns [^.]+ to their hand)\./g, "$1. An opponent of your choice $2."],
    [/\b(create two) (tapped [^.]+?)\. If that creature is legendary, instead create two of those tokens that are tapped and attacking\./g, "$1 $2. If that creature is legendary, those tokens are attacking."],
    [/^you may search your library for (an? [A-Z][a-z]+ card) and put it onto the battlefield tapped\. Then if an opponent controls more lands than you, repeat this process once\. If you search your library this way, shuffle\./, (_, card) => { const find = `you may search your library for ${card}, put it onto the battlefield tapped, then shuffle.`; return `${find} Then if an opponent controls more lands than you, ${find}`; }],
    [/\b(search your library for a card, exile it) face down, then shuffle\. For as long as that card remains exiled, you may play it\./g, "$1, then shuffle. You may play that card for as long as it remains exiled."],
    [/^(you may )(return (target [^.]+ card) from your graveyard to your hand\. )If that land is a Plains, you may return that [^.]+ to the battlefield instead\./, (_, may = "", _to, what) => `return ${may && "up to one "}${what} from your graveyard to your hand. If that land is a Plains, return that card to the battlefield instead.`],
    [/^(return it to the battlefield under your control with an additional \S+ counter on it) at the beginning of the next end step\. (That creature is [^.]+\.)/, "at the beginning of the next end step, $1. $2"],
    [/\bput that number of (\S+ counters on target creature)\./g, "put X $1, where X is the number of counters on that permanent."],
    [/\bsacrifices half the (non-?[A-Z]\w+ )?(\w+)s they control of their choice, rounded down\./g, (_, not = "", kind) => `sacrifices X ${not}${kind}s, where X is half the number of ${not}${kind}s they control, rounded down.`],
    [/(and (?:she|he) has this ability\. Then put an? \S+ counter on )(?:her|him)\./g, "$1~."],
    [/^exile one of them from your graveyard\. If you do, you may cast it this turn\./, "exile one of them. If you do, you may cast that card this turn."],
    [/^(you may )exile one of them from your graveyard\. If you do, you may cast it this turn\./, "$1exile one of them. If you do, you may cast that card this turn."],
    [/\bon each of up to X target creatures, where X is the number of (?:nonland )?cards milled this way\./g, "on each of up to that many target creatures."],
    [/^(~|this \w+) deals damage equal to its power to that player\./, "$1 deals damage to that player equal to $1's power."],
    [/\b(create a token that's a copy of )an? ((?:non)?legendary [a-z]+ you control)\./g, "$1target $2."],
    [/\b(create a token that's a copy of it), except it has («\d+»)\./g, "$1. That token gains $2."],
    [/^((?:look at|reveal) the top [^.]+\. You may put an? [^.]*Equipment card from among them onto the battlefield\. )(If an Equipment is put onto the battlefield this way, [^.]+\. )(Put the rest [^.]+)\./, (_, dig, then, rest) => `${dig}${rest}. ${then.trim()}`],
    // One for each of the others, and the one of the person is done here.
    [/^each player (sacrifices X ([^.]+?)s, where X is half the number of \2s) they control, rounded down\./, (_, all, kind) => `sacrifice X ${kind}s, where X is half the number of ${kind}s you control, rounded down. Each other player sacrifices half the ${kind}s they control, rounded down.`],
    [/^each player may put (\w+ \S+ counters on a creature) they control\. (If a player does|Goad each creature that had counters put on it this way)/, "you may put $1 you control. Each other player may put $1 they control. $2"],
    [/\bput them into their owner's graveyard, then (~|this \w+) deals that much damage to each opponent\./, "$1 deals damage to each opponent equal to the number of cards exiled with $1. Put all cards exiled with $1 into their owners' graveyards."],
    [/^each player exiles cards from the top of their library until they exile a nonland card\. You may cast any number of spells from among the nonland cards exiled this way without paying their mana costs\./, "exile cards from the top of your library until you exile a nonland card. You may cast that card without paying its mana cost. Each other player exiles cards from the top of their library until they exile a nonland card, and you may cast it without paying its mana cost."],
    [/^choose another target player\. ([^.]+? deals damage equal to that spell's mana value) to the chosen player\./, "$1 to target player."],
    [/^starting with you, (each player may choose an? ([^.]+?) you don't control\. Destroy each permanent chosen this way\.)/, (_, all, what) => `destroy up to one target ${what} you don't control. ${all.replace("each player", "Each other player")}`],
    [/\bIf it's a permanent spell, the copy gains haste and «(\d+)»/g, "If that spell is a permanent spell, the copy gains haste and «$1»"],
    [/^(that creature) can't be blocked by creatures your opponents control this turn\./, "$1 can't be blocked this turn."],
    [/^until end of turn, (that creature can't be blocked) by creatures your opponents control\./, "$1 this turn."],
    [/^(.+? deals) (damage equal to [^.]+?) to that player\./, "$1 $2 to that player."],
    [/\bIt's (an? [A-Z][a-z]+ in addition to its other types) for as long as it has an? \S+ counter on it\./g, "It becomes $1."],
    [/\bThat land is (an? [A-Z][a-z]+ in addition to its other types) for as long as it has an? \S+ counter on it\./g, "It becomes $1."],
    [/\bput that number of (\S+ counters on)\b/g, "put that many $1"],
    [/\b(any number of|up to (?:one|two|three)) other nonland permanents you own and control\. Return those cards to the battlefield at\b/g, "$1 other nonland permanents you control. Return those cards to the battlefield under their owner's control at"],
    [/^exile (~|this \w+), then return (?:it|him|her|them) to the battlefield transformed under (?:its|his|her|their) owner's control\. If you do, ([^.]+)\./, (_, me, then) => `exile ${me}, then return it to the battlefield transformed under its owner's control. ${capital(then)}.`],
    [/^you may sacrifice one or more ([A-Z][a-z]+s)\. When you do, up to that many (target [^.]+)\./, "you may sacrifice any number of $1. When you do, up to X $2, where X is the number of $1 sacrificed this way."],
    [/^investigate once for each (opponent who [^.]+)\./, (_, who) => `investigate X times, where X is the number of ${who.replace("opponent who has", "opponents who have")}.`],
    [/\badd six (\{[WUBRG]\})\./g, (_, one) => `add ${one.repeat(6)}.`],
    [/\bup to one hundred target creatures\b/g, "any number of target creatures"],
    [/, its owner creates (?=an? |[a-z]+ )/g, ", create "],
    [/^its owner creates (?=an? |[a-z]+ )/, "create "],
    [/\b((?:gains?) )([a-z ,]+?),? and ((?:annihilator \d|myriad|exalted))( until end of turn)\./g, (_, gains, words, last, until) => `${gains}${words.replace(/, (?=[a-z ]+$)/, " and ")}${until}. ${gains === "gain " ? "They gain" : "It gains"} ${last}${until}.`],
  ];
  // "It gains flying until end of turn if you control a creature with flying. The same is true for
  // first strike and haste.": one sentence for each of the words.
  const SINGLE = new RegExp(`^${WORDS}$`);
  function sameFor(said) {
    const [, first, word, list] = /^([^.]+? gains? (.+?) until end of turn if (?:a creature you control has|you control a creature with) \2)\. The same is true for ([^.]+)\.$/.exec(said) || [],
      words = list && [word, ...list.split(/, and |, | and /)],
      one = first && first.replace(" if a creature you control has ", " if you control a creature with ");
    return words?.every((each) => SINGLE.test(each)) ? words.map((each, i) => (i ? capital(one) : one).split(word).join(each) + ".").join(" ") : said;
  }
  // Only what is not read with its own words is, as the person is asked with those.
  function readEither(said, about) {
    said = sameFor(said);
    // "That many" is a number only where the moment has one: of a card that died with counters it would be how many died.
    if (!about.that && /\bthat many cards from the top\b/.test(said)) return readOf(said, about);
    const same = SAME.reduce((left, [how, to]) => left.replace(how, to), said);
    return readOf(said, about) || (same !== said ? readOf(same, about) : null);
  }
  // "Equipped creature ... for each other creature you control": other than it, and not than what it wears.
  const butHost = (does) => ({
    ...does,
    does: does.does?.map((each) =>
      each.do === "pump" && each.on?.came === "card"
        ? Object.fromEntries(Object.entries(each).map(([key, n]) => [key, n?.count && n.other && n.side === "mine" && JSON.stringify(n.count) === '{"types":[["Creature"]]}' ? { count: n.count, side: n.side, plus: (n.plus || 0) - 1 } : n]))
        : each,
    ),
  });
  const FROM_GRAVE = /(?:\bthis card|~) from your graveyard\b/;
  /* The keywords that stand for something that happens later, in the words of the rules. A number
   * of them is N, and a cost is C. What is not understood of these is told to the person as any
   * other text is. */
  const MEANS = {
    "battle cry": "Whenever this creature attacks, each other attacking creature gets +1/+0 until end of turn.",
    exalted: "Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn.",
    mentor: "Whenever this creature attacks, put a +1/+1 counter on target attacking creature with power less than this creature's power.",
    training: "Whenever this creature attacks, if another creature with greater power is attacking, put a +1/+1 counter on this creature.",
    melee: "Whenever this creature attacks, it gets +1/+1 until end of turn for each opponent you attacked this combat.",
    dethrone: "Whenever this creature attacks, if defending player has the most life or is tied for most life, put a +1/+1 counter on this creature.",
    decayed: "When this creature attacks, sacrifice it at end of combat.",
    "annihilator N": "Whenever this creature attacks, defending player sacrifices N permanents.",
    "mobilize N": "Whenever this creature attacks, create N 1/1 red Warrior creature tokens that are tapped and attacking. Sacrifice them at the beginning of the next end step.",
    "bushido N": "Whenever this creature blocks or becomes blocked, it gets +N/+N until end of turn.",
    "afflict N": "Whenever this creature becomes blocked, defending player loses N life.",
    ingest: "Whenever this creature deals combat damage to a player, that player exiles the top card of their library.",
    "renown N": "When this creature deals combat damage to a player, if it isn't renowned, put N +1/+1 counters on it and it becomes renowned.",
    extort: "Whenever you cast a spell, you may pay {W/B}. If you do, each opponent loses 1 life and you gain that much life.",
    prowess: "Whenever you cast a noncreature spell, this creature gets +1/+1 until end of turn.",
    evolve: "Whenever a creature you control enters, if that creature has greater power or toughness than this creature, put a +1/+1 counter on this creature.",
    exploit: "When this creature enters, you may sacrifice a creature.",
    "fabricate N": "When this creature enters, choose one —\n• Put N +1/+1 counters on this creature.\n• Create N 1/1 colorless Servo artifact creature tokens.",
    "living weapon": "When this Equipment enters, create a 0/0 black Phyrexian Germ creature token, then attach this Equipment to it.",
    "job select": "When this Equipment enters, create a 1/1 colorless Hero creature token, then attach this Equipment to it.",
    "for mirrodin!": "When this Equipment enters, create a 2/2 red Rebel creature token, then attach this Equipment to it.",
    "afterlife N": "When this creature dies, create N 1/1 white and black Spirit creature tokens with flying.",
    undying: "When this creature dies, if it had no +1/+1 counters on it, return it to the battlefield under its owner's control with a +1/+1 counter on it.",
    persist: "When this creature dies, if it had no -1/-1 counters on it, return it to the battlefield under its owner's control with a -1/-1 counter on it.",
    "modular N": "When this creature dies, you may put a +1/+1 counter on target artifact creature for each +1/+1 counter on this creature.",
    "echo C": "At the beginning of your upkeep, if this permanent came under your control since the beginning of your last upkeep, sacrifice it unless you pay C.",
    "cumulative upkeep C": "At the beginning of your upkeep, put an age counter on this permanent, then sacrifice it unless you pay C for each age counter on it.",
    "vanishing N": "At the beginning of your upkeep, if this permanent has a time counter on it, remove a time counter from it.\nWhen the last time counter is removed from this permanent, sacrifice it.",
    "fading N": "At the beginning of your upkeep, remove a fade counter from this permanent. If you can't, sacrifice it.",
  };
  const WORDED = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"],
    MEANT = new RegExp("^(?:" + Object.keys(MEANS).map((key) => key.replace(" N", " \\d+").replace(" C", "(?: \\{|—).+")).join("|") + ")$", "i");
  function meaningOf(word) {
    const [, name, n, mana, other] = /^([a-z! ]+?)(?: (\d+)| (\{.+)|—(.+))?$/i.exec(word.replace(/\.$/, "")) || [],
      // "Cumulative upkeep—Pay 1 life."
      key = name && name.toLowerCase() + (n ? " N" : mana || other ? " C" : ""),
      means = MEANS[key];
    if (!means) return [];
    const many = Number(n) === 1 ? means.replace(/N (.+?) (counters|tokens|permanents)( that are)?/g, (_, what, things, are) => `a ${what} ${things.slice(0, -1)}${are ? " that's" : ""}`).replace("Sacrifice them", "Sacrifice it") : means;
    return many
      .replace(/\+N\/\+N/g, `+${n}/+${n}`)
      .replace(/\bN(?= life)/g, n)
      .replace(/\bN\b/g, WORDED[n] || n)
      .replace(/\bpay C\b/g, () => (mana ? "pay " + mana : other.replace(/^[A-Z]/, (letter) => letter.toLowerCase())))
      .split("\n");
  }
  // "Flying, battle cry": each of the words of a line that has only words.
  const wordsOf = (line) => (/^cumulative upkeep|^echo/i.test(line) || !/[.:•]/.test(line) ? (MEANT.test(line.replace(/\.$/, "")) ? [line] : line.split(/[,;] /)) : []);
  const spelled = (text) => Effects.rolledIn((text || "").replace(/\s*\([^)]*\)/g, "")).split("\n").flatMap((line) => [line, ...wordsOf(line.trim()).filter((word) => MEANT.test(word)).flatMap(meaningOf)]);
  /* Exploit and what comes of it are one thing: "When this creature enters, you may sacrifice a
   * creature. When you do, ..." */
  function exploiting(lines, itself, name, type) {
    const at = lines.indexOf(MEANS.exploit),
      then = at < 0 ? -1 : lines.findIndex((line) => itself(/^When(?:ever)? (.+?) exploits a creature, /.exec(lineOf(line, name, []))?.[1] || ""));
    if (then < 0) return lines;
    const one = MEANS.exploit + " When you do, " + lines[then].replace(/^.*? exploits a creature, /, "");
    return split(one, name, type).answers.length ? lines.flatMap((line, i) => (i === at ? [one] : i === then ? [] : [line])) : lines;
  }
  // "That many" of a moment that only the person saw: it is them who say how many, as they say X.
  function muchIn(read, said) {
    const text = JSON.stringify(read),
      [says] = /\bthat (?:much|many)(?: [^ ]+ counters| [a-z]+)?\b/.exec(said) || [];
    // The others of a defending player leave out the one it was dealt to, which nobody told of.
    return !read || !says || text.includes('"x":true') || / each other creature defending /.test(said) ? null : JSON.parse(text, (_, value) => (value?.that === true ? (({ that, ...rest }) => ({ x: true, says, ...rest }))(value) : value));
  }
  /* What an ability does when the person says that its moment came: the table has no way to see an
   * opponent discard a card, or a condition that it cannot check, and what comes of it may still
   * be known. The words of the moment are not read, so nothing in the rest may lean on what came
   * with it but the player, whom the person tells, and how much it was: `who` is "theirs" or "any". */
  function firedBy(opening, known, choices, about) {
    if (!/^(?:When|Whenever|At the beginning) /.test(opening)) return null;
    // It begins after the first comma that is not of a list ("a white, blue, or black spell"),
    // or where the moment that is known ends. What is skipped could be a part of what it does.
    const cut = known ?? [...opening.matchAll(/, /g)].map(({ index }) => index + 2).find((at, i, all) => !/^(?:[A-Za-z]+, )*(?:and\/or|and|or) /.test(opening.slice(at)) && !(all[i + 1] && /^(?:[A-Za-z]+ )?[A-Za-z]+$/.test(opening.slice(at, all[i + 1] - 2))));
    if (cut > 2) {
      const head = opening.slice(0, cut - 2),
        rest = opening.slice(cut);
      // A card that waits in exile is there to be pressed (costs.js).
      const waits = / counter is removed from this card while it's exiled$/.test(head);
      if (/\. |«|\b(?:would|next)\b/.test(head) || (!waits && /\bexiled$/.test(head))) return null;
      const players = head.match(/\b(?:an opponent|another player|a player|each opponent\x27s|each other player\x27s|each player\x27s|the monarch\x27s|one or more opponents|enchanted player|enchanted opponent|the chosen player)\b/g) || [],
        who = players.length === 1 && !/one or more opponents/.test(players[0]) ? (/opponent|other/.test(players[0]) ? "theirs" : "any") : null,
        // "It" is the card only where nothing else was named.
        own = about.itself(/^When(?:ever)? (.+?)(?:'s (?:power|toughness) is| (?:becomes|is|has|enters|leaves|attacks|blocks|dies|deals|mutates|evolves|trains|phases|explores))\b/.exec(head)?.[1] || "") && !/\b(?:an?|another|one or more|target) /.test(head.replace(/ attacks a battle$/, "")),
        more = { ...about, own, left: false, that: false, came: null, player: !!who };
      // The condition is on the button, and whoever presses it says that it is so.
      const begins = rest.startsWith("if ") ? rest.indexOf(", ") + 2 : 0;
      if (begins !== 1 && !/\. /.test(rest.slice(0, begins))) {
        const body = rest.slice(begins);
        if (/^(?:if|and|or|then|instead) /.test(body)) return null;
        const said = who ? named(body) : body,
          modes = modesOf(said, choices, about.name, more, []),
          does = modes ? { does: [], modes } : (who && unpaid(said, more)) || readEither(said, more) || muchIn(readEither(said, { ...more, that: true }), said);
        if (does && !(waits && /"self"|\{"same"/.test(JSON.stringify(does)))) return { ...does, ...(who && { who }), ...((waits || FROM_GRAVE.test(body)) && { zone: waits ? "exile" : "graveyard" }) };
      }
    }
    return null;
  }
  /* The same moment, said as the others say it. */
  const HEARD = [
    [/\b(\d),(?=\d{3}\b)/g, "$1"],
    // Each of them is hit in a blow of its own, and answered by itself.
    [/^(Whenever one or more .+ you control deal damage to )your opponents, (?:you )?(create [^,.]+?) for each opponent dealt damage\.$/, "$1a player, $2."],
    // Only of the creatures of the person there is something to do here.
    [/^(Whenever another (?:nontoken )?creature )enters, its controller may draw a card /, "$1you control enters, you may draw a card "],
    [/^(Whenever another (?:nontoken )?creature )(enters, you may pay (?:\{[^}]+\})+\. If you do, )that creature's controller creates /, "$1you control $2create "],
    [/^Whenever a creature an opponent controls attacks, if you're the defending player, (.+) unless that creature's controller pays /, "Whenever a creature attacks you, $1 unless that player pays "],
    [/^Whenever you attack, each opponent loses life equal to the number of creatures attacking them\.$/, "Whenever you attack a player with one or more creatures, that player loses that much life."],
    [/^(Whenever you roll one or more dice, put )a number of (\S+) counters (on .+) equal to the result\.$/, "$1that many $2 counters $3."],
    [/^(At the beginning of (?:each|your) end step, if you gained life this turn, distribute )up to that many (\S+ counters among [^,.]+)\.$/, "$1X $2, where X is the amount of life you gained this turn."],
    [/^(Whenever a land (?:an opponent|you) controls? enters, that player exiles the top \S+ cards of their library) and (you draw [^,.]+)\.$/, (_, first, then) => `${first}. ${capital(then)}.`],
  ];
  const heard = (opening) => HEARD.reduce((left, [how, to]) => left.replace(how, to), opening);
  /* "At the beginning of each player's upkeep, that player ...", "Whenever a player casts a spell,
   * they ...": what each of them does is done here for the person, as the cards say it of who has
   * them. Nothing where it speaks of two players, or "they" may be something else. */
  const DOES = { draws: "draw", discards: "discard", exiles: "exile", puts: "put", returns: "return", sacrifices: "sacrifice", creates: "create", searches: "search", mills: "mill", gains: "gain", loses: "lose", shuffles: "shuffle", untaps: "untap", taps: "tap", gets: "get", adds: "add", reveals: "reveal", casts: "cast", scries: "scry", copies: "copy", pays: "pay", looks: "look" };
  function ownPart(said) {
    const [, step, body] = /^At the beginning of each player's ([a-z ]+?), (.+)$/.exec(said) || [],
      [, when, act, event, then] = (!step && /^(When(?:ever)?) a player (casts|attacks|draws|taps) ([^,]+(?:, [^,]+,? or [^,]+?)?), (.+)$/.exec(said)) || /^(When(?:ever)?) a player (attacks)(), (.+)$/.exec(said) || [],
      rest = body || then;
    if (!rest || /\b(?:each|the) other player|\bother players?\b|\banother (?:target )?player|\b(?:chosen|first|target) player\b|\b(?:opponents?) (?:may|chooses)|player's opponents?\b/.test(rest)) return [];
    const THEM = "(?:that attacking player|the attacking player|that player|the player|they)",
      plain = rest.replace(/ ?\bIf (?:the|that) player is your opponent and [^.]+\./g, "").replace(/ of their choice\b/g, ""),
      // In a sentence of theirs all that is done is done by them.
      own = plain.split(/(?<=\.) /).map((each) =>
          new RegExp(`^(?:If [^,]+, |Then )?${THEM} `, "i").test(each) ? each.replace(new RegExp(`((?:\\b${THEM}|, then|, and|,| and)(?: may)? )(${Object.keys(DOES).join("|")})(?= (?!of\\b))`, "gi"), (_, before, verb) => before + DOES[verb.toLowerCase()]) : each,
        ).join(" ")
        .replace(/\b(that player|the player) doesn't\b/gi, "you don't")
        .replace(new RegExp(`\\b${THEM}'s\\b|\\btheir\\b`, "gi"), "your")
        .replace(new RegExp(`\\b${THEM} controls?\\b`, "gi"), "you control")
        .replace(new RegExp(`\\b${THEM}(?='ve |'re | |\\.)`, "gi"), "you")
        .replace(/(^|\. )(you|your) /g, (_, before, word) => before + (before ? capital(word) : word) + " ");
    if (/\b(?:they|them|their)\b/i.test(own) || (/\bthey\b/i.test(plain) && /\b(?:creatures|tokens|permanents|artifacts|lands)\b/.test(plain)) || /\byou (?:chooses|isn't|has|does|flips)\b/.test(own)) return [];
    const does = own.replace(/^you (?!may\b|lose|gain|draw|get\b|control|don't|sacrifice|create|discard|add|mill)/, "");
    return [step ? `At the beginning of your ${step}, ${does}` : `${when} you ${act.slice(0, -1)}${event && " " + event.replace(/\btheir\b/g, "your").replace(/\bthey\b/g, "you")}, ${does}`];
  }
  /* `answers` are the abilities that are understood whole. `says` has the words of each of them,
   * and `hand` the ones of which only the moment is: [{ when, turn, says }]. The table knows that
   * they came, and doing them is for the person. */
  function split(text, name, type = "", cost = "") {
    const found = [],
      says = [],
      hand = [],
      fires = [],
      all = { answers: found, says, hand, fires };
    const isOwn = itselfOf(name),
      // "Éomer" is a name as well.
      // And so is "Captain Kirk" of Captain James T. Kirk.
      names = name.split(",")[0].split(" "),
      short = names.length > 2 && /^(?:Captain|Commander|Lieutenant|Ensign|Dr\.)$/.test(names[0]) && names[0] + " " + names.at(-1),
      itself = (words) => isOwn(words) || words === short || (/^[^\x00-\x7F]/.test(words) && name.startsWith(words + ",")),
      lines = exploiting(spelled(text), itself, name, type);
    if (!lines.some((line) => /\b(?:When|Whenever|At the beginning)\b/.test(line))) return all;
    // Which half of a room is open is not known here: what it does is there for when the person says.
    const isRoom = /\bRoom\b/.test(type);
    // The part of a class or of a spacecraft that counts from some number of its counters on.
    let stage = null;
    for (const [at, told] of lines.entries()) {
      const later = Effects.stageOf(told.trim());
      if (later) stage = { counters: later.stage.counters, least: later.stage.least, ...(later.stage.most != null && { most: later.stage.most }) };
      if (later && !later.rest) continue;
      const // Only the person knows how far it went.
        [gate] = /^(?:Max speed|Solved|∞) — (?=When|At )/.exec(told) || [""],
        whole = later ? later.rest : told,
        quotes = [],
        [, word] = /^• ([A-Z][A-Za-z' ]*) — (?=When|At )/.exec(whole) || [],
        // "As this enchantment enters, choose Khans or Dragons.": one of them is what it has.
        chosen = word && new RegExp(`\\bchoose [^.]*\\b${word}\\b`).test(text) && word,
        line = lineOf(chosen ? whole.slice(whole.indexOf(" — ") + 3) : whole.slice(gate.length), name, quotes),
        opening = heard(opened(line, text), itself),
        [moments, rest] = headOf(opening, itself),
        when = moments?.when,
        under = lines.slice(at + 1).findIndex((each) => !/^• /.test(each)),
        choices = lines.slice(at + 1, under < 0 ? undefined : at + 1 + under),
        byHand = () => {
          const one = !/Instant|Sorcery/.test(type) && firedBy(opening, moments?.whole ? opening.length - rest.length : null, choices, { itself, name, quotes, sized: true });
          if (one) fires.push({ ...one, ...(/\bonly once each turn\.$/.test(whole.trim()) && { turn: true }), ...(stage && { if: stage }), says: whole.trim() });
        };
      const mine = () => {
        const [one] = (!isRoom && ownPart(opened(whole.slice(gate.length), text)).map((said) => split(said, name, type, cost).answers[0]).filter(Boolean)) || [];
        if (!one) return false;
        found.push({ ...one, ...(stage && { if: one.if ? { both: [one.if, stage] } : stage }) });
        says.push(whole.trim());
        return true;
      };
      if (!when || isRoom) {
        mine();
        byHand();
        continue;
      }
      // "It" is the card when nothing else was named.
      const own = moments.whole && when.every((each) => (each.self && !each.against && !/^(?:struck|slain)$/.test(each.what)) || each.aims === "self" || !ABOUT_A_CARD.test(each.what)),
        came = moments.whole ? (ENTERS_WITH.test(rest) && isCreatureCast(when) ? "one" : cameWith(when) || spellWith(when, rest)) : null,
        // Only the lands of the person are heard, so of "a player" it is them.
        player = moments.whole && (playerWith(when) || /^Whenever a player (?:plays|taps) /.test(opening)),
        // It is on the table already when the moment is told.
        [asked, begun] = askedOf(came === "one" ? rest.replace(ENTERS_WITH, (_, n, many) => `put ${n === "an" ? "a" : n} +1/+1 counter${many} on that creature`) : rest, { itself, own, came }),
        // "If it has three or more of them, remove all of them", and "that card" that was discarded.
        counted = typeof asked?.counters === "string" ? begun.replace(/^(you may )?remove (?:those counters|all of them|them all)(?: from it)?(?=,| and |\.)/, (_, may = "") => `${may}remove all ${asked.counters} counters from ~`) : begun,
        plain = came === "one" && when.every(({ what }) => what === "discard") ? counted.replace(/\bthat card from your graveyard\b/, "that card") : counted,
        // No spell and no card that left has counters: after some were put on this one, it is the one that has them.
        body = raisedWith(plain).replace(/ Each opponent attacking that player does the same\.$/, "").replace(/(\bcounters? on (~|this [a-z]+)\. Then if )it has (?=[^,.]+ counters on it, )/, "$1$2 has "),
        // What the card had when it left is told by who saw it (offers.js).
        left = when.some(({ what, self }) => self && /^(?:dies|leaves|sacrificed)$/.test(what)),
        // "That much life", where the moment has a number of its own.
        that = MEASURED.test(opening.slice(0, opening.length - rest.length)),
        // After "if you control a creature", "it" may be that creature.
        // "When this creature enters, draw X cards": the X of what it cost, which the person knows.
        paid = /\bX\b/.test(rest) && !/\{X\}|\bwhere X is\b/.test(rest) && when.every((each) => isPaidX(each, asked, cost, text)) && { x: { x: true }, asking: { never: true } },
        about = { ...paid, itself: (words) => words === "this ability" || itself(words), name, quotes, own: own && !(asked?.control || asked?.zone || asked?.host) && !when.some(({ whose }) => whose === "host"), left, sized: true, that, came, player },
        // "If enchanted creature is untapped, tap it" is about the one that wears it.
        worn = asked?.host && !itself(/\bthis \w+|~/.exec(body)?.[0])
            ? body.replace(/\bit\b/g, "enchanted permanent")
            // "At the beginning of the upkeep of enchanted creature's controller, put a -1/-1 counter on that creature."
            : when.every(({ whose }) => whose === "host") ? body.replace(/\bthat (creature|land|permanent|artifact)\b/g, "enchanted $1")
            : when.every(({ what, side }) => what === "hits" && side === "mine") ? body.replace(/^its controller may (?=draw )/, "you may ")
            : asked?.buried ? body.replace(/\breturn it (to your hand|to the battlefield)\b/, "return this card from your graveyard $1")
            // "If this permanent is an enchantment, it becomes a 2/2 Soldier creature."
            : /^if (?:this permanent|~|this \w+) is an? /.test(rest) && asked?.is ? body.replace(/^(?:it|he|she) /, "~ ")
            : body,
        said = player && came !== "many" ? named(worn) : worn,
        // "Each other player", of one who may not be the person, is not each opponent.
        // And nothing here keeps a player from attacking.
        others = player && ((when.some(({ whose }) => whose === "each") && /\beach other player\b/.test(said)) || /\bthey can't (?:attack|block)\b/.test(said)),
        { may: mayChoose, ...chooses } = modesOf(said, choices, name, about, when) || {},
        modes = chooses.list && chooses,
        does = modes
          ? { does: [], modes, ...(mayChoose && { may: true }) }
          : !others && (when.every(({ what }) => what === "mana") && manaWith(said, when) || (player && unpaid(said, about)) || wholly(said, readEither(said, about))) || null;
      const words = whole.trim(),
        // In the graveyard, when that is where it has to be to do it, or in the command zone.
        zone = asked?.yourself ? "command" : asked?.buried ? "graveyard" : FROM_GRAVE.test(body) && !left && !when.some(({ host }) => host) && !when.every(({ self }) => self) && "graveyard",
        ifs = [moments.asked, !(asked?.yourself || asked?.buried) && asked, chosen && { chosen }, gate && { told: true }, !when.some(({ kind, to }) => to && kind === "level") && stage].filter(Boolean),
        more = { ...(ifs.length && { if: ifs.reduce((all, one) => ({ both: [all, one] })) }), ...(zone && { zone }) },
        toHand = (moments) => moments.length && hand.push({ when: moments, ...(/\bonly once each turn\.$/.test(words) && { turn: true }), ...more, says: words });
      if (!does) {
        // What is left of it is of the others.
        toHand(mine() ? when.flatMap(({ whose, ...each }) => (whose === "each" ? [{ ...each, whose: "theirs" }] : whose === "theirs" || each.side === "theirs" ? [{ ...each, ...(whose && { whose }) }] : [])) : when);
        byHand();
        continue;
      }
      const all = [does.does, ...(modes?.list || []).map((mode) => mode.does || [])],
        timed = (each) => (each.apart ? null : all.every((some) => isTold(each, some)) ? each : isUpkeep(each) || (isAttack(each) && !all.some(isTorn)) ? { ...each, soon: true } : null),
        kept = when.map(timed).filter(Boolean);
      if (kept.length) {
        found.push({ when: kept, ...(kept.every(({ host }) => host) ? butHost(does) : does), ...more });
        says.push(words);
      }
      toHand(when.filter((each) => !timed(each)));
      if (!moments.whole || kept.length < when.length || kept.some((each) => isUpkeep(each) && each.soon)) byHand();
    }
    return all;
  }

  /* ---- What changes it ---- */

  // What an aura or an equipment takes from its host is not taken from the others ("host").
  const HOST = /^(?:Enchanted|Equipped) /,
    // What is only about the card itself, a spell or an empty library changes nothing of this.
    ASIDE = /^If (?:~|this \w+) would|that spell would|cast this way would|library has no cards/;
  const BENDS = [
    ["create", /would create|tokens? would be created|would be created/],
    ["count", /counters? would|would (?:put|get|have|receive)[^.]*counters?|can't have[^.]*counters|counters can't be put|can't (?:get|be put)[^.]*counters/],
    ["draw", /would draw|can't draw|draws? (?:no )?more than/],
    ["gain", /would gain life|can't gain life|gains? (?:no|twice)|life total can't change/],
    ["lose", /would (?:gain or )?lose|can't lose life|life total can't change/],
    ["burn", /^(?!.*(?:: |[Tt]he next )).*(?:damage (?:that )?would|would deal|damage can't)/],
    ["mill", /would mill|would be put into[^.]*graveyard|would go to[^.]*graveyard/],
    ["dies", /would die|would be put into[^.]*graveyard|would go to[^.]*graveyard/],
    // Made into a basic land it has the ability of that and no other.
    ["land", /^Enchanted [a-z]+ is an? (?:[a-z]+ )*(?:Plains|Island|Swamp|Mountain|Forest)(?: land)?\.$/],
    ["all", /additional time|causes? (?:an? |any )?(?:triggered )?abilit|abilities of[^.]*(?:don't|can't) trigger|(?:don't|can't) trigger|loses? all (?:other )?abilities|(?:has|have) no abilities|can't cause/],
  ];
  function bends(text, name = "") {
    const found = new Set();
    for (const whole of (text || "").replace(/\s*\([^)]*\)/g, "").split("\n")) {
      const line = whole.split(name || "~").join("~").split(name.split(",")[0] || "~").join("~");
      if (ASIDE.test(line)) continue;
      for (const [what, how] of BENDS)
        if (how.test(line) && !(what === "all" && /\btarget\b|[Uu]ntil end of turn/.test(line)))
          found.add(what === "land" || (what === "all" && HOST.test(line)) ? "host" : what);
    }
    return [...found];
  }

  // What a face says, or nothing at all, so that most cards stay as small as they were.
  function of(face, type) {
    const { answers, says, hand, fires } = split(face.oracle_text, face.name, type, face.mana_cost),
      bent = bends(face.oracle_text, face.name),
      // How it may be cast, for the cards that wait for a spell of that kind.
      lines = (face.oracle_text || "").replace(/\s*\([^)]*\)/g, "").split("\n"),
      marks = ["kicker", "convoke", "cascade"].filter((word) => lines.some((line) => (word === "kicker" ? /^(?:Multik|K)icker\b/ : new RegExp(`^(?:[^.]+, )?${word}(?:, [^.]+)?$`, "i")).test(line)));
    return { ...(answers.length && { answers, says }), ...(hand.length && { hand }), ...(fires.length && { fires }), ...(bent.length && { bends: bent }), ...(marks.length && { marks }) };
  }
  return { read, split, conditionOf, bends, of, one, LATER };
});
