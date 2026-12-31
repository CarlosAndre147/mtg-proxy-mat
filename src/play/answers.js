/* What a card answers by itself to something that happens, read from its text: "When this
 * creature enters, create a Treasure token.", "Whenever another creature dies, you gain 1
 * life." Only whole abilities with nothing to choose, to count, to pay or to check are read, and
 * one that has a single word that is not known here is left alone: every pattern goes from the
 * first letter to the last.
 *
 *   { when: [{ what, ... }], does: [{ do, ... }], may, turn, if }     `turn` is once each turn
 *
 * `if` is something that has to have happened this turn, of the few that the game keeps (`past`).
 *
 * `bends` has what a card changes in what others do ("If one or more tokens would be
 * created..."). While one of those is on the table, nobody knows the number from here. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PlayAnswers = api;
})(globalThis, function () {
  "use strict";
  const NUMBERS = ["", "a", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"],
    MANY = "(an?|one|two|three|four|five|six|seven|eight|nine|ten|\\d+)";
  const countOf = (word) =>
    /^\d+$/.test(word) ? Number(word) : NUMBERS.indexOf(word === "an" || word === "one" ? "a" : word);
  const TYPES = ["Creature", "Artifact", "Enchantment", "Land", "Planeswalker", "Battle", "Instant", "Sorcery"],
    COLORS = { white: "W", blue: "U", black: "B", red: "R", green: "G" },
    capital = (word) => word[0].toUpperCase() + word.slice(1),
    // "Elves", "Allies", "Foxes", "creatures": the word for one of them.
    ONES = [
      [/^(?:Plains|Mice|Cyclops|Aurochs|Thalakos|Astartes|Custodes|.*[su]s)$/, (word) => (word === "Mice" ? "Mouse" : word)],
      [/^(?:Zombie|Faerie|Eye|Pixie)s$/, (word) => word.slice(0, -1)],
      [/ves$/, (word) => word.slice(0, -3) + "f"],
      [/ies$/, (word) => word.slice(0, -3) + "y"],
      [/(?:x|ch|sh|ss|us|o)es$/, (word) => word.slice(0, -2)],
      [/s$/, (word) => word.slice(0, -1)],
    ],
    one = (word) => ONES.find(([how]) => how.test(word))?.[1](word) || word;
  // Abilities that a token has by a word, as they are written after "with".
  const WORD =
    "(?:flying|haste|trample|vigilance|lifelink|deathtouch|menace|reach|defender|first strike|double strike|hexproof|" +
    "indestructible|prowess|decayed|changeling|infect|toxic \\d+|firebending \\d+|flash|fear|intimidate|shadow|banding)";

  /* ---- What happened ---- */

  /* A word before the ability that says nothing of its own ("Landfall — Whenever...", "Keen
   * Senses — When..."). A few of them are a condition, which the card then explains in another
   * place ("Max speed is 4."): a word that is not known and comes again is not read, and neither
   * is a chapter, a choice made before ("• Khans") or a number. */
  const SAYS_NOTHING =
    /^(Landfall|Alliance|Constellation|Eerie|Heroic|Enrage|Inspired|Magecraft|Raid|Morbid|Survival|Valiant|Rally|Flurry|Void|Celebration|Battalion|Pack tactics|Eminence|Lieutenant|Coven|Corrupted|Revolt|Delirium|Threshold|Metalcraft|Hellbent|Ferocious|Formidable|Repartee|Infusion|Opus|Disappear|Paradox|Vivid|Domain) — /,
    CONDITION = /^(?:Max speed|Solved|To solve|[IVX]+(?:, [IVX]+)*)$/i;
  function opened(line, text) {
    if (SAYS_NOTHING.test(line)) return line.replace(SAYS_NOTHING, "");
    const [all, word] = /^([A-Z][^—«".:{}\d•]{1,60}[!?]?) — (?=When|At )/.exec(line) || [];
    if (!all || CONDITION.test(word) || text.toLowerCase().split(word.toLowerCase()).length > 2) return line;
    return line.slice(all.length);
  }
  // "creature", "nontoken artifact creature", "Elf or Warrior", "creature token": the words that
  // have to be in a line of types, or nothing when it asks for more than that. Before them may
  // come how it has to be ("tapped", "nonblack", "multicolored"), and after them "with power 4
  // or greater". A color is a letter, "C" for none and "M" for more than one.
  const STATES = { tapped: ["tapped", true], untapped: ["tapped", false], attacking: ["attacking", true] },
    HUES = { ...COLORS, colorless: "C", multicolored: "M" };
  function kindOf(said) {
    let left = said,
      token = null,
      found;
    const without = [],
      more = {};
    while ((found = / with (power|toughness|mana value) (\d+) or (greater|less)$/.exec(left))) {
      const [all, what, n, way] = found;
      more[what === "mana value" ? "mv" : what] = { [way === "less" ? "most" : "least"]: Number(n) };
      left = left.slice(0, -all.length);
    }
    while ((found = /^(tapped|untapped|attacking|colorless|multicolored|white|blue|black|red|green|non-?(?:white|blue|black|red|green)) /.exec(left))) {
      const [all, word] = found,
        [key, value] = STATES[word] || ["color", HUES[word]];
      if (value === undefined) without.push(COLORS[word.replace(/^non-?/, "")]);
      else if (key in more) return null;
      else more[key] = value;
      left = left.slice(all.length);
    }
    left = left.replace(/^nontoken /, () => ((token = false), ""));
    left = left.replace(/ tokens?$|^tokens?$/, () => ((token = true), ""));
    left = left.replace(/^non-?(land|creature|artifact|enchantment|basic|legendary|[A-Z][a-z]+) /, (_, word) => (without.push(capital(word)), ""));
    // Historic is what is legendary, an artifact or a Saga.
    left = left.replace(/^historic(?= permanents?$|$)/, "legendary, artifact, or Saga");
    const types = [];
    for (const each of left.split(/,? or |, (?:or )?/)) {
      if (!each && (token != null || Object.keys(more).length)) continue;
      const words = [];
      for (const word of each.split(" ")) {
        const plain = one(word);
        if (/^permanents?$/.test(word)) continue;
        else if (TYPES.includes(capital(plain)) && /^[a-z]/.test(word)) words.push(capital(plain));
        else if (/^(legendary|basic|snow)$/.test(word)) words.push(capital(word));
        else if (/^[A-Z][a-z]+$/.test(word)) words.push(plain);
        else return null;
      }
      types.push(words);
    }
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
  const VERBS = [
    ["enters", /^enters?(?: the battlefield)?$/],
    ["dies", /^(?:dies?|(?:is|are) put into (?:a|your) graveyard from the battlefield)$/],
    ["leaves", /^leaves? the battlefield$/],
    ["attacks", /^attacks?$/],
    ["blocks", /^blocks?$/],
  ];
  const verbOf = (said) => VERBS.find(([, how]) => how.test(said))?.[0];
  /* The steps, and whose turn they are of: the person's when nothing is told, anybody's with
   * "each" and the other side's with "theirs". */
  const STEPS = [
    ["upkeep", /^your upkeep$/],
    ["upkeep", /^each(?: player's)? upkeep$/, "each"],
    ["upkeep", /^each (?:opponent's|other player's) upkeep$/, "theirs"],
    ["draw", /^your draw step$/],
    ["draw", /^each player's draw step$/, "each"],
    ["main", /^your (?:first|precombat) main phase$/],
    ["main second", /^each of your main phases$/],
    ["combat", /^combat on your turn$/],
    ["combat", /^each combat$/, "each"],
    ["combat", /^combat on each opponent's turn$/, "theirs"],
    ["second", /^your (?:second|postcombat) main phase$/],
    ["end", /^your end step$/],
    ["end", /^(?:the|each(?: player's)?) end step$/, "each"],
    ["end", /^each (?:opponent's|other player's) end step$/, "theirs"],
  ];
  const HOSTED = /^(?:enchanted|equipped) (?:creature|permanent|artifact|land|planeswalker)$/;
  const nth = (word) => ["first", "second", "third"].indexOf(word) + 1;
  /* Who something is told of: the card itself, what it is on, or a kind of card, and with
   * "~ or another Elf you control" both the card and the kind. Nothing when it is none of them.
   * `each` is told of a kind when every one of them counts on its own. */
  function subjectOf(said, itself) {
    if (itself(said)) return [{ self: true }];
    if (HOSTED.test(said)) return [{ host: true }];
    const [, me, many, said2, whose] =
      /^(?:(.+?) or )?(another|an?|one or more(?: other)?) (.+?)(?: (you control|an opponent controls|your opponents control))?$/.exec(said) || [];
    if (!many || (me && !itself(me))) return null;
    const kind = kindOf(said2);
    if (!kind) return null;
    const whoEver = {
      ...kind,
      ...(/another|other/.test(many) && !me && { other: true }),
      ...(/more/.test(many) && { once: true }),
      ...(whose && { side: /opponent/.test(whose) ? "theirs" : "mine" }),
    };
    return me ? [{ self: true }, { ...whoEver, other: true }] : [whoEver];
  }
  /* The kind of the cards of a spell, a discard or a sacrifice. "noncreature" or "blue" with no
   * type after it is said of any card. */
  const BARE = /^(?:non-?[A-Za-z]+|white|blue|black|red|green|colorless|multicolored)$/;
  function namedKind(said, tail = "") {
    if (!said && !tail) return {};
    const kind = kindOf((!said || BARE.test(said) ? (said ? said + " " : "") + "permanent" : said) + tail);
    return kind && !kind.tapped && !kind.attacking ? kind : null;
  }
  const KIN = (said, itself, what, more = {}, { mine = false } = {}) => {
    const who = subjectOf(said, itself);
    if (!who || (mine && who.some((each) => !each.self && !each.host && each.side !== "mine"))) return null;
    return who.map((each) => ({ what, ...each, ...more }));
  };
  /* The moments that are not a card coming, going or attacking, each with how it is written. */
  const MOMENTS = [
    [/^you gain life$/, () => [{ what: "life" }]],
    [/^you lose life$/, () => [{ what: "lost" }]],
    [/^you gain or lose life$/, () => [{ what: "life" }, { what: "lost" }]],
    [/^you attack$/, () => [{ what: "attacks", you: true }]],
    [
      /^you attack with (one|two|three|four|five) or more (.+)$/,
      ([, n, said]) => {
        const kind = said === "creatures" ? {} : kindOf(said);
        return kind && [{ what: "attacks", you: true, ...kind, ...(countOf(n) > 1 && { least: countOf(n) }) }];
      },
    ],
    [
      /^(two|three|four|five) or more (.+) you control attack$/,
      ([, n, said]) => {
        const kind = said === "creatures" ? {} : kindOf(said);
        return kind && [{ what: "attacks", you: true, ...kind, least: countOf(n) }];
      },
    ],
    [
      /^(.+?) and at least (one|two|three) other creatures? attack$/,
      ([, me, n], itself) => itself(me) && [{ what: "attacks", self: true, with: countOf(n) }],
    ],
    [/^(.+?) attacks alone$/, ([, who], itself) => KIN(who, itself, "attacks", { alone: true }, { mine: true })],
    // Who blocks the person is never known: only the horde attacks, and it is them who block.
    [/^(.+?) blocks(?: or becomes blocked)?$/, ([, who], itself) => KIN(who, itself, "blocks", {}, { mine: true })],
    [/^(.+?) enters or blocks$/, ([, who], itself) => {
      const enters = KIN(who, itself, "enters"), blocks = KIN(who, itself, "blocks", {}, { mine: true });
      return enters && blocks && [...enters, ...blocks];
    }],
    [
      /^(.+?) deals? combat damage to (?:a player|an opponent|a player or planeswalker|a player or battle|one of your opponents|one or more of your opponents|one or more players)$/,
      ([, who], itself) => KIN(who, itself, "hits", {}, { mine: true }),
    ],
    [/^(.+?) becomes (tapped|untapped)$/, ([, who, way], itself) => KIN(who, itself, way)],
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
      /^you draw (?:(a|one or more) cards?|your (second|third) card each turn)$/,
      ([, many, which]) => [{ what: "drawn", ...(which ? { nth: nth(which) } : many !== "a" && { once: true }) }],
    ],
    [
      /^you (?:cycle or )?discard (a|an|another|one or more) (?:(.+?) )?cards?$/,
      ([, many, said]) => {
        const kind = namedKind(said);
        return kind && [{ what: "discard", ...kind, ...(many === "one or more" && { once: true }) }];
      },
    ],
    [
      /^you sacrifice (another|an?|one or more(?: other)?) (.+)$/,
      ([, many, said]) => {
        const kind = namedKind(said);
        return kind && [{ what: "sacrificed", ...kind, ...(/another|other/.test(many) && { other: true }), ...(/more/.test(many) && { once: true }) }];
      },
    ],
    [/^you sacrifice (.+)$/, ([, me], itself) => itself(me) && [{ what: "sacrificed", self: true }]],
    [/^(.+?) is sacrificed$/, ([, me], itself) => itself(me) && [{ what: "sacrificed", self: true }]],
    /* "you cast a noncreature spell", "an Aura, Equipment, or Vehicle spell", "your second spell
     * each turn". Where it is cast from and what it points at are not known. A copy is never
     * told here, so "cast or copy" is heard of when it is cast. */
    [
      /^you cast(?: or copy)? (?:an?|your (first|second|third)) (?:(.+?) )?spell( with (?:mana value|power|toughness) \d+ or (?:greater|less))?( each turn)?$/,
      ([, which, said = "", tail = "", each]) => {
        if (!which !== !each) return null;
        const permanent = /(?:^| )permanent$/.test(said),
          kind = namedKind(said.replace(/(?:^| )permanent$/, ""), tail);
        if (!kind) return null;
        const without = [...(kind.without || []), ...(permanent ? ["Instant", "Sorcery"] : [])];
        return [{ what: "cast", ...kind, ...(without.length && { without }), ...(which && { nth: nth(which) }) }];
      },
    ],
  ];
  /* Counters that came to a card: "one or more ... on a creature you control" counts once for
   * each card that got them, "on one or more creatures" once for all of them, and "a counter"
   * once for each counter. */
  function eachCounter(you, many, kind, on, itself) {
    // Who else puts them is only the horde, and only the ones that weaken.
    if (you && kind !== "+1/+1") return null;
    if (kind && /^(?:more|additional|other|new)$/.test(kind)) return null;
    return KIN(on, itself, "counters", { ...(kind && { kind }), ...(/^an?$/.test(many) && { each: true }) });
  }
  // The moments of the first part of an ability, up to its comma.
  function whenOf(said, itself) {
    const [, step] = /^At the beginning of (.+)$/.exec(said) || [];
    if (step) {
      const [name, , whose] = STEPS.find(([, how]) => how.test(step)) || [];
      return name ? name.split(" ").map((what) => ({ what, ...(whose && { whose }) })) : null;
    }
    const [, happens] = /^When(?:ever)? (.+)$/.exec(said) || [];
    if (!happens) return null;
    for (const [how, make] of MOMENTS) {
      const found = how.exec(happens),
        when = found && make(found, itself);
      if (when) return when;
    }
    // "this creature enters or attacks"
    const own = /^(.+?) (enters|dies|attacks|leaves the battlefield|is put into a graveyard from the battlefield)(?: the battlefield)?(?: or (enters|dies|attacks|blocks|leaves the battlefield|is put into a graveyard from the battlefield))?$/.exec(happens);
    const host = own && HOSTED.test(own[1]);
    if (own && (host || itself(own[1])))
      return [own[2], own[3]].filter(Boolean).map((verb) => ({ what: verbOf(verb), ...(host ? { host: true } : { self: true }) }));
    const [, me, many, said2, whose, verb, under] =
      /^(?:(.+?) or )?(another|an?|one or more(?: other)?) (.+?)(?: (you control|an opponent controls|your opponents control))? (enters?(?: the battlefield)?|dies?|leaves? the battlefield|attacks?|(?:is|are) put into (?:a|your) graveyard from the battlefield)(?: (under your control|under an opponent's control))?$/.exec(
        happens,
      ) || [];
    if (!many || (me && !itself(me))) return null;
    const kind = kindOf(said2),
      what = verbOf(verb);
    if (!kind || !what || (whose && under)) return null;
    if (under && what !== "enters") return null;
    const side = whose || under;
    const whoEver = {
      what,
      ...kind,
      ...(/another|other/.test(many) && !me && { other: true }),
      ...(/more/.test(many) && { once: true }),
      ...(side && { side: /opponent/.test(side) ? "theirs" : "mine" }),
    };
    // Who is attacked by whom is only known of the creatures of the person.
    if (what === "attacks" && whoEver.side !== "mine") return null;
    // "your graveyard" is where the cards of the person go.
    if (/your graveyard/.test(verb)) {
      if (whoEver.side === "theirs") return null;
      whoEver.side = "mine";
    }
    return me ? [{ what, self: true }, { ...whoEver, other: true }] : [whoEver];
  }

  /* Where the moment ends and what it does begins. A moment may have commas of its own ("an
   * Aura, Equipment, or Vehicle spell"): it ends at the first comma that leaves one that is
   * known before it. */
  function headOf(line, itself) {
    if (!/^(?:When|Whenever|At the beginning) /.test(line)) return [];
    for (const { index } of line.matchAll(/, /g)) {
      const moments = momentsOf(line.slice(0, index), itself);
      if (moments) return [moments, line.slice(index + 2)];
    }
    return [];
  }

  /* All the moments of an ability: "When ~ enters and whenever you gain life". One that is not
   * known only leaves less to tell, and `whole` says whether there was none of those. */
  function momentsOf(head, itself) {
    const all = head.split(/ (?:and|or) (?=when(?:ever)? |at the beginning of )/).map((each) => whenOf(capital(each), itself)),
      known = all.filter(Boolean).flat();
    return known.length ? { when: known, whole: all.every(Boolean) } : null;
  }

  /* ---- What it does ---- */

  // The cards that remind of a rule, which come to the table instead of a token.
  const HELPERS = [
    ["monarch", "you become the monarch"],
    ["initiative", "you take the initiative"],
    ["ring", "the Ring tempts you"],
  ];

  function colorsOf(said) {
    if (said === "colorless") return [];
    const all = said.split(/, and |, | and /).map((word) => COLORS[word]);
    return all.every(Boolean) ? all : null;
  }
  // "1/1 white Soldier creature token with flying", "Treasure token": what the token is.
  function tokenOf(said, quotes) {
    const [, plain] = /^([A-Z][a-z]+(?: [A-Z][a-z]+)*) tokens?$/.exec(said) || [];
    if (plain) return { name: plain };
    const [, legendary, power, toughness, colors, kinds, types, more = ""] =
      /^(legendary )?(\d+)\/(\d+) ((?:colorless|white|blue|black|red|green)(?:(?:, and |, | and )(?:white|blue|black|red|green))*) ((?:[A-Z][A-Za-z'-]+ )+)((?:artifact |enchantment |land |snow )*)creature tokens?(.*)$/.exec(said) || [];
    if (!power) return null;
    const colored = colorsOf(colors),
      names = kinds.trim().split(" ");
    if (!colored) return null;
    const token = {
      name: names.join(" "),
      power,
      toughness,
      colors: colored,
      kinds: names,
      types: [...types.trim().split(" ").filter(Boolean).map(capital), "Creature"],
      ...(legendary && { legendary: true }),
    };
    let left = more;
    const named = / named ([A-Z][^«"]*?)(?= with |$)/.exec(left);
    if (named) {
      token.name = named[1];
      left = left.replace(named[0], "");
    }
    const [, words, own] = new RegExp(`^ with (${WORD}(?:(?:, and |, | and )${WORD})*)?(?:,? and )?((?:«\\d+»(?: and |, and |, )?)*)$`).exec(left) || [];
    if (left && !words && !own) return null;
    const said2 = [words && capital(words), ...(own?.match(/\d+/g) || []).map((i) => quotes[i])].filter(Boolean);
    return { ...token, ...(words && { words: words.split(/, and |, | and /) }), ...(said2.length && { text: said2.join("\n") }) };
  }
  // One thing it does, or nothing. `about` tells whether the ability is about the card itself.
  function clauseOf(said, { itself, quotes, own }) {
    const self = (words) => itself(words) || (own && /^(it|him|her|them)$/.test(words)),
      // From where it lies after it left, it is "this card".
      sent = (words) => self(words) || words === "this card",
      n = (word) => countOf(word) || null;
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`).exec(said));
    if (is(`(?:you )?draw ${MANY} (?:additional )?cards?`)) return { do: "draw", n: n(found[1]) };
    if (is("(?:you )?(gain|lose) (\\d+) life")) return { do: found[1], n: Number(found[2]) };
    if (is("each opponent loses (\\d+) life")) return { do: "drain", n: Number(found[1]) };
    if (is("(.+?) deals (\\d+) damage to each opponent") && self(found[1])) return { do: "burn", n: Number(found[2]) };
    if (is(`(?:you )?mill ${MANY} cards?`)) return { do: "mill", n: n(found[1]) };
    if (is("(?:you )?get ((?:\\{E\\})+)")) return { do: "player", kind: "energy", n: found[1].length / 3 };
    if (is(`(?:you )?get ${MANY} experience counters?`)) return { do: "player", kind: "experience", n: n(found[1]) };
    if (is("(?:you )?(scry|surveil) (\\d+)")) return { do: "look", how: found[1], n: Number(found[2]) };
    for (const [which, how] of HELPERS) if (said === how) return { do: "helper", n: 1, which };
    if (is("(tap|untap) (.+)")) {
      const [, way, what] = found,
        all = way === "untap" ? /^(?:all (other )?creatures|each (other )?creature) you control$/.exec(what) : null,
        on = HOSTED.test(what) ? "host" : self(what) ? "self" : all && (all[1] || all[2] ? "others" : "each");
      return on ? { do: way, n: 1, on } : null;
    }
    if (is("(.+?) explores") && self(found[1])) return { do: "explore", n: 1 };
    if (is("bolster (\\d+)")) return { do: "bolster", n: Number(found[1]) };
    if (is("amass (?:([A-Z][a-z]+?)s )?(\\d+)")) return { do: "amass", n: Number(found[2]), kind: found[1] || "Zombie" };
    if (is("incubate (\\d+)")) return { do: "incubate", n: Number(found[1]) };
    if (is("proliferate( twice)?")) return { do: "proliferate", n: found[1] ? 2 : 1 };
    if (is("(.+?) deals (\\d+) damage to you") && self(found[1])) return { do: "hurt", n: Number(found[2]) };
    if (is("each opponent gains (\\d+) life")) return { do: "treat", n: Number(found[1]) };
    if (is(`exile the top (?:${MANY} )?cards? of your library`)) return { do: "exile", n: found[1] ? n(found[1]) : 1 };
    if (is("return (.+?) to its owner's hand") && sent(found[1])) return { do: "send", n: 1, to: "hand" };
    if (is("put (.+?) on the bottom of its owner's library") && sent(found[1])) return { do: "send", n: 1, to: "bottom" };
    if (is("put (.+?) on top of its owner's library") && sent(found[1])) return { do: "send", n: 1, to: "top" };
    if (is("investigate( twice)?")) return { do: "create", n: found[1] ? 2 : 1, token: { name: "Clue" } };
    if (is(`put ${MANY} (\\S+|first strike|double strike) counters? on (.+)`)) {
      const [, many, kind, on] = found;
      if (!/^([+-]\d\/[+-]\d|[a-z]+( strike)?)$/.test(kind) || /^(more|additional|those|of)$/.test(kind)) return null;
      if (self(on)) return { do: "count", n: n(many), kind, on: "self" };
      if (HOSTED.test(on)) return { do: "count", n: n(many), kind, on: "host" };
      if (/^each (other )?creature you control$/.test(on)) return { do: "count", n: n(many), kind, on: / other /.test(on) ? "others" : "each" };
      return null;
    }
    if (is(`create ${MANY} (tapped )?(.+)`)) {
      const token = tokenOf(found[3], quotes);
      return token && { do: "create", n: n(found[1]), token, ...(found[2] && { tapped: true }) };
    }
    // "create Boo, a legendary 1/1 red Hamster creature token with trample and haste"
    if (is("create ([A-Z][^«,]*(?:, [A-Z][^«,]*)?), a (legendary .+)")) {
      const token = tokenOf(found[2], quotes);
      return token && !/ named /.test(found[2]) && { do: "create", n: 1, token: { ...token, name: found[1] } };
    }
    return null;
  }
  // Several things in one sentence. Where it is cut is only known when both sides are understood.
  function listOf(said, about) {
    const whole = clauseOf(said, about);
    if (whole) return [whole];
    for (const { index, 0: cut } of said.matchAll(/, and then |, and |, then | and then | and | then |, /g)) {
      const first = clauseOf(said.slice(0, index), about),
        rest = first && listOf(said.slice(index + cut.length), after([first], about));
      if (rest) return [first, ...rest];
    }
    return null;
  }
  // Once it made a token, "it" is the token.
  const after = (list, about) => (list.some((each) => /^(?:create|amass|incubate)$/.test(each.do)) ? { ...about, own: false } : about);
  // What may be done later with a card that was exiled: the table does not keep anybody from it.
  const LEAVE =
    /^(?:until (?:end of turn|the end of your next turn|your next end step), )?you may play (?:that card|those cards)(?: this turn| until (?:end of turn|the end of your next turn|your next end step))?$/,
    ONCE = /^this ability triggers only once each turn$/;
  const lower = (text) => text[0].toLowerCase() + text.slice(1);
  function doesOf(said, about) {
    const sentences = said.split(/(?<=\.)\s+/),
      may = /^you may /.test(sentences[0]),
      all = [];
    let turn = false;
    if (sentences.length > 1 && ONCE.test(lower(sentences.at(-1)).slice(0, -1))) (turn = true), sentences.pop();
    // What is optional has to be all of it.
    if (may && sentences.length > 1) return null;
    for (const [i, sentence] of sentences.entries()) {
      if (!/\.$/.test(sentence)) return null;
      let plain = sentence.slice(0, -1);
      if (may) plain = plain.slice("you may ".length);
      // The first word of a sentence, unless it is the name of the card.
      if (i && !about.itself(plain.split(" deals ")[0])) plain = lower(plain.replace(/^Then,? /, ""));
      const made = all.at(-1);
      if (made?.do === "exile" && LEAVE.test(plain)) continue;
      // What the token just made has: "They have "Sacrifice this token: Add {C}.""
      const [, told] = (made?.do === "create" && made.token.power && /^(?:it has|they have) «(\d+)»$/.exec(plain)) || [];
      if (told) {
        made.token.text = [made.token.text, about.quotes[told]].filter(Boolean).join("\n");
        continue;
      }
      const list = listOf(plain, after(all, about));
      if (!list) return null;
      all.push(...list);
    }
    if (!all.every(({ n }) => n > 0 && n <= 100)) return null;
    return { does: all, ...(may && { may }), ...(turn && { turn }) };
  }

  /* ---- What it asks for ---- */

  // How many: "a", "another", "no", "three or more", "at least two", "five or fewer".
  const AMOUNT = "(an?|another|no|at least \\S+|\\S+ or (?:more|greater|fewer|less))";
  function amountOf(said) {
    if (said === "no") return { most: 0 };
    if (/^(?:an?|another)$/.test(said)) return { least: 1 };
    const [, floor, n, way] = /^(?:at least (\S+)|(\S+) or (more|greater|fewer|less))$/.exec(said) || [],
      found = floor || n ? countOf(floor || n) : -1;
    if (found < 0) return null;
    return way === "fewer" || way === "less" ? { most: found } : { least: found };
  }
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
    [/^you control (your|a) commander$/, ([, whose]) => ({ commander: whose === "a" ? "any" : "yours" })],
    [
      new RegExp("^you control " + AMOUNT + " (other )?(.+)$"),
      ([, n, other, said]) => {
        const amount = amountOf(n),
          kind = amount && namedKind(said.replace(/ or an? /g, " or "));
        return kind && { control: kind, ...amount, ...((other || n === "another") && { other: true }) };
      },
    ],
    [/^creatures you control have total power (\d+) or greater$/, ([, n]) => ({ control: { types: [["Creature"]] }, total: "power", least: Number(n) })],
    [new RegExp("^you have " + AMOUNT + " life$"), ([, n]) => amountOf(n) && { life: "you", ...amountOf(n) }],
    [new RegExp("^an opponent has " + AMOUNT + " life$"), ([, n]) => amountOf(n) && { life: "opponent", ...amountOf(n) }],
    [/^you have more life than an opponent$/, () => ({ ahead: true })],
    [new RegExp("^an opponent has " + AMOUNT + " poison counters$"), ([, n]) => amountOf(n) && { poison: "opponent", ...amountOf(n) }],
    [new RegExp("^you have " + AMOUNT + " cards in (?:your )?hand$"), ([, n]) => amountOf(n) && { zone: "hand", ...amountOf(n) }],
    [new RegExp("^(?:there are|you have) " + AMOUNT + " (?:(.+?) )?cards? in your (graveyard|library)$"), ([, n, said, zone]) => inZone(zone, n, said)],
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
      /^(?:(.+?) is|(it)'s) (tapped|untapped|attacking|equipped|enchanted|modified)$/,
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
      kind = said && namedKind(said);
    return amount && kind !== null ? { zone, ...(said && { kind }), ...amount } : null;
  }
  function ofCounters(n, kind) {
    if (kind && /^(?:more|additional|other)$/.test(kind)) return null;
    const amount = amountOf(n);
    return amount && { counters: kind || null, ...amount };
  }
  /* The condition written after "if" or "as long as", or nothing when it is not one that the
   * table can check (conditions.js). */
  function conditionOf(said, { itself = () => false, own = false } = {}) {
    const self = (words) => itself(words) || (own && /^(?:it|him|her|them)$/.test(words)),
      plain = said.replace(/^(?:if|as long as) /, "");
    for (const [how, make] of IFS) {
      const found = how.exec(plain),
        condition = found && make(found, self);
      if (condition) return condition;
    }
    return null;
  }
  // "if ..., draw a card": what it asks for, and what is left of the sentence.
  function askedOf(rest, about) {
    if (rest.startsWith("if "))
      for (const { index } of rest.matchAll(/, /g)) {
        const asked = conditionOf(rest.slice(0, index), about);
        if (asked) return [asked, rest.slice(index + 2)];
      }
    return [null, rest];
  }

  // The moments that name a card, and "it" after one of them is that card.
  const ABOUT_A_CARD = /^(?:enters|dies|leaves|attacks|blocks|hits|tapped|untapped|counters|cast|drawn|discard|sacrificed)$/;

  /* ---- The whole card ---- */

  // Where the part that only counts later begins: the levels of a class, of a leveler, of a
  // station.
  const LATER = /^(?:\{[^:]*: Level \d|LEVEL \d|STATION \d|\d+\+)/;
  const read = (text, name, type) => split(text, name, type).answers;
  /* `answers` are the abilities that are understood whole. `says` has the words of each of them,
   * and `hand` the ones of which only the moment is: [{ when, turn, says }]. The table knows that
   * they came, and doing them is for the person. */
  function split(text, name, type = "") {
    const found = [],
      says = [],
      hand = [],
      all = { answers: found, says, hand };
    if (!/\b(?:When|Whenever|At the beginning)\b/.test(text || "")) return all;
    // Which half of a room is open is not known here.
    if (/\bRoom\b/.test(type)) return all;
    const itself = (words) =>
      words === "~" ||
      (/^this [A-Za-z]+$/.test(words) && !/^this (?:spell|card|turn|ability|door)$/.test(words)) ||
      (/^[A-Z]/.test(words) && !/^(?:The|A|An)$/.test(words) && (name.startsWith(words + " ") || name.startsWith(words + ",")));
    for (const whole of text.replace(/\s*\([^)]*\)/g, "").split("\n")) {
      if (LATER.test(whole)) break;
      const quotes = [],
        line = whole
          .trim()
          .split(name)
          .join("~")
          .replace(/"([^"]*)"/g, (_, own) => `«${quotes.push(own) - 1}»`)
          // The full stop of the sentence is the one inside of the quotes.
          .replace(/»$/, "».")
          .trim(),
        [moments, rest] = headOf(opened(line, text), itself),
        when = moments?.when,
        // "It" is the card when nothing else was named.
        own = moments?.whole && when.every((each) => each.self || !ABOUT_A_CARD.test(each.what)),
        [asked, body] = when ? askedOf(rest, { itself, own }) : [],
        // After "if you control a creature", "it" may be that creature.
        does = when && doesOf(body, { itself, quotes, own: own && !(asked?.control || asked?.zone) });
      if (!when) continue;
      const words = whole.trim(),
        toHand = (moments) =>
          moments.length &&
          hand.push({ when: moments, ...(/\bonly once each turn\.$/.test(words) && { turn: true }), ...(asked && { if: asked }), says: words });
      if (!does) {
        toHand(when);
        continue;
      }
      const some = (how) => does.does.some((each) => how.test(each.do));
      /* A card that left has nowhere to put a counter, and can only go somewhere from the
       * graveyard. The table hears of an attack with its damage, too late for a counter, and of the
       * upkeep with the card of the turn already drawn, too late for what is on top. */
      const left = when.filter(({ what, self }) => {
        const gone = self && (what === "dies" || what === "leaves" || what === "sacrificed");
        if (gone && (some(/^(?:explore|tap|untap)$/) || does.does.some(({ do: way, on }) => way === "count" && on !== "each"))) return false;
        if (what === "leaves" && some(/^send$/)) return false;
        if (what === "attacks" && some(/^(?:count|explore|bolster|amass|send)$/)) return false;
        return !((what === "upkeep" || what === "draw") && some(/^(?:mill|look|exile|explore)$/));
      });
      if (left.length) {
        found.push({ when: left, ...does, ...(asked && { if: asked }) });
        says.push(words);
      }
      toHand(when.filter((each) => !left.includes(each)));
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
    ["all", /additional time|causes? (?:an? |any )?(?:triggered )?abilit|abilities of[^.]*(?:don't|can't) trigger|(?:don't|can't) trigger|loses? all (?:other )?abilities|(?:has|have) no abilities|can't cause/],
  ];
  function bends(text, name = "") {
    const found = new Set();
    for (const whole of (text || "").replace(/\s*\([^)]*\)/g, "").split("\n")) {
      const line = whole.split(name || "~").join("~").split(name.split(",")[0] || "~").join("~");
      if (ASIDE.test(line)) continue;
      for (const [what, how] of BENDS)
        if (how.test(line) && !(what === "all" && /\btarget\b|[Uu]ntil end of turn/.test(line)))
          found.add(what === "all" && HOST.test(line) ? "host" : what);
    }
    return [...found];
  }

  // What a face says, or nothing at all, so that most cards stay as small as they were.
  function of(face, type) {
    const { answers, says, hand } = split(face.oracle_text, face.name, type),
      bent = bends(face.oracle_text, face.name);
    return { ...(answers.length && { answers, says }), ...(hand.length && { hand }), ...(bent.length && { bends: bent }) };
  }
  return { read, split, conditionOf, bends, of, one, LATER };
});
