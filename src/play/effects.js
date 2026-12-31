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
 *   pressesOf  the abilities with a cost before a colon, and the ones to equip */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PlayEffects = api;
})(globalThis, function () {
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
    if (cards) ((left = left.replace(/ ?cards?$/, "")), (found.card = true));
    const without = [];
    let narrow = false; // a word that would be of the first of several kinds, or of all of them
    for (;;) {
      if ((cut = /^other /.exec(left))) found.other = true;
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
    if (/^tokens?$| tokens?$/.test(left)) {
      if (kind.token != null) return null;
      ((kind.token = true), (left = left.replace(/ ?tokens?$/, "")), (narrow = true));
    }
    if (without.length) kind.without = without;
    if (!left) return cards || kind.token ? found : null;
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

  // The things an item can be said to be about later, as "it" or "those creatures".
  const HOLDS = /^(?:destroy|exileIt|bounce|raise|recall|damage|pump|give|tap|untap|count|send|search|sacrifice|attach|create)$/,
    SINGLE = /^(?:it|he|she|him|her|that (?:creature|permanent|artifact|enchantment|land|planeswalker|card|token|Equipment|Aura|Vehicle)|the token|the creature)$/,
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
        thing = thingOf(what, about.x),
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
  // The things several texts do, one after the other, each still pointing at its own.
  function joined(lists) {
    const shift = (value, by) => {
      if (Array.isArray(value)) return value.map((each) => shift(each, by));
      if (!value || typeof value !== "object") return value;
      return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, key === "same" ? each + by : shift(each, by)]));
    };
    return lists.reduce((all, list) => [...all, ...shift(list, all.length)], []);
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
    /^(Landfall|Alliance|Constellation|Eerie|Heroic|Enrage|Inspired|Magecraft|Raid|Morbid|Survival|Valiant|Rally|Flurry|Void|Celebration|Battalion|Pack tactics|Eminence|Lieutenant|Coven|Corrupted|Revolt|Delirium|Threshold|Metalcraft|Hellbent|Ferocious|Formidable|Repartee|Infusion|Opus|Disappear|Paradox|Vivid|Domain) — /;
  /* What only matters before it resolves: what it costs, when and from where it is cast. A price
   * that changes what the spell does is told by the spell itself, which is then not read. The
   * ones that change it with no word more, as overload and storm, are not here. */
  const COST = "(?: |—).+",
    ASIDES = [
      /^As an additional cost to cast this spell, .+\.$/,
      /^(?:This spell|~) (?:can't be countered|can't be copied|costs .+ (?:less|more) to cast.*)\.$/,
      /^(?:You may cast (?:this spell|~) (?:as though it had flash|without paying its mana cost).*|If .+, you may cast this spell without paying its mana cost|(?:If .+, )?[Yy]ou may .+ rather than pay this spell's mana cost(?: if .+)?)\.$/,
      /^(?:Cast this spell only .+|Spend only .+ mana on X)\.$/,
      /^(?:Convoke|Delve|Improvise|Undaunted|Assist|Devoid|Split second|Retrace|Jump-start|Flash|Aftermath|Ascend)$/,
      new RegExp(`^(?:Flashback|(?:[A-Z][a-z]+ ?)*[Cc]ycling|Affinity for|Foretell|Madness|Miracle|Suspend|Plot|Emerge|Spectacle|Surge|Prowl|Freerunning|Evoke|Escape|Harmonize|Mayhem|Disturb|Transmute|Splice onto|Escalate)${COST}$`),
      /^When you cycle (?:this card|~), .+$/,
    ],
    CHOOSE = {
      "Choose one —": [1, 1],
      "Choose two —": [2, 2],
      "Choose three —": [3, 3],
      "Choose one or both —": [1, 2],
      "Choose one or more —": [1, Infinity],
      "Choose any number —": [0, Infinity],
      "Choose up to two —": [0, 2],
    },
    // The one who has a commander chooses more, which the table can see.
    LED = /^Choose one\. If you control a commander as you cast this spell, you may choose both instead\.$/;
  /* The whole card, or nothing: { spell: true, does, may, modes, asides }. A mode that is not
   * understood keeps its words and has nothing in `does`. */
  function spellOf(text, name, type = "") {
    if (!/\b(?:Instant|Sorcery)\b/.test(type)) return null;
    const quotes = [],
      itself = (words) => words === "~" || itselfOf(name)(words),
      about = { itself, quotes, spell: true, opens: true, x: { x: true } },
      does = [],
      asides = [];
    let modes = null,
      may = false;
    for (const whole of linesOf(text)) {
      const line = lineOf(whole, name, quotes).replace(SAYS_NOTHING, "");
      if (modes && /^• /.test(line)) {
        const said = line.slice(2).replace(/^[A-Z][^—.:]{1,40} — /, ""),
          read = doesOf(said, about);
        modes.list.push({ says: whole.slice(2), does: read?.does || null, ...(read?.may && { may: true }) });
      } else if (CHOOSE[line] || LED.test(line)) {
        if (modes || does.length) return null;
        const [least, most] = CHOOSE[line] || [1, 1];
        modes = { least, most, ...(!CHOOSE[line] && { led: 2 }), list: [] };
      } else if (ASIDES.some((how) => how.test(line))) asides.push(whole);
      else {
        const read = !modes && !may && doesOf(line, { ...about, prior: does });
        if (!read || read.turn || (read.may && does.length)) return null;
        if (read.may) may = true;
        does.push(...read.does);
      }
    }
    if (modes) {
      modes.most = Math.min(modes.most, modes.list.length);
      if (!modes.list.some((mode) => mode.does)) return null;
    } else if (!does.length) return null;
    return { spell: true, does, ...(may && { may }), ...(modes && { modes }), ...(asides.length && { asides }) };
  }

  /* ---- Abilities with a cost ---- */

  // Where the part that only counts later begins: the levels of a class, of a leveler, of a
  // station.
  const LATER = /^(?:\{[^:]*: Level \d|LEVEL \d|STATION \d|\d+\+)/,
    MANA = /^(?:\{(?:\d+|[WUBRGCXS]|[WUBRG2C]\/[WUBRGP](?:\/P)?)\})+$/;
  /* What is paid: { tap, untap, mana, life, sacrifice, discard, exile, counters, loyalty }, or
   * nothing when a part of it is not known. Cards are told as in `on`. */
  function costOf(said, about) {
    const cost = {};
    for (const part of said.split(", ")) {
      let found;
      const add = (what, value) => cost[what] == null && value && ((cost[what] = value), true),
        is = (how) => (found = how.exec(part));
      const one = (what, words, zone) => {
        if (about.itself(words)) return add(what, "self");
        const on = aimOf(words + (zone && !words.endsWith(zone) ? zone : ""), about, { choose: "any" });
        if (!on?.choose || (on.zone || "") !== (zone ? /hand/.test(zone) ? "hand" : "graveyard" : "")) return false;
        return add(what, { ...on, side: "mine" });
      };
      const known =
        part === "{T}"
          ? add("tap", true)
          : part === "{Q}"
            ? add("untap", true)
            : MANA.test(part)
              ? add("mana", part)
              : is(/^[Pp]ay (\d+) life$/)
                ? add("life", Number(found[1]))
                : is(/^[Ss]acrifice (.+)$/)
                  ? one("sacrifice", found[1])
                  : is(/^[Dd]iscard your hand$/)
                    ? add("discard", { all: {}, side: "mine", zone: "hand" })
                    : is(/^[Dd]iscard (.+ cards?|an? card)$/)
                      ? one("discard", found[1], " from your hand")
                      : is(/^[Ee]xile this card from your graveyard$/)
                        ? add("exile", "self") && ((cost.zone = "graveyard"), true)
                        : is(/^[Ee]xile (.+ from your graveyard)$/)
                          ? one("exile", found[1], " from your graveyard")
                          : is(/^[Ee]xile (.+)$/)
                            ? one("exile", found[1])
                            : is(new RegExp(`^[Rr]emove ${MANY} (\\S+) counters? from (.+)$`)) && about.itself(found[3])
                              ? add("counters", { kind: found[2], n: countOf(found[1]) })
                              : false;
      if (!known) return null;
    }
    return cost;
  }
  /* What is paid is done as any other thing, before the rest. The mana is not: whoever counts it
   * has it in the column. What has to be chosen goes first, so that nothing is paid when the
   * person gives up. */
  function priceOf({ tap, untap, life, sacrifice, discard, exile, counters, loyalty }) {
    const paid = [],
      asked = [],
      go = (what, on) => on && (on.choose ? asked : paid).push({ do: what, on, must: true });
    if (tap) paid.push({ do: "tap", n: 1, on: "self" });
    if (untap) paid.push({ do: "untap", n: 1, on: "self" });
    if (life) paid.push({ do: "lose", n: life, must: true });
    if (counters) paid.push({ do: "count", n: -counters.n, kind: counters.kind, on: "self" });
    if (loyalty) paid.push({ do: "count", n: loyalty, kind: "loyalty", on: "self" });
    go("sacrifice", sacrifice);
    if (discard) (discard.all ? paid : asked).push(discard.all ? { do: "discard", n: 1, how: "all" } : { do: "discard", n: discard.n, how: "choose", on: discard, must: true });
    go("exileIt", exile);
    return [...asked, ...paid];
  }
  const RIDERS = [
      [/ Activate only as a sorcery\.$/, { sorcery: true }],
      [/ Activate only once each turn\.$/, { once: true }],
      [/ Activate only as a sorcery and only once each turn\.$/, { sorcery: true, once: true }],
    ],
    LOYALTY = /^(?:([+−-]?)(\d+|X)): (.+)$/;
  // "Equip {2}", "Equip Knight {1}", "Equip—Pay 3 life."
  function equipOf(line, about) {
    const [, whom, mana, other] = /^Equip (?:([A-Za-z ]+) )?((?:\{[^}]+\})+)$|^Equip—(.+?)\.?$/.exec(line) || [],
      cost = (mana || other) && costOf(mana || other, about),
      thing = thingOf(whom ? (/creature|planeswalker/.test(whom) ? whom : whom + " creature") : "creature");
    if (!cost || !thing || thing.zone || thing.card) return null;
    return { cost, does: [{ do: "attach", on: { target: thing.kind, side: "mine", n: 1 } }], sorcery: true };
  }
  function pressesOf(text, name, type = "") {
    const found = [];
    if (/\b(?:Instant|Sorcery|Room)\b/.test(type)) return found;
    for (const says of linesOf(text)) {
      if (LATER.test(says)) break;
      const quotes = [],
        line = lineOf(says, name, quotes).replace(SAYS_NOTHING, ""),
        about = { itself: itselfOf(name), quotes, own: true, opens: true },
        equip = equipOf(line, about);
      if (equip) {
        found.push({ ...equip, says });
        continue;
      }
      const loyal = /\bPlaneswalker\b/.test(type) && LOYALTY.exec(line),
        [, paid, rest] = loyal || /^([^:«•]+): (.+)$/.exec(line) || [];
      if (!rest) continue;
      let cost,
        left = loyal ? loyal[3] : rest;
      if (loyal) {
        const by = loyal[1] && loyal[1] !== "+" ? -1 : 1;
        cost = { loyalty: loyal[2] === "X" ? { x: true, times: by } : by * Number(loyal[2]) || 0 };
      } else cost = costOf(paid, about);
      if (!cost) continue;
      const rider = {};
      for (const [how, what] of RIDERS) if (how.test(left)) ((left = left.replace(how, "")), Object.assign(rider, what));
      if (/\{X\}/.test(cost.mana || "") || cost.loyalty?.x) about.x = { x: true };
      // Once it was paid with, there is nothing left of it on the table.
      if (cost.sacrifice === "self" || cost.exile === "self") about.gone = about.left = true;
      const read = doesOf(left, about);
      if (!read || read.turn) continue;
      const { zone, ...price } = cost,
        // From where it lies: "Return this card from your graveyard to your hand."
        lies = zone || (read.does.some(({ do: what, on }) => /^(?:raise|recall)$/.test(what) && on === "self") && !about.gone && "graveyard");
      // What only makes mana needs nobody to answer it, and cards.js has it already (`makes`).
      if (!loyal && read.does.some((each) => each.do === "mana") && !read.does.some(({ on }) => on?.target)) continue;
      found.push({ cost: price, ...read, ...rider, ...(lies && { zone: lies }), says });
    }
    return found;
  }

  // What a face says, or nothing at all, so that most cards stay as small as they were.
  function of(face, type) {
    const spell = spellOf(face.oracle_text, face.name, face.type_line || type),
      presses = pressesOf(face.oracle_text, face.name, face.type_line || type);
    return { ...(spell && { spell }), ...(presses.length && { presses }) };
  }

  return { spellOf, pressesOf, of, SAYS_NOTHING, LATER, read: doesOf, isLate, joined, priceOf, itselfOf, lineOf, linesOf, one, countOf, capital, COLORS, TYPES, HOSTED };
});
