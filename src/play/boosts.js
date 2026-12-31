/* What a card gives all the time it is on the table, read from its text: "Equipped creature gets
 * +2/+2.", "As long as you control your commander, other creatures you control have trample.",
 * "Tarmogoyf's power is equal to the number of card types among cards in all graveyards." Nothing
 * of this uses the stack, so nobody is asked.
 *
 *   { to: "host" | "self" | "team", kinds, side, other, with, without, where, chosen, zone,
 *     if, pt: [1, 0], per, words, makes, star, gives, base, adds, v }
 *
 * `kinds` are lists of words, and one of the lists has to be all true of a card. A sentence with
 * a word that is not known here is not read. `per` is what the size is multiplied by, `if` is a
 * condition that whenTrue() checks, and `v` is the first `reads` of a game that counts it: the
 * games that began before have the entry and go on without it.
 *
 * `gives` is an ability in quotes, read as if the card had it: { answers, says, hand, presses,
 * boosts }. `base` is a size in place of the printed one, with `creature` when it also becomes
 * one, and `adds` the types that come besides its own: words, "chosen" or "every".
 *
 * The facts about the player (no maximum hand size, what does not untap...) are in `rules`. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(node ? require("./keywords.js") : root.PlayKeywords, node ? require("./answers.js") : root.PlayAnswers, node ? require("./effects.js") : root.PlayEffects);
  if (node) module.exports = api;
  else root.PlayBoosts = api;
})(globalThis, function (Keywords, Answers, Effects) {
  "use strict";
  const COLORS = { white: "W", blue: "U", black: "B", red: "R", green: "G" },
    // The words that are not a kind of creature, even with the capital of a sentence.
    PLAIN =
      /^(?:creature|token|permanent|card|commander|artifact|enchantment|land|planeswalker|battle|instant|sorcery|kindred|legendary|basic|snow|white|blue|black|red|green|colorless|multicolored)$/i,
    // Words with a capital only for being the first ones, which ask for something else.
    ASKS =
      /^(?:(?:un)?tapped|attacking|blocking|equipped|enchanted|modified|historic|goaded|suspected|saddled|renowned|paired|transformed|target|that|those|another|noble|outlaws?|if|it|you|for|during|otherwise)$/i,
    LANDS = ["Plains", "Island", "Swamp", "Mountain", "Forest"];
  // The text is read twice, and what is only found the second time is for the newer games.
  let newer = false;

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
    let found;
    if (newer) {
      if ((found = /^colors? among (?:(other )?(.+) you control|the colors of permanents you control)$/.exec(what)))
        return many(found[2] || "permanents", { count: "colors", ...(found[1] && { other: true }) });
      if ((found = /^counters? on (.+)$/.exec(what))) return onto(found[1]) && { count: "counter", counter: "any", on: onto(found[1]) };
      if ((found = /^unspent (white|blue|black|red|green) mana you have$/.exec(what))) return { count: "mana", color: COLORS[found[1]] };
      if ((found = /^other creatures? (you control|on the battlefield) that shares? (?:a|at least one) creature type with it$/.exec(what)))
        return { count: "kin", ...(found[1] !== "you control" && { all: true }) };
      // "land you control and each land card in your graveyard"
      const [, first, second] = /^(.+?),? and (?:for )?each (.+)$/.exec(what) || [],
        both = first && [first, second].map((each) => perOf(each, itself));
      if (both?.every(Boolean)) return { count: "both", both };
    }
    found = /^(\S+(?: strike)?) counters? on (.+)$/.exec(what);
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
  function sizes(text, name, type = "") {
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

  /* ---- Reading what only newer games count ---- */

  const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
      "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"],
    numberOf = (word) => (/^\d+$/.test(word) ? Number(word) : /^an?$/.test(word) ? 1 : NUMBERS.indexOf(word)),
    N = "(\\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty)",
    KEYWORD =
      "(?:flying|first strike|double strike|deathtouch|defender|flash|fear|haste|indestructible|intimidate|lifelink|menace|" +
      "reach|shroud|shadow|skulk|trample|vigilance|wither|infect|horsemanship|prowess|exalted|persist|undying|evolve|extort|" +
      "myriad|changeling|melee|riot|mentor|training|flanking|battle cry|dethrone|decayed|" +
      "(?:plains|island|swamp|mountain|forest)walk|(?:toxic|annihilator|afflict|bushido|fabricate) \\d+|" +
      "ward (?:\\{[^}]+\\})+|ward—(?:pay \\d+ life|discard a card)|" +
      "(?:protection|hexproof) from (?!the |their |its |that |each of )(?:each color|all colors|[a-z]+)(?:(?:, and |,? and |, )from [a-z]+)*|hexproof)",
    LIST = new RegExp(`^(?:${KEYWORD}|«\\d+»)(?:(?:, and |,? and |, )(?:${KEYWORD}|«\\d+»))*$`, "i"),
    EACH = new RegExp(`${KEYWORD}|«\\d+»`, "gi"),
    // A card that names itself: "this creature", "~", or the first part of its name.
    selfOf = (name) => (words) =>
      /^(?:~|[Tt]his [A-Za-z]+)$/.test(words) ||
      (/^[A-Z]/.test(words) && !/^(?:The|A|An)$/.test(words) && (name.startsWith(words + " ") || name.startsWith(words + ",")));
  // "creature with power 4 or greater", "untapped artifact", "creature with a +1/+1 counter on it":
  // the words of a kind, and what of its state has to be so.
  function thingOf(said) {
    let left = said;
    const where = {},
      more = {};
    const cut = (pattern, run) => {
      const found = pattern.exec(left);
      if (found) {
        left = (left.slice(0, found.index) + left.slice(found.index + found[0].length)).trim();
        run(found);
      }
    };
    cut(/ with (?:an? |one or more )?(\+1\/\+1 |-1\/-1 |)counters? on (?:it|them)$/i, ([, kind]) => (where.counter = kind.trim() || "any"));
    cut(/ with power (\d+) or (less|greater)$/i, ([, n, way]) => (where.power = { [way === "less" ? "most" : "least"]: Number(n) }));
    cut(/ with (flying|defender|first strike|deathtouch|trample|vigilance|menace|reach|lifelink|haste|toxic)$/i, ([, word]) => (more.with = word.toLowerCase()));
    cut(/ without (flying|defender|first strike|deathtouch|trample|vigilance|menace|reach|lifelink|haste)$/i, ([, word]) => (more.without = word.toLowerCase()));
    cut(/ that (?:are|is) (enchanted|equipped)( or (enchanted|equipped))?$/i, ([, a, , b]) => (b ? (where.modified = true) : (where[a] = true)));
    cut(/^(?:un)?tapped /i, ([all]) => (where.tapped = !/^un/i.test(all)));
    cut(/^(equipped|enchanted|modified) (?=[a-z])/i, ([, how]) => (where[how.toLowerCase()] = true));
    cut(/^nontoken /i, () => (more.nontoken = true));
    const said2 = left && kindsOf(left);
    // A word that lost its end ("Urza's") or that no permanent is.
    if (!said2 || said2.some((words) => words.some((word) => /'$|^(?:non-)?(?:this|that|spell|player|opponent|card|source|ability|mana)$/i.test(word)))) return null;
    // "green and/or blue creatures": the colors are of what the last one names.
    const hues = (word) => /^(?:white|blue|black|red|green|colorless|multicolored)$/.test(word),
      nouns = said2.at(-1).filter((word) => !hues(word)),
      kinds = said2.map((words) => (words.every(hues) ? [...words, ...nouns] : words));
    return {
      kinds: more.nontoken ? kinds.map((words) => [...words, "non-token"]) : kinds,
      ...(more.with && { with: more.with }),
      ...(more.without && { without: more.without }),
      ...(Object.keys(where).length && { where }),
    };
  }
  // Who is given something: the card itself, the one it is on, or a part of the table.
  function subjectOf(said, itself) {
    if (itself(said)) return { to: "self" };
    if (/^(?:enchanted|equipped) (?:creature|permanent|artifact|land)$/i.test(said)) return { to: "host" };
    const [, all, other, rest] = /^(?:(each|all) )?(other )?(.+)$/i.exec(said) || [];
    let left = rest,
      side = null,
      chosen = null;
    // Whose a commander is and who has it are the same at this table.
    if (newer) left = left.replace(/^(commander creatures?|commanders?|creature tokens|tokens) you own\b/i, "$1 you control");
    // "Each creature you control that's a Wolf or a Werewolf"
    const [, first, kinds] = (newer && /^([Cc]reatures?(?: you control)?) (?:that's|that are) ((?:an? )?[A-Z][A-Za-z', -]+)$/.exec(left)) || [];
    if (first && !/ and\/or |token/.test(kinds)) left = kinds.replace(/\b(?:an?) /g, "") + first.replace(/^[Cc]reatures?/, "");
    left = left.replace(/ (you control|your opponents control|an opponent controls|you don't control)\b/i, (_, whose) => {
      side = whose.toLowerCase() === "you control" ? "mine" : "theirs";
      return "";
    });
    left = left.replace(/ of the chosen (type|color)\b/i, (_, which) => ((chosen = which.toLowerCase()), ""));
    const thing = thingOf(left);
    if (!thing || /^(?:you|it|they|that|those|target|attacking|blocking)\b/i.test(left)) return null;
    return { to: "team", ...thing, ...(other && { other: true }), ...(side && { side }), ...(chosen && { chosen }) };
  }
  // What has to be so, or nothing when the words are not all known. `it` is who the sentence is
  // about, for "as long as it's equipped".
  function conditionOf(said, itself, it) {
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`, "i").exec(said)),
      own = (words) => (itself(words) || (it && /^(?:it|it's)$/i.test(words)) ? it || "self" : null);
    if (is("it's your turn")) return { turn: "mine" };
    if (is("it's not your turn")) return { turn: "theirs" };
    if (is("you control your commander")) return { has: { kinds: [["commander"]], side: "mine" }, least: 1 };
    if (is(`(you|an opponent|your opponents) controls? (?:(at least ${N}|${N} or (?:more|fewer)|exactly ${N}|no|an?|another) )?(other )?(.+?)`)) {
      const [, who, many = "a", least, range, exact, other, what] = found;
      // "an Island and a Swamp" asks for both, which is not a kind.
      if (/ and (?!\/)/.test(what)) return null;
      const thing = thingOf(what);
      if (!thing) return null;
      const n = numberOf(least || range || exact || "a");
      return {
        has: { ...thing, side: who.toLowerCase() === "you" ? "mine" : "theirs", ...((other || many === "another") && { other: true }) },
        ...(many === "no" ? { most: 0 } : exact ? { least: n, most: n } : / fewer$/.test(many) ? { most: n } : { least: n }),
      };
    }
    if (is("(you have|an opponent has) (\\d+) or (more|less|fewer) life"))
      return { life: found[1].startsWith("you") ? "mine" : "theirs", [found[3] === "more" ? "least" : "most"]: Number(found[2]) };
    if (is("you have at least (\\d+) life more than your starting life total")) return { life: "mine", least: Number(found[1]), over: true };
    if (is("you have no cards in hand")) return { hand: true, most: 0 };
    if (is(`you have ${N} or (more|fewer) cards in hand`)) return { hand: true, [found[2] === "more" ? "least" : "most"]: numberOf(found[1]) };
    if (is(`(?:there are )?${N} or more card types among cards in your graveyard`)) return { types: true, least: numberOf(found[1]) };
    if (is(`(?:there are|you have) (fewer than )?${N}( or more)? (.*?)cards? in your graveyard`)) {
      const [, fewer, n, more, what] = found,
        kinds = what ? kindsOf(what.trim()) : [["card"]];
      if (!kinds || !fewer === !more) return null;
      return { has: { kinds, side: "mine", zone: "graveyard" }, ...(fewer ? { most: numberOf(n) - 1 } : { least: numberOf(n) }) };
    }
    if (is("(.+?) (?:is |)(equipped|enchanted|tapped|untapped)") || is("(it)('s) (equipped|enchanted|tapped|untapped)")) {
      const who = own(found[1]),
        how = found[found.length - 1].toLowerCase();
      return who && { is: who, where: how === "untapped" ? { tapped: false } : { [how]: true } };
    }
    if (is("(?:equipped|enchanted) (?:creature|permanent) is (?:an? )?(.+)")) {
      const kinds = kindsOf(found[1]);
      return kinds && { is: "host", kinds };
    }
    if (is(`(.+?) has (?:(an?)|${N} or more) (\\S+) counters? on (?:it|him|her)`)) {
      const who = own(found[1]);
      return who && { counters: found[4], on: who, least: found[2] ? 1 : numberOf(found[3]) };
    }
    if (!newer) return null;
    // Two of them: "you control your commander and it's your turn".
    const two = said.split(/ and (?=(?:you |it's |it has |an opponent |there are ))/);
    if (two.length === 2) {
      const both = two.map((each) => conditionOf(each, itself, it));
      return both.every(Boolean) ? { and: both } : null;
    }
    // The ones of the abilities are the same words (answers.js), of the card that says them.
    if (/^(?:enchanted|equipped)\b/i.test(said) || (it && it !== "self" && /\b(?:it|its|it's)\b/i.test(said))) return null;
    const so = Answers.conditionOf(said, { itself, own: it === "self" });
    // An attack is one step here, so nobody knows it while it is being counted.
    return so && !/"attacking"/.test(JSON.stringify(so)) ? { so } : null;
  }
  // "the number of lands you control", "your devotion to green": an amount that is counted.
  function amountOf(said, itself) {
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`, "i").exec(said));
    if (is("your life total")) return { count: "life" };
    if (is("your devotion to (white|blue|black|red|green)(?: and (white|blue|black|red|green))?"))
      return { count: "devotion", colors: found.slice(1).filter(Boolean).map((color) => COLORS[color.toLowerCase()]) };
    if (is("twice the number of (.+)")) {
      const per = amountOf("the number of " + found[1], itself);
      return per && { ...per, times: 2 };
    }
    if (is("(?:\\d+ plus )?the number of (.+)")) {
      const what = found[1];
      if (is(".*?card types? among cards in (your graveyard|all graveyards)")) return { count: "types", ...(found[1] === "all graveyards" && { all: true }) };
      if (/^cards? in all players' hands$/.test(what)) return { count: "hand", all: true };
      found = /^(.*?cards?) in your opponents' graveyards$/.exec(what);
      if (found) {
        const kinds = kindsOf(found[1]);
        return kinds && { count: "graveyard", kinds, theirs: true };
      }
      return perOf(what, itself);
    }
    return null;
  }
  const VERB = "(?:also )?(?:gets?|has|have|can|can't)";
  /* The parts of what is given: "gets +1/+1, has flying, and attacks each combat if able". A part
   * that is not known is dropped, as long as it cannot be a condition on the others. */
  function givenBy(said, itself, quotes) {
    const found = [],
      words = [],
      gives = [];
    let makes = null;
    for (const part of said.split(/,? and (?=(?:also )?(?:has|have|gets?|can't|can|is|are|loses?|attacks?|blocks?|must|doesn't|assigns?|gains?)\b)|, (?=(?:has|have|gets?|can't|is|are|attacks?)\b)/)) {
      let got;
      const is = (how) => (got = new RegExp(`^(?:also )?${how}$`, "i").exec(part.trim()));
      if (is("gets? " + (newer ? "(?:an additional )?" : "") + "([+-])(\\d+|X)\\/([+-])(\\d+|X)(?:(?: for each |, where X is )(.+))?")) {
        const [, plus, power, more, tough, counted] = got,
          hasX = power === "X" || tough === "X",
          per = counted && perOf(counted, itself);
        if (counted ? !per : hasX) continue;
        if (counted && hasX !== part.includes(", where X is")) continue;
        const size = (sign, n) => Number(sign + (n === "X" ? 1 : n)) || 0,
          plain = hasX ? [power === "X" ? 0 : size(plus, power), tough === "X" ? 0 : size(more, tough)] : [0, 0],
          pt = [hasX && power !== "X" ? 0 : size(plus, power), hasX && tough !== "X" ? 0 : size(more, tough)];
        if (pt.some(Boolean)) found.push({ pt, ...(per && { per }) });
        if (plain.some(Boolean)) found.push({ pt: plain });
      } else if (is("(?:has|have) (.+)") && LIST.test(got[1])) {
        for (const word of got[1].match(EACH)) {
          const [, i] = /^«(\d+)»$/.exec(word) || [];
          // An ability in quotes may be only a keyword: "Ward—Pay 2 life."
          const quoted = i != null && quotes[i].replace(/\.$/, ""),
            said = i == null ? word : LIST.test(quoted) && !quoted.includes("«") && quoted;
          if (said) words.push(said.toLowerCase().replace(/[{}]/g, "").replace("—", " "));
          else {
            const made = manaOf(quotes[i]);
            if (made) makes = makes ? [...makes, ...made] : made;
            else if (newer) gives.push(givenIn(quotes[i]));
          }
        }
      } else if (is("can't be blocked")) words.push("unblockable");
      else if (is("can't block")) words.push("can't block");
      else if (is("can't attack")) words.push("can't attack");
      else if (is("can't attack or block")) words.push("can't attack", "can't block");
      else if (is("can attack as though (?:it|they) didn't have defender")) words.push("ignores defender");
      else if (newer && is("(?:has|have) base power and toughness (\\d+)\\/(\\d+)")) found.push({ base: [got[1], got[2]] });
      else if (newer && is("(?:has|have) base power and base toughness each equal to its mana value")) found.push({ base: ["mv", "mv"] });
      else if (newer && is("(?:is|are) every creature type")) found.push({ adds: "every" });
      else if (newer && is("(?:is|are) the chosen (?:creature )?type(?: in addition to (?:its|their) other types)?") && / other types$/.test(part)) found.push({ adds: "chosen" });
      else if (newer && is("(?:is|are)(?: also)? (?:an? )?(.+?)(?: in addition to (?:its|their) other (?:land |creature |colors and )?types)?") && (/ in addition to /.test(part) || /\balso\b/.test(part))) {
        const entry = becomesOf(got[1], true);
        if (!entry) return null;
        found.push(...entry);
      } else if (newer && is("(?:is an?|are) (Plains|Island|Swamp|Mountain|Forest)s?")) found.push({ adds: [got[1]], only: "land" });
      else if (newer && is("(?:is|are) an? ((?:(?:colorless|white|blue|black|red|green)(?: and (?=white|blue|black|red|green))? ?)*[A-Z][a-z'-]+(?: [A-Z][a-z'-]+)*)") && !LANDS.includes(got[1])) {
        // "Is a black Zombie", which says nothing of its size.
        found.push(...(becomesOf(got[1]) || []));
      } else if (newer && is("(?:is|are) an? (.+? with base power and toughness \\d+\\/\\d+)")) {
        const entry = becomesOf(got[1]);
        if (!entry) return null;
        found.push(...entry);
      } else if (/\b(?:if|unless|as long as|while|until|when|instead)\b/i.test(part.replace(/«\d+»/g, "").replace(/ if able$/, ""))) return null;
    }
    if (words.length) found.push({ words });
    if (makes) found.push({ makes });
    for (const each of gives) if (each) found.push({ gives: each });
    return found;
  }
  // "Insect artifact creature with base power and toughness 0/1", "Cleric, Rogue, Warrior, and
  // Wizard": the types and the size, or nothing when a word is another thing.
  function becomesOf(said, isMore) {
    const [, what, power, toughness] = /^(.+?)(?: with base power and toughness (\d+)\/(\d+))?$/.exec(said),
      types = what.split(/,? and |, | /).filter(Boolean).filter((word) => !/^(?:white|blue|black|red|green|colorless)$/.test(word)),
      isType = (word) => /^(?:creature|artifact|enchantment|land|legendary|Plains)s?$/.test(word) || (/^[A-Z][a-z'-]+$/.test(word) && !PLAIN.test(word));
    if (!types.length || !types.every(isType)) return null;
    const words = types.map((word) => Answers.one(word)).map((word) => word[0].toUpperCase() + word.slice(1)),
      isCreature = words.includes("Creature");
    if (power && !isCreature && !/^[A-Z]/.test(types.at(-1))) return null;
    /* What it is told to be takes the place of its kinds of creature, unless it is told no kind
     * ("is an artifact creature"), and of all that it was when it is no creature any more: "is a
     * colorless Forest land". */
    const tame = !isMore && !isCreature && words.some((word) => /^(?:Land|Artifact|Enchantment)$/.test(word)),
      only = !isMore && (tame ? "all" : words.every((word) => LANDS.includes(word)) ? "land" : words.some((word) => !NOT_KIN.test(word)));
    return [
      ...(tame ? [{ creature: "no" }] : []),
      ...(power ? [{ base: [power, toughness], creature: true }] : isCreature ? [{ creature: true }] : []),
      ...(words.some((word) => word !== "Creature") ? [{ adds: words.filter((word) => word !== "Creature"), ...(only && { only }) }] : []),
    ];
  }
  /* An ability in quotes, as the one who gets it has it: "this creature" is that one. One that
   * names the card that gives it is of both, and is left to the person. */
  function givenIn(said = "") {
    // Between two of them the full stop is left out: has "{T}: Draw a card" and "...".
    const quote = said.replace(/[,.]?$/, ".");
    if (quote.includes("~") || quote.includes(giver)) return null;
    const type = /\bthis land\b/i.test(quote) ? "Land" : /\bthis artifact\b/i.test(quote) ? "Artifact" : "Creature",
      name = "Whoever has it",
      { answers, says, hand } = Answers.of({ oracle_text: quote, name }, type),
      presses = Effects.pressesOf(quote, name, type),
      boosts = answers || hand || presses.length ? [] : further(quote, name, type).filter((each) => !each.gives);
    const given = { ...(answers && { answers, says }), ...(hand && { hand }), ...(presses.length && { presses }), ...(boosts.length && { boosts }) };
    return Object.keys(given).length ? given : null;
  }
  let giver = "";
  // "{T}: Add one mana of any color.", as a card gives it to others.
  function manaOf(quote = "") {
    const [, pair] = (newer && /^\{T\}: Add (two|three) mana of any one color\.?$/.exec(quote)) || [];
    if (pair) return [..."WUBRG"].map((color) => color.repeat(pair === "two" ? 2 : 3));
    const [, what] = /^\{T\}: Add (one mana of any color|\{[WUBRGC]\}(?:\{[WUBRGC]\})*(?: or \{[WUBRGC]\})?)\.?$/.exec(quote) || [];
    if (!what) return null;
    return what.startsWith("one") ? [..."WUBRG"] : what.split(" or ").map((each) => each.replace(/[{}]/g, ""));
  }
  // One sentence, already without its name, quotes and reminders.
  function sentenceOf(said, itself, quotes) {
    let text = said.replace(/\.$/, "").replace(newer ? /,? and (?:it )?loses all other [a-z, ]+$/ : /$^/, ""),
      found;
    const conditions = [];
    let asked = null,
      zone = null;
    if ((found = /^During (your turn|turns other than yours), (.+)$/i.exec(text))) {
      conditions.push({ turn: found[1] === "your turn" ? "mine" : "theirs" });
      text = found[2];
    } else if ((found = /^(.+) during (your turn|turns other than yours)$/i.exec(text))) {
      conditions.push({ turn: found[2] === "your turn" ? "mine" : "theirs" });
      text = found[1];
    }
    // "Your opponents' creatures", "Each creature you control": as the others say it.
    if ((found = /^As long as (.+?), (.+)$/i.exec(text))) [, asked, text] = found;
    else if ((found = /^(.+?),? as long as (.+)$/i.exec(text))) [, text, asked] = found;
    else if (/\b(?:as long as|while|until|unless|if (?!able))\b/i.test(text)) return [];
    if (!text) return [];
    text = text[0].toUpperCase() + text.slice(1);
    // "this card is in your graveyard and you control a Mountain"
    if (asked && (found = /^this card is in your graveyard and (.+)$/i.exec(asked))) [zone, asked] = ["graveyard", found[1]];
    let at = new RegExp(` (?=${VERB} )`).exec(text);
    // "Creatures you control are every creature type.", "Enchanted creature loses all abilities and ..."
    const being = newer && /(?<!\b(?:that|which))(?<!\b(?:it|abilities)) (?=(?:is|are|loses) )/.exec(text);
    if (being && (!at || being.index < at.index)) at = being;
    if (!at) return [];
    let who = text.slice(0, at.index).replace(/ each$/, "");
    const what = text.slice(at.index + 1),
      // "this creature and other Knights you control", "you and creatures you control"
      pair = /^(.+?) and ((?:other )?.+ you control.*)$/.exec(who),
      whos = pair && (itself(pair[1]) || /^you$/i.test(pair[1]) || (newer && / you control$/.test(pair[1]))) ? [pair[1], pair[2]] : [who],
      subjects = [];
    for (const each of whos) {
      if (/^you$/i.test(each)) continue;
      // "it" is who the condition was about.
      const pronoun = /^(?:it|he|she)$/i.test(each),
        subject = pronoun ? null : subjectOf(each, itself);
      if (!pronoun && !subject) return [];
      subjects.push(subject);
    }
    // "gets +2/+2 and other creatures you control get +2/+2 and have trample"
    const clauses = what.split(/ and (?=(?:other )?creatures you control )/),
      groups = [{ subjects, what: clauses[0] }];
    for (const clause of clauses.slice(1)) {
      const where = new RegExp(` (?=${VERB} )`).exec(clause),
        subject = where && subjectOf(clause.slice(0, where.index), itself);
      if (!subject) return [];
      groups.push({ subjects: [subject], what: clause.slice(where.index + 1) });
    }
    const about = subjects[0]?.to;
    if (asked) {
      const condition = conditionOf(asked, itself, about === "team" ? null : about);
      if (!condition) return [];
      conditions.push(condition);
    }
    const last = conditions.at(-1),
      pronoun = last?.is || last?.on || null,
      list = [];
    for (const group of groups) {
      const given = givenBy(group.what, itself, quotes);
      if (!given) return [];
      for (let subject of group.subjects) {
        if (!subject) {
          if (!pronoun) return [];
          subject = { to: pronoun };
        }
        for (const each of given)
          list.push({
            ...subject,
            ...(zone && { zone }),
            ...(conditions.length && { if: conditions.length > 1 ? { and: conditions } : conditions[0] }),
            ...each,
          });
      }
    }
    return list;
  }
  /* "It gets -5/-5 instead as long as you've completed a dungeon.": what is missing from the size
   * that came before to be that one, while it is so. */
  function insteadOf(sentence, found, itself) {
    const [, before, plus, power, more, tough, after] =
        /^(?:(?:As long as|If) (.+?), )?(?:it|that creature) gets ([+-])(\d+)\/([+-])(\d+) instead(?: as long as (.+))?\.$/i.exec(sentence) || [],
      said = before || after,
      last = found.at(-1);
    if (!said || (before && after) || !last?.pt || last.per || last.if || last.to === "team" || found.filter((each) => each.pt).length > 1) return null;
    const condition = conditionOf(said, itself, last.to),
      pt = [Number(plus + power) - last.pt[0], Number(more + tough) - last.pt[1]];
    return condition && pt.some(Boolean) ? { to: last.to, if: condition, pt } : null;
  }
  // "~'s power and toughness are each equal to the number of lands you control."
  function starOf(said, itself) {
    const [, who, which, count, after] =
      /^(.+?)(?:'s|') (power and toughness are each|power is|toughness is) equal to (.+?)( and (?:its|his|her) toughness is equal to that number plus \d+)?\.$/.exec(said) || [];
    if (!who || !itself(who)) return null;
    const per = amountOf(count, itself);
    if (!per) return null;
    return { to: "self", star: [which !== "toughness is" ? per : null, which !== "power is" || after ? per : null] };
  }
  /* The parts of a text that only count at a stage of the card: the levels of a class or of a
   * leveler, and the stations of a spacecraft. Each is { lines, if }. */
  function stagesOf(text) {
    const stages = [{ lines: [], if: null }];
    for (const line of text.split("\n")) {
      const now = Effects.stageOf(line.trim());
      if (now) stages.push({ lines: now.rest ? [now.rest] : [], if: { counters: now.stage.counters, on: "self", least: now.stage.least, ...(now.stage.most != null && { most: now.stage.most }) } });
      else stages.at(-1).lines.push(line);
    }
    return stages;
  }
  const both = (a, b) => (a && b ? { and: [...(a.and || [a]), ...(b.and || [b])] } : a || b);
  function staged(text, name, type) {
    const plain = text.replace(/\s*\([^)]*\)/g, ""),
      [, ...stages] = stagesOf(plain),
      found = [];
    for (const { lines, if: at } of stages) {
      const [, power, toughness] = lines.map((line) => /^(\d+)\/(\d+)$/.exec(line.trim())).find(Boolean) || [];
      if (power) found.push({ to: "self", if: at, base: [power, toughness] });
      // Its keywords, which keywords.js does not read past the first stage.
      for (const line of lines)
        if (LIST.test(line.trim().replace(/\.$/, "")) && !line.includes("«")) found.push({ to: "self", if: at, words: line.trim().replace(/\.$/, "").match(EACH).map((word) => word.toLowerCase().replace(/[{}]/g, "").replace("—", " ")) });
      for (const each of further(lines.join("\n"), name, type)) {
        if (each.words && each.to === "self" && !each.if) continue;
        found.push({ ...each, if: both(at, each.if) });
      }
    }
    // A spacecraft is a creature from one of its stations on.
    const [, from] = /[Ii]t's an artifact creature at (\d+)\+/.exec(text) || [];
    if (from) found.push({ to: "self", creature: true, if: { counters: "charge", on: "self", least: Number(from) } });
    return found;
  }
  function further(text, name, type) {
    if (!text || /\b(?:Instant|Sorcery|Room)\b/.test(type)) return [];
    if (newer && Answers.LATER.test(text.split("\n").find((line) => Answers.LATER.test(line)) || "")) {
      const first = stagesOf(text)[0].lines.join("\n");
      return [...further(first, name, type), ...staged(text, name, type)];
    }
    if (newer && name !== "Whoever has it") giver = name;
    const itself = selfOf(name),
      found = [];
    const quotes = [];
    for (const whole of text
      .replace(/\s*\([^)]*\)/g, "")
      .replace(/"([^"]*)"/g, (_, words) => "«" + (quotes.push(words) - 1) + "»")
      // The full stop of a sentence that ends in a quote is inside of it.
      .replace(/» (?=[A-Z])/g, newer ? "». " : "» ")
      .split("\n")) {
      if (Answers.LATER.test(whole)) break;
      if (/^(?:When|Whenever|At the|As (?!long as)|\{|\[|•|\d|[+−-]\d)/.test(whole)) continue;
      for (const sentence of whole.trim().split(name).join("~").replace(NAMED, "").split(/(?<=\.»?)\s+/)) {
        const star = starOf(sentence, itself),
          instead = newer && !star && insteadOf(sentence, found, itself);
        if (star) found.push(star);
        else if (instead) found.push(instead);
        else found.push(...sentenceOf(sentence, itself, quotes));
      }
    }
    // A line that is only keywords, with one of those that keywords.js does not give.
    for (const line of text.replace(/\s*\([^)]*\)/g, "").split("\n")) {
      const parts = line.trim().replace(/\.$/, "");
      if (!LIST.test(parts)) continue;
      const words = parts.match(EACH).map((word) => word.toLowerCase()),
        more = words.filter((word) => MORE_WORDS.test(word));
      if (more.length) found.push({ to: "self", words: more });
    }
    return found;
  }
  // What keywords.js does not keep of a card's own lines.
  const MORE_WORDS = /^(?:prowess|exalted|persist|undying|evolve|extort|myriad|changeling|melee|riot|mentor|training|flanking|battle cry|dethrone|annihilator \d+|afflict \d+|bushido \d+|fabricate \d+)$/;
  /* What the older games count comes first and as it was. The rest is marked for the newer ones,
   * without the keywords that keywords.js already gives to the same ones. */
  function read(text, name, type = "") {
    const old = sizes(text, name, type),
      seen = new Set(old.map((each) => JSON.stringify(each))),
      plain = Keywords.read(text),
      first = further(text, name, type),
      known = new Set(first.map((each) => JSON.stringify(each)));
    newer = true;
    let second;
    try {
      second = further(text, name, type).filter((each) => !known.has(JSON.stringify(each)));
    } finally {
      newer = false;
    }
    const more = [...first.map((each) => [each, 5]), ...second.map((each) => [each, 6])].flatMap(([each, v]) => {
      if (seen.has(JSON.stringify(each))) return [];
      if (each.words && !each.if && !each.zone && !each.where && !each.chosen) {
        const had = each.to === "team" ? each.kinds.every((words) => words.length === 1 && /^(?:creature|permanent)$/.test(words[0])) && each.side === "mine" && plain?.team : plain?.[each.to === "self" ? "own" : "host"];
        const words = each.words.filter((word) => !(had || []).includes(word));
        if (!words.length) return [];
        each = { ...each, words };
      }
      return [{ ...each, v }];
    });
    return [...old, ...more];
  }

  /* ---- On the table ---- */

  // The engine, which is loaded after this file and asks for it: only needed when the table asks.
  const engine = () => (typeof module === "object" && module.exports ? require("./game.js") : globalThis.PlayGame);
  const toolsNow = () => {
    const { faceOf, defOf, isCreature, attachedTo } = engine();
    return { faceOf, defOf, isCreature, attachedTo };
  };
  const colorsOf = (card, face, def) => (card.down ? [] : face.tint || (def.token ? def.colors : [...new Set((face.cost || "").match(/[WUBRG]/g))]));

  // Whether all the words are true of a card. `tools` is the engine, which knows what a card is.
  function are(game, id, words, { faceOf, defOf, isCreature, attachedTo }) {
    const card = game.cards[id],
      def = defOf(game, card),
      face = faceOf(game, card),
      type = card.down ? "" : face.type.split("//")[0].toLowerCase(),
      colors = colorsOf(card, face, def);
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
      else {
        is = type.split(/[^a-z'-]+/).includes(word.toLowerCase()) || (!!face.every && !card.down && /^[A-Z]/.test(word));
        is = isOf(game, id, word[0].toUpperCase() + word.slice(1), is, { faceOf, defOf, isCreature, attachedTo: attachedTo || engine().attachedTo });
      }
      return is !== not;
    });
  }
  /* The types that others give to a card besides its own ("Creatures you control are the chosen
   * type in addition to their other types."): a set of words, with "every" for all the kinds of
   * creature. Who asks for its types to know that does not get them by asking. */
  const naming = new Set(),
    NONE = new Set();
  function kin(game, id, tools = toolsNow()) {
    if (!(game.reads >= 6) || naming.has(id)) return NONE;
    const home = seatOfCard(game, id);
    if (home < 0) return NONE;
    let found = NONE;
    naming.add(id);
    try {
      for (const { each, from, seat } of speaking(game, tools, "adds")) {
        if (!touches(game, each, { id, home, from, seat }, tools)) continue;
        const words = each.adds === "every" ? ["every"] : each.adds === "chosen" ? [game.cards[from].chosen?.type].filter(Boolean) : each.adds;
        // "Is a green Elk creature" leaves nothing of the kinds of creature that it was.
        found = each.only ? Object.assign(new Set(words), { only: each.only }) : Object.assign(new Set([...found, ...words]), found.only && { only: found.only });
      }
      if (/\bLand\b/.test(tools.faceOf(game, game.cards[id]).type)) {
        for (const { from } of ruling(game, "everyLand", tools)) if (seatOfCard(game, from) === home) found = new Set([...found, ...LANDS]);
        for (const { one } of ruling(game, "landsAre", tools)) found = new Set([...found, one]);
      }
    } finally {
      naming.delete(id);
    }
    return found;
  }
  // Whether it was made into a land of some basic type, which leaves it no other ability.
  const isPlain = (game, id) => /^(?:land|all)$/.test(kin(game, id).only);
  /* Whether a card is of a kind, with what it was given to be. `own` is what its own line of types
   * says, which no longer counts for one that was made into something else. */
  function isOf(game, id, word, own, tools) {
    if (own && /^(?:Token|Legendary|Snow)$/.test(word)) return true;
    const added = kin(game, id, tools);
    if (own && added.only === "land" && LANDS.includes(word)) return added.has(word);
    if (own && NOT_KIN.test(word)) return added.only !== "all" || added.has(word);
    return isKin(added, word) || (own && !added.only);
  }
  const isKin = (added, word) => added.has(word) || (added.has("every") && /^[A-Z]/.test(word) && !NOT_KIN.test(word)),
    NOT_KIN =
      /^(?:Creature|Artifact|Enchantment|Land|Planeswalker|Battle|Instant|Sorcery|Kindred|Legendary|Basic|Snow|Token|Plains|Island|Swamp|Mountain|Forest|Desert|Gate|Cave|Locus|Lair|Mine|Tower|Sphere|Town|Aura|Curse|Saga|Shrine|Class|Room|Case|Role|Background|Equipment|Vehicle|Treasure|Food|Clue|Blood|Map|Gold|Powerstone|Junk|Fortification|Contraption|Spacecraft|Planet|Incubator|Attraction)$/;
  const some = (game, id, kinds, tools) => kinds.some((words) => are(game, id, words, tools));
  const worn = (game, id, what, tools) =>
    tools.attachedTo(game, id).some((one) => !one.out && (!what || (!one.down && tools.faceOf(game, one).type.includes(what))));
  // The state that a kind asks for: tapped, equipped, a counter, a size.
  function fits(game, id, where, tools) {
    const card = game.cards[id];
    if (!where) return true;
    return Object.entries(where).every(([what, asked]) => {
      if (what === "tapped") return card.tapped === asked;
      if (what === "equipped") return worn(game, id, "Equipment", tools) === asked;
      if (what === "enchanted") return worn(game, id, "Aura", tools) === asked;
      if (what === "modified")
        return (Object.values(card.counters).some(Boolean) || worn(game, id, "Equipment", tools) || worn(game, id, "Aura", tools)) === asked;
      if (what === "counter") return asked === "any" ? Object.values(card.counters).some(Boolean) : !!card.counters[asked];
      // A size that itself depends on this is not asked about twice.
      if (sizing.has(id)) return false;
      sizing.add(id);
      try {
        const size = engine().strengthOf(game, card),
          power = size && Number(size[0]);
        return Number.isFinite(power) && power >= (asked.least ?? -Infinity) && power <= (asked.most ?? Infinity);
      } finally {
        sizing.delete(id);
      }
    });
  }
  const sizing = new Set(),
    giving = new Set();
  const seatOfCard = (game, id, zone = "battlefield") => game.seats.findIndex(({ zones }) => zones[zone].includes(id));
  const DEVOTION = (game, seat, colors, tools) =>
    game.seats[seat].zones.battlefield.reduce((sum, id) => {
      const card = game.cards[id];
      if (card.down || card.out) return sum;
      return (
        sum +
        (tools.faceOf(game, card).cost || "")
          .split("}")
          .filter((pip) => colors.some((color) => pip.includes(color))).length
      );
    }, 0);
  const typesAmong = (game, ids, tools) =>
    new Set(
      ids.flatMap((id) =>
        tools
          .faceOf(game, game.cards[id])
          .type.split("—")[0]
          .match(/\b(?:Artifact|Battle|Creature|Enchantment|Instant|Kindred|Land|Planeswalker|Sorcery)\b/g) || [],
      ),
    ).size;
  // Whom the player of a seat plays against, with the life each one has. The horde has none.
  function lifeOfOthers(game, seat) {
    if (game.race) return game.race.foes.filter((foe) => !foe.out).map((foe) => foe.life);
    return game.horde ? [] : game.seats.flatMap((one, i) => (i === seat ? [] : [one.life]));
  }
  const opponents = (game) => (game.race ? game.race.foes.length : game.seats.length - 1);
  const within = (n, { least = -Infinity, most = Infinity }) => n >= least && n <= most;

  /* Whether what a card asks for is so now. `id` is the card that asks, and `seat` who has it,
   * which has to be told while the card is still on its way to the table. */
  function whenTrue(game, id, condition, tools = toolsNow(), seat) {
    const at = seat ?? Math.max(0, seatOfCard(game, id), seatOfCard(game, id, "graveyard"));
    const holds = (asked) => {
      if (asked.and) return asked.and.every(holds);
      // What only the person has written down for the turn, and never of itself by asking.
      if (asked.so) {
        if (at || asking.has(id)) return false;
        asking.add(id);
        try {
          return conditions().holds(game, id, asked.so);
        } finally {
          asking.delete(id);
        }
      }
      if (asked.turn) return (game.active === at) === (asked.turn === "mine");
      if (asked.opponents) return within(opponents(game), asked.opponents);
      if (asked.turns) return within(game.turn, asked.turns);
      if (asked.life === "mine") return within(game.seats[at].life - (asked.over ? game.options.life : 0), asked);
      if (asked.life) return lifeOfOthers(game, at).some((life) => within(life, asked));
      if (asked.hand) return within(game.seats[at].zones.hand.length, asked);
      if (asked.types) return within(typesAmong(game, game.seats[at].zones.graveyard, tools), asked);
      if (asked.devotion) return within(DEVOTION(game, at, asked.devotion, tools), asked);
      if (asked.has) {
        const { kinds, side, zone = "battlefield", other, where } = asked.has;
        const ids = game.seats.flatMap(({ zones }, i) => (side === "any" || (side === "mine") === (i === at) ? zones[zone] : []));
        const n = ids.filter((one) => {
          if ((other && one === id) || game.cards[one].out) return false;
          return some(game, one, kinds, tools) && fits(game, one, where, tools);
        }).length;
        return within(n, asked);
      }
      // What is left is about the card itself or the one it is on.
      const about = (asked.is || asked.on) === "host" ? game.cards[id]?.on : id;
      if (!about || !game.cards[about]) return false;
      if (asked.counters) {
        const { counters } = game.cards[about];
        return within(asked.counters === "any" ? Object.values(counters).reduce((a, b) => a + b, 0) : counters[asked.counters] || 0, asked);
      }
      return (!asked.kinds || some(game, about, asked.kinds, tools)) && fits(game, about, asked.where, tools);
    };
    return holds(condition);
  }

  const asking = new Set(),
    conditions = () => (typeof module === "object" && module.exports ? require("./conditions.js") : globalThis.PlayConditions);
  // The kinds of creature that a card is, for "shares a creature type with it".
  function kindsIn(game, id, tools) {
    const card = game.cards[id],
      face = tools.faceOf(game, card);
    if (card.down || !tools.isCreature(game, card)) return new Set();
    const own = (face.type.split("//")[0].split("—")[1] || "").trim().split(/\s+/).filter(Boolean);
    return new Set([...own, ...[...kin(game, id, tools)].filter((word) => word === "every" || !NOT_KIN.test(word)), ...(face.every ? ["every"] : [])]);
  }
  const share = (a, b) => (a.has("every") && b.size > 0) || (b.has("every") && a.size > 0) || [...a].some((word) => b.has(word));

  // "Equipped creature gets +1/+1 for each other artifact": other than the equipment.
  const isThing = (kinds) => kinds.every((words) => !words.includes("creature") && words.some((word) => /^(?:artifact|enchantment|Aura|Equipment)$/.test(word)));
  function timesOf(game, { to, per }, { id, seat, from }, tools) {
    const { zones, counters } = game.seats[seat],
      at = per.on === "it" ? id : from,
      all = (zone) =>
        per.theirs
          ? game.seats.flatMap((one, i) => (i === seat ? [] : one.zones[zone]))
          : per.all
            ? game.seats.flatMap((one) => one.zones[zone])
            : zones[zone],
      here = () => all("battlefield").filter((one) => !game.cards[one].out && !(per.other && one === (to === "host" && isThing(per.kinds) ? from : id)));
    const times = per.times || 1;
    if (per.count === "both") return per.both.reduce((sum, each) => sum + timesOf(game, { to, per: each }, { id, seat, from }, tools), 0);
    if (per.count === "counter" && per.counter === "any") return times * Object.values(game.cards[at]?.counters || {}).reduce((sum, n) => sum + n, 0);
    if (per.count === "mana") return times * ((!seat && game.mana?.[per.color]) || 0);
    if (per.count === "kin") {
      const own = kindsIn(game, id, tools);
      return times * here().filter((one) => one !== id && share(own, kindsIn(game, one, tools))).length;
    }
    if (per.count === "colors")
      return times * new Set(here().filter((one) => some(game, one, per.kinds, tools)).flatMap((one) => colorsOf(game.cards[one], tools.faceOf(game, game.cards[one]), tools.defOf(game, game.cards[one])))).size;
    if (per.count === "counter") return times * (game.cards[at]?.counters[per.counter] || 0);
    if (per.count === "player") return times * (counters[per.counter] || 0);
    if (per.count === "hand") return times * all("hand").length;
    if (per.count === "life") return times * game.seats[seat].life;
    if (per.count === "types") return times * typesAmong(game, all("graveyard"), tools);
    if (per.count === "devotion") return times * DEVOTION(game, seat, per.colors, tools);
    if (per.count === "domain") return times * LANDS.filter((land) => here().some((one) => are(game, one, [land], tools))).length;
    const ids =
      per.count === "graveyard" ? all("graveyard") : per.count === "worn" ? tools.attachedTo(game, at).flatMap((card) => (card.out ? [] : [card.id])) : here();
    return times * ids.filter((one) => some(game, one, per.kinds, tools)).length;
  }
  /* The entries of the cards that speak now, each with the card that says it and whose it is. With
   * `only`, the ones that have something by that name. */
  function* speaking(game, tools, only) {
    for (const [seat, { zones }] of game.seats.entries()) {
      // The cards of the horde have their rules written one by one (horde-cards.js).
      if (seat && game.horde) continue;
      for (const zone of ["battlefield", "graveyard"]) {
        // Only the newer games hear a card from the graveyard.
        if (zone === "graveyard" && game.reads < 5) continue;
        for (const from of zones[zone]) {
          const card = game.cards[from];
          if (card.down || card.out) continue;
          const { boosts } = tools.faceOf(game, card);
          if (!boosts || (only && !boosts.some((each) => each[only]))) continue;
          if (zone === "battlefield" && tools.attachedTo(game, from).some((on) => !on.down && !on.out && tools.faceOf(game, on).bends?.includes("host")))
            continue;
          for (const each of boosts)
            if ((each.zone || "battlefield") === zone && (each.v || 4) <= game.reads && (!only || each[only])) {
              yield { each, from, seat };
              // What it gives may be for others in its turn: "Commander creatures you own have ...".
              if (each.gives?.boosts && !only && !handing.has(from)) {
                handing.add(from);
                try {
                  for (const to of zones.battlefield)
                    if (touches(game, each, { id: to, home: seat, from, seat }, tools)) for (const one of each.gives.boosts) yield { each: one, from: to, seat };
                } finally {
                  handing.delete(from);
                }
              }
            }
        }
      }
    }
  }
  const handing = new Set();
  // Whether an entry reaches a card, with what it asks for.
  function touches(game, each, { id, home, from, seat }, tools) {
    if (each.to === "host" ? game.cards[from].on !== id : each.to === "self" ? from !== id : !reaches(game, each, { id, home, from, seat }, tools))
      return false;
    return !each.if || whenTrue(game, from, each.if, tools, seat);
  }
  // What the cards on the table add to the power and to the toughness of one of them.
  function on(game, id, tools) {
    const sum = [0, 0],
      // Games that began before this have the numbers the person wrote for it.
      home = game.reads >= 4 ? seatOfCard(game, id) : -1;
    if (home < 0) return sum;
    for (const { each, from, seat } of speaking(game, tools)) {
      if (!each.pt || !touches(game, each, { id, home, from, seat }, tools)) continue;
      const n = each.per ? timesOf(game, each, { id, seat, from }, tools) : 1;
      sum[0] += each.pt[0] * n;
      sum[1] += each.pt[1] * n;
    }
    return sum;
  }
  // The keywords that the newer games read here and not in keywords.js, for one card.
  function given(game, id, tools) {
    const words = [],
      home = game.reads >= 5 ? seatOfCard(game, id) : -1;
    // One that asks about its own words does not get them by asking.
    if (home < 0 || giving.has(id)) return words;
    giving.add(id);
    try {
      const all = { ...toolsNow(), ...tools };
      for (const { each, from, seat } of speaking(game, all))
        if (each.words && touches(game, each, { id, home, from, seat }, all)) words.push(...each.words);
    } finally {
      giving.delete(id);
    }
    return words;
  }
  // The colors of the mana abilities that others give to a card: "Lands you control have ...".
  function madeBy(game, id, tools = toolsNow()) {
    const colors = [],
      home = game.reads >= 5 ? seatOfCard(game, id) : -1;
    if (home >= 0)
      for (const { each, from, seat } of speaking(game, tools))
        if (each.makes && touches(game, each, { id, home, from, seat }, tools)) colors.push(...each.makes);
    // A land that is a Swamp besides makes what a Swamp makes.
    if (home >= 0) for (const word of kin(game, id, tools)) if (LANDS.includes(word)) colors.push("WUBRG"[LANDS.indexOf(word)]);
    return [...new Set(colors)];
  }
  // The abilities in quotes that others give to a card: { answers, says, hand, presses }.
  function granted(game, id, tools = toolsNow()) {
    const all = { answers: [], says: [], hand: [], presses: [] },
      home = seatOfCard(game, id);
    if (home < 0 || game.cards[id].down) return all;
    for (const { each, from, seat } of speaking(game, tools, "gives"))
      if (touches(game, each, { id, home, from, seat }, tools)) for (const what of Object.keys(all)) if (each.gives[what]) all[what].push(...each.gives[what]);
    return all;
  }
  /* What something makes of a card: { base: [power, toughness] or null, creature: true, false or
   * null }. The last one to come counts, as the time stamps of the rules have it. */
  const turning = new Set();
  function shaped(game, id, tools = toolsNow()) {
    const shape = { base: null, creature: null };
    if (!(game.reads >= 6) || turning.has(id)) return shape;
    const home = seatOfCard(game, id);
    if (home < 0) return shape;
    turning.add(id);
    try {
      for (const name of ["base", "creature"])
        for (const { each, from, seat } of speaking(game, tools, name)) {
          // "Creatures you control have base power..." asks whether it is one, which it is by itself.
          if (!touches(game, each, { id, home, from, seat }, tools)) continue;
          if (name === "base") shape.base = each.base[0] === "mv" ? [0, 1].map(() => String(tools.defOf(game, game.cards[id]).cmc)) : each.base;
          if (each.creature) shape.creature = each.creature !== "no";
        }
      const { rules, power } = tools.faceOf(game, game.cards[id]);
      // One with no size of its own and none given is not known to be anything.
      if (shape.creature && !shape.base && power == null && !game.cards[id].pt) shape.creature = null;
      if (rules?.notCreature && !game.cards[id].down && DEVOTION(game, home, rules.notCreature.devotion, tools) <= rules.notCreature.most) shape.creature = false;
    } finally {
      turning.delete(id);
    }
    return shape;
  }
  // The numbers that a card with a star counts now: [power, toughness], nothing where it has none.
  function stars(game, id, tools) {
    const seat = game.reads >= 5 ? seatOfCard(game, id) : -1,
      card = game.cards[id];
    if (seat < 0 || card.down || sizing.has(id)) return null;
    const each = tools.faceOf(game, card).boosts?.find((one) => one.star);
    if (!each) return null;
    sizing.add(id);
    try {
      return each.star.map((per) => (per ? timesOf(game, { to: "self", per }, { id, seat, from: id }, tools) : null));
    } finally {
      sizing.delete(id);
    }
  }
  function reaches(game, each, { id, home, from, seat }, tools) {
    if ((each.other && from === id) || (each.side && (each.side === "mine") !== (home === seat))) return false;
    // A size is only of creatures; the rest may be of anything that the words name.
    if ((each.pt && !tools.isCreature(game, game.cards[id])) || !some(game, id, each.kinds, tools)) return false;
    if (each.chosen) {
      const asked = game.cards[from].chosen?.[each.chosen];
      // A color is chosen by its letter, as `enters.not` and the rest of the game write it.
      const word = each.chosen === "color" ? Object.keys(COLORS).find((name) => COLORS[name] === asked) : asked;
      if (!word || !are(game, id, [word], tools)) return false;
    }
    if (!fits(game, id, each.where, tools)) return false;
    const word = each.with || each.without;
    return !word || Keywords.on(game, id, tools).has(word) === !!each.with;
  }

  /* ---- Facts of the player and of how cards come in ---- */

  const SPELLWORD = /^(?:Creature|Artifact|Enchantment|Instant|Sorcery|Planeswalker|Land|Legendary|Aura|Equipment|Vehicle|Saga)$/i;
  // "Instant and sorcery", "black creature", "noncreature", "Aura and Equipment": the kind of a
  // spell, in the words of the contract of the abilities.
  function spellsOf(said) {
    if (!said) return {};
    let left = said,
      color = null;
    const without = [];
    left = left.replace(/^(white|blue|black|red|green|colorless)(?: |$)/i, (_, word) => ((color = COLORS[word.toLowerCase()] || "C"), ""));
    left = left.replace(/^non(creature|artifact|enchantment|land|legendary)(?: |$)/i, (_, word) => (without.push(word[0].toUpperCase() + word.slice(1)), ""));
    const types = [];
    for (const each of left ? left.split(/,? and |,? or |, /) : []) {
      const words = each.split(" ").map((word) => (SPELLWORD.test(word) ? word[0].toUpperCase() + word.slice(1).toLowerCase() : /^[A-Z][a-z'-]+$/.test(word) && !ASKS.test(word) ? word : null));
      // A color after "and" is another kind of spell, which the sentence is cut for before.
      if (words.some((word) => !word || PLAIN_COLOR.test(word) || word === "Historic")) return null;
      types.push(words);
    }
    return { ...(types.length && { types }), ...(color && { color }), ...(without.length && { without }) };
  }
  const PLAIN_COLOR = /^(?:white|blue|black|red|green|colorless|multicolored|kicked|modal)$/i;
  function costOf(said) {
    const [, chosen1, head, who, chosen2, rest, sign, n, way] =
      /^(?:(chosen type) )?(.*?)(?: ?\bspells| ?\bSpells)(?: (you cast|your opponents cast))?( of the chosen type)?((?: with mana value \d+ or (?:greater|less))?|(?: from your graveyard)?)(?: (costs?) \{(\d+)\} (less|more) to cast(?: and can't be countered)?)$/.exec(said) || [];
    if (!sign) return null;
    const [, value, dir] = /with mana value (\d+) or (greater|less)/.exec(rest) || [],
      from = /from your graveyard/.test(rest) && "graveyard";
    // "Blue spells and red spells", "Merfolk spells and Wizard spells"
    const parts = head.split(/ spells and /i);
    const kinds = parts.map((part) => spellsOf(part.replace(/^spells$/i, "")));
    if (kinds.some((kind) => !kind)) return null;
    return {
      [way === "less" ? "cheaper" : "dearer"]: kinds.map((kind) => ({
        kind: {
          ...kind,
          ...((chosen1 || chosen2) && { chosen: "type" }),
          ...(value && { mv: { [dir === "greater" ? "least" : "most"]: Number(value) } }),
        },
        n: Number(n),
        ...(from && { from }),
        ...(way === "more" && { who: who === "your opponents cast" ? "opponents" : "each" }),
        ...(way === "less" && !who && { who: "each" }),
      })),
    };
  }
  // What a card asks of others that come in: "Each other Angel you control enters with an
  // additional +1/+1 counter on it.", "Creatures your opponents control enter tapped."
  function comingOf(said, itself) {
    let found = /^(?:Each )?(other )?(.+?) enters? with (?:an|one) additional (\+1\/\+1|-1\/-1) counter on (?:it|them)$/i.exec(said);
    if (found) {
      const subject = subjectOf((found[1] || "") + found[2], itself);
      return subject?.to === "team" ? { ...subject, counters: { [found[3]]: 1 } } : null;
    }
    found = /^(.+?) enters? (tapped|untapped)$/i.exec(said);
    if (!found || itself(found[1])) return null;
    const pair = /^(.+?) and (.+? your opponents control)$/i.exec(found[1]);
    // "Creatures and nonbasic lands your opponents control"
    const said2 = pair ? [pair[1] + " your opponents control", pair[2]] : [found[1]];
    const subjects = said2.map((each) => subjectOf(each.replace(/\bnonbasic /i, "non-basic "), itself));
    if (subjects.some((one) => one?.to !== "team")) return null;
    return subjects.map((subject) => ({ ...subject, [found[2].toLowerCase()]: true }));
  }
  function rulesOf(text, name, type = "") {
    if (!text || /\b(?:Instant|Sorcery)\b/.test(type)) return null;
    const itself = selfOf(name),
      rules = {},
      add = (key, value) => (rules[key] = [...(rules[key] || []), ...[value].flat()]);
    for (const whole of text.replace(/\s*\([^)]*\)/g, "").replace(/"[^"]*"/g, "«»").split("\n")) {
      if (Answers.LATER.test(whole)) break;
      if (/^(?:When|Whenever|At the|As (?!long as)|\{|\[|•|\d|[+−-]\d)/.test(whole)) continue;
      for (const raw of whole.trim().split(name).join("~").replace(NAMED, "").split(/(?<=\.)\s+/)) {
        const said = raw.replace(/\.$/, "");
        let found;
        const is = (how) => (found = new RegExp(`^${how}$`, "i").exec(said));
        if (is("(You have|Players have) no maximum hand size")) rules.noHandLimit = found[1] === "You have" ? true : "each";
        else if (is(`Your maximum hand size is ${N}`)) rules.handLimit = numberOf(found[1].toLowerCase());
        else if (is("(You|Each player) may play (an|two|three) additional lands? on each of (?:your|their) turns"))
          rules[found[1] === "You" ? "lands" : "landsEach"] = numberOf(found[2].toLowerCase());
        else if (is("Lands you control are every basic land type in addition to their other types")) rules.everyLand = true;
        else if (is("Each land is a (Plains|Island|Swamp|Mountain|Forest) in addition to its other land types")) add("landsAre", found[1]);
        else if (is("(?:You )?skip your (untap|upkeep|draw) step")) add("skip", found[1].toLowerCase());
        else if (is("(.+?) (?:doesn't|don't) untap during (?:your|its controller's|their controllers') untap steps?")) {
          const who = found[1];
          if (itself(who)) add("stays", "self");
          else if (/^(?:enchanted|equipped) (?:creature|permanent|artifact|land)$/i.test(who)) add("stays", "host");
          else {
            const subject = subjectOf(who, itself);
            if (subject?.to === "team" && !subject.chosen) add("stays", subject);
          }
        } else if (is("Untap (.+?) during each other player's untap step")) {
          const who = found[1];
          if (itself(who)) add("untapsEach", "self");
          else {
            const all = /^(?:all|each) (.+?) you control$/i.exec(who),
              thing = all && thingOf(all[1]);
            if (thing) add("untapsEach", { to: "team", ...thing, side: "mine" });
          }
        } else if (is("As long as your devotion to (white|blue|black|red|green)(?: and (white|blue|black|red|green))? is less than (five|seven), (.+?) isn't a creature") && itself(found[4]))
          rules.notCreature = { devotion: found.slice(1, 3).filter(Boolean).map((color) => COLORS[color.toLowerCase()]), most: numberOf(found[3].toLowerCase()) - 1 };
        else {
          const cost = costOf(said);
          if (cost) for (const [key, value] of Object.entries(cost)) add(key, value);
          const coming = comingOf(said, itself);
          if (coming) add("others", coming);
        }
      }
    }
    return Object.keys(rules).length ? rules : null;
  }

  // Whether an entry of the rules of a card is about another one.
  function about(game, one, { id, from, home, seat }, tools) {
    if (one === "self") return id === from;
    if (one === "host") return game.cards[from].on === id;
    return reaches(game, one, { id, from, home, seat }, tools);
  }
  // Each rule of one name that the cards on the table have, with the card that has it.
  function* ruling(game, name, tools) {
    for (const [seat, { zones }] of game.seats.entries()) {
      if (seat && game.horde) continue;
      for (const from of zones.battlefield) {
        const card = game.cards[from];
        if (card.down || card.out) continue;
        const rule = tools.faceOf(game, card).rules?.[name];
        if (!rule || tools.attachedTo(game, from).some((on) => !on.down && !on.out && tools.faceOf(game, on).bends?.includes("host"))) continue;
        for (const one of [rule].flat()) yield { one, from, seat };
      }
    }
  }
  // Whether something keeps a card tapped through the untap step of who has it.
  function stays(game, id, tools = toolsNow()) {
    const home = game.reads >= 5 ? seatOfCard(game, id) : -1;
    if (home < 0) return false;
    for (const { one, from, seat } of ruling(game, "stays", tools)) if (about(game, one, { id, from, home, seat }, tools)) return true;
    return false;
  }
  // Whether it untaps in the untap step of the others too: "Untap all permanents you control
  // during each other player's untap step."
  function wakes(game, id, tools = toolsNow()) {
    const home = game.reads >= 6 ? seatOfCard(game, id) : -1;
    if (home < 0) return false;
    for (const { one, from, seat } of ruling(game, "untapsEach", tools)) if (about(game, one, { id, from, home, seat }, tools)) return true;
    return false;
  }
  /* What the others on the table do to a card that is coming in, which is not on it yet:
   * { counters, tapped, untapped }. */
  function arriving(game, id, home, tools = toolsNow()) {
    const found = { counters: {} };
    if (game.reads < 5) return found;
    for (const { one, from, seat } of ruling(game, "others", tools)) {
      if (!reaches(game, one, { id, from, home, seat }, tools)) continue;
      for (const [kind, n] of Object.entries(one.counters || {})) found.counters[kind] = (found.counters[kind] || 0) + n;
      if (one.tapped) found.tapped = true;
      if (one.untapped) found.untapped = true;
    }
    return found;
  }

  // What a face says, or nothing at all, so that most cards stay as small as they were.
  function of(face, card) {
    const name = face.name || card.name,
      type = face.type_line || card.type_line,
      boosts = read(face.oracle_text, name, type),
      rules = rulesOf(face.oracle_text, name, type);
    return { ...(boosts.length && { boosts }), ...(rules && { rules }) };
  }
  return { read, on, of, given, granted, shaped, isOf, isPlain, madeBy, stars, whenTrue, conditionOf, kindsOf, rulesOf, stays, wakes, arriving, are: some };
});
