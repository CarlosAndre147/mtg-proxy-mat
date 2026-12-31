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
 * { all }, { target } for what is pointed at, { choose } for a choice without target and
 * { same: i } for what the i-th of the list was about.
 *
 * `who` is who does it when it is not the person: "opponents", "each", or { same: i } for the
 * one who has that card. `must` marks what the rest hangs from: "If you do, ...".
 *
 * More of `on`: { came: "card" | "cards" | "player" } is what set the ability off, { linked } the
 * cards that this one exiled before, and zone "among" with { among: { same: i } } the ones that
 * the i-th sent away. `apart: i` is any but what the i-th was about, `single` asks for cards of
 * one graveyard, and a `side` may be a player: { same: i } or { target }.
 * More of `n`: { made: i } for how many the i-th was done to and, with `sum`, how much it came to,
 * { foes }, { domain }, { hues }, { devotion }, { past }, { life }, and { theirs } for the life of
 * each player that it is about.
 *
 * Any item may also have
 *   may, says   the person is asked, with these words
 *   hang        only when the item in that place was done, or with `not` only when it was not
 *   if          a condition of conditions.js, { fits: KIND, on } for what some card is or
 *               { rolled, on } for how a coin fell, or { not } with any of them
 *   by          who deals the damage, when it is not the card
 *   divide      `n` is shared among what is pointed at
 *   stays, turn whether it lasts, or only for the turn
 *   pick        the place of the `name` whose color or type it uses
 *
 * What is done besides drawing, destroying and the like
 *   hand { says }                  the table cannot do it, and the person is told with these words
 *   point { on }                   only chooses, for what comes after it
 *   name { what }                  a "color" or a "type" of creature
 *   either { list: [{ says, does }] }   one of them, whose places go on from its own
 *   pay { mana | life | energy }
 *   later { at, of, does }         waits for "end", "myEnd", "upkeep", "anyUpkeep", "combatEnd", or
 *                                  for this card ("leaves") or that one ("lost") to go away
 *   copy { on, n, as, tapped }  clone { on, onto }  again { on, n }    a token, the card itself that
 *                                  becomes another, and a spell that is done once more
 *   become { on, types, pt, colors, set, turn }   `set` takes the place of what it was
 *   control { on, until }  fight { on, with }  phase  flip
 *   double { on, kind }  clear { on, kind }  pass { by, on, kind, n }   counters, all kinds without
 *                                  `kind`, and `pass` puts the ones of a card on another
 *   pump { twice }                 "power" or "both" doubled, or "switch"
 *   counter { on, unless }         a spell of this table
 *   reveal { n }  dig { n, take, to, rest, mixed, reveal }  until { kind, to, rest, mixed }
 *   discover { n }  manifest  put { from, n, to, upTo }  tuck { on | zones }  poison  roll { sides }
 * The places of other items are in the keys of PLACED, which move with the list.
 *
 *   spellOf    an instant or a sorcery, whole
 *   pressesOf  the abilities with a cost before a colon, and the ones to equip */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PlayEffects = api;
})(globalThis, function () {
  "use strict";
  const NUMBERS = ["", "a", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen"],
    MANY = "(an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|\\d+)",
    // The same, or a number that the text does not print.
    MUCH = "(an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|\\d+|X|(?:twice )?that (?:many|much))";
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
    "indestructible|shroud|infect|wither|fear|intimidate|shadow|skulk|horsemanship|banding|(?:plains|island|swamp|mountain|forest)walk)";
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
      [/ (?:an opponent controls|your opponents control|each opponent controls|you don't control)$/, "theirs"],
      // Whoever was named before, or came with the moment.
      [/ defending player controls$/, "theirs"],
      [/ (?:that player|that opponent|they) controls?$/, "them"],
      [/ target player controls$/, "target player"],
      [/ target opponent controls$/, "target opponent"],
    ],
    PLACES = [
      [/ (?:from|in) your graveyard$/, "graveyard", "mine"],
      [/ (?:from|in) (?:a graveyard|graveyards|any graveyard|all graveyards)$/, "graveyard", "any"],
      [/ (?:from|in) (?:an opponent's graveyard|your opponents' graveyards)$/, "graveyard", "theirs"],
      [/ (?:from|in) your hand$/, "hand", "mine"],
      [/ (?:from|in) defending player's graveyard$/, "graveyard", "theirs"],
      [/ (?:from|in) that player's graveyard$/, "graveyard", "them"],
      [/ from a single graveyard$/, "graveyard", "single"],
      [/ (?:from|in) target player's graveyard$/, "graveyard", "target player"],
      [/ (?:from|in) target opponent's graveyard$/, "graveyard", "target opponent"],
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
    if (take(/ other than (?:~|this [a-z]+)$/)) found.other = true;
    for (let again = true; again; ) {
      again = false;
      for (const [how, zone, side] of PLACES) if (!found.zone && !found.side && take(how)) (Object.assign(found, { zone, side }), (again = true));
      for (const [how, side] of SIDES) if (!found.zone && !found.side && take(how)) ((found.side = side), (again = true));
      if (!found.side && take(/ on the battlefield$/)) ((found.side = "any"), (again = true));
      if (!kind.color && take(/ that(?:'s|'re| is| are) one or more colors$/)) ((kind.color = Object.values(COLORS)), (again = true));
      if (!kind.chosen && take(/ (?:of (?:the chosen|that) |that(?:'s|'re| is| are) (?:the chosen|that) )(type|color)$/)) ((kind.chosen = cut[1]), (again = true));
      if (!kind.name && keep(/^((?:.+ )?cards?|.+ tokens?|(?:.+ )?(?:creature|artifact|permanent)s?) named ([A-Z~](?:[^«",]|, (?![a-z]))*)$/)) ((kind.name = cut[2]), (again = true));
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
    if (found.side === "single") ((found.side = "any"), (found.single = true));
    if (take(/ that attacked this turn$/)) kind.attacked = true;
    const cards = / cards?$|^cards?$/.test(left);
    if (cards !== ["graveyard", "hand"].includes(found.zone || "") && !(cards && !found.zone && !found.side)) return null;
    // With a space after it, "green card" has its color to be read as in "green creature card".
    if (cards) ((left = left.replace(/ ?cards?$/, "").replace(/.$/, "$& ")), (found.card = true));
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
    left = left.trimEnd();
    if (left === "historic") {
      if (narrow) return null;
      kind.types = [["Artifact"], ["Legendary"], ["Saga"]];
      return found;
    }
    if (/^tokens?$| tokens?$/.test(left)) {
      if (kind.token != null) return null;
      ((kind.token = true), (left = left.replace(/ ?tokens?$/, "")), (narrow = true));
    }
    if (without.length) kind.without = without;
    if (!left) return cards || kind.token != null ? found : null;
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

  /* The same in the middle of a text: "that player controls" is of whoever was named, "of the
   * chosen type" of the type that was, and a size may be compared with something that is counted. */
  const COMPARED = /^(.+?) with (power|toughness|mana value) (less than or equal to|greater than or equal to|equal to|less than|greater than) (.+?)((?: (?:you control|an opponent controls|you don't control|your opponents control|from your graveyard|from a graveyard|from your hand))?)$/;
  function seen(said, about, isAll = false) {
    const [, start, what, how, than, tail] = COMPARED.exec(said) || [];
    const thing = thingOf(start ? start + tail : said, about.x, isAll);
    if (!thing) return null;
    if (start) {
      const n = than === "X" ? about.x : measureOf(than, about),
        by = how === "less than" ? -1 : how === "greater than" ? 1 : 0,
        key = MEASURES[what];
      if (!n || typeof n === "number" || (n.plus && by) || thing.kind[key] || /among|counters? on/.test(than)) return null;
      const end = by ? { ...n, plus: by } : n;
      thing.kind[key] = { ...(!/less/.test(how) && { least: end }), ...(!/greater/.test(how) && { most: end }) };
    }
    if (thing.side === "them") {
      const i = (about.prior || []).findLastIndex(points);
      if (i >= 0) thing.side = { same: i };
      else if (about.player) thing.side = "theirs";
      else return null;
    } else if (/^target/.test(thing.side || "")) thing.side = { target: thing.side.slice(7) };
    const { chosen } = thing.kind;
    if (chosen) {
      const i = (about.prior || []).findLastIndex((each) => each.do === "name" && each.what === chosen);
      if (i < 0 && (about.spell || about.gone)) return null;
      thing.kind.chosen = i < 0 ? { what: chosen } : { what: chosen, pick: i };
    }
    return thing;
  }

  // The things an item can be said to be about later, as "it" or "those creatures".
  const HOLDS =
      /^(?:destroy|exileIt|bounce|raise|recall|damage|pump|give|tap|untap|count|send|search|sacrifice|attach|create|copy|point|become|control|double|phase|flip|clear|fight|mill|exile|reveal|discard|dig|until|counter|tuck|manifest)$/,
    // Of these it is a card that is not on the table, and only some things are said of one.
    AWAY = /^(?:mill|exile|reveal|discard|dig|until|counter|tuck)$/,
    ASIDE = /^(?:draw|gain|lose|drain|treat|burn|hurt|look|player|shuffle|helper|mana|poison|pay|name|roll|later|proliferate|put)$/,
    SINGLE = /^(?:it|he|she|him|her|that (?:creature|permanent|artifact|enchantment|land|planeswalker|card|token|spell|Equipment|Aura|Vehicle)|the (?:token|creature|(?:exiled|milled|revealed|discarded) card))$/,
    SEVERAL = /^(?:they|them|those (?:creatures|permanents|artifacts|lands|cards|tokens)|the (?:tokens|(?:exiled|milled|revealed|discarded) cards)|each of (?:them|those (?:creatures|permanents|tokens))|all those cards)$/;
  // Whether an item is about one card only.
  function isAlone(prior, i) {
    const { do: what, on, n, take } = prior[i];
    if (what === "until") return true;
    if (what === "dig") return take.n === 1;
    if (what === "copy") return n === 1 && isSingle(on, prior);
    if (/^(?:create|search|mill|exile|reveal|discard|manifest)$/.test(what)) return n === 1;
    return isSingle(on, prior);
  }
  function isSingle(on, prior) {
    if (on?.same != null) return !prior[on.same] || isAlone(prior, on.same);
    if (on?.came) return on.came === "card";
    return on === "self" || on === "host" || on?.n === 1;
  }
  /* The last thing that was named before, as an index in the list, or "self" and "host". Nothing
   * when the words do not agree with it, or when what came before has no card of its own. */
  function backTo(words, { prior, own, came }, off = false) {
    const single = SINGLE.test(words);
    if (!single && !SEVERAL.test(words)) return null;
    for (let i = prior.length - 1; i >= 0; i--) {
      const { do: what, on, who } = prior[i];
      if (ASIDE.test(what)) continue;
      if (what === "damage" && (who || isPlayer(on))) continue;
      // "The exiled card" is of the last thing only when that one exiled it.
      const [, way] = /^the (exiled|milled|revealed|discarded) cards?$/.exec(words) || [];
      if ((words === "that spell") !== (what === "counter") || (way && !(way === "revealed" ? what === "reveal" : WAYS[way].includes(what)))) return null;
      if (on === "self" && /^that /.test(words) && !own) continue;
      if (!HOLDS.test(what) || who || isPlayer(on) || (AWAY.test(what) && !off)) return null;
      if (isAlone(prior, i) !== single || (what === "send" && !on)) return null;
      if (/^(?:copy|dig|until|mill|exile|reveal|discard)$/.test(what)) return { same: i };
      return on === "self" || on === "host" || on?.same != null || on?.came ? on : { same: i };
    }
    if (own && /^(?:it|he|she|him|her|they|them)$/.test(words)) return "self";
    /* The one that the moment was about: "Whenever another creature you control enters, it gains
     * haste." Of a spell only some things are said, and of the two that met in a block only "that
     * creature" says which one it is. */
    if (came === "spell") return off && /^(?:it|that spell)$/.test(words) ? { came: "card" } : null;
    if (words === "that spell" || !came) return null;
    if (came === "that") return !prior.length && /^that (?:creature|permanent)$/.test(words) ? { came: "card" } : null;
    return single === (came === "one") ? { came: single ? "card" : "cards" } : null;
  }
  const isPlayer = (on) => (typeof on?.target === "string" && on.target !== "any") || on?.came === "player",
    // Whether an item points at a player, to be "that player" later.
    points = ({ on, who }) => isPlayer(on) || isPlayer(who);

  /* Which cards some words are about, as `on` has them. `choose` allows a choice without target,
   * and `plural` the ones that are all of them with no word that says it: "creatures you control
   * get +1/+1". */
  const AMONG = "(?:them|those cards|the (?:milled|exiled|revealed|discarded) cards|the cards (?:milled|exiled|revealed|discarded) this way|cards (?:milled|exiled|revealed|discarded) this way)";
  function aimOf(said, about, { choose = false, plural = false, off = false } = {}) {
    const words = said.replace(/^each of (?=up to |two |three |X |any number )/, "").replace(/^one or two target/, "up to two target");
    if (about.itself(words) || (about.own && words === "this card")) return about.gone ? null : "self";
    if (HOSTED.test(words)) return about.spell ? null : "host";
    const back = backTo(words, about, off);
    if (back) return back === "self" && about.gone ? null : back;
    /* "The exiled card", where another ability of the same card sent it away: the table keeps which
     * card each one was exiled by. */
    const [, exiler] = /^(?:all|each) cards? exiled with (.+)$/.exec(words) || [];
    if (off && !about.spell && (exiler ? exiler === "it" || about.itself(exiler) : /^the exiled cards?$/.test(words)) && !about.prior.some((each) => /^exile/.test(each.do))) return { linked: true };
    // "Choose target creature you control and target creature you don't control": which of the two.
    const [, whose] = /^the creature (you control|you don't control|an opponent controls)$/.exec(words) || [];
    if (whose) {
      const mine = whose === "you control",
        i = about.prior.findLastIndex(({ do: what, on }) => what === "point" && on.n === 1 && !on.upTo && on.side === (mine ? "mine" : "theirs"));
      return i >= 0 ? { same: i } : null;
    }
    let found = off && new RegExp(`^(?:(all)|(up to )?${MUCH}|(any number of)) (.*?cards?|permanents?|creatures?) from among ${AMONG}$`).exec(words);
    if (found) {
      const [, all, upTo, many, any, what] = found,
        i = about.prior.findLastIndex((each) => AWAY.test(each.do) || each.do === "exileIt"),
        thing = thingOf(/cards?$/.test(what) ? what : what + " card", about.x),
        n = any || all ? 99 : numberOf(many, about);
      if (i < 0 || about.prior[i].who || isPlayer(about.prior[i].on) || !thing || thing.zone || thing.side || thing.other || !n) return null;
      const some = { side: "any", zone: "among", among: { same: i } };
      return all ? { all: thing.kind, ...some } : { choose: thing.kind, ...some, n, ...((upTo || any) && { upTo: true }) };
    }
    found = new RegExp(`^(?:(up to )?${MUCH} |(any number of ))?(other |another )?target (.+)$`).exec(words);
    if (found) {
      const [, upTo, many, any, other, what] = found,
        thing = seen(what, about),
        n = any ? 99 : many ? numberOf(many, about) : 1;
      // Other than the last one, which is not kept.
      // "Another target creature" after one that was pointed at is any but that one.
      const apart = other ? about.prior.findLastIndex(({ on }) => on?.target && !isPlayer(on)) : -1;
      if (!thing || !n || (other && apart < 0 && about.spell) || thing.other || (thing.card && !thing.zone) || thing.side?.target) return null;
      return { target: thing.kind, side: thing.side || "any", ...(thing.zone && { zone: thing.zone }), n, ...((upTo || any) && { upTo: true }), ...(thing.single && { single: true }), ...(other && (apart >= 0 ? { apart } : { other: true })) };
    }
    found = /^(?:(all|each) )?(.+)$/.exec(words);
    const [, all, what] = found;
    if (all || (plural && /s\b/.test(what) && !/^an? /.test(what))) {
      const thing = seen(what.replace(/^the /, ""), about, true);
      if (thing && !thing.kind.blocking && !(thing.card && !thing.zone)) {
        const { kind, side = "any", zone, other } = thing;
        if (other && about.spell) return null;
        if (side === "mine" && !zone && JSON.stringify(kind) === '{"types":[["Creature"]]}') return other ? "others" : "each";
        return { all: kind, side, ...(zone && { zone }), ...(other && { other }) };
      }
    }
    if (!choose) return null;
    found = new RegExp(`^(?:(up to )?${MUCH} |(another) )(.+)$`).exec(words);
    if (!found) return null;
    const thing = seen(found[4], about),
      n = found[3] ? 1 : numberOf(found[2], about),
      other = !!(found[3] || thing?.other);
    if (!thing || !n || (other && about.spell) || thing.side === "theirs" || typeof thing.side === "object" || (thing.card && !thing.zone)) return null;
    if (thing.side !== "mine" && choose !== "any") return null;
    return { choose: thing.kind, side: thing.side || "any", ...(thing.zone && { zone: thing.zone }), n, ...(found[1] && { upTo: true }), ...(other && { other: true }) };
  }

  /* ---- How many ---- */

  /* "Target creature gets +X/+X, where X is its power": after somebody else was named in the same
   * breath, "it" is not known to be the card, and `dim` says so. */
  const beside = (on, about) => (on === "self" ? about : { ...about, dim: true });

  // "two", "X", "that many".
  function numberOf(word, about) {
    const { x, that } = about;
    if (word === "X") return x ?? null;
    const [, twice, much] = /^(twice )?that (many|much)$/.exec(word) || [];
    if (much) {
      const n = thatOf(much, about) || (that && { that: true });
      return n ? { ...n, ...(twice && { times: 2 }) } : null;
    }
    return countOf(word) || null;
  }
  const VARIES = ({ n, on, how }) => typeof n === "object" || on?.n === 99 || typeof on?.n === "object" || !!on?.all || on?.upTo || how === "all";
  /* "Discard any number of cards, then draw that many": as many as the last thing was done to.
   * With a number of the moment as well, only one that varies can be meant. */
  function thatOf(much, { prior, that }) {
    const i = prior.length - 1,
      last = prior[i];
    if (!last || (that && !VARIES(last))) return null;
    if (last.who || isPlayer(last.on)) return null;
    if (much === "much") return /^(?:damage|gain|lose|drain|burn)$/.test(last.do) ? { made: i, sum: true } : null;
    return /^(?:discard|sacrifice|exileIt|destroy|bounce|recall|mill|put|tap|untap|send|tuck)$/.test(last.do) ? { made: i } : null;
  }
  // "creature you control", "cards in your hand", "+1/+1 counters on it": what there is to count.
  const WAYS = { discarded: ["discard"], destroyed: ["destroy"], exiled: ["exile", "exileIt"], sacrificed: ["sacrifice"], milled: ["mill"], tapped: ["tap"], untapped: ["untap"], returned: ["bounce", "recall", "raise"], "put into your graveyard": ["mill", "discard"] };
  // The last thing before this one that was done that way: "each creature destroyed this way".
  const wayOf = (way, { prior }) => prior.findLastIndex((each) => WAYS[way]?.includes(each.do) && !each.who && !isPlayer(each.on));
  function countable(said, about) {
    const [, kind, where] = /^(\S+(?: strike)?) counters? on (.+)$/.exec(said) || [];
    if (kind) {
      const on = !(about.dim && where === "it") && whomOf(where, about);
      return on && isOne(on, about) ? { of: "counters", on, kind } : null;
    }
    const [, what, way] = /^(.+?) (discarded|destroyed|exiled|sacrificed|milled|tapped|untapped|returned|put into your graveyard) this way$/.exec(said) || [];
    if (way) {
      const i = wayOf(way, about),
        thing = i >= 0 && thingOf(what, about.x, true);
      if (!thing || thing.side || thing.zone || thing.other) return null;
      return { made: i, ...(Object.keys(thing.kind).length && what !== "creatures" && what !== "creature" && { kind: thing.kind }) };
    }
    if (/^opponents?(?: you have)?$/.test(said)) return { foes: true };
    if (/^basic land types? among lands you control$/.test(said)) return { domain: true };
    if (/^colors? among permanents you control$/.test(said)) return { hues: true };
    const [, spells] = /^((?:\S+ )*)spells? you(?:'ve)? cast this turn$/.exec(said) || [];
    if (spells === "") return { past: "cast" };
    if (/^cards? you(?:'ve)? drawn this turn$/.test(said)) return { past: "drew" };
    const thing = seen(said, about, true);
    if (!thing?.side || thing.side?.target || thing.kind.attacking || thing.kind.blocking || (thing.other && about.spell)) return null;
    return { count: thing.kind, side: thing.side, ...(thing.zone && { zone: thing.zone }), ...(thing.other && { other: true }) };
  }
  const isOne = (on, { prior }) => on === "self" || on === "host" || (on.same != null && (on.same < 0 || isAlone(prior, on.same))) || on.came === "card";
  const MEASURES = { power: "power", toughness: "toughness", "mana value": "mv" };
  /* Whose the size is, which is also asked of a card that is gone: what it had there is known. */
  function whomOf(words, about) {
    const [, way] = /^the (sacrificed|discarded|exiled|destroyed|milled) (?:creature|card|permanent|artifact|land)$/.exec(words) || [];
    if (way) {
      const i = wayOf(way, about);
      if (i >= 0) return { same: i };
      // One that was the price, which is done right before this (priceOf).
      const paid = about.price && priceOf(about.price),
        at = paid ? paid.findLastIndex((each) => WAYS[way].includes(each.do) && each.on?.n === 1) : -1;
      return at >= 0 ? { same: at - paid.length } : null;
    }
    if (about.itself(words) || (words === "it" && about.own && backTo("it", about, true) === "self")) return "self";
    return aimOf(words, about, { off: true });
  }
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
    if (is(/^that (?:much|many)$/)) return numberOf(said, about);
    if (is(/^the (?:total )?(?:amount of )?(?:life lost|life gained|damage dealt) this way$/)) {
      const i = about.prior.length - 1;
      return i >= 0 && /^(?:lose|drain|gain|damage|burn)$/.test(about.prior[i].do) ? { made: i, sum: true } : null;
    }
    if (is(/^(?:the amount of )?life you(?:'ve)? (gained|lost) this turn$/)) return { past: found[1] + "Life" };
    if (is(/^your life total$/)) return { life: true };
    if (is(new RegExp(`^your devotion to (${COLOR})(?: and (${COLOR}))?$`))) return { devotion: [found[1], found[2]].filter(Boolean).map((word) => COLORS[word]) };
    if (is(/^the result$/)) {
      const i = about.prior.findLastIndex((each) => each.do === "roll");
      return i >= 0 ? { made: i, sum: true } : null;
    }
    if (is(/^the number of (.+)$/)) return countable(found[1], about);
    if (is(/^(its|.+?'s?) (power|toughness|mana value)$/)) {
      const whose = found[1] === "its" ? "it" : found[1].replace(/'s?$/, ""),
        on = !(about.dim && whose === "it") && whomOf(whose, about);
      if (!on || !isOne(on, about)) return null;
      return { of: MEASURES[found[2]], on };
    }
    if (is(/^the (greatest|highest|total) (power|toughness|mana value) (?:among|of) (.+)$/)) {
      const thing = seen(found[3].replace(/^other /, ""), about, true);
      if (!thing?.side || thing.side.target || thing.kind.attacking || (/^other /.test(found[3]) && about.spell)) return null;
      if (/^other /.test(found[3])) return { [found[1] === "total" ? "sum" : "most"]: MEASURES[found[2]], count: thing.kind, side: thing.side, other: true };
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

  const WHO = "you|each player|each opponent|your opponents|each other player|target player|target opponent|that player|that opponent|they|defending player|its controller|its owner|that (?:creature|permanent|artifact|enchantment|land|planeswalker|spell)'s (?:controller|owner)",
    DOES = "draw|mill|discard|sacrifice|gain|lose|create|get|shuffle";
  // { } for the person, { who } or { on } for the others, and nothing when it is not known who.
  function playerOf(words, about) {
    if (words === "you") return {};
    if (/^(?:each opponent|your opponents|each other player)$/.test(words)) return { who: "opponents" };
    if (words === "each player") return { who: "each" };
    if (/^target (?:player|opponent)$/.test(words)) return { on: { target: words.slice(7), n: 1 } };
    if (/^(?:that player|that opponent|they|defending player)$/.test(words)) {
      const i = about.prior.findLastIndex(points);
      if (i >= 0) return { on: { same: i } };
      // One of the opponents, and the person knows which.
      if (words === "defending player") return { on: { target: "opponent", n: 1 } };
      return about.player ? { on: { came: "player" } } : null;
    }
    const [, whose, part] = /^(?:its|(that \w+)'s) (controller|owner)$/.exec(words) || [];
    if (!part) return null;
    // "Counter target spell. Its controller creates a 2/2 Bird."
    const at = about.prior.findLastIndex((each) => !ASIDE.test(each.do));
    if (about.prior[at]?.do === "counter" && (!whose || whose === "that spell")) return { who: { same: at } };
    const back = backTo(whose || "it", about, true);
    return back?.same != null ? { who: { same: back.same } } : back?.came ? { who: { came: "card" } } : null;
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
    if (/^(?:poison)$/.test(what) && !whose && !on) return null;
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
    // A role goes on a creature, and says so in another way.
    if (plain) return / Role$/.test(plain) ? null : { name: plain };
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
    // The attack is over when the table hears of it: they come tapped, and the rest is said.
    const [whole, , sent] = /^(.+?)( that(?:'s|'re| is| are) tapped and attacking(?: (?:that player|that opponent|that player or a planeswalker they control))?| tapped and attacking)$/.exec(said) || [];
    if (whole) {
      const some = createOf(said.slice(0, -sent.length), about, player);
      return some && [...[some].flat().map((each) => ({ ...each, tapped: true })), { do: "hand", says: capital(said) + "." }];
    }
    const made = (n, tapped, what) => {
      const token = n && tokenOf(what, quotes);
      return token && { do: "create", n, token, ...(tapped && { tapped: true }), ...player };
    };
    // "create a token that's a copy of that creature, except it has haste"
    if (is(`create ${MUCH} (tapped )?tokens? that(?:'s|'re| are) (?:a )?cop(?:y|ies) of (.+?)(?:,? except (.+))?`)) {
      const n = numberOf(found[1], about),
        on = whomOf(found[3], about),
        as = found[4] && exceptOf(found[4]);
      if (!n || !on || on.zone === "hand" || as === null || player.who || player.on) return null;
      return { do: "copy", on, n, ...(as && { as }), ...(found[2] && { tapped: true }) };
    }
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
  // What a copy has that the card does not: "it isn't legendary and has haste".
  function exceptOf(said) {
    const as = {},
      left = said.replace(/^(?:the tokens?|it|they|that token)(?='s|'re| )/, "").replace(/(,? and|,) (?:the tokens?|it|they)(?='s|'re| )/g, "$1");
    for (const each of left.split(/,? and (?=(?:has|have|is|are|isn't|aren't|not)\b|'s|'re)|, /)) {
      const plain = each.trim().replace(/^(?:'s|'re|is|are) /, "is ");
      let found;
      if (/^(?:is not|isn't|aren't) legendary$/.test(plain)) as.nonlegendary = true;
      else if ((found = new RegExp(`^(?:has|have) (${GIVEN}(?:(?:, and |, | and )${GIVEN})*)$`).exec(plain))) as.words = [...(as.words || []), ...found[1].split(/, and |, | and /)];
      else if ((found = /^is (?:an? )?(?:(\d+)\/(\d+)(?: |$))?(.*?)( in addition to its other (?:colors and )?(?:creature )?types)?$/.exec(plain))) {
        const kinds = found[3] ? formOf(found[3].replace(/ creatures?$/, " creature")) : { types: [] };
        if (!kinds || (!found[1] && !found[4]) || (found[3] && !found[4] && !found[1])) return null;
        // Its types instead of the ones of the card would need the rest of the card to go as well.
        if (kinds.colors && !/colors and/.test(found[4] || "") && found[4]) return null;
        if (found[1]) Object.assign(as, { power: found[1], toughness: found[2] });
        if (kinds.types.length) Object.assign(as, { types: kinds.types, ...(!found[4] && { set: true }) });
        if (kinds.colors) as.colors = kinds.colors;
      } else return null;
    }
    return as;
  }
  // "red Dragon creature", "artifact", "Zombie": { types, colors }, or nothing.
  function formOf(said) {
    const [, colors, rest] = new RegExp(`^((?:colorless|${COLOR})(?:(?:, and |, | and )${COLOR})*)(?: (.+))?$`).exec(said) || [, null, said],
      types = [];
    for (const word of (rest || "").split(" ").filter(Boolean)) {
      if (/^(?:creature|artifact|enchantment|land)s?$/.test(word)) types.push(capital(word.replace(/s$/, "")));
      else if (/^(?:legendary|snow|basic)$/.test(word)) types.push(capital(word));
      else if (/^[A-Z][A-Za-z'-]+$/.test(word)) types.push(one(word));
      else return null;
    }
    const tint = colors && colorsOf(colors);
    if (colors && !tint) return null;
    return { types, ...(colors && { colors: tint }) };
  }
  // Life, cards of the library and of the hand, tokens, counters of the player: what anybody can
  // be told to do.
  function playerDoes(whole, about) {
    // "You and target opponent each draw three cards."
    const [, other, both] = /^you and (target opponent|that player) each (.+)$/.exec(whole) || [];
    if (both) {
      const mine = playerDoes(both, about),
        theirs = mine && playerDoes(`${other} ${both.replace(/^\S+/, "$&s")}`, about);
      return theirs && !Array.isArray(mine) && !Array.isArray(theirs) ? [mine, theirs] : null;
    }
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
    if (!isYou && is("lose half (?:their|your) life, rounded (up|down)")) return item("lose", { theirs: true, half: found[1] });
    if (isYou && is("lose half your life, rounded (up|down)")) return item("lose", { life: true, half: found[1] });
    if (!isYou && is("shuffle their (graveyard|hand|hand and graveyard) into their library")) return { do: "tuck", zones: found[1].split(" and "), ...player };
    if (isYou && is("discard all the cards in your hand")) return { do: "discard", how: "all" };
    if (isYou && is("get ((?:\\{E\\})+)")) return { do: "player", kind: "energy", n: found[1].length / 3 };
    if (isYou && is(`get ${MANY} (experience|rad) counters?`)) return { do: "player", kind: found[2], n: countOf(found[1]) };
    if (is(`get ${MUCH} poison counters?`)) return item("poison", numberOf(found[1], about));
    if (is("discard (?:your|their) hand")) return { do: "discard", how: "all", ...player };
    if (is(`discard ${MUCH} cards?( at random)?`)) return item("discard", numberOf(found[1], about), { how: found[2] ? "random" : "choose" });
    if (isYou && is(`discard (?:up to ${MUCH}|any number of) cards`)) return item("discard", found[1] ? numberOf(found[1], about) : 99, { how: "choose", upTo: true });
    if (is("sacrifice (.+?)(?: of their choice)?")) {
      const [, many, another, what] = new RegExp(`^(?:${MUCH}|any number of|(another)) (.+)$`).exec(found[1]) || [];
      if (what) {
        const thing = seen(what, about),
          any = !many && !another,
          n = any ? 99 : many ? numberOf(many, about) : 1,
          other = !!another || thing?.other;
        if (!thing || thing.zone || thing.card || !n || (thing.side && thing.side !== "mine") || (other && (about.spell || !isYou)) || (any && !isYou)) return null;
        // `on` has what is chosen here, so a player who is pointed at is in `who`.
        return { do: "sacrifice", on: { choose: thing.kind, side: "mine", n, ...(any && { upTo: true }), ...(other && { other: true }) }, ...(player.on ? { who: player.on } : player) };
      }
      const on = isYou && aimOf(found[1], about);
      return on && (on === "self" || on.same != null || on.came || (on.all && on.side === "mine") || on === "each" || on === "others") ? { do: "sacrifice", on } : null;
    }
    if (/^create /.test(said)) return player.on || player.who === "opponents" ? null : createOf(said, about, player);
    return null;
  }
  /* "deals 3 damage to any target", "2 damage to each creature and each player". When it is another
   * one that deals it, `by` says which: "target creature you control deals damage equal to its
   * power to ...". */
  function damageOf(said, about) {
    const [, who, rest] = /^(.+?) deals? (.+)$/.exec(said) || [];
    if (!who) return null;
    const own = about.itself(who) || (about.gone && about.own && who === "it" && !about.prior.length) || (about.left && about.own && who === "it" && !about.prior.length);
    if (!own) {
      const on = aimOf(who, about);
      if (on !== "self") {
        if (!on || !isOne(on.target && on.n === 1 && !on.upTo ? { same: 0 } : on, { prior: on.target ? [{ do: "point", on }] : about.prior }) || on.zone) return null;
        const at = about.prior.length,
          first = on.target ? [{ do: "point", on }] : [];
        let itself = false;
        const by = on.target ? { same: at } : on,
          hits = blowOf(rest.replace(/^damage to itself equal to (.+)$/, "damage equal to $1 to itself").replace(/(?<= to )itself(?= |$)/, () => ((itself = true), "it")), { ...about, prior: [...about.prior, ...first] });
        return hits && (!itself || (on.target && !Array.isArray(hits))) && [...first, ...[hits].flat().map((each) => ({ ...each, by }))];
      }
    }
    return blowOf(rest, about);
  }
  function blowOf(rest, about) {
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`).exec(rest));
    // "3 damage divided as you choose among one, two, or three targets"
    if (is(`${MUCH} damage divided as you choose among (?:one or two|(one, two, or three)|(any number of)) (?:(other) )?(target.*?|)(?:targets)?`)) {
      const [, many, three, any, other, what] = found,
        n = numberOf(many, about),
        on = n && (what !== "targets" && what ? aimOf(what, about) : { target: "any" });
      if (!n || !on || (other && about.spell)) return null;
      return { do: "damage", n, on: { ...on, n: any ? 99 : three ? 3 : 2, upTo: true, ...(other && { other: true }) }, divide: true };
    }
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
      // Other than the one before, or than the card itself.
      const apart = other ? about.prior.findLastIndex(({ on }) => on?.target) : -1;
      if (!count || (other && apart < 0 && about.spell)) return null;
      return { do: "damage", n, on: { target: "any", n: count, ...(upTo && { upTo: true }), ...(other && (apart >= 0 ? { apart } : { other: true })) } };
    }
    found = /^target (player|opponent)( or planeswalker)?$/.exec(said);
    if (found) return { do: "damage", n, on: { target: found[1], n: 1, ...(found[2] && { walkers: true }) } };
    if (/^that player(?: or planeswalker)?$|^(?:them|that opponent|defending player)$|^(?:its|that \w+'s) (?:controller|owner)$/.test(said) && !(said === "them" && backTo("them", about))) {
      const player = playerOf(said.replace(/ or planeswalker$/, "").replace(/^them$/, "they"), about);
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
  // What it cannot do for the turn, as the words that combat.js knows.
  const BOUND = { "can't be blocked": ["unblockable"], "can't block": ["can't block"], "can't attack": ["can't attack"], "can't attack or block": ["can't attack", "can't block"] };
  // "trample and protection from red", with the colors of a protection that is chosen apart.
  function wordsIn(said) {
    const all = [];
    let left = said;
    while (left) {
      const [whole, word] = new RegExp(`^(${GIVEN}|protection from (?:${COLOR}|artifacts|creatures|everything|each color)|hexproof from ${COLOR}|can't be blocked)(?:, and |, | and |$)`).exec(left) || [];
      if (!whole) return null;
      // The horde and the combat have the colors as letters.
      all.push(...(BOUND[word] || [word.replace(new RegExp(`from (${COLOR})$`), (_, color) => "from " + COLORS[color])]));
      left = left.slice(whole.length);
    }
    return all;
  }
  /* "gets +2/+2 and gains trample until end of turn". Without the end of the turn it is only
   * read of an ability given to somebody named before: "It gains haste." (`stays`). */
  function growsOf(whole, about) {
    let turn = about.turn;
    const said = whole.replace(/ until end of turn| this turn(?=$| and )/, () => ((turn = true), "")),
      bound = /^(.+?) (?:each )?(can't be blocked|can't block|can't attack or block|can't attack)$/.exec(said),
      [, whom, does] = /^(.+?) (?:each )?((?:gets?|gains?|has|have) .+)$/.exec(said) || [],
      // "gain trample and get +X/+X"
      rest = does?.replace(/^(gains? .+?),? and (gets? [+-].+)$/, "$2 and $1");
    if (bound && turn) {
      const on = aimOf(bound[1], about, { plural: true });
      return on && !on.zone && !on.choose ? { do: "give", words: BOUND[bound[2]], on } : null;
    }
    if (!whom || / until | this turn/.test(said)) return null;
    // An ability between quotes is for the person to keep in mind.
    const [, plainly, quoted] = turn ? /^(gets? [+-]\S+|gains? .+?)?(?:,? and )?(?:gains? )?«(\d+)»$/.exec(rest) || [] : [];
    if (quoted) {
      const all = plainly && growsOf(`${whom} ${plainly}`, { ...about, turn }),
        first = all && all[0],
        whose = capital(first?.on?.target ? "it" : whom);
      return all && [...all, { do: "hand", says: `${whose} ${/^(?:they|creatures)\b/i.test(whose) ? "gain" : "gains"} "${about.quotes[quoted]}" until end of turn.` }];
    }
    const on = aimOf(whom, about, { plural: true });
    if (!on || on.zone || on.choose || (on.all && on.side.same != null)) return null;
    if (!turn && !(on.same != null && /^gains? /.test(rest))) return null;
    // "Target creature you control gains protection from the color of your choice"
    if (/^gains? protection from the color of your choice$/.test(rest)) {
      const at = about.prior.length;
      return [{ do: "name", what: "color" }, { do: "give", words: ["protection from"], pick: at, on }];
    }
    const [, sizes] = /^(?:has|have) base power and toughness (\d+\/\d+)$/.exec(rest) || [];
    if (sizes) return { do: "become", on, pt: sizes.split("/"), turn: true };
    const [, plus, power, more, tough, each, gives] =
        /^gets? ([+-])(\d+|X)\/([+-])(\d+|X)(?: for each (.+?))?(?:,? and (?:gains?|has|have) (.+)|,? and can't (?:be blocked|block))?$/.exec(rest) || [],
      after = / and (can't be blocked|can't block)$/.exec(rest)?.[1],
      words = gives || after || /^(?:gains?|has|have) (.+)$/.exec(rest)?.[1],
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
      const all = BOUND[words] || wordsIn(words);
      if (!all) return null;
      const same = found.length && typeof on === "object" && on.same == null && !on.came;
      found.push({ do: "give", words: all, on: same ? { same: about.prior.length } : on, ...(!turn && { stays: true }) });
    }
    return found.length ? found : null;
  }
  const scaled = (n, by) => (by === 1 ? n : typeof n === "number" ? n * by : n.plus || n.half ? null : { ...n, times: by * (n.times || 1) });

  // Looking for cards in the library, whose sentence has commas of its own.
  const IT = "(?:it|them|that card|those cards|the card)",
    TOP = new RegExp(`^(.+?), (?:reveal ${IT}, )?then shuffle and put (?:that card|it|the card) on top(?: of (?:it|your library))?$`),
    BOTH = /^(.+?), reveal (?:those cards|them),(?: and)? put one onto the battlefield( tapped)? and the other into your hand, then shuffle$/,
    FOUND = new RegExp(
      `^(.+?)(?:, reveal ${IT},? (?:and )?|, | and )(?:put ${IT} (into your hand|into your graveyard|onto the battlefield(?: under your control)?)|(exile) ${IT})( tapped)?(, discard a card at random)?,? (?:then|and) shuffle$`,
    );
  function searchOf(said, about) {
    const [, both, left] = /^search your library( and\/or graveyard)? for (.+)$/.exec(said) || [];
    if (!left) return null;
    let found = TOP.exec(left),
      to = found && { to: "top" };
    if (!to && (found = BOTH.exec(left))) to = { to: "battlefield", ...(found[2] && { tapped: true }), rest: "hand" };
    if (!to && (found = FOUND.exec(left)))
      to = {
        to: found[3] ? "exile" : /hand/.test(found[2]) ? "hand" : /graveyard/.test(found[2]) ? "graveyard" : "battlefield",
        ...(found[4] && { tapped: true }),
      };
    if (!to || (to.tapped && to.to !== "battlefield")) return null;
    const [, upTo, many, any, what] = new RegExp(`^(?:(up to )?${MUCH}|(any number of)) (.+)$`).exec(found[1]) || [],
      thing = what && seen(what.replace(/ with a basic land type$/, () => ((to.basics = true), "")), about),
      n = thing && (any ? 99 : numberOf(many, about));
    if (!n || !thing.card || thing.side || thing.zone || thing.other || (to.rest && n !== 2)) return null;
    if (to.basics) {
      if (JSON.stringify(thing.kind) !== '{"types":[["Land"]]}') return null;
      thing.kind.types = ["Plains", "Island", "Swamp", "Mountain", "Forest"].map((word) => ["Land", word]);
      delete to.basics;
    }
    const item = { do: "search", kind: thing.kind, n, ...((upTo || any) && { upTo: true }), ...to, ...(both && { graves: true }) };
    return found[5] ? [item, { do: "discard", n: 1, how: "random" }] : item;
  }
  // The same in more than one sentence, as if it was only one.
  const oneSearch = (text) =>
    text
      .replace(/\.$/, "")
      .replace(/\. If you search your library this way, shuffle$/, ", then shuffle")
      .replace(/(, put (?:it|that card) into your hand), then shuffle(?=\.|$)/, "$1, then shuffle")
      .replace(/\. (Put|Reveal|Then|Exile) /g, (_, word) => ", " + word.toLowerCase() + " ");

  /* ---- The first cards of the library ---- */

  const REST = "(?:the rest|the others?|the other cards|all other cards revealed this way|the remaining cards|the cards you didn't put into your hand|those cards that weren't put onto the battlefield|the revealed cards not (?:cast|put into your hand|put onto the battlefield) this way)",
    PLACE = "(on the bottom(?: of your library)?(?: in (?:a random|any) order)?|into your graveyard|into your hand|(?:back )?on (?:the )?top(?: of your library)?(?: in any order)?)",
    TAIL = new RegExp(`^(.+?)(?:\\. (?:then )?put |,? (?:and|then) (?:put )?)${REST} ${PLACE}$`, "i");
  const restOf = (place) => ({
    rest: /bottom/.test(place) ? "bottom" : /graveyard/.test(place) ? "graveyard" : /hand/.test(place) ? "hand" : "top",
    ...(/a random/.test(place) && { mixed: true }),
  });
  /* "Look at the top five cards of your library. You may reveal a creature card from among them and
   * put it into your hand. Put the rest on the bottom of your library in a random order." */
  function digOf(text, about) {
    const [, how, many, left] = new RegExp(`^(look at|reveal) the top ${MUCH} cards of your library(?:\\. |, then |, | and )(.+)\\.$`, "i").exec(text) || [];
    if (!left) return null;
    const n = numberOf(many, about),
      [, body, place] = TAIL.exec(left) || [];
    if (!n) return null;
    if (how === "look at" && /^put them back in any order$/.test(left)) return { do: "look", how: "order", n };
    if (!body) return null;
    const [, may, all, upTo, some, any, what = "", to, tapped] =
      new RegExp(
        `^(you may )?(?:put|reveal) (?:(all)|(up to )?${MUCH}|(any number of))((?: [A-Za-z',/-]+)*?(?: cards?)?(?: with (?:mana value|power|toughness) \\S+(?: or less| or greater)?)?)(?: of (?:them|those cards)| from among (?:them|those cards|the revealed cards)| revealed this way)?(?:(?: and|,) put (?:it|them|that card|those cards|the revealed cards?))? (into your hand|onto the battlefield)( tapped)?$`,
        "i",
      ).exec(body) || [];
    if (!to) return null;
    const plain = what.trim(),
      thing = plain ? /cards?\b/.test(plain) && thingOf(plain, about.x) : { kind: {} },
      count = any || all ? 99 : numberOf(some, about);
    if (!thing || thing.side || thing.zone || thing.other || !count) return null;
    return {
      do: "dig",
      n,
      take: { ...(Object.keys(thing.kind).length && { kind: thing.kind }), n: count, ...((may || upTo || any) && { upTo: true }), ...(all && { all: true }) },
      to: /hand/.test(to) ? "hand" : "battlefield",
      ...(tapped && { tapped: true }),
      ...restOf(place),
      ...(how === "reveal" && { reveal: true }),
    };
  }
  // "Reveal cards from the top of your library until you reveal a creature card. ..."
  function untilOf(text, about) {
    const [, way, , what, left] = /^(reveal|exile) cards from the top of your library until you (reveal|exile) (an? .+? card)\. (.+)\.$/i.exec(text) || [];
    if (!left) return null;
    const thing = thingOf(what.replace(/^an? /, ""), about.x);
    if (!thing || thing.side || thing.zone || thing.other) return null;
    if (way === "exile") return LEAVE.test(lower(left)) ? { do: "until", kind: thing.kind, to: "exile", rest: "exile" } : null;
    const [, to, tapped, place] = new RegExp(`^put (?:that card|it) (into your hand|onto the battlefield)( tapped)?(?:\\. put |,? (?:and|then) (?:put )?)${REST} ${PLACE}$`, "i").exec(left) || [];
    if (!to) return null;
    return { do: "until", kind: thing.kind, to: /hand/.test(to) ? "hand" : "battlefield", ...(tapped && { tapped: true }), ...restOf(place) };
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
      at = (on) => (on?.linked ? "linked" : on?.same != null || on?.came ? "back" : on?.zone === "among" ? "among" : typeof on === "string" ? on : on?.zone || "battlefield"),
      // One that looked, or showed, may be anywhere it is sent to.
      shown = (on) => on?.same != null && /^(?:reveal|mill|exile|discard)$/.test(about.prior[on.same].do),
      // What the same text sent away or showed, which is still where it was.
      comes = (on) => (on.came || /^(?:exileIt|sacrifice|mill|exile|reveal|discard)$/.test(about.prior[on.same].do)),
      sent = (words) => about.itself(words) || words === "this card" || (about.own && /^(?:it|him|her)$/.test(words) && backTo(words, about) === "self");
    if (is("(destroy|exile) (.+)")) {
      const [, way, what] = found,
        graves = way === "exile" && /^(all graveyards|(?:all cards from )?all graveyards|each opponent's graveyard|all opponents' graveyards)$/.exec(what);
      const player = way === "exile" && /^(?:all cards from )?(target player|target opponent|that player|defending player)'s graveyard$/.exec(what);
      if (player) {
        const on = seen(`card from ${player[1]}'s graveyard`, about);
        return on && { do: "exileIt", on: { all: {}, side: on.side, zone: "graveyard" } };
      }
      if (graves) return { do: "exileIt", on: { all: {}, side: /opponent/.test(what) ? "theirs" : "any", zone: "graveyard" } };
      if (way === "exile" && (sent(what) || (about.spell && what === "this spell"))) return about.gone ? null : { do: "exileIt", on: "self" };
      const on = aimOf(what, about, { choose: way === "exile" && (/ from a graveyard$/.test(what) ? "any" : true), off: way === "exile" });
      return on && !(way === "destroy" && on.zone) ? { do: way === "exile" ? "exileIt" : way, on } : null;
    }
    if (is(`return (.+?) to ${OWNERS.replace("(?:hands?|librar(?:y|ies))", "hands?")}`)) {
      if (sent(found[1])) return about.gone ? null : { do: "send", n: 1, to: "hand" };
      const on = aimOf(found[1], about, { choose: true, off: true });
      if (!on || on === "self" || on.zone === "hand") return null;
      if (at(on) === "among" || on.linked || shown(on) || (on.came && about.prior.length > 0 && about.prior.at(-1).do === "exileIt")) return { do: "recall", on };
      return { do: on.zone === "graveyard" ? "recall" : "bounce", on };
    }
    if (is("(?:return|put) (.+?) (?:to|into) your hand")) {
      const own = found[1].replace(/ from your graveyard$/, "");
      if (about.itself(own) || own === "this card" || (about.left && sent(own))) return { do: "recall", on: "self" };
      const on = aimOf(found[1], about, { choose: true, off: true });
      if (at(on) === "among") return { do: "recall", on };
      if (at(on) === "back") return comes(on) ? { do: "recall", on } : null;
      return on?.zone === "graveyard" && on.side === "mine" ? { do: "recall", on } : null;
    }
    if (is(`(?:return|put) (.+?) (?:to|onto) the battlefield( tapped)?( and transformed| transformed)?${UNDER}`)) {
      const [, what, tapped, turned, under] = found,
        own = what.replace(/ from your graveyard$/, ""),
        more = { ...(tapped && { tapped: true }), ...(turned && { turned: true }), ...(under && under !== "your" && { owner: true }) };
      if (about.itself(own) || own === "this card" || (about.left && sent(own))) return { do: "raise", on: "self", ...more };
      const on = aimOf(what, about, { choose: true, off: true }),
        from = at(on);
      if (!on || on === "host") return null;
      // It sent itself away just before.
      if (on === "self") return about.prior.some((each) => each.do === "exileIt" && each.on === "self") ? { do: "raise", on, ...more } : null;
      if (from === "among" || (from === "linked" && under)) return { do: "raise", on, ...more };
      // It only comes back from where the same text sent it.
      if (from === "back") return comes(on) ? { do: "raise", on, ...more } : null;
      if (from !== "graveyard" && !(from === "hand" && on.choose)) return null;
      return { do: "raise", on, ...more };
    }
    if (is(`put (.+?) on (?:the )?(top|bottom) of (?:${OWNERS.replace("(?:hands?|librar(?:y|ies))", "librar(?:y|ies)")}|(your library))`)) {
      const [, what, to, yours] = found;
      if (sent(what)) return about.gone || yours ? null : { do: "send", n: 1, to };
      const [, many] = new RegExp(`^${MUCH} cards? from your hand$`).exec(what) || [];
      if (many) {
        const n = yours && numberOf(many, about);
        return n ? { do: "put", from: "hand", n, to } : null;
      }
      const on = aimOf(what, about, { choose: true, off: true });
      if (shown(on) || on?.came === "card") return { do: "send", n: 1, to, on };
      // The order of several of them is not asked.
      if (!on || typeof on === "string" || on.came || on.same != null || on.n !== 1 || on.among) return null;
      if (yours && !(on.zone && on.side === "mine")) return null;
      return { do: "send", n: 1, to, on };
    }
    if (is(`put (${MANY}|any number of) cards from your hand on (?:the )?(top|bottom) of your library(?: in any order)?`)) {
      const n = found[1] === "any number of" ? 99 : numberOf(found[2], about);
      return n ? { do: "put", from: "hand", n, ...(n === 99 && { upTo: true }), to: found[3] } : null;
    }
    if (is("put (.+?) into (?:your|its owner's|their owner's) graveyard")) {
      const on = aimOf(found[1], about, { off: true });
      return shown(on) ? { do: "send", n: 1, to: "graveyard", on } : null;
    }
    if (is(`put (.+?) into (?:its|their) owner's library (second|third|fourth) from the top`)) {
      const on = aimOf(found[1], about);
      return on && typeof on !== "string" && on.n === 1 && !on.zone ? { do: "send", n: 1, to: ["second", "third", "fourth"].indexOf(found[2]) + 1, on } : null;
    }
    if (is("shuffle (.+?) into (?:your library|(?:its|their) owner's library|their owners' libraries)")) {
      const piles = { "your graveyard": ["graveyard"], "your hand": ["hand"], "your hand and graveyard": ["hand", "graveyard"] }[found[1]];
      if (piles) return { do: "tuck", zones: piles };
      if (sent(found[1]) || (about.spell && (about.itself(found[1]) || found[1] === "this spell"))) return about.gone ? null : { do: "tuck", on: "self" };
      const own = about.left && about.itself(found[1]);
      if (own) return { do: "tuck", on: "self" };
      const on = aimOf(found[1], about, { off: true });
      return on && typeof on !== "string" ? { do: "tuck", on } : null;
    }
    if (is("attach (.+?) to (.+)")) {
      const on = sent(found[1]) && aimOf(found[2], about);
      return on && (on.target || on.same != null || on.came === "card") && (on.same != null || on.came || on.n === 1) ? { do: "attach", on } : null;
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
    if (is(`investigate ${MUCH} times`)) {
      const n = numberOf(found[1], about);
      return n && { do: "create", n, token: { name: "Clue" } };
    }
    if (is("investigate( twice)?")) return { do: "create", n: found[1] ? 2 : 1, token: { name: "Clue" } };
    if (is("shuffle(?: your library)?")) return { do: "shuffle" };
    if (is(`exile the top (?:${MUCH} )?cards? of your library(?: face up)?`)) {
      const n = found[1] ? numberOf(found[1], about) : 1;
      return n && { do: "exile", n };
    }
    const more = otherOf(said, about, self) || marked(said, about);
    if (more) return more;
    if (is("(tap|untap) (.+)")) {
      const [, do_, what] = found,
        on = aimOf(what, about, { choose: do_ === "untap" && "any" });
      if (on?.kind?.attacking && !on.all) return null;
      return on && !on.zone ? { do: do_, n: 1, on } : null;
    }
    if (is(`put (?:a number of|${MUCH}) (\\S+|first strike|double strike) counters? on (.+)`)) {
      const [, many, kind, rest] = found;
      if (!/^([+-]\d\/[+-]\d|[a-z]+( strike)?)$/.test(kind) || /^(more|additional|those|of|other|such)$/.test(kind)) return null;
      // "Distribute three +1/+1 counters among": the same, and the person divides them.
      const [, onto, equal, each] = /^(.+?)(?: equal to (.+)| for each (.+))$/.exec(rest) || [, rest],
        on = aimOf(onto, about, { choose: true }),
        near = beside(on, about),
        n = many ? !equal && quantity(many, each, near) : equal && measureOf(equal, near);
      return on && n && !on.zone ? { do: "count", n, kind, on } : null;
    }
    return damageOf(said, about) || searchOf(said, about) || manaOf(said, about) || moveOf(said, about) || growsOf(said, about) || playerDoes(said, about);
  }
  // What comes to the table, or goes to exile, with counters on it.
  function marked(said, about) {
    const [, before, many, kind, after = ""] = new RegExp(`^((?:return|put|create|exile) .+?) with (?:${MUCH}(?: additional)?) (\\S+) counters? on (?:it|them|him|her|each of them)( under .+ control)?$`).exec(said) || [],
      n = before && /^(?:[+-]\d\/[+-]\d|[a-z]+)$/.test(kind) && numberOf(many, about),
      made = n && clauseOf(before + after, about);
    if (!made || Array.isArray(made) || !/^(?:raise|create|copy|exileIt)$/.test(made.do) || made.who) return null;
    return [made, { do: "count", n, kind, on: { same: about.prior.length } }];
  }
  // What is less common, each with a way of its own on the table.
  function otherOf(said, about, self) {
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`).exec(said)),
      at = about.prior.length;
    if (is("pay ((?:\\{[^}]+\\})+)")) {
      if (/^(?:\{E\})+$/.test(found[1])) return { do: "pay", energy: found[1].length / 3 };
      return MANA.test(found[1]) && !/X/.test(found[1]) ? { do: "pay", mana: found[1] } : null;
    }
    if (is("pay (\\d+) life")) return { do: "pay", life: Number(found[1]) };
    if (is("choose a (color|creature type)")) return { do: "name", what: found[1] === "color" ? "color" : "type" };
    if (is("(?:reveal|look at) the top card of your library")) return { do: "reveal", n: 1 };
    if (is("choose (target .+?) and (target .+)")) {
      const one = aimOf(found[1], about),
        first = { do: "point", on: one },
        other = one?.target && aimOf(found[2], { ...about, prior: [...about.prior, first] });
      return other?.target && !one.zone && !other.zone ? [first, { do: "point", on: other }] : null;
    }
    if (is("(?:those creatures|they) fight each other")) {
      const last = about.prior.length - 1,
        two = about.prior.slice(-2);
      return two.length === 2 && two.every(({ do: what, on }) => what === "point" && on.target && on.n === 1 && !on.upTo) ? { do: "fight", on: { same: last - 1 }, with: { same: last } } : null;
    }
    // It is shown already, and the rest is where it goes.
    if (is("reveal (?:it|that card) and (put (?:it|that card) into your hand)") && about.prior.some((each) => each.do === "reveal")) return clauseOf(found[1], about);
    if (is("shuffle the cards from your hand into your library")) return { do: "tuck", zones: ["hand"] };
    if (is("draw that many cards plus one")) {
      const n = thatOf("many", about);
      return n && { do: "draw", n: { ...n, plus: 1 } };
    }
    if (is(`(.+?) becomes? (?:(${COLOR}|colorless)|the color of your choice)( until end of turn)?`)) {
      const [, whom, color, until] = found,
        on = self(whom) ? "self" : aimOf(whom, about, { plural: true });
      if (!on || on.zone || on.choose) return null;
      const item = { do: "become", on, types: [], colors: color ? (color === "colorless" ? [] : [COLORS[color]]) : { pick: about.prior.length }, ...((until || about.turn) && { turn: true }) };
      return color ? item : [{ do: "name", what: "color" }, item];
    }
    if (is("(target .+?) becomes? an artifact creature with (?:base )?power and toughness each equal to its mana value( until end of turn)?")) {
      const on = aimOf(found[1], about),
        same = about.prior.length,
        size = { of: "mv", on: { same } };
      if (!on?.target || on.zone || on.n !== 1) return null;
      return [{ do: "point", on }, { do: "become", on: { same }, types: ["Artifact", "Creature"], pt: [size, size], ...((found[2] || about.turn) && { turn: true }) }];
    }
    if (is("choose (up to .+|target .+)")) {
      const on = aimOf(found[1], about);
      return on?.target && !on.zone ? { do: "point", on } : null;
    }
    if (is("counter (target .*?)spell( with mana value \\d+(?: or less| or greater)?)?( you don't control)?( unless its controller pays .+)?")) {
      // Only what the person has on the stack is here: the spell of somebody else is with them.
      const what = found[1].slice("target ".length).trim(),
        thing = what || found[2] ? thingOf(`${what} card${found[2] || ""}`.trim(), about.x) : { kind: {} };
      if (!thing || thing.side || thing.zone || thing.other) return null;
      return { do: "counter", on: { target: thing.kind, side: found[3] ? "theirs" : "any", zone: "stack", n: 1, other: true }, ...(found[4] && { unless: true }) };
    }
    if (is("(.+?) phases? out")) {
      const on = self(found[1]) ? "self" : aimOf(found[1], about, { plural: true });
      return on && !on.zone && !on.choose ? { do: "phase", on } : null;
    }
    if (is("(?:transform (.+)|(.+?) transforms)")) return self(found[1] || found[2]) ? { do: "flip", on: "self" } : null;
    if (is("populate( twice)?")) {
      const on = { choose: { token: true, types: [["Creature"]] }, side: "mine", n: 1 };
      return found[1] ? [{ do: "copy", on, n: 1 }, { do: "copy", on: { ...on }, n: 1 }] : { do: "copy", on, n: 1 };
    }
    if (is("manifest the top card of your library")) return { do: "manifest", n: 1 };
    if (is("manifest dread")) return { do: "dig", n: 2, take: { n: 1 }, to: "battlefield", down: true, rest: "graveyard" };
    if (is("discover (\\d+|X)")) {
      const n = numberOf(found[1], about);
      return n && { do: "discover", n };
    }
    if (is("(.+?) connives?") && !/^(?:each|they)/.test(found[1])) {
      const on = self(found[1]) ? "self" : aimOf(found[1], about);
      if (!on || !(isOne(on, about) || (on.target && on.n === 1)) || on.zone) return null;
      const first = on.target ? [{ do: "point", on }] : [],
        d = at + first.length + 1;
      return [...first, { do: "draw", n: 1 }, { do: "discard", n: 1, how: "choose" }, { do: "count", n: 1, kind: "+1/+1", on: on.target ? { same: at } : on, if: { fits: { without: ["Land"] }, on: { same: d } } }];
    }
    if (about.own && !about.gone && is("adapt (\\d+)")) return { do: "count", n: Number(found[1]), kind: "+1/+1", on: "self", if: { counters: "+1/+1", most: 0 } };
    if (is("support (\\d+)")) return { do: "count", n: 1, kind: "+1/+1", on: { target: { types: [["Creature"]] }, side: "any", n: Number(found[1]), upTo: true, ...(!about.spell && { other: true }) } };
    // "If this creature isn't monstrous": what it has then is only the word.
    if (about.own && !about.gone && is("monstrosity (\\d+|X)")) {
      const n = numberOf(found[1], about),
        fresh = { not: { fits: { has: ["monstrous"] }, on: "self" } };
      return n && [{ do: "give", words: ["monstrous"], on: "self", stays: true, if: fresh }, { do: "count", n, kind: "+1/+1", on: "self", hang: at, joint: true }];
    }
    if (is("(.+?) endures (\\d+)")) {
      const on = self(found[1]) ? "self" : aimOf(found[1], about),
        n = Number(found[2]),
        many = n === 1 ? "a +1/+1 counter" : `${NUMBERS[n] || n} +1/+1 counters`,
        token = { name: "Spirit", power: found[2], toughness: found[2], colors: ["W"], kinds: ["Spirit"], types: ["Creature"] };
      if (!on || on.target || on.zone || !isOne(on, about)) return null;
      return { do: "either", list: [{ says: `Put ${many} on it`, does: [{ do: "count", n, kind: "+1/+1", on }] }, { says: `Create a ${n}/${n} white Spirit creature token`, does: [{ do: "create", n: 1, token }] }] };
    }
    // What the copy does is what the spell does, with its own things to choose.
    if (is("copy (.+?)( twice)?")) {
      const [, what, twice] = found,
        thing = /^target .*spell/.test(what) && /^target (.*?) ?spell( you control)?$/.exec(what),
        kind = thing && (thing[1] ? thingOf(thing[1] + " card", about.x) : { kind: {} }),
        on = thing ? kind && !kind.side && !kind.zone && !kind.other && { target: kind.kind, side: thing[2] ? "mine" : "any", zone: "stack", n: 1, other: true } : about.came === "spell" && aimOf(what, about, { off: true });
      return on && (thing || on.came) ? { do: "again", on, n: twice ? 2 : 1 } : null;
    }
    if (is("switch (.+?)(?:'s?)? power and toughness until end of turn")) {
      const on = self(found[1]) || found[1] === "its" ? backTo("it", { ...about, own: true }) : aimOf(found[1], about, { plural: true });
      return on && !on.zone && !on.choose ? { do: "pump", twice: "switch", on: self(found[1]) ? "self" : on } : null;
    }
    // "put its counters on target creature", of the one that left or is still there
    if (is("(?:put|move) (?:(its|those) counters|(?:(all|an?) )?(?:([+-]\\d/[+-]\\d|[a-z]+) )?counters? from (.+?)) (?:on|onto) (.+)")) {
      const [, its, many, kind, whose, onto] = found,
        by = its ? (self("it") || (about.left && about.own) ? "self" : aimOf("it", about, { off: true })) : self(whose) ? "self" : aimOf(whose, about),
        first = by?.target ? [{ do: "point", on: by }] : [],
        source = by?.target ? { same: at } : by,
        on = by && aimOf(onto.replace(/^another target/, "other target").replace(/^other target/, "target"), { ...about, prior: [...about.prior, ...first] });
      if (!on?.target || on.n !== 1 || on.zone || by.zone || by.choose || (by.target && by.n !== 1) || (!its && !many) || (/^an?$/.test(many) && !kind)) return null;
      return [...first, { do: "pass", by: source, on: { ...on, ...(/^another/.test(onto) && (first.length ? { apart: at } : { other: true })) }, ...(kind && { kind }), ...(/^an?$/.test(many) && { n: 1 }) }];
    }
    if (is("(target player|target opponent|its controller|its owner|that (?:creature|permanent|land|artifact)'s (?:controller|owner)|that player|each player) (?:(may) )?search(?:es)? their library for (.+)")) {
      const player = playerOf(found[1], about),
        item = player && searchOf("search your library for " + found[3].replace(/that player shuffles$/, "shuffle").replace(/shuffles$/, "shuffle"), { ...about, prior: [] });
      if (!item || Array.isArray(item)) return null;
      return { ...item, who: player.on || player.who, ...(found[2] && { may: true, says: "Search your library for " + found[3] + "." }) };
    }
    if (is("target (?:player|opponent) shuffles (up to .+? target cards) from their graveyard into their library")) {
      const on = aimOf(found[1] + " from a single graveyard", about);
      return on?.target ? { do: "tuck", on } : null;
    }
    if (is("roll an? (?:d(\\d+)|(six)-sided die)")) return { do: "roll", n: 1, sides: found[2] ? 6 : Number(found[1]) };
    if (is("flip a coin")) return { do: "roll", n: 1, sides: 2 };
    if (is("(?:earthbend) (\\d+|X)")) {
      const n = numberOf(found[1], about),
        land = { same: at };
      return (
        n && [
          { do: "become", on: { target: { types: [["Land"]] }, side: "mine", n: 1 }, pt: ["0", "0"], types: ["Creature"] },
          { do: "give", words: ["haste"], on: land, stays: true },
          { do: "count", n, kind: "+1/+1", on: land },
          { do: "later", at: "lost", of: land, does: [{ do: "raise", on: land, tapped: true }] },
        ]
      );
    }
    // "it fights up to one target creature you don't control"
    if (is("(.+?) fights? (.+)")) {
      const one = self(found[1]) ? "self" : aimOf(found[1], about),
        first = one?.target ? [{ do: "point", on: one }] : [],
        on = one?.target ? { same: at } : one,
        other = one && aimOf(found[2].replace(/^another target/, "other target").replace(/^other target/, "target"), { ...about, prior: [...about.prior, ...first] });
      if (!other?.target || other.n !== 1 || other.zone || (one.target && (one.n !== 1 || one.zone)) || !isOne(on, { ...about, prior: [...about.prior, ...first] })) return null;
      return [...first, { do: "fight", on, with: { ...other, ...(/^another/.test(found[2]) && (first.length ? { apart: at } : { other: true })) } }];
    }
    // "gain control of target creature until end of turn"
    if (is("(?:you )?gain control of (.+?)( until end of turn| for as long as you control (.+))?")) {
      const on = aimOf(found[1], about);
      if (!on || typeof on === "string" || on.zone || on.side === "mine" || (found[3] && !about.itself(found[3]))) return null;
      return { do: "control", on, ...(found[2] && { until: found[3] ? "leaves" : "end" }) };
    }
    if (is("double the number of (?:(\\S+) counters|each kind of counter) on (.+)")) {
      const on = aimOf(found[2], about, { plural: true });
      return on && !on.zone && !on.choose ? { do: "double", on, ...(found[1] && { kind: found[1] }) } : null;
    }
    if (is("double (.+?)(?:'s?)? (power(?: and toughness)?) until end of turn") || (about.turn && is("double (.+?)(?:'s?)? (power(?: and toughness)?)")) || is("double the (power(?: and toughness)?) of (.+?) until end of turn")) {
      const [what, whom] = /^power/.test(found[1]) ? [found[1], found[2]] : [found[2], found[1]],
        on = whom === "its" || whom === "it" ? backTo("it", about) : aimOf(whom, about, { plural: true });
      if (!on || on.zone || on.choose) return null;
      return { do: "pump", twice: /tough/.test(what) ? "both" : "power", on };
    }
    if (is(`remove (?:${MUCH}|(all)) (?:([+-]\\d/[+-]\\d|[a-z]+) )?counters? from (.+)`)) {
      const [, many, all, kind, whom] = found,
        on = aimOf(whom, about, { plural: true }),
        n = many && numberOf(many, about);
      if (!on || on.zone || on.choose || (!all && (!kind || typeof n !== "number"))) return null;
      return all ? { do: "clear", on, ...(kind && { kind }) } : { do: "count", n: -n, kind, on };
    }
    if (is(`distribute ${MANY} \\+1/\\+1 counters among (?:one or two|(one, two, or three)|(any number of)|up to (two|three|four|five)) (other )?(target .+)`)) {
      const on = aimOf(found[6], about);
      if (!on?.target || on.zone || (found[5] && about.spell)) return null;
      return { do: "count", n: countOf(found[1]), kind: "+1/+1", on: { ...on, n: found[3] ? 99 : found[2] ? 3 : countOf(found[4] || "two"), upTo: true, ...(found[5] && { other: true }) }, divide: true };
    }
    if (is("you get an emblem with «(\\d+)»")) return { do: "create", n: 1, token: { name: "Emblem", emblem: true, text: about.quotes[found[1]] } };
    // Who has the card on the table answers for whose it is.
    if (is("(?:(.+?)'s owner|the owner of (.+?)|(its) owner) puts it on their choice of the top or bottom of their library")) {
      const on = aimOf(found[1] || found[2] || "it", about);
      if (!on || on === "host" || on.zone || !(on.target ? on.n === 1 && !on.upTo : isOne(on, about))) return null;
      const at = about.prior.length;
      return [
        ...(on.target ? [{ do: "point", on }] : []),
        { do: "either", list: ["top", "bottom"].map((to) => ({ says: `Put it on the ${to} of the library`, does: [{ do: "send", n: 1, to, ...(on !== "self" && { on: on.target ? { same: at } : on }) }] })) },
      ];
    }
    if (is("(?:(.+?)'s|its) owner shuffles (?:it|him|her|~) into their library")) {
      const on = self(found[1] || "") ? "self" : aimOf(found[1] || "it", about);
      return on && !on.zone && !(on === "self" && about.gone) ? { do: "tuck", on } : null;
    }
    // The type is chosen first, and the rest is as with any type that was.
    if (/ of the creature type of your choice\b/.test(said)) {
      const name = { do: "name", what: "type" },
        rest = clauseOf(said.replace(/ of the creature type of your choice\b/, " of the chosen type"), { ...about, prior: [...about.prior, name] });
      return rest && [name, ...[rest].flat()];
    }
    if (is("(.+?) becomes? (?:the (creature|basic land) type of your choice|an? (Plains|Island|Swamp|Mountain|Forest))( until end of turn)?")) {
      const [, whom, , one, until] = found,
        [, , kind] = found,
        on = self(whom) ? "self" : aimOf(whom, about),
        at = about.prior.length,
        turn = !!until || !!about.turn;
      if (!on || on.zone || !(on.target ? on.n === 1 && !on.upTo : isOne(on, about))) return null;
      const become = (types, more) => ({ do: "become", on, types, set: true, ...(turn && { turn: true }), ...more });
      if (one) return become([one]);
      if (kind === "creature") return [{ do: "name", what: "type" }, become([], { pick: at })];
      return [
        ...(on.target ? [{ do: "point", on }] : []),
        { do: "either", list: ["Plains", "Island", "Swamp", "Mountain", "Forest"].map((type) => ({ says: type, does: [become([type], on.target && { on: { same: at } })] })) },
      ];
    }
    if (is("(.+?) becomes? (an? |)(.+?)( until end of turn)?")) return becomesOf(found, about, self);
    return null;
  }
  /* "This land becomes a 3/3 red Dragon creature with flying until end of turn." What it was is
   * gone (`set`) unless the text says that it stays, here or right after. */
  function becomesOf([, whom, , what, until], about, self) {
    const turn = !!until || !!about.turn,
      on = self(whom) ? "self" : aimOf(whom, about, { plural: true });
    if (!on || on.zone || on.choose || /^the /.test(what)) return null;
    let found = /^cop(?:y|ies) of (.+)$/.exec(what);
    if (found) {
      // There is no way back at the end of the turn.
      const of = !turn && !/, /.test(found[1]) && whomOf(found[1], about);
      return of && typeof of === "object" && !of.zone && (of.same != null || of.came || (of.target && of.n === 1)) && (on === "self" || on === "host") ? { do: "clone", on: of, onto: on } : null;
    }
    found = /^(?:(\d+|X)\/(\d+|X) )?(.+?)(?: with (.+?))?( in addition to its other (?:creature )?types| that's still an? \w+)?$/.exec(what);
    if (!found) return null;
    const [, power, toughness, said, words, still] = found,
      form = /\b(?:creatures?|artifacts?|enchantments?|lands?)\b/.test(said) || still ? formOf(said) : null,
      own = words ? wordsIn(words) : [];
    if (!form || !form.types.length || !own || form.types.some((word) => /^(?:Legendary|Snow|Basic)$/.test(word))) return null;
    const size = (n) => (n === "X" ? about.x : n);
    if (power && (!size(power) || !size(toughness))) return null;
    // A creature with no size would be nothing.
    const rides = !power && !still && /\bVehicles?\b/.test(whom) && form.types.join() === "Artifact,Creature";
    if (!power && form.types.includes("Creature") && !still && !rides) return null;
    const item = {
      do: "become",
      on,
      types: form.types,
      ...(power && { pt: [size(power), size(toughness)] }),
      ...(form.colors && { colors: form.colors }),
      ...(!still && !rides && { set: true }),
      ...(turn && { turn: true }),
    };
    if (!own.length) return item;
    const back = typeof on === "object" && on.same == null && !on.came ? { same: about.prior.length } : on;
    return [item, { do: "give", words: own, on: back, ...(!turn && { stays: true }) }];
  }
  // "You may have it deal 2 damage to any target": the same as a thing that it does.
  const HAVE = /^have (.+?) (deal|get|gain|lose|draw|fight|become|discard|mill|sacrifice|create|explore|connive|phase) ?(.*)$/;
  const toldOf = (said) => said.replace(HAVE, (_, who, verb, rest) => `${who} ${who === "you" || /^(?:they|creatures|those)\b/.test(who) ? verb : verb + "s"} ${rest}`.trim());
  /* What the person says yes or no to in the middle of a text. One question is enough for all
   * that it has: the others hang from the first (`joint` is only for doesOf). */
  function optional(items, at, says) {
    if (!items || items[0].may || items.some((each) => each.who || isPlayer(each.on))) return null;
    return items.map((each, i) => (i ? { ...each, ...(each.hang == null && { hang: at, joint: true }) } : { ...each, may: true, says: capital(says) + "." }));
  }
  // The rest of a sentence said of the same one, or with the same verb: "and gains haste", "and a
  // flying counter on it".
  const VERB = /^(?:gets?|gains?|can't|fights?|deals?|becomes?|has|have|phases?|explores?|connives?) /;
  function carried(rest, first, before) {
    const last = first.at(-1),
      { on } = last;
    if (VERB.test(rest) && !last.who && on) {
      if (typeof on === "string" || on.came) {
        const [, whom] = /^(.+?) (?:gets?|gains?|has|have|becomes?|can't|fights?|deals?|phases?|explores?) /.exec(before) || [];
        return whom ? [`${whom} ${rest}`] : [];
      }
      return ["it " + rest, "they " + rest];
    }
    const [verb] = /^(?:put|destroy|exile|tap|untap|create|return)(?= )/.exec(before) || [];
    return verb && /^(?:an?|one|two|three|target|up to|all|another|each) /.test(rest) ? [`${verb} ${rest}`] : [];
  }
  // Several things in one sentence. Where it is cut is only known when both sides are understood.
  function listOf(said, about) {
    const at = about.prior.length,
      [, wish] = /^(?:you )?may (.+)$/.exec(said) || [];
    if (wish) return optional(listOf(toldOf(wish), about), at, wish);
    const whole = clauseOf(said, about);
    if (whole) return [whole].flat();
    for (const { index, 0: cut } of said.matchAll(/, and then |, and |, then | and then | and | then |, /g)) {
      const before = said.slice(0, index),
        made = clauseOf(before, about),
        first = made && [made].flat();
      if (!first) continue;
      const next = { ...about, prior: [...about.prior, ...first] },
        after = said.slice(index + cut.length);
      for (const each of [after, ...carried(after, first, before)]) {
        const rest = listOf(each, next);
        if (rest) return [...first, ...rest];
      }
    }
    return eitherOf(said, about);
  }
  /* "create a Food token or a Treasure token": the person takes one of them. What somebody else
   * would choose is not for the table. */
  function eitherOf(said, about) {
    if (about.either || !/ or /.test(said)) return null;
    // "Tap or untap target permanent" has one target for both.
    const [, one, other, whom] = /^(tap) or (untap) (target .+)$/.exec(said) || [];
    if (one) {
      const on = aimOf(whom, about),
        at = about.prior.length;
      if (!on || on.zone) return null;
      return [{ do: "point", on }, { do: "either", list: [one, other].map((way) => ({ says: capital(way), does: [{ do: way, n: 1, on: { same: at } }] })) }];
    }
    // "This creature gets +1/-1 or -1/+1 until end of turn."
    const [, who, ...sizes] = /^(.+?) gets ([+-]\d+\/[+-]\d+) or ([+-]\d+\/[+-]\d+) until end of turn$/.exec(said) || [];
    if (who) {
      const on = about.itself(who) && !about.gone ? "self" : aimOf(who, about),
        at = about.prior.length;
      if (!on || on.zone || !(on.target ? on.n === 1 && !on.upTo : isOne(on, about))) return null;
      return [
        ...(on.target ? [{ do: "point", on }] : []),
        { do: "either", list: sizes.map((size) => ({ says: size, does: [{ do: "pump", power: Number(size.split("/")[0]), toughness: Number(size.split("/")[1]), on: on.target ? { same: at } : on }] })) },
      ];
    }
    const plain = said.replace(/^((?:put|create) )your choice of /, "$1").replace(/^either /, ""),
      inner = { ...about, either: true };
    for (const { index, 0: cut } of plain.matchAll(/,? or /g)) {
      const before = plain.slice(0, index),
        first = listOf(before, inner) || (/^(?:put) .*counters?$/.test(before) && listOf(before + plain.slice(index).replace(/^.*? counters?(?= on )/, ""), inner));
      if (!first) continue;
      const after = plain.slice(index + cut.length);
      for (const each of [after, ...carried(after, first, before)]) {
        const second = listOf(each, inner);
        if (!second) continue;
        if ([...first, ...second].some(({ who, on, may, do: what }) => who || may || isPlayer(on) || on?.target || /^(?:drain|treat|hand)$/.test(what))) return null;
        return [{ do: "either", list: [{ says: capital(before), does: first }, { says: capital(each), does: second }] }];
      }
    }
    return null;
  }

  /* ---- The sentences ---- */

  // What may be done later with a card that was exiled: the table does not keep anybody from it.
  const WHILE = "until (?:end of turn|the end of your next turn|your next end step|your next turn)",
    LEAVE = new RegExp(
      `^(?:(?:${WHILE}|for as long as (?:it|that card|they|those cards) remains? exiled), )?(?:you )?may (?:play|cast) (?:it|them|that card|those cards|the exiled cards?|(?:spells|cards) from among (?:them|those cards|the exiled cards))(?: this turn| ${WHILE}| for as long as (?:it|that card|they|those cards) remains? exiled)?(?: without paying (?:its|their) mana costs?)?(?:,? and (?:you may spend )?mana (?:of any type|as though it were mana of any (?:color|type))(?: can be spent)? to cast (?:it|them|that spell|those spells))?$`,
    ),
    ONCE = /^this ability triggers only once each turn$/,
    DONCE = /^do this only once each turn$/,
    // There is no regenerating at this table.
    BURIED = /^(?:it|they|that creature|those creatures|(?:a creature|creatures) destroyed this way|creatures that would be destroyed this way) can't be regenerated$/,
    STILL = /^(?:it's|they're) still (?:an? )?(?:land|artifact|enchantment)s?$/,
    // What can be the price of the rest of a sentence, and is seen to be done or not.
    PRICE = /^(?:discard|sacrifice|exileIt|bounce|lose)$/;
  /* What leaves nothing on the table. It is not done here, and the person is told with the words
   * of the card (`hand`), as long as the table has something else to do. */
  const TARGETED = "(?:(?:up to (?:one|two|three) )?(?:other |another )?target (?:[a-z]+ )*?(?:creatures?|permanents?|artifacts?|lands?)(?: (?:you control|an opponent controls|you don't control))?|it|they|that (?:creature|permanent|land|artifact)|those (?:creatures|permanents|lands)|~|this creature|enchanted creature|creatures your opponents control)",
    BY_HAND = [
      /^prevent (?:all|the next \S+) (?:combat |noncombat )?damage that would be dealt .*(?:this turn|this combat)(?: by .+)?$/,
      /^(?:damage|that damage|this damage|combat damage) can't be prevented(?: this turn)?$/,
      /^(?:spells you control|this spell|creature spells you control|the next spell you cast this turn|that spell|it) can't be countered(?: this turn)?$/,
      /^regenerate (?:~|this creature|it|enchanted creature|(?:another )?target creature|each creature you control)$/,
      /^(?:you )?takes? an extra turn after this one$/,
      /^after this (?:main |combat )?phase, there is an additional (?:combat|beginning) phase(?: followed by an additional main phase)?$/,
      new RegExp(`^${TARGETED} (?:doesn't|don't) untap during (?:its|their) controller(?:'s|s') (?:next untap step|untap step for as long as .+)$`),
      new RegExp(`^${TARGETED} attacks? (?:this turn|this combat) if able$`),
      new RegExp(`^goad ${TARGETED}$`),
      /^if (?:that creature|it|a creature dealt damage this way|that permanent|a creature|that creature or planeswalker|a permanent dealt damage this way) would die this turn, exile it instead$/,
      /^if that spell is countered this way, exile it instead of putting it into its owner's graveyard$/,
      /^if that (?:spell|card) would be put into (?:your|a|its owner's) graveyard(?: this turn)?, exile it instead$/,
      /^(?:it|that creature|target creature) must be blocked this turn if able$/,
      /^you may play (?:an additional land|up to (?:two|three) additional lands) this turn$/,
      /^you have no maximum hand size for the rest of the game$/,
      /^(?:you may cast|cast) spells this turn as though they had flash$/,
      /^(?:your opponents|players|that player|target opponent|target player|they) can't (?:cast|gain life|play|activate|attack|block)[^.,]*(?:this turn|until your next turn)$/,
      /^look at (?:target player|target opponent|that player|defending player)'s hand$/,
      /^(?:until end of turn, )?you don't lose this mana as steps and phases end(?: this turn)?$/,
      /^spend this mana only .+$/,
      /^at the beginning of that turn's end step, you lose the game$/,
      /^learn$/,
      /^venture into the dungeon$/,
      /^skip your next (?:turn|untap step|draw step|combat phase)$/,
    ];
  const byHand = (said) => BY_HAND.some((how) => how.test(said)) && [{ do: "hand", says: capital(said) + "." }];

  // Whether a condition holds is read by answers.js, which comes after this file and says how.
  let conditionOf = () => null;
  const learn = (how) => void (conditionOf = how);
  /* What a sentence asks for before it does anything: a condition of conditions.js, or whether
   * the cards of something before are of a kind: { fits: KIND, on, least? }. */
  function askedIn(said, about) {
    const own = about.own && !about.prior.length && !about.gone,
      known = conditionOf(said, { itself: (words) => !about.gone && !about.spell && about.itself(words), own });
    if (known) return known;
    let found;
    found = /^(an?|one or more|two or more|three or more) (.+?) (?:is|was|were|are) (milled|discarded|exiled|sacrificed|destroyed|put into your graveyard) this way$/.exec(said);
    if (found) {
      const i = wayOf(found[3], about),
        thing = i >= 0 && thingOf(found[2], about.x);
      if (!thing || thing.side || thing.zone || thing.other) return null;
      return { fits: thing.kind, on: { same: i }, ...(/^(?:two|three)/.test(found[1]) && { least: countOf(found[1].split(" ")[0]) }) };
    }
    found = /^you (win|won|lose|lost) the flip$/.exec(said);
    if (found) {
      const i = about.prior.findLastIndex((each) => each.do === "roll" && each.sides === 2);
      return i >= 0 ? { rolled: /^w/.test(found[1]) ? 1 : 2, on: { same: i } } : null;
    }
    found = /^(it|(?:that|the (?:sacrificed|discarded|exiled|milled|revealed|destroyed)) (?:card|creature|permanent|artifact|land|token))(?:'s| is| was)(n't| not)? (?:an? )?(.+)$/.exec(said);
    const sized = !found && /^(it|that (?:creature|permanent)|the (?:sacrificed|exiled|destroyed) creature) (?:has|had) (.+)$/.exec(said);
    if (sized) found = [, sized[1], null, "permanent with " + sized[2]];
    if (!found) return null;
    const on = whomOf(found[1] === "the revealed card" ? "it" : found[1], about),
      thing = on && thingOf(/ permanent card\b|^permanent card\b/.test(found[3]) ? found[3] : found[3].replace(/ card(?= with |$)/, ""), about.x);
    if (!thing || !isOne(on, about) || thing.side || thing.zone || thing.other || thing.kind.attacking || thing.kind.blocking) return null;
    const is = { fits: thing.kind, on };
    return found[2] ? { not: is } : is;
  }
  // The things of a list, from one of them on, with one more before them.
  function shifted(value, from, by) {
    if (Array.isArray(value)) return value.map((each) => shifted(each, from, by));
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, PLACED.has(key) && typeof each === "number" && each >= from ? each + by : shifted(each, from, by)]));
  }
  // The keys that hold the place of another thing of the list.
  const PLACED = new Set(["same", "hang", "made", "pick", "apart"]);
  const when = (items, asked) => items && !items.some((each) => each.if) && items.map((each) => ({ ...each, if: asked }));
  const hung = (items, at, not) => items && items.map((each) => (each.hang != null ? each : { ...each, hang: at, ...(not && { not: true }) }));
  /* One sentence, with what comes before it in `prior` and `last`, the places of what the
   * sentence before did. It may ask for something first, or be the price's other half. */
  function sentenceOf(said, about, last = null) {
    const at = about.prior.length;
    let found = /^(?:if|when) you do, (.+)$/.exec(said);
    if (found) {
      if (!last) return null;
      const [first, ...others] = about.prior.slice(last.from);
      // Of several things that were done, nobody knows here if all of them were.
      if (!first || first.hang != null || first.do === "hand" || !others.every((each) => each.hang === last.from && each.joint)) return null;
      return hung(sentenceOf(found[1], about), last.from);
    }
    found = /^(if you don't|if you can't|otherwise), (.+)$/.exec(said);
    if (found) {
      const from = last && root(about.prior, last.from),
        first = last && about.prior[from];
      if (!first) return null;
      // After two of them in a row, of which one is the other way?
      const of = first.if?.on && JSON.stringify(first.if.on);
      if (of && about.prior.slice(0, from).some((each) => each.if?.on && JSON.stringify(each.if.on) === of && JSON.stringify(each.if) !== JSON.stringify(first.if))) return null;
      const rest = sentenceOf(found[2], about);
      // "Otherwise" is also when the person did not want to.
      if (first.if) return found[1] !== "otherwise" ? null : first.may ? hung(rest, from, true) : when(rest, { not: first.if });
      return first.may || PRICE.test(first.do) ? hung(rest, from, true) : null;
    }
    if (/^if /.test(said))
      for (const { index } of said.matchAll(/, /g)) {
        const asked = askedIn(said.slice(3, index), about);
        if (!asked) continue;
        const rest = said.slice(index + 2),
          [, instead] = /^instead (.+)$|^(.+?) instead$/.exec(rest)?.filter(Boolean) || [];
        return instead ? insteadOf(instead, asked, about, last) : when(sentenceOf(rest, about, last), asked);
      }
    found = /^(.+?)( instead)? if (?!able)(.+)$/.exec(said);
    const asked = found && askedIn(found[3], about);
    if (asked) return found[2] ? insteadOf(found[1], asked, about, last) : when(sentenceOf(found[1], about), asked);
    found = /^(.+?) unless you (.+)$/.exec(said);
    if (found) {
      const [price, more] = listOf(found[2], about) || [];
      if (!price || more || price.may || price.who || !(price.do === "pay" || PRICE.test(price.do)) || isPlayer(price.on)) return null;
      const rest = listOf(found[1], about);
      return rest && [{ ...price, may: true, says: capital(found[2]) + "." }, ...hung(shifted(rest, at, 1), at, true)];
    }
    return laterOf(said, about) || listOf(said, about) || byHand(said);
  }
  // After "If you do, ..." what is said of "if you don't" is about the same one.
  const root = (prior, i) => prior[i]?.hang ?? i;
  /* "Draw a card. If you control an artifact, draw two cards instead." The one before is done
   * when what is asked for does not hold. */
  function insteadOf(said, asked, about, last) {
    if (!last || about.prior.length !== last.from + 1) return null;
    const before = about.prior[last.from];
    if (before.may || before.if || before.hang != null) return null;
    const [, many] = new RegExp(`^(?:it|~|this \\w+) deals ${MUCH} damage$|^that creature gets ([+-]\\d+/[+-]\\d+) until end of turn$`).exec(said) || [];
    let made;
    if (many && before.do === "damage" && !before.divide) made = [{ ...before, n: numberOf(many, about) }];
    else made = listOf(said, about);
    if (!made || made.some((each) => each.may || each.if)) return null;
    // Both are about the same one, which is pointed at only once.
    if (before.on?.target) {
      const { from: at } = last;
      if (many) made = [{ ...made[0], on: { same: at } }];
      if (made.some((each) => each.on?.target || !JSON.stringify(each).includes(`"same":${at}`))) return null;
      return { instead: [{ do: "point", on: before.on }, { ...before, on: { same: at }, if: { not: asked } }, ...when(shifted(made, at + 1, 1), asked)] };
    }
    // "Those creatures" are the ones that the other way would have been about.
    const { from: at } = last,
      own = made.map((each) => (each.on?.same === at && before.on ? { ...each, on: before.on } : each));
    if (JSON.stringify(own).includes(`"same":${at}`)) return null;
    return { instead: [{ ...before, if: { not: asked } }, ...when(own, asked)] };
  }
  /* What waits for another moment of the game: "Return it to the battlefield at the beginning of
   * the next end step." The places in its own list go on from its own. */
  const MOMENTS = [
    [/^the next end step$/, "end"],
    [/^your next end step$/, "myEnd"],
    [/^your next upkeep$/, "upkeep"],
    [/^the next turn's upkeep$/, "anyUpkeep"],
  ];
  function laterOf(said, about) {
    const [, away, whose] = /^(exile .+?) until (.+) leaves the battlefield$/.exec(said) || [];
    if (away) {
      if (about.spell || !(about.itself(whose) || (whose === "it" && about.own))) return null;
      const items = listOf(away, about),
        on = items?.length === 1 && items[0].do === "exileIt" && items[0].on;
      // What was in a hand or a graveyard goes back there, which is another thing to do.
      if (!on || typeof on !== "object" || on.zone) return null;
      return [items[0], { do: "later", at: "leaves", does: [{ do: "raise", on: { same: about.prior.length }, owner: true }] }];
    }
    const [, first, then] = /^at the beginning of ((?:the|your) next [^,]+), (.+)$/.exec(said) || [],
      [, does, step] = (!first && /^(.+?) (?:at the beginning of ((?:the|your) next .+)|at end of combat)$/.exec(said)) || [];
    if (!then && !does) return null;
    const at = then || step ? MOMENTS.find(([how]) => how.test(first || step))?.[1] : "combatEnd";
    if (!at) return null;
    // By then it was somewhere else, but it is still known which cards they were.
    const list = listOf(then || does, { ...about, waits: true });
    if (!list || list.some((each) => each.on?.target || each.who?.target)) return null;
    return [{ do: "later", at, does: list }];
  }
  /* All that a text does: { does, may, turn }, or nothing. `prior` are the things of the lines
   * before it, that this one may speak of. */
  function doesOf(said, given) {
    const about = { prior: [], ...given },
      { prior } = about,
      sentences = said.split(/(?<=\.)\s+/);
    let all = [],
      turn = false,
      once = false,
      last = null;
    if (sentences.length > 1 && ONCE.test(lower(sentences.at(-1)).slice(0, -1))) ((turn = true), sentences.pop());
    if (sentences.length > 1 && DONCE.test(lower(sentences.at(-1)).slice(0, -1))) ((once = true), sentences.pop());
    if (sentences.some((sentence) => !/\.$/.test(sentence))) return null;
    for (let i = 0; i < sentences.length; i++) {
      let plain = sentences[i].slice(0, -1);
      // The first word of a sentence, unless it is the name of the card.
      const named = !about.spell && !/^This /.test(plain) && [plain.split(" deals ")[0], plain.split(/[ ,]/)[0]].some(about.itself);
      if ((i || about.opens) && !named) plain = plain.replace(/^Then,? /, "");
      // "Goblins you control get +1/+1": that one has its capital anywhere.
      if ((i || about.opens) && !named && !/^(?!(?:If|Creatures|Artifacts|Enchantments|Lands|Planeswalkers|Permanents|Tokens|Spells|Cards|Others) )[A-Z][a-z]+ you control /.test(plain)) plain = lower(plain);
      const made = all.at(-1);
      if (made && /^(?:exile|exileIt|until)$/.test(made.do) && LEAVE.test(plain)) continue;
      if (made?.do === "destroy" && BURIED.test(plain)) continue;
      if (made?.do === "again" && /^you may choose new targets for the cop(?:y|ies)$/.test(plain)) continue;
      const formed = all.findLast((each) => each.do === "become");
      if (formed && STILL.test(plain)) {
        delete formed.set;
        continue;
      }
      // What the token just made has: "They have "Sacrifice this token: Add {C}.""
      const [, told] = (made?.do === "create" && made.token.power && /^(?:it has|they have) «(\d+)»$/.exec(plain)) || [];
      if (told) {
        made.token.text = [made.token.text, about.quotes[told]].filter(Boolean).join("\n");
        continue;
      }
      const now = { ...about, prior: [...prior, ...all] },
        from = now.prior.length;
      // What is told in more than one sentence.
      const wide = wideOf(sentences.slice(i), now);
      if (wide) {
        all.push(...wide.items);
        last = { from };
        i += wide.used - 1;
        continue;
      }
      // "Until end of turn, target creature gets +2/+2": the turn said first.
      const lasts = /^until end of turn, /.test(plain),
        [, before, x] = /^(.+?), where X is (.+)$/.exec(plain) || [];
      now.turn = lasts;
      if (lasts) plain = plain.slice("until end of turn, ".length);
      if (x) {
        now.x = measureOf(x, beside(!/\b(?:target|another|each|creatures)\b/.test(before) && "self", now));
        if (!now.x) return null;
        plain = lasts ? before.slice("until end of turn, ".length) : before;
      }
      const list = sentenceOf(plain, now, last);
      if (!list) return null;
      if (list.instead) {
        all.splice(last.from - prior.length, Infinity, ...list.instead);
        last = null;
      } else {
        all.push(...list);
        last = { from };
      }
    }
    all = settled(all, prior.length);
    if (!all) return null;
    const may = !prior.length && !about.lines && all[0].may;
    if (may && all.every((each, i) => !i || (each.hang != null && !each.not))) {
      // What is optional is all of it, and one yes at the start is for the whole.
      const [{ may: _, says, ...first }, ...rest] = all,
        isPaid = PRICE.test(first.do) && !first.who && !isPlayer(first.on) && rest.some((each) => each.hang === 0 && !each.joint);
      all = [isPaid ? { ...first, must: true } : first, ...rest.map(({ hang, joint, ...each }) => (hang && !joint ? { ...each, hang } : joint || isPaid ? each : { ...each, hang }))];
    }
    const does = all.map(({ joint, ...each }) => each);
    if (once && !may && does.filter((each) => each.may).length !== 1) return null;
    return { does, ...(may && !does[0].may && { may: true }), ...(turn && { turn }), ...(once && { once }) };
  }
  // The things of a whole text, or nothing when a part of it makes no sense by itself.
  function settled(all, before) {
    if (!all.length || !all.every(({ n, do: what }) => typeof n !== "number" || (what === "count" ? n && Math.abs(n) <= 100 : n > 0 && n <= 100))) return null;
    // What a table under it does with the number is not known here.
    if (all.some((each, i) => each.do === "roll" && !new RegExp(`"(?:made|same)":${before + i}\\b`).test(JSON.stringify(all)))) return null;
    // What is paid buys something.
    if (all.some((each, i) => each.do === "pay" && !(each.may && all.some((other) => other.hang === before + i && !other.joint)))) return null;
    return all;
  }
  // Whether there is something in it that the table does.
  const isDone = (does) => does.some((each) => !/^(?:hand|point|name|pay|roll)$/.test(each.do));
  const REVEALED = /^target (?:opponent|player) reveals their hand(?: and you|\. you) (?:may )?choose [^.]+?(?: from it| from among them)?\. (?:that player discards (?:that card|those cards)|exile (?:that card|those cards))\.$/i;
  // The cards of the library, that take a sentence to look at and another to say where they go.
  function wideOf(sentences, about) {
    // The hand of somebody else is not here: who plays asks for all of it.
    for (const used of [3, 2]) {
      const text = sentences.slice(0, used).join(" ");
      if (sentences.length >= used && REVEALED.test(text)) return { items: [{ do: "hand", says: capital(text) }], used };
    }
    for (let used = Math.min(5, sentences.length); used; used--) {
      const text = sentences.slice(0, used).join(" "),
        [, may, rest] = /^(?:Then,? )?(you may )?(.+)$/i.exec(text),
        at = about.prior.length;
      if (!/^(?:look at the top|reveal the top|reveal cards from|exile cards from|search your)/i.test(rest)) return null;
      const plain = lower(rest),
        item = digOf(plain, about) || untilOf(plain, about) || (used > 1 && searchOf(oneSearch(plain), about));
      if (item) return { items: may ? optional([item].flat(), at, rest.replace(/\.$/, "")) : [item].flat(), used };
    }
    return null;
  }
  /* Whether a moment comes too late, or too soon, for what is done. A card that left has nowhere to
   * put a counter, and can only go somewhere from the graveyard. The table hears of an attack with
   * its damage, too late for a counter, and of the upkeep with the card of the turn already drawn,
   * too late for what is on top and for the hand as it was. */
  function isLate(what, self, does) {
    const some = (how) => does.some((each) => how.test(each.do)),
      gone = self && (what === "dies" || what === "leaves" || what === "sacrificed");
    if (gone && does.some(({ do: way, on, onto }) => way === "explore" || (on === "self" && !/^(?:raise|recall|exileIt|tuck|copy)$/.test(way)) || onto === "self")) return true;
    if (what === "leaves" && does.some(({ do: way, on }) => (way === "send" && !on) || (on === "self" && /^(?:raise|recall|exileIt)$/.test(way)))) return true;
    if (what === "attacks" && some(/^(?:count|explore|bolster|amass|send|pump|give|become|double|phase|flip)$/)) return true;
    return (what === "upkeep" || what === "draw") && (some(/^(?:mill|look|exile|explore|search|discard|dig|until|reveal|discover|manifest|put)$/) || /"zone":"hand"/.test(JSON.stringify(does)));
  }
  // The things several texts do, one after the other, each still pointing at its own.
  function joined(lists) {
    const shift = (value, by) => {
      if (Array.isArray(value)) return value.map((each) => shift(each, by));
      if (!value || typeof value !== "object") return value;
      return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, PLACED.has(key) && typeof each === "number" ? each + by : shift(each, by)]));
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
      about = { itself, quotes, spell: true, opens: true, x: { x: true }, lines: true },
      does = [],
      asides = [];
    let modes = null;
    for (const whole of linesOf(text)) {
      const line = lineOf(whole, name, quotes).replace(SAYS_NOTHING, "");
      if (modes && /^• /.test(line)) {
        const said = line.slice(2).replace(/^[A-Z][^—.:]{1,40} — /, ""),
          read = doesOf(said, { ...about, lines: false });
        modes.list.push({ says: whole.slice(2), does: read?.does || null, ...(read?.may && { may: true }) });
      } else if (CHOOSE[line] || LED.test(line)) {
        if (modes || does.length) return null;
        const [least, most] = CHOOSE[line] || [1, 1];
        modes = { least, most, ...(!CHOOSE[line] && { led: 2 }), list: [] };
      } else if (ASIDES.some((how) => how.test(line))) asides.push(whole);
      else {
        const read = !modes && doesOf(line, { ...about, prior: does });
        if (!read || read.turn || read.once) return null;
        does.push(...read.does);
      }
    }
    if (modes) {
      modes.most = Math.min(modes.most, modes.list.length);
      if (!modes.list.some((mode) => mode.does)) return null;
    } else if (!does.length) return null;
    if (!modes && !isDone(does)) return null;
    return { spell: true, does, ...(modes && { modes }), ...(asides.length && { asides }) };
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
      // The others of the table press nothing here, and who plays always may.
      [/ Any player may activate this ability\.$/, {}],
      [/ Any player may activate this ability but only as a sorcery\.$/, { sorcery: true }],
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
        about = { itself: itselfOf(name), quotes, own: true, opens: true, prior: [] },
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
      // What was paid may be spoken of: "the sacrificed creature's power".
      about.price = cost;
      // Once it was paid with, there is nothing left of it on the table.
      if (cost.sacrifice === "self" || cost.exile === "self") about.gone = about.left = true;
      const read = doesOf(left, about);
      // With nothing to do for the table, nor to pay, it is all for the person.
      if (!read || read.turn || read.once || (!isDone(read.does) && Object.keys(cost).every((each) => each === "mana" || each === "zone"))) continue;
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

  return { spellOf, pressesOf, of, SAYS_NOTHING, LATER, read: doesOf, isDone, learn, isLate, joined, priceOf, itselfOf, lineOf, linesOf, one, countOf, capital, COLORS, TYPES, HOSTED };
});
