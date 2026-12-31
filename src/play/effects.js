/* What an ability or a spell does, read from its words into a list of things that offers.js knows
 * how to do: "Destroy target artifact.", "draw a card for each Elf you control". All of it is
 * read or nothing is. Every pattern goes from the first letter to the last, and a word that is
 * not known here leaves the whole of it to the person.
 *
 *   does: [{ do, n, on, who, ... }]
 *
 * `n` is a number or what has to be counted: { x }, { that }, { count, side, zone }, { of, on },
 * { most | sum, count, side }, each of them with `times`, `half` and `plus`.
 *
 * `on` says which cards: "self", "host", "each" and "others" (the creatures of the person),
 * { all }, { target } for what is pointed at, { choose } for a choice without target,
 * { same: i } for what the i-th of the list was about, and { came: "card" | "cards" | "player" } for
 * what set the ability off, which offers.js changes for its ids. `by` is who deals the damage when
 * it is not the card itself.
 *
 * `who` is who does it when it is not the person: "opponents", "each", or { same: i } for the
 * one who has that card. `must` marks what the rest hangs from: "If you do, ...".
 *
 *   spellOf    an instant or a sorcery, whole
 *   pressesOf  the abilities with a cost before a colon, and the ones that a keyword stands for
 *   castsOf    the other places it can be cast from, as flashback and escape
 *
 * A cost is { tap, untap, mana, life, energy, sacrifice, discard, exile, tapOther, untapOther, crew, bounce,
 * counters, put, mill, exileTop, detach, loyalty, blight, shown }. An ability may ask for something before it is
 * pressed: `if` is a condition (conditions.js), `once` is each turn, `ever` is once at all,
 * `only` are the words of a limit that nobody checks here, and `less` is what takes from its mana.
 * What was paid with is told by { paid: "sacrifice" }, until the price is in the same list
 * (`joined`). costs.js puts all of it together for a game. */
(function (root, factory) {
  // What reads conditions asks this file too, so it is only looked for when it is needed.
  const node = typeof module === "object" && module.exports;
  const api = factory(() => (node ? require("./answers.js") : root.PlayAnswers));
  if (node) module.exports = api;
  else root.PlayEffects = api;
})(globalThis, function (answersNow) {
  "use strict";
  const NUMBERS = ["", "a", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"],
    MANY = "(an?|one|two|three|four|five|six|seven|eight|nine|ten|\\d+)",
    // The same, or a number that the text does not print.
    MUCH = "(an?|one|two|three|four|five|six|seven|eight|nine|ten|\\d+|X|(?:twice )?that (?:many|much))";
  const countOf = (word) =>
    /^\d+$/.test(word) ? Number(word) : NUMBERS.indexOf(word === "an" || word === "one" ? "a" : word);
  const TYPES = ["Creature", "Artifact", "Enchantment", "Land", "Planeswalker", "Battle"],
    COLORS = { white: "W", blue: "U", black: "B", red: "R", green: "G" },
    capital = (word) => word[0].toUpperCase() + word.slice(1),
    lower = (text) => text[0].toLowerCase() + text.slice(1),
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
  // The ones that can be given for the turn and that the table knows what to do with (keywords.js).
  const GIVEN =
    "(?:flying|haste|trample|vigilance|lifelink|deathtouch|menace|reach|defender|first strike|double strike|hexproof|" +
    "indestructible|shroud|infect|wither|fear|intimidate|shadow|skulk|horsemanship)";
  const HOSTED = /^(?:enchanted|equipped) (?:creature|permanent|artifact|land|planeswalker)$/;
  // Whether some words are the name of the card, or "this creature".
  const itselfOf = (name) => (words) =>
    words === "~" ||
    (/^this [A-Za-z]+$/.test(words) && !/^this (?:spell|card|turn|ability|door)$/.test(words)) ||
    (/^[A-Z]/.test(words) && !/^(?:The|A|An)$/.test(words) && (name.startsWith(words + " ") || name.startsWith(words + ",")));

  /* ---- Which cards ---- */

  const WITH = /^(.+?) (with|without) (flying|reach|defender|haste|first strike|double strike|deathtouch|lifelink|menace|trample|vigilance|indestructible|infect|shadow)$/,
    SIZED = /^(.+?) with (power|toughness|mana value) (\d+|X)( or less| or greater)?$/,
    WORN = /^(.+?) with an? (\S+) counter on (?:it|them)$/,
    SIDES = [
      [/ you control$/, "mine"],
      [/ (?:an opponent controls|your opponents control|you don't control)$/, "theirs"],
    ],
    PLACES = [
      [/ (?:from|in) your graveyard$/, "graveyard", "mine"],
      [/ (?:from|in) (?:a graveyard|graveyards|any graveyard|all graveyards)$/, "graveyard", "any"],
      [/ (?:from|in) (?:an opponent's graveyard|your opponents' graveyards)$/, "graveyard", "theirs"],
      [/ (?:from|in) your hand$/, "hand", "mine"],
    ],
    BASICS = /^(?:Plains|Island|Swamp|Mountain|Forest)$/,
    COLOR = "(?:white|blue|black|red|green)";
  /* A description of cards: "nonland permanent an opponent controls", "creature card with mana
   * value 3 or less from your graveyard". Returns { kind, side, zone, other }, and `side` is
   * missing when nobody was named. `x` is what X is worth there. "Artifacts and creatures" are both
   * kinds only where it is about all of them: one of each is another thing to ask. */
  function thingOf(said, x, isAll = false) {
    const kind = {},
      found = { kind };
    let left = said,
      cut;
    const take = (how) => (cut = how.exec(left)) && ((left = left.slice(0, cut.index)), true),
      keep = (how) => (cut = how.exec(left)) && ((left = cut[1]), true);
    if (take(/ other than ~$/)) found.other = true;
    for (let again = true; again; ) {
      again = false;
      for (const [how, zone, side] of PLACES) if (!found.zone && !found.side && take(how)) (Object.assign(found, { zone, side }), (again = true));
      for (const [how, side] of SIDES) if (!found.zone && !found.side && take(how)) ((found.side = side), (again = true));
      if (!found.side && take(/ on the battlefield$/)) ((found.side = "any"), (again = true));
      if (keep(WITH)) {
        const list = cut[2] === "with" ? "has" : "lacks";
        kind[list] = [...(kind[list] || []), cut[3]];
        again = true;
      } else if (keep(SIZED)) {
        const what = cut[2] === "mana value" ? "mv" : cut[2],
          n = cut[3] === "X" ? x : Number(cut[3]);
        if (n == null || kind[what]) return null;
        kind[what] = { ...(cut[4] !== " or less" && { least: n }), ...(cut[4] !== " or greater" && { most: n }) };
        again = true;
      } else if (keep(WORN)) ((kind.counter = cut[2]), (again = true));
    }
    const cards = / cards?$|^cards?$/.test(left);
    if (cards !== ["graveyard", "hand"].includes(found.zone || "") && !(cards && !found.zone && !found.side)) return null;
    // "a blue card": the word may be the last one there is.
    if (cards) ((left = left.replace(/ ?cards?$/, "").replace(/(.)$/, "$1 ")), (found.card = true));
    const without = [];
    let narrow = false; // a word that would be of the first of several kinds, or of all of them
    for (;;) {
      if ((cut = /^commanders?$/.exec(left))) kind.commander = true;
      else if ((cut = /^other /.exec(left))) found.other = true;
      else if ((cut = /^nontoken,? /.exec(left))) kind.token = false;
      else if ((cut = new RegExp(`^non(${COLOR}),? `).exec(left))) kind.notColor = [...(kind.notColor || []), COLORS[cut[1]]];
      else if ((cut = /^non-?(land|creature|artifact|enchantment|planeswalker|basic|legendary|snow|[A-Z][a-z]+),? /.exec(left))) without.push(capital(cut[1]));
      else if ((cut = /^(un)?tapped /.exec(left))) kind.tapped = !cut[1];
      else if ((cut = /^attacking or blocking /.exec(left))) kind.attacking = kind.blocking = true;
      else if ((cut = /^(attacking|blocking) /.exec(left))) kind[cut[1]] = true;
      else if ((cut = new RegExp(`^(${COLOR}) or (${COLOR}) `).exec(left))) kind.color = [COLORS[cut[1]], COLORS[cut[2]]];
      else if ((cut = new RegExp(`^(${COLOR}) `).exec(left))) kind.color = [COLORS[cut[1]]];
      else if ((cut = /^colorless /.exec(left))) kind.color = [];
      else break;
      if (!/^other/.test(cut[0])) narrow = true;
      left = left.slice(cut[0].length);
    }
    left = left.trim();
    if (/^tokens?$| tokens?$/.test(left)) {
      if (kind.token != null) return null;
      ((kind.token = true), (left = left.replace(/ ?tokens?$/, "")), (narrow = true));
    }
    if (without.length) kind.without = without;
    if (!left) return cards || kind.token || kind.commander ? found : null;
    if (!isAll && / and /.test(left)) return null;
    const lists = [];
    for (const each of left.split(/,? (?:and\/or|and|or) |, /)) {
      const words = [];
      for (const word of each.replace(/^an? /, "").split(" ")) {
        const plain = one(word);
        if (/^permanents?$/.test(word)) {
          // Among cards that are not on the table there are some that are no permanents.
          if (cards) kind.without = [...(kind.without || []), "Instant", "Sorcery"];
          else if (left.includes(" or ") || left.includes(" and ")) return null;
        } else if (/^[a-z]/.test(word) && (TYPES.includes(capital(plain)) || (cards && /^(?:instant|sorcery|kindred)$/.test(plain)))) words.push(capital(plain));
        else if (/^(?:legendary|basic|snow)$/.test(word)) words.push(capital(word));
        else if (/^[A-Z][a-z'-]+$/.test(word)) words.push(plain);
        else return null;
      }
      lists.push(words);
    }
    if (lists.length > 1) {
      if (narrow || lists.some((words) => !words.length)) return null;
      const [first, ...rest] = lists,
        super_ = first.find((word) => /^(?:Basic|Legendary|Snow)$/.test(word));
      // "a basic Forest or Plains card": both of them are basic.
      if (super_ === "Basic" && rest.every((words) => words.length === 1 && BASICS.test(words[0]))) rest.forEach((words) => words.unshift("Basic"));
      else if (super_ && !rest.every((words) => words.includes(super_))) return null;
      // "Artifact, enchantment, or creature with flying": only the last of them has to fly.
      if (kind.lacks || kind.power || kind.toughness || kind.counter) return null;
      if (kind.has) {
        const last = lists.at(-1);
        if (last.join() !== "Creature") return null;
        last.push(...kind.has);
        delete kind.has;
      }
    }
    if (lists.some((words) => words.length)) kind.types = lists;
    return found;
  }

  // "noncreature spell", "instant or sorcery spell you control", "spell with mana value 2 or less":
  // the ones that wait on the stack.
  function waitingOf(said, x) {
    const [all, before = "", sized = "", whose = ""] = /^(?:(.+) )?spells?( with mana value .+?)?( you control| you don't control| an opponent controls)?$/.exec(said) || [],
      side = !whose ? "any" : whose === " you control" ? "mine" : "theirs",
      thing = all && thingOf((before && before + " ") + "card" + sized, x);
    return thing && !thing.zone && !thing.side && !thing.other ? { kind: thing.kind, side, zone: "stack" } : null;
  }

  // The things an item can be said to be about later, as "it" or "those creatures".
  const HOLDS = /^(?:counter|destroy|exileIt|bounce|raise|recall|damage|pump|give|tap|untap|count|send|search|sacrifice|attach|create)$/,
    SINGLE = /^(?:it|he|she|him|her|that (?:creature|permanent|artifact|enchantment|land|planeswalker|card|token|Equipment|Aura|Vehicle|spell)|the token|the creature)$/,
    SEVERAL = /^(?:they|them|those (?:creatures|permanents|artifacts|lands|cards|tokens)|the tokens|each of (?:them|those creatures))$/;
  // Whether an item is about one card only.
  function isAlone(prior, i) {
    const { do: what, on, n } = prior[i];
    if (what === "create" || what === "search") return n === 1;
    if (on?.same != null) return isAlone(prior, on.same);
    if (on?.came) return on.came === "card";
    return on === "self" || on === "host" || on?.n === 1;
  }
  const NO_CREATURE = /^(?:Land|Artifact|Enchantment|Planeswalker|Forest|Island|Swamp|Mountain|Plains)$/,
    isNoCreature = (types) => !!types?.every((words) => !words.includes("Creature") && words.some((word) => NO_CREATURE.test(word)));
  /* The last thing that was named before, as an index in the list, or "self" and "host". Nothing
   * when the words do not agree with it, or when what came before has no card of its own. */
  function backTo(words, { prior, own, came }) {
    const single = SINGLE.test(words);
    if (came === "spell") return words === "that spell" ? { came: "card" } : null;
    // Of the two that met in a block, only "that creature" says which one it is.
    if (came === "that") return !prior.length && /^that (?:creature|permanent)$/.test(words) ? { came: "card" } : null;
    if (came === "one" && /^that [A-Z][a-z]+$/.test(words) && !single) return { came: "card" };
    if (!single && !SEVERAL.test(words)) return null;
    for (let i = prior.length - 1; i >= 0; i--) {
      const { do: what, on, who } = prior[i];
      if (/^(?:draw|gain|lose|drain|treat|burn|hurt|look|player|shuffle|helper|mana)$/.test(what)) continue;
      if (what === "damage" && (who || isPlayer(on))) continue;
      // "You may sacrifice a Forest. If you do, that creature..." is the one that set it off.
      if (came && /creature/.test(words) && isNoCreature((on?.choose || on?.target)?.types)) continue;
      if (!HOLDS.test(what) || who) return null;
      if (isAlone(prior, i) !== single || (what === "send" && !on)) return null;
      return on === "self" || on === "host" || on?.same != null || on?.came ? on : { same: i };
    }
    // What set it off, when the text named nothing else since.
    if (came && single === (came === "one")) return { came: single ? "card" : "cards" };
    return own && /^(?:it|he|she|him|her|they|them)$/.test(words) ? "self" : null;
  }
  const isPlayer = (on) => (typeof on?.target === "string" && on.target !== "any") || on?.came === "player",
    // Whether an item points at a player, to be "that player" later.
    points = ({ on, who }) => isPlayer(on) || isPlayer(who);

  /* Which cards some words are about, as `on` has them. `choose` allows a choice without target,
   * and `plural` the ones that are all of them with no word that says it: "creatures you control
   * get +1/+1". */
  function aimOf(said, about, { choose = false, plural = false } = {}) {
    const words = said.replace(/^each of (?=up to |two |three |X )/, "");
    if (about.itself(words) || (about.own && words === "this card")) return about.gone ? null : "self";
    if (HOSTED.test(words)) return about.spell ? null : "host";
    const back = backTo(words, about);
    if (back) return back === "self" && about.gone ? null : back;
    let found = new RegExp(`^(?:(up to )?${MUCH} |(any number of ))?(other |another )?target (.+)$`).exec(words);
    if (found) {
      const [, upTo, many, any, other, what] = found,
        thing = waitingOf(what, about.x) || thingOf(what, about.x),
        n = any ? 99 : many ? numberOf(many, about) : 1;
      // Other than the last one, which is not kept.
      if (!thing || !n || (other && about.spell) || thing.other || (thing.card && !thing.zone)) return null;
      return { target: thing.kind, side: thing.side || "any", ...(thing.zone && { zone: thing.zone }), n, ...((upTo || any) && { upTo: true }), ...(other && { other: true }) };
    }
    found = /^(?:(all|each) )?(.+)$/.exec(words);
    const [, all, what] = found;
    if (all || (plural && /s\b/.test(what) && !/^an? /.test(what))) {
      const thing = thingOf(what.replace(/^the /, ""), about.x, true);
      if (thing && !thing.kind.attacking && !thing.kind.blocking && !(thing.card && !thing.zone)) {
        const { kind, side = "any", zone, other } = thing;
        if (other && about.spell) return null;
        if (side === "mine" && !zone && JSON.stringify(kind) === '{"types":[["Creature"]]}') return other ? "others" : "each";
        return { all: kind, side, ...(zone && { zone }), ...(other && { other }) };
      }
    }
    if (!choose) return null;
    found = new RegExp(`^(?:(up to )?${MUCH} |(another) )(.+)$`).exec(words);
    if (!found) return null;
    const thing = thingOf(found[4], about.x),
      n = found[3] ? 1 : numberOf(found[2], about),
      other = !!(found[3] || thing?.other);
    if (!thing || !n || (other && about.spell) || thing.side === "theirs" || (thing.card && !thing.zone)) return null;
    if (thing.side !== "mine" && choose !== "any") return null;
    return { choose: thing.kind, side: thing.side || "any", ...(thing.zone && { zone: thing.zone }), n, ...(found[1] && { upTo: true }), ...(other && { other: true }) };
  }

  /* ---- How many ---- */

  /* "Target creature gets +X/+X, where X is its power": after somebody else was named in the same
   * breath, "it" is not known to be the card, and `dim` says so. */
  const beside = (on, about) => (on === "self" ? about : { ...about, dim: true });

  // "two", "X", "that many".
  function numberOf(word, { x, that }) {
    if (word === "X") return x ?? null;
    const [, twice] = /^(twice )?that (?:many|much)$/.exec(word) || [];
    if (/that/.test(word)) return that ? { that: true, ...(twice && { times: 2 }) } : null;
    return countOf(word) || null;
  }
  // "creature you control", "cards in your hand", "+1/+1 counters on it": what there is to count.
  function countable(said, about) {
    const [, kind, where] = /^(\S+(?: strike)?) counters? on (.+)$/.exec(said) || [];
    if (kind) {
      const on = !(about.dim && where === "it") && aimOf(where, about);
      return on && isOne(on, about) && !(about.left && !about.sized) ? { of: "counters", on, kind } : null;
    }
    const thing = thingOf(said, about.x, true);
    if (!thing?.side || thing.kind.attacking || thing.kind.blocking || (thing.other && about.spell)) return null;
    return { count: thing.kind, side: thing.side, ...(thing.zone && { zone: thing.zone }), ...(thing.other && { other: true }) };
  }
  const isOne = (on, { prior }) => on === "self" || on === "host" || on.came === "card" || (on.same != null && isAlone(prior, on.same));
  const MEASURES = { power: "power", toughness: "toughness", "mana value": "mv" };
  // What comes after "equal to" and "where X is".
  function measureOf(said, about) {
    let found;
    const is = (how) => (found = how.exec(said)),
      more = (inner, add) => {
        const n = measureOf(inner, about);
        return n && typeof n === "object" && !n.plus && !n.half ? { ...n, ...add(n) } : null;
      };
    // What the price of it took: "the sacrificed creature's power".
    if (is(/^the (sacrificed|discarded|exiled|returned|tapped) (?:creature|permanent|artifact|enchantment|land|card)'s (power|toughness|mana value)$/)) {
      const what = { sacrificed: "sacrifice", discarded: "discard", exiled: "exile", returned: "bounce", tapped: "tapOther" }[found[1]],
        on = about.paid?.[what];
      return on && (on === "self" || on.n === 1) ? { of: MEASURES[found[2]], on: { paid: what } } : null;
    }
    if (is(/^twice (.+)$/)) return more(found[1], (n) => ({ times: 2 * (n.times || 1) }));
    if (is(new RegExp(`^${MANY} plus (.+)$`))) return more(found[2], () => ({ plus: countOf(found[1]) }));
    if (is(new RegExp(`^(.+) plus ${MANY}$`))) return more(found[1], () => ({ plus: countOf(found[2]) }));
    if (is(/^half (.+), rounded (up|down)$/)) return more(found[1], () => ({ half: found[2] }));
    if (is(/^that (?:much|many)$/)) return about.that ? { that: true } : null;
    if (is(/^the number of (.+)$/)) return countable(found[1], about);
    if (is(/^(its|.+?'s?) (power|toughness|mana value)$/)) {
      const whose = found[1] === "its" ? "it" : found[1].replace(/'s?$/, ""),
        on = !(about.dim && whose === "it") && aimOf(whose, about);
      // What it had when it left is not known any more.
      if (!on || !isOne(on, about) || (on === "self" && about.left && !about.sized && found[2] !== "mana value")) return null;
      return { of: MEASURES[found[2]], on };
    }
    if (is(/^the (greatest|highest|total) (power|toughness|mana value) (?:among|of) (.+)$/)) {
      const thing = thingOf(found[3].replace(/^other /, ""), about.x, true);
      if (!thing?.side || thing.kind.attacking || /^other /.test(found[3])) return null;
      return { [found[1] === "total" ? "sum" : "most"]: MEASURES[found[2]], count: thing.kind, side: thing.side, ...(thing.zone && { zone: thing.zone }) };
    }
    return null;
  }
  // `n` of them for each of something.
  function forEach(n, said, about) {
    const each = countable(said, about);
    if (!each || typeof n !== "number") return null;
    return n === 1 ? each : { ...each, times: n };
  }
  const quantity = (word, each, about) => (each ? forEach(numberOf(word, about), each, about) : numberOf(word, about));

  /* ---- Who does it ---- */

  const WHO = "you|each player|each opponent|your opponents|each other player|target player|target opponent|that player|its controller|its owner|that (?:creature|permanent|artifact|enchantment|land|planeswalker)'s (?:controller|owner)",
    DOES = "draw|mill|discard|sacrifice|gain|lose|create|get";
  // { } for the person, { who } or { on } for the others, and nothing when it is not known who.
  function playerOf(words, about) {
    if (words === "you") return {};
    if (/^(?:each opponent|your opponents|each other player)$/.test(words)) return { who: "opponents" };
    if (words === "each player") return { who: "each" };
    if (/^target (?:player|opponent)$/.test(words)) return { on: { target: words.slice(7), n: 1 } };
    if (words === "that player") {
      const i = about.prior.findLastIndex(points);
      return i >= 0 ? { on: { same: i } } : about.player ? { on: { came: "player" } } : null;
    }
    const [, whose, part] = /^(?:its|(that \w+)'s) (controller|owner)$/.exec(words) || [];
    if (!part) return null;
    const back = backTo(whose || "it", about);
    return back?.same != null ? { who: { same: back.same } } : back?.came === "card" ? { who: { came: "card" } } : null;
  }
  // The person or another one, and the rest of the sentence as if it were an order.
  function actorOf(said, about) {
    const [all, who, verb] = new RegExp(`^(${WHO}) (?:(?:each )?(${DOES})s?) `).exec(said) || [];
    if (all) {
      const player = playerOf(who, about);
      return player && { player, rest: verb + said.slice(all.length - 1) };
    }
    // "Each player discards their hand, then draws seven cards."
    const [again, same] = new RegExp(`^(${DOES})s `).exec(said) || [];
    if (!again) return { player: {}, rest: said };
    const last = about.prior.length - 1,
      { who: whose, on } = about.prior[last] || {};
    const { do: what } = about.prior[last] || {};
    if (isPlayer(whose)) return { player: { on: { same: last } }, rest: same + said.slice(again.length - 1) };
    if (whose || /^(?:drain|treat)$/.test(what)) return { player: { who: whose || "opponents" }, rest: same + said.slice(again.length - 1) };
    if (isPlayer(on)) return { player: { on: { same: last } }, rest: same + said.slice(again.length - 1) };
    if (on?.same != null && points(about.prior[on.same])) return { player: { on }, rest: same + said.slice(again.length - 1) };
    return null;
  }

  /* ---- One thing it does ---- */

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
  function createOf(said, about, player) {
    const { quotes } = about;
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`).exec(said));
    const made = (n, tapped, what) => {
      const token = n && tokenOf(what, quotes);
      return token && { do: "create", n, token, ...(tapped && { tapped: true }), ...player };
    };
    // "create Boo, a legendary 1/1 red Hamster creature token with trample and haste"
    if (is("create ([A-Z][^«,]*(?:, [A-Z][^«,]*)?), a (legendary .+)")) {
      const token = tokenOf(found[2], quotes);
      return token && !/ named /.test(found[2]) && { do: "create", n: 1, token: { ...token, name: found[1] }, ...player };
    }
    if (is("create a number of (tapped )?(.+) equal to (.+)")) return made(measureOf(found[3], about), found[1], found[2]);
    if (is(`create ${MUCH} (tapped )?(.+?) for each (.+)`)) return made(quantity(found[1], found[4], about), found[2], found[3]);
    if (is(`create ${MUCH} (tapped )?(.+)`)) {
      const whole = made(numberOf(found[1], about), found[2], found[3]);
      if (whole) return whole;
      // "create a Food token and a Treasure token"
      const parts = said.slice("create ".length).split(/(?<=tokens?),? and (?=an? |one |two |three )|(?<=tokens?), (?=an? |one |two |three )/);
      const all = parts.length > 1 && parts.map((part) => createOf("create " + part, about, player));
      return all && all.every(Boolean) ? all.flat() : null;
    }
    return null;
  }
  // Life, cards of the library and of the hand, tokens, counters of the player: what anybody can
  // be told to do.
  function playerDoes(whole, about) {
    const actor = actorOf(whole, about);
    if (!actor) return null;
    const { player, rest: said } = actor,
      isYou = !player.who && !player.on;
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`).exec(said)),
      item = (what, n, more) => n && { do: what, n, ...more, ...player };
    if (is(`(draw|mill) ${MUCH} (?:additional )?cards?(?: for each (.+))?`)) return item(found[1], quantity(found[2], found[3], about));
    if (is("(draw|mill) cards equal to (.+)")) return item(found[1], measureOf(found[2], about));
    if (is(`(gain|lose) ${MUCH} life(?: for each (.+))?`) || is("(gain|lose) life equal to ()(.+)")) {
      const n = found[2] ? quantity(found[2], found[3], about) : measureOf(found[3], about);
      if (!n) return null;
      if (player.who === "opponents") return { do: found[1] === "lose" ? "drain" : "treat", n };
      return item(found[1], n);
    }
    if (isYou && is("get ((?:\\{E\\})+)")) return { do: "player", kind: "energy", n: found[1].length / 3 };
    if (isYou && is(`get ${MANY} experience counters?`)) return { do: "player", kind: "experience", n: countOf(found[1]) };
    if (is("discard (?:your|their) hand")) return { do: "discard", how: "all", ...player };
    if (is(`discard ${MUCH} cards?( at random)?`)) return item("discard", numberOf(found[1], about), { how: found[2] ? "random" : "choose" });
    if (is("sacrifice (.+?)(?: of their choice)?")) {
      const [, many, what] = new RegExp(`^(?:${MUCH}|another) (.+)$`).exec(found[1]) || [];
      if (what) {
        const thing = thingOf(what, about.x),
          n = many ? numberOf(many, about) : 1,
          other = !many || thing?.other;
        if (!thing || thing.zone || thing.card || !n || (thing.side && thing.side !== "mine") || (other && (about.spell || !isYou))) return null;
        // `on` has what is chosen here, so a player who is pointed at is in `who`.
        return { do: "sacrifice", on: { choose: thing.kind, side: "mine", n, ...(other && { other: true }) }, ...(player.on ? { who: player.on } : player) };
      }
      const on = isYou && aimOf(found[1], about);
      return on && (on === "self" || on.same != null) ? { do: "sacrifice", on } : null;
    }
    if (/^create /.test(said)) return player.on || player.who === "opponents" ? null : createOf(said, about, player);
    return null;
  }
  // "deals 3 damage to any target", "2 damage to each creature and each player".
  function damageOf(said, about) {
    const [, who, rest] = /^(.+?) deals? (.+)$/.exec(said) || [];
    if (!who) return null;
    const back = /^(?:it|he|she)$/.test(who) && (about.prior.length ? backTo(who, about) : about.own && "self");
    // "It deals damage equal to its power", of the creature that set it off.
    if (!about.own && !about.itself(who) && (/^(?:it|he|she)$/.test(who) || SINGLE.test(who)) && !about.prior.length && backTo(who, about)?.came === "card") {
      const all = damageOf("~ deals " + rest, { ...about, itself: (words) => words === "~", byIt: true });
      return all && [all].flat().map((each) => ({ ...each, by: { came: "card" } }));
    }
    // After the name of the card "its power" is of the card, whatever else set it off.
    if (about.itself(who) && about.came && !about.byIt && /\bequal to its\b/.test(rest)) return null;
    if (!(about.itself(who) || back === "self" || (about.gone && about.own && who === "it" && !about.prior.length))) return null;
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`).exec(rest));
    if (is(`${MUCH} damage to (.+)`)) return hitOf(numberOf(found[1], about), found[2], about);
    if (is("damage equal to (.+?) to (.+)")) return hitOf(measureOf(found[1], about), found[2], about);
    if (is("damage to (.+?) equal to (.+)")) return hitOf(measureOf(found[2], beside(found[1] === "you" && "self", about)), found[1], about);
    return null;
  }
  function hitOf(n, said, about) {
    if (!n) return null;
    if (said === "you") return { do: "hurt", n };
    if (/^(?:each opponent|each of your opponents)$/.test(said)) return { do: "burn", n };
    if (said === "each player") return { do: "damage", n, who: "each" };
    let found = new RegExp(`^(?:any (other )?target|each of (up to )?${MUCH} targets)$`).exec(said);
    if (found) {
      const [, other, upTo, many] = found,
        count = many ? numberOf(many, about) : 1;
      if (!count || (other && about.spell)) return null;
      return { do: "damage", n, on: { target: "any", n: count, ...(upTo && { upTo: true }), ...(other && { other: true }) } };
    }
    found = /^target (player|opponent)( or planeswalker)?$/.exec(said);
    if (found) return { do: "damage", n, on: { target: found[1], n: 1, ...(found[2] && { walkers: true }) } };
    if (/^that player(?: or planeswalker)?$|^(?:its|that \w+'s) (?:controller|owner)$/.test(said)) {
      const player = playerOf(said.replace(/ or planeswalker$/, ""), about);
      return player && { do: "damage", n, ...player };
    }
    const on = aimOf(said, about);
    if (on) return { do: "damage", n, on };
    // Several of them, or another number for another one.
    for (const { index, 0: cut } of said.matchAll(/ and /g)) {
      const first = hitOf(n, said.slice(0, index), about),
        after = said.slice(index + cut.length),
        [, more, to] = new RegExp(`^${MUCH} damage to (.+)$`).exec(after) || [],
        next = first && { ...about, prior: [...about.prior, first] },
        rest = first && (more ? hitOf(numberOf(more, next), to, next) : hitOf(n, after, next));
      if (rest) return [first, rest].flat();
    }
    return null;
  }
  // "gets +2/+2 and gains trample until end of turn"
  function growsOf(whole, about) {
    let turn = about.turn;
    const said = whole.replace(/ until end of turn/, () => ((turn = true), "")),
      [, whom, does] = /^(.+?) (?:each )?((?:gets?|gains?|has|have) .+)$/.exec(said) || [],
      // "gain trample and get +X/+X"
      rest = does?.replace(/^(gains? .+?),? and (gets? [+-].+)$/, "$2 and $1");
    if (!turn || !whom || / until /.test(said)) return null;
    const on = aimOf(whom, about, { plural: true });
    if (!on || on.zone || on.choose) return null;
    const [, plus, power, more, tough, each, gives] =
        /^gets? ([+-])(\d+|X)\/([+-])(\d+|X)(?: for each (.+?))?(?:,? and (?:gains?|has|have) (.+))?$/.exec(rest) || [],
      words = gives || /^(?:gains?|has|have) (.+)$/.exec(rest)?.[1],
      found = [];
    if (power) {
      const size = (sign, n) => {
        const by = sign === "-" ? -1 : 1;
        if (n === "X") return about.x && !each ? scaled(about.x, by) : null;
        if (n === "0") return 0;
        return each ? forEach(by * Number(n), each, beside(on, about)) : by * Number(n);
      };
      const item = { do: "pump", power: size(plus, power), toughness: size(more, tough), on };
      if (item.power == null || item.toughness == null || (!item.power && !item.toughness)) return null;
      found.push(item);
    } else if (/^get/.test(rest)) return null;
    if (words) {
      if (!new RegExp(`^${GIVEN}(?:(?:, and |, | and )${GIVEN})*$`).test(words)) return null;
      const same = found.length && typeof on === "object" && on.same == null;
      found.push({ do: "give", words: words.split(/, and |, | and /), on: same ? { same: about.prior.length } : on });
    }
    return found.length ? found : null;
  }
  const scaled = (n, by) => (by === 1 ? n : typeof n === "number" ? n * by : n.plus || n.half ? null : { ...n, times: by * (n.times || 1) });

  // Looking for cards in the library, whose sentence has commas of its own.
  const TOP = /^(.+?), (?:reveal (?:it|that card), )?then shuffle and put (?:it|that card) on top$/,
    BOTH = /^(.+?), reveal (?:those cards|them), put one onto the battlefield( tapped)? and the other into your hand, then shuffle$/,
    FOUND =
      /^(.+?)(?:, reveal (?:it|them|that card|those cards),? (?:and )?|, | and )put (?:it|them|that card|those cards) (into your hand|into your graveyard|onto the battlefield)( tapped)?, then shuffle$/;
  function searchOf(said, about) {
    const [, left] = /^search your library for (.+)$/.exec(said) || [];
    if (!left) return null;
    let found = TOP.exec(left),
      to = found && { to: "top" };
    if (!to && (found = BOTH.exec(left))) to = { to: "battlefield", ...(found[2] && { tapped: true }), rest: "hand" };
    if (!to && (found = FOUND.exec(left)))
      to = { to: /hand/.test(found[2]) ? "hand" : /graveyard/.test(found[2]) ? "graveyard" : "battlefield", ...(found[3] && { tapped: true }) };
    if (!to || (to.tapped && to.to !== "battlefield")) return null;
    const [, upTo, many, what] = new RegExp(`^(up to )?${MUCH} (.+)$`).exec(found[1]) || [],
      thing = what && thingOf(what, about.x),
      n = thing && numberOf(many, about);
    if (!n || !thing.card || thing.side || thing.zone || thing.other || (to.rest && n !== 2)) return null;
    return { do: "search", kind: thing.kind, n, ...(upTo && { upTo: true }), ...to };
  }
  // The colors to choose from, each one as cards.js has it in `makes`: "CC" is two at once.
  function manaOf(said, about) {
    const [, what] = /^add (.+)$/.exec(said) || [];
    if (!what) return null;
    const SIGNS = "((?:\\{[WUBRGC]\\})+)",
      plain = (signs) => signs.replace(/[{}]/g, "");
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`).exec(what)),
      any = (n, colors) => n && { do: "mana", n, colors };
    if (new RegExp(`^${SIGNS}(?:(?:, or |, | or )${SIGNS})*$`).test(what)) return any(1, what.split(/, or |, | or /).map(plain));
    if (is(`${SIGNS} for each (.+)`)) return any(forEach(1, found[2], about), [plain(found[1])]);
    if (is(`an amount of ${SIGNS} equal to (.+)`)) return any(measureOf(found[2], about), [plain(found[1])]);
    if (is("one mana of any color in your commander's color identity")) return any(1, ["id"]);
    if (is(`${MUCH} mana of any (?:one )?color`)) return any(numberOf(found[1], about), [..."WUBRG"]);
    return null;
  }

  const OWNERS = "(?:its|their|his|her) owner(?:'s|s'|s) (?:hands?|librar(?:y|ies))",
    UNDER = "(?: under (your|its owner's|their owner's|their owners'|his owner's|her owner's) control)?";
  // Cards that go from one place to another.
  function moveOf(said, about) {
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`).exec(said)),
      at = (on) => (on?.same != null ? "back" : typeof on === "string" ? on : on?.zone || "battlefield"),
      // What the same text sent away, which is still where it was sent.
      comes = ({ same }) => /^(?:exileIt|sacrifice)$/.test(about.prior[same].do),
      sent = (words) => about.itself(words) || words === "this card" || (about.own && /^(?:it|him|her)$/.test(words) && backTo(words, about) === "self");
    if (is("(destroy|exile) (.+)")) {
      const [, way, what] = found,
        graves = way === "exile" && /^(all graveyards|(?:all cards from )?all graveyards|each opponent's graveyard|all opponents' graveyards)$/.exec(what);
      if (graves) return { do: "exileIt", on: { all: {}, side: /opponent/.test(what) ? "theirs" : "any", zone: "graveyard" } };
      if (way === "exile" && (sent(what) || (about.spell && what === "this spell"))) return about.gone ? null : { do: "exileIt", on: "self" };
      const on = aimOf(what, about, { choose: way === "exile" });
      return on && !(way === "destroy" && on.zone) ? { do: way === "exile" ? "exileIt" : way, on } : null;
    }
    if (is(`return (.+?) to ${OWNERS.replace("(?:hands?|librar(?:y|ies))", "hands?")}`)) {
      if (sent(found[1])) return about.gone ? null : { do: "send", n: 1, to: "hand" };
      const on = aimOf(found[1], about, { choose: true });
      if (!on || on === "self" || on.zone === "hand") return null;
      return { do: on.zone === "graveyard" ? "recall" : "bounce", on };
    }
    if (is("(?:return|put) (.+?) (?:to|into) your hand")) {
      const own = found[1].replace(/ from your graveyard$/, "");
      if (about.itself(own) || own === "this card" || (about.left && sent(own))) return { do: "recall", on: "self" };
      const on = aimOf(found[1], about, { choose: true });
      if (at(on) === "back") return comes(on) ? { do: "recall", on } : null;
      return on?.zone === "graveyard" && on.side === "mine" ? { do: "recall", on } : null;
    }
    if (is(`(?:return|put) (.+?) (?:to|onto) the battlefield( tapped)?${UNDER}`)) {
      const [, what, tapped, under] = found,
        own = what.replace(/ from your graveyard$/, ""),
        more = { ...(tapped && { tapped: true }), ...(under && under !== "your" && { owner: true }) };
      if (about.itself(own) || own === "this card" || (about.left && sent(own))) return { do: "raise", on: "self", ...more };
      const on = aimOf(what, about, { choose: true }),
        from = at(on);
      if (!on || on === "self" || on === "host") return null;
      // It only comes back from where the same text sent it.
      if (from === "back") return comes(on) ? { do: "raise", on, ...more } : null;
      if (from !== "graveyard" && !(from === "hand" && on.choose)) return null;
      return { do: "raise", on, ...more };
    }
    if (is(`put (.+?) on (?:the )?(top|bottom) of (?:${OWNERS.replace("(?:hands?|librar(?:y|ies))", "librar(?:y|ies)")}|(your library))`)) {
      const [, what, to, yours] = found;
      if (sent(what)) return about.gone || yours ? null : { do: "send", n: 1, to };
      const on = aimOf(what, about, { choose: true });
      // The order of several of them is not asked.
      if (!on || typeof on === "string" || on.n !== 1) return null;
      if (yours && !(on.zone && on.side === "mine")) return null;
      return { do: "send", n: 1, to, on };
    }
    if (is("attach (.+?) to (.+)")) {
      const on = sent(found[1]) && aimOf(found[2], about);
      return on && (on.target || on.same != null) && (on.same != null || on.n === 1) ? { do: "attach", on } : null;
    }
    return null;
  }

  /* One thing it does, or the few that one pattern has, or nothing. `about` has what the words
   * around it mean: whether "it" is the card (`own`), what came before in the list (`prior`), and
   * what X and "that many" are worth, if they are. */
  function clauseOf(said, about) {
    const { itself, own } = about,
      self = (words) => !about.gone && (itself(words) || (own && /^(it|him|her|them)$/.test(words) && backTo(words === "them" ? "it" : words, about) === "self"));
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`).exec(said));
    for (const [which, how] of HELPERS) if (said === how) return { do: "helper", n: 1, which };
    if (is(`(?:you )?(scry|surveil) (\\d+|X)`)) {
      const n = numberOf(found[2], about);
      return n && { do: "look", how: found[1], n };
    }
    if (is("(.+?) explores") && self(found[1])) return { do: "explore", n: 1 };
    if (is("bolster (\\d+)")) return { do: "bolster", n: Number(found[1]) };
    if (is("amass (?:([A-Z][a-z]+?)s )?(\\d+)")) return { do: "amass", n: Number(found[2]), kind: found[1] || "Zombie" };
    if (is("incubate (\\d+)")) return { do: "incubate", n: Number(found[1]) };
    if (is("proliferate( twice)?")) return { do: "proliferate", n: found[1] ? 2 : 1 };
    if (is("investigate( twice)?")) return { do: "create", n: found[1] ? 2 : 1, token: { name: "Clue" } };
    if (is("shuffle(?: your library)?")) return { do: "shuffle" };
    if (is(`exile the top (?:${MANY} )?cards? of your library`)) return { do: "exile", n: found[1] ? countOf(found[1]) : 1 };
    if (is("(tap|untap) (.+)")) {
      const [, do_, what] = found,
        on = aimOf(what, about, { choose: do_ === "untap" && "any" });
      return on && !on.zone ? { do: do_, n: 1, on } : null;
    }
    if (is(`put (?:a number of|${MUCH}) (\\S+|first strike|double strike) counters? on (.+)`)) {
      const [, many, kind, rest] = found;
      if (!/^([+-]\d\/[+-]\d|[a-z]+( strike)?)$/.test(kind) || /^(more|additional|those|of)$/.test(kind)) return null;
      const [, onto, equal, each] = /^(.+?)(?: equal to (.+)| for each (.+))$/.exec(rest) || [, rest],
        on = aimOf(onto, about, { choose: true }),
        near = beside(on, about),
        n = many ? !equal && quantity(many, each, near) : equal && measureOf(equal, near);
      return on && n && !on.zone ? { do: "count", n, kind, on } : null;
    }
    // "unless its controller pays" is for whoever has the spell, who is not asked here.
    if (is("counter (target .+?|that spell)(?: unless its controller pays ((?:\\{[^}]+\\})+))?")) {
      const on = aimOf(found[1], about);
      return on && (on.zone === "stack" || (on.same != null && about.prior[on.same].on?.zone === "stack")) ? { do: "counter", on, ...(found[2] && { unless: found[2] }) } : null;
    }
    return damageOf(said, about) || searchOf(said, about) || manaOf(said, about) || moveOf(said, about) || growsOf(said, about) || playerDoes(said, about);
  }
  // Several things in one sentence. Where it is cut is only known when both sides are understood.
  function listOf(said, about) {
    const whole = clauseOf(said, about);
    if (whole) return [whole].flat();
    for (const { index, 0: cut } of said.matchAll(/, and then |, and |, then | and then | and | then |, /g)) {
      const first = clauseOf(said.slice(0, index), about),
        rest = first && listOf(said.slice(index + cut.length), { ...about, prior: [...about.prior, first].flat() });
      if (rest) return [first, rest].flat();
    }
    return null;
  }

  /* ---- The sentences ---- */

  // What may be done later with a card that was exiled: the table does not keep anybody from it.
  const LEAVE =
      /^(?:until (?:end of turn|the end of your next turn|your next end step), )?you may play (?:that card|those cards)(?: this turn| until (?:end of turn|the end of your next turn|your next end step))?$/,
    ONCE = /^this ability triggers only once each turn$/,
    COUNTERED =
      /^if (?:that|a) spell is countered this way, (exile it|put it (?:into its owner's hand|on (?:the )?(top|bottom) of its owner's library)) instead of (?:putting it )?into (?:its owner's|that player's|a) graveyard$/,
    // There is no regenerating at this table.
    BURIED = /^(?:it|they|that creature|those creatures|creatures destroyed this way) can't be regenerated$/,
    // What can be the price of the rest of a sentence, and is seen to be done or not.
    PRICE = /^(?:discard|sacrifice|exileIt|bounce|lose)$/;
  /* All that a text does: { does, may, turn }, or nothing. `prior` are the things of the lines
   * before it, that this one may speak of. */
  function doesOf(said, given) {
    const about = { prior: [], ...given },
      { prior } = about,
      sentences = said.split(/(?<=\.)\s+/),
      may = /^you may /i.test(sentences[0]),
      all = [];
    let turn = false,
      price = false;
    if (sentences.length > 1 && ONCE.test(lower(sentences.at(-1)).slice(0, -1))) ((turn = true), sentences.pop());
    if (sentences.length === 2 && /^(?:If|When) you do, /.test(sentences[1])) price = true;
    // What is optional has to be all of it.
    if (may && sentences.length > 1 && !price) return null;
    for (const [i, sentence] of sentences.entries()) {
      if (!/\.$/.test(sentence)) return null;
      let plain = sentence.slice(0, -1);
      if (may && !i) plain = plain.slice("you may ".length);
      if (price && i) plain = plain.replace(/^(?:If|When) you do, /, "");
      // The first word of a sentence, unless it is the name of the card.
      const named = !about.spell && !/^This /.test(plain) && [plain.split(" deals ")[0], plain.split(/[ ,]/)[0]].some(about.itself);
      if ((i || about.opens) && !named) plain = lower(plain.replace(/^Then,? /, ""));
      const made = all.at(-1);
      if (made?.do === "exile" && LEAVE.test(plain)) continue;
      if (made?.do === "destroy" && BURIED.test(plain)) continue;
      // Where a spell that was countered goes instead: "exile it instead of putting it into...".
      const [, away, ontop] = (made?.do === "counter" && COUNTERED.exec(plain)) || [];
      if (away) {
        made.to = ontop || (away.startsWith("exile") ? "exile" : "hand");
        continue;
      }
      // What the token just made has: "They have "Sacrifice this token: Add {C}.""
      const [, told] = (made?.do === "create" && made.token.power && /^(?:it has|they have) «(\d+)»$/.exec(plain)) || [];
      if (told) {
        made.token.text = [made.token.text, about.quotes[told]].filter(Boolean).join("\n");
        continue;
      }
      // "Until end of turn, target creature gets +2/+2": the turn said first.
      const lasts = /^until end of turn, /.test(plain),
        [, before, x] = /^(.+?), where X is (.+)$/.exec(plain) || [],
        now = { ...about, prior: [...prior, ...all], turn: lasts };
      if (lasts) plain = plain.slice("until end of turn, ".length);
      if (x) {
        now.x = measureOf(x, beside(!/\b(?:target|another|each|creatures)\b/.test(before) && "self", now));
        if (!now.x) return null;
        plain = lasts ? before.slice("until end of turn, ".length) : before;
      }
      if (price && !i && /^pay \d+ life$/.test(plain)) plain = plain.replace("pay", "lose");
      const list = listOf(plain, now);
      if (!list) return null;
      if (price && !i) {
        if (list.length > 1 || !PRICE.test(list[0].do) || list[0].who || isPlayer(list[0].on)) return null;
        list[0].must = true;
      }
      all.push(...list);
    }
    if (!all.length || !all.every(({ n }) => typeof n !== "number" || (n > 0 && n <= 100))) return null;
    return { does: all, ...(may && { may }), ...(turn && { turn }) };
  }
  /* Whether a moment comes too late, or too soon, for what is done. A card that left has nowhere to
   * put a counter, and can only go somewhere from the graveyard. The table hears of an attack with
   * its damage, too late for a counter, and of the upkeep with the card of the turn already drawn,
   * too late for what is on top and for the hand as it was. */
  function isLate(what, self, does, side) {
    const some = (how) => does.some((each) => how.test(each.do)),
      gone = self && (what === "dies" || what === "leaves" || what === "sacrificed");
    if (gone && does.some(({ do: way, on }) => way === "explore" || (on === "self" && !/^(?:raise|recall|exileIt)$/.test(way)))) return true;
    if (what === "leaves" && does.some(({ do: way, on }) => (way === "send" && !on) || (on === "self" && /^(?:raise|recall|exileIt)$/.test(way)))) return true;
    // The attack of the others is told before its damage.
    if (what === "attacks" && side !== "theirs" && some(/^(?:count|explore|bolster|amass|send|pump|give|proliferate)$/)) return true;
    return (what === "upkeep" || what === "draw") && (some(/^(?:mill|look|exile|explore|search|discard)$/) || /"zone":"hand"/.test(JSON.stringify(does)));
  }
  // The things several texts do, one after the other, each still pointing at its own, and at what
  // was paid with when the price came first.
  const PAID = { sacrifice: "sacrifice", discard: "discard", exile: "exileIt", bounce: "bounce", tapOther: "tap" };
  function joined(lists) {
    const shift = (value, all) => {
      if (Array.isArray(value)) return value.map((each) => shift(each, all));
      if (!value || typeof value !== "object") return value;
      const at = value.paid ? all.findIndex((each) => each.must && each.do === PAID[value.paid]) : -1;
      if (at >= 0) return { same: at };
      return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, key === "same" || key === "hang" ? each + all.length : shift(each, all)]));
    };
    return lists.reduce((all, list) => [...all, ...shift(list, all)], []);
  }

  /* A line of a card, with its name as ~ and what is between quotes put aside. */
  function lineOf(whole, name, quotes) {
    return (
      whole
        .trim()
        .split(name)
        .join("~")
        .replace(/"([^"]*)"/g, (_, own) => `«${quotes.push(own) - 1}»`)
        // The full stop of the sentence is the one inside of the quotes.
        .replace(/»$/, "».")
        .trim()
    );
  }
  // The lines of a text, without what only reminds of a rule.
  const linesOf = (text) =>
    (text || "")
      .replace(/\s*\([^)]*\)/g, "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

  /* ---- An instant or a sorcery ---- */

  /* A word before the ability that says nothing of its own ("Landfall — Whenever..."). */
  const SAYS_NOTHING =
    /^(Landfall|Alliance|Constellation|Eerie|Heroic|Enrage|Inspired|Magecraft|Raid|Morbid|Survival|Valiant|Rally|Flurry|Void|Celebration|Battalion|Pack tactics|Eminence|Lieutenant|Coven|Corrupted|Revolt|Delirium|Threshold|Metalcraft|Hellbent|Ferocious|Formidable|Repartee|Infusion|Opus|Disappear|Paradox|Vivid|Domain) — /,
    // The same before what a spell does, which always tells the condition as well.
    NAMES = /^(?:Spell mastery|Fateful hour|Addendum|Adamant|Undergrowth|Converge|Fathomless descent|Descend \d+) — /;
  const SIGNS = "((?:\\{[^}]+\\})+)";
  /* What only matters before it resolves: what it costs, when and from where it is cast. A price
   * that changes what the spell does is told by the spell itself, which is then not read. The
   * ones that change it with no word more, as overload and storm, are read before these. */
  const COST = "(?: |—).+",
    ASIDES = [
      /^As an additional cost to cast this spell, .+\.$/,
      /^(?:This spell|~) (?:can't be countered|can't be copied|costs .+ (?:less|more) to cast.*)\.$/,
      /^(?:You may cast (?:this spell|~) (?:as though it had flash|without paying its mana cost).*|If .+, you may cast this spell without paying its mana cost|(?:If .+, )?[Yy]ou may .+ rather than pay this spell's mana cost(?: if .+)?)\.$/,
      /^(?:Cast this spell only .+|Spend only .+ mana on X)\.$/,
      /^(?:Convoke|Delve|Improvise|Undaunted|Assist|Devoid|Split second|Retrace|Jump-start|Flash|Aftermath|Ascend|Fuse|Compleated|Changeling)$/,
      new RegExp(`^(?:Flashback|(?:[A-Z][a-z]+ ?)*[Cc]ycling|Affinity for|Foretell|Madness|Miracle|Suspend|Plot|Emerge|Spectacle|Surge|Prowl|Freerunning|Evoke|Escape|Harmonize|Mayhem|Disturb|Transmute|Splice onto|Escalate|Dredge|Waterbend|Awaken|Forecast)${COST}$`),
      /^When you cycle (?:this card|~), .+$/,
      /^Strive — This spell costs \{.+\} more to cast for each target beyond the first\.$/,
      /^A deck can have .+$/,
    ],
    CHOOSE = {
      "Choose one —": [1, 1],
      "Choose two —": [2, 2],
      "Choose three —": [3, 3],
      "Choose one or both —": [1, 2],
      "Choose one or two —": [1, 2],
      "Choose one or more —": [1, Infinity],
      "Choose any number —": [0, Infinity],
      "Choose up to one —": [0, 1],
      "Choose up to two —": [0, 2],
      "Choose up to three —": [0, 3],
      Spree: [1, Infinity],
      Tiered: [1, 1],
    },
    MODES = { "both": [2, 2], "both instead": [2, 2], "any number instead": [1, Infinity], "one or more instead": [1, Infinity], "two instead": [2, 2], "any number": [1, Infinity] },
    /* The ones that the person may pay for besides, and the words with which the spell then asks
     * whether they did. */
    WAYS = [
      ["kicker", new RegExp(`^Kicker(?: |—)(.+?)\\.?$`), "this spell was kicked"],
      ["bargain", /^Bargain$/, "this spell was bargained"],
      ["gift", /^Gift an? (.+)$/, "the gift was promised"],
    ],
    // The ones that are paid for more than once, or that change nothing of the words.
    MORE = [
      ["multikicker", new RegExp(`^Multikicker(?: |—)(.+?)\\.?$`)],
      ["replicate", new RegExp(`^Replicate(?: |—)(.+?)\\.?$`)],
      ["buyback", new RegExp(`^Buyback(?: |—)(.+?)\\.?$`)],
      ["entwine", new RegExp(`^Entwine(?: |—)(.+?)\\.?$`)],
      ["escalate", new RegExp(`^Escalate(?: |—)(.+?)\\.?$`)],
      ["strive", new RegExp(`^Strive — This spell costs ${SIGNS} more to cast for each target beyond the first\\.$`)],
    ],
    // Copies or another cast of it, which it says with one word.
    AGAIN = { Storm: "storm", Rebound: "rebound" },
    GIFTS = {
      "card": [{ do: "draw", n: 1, on: { target: "opponent", n: 1 } }],
    },
    // The one who has a commander chooses more, which the table can see.
    LED = /^Choose one\. If you control a commander as you cast this spell, you may choose both instead\.$/;
  // "pay 1 life and exile a blue card from your hand", "sacrifice a creature or discard a card":
  // a price told in a sentence, as one cost or as { or: [cost, cost] }.
  function toldCost(said, about) {
    const own = { ...about, spell: false, own: false },
      whole = costOf(said, own);
    if (whole) return whole;
    const and = said.split(/,? and (?=pay |sacrifice |discard |exile |tap |return )/);
    if (and.length > 1) {
      const all = and.map((each) => costOf(each, own));
      if (!all.every(Boolean) || new Set(all.flatMap(Object.keys)).size < all.flatMap(Object.keys).length) return null;
      return Object.assign({}, ...all);
    }
    // To forage is to exile three cards from the graveyard or to sacrifice a Food.
    const or = said.replace(/\bforage\b/, "exile three cards from your graveyard or sacrifice a Food").split(/,? or (?=pay |sacrifice |discard |exile |tap |return |blight )/);
    if (or.length < 2) return null;
    // What is only shown to the others leaves no trace on the table.
    const all = or.map((each) => (/^(?:reveal|behold) an? [A-Z][a-z]+(?: card from your hand)?$/.test(each) ? { shown: true } : costOf(each, own)));
    // The words of each stay with it, for the person to choose by.
    return all.every(Boolean) ? { or: all.map((cost, i) => ({ ...cost, says: capital(or[i]) })) } : null;
  }

  /* The words of a spell as they are when something is so and when it is not: "Draw two cards. If
   * this spell was kicked, draw three cards instead." is two texts, one of each. `asks` is how
   * the sentence begins. A list of two lines, or nothing when it is not known what "instead"
   * takes the place of. */
  function forked(line, asks) {
    const sentences = line.split(/(?<=\.)\s+/),
      base = [],
      paid = [];
    let found = false;
    for (const sentence of sentences) {
      let said = null;
      const first = new RegExp(`^(?:Then )?[Ii]f ${asks}, (.+)\\.$`).exec(sentence),
        last = !first && new RegExp(`^(.+?) if ${asks}\\.$`).exec(sentence);
      if (first) said = first[1];
      else if (last && / instead$/.test(last[1])) said = last[1];
      if (said == null) {
        base.push(sentence);
        paid.push(sentence);
        continue;
      }
      // Of two that ask, nobody knows which of them the second one is about.
      if (found) return null;
      found = true;
      const instead = /^instead |,? instead$| instead(?= of | until )/.test(said),
        plain = capital(said.replace(/^instead |,? instead$/, ""));
      if (!instead) {
        paid.push(plain + ".");
        continue;
      }
      if (/ instead\b/.test(plain)) return null;
      const old = paid.at(-1),
        many = /^(?:create|draw) (\w+) (?:of those tokens|cards?)$/i.exec(plain),
        hurt = /^(?:it|~|this spell) deals (\d+|X) damage(?: to (?:it|that (?:creature|permanent|player|target)|each of them))?$/i.exec(plain),
        gets = /^(?:it|that creature|they|those creatures) (gets? [+-]\S+(?: until end of turn)?)$/i.exec(plain);
      if (!old) return null;
      if (hurt) {
        if (!/ deals (?:\d+|X) damage/.test(old)) return null;
        paid[paid.length - 1] = old.replace(/ deals (?:\d+|X) damage/, ` deals ${hurt[1]} damage`);
      } else if (gets) {
        if (!/ gets? [+-]\S+ until end of turn/.test(old)) return null;
        paid[paid.length - 1] = old.replace(/ gets? [+-]\S+(?: until end of turn)?/, " " + gets[1]);
      } else if (many && /of those tokens/.test(plain)) {
        if (!/^Create an? .+ token/.test(old)) return null;
        paid[paid.length - 1] = old.replace(/^Create an? /, `Create ${many[1]} `).replace(/ token(?! creature)/, " tokens").replace(/ that's a copy /, " that are copies ");
      } else if (paid.length === 1) paid[0] = plain + ".";
      // One of several: only where both do the same thing with another number.
      else if (old.split(" ")[0] === plain.split(" ")[0]) paid[paid.length - 1] = plain + ".";
      else return null;
    }
    return found ? [base.join(" "), paid.join(" ")] : null;
  }
  const CONDITIONS = [
    // How it begins, up to the comma or the end of the sentence.
    /(?:^|\. )(?:Then )?If (.+?), /,
    / instead if (.+?)\./,
  ];
  // What has to be so for a part of the words of a spell, when the table can check it.
  function askedIn(line, about) {
    for (const how of CONDITIONS) {
      const [, said] = how.exec(line) || [];
      if (!said || /^you do$|this spell|this way|\bgift\b|^that\b|^it\b/.test(said)) continue;
      const condition = answersNow()?.conditionOf(said, { itself: () => false });
      if (condition) return { said, condition };
    }
    return null;
  }
  const quoted = (said) => said.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // The lines of the text that say what it does, one after the other: { does, may, modes }.
  function doneBy(lines, about, prior = []) {
    const does = [...prior];
    let modes = null,
      may = false;
    for (const { line, says } of lines) {
      if (modes && /^[•+] /.test(line)) {
        const [, price, said] = /^\+ ((?:\{[^}]+\})+) — (.+)$/.exec(line) || /^• [^—]+ — ((?:\{[^}]+\})+) — (.+)$/.exec(line) || [, null, line.slice(2).replace(/^[A-Z][^—.:]{1,40} — /, "")],
          read = doesOf(said, about);
        modes.list.push({ says: says.slice(2), does: read?.does || null, ...(read?.may && { may: true }), ...(price && { cost: { mana: price } }) });
        continue;
      }
      const [, chosen] = /^Choose one\. If this spell was kicked, choose (.+?)\.$/.exec(line) || [],
        range = about.kicked && chosen ? MODES[chosen] : CHOOSE[chosen ? "Choose one —" : line] || (LED.test(line) && [1, 1]);
      if (range) {
        if (modes || does.length > prior.length) return null;
        modes = { least: range[0], most: range[1], ...(LED.test(line) && { led: 2 }), list: [] };
        continue;
      }
      const read = !modes && !may && doesOf(line, { ...about, prior: does });
      if (!read || read.turn || (read.may && does.length)) return null;
      if (read.may) may = true;
      does.push(...read.does);
    }
    if (modes) {
      modes.most = Math.min(modes.most, modes.list.length);
      modes.least = Math.min(modes.least, modes.list.length);
      if (!modes.list.some((mode) => mode.does)) return null;
    } else if (does.length === prior.length) return null;
    return { does: does.slice(prior.length), ...(may && { may }), ...(modes && { modes }) };
  }
  /* The whole card, or nothing: { spell: true, does, may, modes, asides }. A mode that is not
   * understood keeps its words and has nothing in `does`. Besides:
   *
   *   price      the additional cost, or { or: [cost, cost] } with one to choose
   *   instead    { cost, if }: what may be paid in place of its mana
   *   kicker, bargain, gift   { cost, does, may, modes }: all that it does when that was paid
   *   overload   { cost, does }: the same
   *   multikicker, replicate, buyback, entwine, escalate, strive   { cost }
   *   owed       the words of a price that is not known here, for the person to pay
   *   storm, rebound          true
   *   so         { if, does, may, modes }: all that it does while a condition holds */
  function spellOf(text, name, type = "") {
    if (!/\b(?:Instant|Sorcery)\b/.test(type)) return null;
    const quotes = [],
      itself = (words) => words === "~" || itselfOf(name)(words),
      about = { itself, quotes, spell: true, opens: true, x: { x: true } },
      asides = [],
      lines = [],
      spell = {};
    let asks = null;
    for (const whole of linesOf(text)) {
      const line = lineOf(whole, name, quotes).replace(SAYS_NOTHING, "").replace(NAMES, "");
      let found;
      const way = WAYS.find(([, how]) => (found = how.exec(line)));
      if (way) {
        const [what, , words] = way,
          cost = what === "kicker" ? toldCost(found[1], about) : what === "bargain" ? { sacrifice: { choose: { types: [["Artifact"], ["Enchantment"], ["Token"]] }, side: "mine", n: 1 } } : {};
        // Two kickers, or one with a cost that is not known.
        if (asks || !cost || / and\/or /.test(line)) return null;
        asks = { what, cost, words, says: whole, ...(what === "gift" && { gift: found[1] }) };
        continue;
      }
      const more = MORE.find(([, how]) => (found = how.exec(line)));
      if (more) {
        const cost = toldCost(found[1], about);
        if (cost) spell[more[0]] = { cost, says: whole };
        else if (!/^(?:strive|escalate)$/.test(more[0])) return null;
        if (cost || more[0] !== "strive") {
          if (!cost) asides.push(whole);
          continue;
        }
      }
      if ((found = new RegExp(`^Overload ${SIGNS}$`).exec(line))) {
        spell.overload = { cost: { mana: found[1] }, says: whole };
        continue;
      }
      if (AGAIN[line]) {
        spell[AGAIN[line]] = true;
        continue;
      }
      if ((found = /^As an additional cost to cast this spell, (.+)\.$/.exec(line))) {
        const price = !/^you may /.test(found[1]) && toldCost(found[1], about);
        if (price) {
          spell.price = price;
          about.paid = price.or ? null : price;
          continue;
        }
        // A price that is not known is still to be paid, and whoever plays has to be told.
        spell.owed = whole;
      }
      if ((found = /^(?:If (.+?), )?[Yy]ou may (.+?) rather than pay this spell's mana cost(?: if (.+?))?\.$/.exec(line))) {
        const cost = toldCost(found[2], about),
          said = found[1] || found[3],
          condition = said && answersNow()?.conditionOf(said, {});
        if (cost && !cost.or) spell.instead = { cost, says: whole, ...(condition ? { if: condition } : said && { only: said }) };
        asides.push(whole);
        continue;
      }
      if (ASIDES.some((how) => how.test(line))) asides.push(whole);
      else lines.push({ line, says: whole });
    }
    const wholeText = lines.map(({ line }) => line).join("\n"),
      done = (list, more) => doneBy(list, { ...about, ...more }),
      // The same lines with each one as it is when something is so, or is not.
      both = (words) => {
        const two = lines.map(({ line, says }) => ({ says, fork: line.includes(words) && !/^Choose one\. If this spell was kicked, /.test(line) ? forked(line, quoted(words)) : [line, line] }));
        return two.every(({ fork }) => fork) ? [0, 1].map((i) => two.flatMap(({ fork, says }) => (fork[i] ? [{ line: fork[i], says }] : []))) : null;
      };
    let plain;
    if (asks) {
      const two = both(asks.words),
        paid = two && done(two[1], { kicked: true });
      plain = two && done(two[0]);
      if (!plain || !paid) return null;
      const given = asks.gift && (GIFTS[asks.gift] || null);
      spell[asks.what] = { cost: asks.cost, says: asks.says, ...paid, ...(asks.gift && { gift: asks.gift, ...(given && { does: joined([given, paid.does]) }) }) };
    } else {
      const asked = askedIn(wholeText, about),
        two = asked && both(asked.said),
        then = two && done(two[1]);
      plain = two ? done(two[0]) : done(lines);
      if (two && then && plain) spell.so = { if: asked.condition, ...then };
      // A line that is only there when it is so.
      else if (two && then && !two[0].length) (plain = { does: [] }), (spell.so = { if: asked.condition, ...then });
      else if (two) plain = done(lines);
    }
    if (!plain) return null;
    if (spell.overload) {
      const each = done(lines.map(({ line, says }) => ({ says, line: line.replace(/\btarget\b/g, "each") })));
      if (!each) return null;
      Object.assign(spell.overload, each);
    }
    // One that is copied once for each time, or that every mode is chosen of.
    if (spell.entwine && !plain.modes) return null;
    return { spell: true, ...plain, ...spell, ...(asides.length && { asides }) };
  }

  /* Where else it can be cast from, and what that asks for: [{ way, zone, cost, ends }]. `ends`
   * is where the card goes afterwards, when it is not where it always does. */
  function castsOf(text, name, type = "", mana = "") {
    const found = [],
      about = { itself: (words) => words === "~" || itselfOf(name)(words), quotes: [], x: { x: true } },
      isSpell = /\b(?:Instant|Sorcery)\b/.test(type),
      add = (way, cost, more) => cost && !cost.or && found.push({ way, zone: "graveyard", cost, says, ...more }),
      away = isSpell ? { ends: "exile" } : {};
    let says = "";
    for (const whole of linesOf(text)) {
      const line = lineOf(whole, name, about.quotes).replace(SAYS_NOTHING, "");
      says = whole;
      let how;
      const is = (pattern) => (how = pattern.exec(line));
      if (is(/^(Flashback|Harmonize)(?: |—)(.+?)(?:\. This spell costs .+)?\.?$/)) add(how[1].toLowerCase(), toldCost(how[2], about), away);
      else if (is(/^Escape(?: |—)(.+?)\.?$/)) add("escape", toldCost(how[1], about), {});
      else if (is(new RegExp(`^(.+?) escapes with ${MANY} (\\+1/\\+1) counters? on it\\.$`)) && about.itself(how[1].replace(/^This /, "this "))) {
        for (const each of found) if (each.way === "escape") each.counters = { kind: how[3], n: countOf(how[2]) };
      } else if (/ escapes with /.test(line)) {
        // Another number, or something else besides: whoever casts it knows.
        found.splice(0, found.length, ...found.filter((each) => each.way !== "escape"));
      } else if (is(/^Mayhem (\{.+\})$/)) add("mayhem", toldCost(how[1], about), { only: "you discarded it this turn" });
      else if (is(/^Disturb (\{.+\})$/)) add("disturb", toldCost(how[1], about), { side: 1 });
      else if (is(/^Jump-start$/)) add("jump-start", { ...(mana && { mana }), discard: { choose: {}, side: "mine", zone: "hand", n: 1 } }, away);
      else if (is(/^Retrace$/)) add("retrace", { ...(mana && { mana }), discard: { choose: { types: [["Land"]] }, side: "mine", zone: "hand", n: 1 } });
      else if (is(/^Aftermath$/)) add("aftermath", { ...(mana && { mana }) }, away);
      else if (is(/^You may cast (?:this card|~) from your graveyard(?: (?:as long as|if) (.+))?\.$/)) {
        const condition = how[1] && answersNow()?.conditionOf(how[1], {});
        add("graveyard", { ...(mana && { mana }) }, how[1] && (condition ? { if: condition } : { only: how[1] }));
      }
    }
    return found;
  }

  /* ---- Abilities with a cost ---- */

  /* Where the part that only counts later begins: the levels of a class, of a leveler, of a
   * station. `stageOf` says what a card has to have by then. */
  const LATER = /^(?:\{[^:]*: Level \d|LEVEL \d|STATION \d|\d+\+)/,
    MANA = /^(?:\{(?:\d+|[WUBRGCXS]|[WUBRG2C]\/[WUBRGP](?:\/P)?)\})+$/;
  function stageOf(line) {
    let found;
    const is = (how) => (found = how.exec(line));
    if (is(/^\{[^:]*: Level (\d)$/)) return { stage: { counters: "level", least: Number(found[1]) }, rest: "" };
    if (is(/^LEVEL (\d+)(?:-(\d+)|\+)$/)) return { stage: { counters: "level", least: Number(found[1]), ...(found[2] && { most: Number(found[2]) }) }, rest: "" };
    if (is(/^(?:STATION )?(\d+)\+(?: \|)?(?: (.+))?$/)) return { stage: { counters: "charge", least: Number(found[1]) }, rest: found[2] || "" };
    return null;
  }
  // What is told in one word and is a choice among the creatures of the person by their power.
  const CREW = (n) => ({ crew: { choose: { types: [["Creature"]], tapped: false }, side: "mine", n: 99, upTo: true, other: true, total: { of: "power", least: n } } });
  /* What is paid, or nothing when a part of it is not known. Cards are told as in `on`. */
  function costOf(said, about) {
    const cost = {};
    for (const part of said.replace(/ and (sacrifice|exile) it$/, ", $1 this permanent").split(/, (?:and )?/)) {
      let found;
      const add = (what, value) => cost[what] == null && value != null && value !== false && ((cost[what] = value), true),
        is = (how) => (found = how.exec(part)),
        many = (word) => (word === "X" ? about.x || null : countOf(word));
      const one = (what, words, zone) => {
        if (about.itself(words)) return add(what, "self");
        const on = aimOf(words + (zone && !words.endsWith(zone) ? zone : ""), about, { choose: "any" });
        if (!on?.choose || (on.zone || "") !== (zone ? /hand/.test(zone) ? "hand" : "graveyard" : "")) return false;
        return add(what, { ...on, side: "mine" });
      };
      const known = is(/^\{T\}$/)
        ? add("tap", true)
        : is(/^\{Q\}$/)
          ? add("untap", true)
          : is(/^(?:[Pp]ay |[Ww]aterbend )?(\{.+\})$/) && MANA.test(found[1])
            ? add("mana", found[1])
            : is(/^(?:[Pp]ay )?((?:\{E\})+)$/)
              ? add("energy", found[1].length / 3)
              : is(/^[Pp]ay (\w+) \{E\}$/)
              ? add("energy", many(found[1]))
              : is(/^[Pp]ay (?:(\d+|X) life|life equal to (.+))$/)
                ? add("life", found[2] ? measureOf(found[2], about) || hues(found[2]) : found[1] === "X" ? about.x : Number(found[1]))
                : is(/^[Ss]acrifice (.+)$/)
                  ? one("sacrifice", found[1])
                  : is(new RegExp(`^[Dd]iscard ${MANY} cards? at random$`))
                    ? add("discard", { random: countOf(found[1]), side: "mine", zone: "hand" })
                  : is(new RegExp(`^(?:[Bb]light (\\d+)|[Pp]ut ${MANY} -1/-1 counters? on a creature you control)$`))
                    ? add("blight", Number(found[1]) || countOf(found[2]))
                  : is(/^[Dd]iscard your hand$/)
                    ? add("discard", { all: {}, side: "mine", zone: "hand" })
                    : is(/^[Dd]iscard this card$/)
                      ? add("discard", "self") && ((cost.zone = "hand"), true)
                      : is(/^[Dd]iscard (.+ cards?|an? card)$/)
                        ? one("discard", found[1], " from your hand")
                        : is(/^[Ee]xile this card from your (graveyard|hand)$/)
                          ? add("exile", "self") && ((cost.zone = found[1]), true)
                          : is(new RegExp(`^[Ee]xile the top (?:${MANY} )?cards? of your library$`))
                            ? add("exileTop", found[1] ? countOf(found[1]) : 1)
                            : is(new RegExp(`^[Mm]ill ${MANY} cards?$`))
                              ? add("mill", countOf(found[1]))
                              : is(/^[Ee]xile (.+ from your graveyard)$/)
                                ? one("exile", found[1], " from your graveyard")
                                : is(/^[Ee]xile (.+ from your hand)$/)
                                  ? one("exile", found[1], " from your hand")
                                  : is(/^[Ee]xile (.+)$/)
                                    ? one("exile", found[1])
                                    : is(/^[Tt]ap (.+)$/) && / untapped |^untapped |^another untapped /.test(found[1]) && / you control$/.test(found[1])
                                      ? one("tapOther", found[1])
                                      : is(/^[Uu]ntap (.+)$/) && /\btapped .+ you control$/.test(found[1])
                                      ? one("untapOther", found[1])
                                      : is(/^[Rr]eturn (.+) to (?:its|their) owner's hand$/)
                                        ? one("bounce", found[1])
                                        : is(new RegExp(`^[Rr]emove (${MANY.slice(1, -1)}|X) (\\S+) counters? from (.+)$`)) && about.itself(found[3]) && many(found[1])
                                          ? add("counters", { kind: found[2], n: many(found[1]) })
                                          : is(new RegExp(`^[Pp]ut ${MANY} (\\S+) counters? on (.+)$`)) && about.itself(found[3])
                                            ? add("put", { kind: found[2], n: countOf(found[1]) })
                                            : is(/^[Uu]nattach (.+)$/) && about.itself(found[1])
                                              ? add("detach", true)
                                              : false;
      if (!known) return null;
    }
    return Object.keys(cost).length ? cost : null;
  }
  const hues = (said) => (/^the number of colors in your commander(?:s'|'s) color identity$/.test(said) ? { hues: "commander" } : null);
  /* What is paid is done as any other thing, before the rest. The mana is not: whoever counts it
   * has it in the column. What has to be chosen goes first, so that nothing is paid when the
   * person gives up. */
  function priceOf({ blight, tap, untap, life, energy, sacrifice, discard, exile, bounce, tapOther, untapOther, crew, counters, put, mill, exileTop, detach, loyalty } = {}) {
    const paid = [],
      asked = [],
      minus = (n) => (typeof n === "number" ? -n : { ...n, times: -(n.times || 1) }),
      go = (what, on) => on && (on.choose ? asked : paid).push({ do: what, on, must: true });
    if (tap) paid.push({ do: "tap", n: 1, on: "self" });
    if (untap) paid.push({ do: "untap", n: 1, on: "self" });
    for (const on of [tapOther, crew]) if (on) asked.push({ do: "tap", n: 1, on, must: true });
    if (blight) asked.push({ do: "count", n: blight, kind: "-1/-1", on: { choose: { types: [["Creature"]] }, side: "mine", n: 1 }, must: true, price: true });
    if (untapOther) asked.push({ do: "untap", n: 1, on: untapOther, must: true });
    if (life) paid.push({ do: "lose", n: life, must: true });
    if (energy) paid.push({ do: "player", kind: "energy", n: minus(energy) });
    if (counters) paid.push({ do: "count", n: minus(counters.n), kind: counters.kind, on: "self", price: true });
    if (put) paid.push({ do: "count", n: put.n, kind: put.kind, on: "self", price: true });
    if (loyalty) paid.push({ do: "count", n: loyalty, kind: "loyalty", on: "self", price: true });
    if (detach) paid.push({ do: "attach", on: null });
    if (mill) paid.push({ do: "mill", n: mill });
    if (exileTop) paid.push({ do: "exile", n: exileTop });
    go("sacrifice", sacrifice);
    if (discard === "self") paid.push({ do: "discard", on: "self", must: true });
    else if (discard?.random) paid.push({ do: "discard", n: discard.random, how: "random", must: true });
    else if (discard) (discard.all ? paid : asked).push(discard.all ? { do: "discard", n: 1, how: "all" } : { do: "discard", n: discard.n, how: "choose", on: discard, must: true });
    go("exileIt", exile);
    go("bounce", bounce);
    return [...asked, ...paid];
  }
  /* What is said after the ability about when it can be used: "Activate only if you control a
   * Swamp.", "This ability costs {1} less to activate for each legendary creature you control."
   * It is all written on the button, so words that nobody can check here are only kept. */
  function limitsOf(left, about) {
    const limits = {};
    let found;
    for (;;) {
      const cut = left.search(/ (?:Activate (?:only|this ability only|no more than)|This ability costs|Any player may activate|Spend only) [^.]+\.$/);
      if (cut < 0) break;
      const said = left.slice(cut + 1);
      left = left.slice(0, cut);
      const is = (how) => (found = how.exec(said));
      const only = (words) => (limits.only = [words, limits.only].filter(Boolean).join(" "));
      if (is(new RegExp(`^This ability costs \\{(\\d+)\\} less to activate for each (.+)\\.$`))) {
        const each = countable(found[2], { ...about, prior: [] });
        if (each) limits.less = { n: Number(found[1]), each };
        else only(said);
      } else if (is(/^Activate only (.+)\.$/) && !/^once\.?$/.test(found[1])) {
        const parts = found[1].split(/,? and only |, only | and (?=as a sorcery)/);
        for (const part of parts) {
          if (part === "once each turn") limits.once = true;
          else if (part === "once") limits.ever = true;
          else if (part === "as a sorcery") limits.sorcery = true;
          else {
            const condition = part === "during your turn" ? { yourTurn: true } : answersNow()?.conditionOf(part, { itself: about.itself, own: true });
            if (condition && !limits.if) limits.if = condition;
            else if (!limits.only?.includes(said)) only(said);
          }
        }
      } else if (/^Activate only once\.$/.test(said)) limits.ever = true;
      else only(said);
    }
    return [left, limits];
  }
  const LOYALTY = /^(?:([+−-]?)(\d+|X)): (.+)$/,
    ATTACH = (on) => [{ do: "attach", on: { ...on, side: "mine", n: 1 } }];
  // "Equip {2}", "Equip Knight {1}", "Equip—Pay 3 life.", "Fortify {3}", "Reconfigure {2}".
  function equipOf(whole, about) {
    // "Hagneia — Equip {3}": a name of its own.
    const [line, limits] = limitsOf(whole.replace(/^[A-Z][^—{}]{1,50} — (?=Equip\b)/, ""), about),
      [, verb, whom, mana, other] = /^(Equip|Fortify|Reconfigure)(?: ([A-Za-z, ]+?))? ((?:\{[^}]+\})+)\.?$|^Equip—(.+?)\.?$/.exec(line) || [],
      cost = (mana || other) && costOf(mana || other, about);
    if (!cost) return null;
    if (verb === "Fortify") return whom ? null : [{ cost, does: ATTACH({ target: { types: [["Land"]] } }), sorcery: true, ...limits }];
    if (verb === "Reconfigure" && whom) return null;
    const kind = !whom ? "creature" : /creature|planeswalker/.test(whom) ? whom : whom === "commander" ? whom : whom.replace(/,? (?:or )?(?=[A-Z])/g, " or ").replace(/^ or /, "").replace(/( or )+/g, " or "),
      thing = thingOf(kind);
    if (!thing || thing.zone || thing.card || thing.side) return null;
    // "Equip Knight": a creature of that kind, or of any of them.
    if (whom && !/creature|planeswalker|commander/.test(whom)) thing.kind.types = (thing.kind.types || []).map((words) => [...words, "Creature"]);
    const equip = { cost, does: ATTACH({ target: thing.kind }), sorcery: true, ...limits };
    if (verb !== "Reconfigure") return [equip];
    equip.does[0].on.other = true;
    return [equip, { cost, does: [{ do: "attach", on: null }], sorcery: true, if: { self: "attached" }, ...limits }];
  }
  // "Basic landcycling", "Forestcycling", "Artifact landcycling", "Wizardcycling": what is looked for.
  function cycledOf(said) {
    if (/^cycling$/i.test(said)) return null;
    const what = said.replace(/ ?cycling$/i, "").trim(),
      thing = thingOf((/ |^land$/i.test(what) ? what.toLowerCase() : what) + " card");
    return thing && !thing.zone ? thing.kind : undefined;
  }
  /* The abilities that are one or two words and a cost, each as what the rules say it is. */
  function wordOf(whole, about) {
    const [line, limits] = limitsOf(whole, about);
    // "Mountaincycling {2}, forestcycling {2}"
    const several = /^[A-Z][a-z]+cycling \{[^,]+, [a-z]+cycling \{/.test(line) ? line.split(/, (?=[a-z]+cycling )/).map((each) => oneWord(capital(each), about)) : [oneWord(line, about)];
    return several.every(Boolean) ? several.flat().map((each) => ({ ...each, ...limits })) : null;
  }
  function oneWord(line, about) {
    let found;
    const is = (how) => (found = new RegExp(`^${how}\\.?$`).exec(line)),
      paid = (said, more) => {
        const cost = costOf(said, about);
        return cost && { ...cost, ...more };
      },
      made = (cost, does, more) => cost && [{ cost, does, ...more }],
      PRICE = "(?: |—)(.+?)",
      grave = { zone: "graveyard" },
      hand = { zone: "hand" };
    if (is(`((?:[A-Za-z]+ )?[A-Za-z]*[Cc]ycling)${PRICE}`)) {
      const kind = cycledOf(found[1]);
      if (kind === undefined) return null;
      return made(paid(found[2], { discard: "self" }), kind ? [{ do: "search", kind, n: 1, to: "hand" }] : [{ do: "draw", n: 1 }], { ...hand, cycles: true });
    }
    if (is(`Transmute${PRICE}`)) {
      const mv = { of: "mv", on: "self" };
      return made(paid(found[1], { discard: "self" }), [{ do: "search", kind: { mv: { least: mv, most: mv } }, n: 1, to: "hand" }], { ...hand, sorcery: true });
    }
    if (is(`(?:Ninjutsu|Commander ninjutsu)${PRICE}`))
      return made(paid(found[1], { bounce: { choose: { ...CREATURES, attacking: true }, side: "mine", n: 1 } }), [{ do: "raise", on: "self", tapped: true }], { ...hand, only: "an attacking creature that was not blocked" });
    if (is(`Unearth${PRICE}`))
      return made(paid(found[1]), [{ do: "raise", on: "self" }, { do: "give", words: ["haste"], on: "self" }, { do: "later", at: "end", does: [{ do: "exileIt", on: "self" }] }], { ...grave, sorcery: true });
    if (is(`Scavenge${PRICE}`))
      return made(paid(found[1], { exile: "self" }), [{ do: "count", n: { of: "power", on: "self" }, kind: "+1/+1", on: { target: CREATURES, side: "any", n: 1 } }], { ...grave, sorcery: true });
    if (is(`(Embalm|Eternalize)${PRICE}`)) {
      const as = { types: ["Zombie"], color: [found[1] === "Embalm" ? "W" : "B"], ...(found[1] === "Eternalize" && { power: "4", toughness: "4" }) };
      return made(paid(found[2], { exile: "self" }), [{ do: "copy", on: "self", n: 1, as }], { ...grave, sorcery: true });
    }
    if (is(`Outlast${PRICE}`)) return made(paid(found[1], { tap: true }), [{ do: "count", n: 1, kind: "+1/+1", on: "self" }], { sorcery: true });
    if (is(`Level up${PRICE}`)) return made(paid(found[1]), [{ do: "count", n: 1, kind: "level", on: "self" }], { sorcery: true });
    if (is(`${SIGNS}: Level (\\d)`))
      return made(paid(found[1]), [{ do: "count", n: found[2] === "2" ? 2 : 1, kind: "level", on: "self" }], {
        sorcery: true,
        if: { counters: "level", least: found[2] === "2" ? 0 : found[2] - 1, most: found[2] === "2" ? 0 : found[2] - 1 },
      });
    if (is("Station"))
      return [{
        cost: { tapOther: { choose: { ...CREATURES, tapped: false }, side: "mine", n: 1, other: true } },
        does: [{ do: "count", n: { of: "power", on: { paid: "tapOther" } }, kind: "charge", on: "self" }],
        sorcery: true,
      }];
    if (is("Crew (\\d+)")) return [{ cost: CREW(Number(found[1])), does: [{ do: "become", on: "self", types: ["Artifact", "Creature"], turn: true }], crew: true }];
    if (is("Saddle (\\d+)")) return [{ cost: CREW(Number(found[1])), does: [{ do: "give", words: ["saddled"], on: "self" }], sorcery: true }];
    if (is(`Plot${PRICE}`)) return made(paid(found[1]), [{ do: "exileIt", on: "self" }], { ...hand, sorcery: true });
    if (is(`Dredge (\\d+)`)) return [{ cost: { mill: Number(found[1]) }, does: [{ do: "recall", on: "self" }], ...grave, instead: "draw" }];
    if (is(`${SIGNS}: (?:Adapt|Monstrosity) (\\d+|X)`)) {
      const n = found[2] === "X" ? { x: true } : Number(found[2]),
        adapt = /: Adapt/.test(line);
      return made(paid(found[1]), [{ do: "count", n, kind: "+1/+1", on: "self" }], adapt ? { if: { counters: "+1/+1", most: 0 } } : { ever: true });
    }
    return null;
  }
  const CREATURES = { types: [["Creature"]] };
  /* The abilities that can be pressed: { cost, does, may, modes, zone, sorcery, once, ever, if,
   * only, less, says }. `zone` is from where, when it is not the table. */
  function pressesOf(text, name, type = "") {
    const found = [];
    if (/\b(?:Instant|Sorcery|Room)\b/.test(type)) return pressesOfHand(text, name);
    const lines = linesOf(text);
    let stage = null;
    for (let at = 0; at < lines.length; at++) {
      const now = stageOf(lines[at]),
        whole = lines[at];
      const isLevel = now && /: Level \d$/.test(whole);
      if (now) stage = now.stage;
      const says = now && !isLevel ? now.rest : whole;
      if (!says) continue;
      const read = pressOf(says, name, type, lines, at);
      for (const each of read) {
        const on = stage && !isLevel ? { ...stage } : null;
        // Two things to ask for: the stage goes in the first place, and the other in its words.
        if (on && each.if) (each.only = [each.only, says].filter(Boolean).join(" ")), delete each.if;
        found.push({ ...each, ...(on && { if: on }), says: whole });
      }
    }
    return found;
  }
  // Of an instant or a sorcery only what is done from the hand or from the graveyard is one.
  const pressesOfHand = (text, name) =>
    linesOf(text).flatMap((says, at, lines) => pressOf(says, name, "", lines, at).filter(({ zone }) => zone).map((each) => ({ ...each, says })));
  function pressOf(says, name, type, lines, at) {
    const quotes = [],
      // "Channel — {2}, Discard this card: ...": a name, and never a condition of its own.
      line = lineOf(says, name, quotes)
        .replace(SAYS_NOTHING, "")
        .replace(/^(?:Descend \d|[A-Z][^—:«•{}\d]{1,50}) — (?=[^:«•]+: )/, (all) => (/^(?:Boast|Exhaust|Power-up|Max speed|Solved|Renew) /.test(all) ? all : "")),
      about = { itself: itselfOf(name), quotes, own: true, opens: true },
      [, special, plain] = /^(Boast|Exhaust|Power-up|Renew|Max speed|Solved) — (.+)$/.exec(line) || [, null, line],
      equip = equipOf(plain, about) || wordOf(plain, about);
    if (equip) return equip.map((each) => ({ ...each, ...(special === "Exhaust" && { ever: true }) }));
    const loyal = /\bPlaneswalker\b/.test(type) && LOYALTY.exec(plain),
      [, paid, rest] = loyal || /^([^:«•]+): (.+)$/.exec(plain) || [];
    if (!rest || /^(?:When|Whenever|At the|As |If )/.test(paid)) return [];
    // "{3}, {T} or {B}, {T}" is one ability that can be paid for in two ways.
    const [, one, other] = (!loyal && /^((?:\{[^}]+\})+, \{T\}) or ((?:\{[^}]+\})+, \{T\})$/.exec(paid)) || [];
    if (one) return [one, other].flatMap((way) => pressOf(says.replace(paid, way), name, type, lines, at));
    // X is what the person says it is, wherever the cost has it.
    if (loyal ? loyal[2] === "X" : /\bX\b/.test(paid)) about.x = { x: true };
    let cost;
    if (loyal) {
      const by = loyal[1] && loyal[1] !== "+" ? -1 : 1;
      cost = { loyalty: loyal[2] === "X" ? { x: true, times: by } : by * Number(loyal[2]) || 0 };
    } else cost = costOf(paid, about);
    if (!cost) return [];
    const [left, limits] = limitsOf(loyal ? loyal[3] : rest, about);
    // Once it was paid with, there is nothing left of it on the table.
    if ([cost.sacrifice, cost.exile, cost.discard, cost.bounce].includes("self")) about.gone = about.left = true;
    about.paid = cost;
    if (special === "Boast") Object.assign(limits, { once: true, ...(limits.if ? { only: "it attacked this turn" } : { if: { self: "attacking" } }) });
    if (/^(?:Exhaust|Power-up)$/.test(special)) limits.ever = true;
    if (special === "Power-up") limits.only = [limits.only, "Reduce the cost by its mana cost if it entered this turn."].filter(Boolean).join(" ");
    // The table does not know the speed nor whether a case was solved: the person does.
    if (/^(?:Max speed|Solved)$/.test(special)) limits.only = [special, limits.only].filter(Boolean).join(". ");
    if (special === "Renew") limits.sorcery = true;
    const { zone, ...price } = cost;
    if (CHOOSE[left]) {
      const list = [];
      for (let i = at + 1; i < lines.length && /^• /.test(lines[i]); i++) {
        const own = [],
          read = doesOf(lineOf(lines[i].slice(2), name, own).replace(/^[A-Z][^—.:]{1,40} — /, ""), { ...about, quotes: own });
        list.push({ says: lines[i].slice(2), does: read?.does || null, ...(read?.may && { may: true }) });
      }
      const [least, most] = CHOOSE[left];
      if (!list.some((mode) => mode.does)) return [];
      return [{ cost: price, does: [], modes: { least, most: Math.min(most, list.length), list }, ...limits, ...(zone && { zone }) }];
    }
    const read = doesOf(left, about) || fromHand(left, about);
    if (!read || read.turn) return [];
    // From where it lies: "Return this card from your graveyard to your hand."
    const lies = zone || read.zone || (read.does.some(({ do: what, on }) => /^(?:raise|recall)$/.test(what) && on === "self") && !about.gone && "graveyard");
    // What only makes mana needs nobody to answer it, and cards.js has it already (`makes`).
    if (!loyal && read.does.some((each) => each.do === "mana") && !read.does.some(({ on }) => on?.target)) return [];
    const { zone: _, ...done } = read;
    return [{ cost: price, ...done, ...limits, ...(lies && { zone: lies }) }];
  }
  // "Put this card from your hand onto the battlefield tapped and attacking."
  function fromHand(said) {
    const [, tapped] = /^(?:You may )?[Pp]ut this card from your hand onto the battlefield( tapped)?(?: and attacking)?\.$/.exec(said) || [];
    return /^(?:You may )?[Pp]ut this card from your hand onto the battlefield/.test(said) && (tapped || /battlefield\.$/.test(said)) ? { zone: "hand", does: [{ do: "raise", on: "self", ...(tapped && { tapped: true }) }] } : null;
  }

  // What a face says, or nothing at all, so that most cards stay as small as they were.
  function of(face, type) {
    const own = face.type_line || type,
      spell = spellOf(face.oracle_text, face.name, own),
      presses = pressesOf(face.oracle_text, face.name, own),
      casts = castsOf(face.oracle_text, face.name, own, face.mana_cost);
    return { ...(spell && { spell }), ...(presses.length && { presses }), ...(casts.length && { casts }) };
  }

  return { spellOf, pressesOf, castsOf, stageOf, of, SAYS_NOTHING, LATER, read: doesOf, isLate, joined, priceOf, itselfOf, lineOf, linesOf, one, countOf, capital, COLORS, TYPES, HOSTED, thingOf, tokenOf };
});
