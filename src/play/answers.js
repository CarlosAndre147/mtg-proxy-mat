/* What a card answers by itself to something that happens, read from its text: "When this
 * creature enters, create a Treasure token.", "Whenever another creature dies, you gain 1
 * life." Only whole abilities with nothing to choose, to count, to pay or to check are read, and
 * one that has a single word that is not known here is left alone: every pattern goes from the
 * first letter to the last.
 *
 *   { when: [{ what, ... }], does: [{ do, ... }], may }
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
  const TYPES = ["Creature", "Artifact", "Enchantment", "Land", "Planeswalker", "Battle"],
    COLORS = { white: "W", blue: "U", black: "B", red: "R", green: "G" },
    capital = (word) => word[0].toUpperCase() + word.slice(1),
    one = (word) => (/^(?:Plains|.*[^s]s?s)$/.test(word) && !/^Plains$|ss$|us$/.test(word) ? word.replace(/s$/, "") : word);
  // Abilities that a token has by a word, as they are written after "with".
  const WORD =
    "(?:flying|haste|trample|vigilance|lifelink|deathtouch|menace|reach|defender|first strike|double strike|hexproof|" +
    "indestructible|prowess|decayed|changeling|infect|toxic \\d+|flash|fear|intimidate|shadow|banding)";

  /* ---- What happened ---- */

  /* A word before the ability that says nothing of its own ("Landfall — Whenever..."). A few of
   * them are a condition, and so may be the next ones to come: only the known ones are read. */
  const SAYS_NOTHING =
    /^(Landfall|Alliance|Constellation|Eerie|Heroic|Enrage|Inspired|Magecraft|Raid|Morbid|Survival|Valiant|Rally|Flurry|Void|Celebration|Battalion|Pack tactics|Eminence|Lieutenant|Coven|Corrupted|Revolt|Delirium|Threshold|Metalcraft|Hellbent|Ferocious|Formidable|Repartee|Infusion|Opus|Disappear|Paradox|Vivid|Domain) — /;
  // "creature", "nontoken artifact creature", "Elf or Warrior", "creature token": the words that
  // have to be in a line of types, or nothing when it asks for more than that.
  function kindOf(said) {
    let left = said,
      token = null;
    const without = [];
    left = left.replace(/^nontoken /, () => ((token = false), ""));
    left = left.replace(/ tokens?$|^tokens?$/, () => ((token = true), ""));
    left = left.replace(/^non(land|creature) /, (_, word) => (without.push(capital(word)), ""));
    const types = [];
    for (const each of left.split(/,? or |, /)) {
      if (!each && token) continue;
      const words = [];
      for (const word of each.split(" ")) {
        const plain = one(word);
        if (/^permanents?$/.test(word) && each === word) continue;
        else if (TYPES.includes(capital(plain)) && /^[a-z]/.test(word)) words.push(capital(plain));
        else if (/^(legendary|basic|snow)$/.test(word)) words.push(capital(word));
        else if (/^[A-Z][a-z]+$/.test(word)) words.push(plain);
        else return null;
      }
      types.push(words);
    }
    return { ...(types.some((words) => words.length) && { types }), ...(token != null && { token }), ...(without.length && { without }) };
  }
  const VERBS = [
    ["enters", /^enters?(?: the battlefield)?$/],
    ["dies", /^(?:dies?|(?:is|are) put into (?:a|your) graveyard from the battlefield)$/],
    ["leaves", /^leaves? the battlefield$/],
    ["attacks", /^attacks?$/],
  ];
  const verbOf = (said) => VERBS.find(([, how]) => how.test(said))?.[0];
  const STEPS = [
    ["upkeep", /^(?:your|each|each player's) upkeep$/],
    ["draw", /^(?:your|each player's) draw step$/],
    ["main", /^your (?:first|precombat) main phase$/],
    ["combat", /^(?:combat on your turn|each combat)$/],
    ["second", /^your (?:second|postcombat) main phase$/],
    ["end", /^(?:your|the|each) end step$/],
  ];
  // The moments of the first part of an ability, up to its comma.
  function whenOf(said, itself) {
    const [, step] = /^At the beginning of (.+)$/.exec(said) || [];
    if (step) {
      const [name] = STEPS.find(([, how]) => how.test(step)) || [];
      return name ? [{ what: name }] : null;
    }
    const [, happens] = /^When(?:ever)? (.+)$/.exec(said) || [];
    if (!happens) return null;
    const [, first, then] = /^(.+?) and at the beginning of (.+)$/.exec(happens) || [];
    if (first) {
      const both = [whenOf("When " + first, itself), whenOf("At the beginning of " + then, itself)];
      return both.every(Boolean) ? both.flat() : null;
    }
    if (happens === "you gain life") return [{ what: "life" }];
    if (happens === "you attack") return [{ what: "attacks", you: true }];
    // "this creature enters or attacks"
    const own = /^(.+?) (enters|dies|attacks|leaves the battlefield|is put into a graveyard from the battlefield)(?: the battlefield)?(?: or (enters|dies|attacks|blocks|leaves the battlefield|is put into a graveyard from the battlefield))?$/.exec(happens);
    if (own && itself(own[1]))
      return [own[2], own[3]].filter((verb) => verb && verb !== "blocks").map((verb) => ({ what: verbOf(verb), self: true }));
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
    // "your graveyard" is where the cards of the person go, whoever had them.
    if (/your graveyard/.test(verb) && whoEver.side !== "mine") return null;
    return me ? [{ what, self: true }, { ...whoEver, other: true }] : [whoEver];
  }

  /* ---- What it does ---- */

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
    if (is("(scry|surveil) (\\d+)")) return { do: "look", how: found[1], n: Number(found[2]) };
    if (is("investigate( twice)?")) return { do: "create", n: found[1] ? 2 : 1, token: { name: "Clue" } };
    if (is(`put ${MANY} (\\S+|first strike|double strike) counters? on (.+)`)) {
      const [, many, kind, on] = found;
      if (!/^([+-]\d\/[+-]\d|[a-z]+( strike)?)$/.test(kind) || /^(more|additional|those|of)$/.test(kind)) return null;
      if (self(on)) return { do: "count", n: n(many), kind, on: "self" };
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
  const after = (list, about) => (list.some((each) => each.do === "create") ? { ...about, own: false } : about);
  const lower = (text) => text[0].toLowerCase() + text.slice(1);
  function doesOf(said, about) {
    const sentences = said.split(/(?<=\.)\s+/),
      may = /^you may /.test(sentences[0]),
      all = [];
    // What is optional has to be all of it.
    if (may && sentences.length > 1) return null;
    for (const [i, sentence] of sentences.entries()) {
      if (!/\.$/.test(sentence)) return null;
      let plain = sentence.slice(0, -1);
      if (may) plain = plain.slice("you may ".length);
      // The first word of a sentence, unless it is the name of the card.
      if (i && !about.itself(plain.split(" deals ")[0])) plain = lower(plain.replace(/^Then,? /, ""));
      const list = listOf(plain, after(all, about));
      if (!list) return null;
      all.push(...list);
    }
    // The person looks at the cards when everything else is done, so nothing may come after it.
    if (all.slice(0, -1).some((each) => each.do === "look")) return null;
    if (!all.every(({ n }) => n > 0 && n <= 100)) return null;
    return { does: all, ...(may && { may }) };
  }

  /* ---- The whole card ---- */

  // Where the part that only counts later begins: the levels of a class, of a leveler, of a
  // station.
  const LATER = /^(?:\{[^:]*: Level \d|LEVEL \d|STATION \d|\d+\+)/;
  function read(text, name, type = "") {
    if (!/\b(?:When|Whenever|At the beginning)\b/.test(text || "")) return [];
    // Which half of a room is open is not known here.
    if (/\bRoom\b/.test(type)) return [];
    const itself = (words) =>
      words === "~" ||
      (/^this [A-Za-z]+$/.test(words) && !/^this (?:spell|card|turn|ability|door)$/.test(words)) ||
      (/^[A-Z]/.test(words) && !/^(?:The|A|An)$/.test(words) && (name.startsWith(words + " ") || name.startsWith(words + ",")));
    const found = [];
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
          .replace(SAYS_NOTHING, "");
      const [, head, rest] = /^((?:When|Whenever|At the beginning) [^,]+), (.+)$/.exec(line) || [],
        when = head && whenOf(head, itself),
        // "It" is the card when nothing else was named.
        own = when && when.every((each) => each.self || !/^(?:enters|dies|leaves|attacks)$/.test(each.what)),
        does = when && doesOf(rest, { itself, quotes, own });
      if (!does) continue;
      const gone = when.some(({ what, self }) => self && (what === "dies" || what === "leaves")),
        late = when.some(({ what }) => what === "attacks"),
        early = when.some(({ what }) => what === "upkeep" || what === "draw");
      // A card that left has nowhere to put a counter. The table hears of an attack with its
      // damage, too late for one, and of the upkeep with the card of the turn already drawn, too
      // late to change what is on top.
      if (does.does.some((each) => each.do === "count" && (gone || late))) continue;
      if (early && does.does.some((each) => each.do === "mill" || each.do === "look")) continue;
      found.push({ when, ...does });
    }
    return found;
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
    const answers = read(face.oracle_text, face.name, type),
      bent = bends(face.oracle_text, face.name);
    return { ...(answers.length && { answers }), ...(bent.length && { bends: bent }) };
  }
  return { read, bends, of };
});
