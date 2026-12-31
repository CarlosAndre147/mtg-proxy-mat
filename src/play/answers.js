/* What a card answers by itself to something that happens, read from its text: "When this
 * creature enters, create a Treasure token.", "Whenever another creature dies, you gain 1
 * life." Only whole abilities are read, and one that has a single word that is not known here is
 * left alone: every pattern goes from the first letter to the last. When it answers is read here,
 * and what it does in effects.js.
 *
 *   { when: [{ what, ... }], does: [{ do, ... }], may, turn, if }     `turn` is once each turn
 *
 * `if` is something that has to have happened this turn, of the few that the game keeps (`past`).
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
  const { one, capital, TYPES, HOSTED, LATER, SAYS_NOTHING, itselfOf, lineOf } = Effects;

  /* ---- What happened ---- */

  /* A word before the ability that says nothing of its own ("Landfall — Whenever...", "Keen
   * Senses — When..."). A few of them are a condition, which the card then explains in another
   * place ("Max speed is 4."): a word that is not known and comes again is not read, and neither
   * is a chapter, a choice made before ("• Khans") or a number. */
  const CONDITION = /^(?:Max speed|Solved|To solve|[IVX]+(?:, [IVX]+)*)$/i;
  function opened(line, text) {
    if (SAYS_NOTHING.test(line)) return line.replace(SAYS_NOTHING, "");
    const [all, word] = /^([A-Z][^—«".:{}\d•]{1,60}[!?]?) — (?=When|At )/.exec(line) || [];
    if (!all || CONDITION.test(word) || text.toLowerCase().split(word.toLowerCase()).length > 2) return line;
    return line.slice(all.length);
  }
  // "creature", "nontoken artifact creature", "Elf or Warrior", "creature token": the words that
  // have to be in a line of types, or nothing when it asks for more than that.
  function kindOf(said) {
    let left = said,
      token = null;
    const without = [];
    left = left.replace(/^nontoken /, () => ((token = false), ""));
    left = left.replace(/ tokens?$|^tokens?$/, () => ((token = true), ""));
    left = left.replace(/^non-?(land|creature|artifact|enchantment|basic|legendary|[A-Z][a-z]+) /, (_, word) => (without.push(capital(word)), ""));
    const types = [];
    for (const each of left.split(/,? or |, /)) {
      if (!each && token) continue;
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
    if (happens === "you gain life") return [{ what: "life" }];
    if (happens === "you attack") return [{ what: "attacks", you: true }];
    // "this creature enters or attacks"
    const own = /^(.+?) (enters|dies|attacks|leaves the battlefield|is put into a graveyard from the battlefield)(?: the battlefield)?(?: or (enters|dies|attacks|blocks|leaves the battlefield|is put into a graveyard from the battlefield))?$/.exec(happens);
    const host = own && HOSTED.test(own[1]);
    if (own && (host || itself(own[1])))
      return [own[2], own[3]]
        .filter((verb) => verb && verb !== "blocks")
        .map((verb) => ({ what: verbOf(verb), ...(host ? { host: true } : { self: true }) }));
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

  /* All the moments of an ability: "When ~ enters and whenever you gain life". One that is not
   * known only leaves less to tell, and `whole` says whether there was none of those. */
  function momentsOf(head, itself) {
    const all = head.split(/ (?:and|or) (?=when(?:ever)? |at the beginning of )/).map((each) => whenOf(capital(each), itself)),
      known = all.filter(Boolean).flat();
    return known.length ? { when: known, whole: all.every(Boolean) } : null;
  }

  const IFS = [
    ["left", /^if a permanent (?:you controlled left the battlefield|left the battlefield under your control) this turn, /],
    ["died", /^if a creature died this turn, /],
    ["gained", /^if you gained life this turn, /],
  ];

  /* ---- The whole card ---- */

  const MEASURED = /\b(?:gains? life|loses? life|deals? (?:combat |noncombat )?damage|dealt (?:combat |noncombat )?damage|one or more)\b/;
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
    const itself = itselfOf(name);
    for (const whole of text.replace(/\s*\([^)]*\)/g, "").split("\n")) {
      if (LATER.test(whole)) break;
      const quotes = [],
        line = lineOf(whole, name, quotes),
        [, head, rest] = /^((?:When|Whenever|At the beginning) [^,]+), (.+)$/.exec(opened(line, text)) || [],
        moments = head && momentsOf(head, itself),
        when = moments?.when,
        // "It" is the card when nothing else was named.
        own = moments?.whole && when.every((each) => each.self || !/^(?:enters|dies|leaves|attacks)$/.test(each.what)),
        [asked, how] = (when && IFS.find(([, how]) => how.test(rest))) || [],
        // What the card had when it left is not here to be counted.
        left = !!when?.some(({ what, self }) => self && /^(?:dies|leaves)$/.test(what)),
        // "That much life", where the moment has a number of its own.
        that = MEASURED.test(head),
        does = when && Effects.read(how ? rest.replace(how, "") : rest, { itself, quotes, own, left, that });
      if (!when) continue;
      const words = whole.trim(),
        toHand = (moments) => moments.length && hand.push({ when: moments, ...(/\bonly once each turn\.$/.test(words) && { turn: true }), says: words });
      if (!does) {
        toHand(when);
        continue;
      }
      const kept = when.filter(({ what, self }) => !Effects.isLate(what, self, does.does));
      if (kept.length) {
        found.push({ when: kept, ...does, ...(asked && { if: asked }) });
        says.push(words);
      }
      toHand(when.filter((each) => !kept.includes(each)));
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
  return { read, split, bends, of, one, LATER };
});
