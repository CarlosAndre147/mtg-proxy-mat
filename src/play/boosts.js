/* What a card gives all the time it is on the table, read from its text: "Equipped creature gets
 * +2/+2.", "As long as you control your commander, other creatures you control have trample.",
 * "Tarmogoyf's power is equal to the number of card types among cards in all graveyards." Nothing
 * of this uses the stack, so nobody is asked.
 *
 *   { to: "host" | "self" | "team", kinds, side, other, with, without, where, chosen, zone,
 *     if, pt: [1, 0], per, words, makes, star, v }
 *
 * `kinds` are lists of words, and one of the lists has to be all true of a card. A sentence with
 * a word that is not known here is not read. `per` is what the size is multiplied by, `if` is a
 * condition that whenTrue() checks, and `v` is the first `reads` of a game that counts it: the
 * games that began before have the entry and go on without it.
 *
 * The facts about the player (no maximum hand size, what does not untap...) are in `rules`. */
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
    return null;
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
      words = [];
    let makes = null;
    for (const part of said.split(/,? and (?=(?:also )?(?:has|have|gets?|can't|can|is|are|loses?|attacks?|blocks?|must|doesn't|assigns?|gains?)\b)|, (?=(?:has|have|gets?|can't|is|are|attacks?)\b)/)) {
      let got;
      const is = (how) => (got = new RegExp(`^(?:also )?${how}$`, "i").exec(part.trim()));
      if (is("gets? ([+-])(\\d+|X)\\/([+-])(\\d+|X)(?:(?: for each |, where X is )(.+))?")) {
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
          else makes ||= manaOf(quotes[i]);
        }
      } else if (is("can't be blocked")) words.push("unblockable");
      else if (is("can't block")) words.push("can't block");
      else if (is("can't attack")) words.push("can't attack");
      else if (is("can't attack or block")) words.push("can't attack", "can't block");
      else if (is("can attack as though (?:it|they) didn't have defender")) words.push("ignores defender");
      else if (/\b(?:if|unless|as long as|while|until|when|instead)\b/i.test(part.replace(/«\d+»/g, "").replace(/ if able$/, ""))) return null;
    }
    if (words.length) found.push({ words });
    if (makes) found.push({ makes });
    return found;
  }
  // "{T}: Add one mana of any color.", as a card gives it to others.
  function manaOf(quote = "") {
    const [, what] = /^\{T\}: Add (one mana of any color|\{[WUBRGC]\}(?:\{[WUBRGC]\})*(?: or \{[WUBRGC]\})?)\.?$/.exec(quote) || [];
    if (!what) return null;
    return what.startsWith("one") ? [..."WUBRG"] : what.split(" or ").map((each) => each.replace(/[{}]/g, ""));
  }
  // One sentence, already without its name, quotes and reminders.
  function sentenceOf(said, itself, quotes) {
    let text = said.replace(/\.$/, ""),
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
    if ((found = /^As long as (.+?), (.+)$/i.exec(text))) [, asked, text] = found;
    else if ((found = /^(.+?),? as long as (.+)$/i.exec(text))) [, text, asked] = found;
    else if (/\b(?:as long as|while|until|unless|if (?!able))\b/i.test(text)) return [];
    if (!text) return [];
    text = text[0].toUpperCase() + text.slice(1);
    // "this card is in your graveyard and you control a Mountain"
    if (asked && (found = /^this card is in your graveyard and (.+)$/i.exec(asked))) [zone, asked] = ["graveyard", found[1]];
    const at = new RegExp(` (?=${VERB} )`).exec(text);
    if (!at) return [];
    let who = text.slice(0, at.index).replace(/ each$/, "");
    const what = text.slice(at.index + 1),
      // "this creature and other Knights you control", "you and creatures you control"
      pair = /^(.+?) and ((?:other )?.+ you control.*)$/.exec(who),
      whos = pair && (itself(pair[1]) || /^you$/i.test(pair[1])) ? [pair[1], pair[2]] : [who],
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
  // "~'s power and toughness are each equal to the number of lands you control."
  function starOf(said, itself) {
    const [, who, which, count, after] =
      /^(.+?)(?:'s|') (power and toughness are each|power is|toughness is) equal to (.+?)( and (?:its|his|her) toughness is equal to that number plus \d+)?\.$/.exec(said) || [];
    if (!who || !itself(who)) return null;
    const per = amountOf(count, itself);
    if (!per) return null;
    return { to: "self", star: [which !== "toughness is" ? per : null, which !== "power is" || after ? per : null] };
  }
  function further(text, name, type) {
    if (!text || /\b(?:Instant|Sorcery|Room)\b/.test(type)) return [];
    const itself = selfOf(name),
      found = [];
    const quotes = [];
    for (const whole of text
      .replace(/\s*\([^)]*\)/g, "")
      .replace(/"([^"]*)"/g, (_, words) => "«" + (quotes.push(words) - 1) + "»")
      .split("\n")) {
      if (Answers.LATER.test(whole)) break;
      if (/^(?:When|Whenever|At the|As (?!long as)|\{|\[|•|\d|[+−-]\d)/.test(whole)) continue;
      for (const sentence of whole.trim().split(name).join("~").replace(NAMED, "").split(/(?<=\.»?)\s+/)) {
        const star = starOf(sentence, itself);
        if (star) found.push(star);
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
      plain = Keywords.read(text);
    const more = further(text, name, type).flatMap((each) => {
      if (seen.has(JSON.stringify(each))) return [];
      if (each.words && !each.if && !each.zone && !each.where && !each.chosen) {
        const had = each.to === "team" ? each.kinds.every((words) => words.length === 1 && /^(?:creature|permanent)$/.test(words[0])) && each.side === "mine" && plain?.team : plain?.[each.to === "self" ? "own" : "host"];
        const words = each.words.filter((word) => !(had || []).includes(word));
        if (!words.length) return [];
        each = { ...each, words };
      }
      return [{ ...each, v: 5 }];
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
  function are(game, id, words, { faceOf, defOf, isCreature }) {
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
      else is = type.split(/[^a-z'-]+/).includes(word.toLowerCase()) || (!!face.every && !card.down && /^[A-Z]/.test(word));
      return is !== not;
    });
  }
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
  // The entries of the cards that speak now, each with the card that says it and whose it is.
  function* speaking(game, tools) {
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
          if (!boosts) continue;
          if (zone === "battlefield" && tools.attachedTo(game, from).some((on) => !on.down && !on.out && tools.faceOf(game, on).bends?.includes("host")))
            continue;
          for (const each of boosts)
            if ((each.zone || "battlefield") === zone && (each.v || 4) <= game.reads) yield { each, from, seat };
        }
      }
    }
  }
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
    return [...new Set(colors)];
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
        } else if (is("As long as your devotion to (white|blue|black|red|green)(?: and (white|blue|black|red|green))? is less than (five|seven), ~ isn't a creature"))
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
  return { read, on, of, given, madeBy, stars, whenTrue, conditionOf, kindsOf, rulesOf, stays, arriving, are: some };
});
