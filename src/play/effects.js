/* What an ability or a spell does, read from its words into a list of things that offers.js knows
 * how to do: "Destroy target artifact.", "draw a card for each Elf you control". All of it is
 * read or nothing is. Every pattern goes from the first letter to the last, and a word that is
 * not known here leaves the whole of it to the person.
 *
 *   does: [{ do, n, on, who, ... }]
 *
 * `n` is a number or what has to be counted: { x }, { that }, { count, side, zone }, { of, on },
 * { most | sum, count, side }, each of them with `times`, `half` and `plus`. `pow` is the number
 * that goes to that power, as in the 2ˣ of a card.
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
 * More of `on`: { came: "card" | "cards" | "player" } is what set the ability off, { linked } the
 * cards that this one exiled before, and zone "among" with { among: { same: i } } the ones that
 * the i-th sent away. `apart: i` is any but what the i-th was about, `single` asks for cards of
 * one graveyard, and a `side` may be a player: { same: i } or { target }.
 * More of `n`: { made: i } for how many the i-th was done to and, with `sum`, how much it came to,
 * { foes }, { domain }, { hues }, { devotion }, { past }, { life }, and { theirs } for the life of
 * each player that it is about, { start } for the life the game began with, { party }, { worn: KIND } for what is attached to the card, and { sorts: "types", side, zone } for how many types there are.
 * Of what the i-th did, { made, over } is the damage over what was enough, { made, size, most } the size of
 * those cards, all together or the greatest, { made, sorts } how many types they are, and `mine` only the ones
 * that were of the person.
 * What nobody can count from here is asked for as X with its words: { x, says }.
 *
 * A kind of what is pointed at may have `loose`: words that the table cannot check, as "that was
 * dealt damage this turn", and that whoever points at it goes by. `random` in `on` leaves it to luck.
 * `state` is a list of which one has to be true: "equipped", "enchanted" or "modified".
 * What is searched for may have them too. `not` in a kind is what it cannot be: { chosen }, { counter }
 * or { types }. A kind may ask for the ones that came this turn (`entered`) or that have the name of
 * another thing in the list (`twin`). A token with a "*" for its size has it in its own words. The
 * `n` of a target may be { foes, plus: 1 }, one of each player, and `apart` with { all }
 * leaves out what the same text made or pointed at.
 * A kind may also be { or: [KIND] }, where each has its own colors or size, as in "artifact or creature
 * with power 4 or greater", and ask for cards that are `worn`: "enchanted", "equipped" or "modified". A
 * number with `also` has another one added to it before it is halved. "All" or "each" of the ones that only
 * the person knows ("each creature that entered this turn") is a { choose } of as many as they say.
 * `sentBy: "self"` asks for the cards that this one exiled, `buried`, among what an item sent away, for the
 * ones that went to a graveyard ("mine" for the one of the person), and `parity` is { of, odd }.
 *
 * Any item may also have
 *   may, says   the person is asked, with these words
 *   hang        only when the item in that place was done, or with `not` only when it was not
 *   if          a condition of conditions.js, { fits: KIND, on } for what some card is, { much: N, least, most } or
 *               { rolled, on } for how a coin fell, or a die between two numbers, or { not } with any of them
 *   by          who deals the damage, when it is not the card
 *   gang        each of `by`, which may be a list, deals as much damage as its own power, to what is in
 *               `on` or, with "dealer", to itself
 *   divide      `n` is shared among what is pointed at
 *   stays, turn whether it lasts, or only for the turn
 *   till        "next" until the next turn of the person, and "nextEnd" until the end of it
 *   final       of what is destroyed or dealt damage, that it cannot be regenerated
 *   pick        the place of the `name` whose color or type it uses
 *
 * What is done besides drawing, destroying and the like
 *   hand { says }                  the table cannot do it, and the person is told with these words
 *   point { on }                   only chooses, for what comes after it
 *   name { what }                  a "color" or a "type" of creature
 *   either { list: [{ says, does }] }   one of them, whose places go on from its own
 *   pay { mana | life | energy }
 *   ask { may, says }              what only the person knows, for the rest to hang from
 *   later { at, of, does }         waits for "end", "myEnd", "upkeep", "anyUpkeep", "combatEnd", or
 *                                  for this card ("leaves") or that one to go away: "left" for any
 *                                  place, "dies" for the graveyard, tokens too, and "lost" for
 *                                  there or exile. What is `brief` stops waiting with the turn
 *   copy { on, n, as, tapped }  clone { on, onto, as, own, named, card, turn }  again { on, n }    a
 *                                  token, a card that becomes another, and a spell done once more
 *   become { on, types, pt, colors, set, turn }   `set` takes the place of what it was
 *                                  `more` adds the colors to the ones it has
 *   attach { what, on, role }      `what` is another card than the one that says it, and a Role
 *                                  takes the place of the one that was there
 *   total { n }                    the life becomes that
 *   strip { on, n }                counters of whichever kind, when there is only one
 *   control { on, until }  fight { on, with }  phase  flip
 *   double { on, kind }  clear { on, kind }  pass { by, on, kind, n }   counters, all kinds without
 *                                  `kind`, and `pass` puts the ones of a card on another
 *   pump { twice }                 "power" or "both" doubled, or "switch"
 *   repeat { since, n, may, if }   does again what there is from that place on, so many times, while
 *                                  the person says yes or while the condition is met
 *   raise { on, down }             onto the battlefield, and face down with `down`
 *   counter { on, unless, to }     a spell of this table, that somebody may pay for
 *   reveal { n }  dig { n, take, to, rest, mixed, reveal }  until { kind, to, rest, mixed }
 *   turns { n, on }  combats { n, main }    more turns after this one, and more combats in it, each with a
 *                                  main phase after it
 *   reveal may have `parley`, when the others show theirs too, which are asked for as { x, says, others }
 *   freeze { on, n, by, tapped }   they do not untap in the next step, or in `n` of them, or for as long as
 *                                  this card is there (`by`), and `tapped`
 *   regenerate { on }  fog { to, by, on, way, combat, without, hue, except, till, n, once, gain }   what would be dealt is
 *                                  prevented: `way` is whether the ones of `on` take it ("to"), deal it ("by") or "both",
 *                                  `n` how much of it, `once` only the next time, and `gain` the life for it
 *   allow { on, till, by, most, cast, free, cost, ends, owner }   what may be played from the exile or from the graveyard:
 *                                  `till` also "endStep", `by` for as long as the card is there, `most` so many of
 *                                  them, `cast` but no land, `ends` where the spell goes instead of the graveyard
 *   cast { on, cast, free, ends }  the same right now or not at all, from wherever it is
 *   discover { n }  manifest  put { from, n, to, upTo }  tuck { on | zones }  poison
 *   roll { n, sides, add }         { made, end: "high" | "low" } is one of the dice. A row of its table that is not
 *                                  known is a `hand` with its numbers in `if`, and the other rows are still done
 * The places of other items are in the keys of PLACED, which move with the list.
 *
 *   spellOf    an instant or a sorcery, whole
 *   pressesOf  the abilities with a cost before a colon, and the ones that a keyword stands for
 *   castsOf    the other places it can be cast from, as flashback and escape
 *
 * A cost is { tap, untap, mana, life, energy, sacrifice, discard, exile, tapOther, untapOther, crew, bounce,
 * also, counters, strip, exert, put, mill, exileTop, detach, loyalty, blight, shown, stow, release }: `stow` is
 * how many cards of the hand go on top of the library, `release` how many that this one exiled go to a
 * graveyard, `also` is what is sacrificed besides the first, and `strip` the counters of any permanent. An
 * ability may ask for something before it is pressed: `if` is a condition (conditions.js), `once` is each turn,
 * `ever` is once at all, `only` are the words of a limit that nobody checks here, and `less` is what takes from
 * its mana. What was paid with is told by { paid: "sacrifice" }, until the price is in the same list
 * (`joined`). Modes with `worth` cost what each of them says, and together no more than that. costs.js puts all
 * of it together for a game. */
(function (root, factory) {
  // What reads conditions asks this file too, so it is only looked for when it is needed.
  const node = typeof module === "object" && module.exports;
  const api = factory(() => (node ? require("./answers.js") : root.PlayAnswers));
  if (node) module.exports = api;
  else root.PlayEffects = api;
})(globalThis, function (answersNow) {
  "use strict";
  const NUMBERS = ["", "a", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"],
    MANY = "(an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|fifty|\\d+)",
    // The same, or a number that the text does not print.
    MUCH = "(an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|\\d+|X|(?:twice|two times|three times|four times|five times|half-up|half-down) X|(?:twice )?that (?:many|much))";
  const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100 };
  const countOf = (word) =>
    /^\d+$/.test(word) ? Number(word) : TENS[word] || Math.max(0, NUMBERS.indexOf(word === "an" || word === "one" ? "a" : word));
  const TYPES = ["Creature", "Artifact", "Enchantment", "Land", "Planeswalker", "Battle"],
    COLORS = { white: "W", blue: "U", black: "B", red: "R", green: "G" },
    capital = (word) => word[0].toUpperCase() + word.slice(1),
    lower = (text) => text[0].toLowerCase() + text.slice(1),
    // "Elves", "Allies", "Foxes", "creatures": the word for one of them.
    ONES = [
      [/^(?:Plains|Mice|Cyclops|Aurochs|Thalakos|Astartes|Custodes|.*[su]s)$/, (word) => (word === "Mice" ? "Mouse" : word)],
      [/^(?:Zombie|Faerie|Eye|Pixie|Cave|Slave)s$/, (word) => word.slice(0, -1)],
      [/ves$/, (word) => word.slice(0, -3) + "f"],
      [/ies$/, (word) => word.slice(0, -3) + "y"],
      [/(?:x|ch|sh|ss|us|o)es$/, (word) => word.slice(0, -2)],
      [/s$/, (word) => word.slice(0, -1)],
    ],
    one = (word) => ONES.find(([how]) => how.test(word))?.[1](word) || word;
  // Abilities that a token has by a word, as they are written after "with".
  const WORD =
    "(?:flying|haste|trample|vigilance|lifelink|deathtouch|menace|reach|defender|first strike|double strike|hexproof|" +
    "indestructible|prowess|decayed|changeling|infect|toxic \\d+|firebending \\d+|flash|fear|intimidate|shadow|banding|training|exalted|undying|persist|" +
    "myriad|melee|mentor|battle cry|devoid|unleash|riot|(?:plains|island|swamp|mountain|forest)walk|ward \\{\\d\\}|crew \\d+|equip \\{\\d\\}|protection from (?:white|blue|black|red|green))";
  // The ones that can be given for the turn and that the table knows what to do with (keywords.js).
  const GIVEN =
    "(?:flying|haste|trample|vigilance|lifelink|deathtouch|menace|reach|defender|first strike|double strike|hexproof|" +
    "indestructible|shroud|infect|wither|fear|intimidate|shadow|skulk|horsemanship|banding|(?:plains|island|swamp|mountain|forest)walk)";
  const HOSTED = /^(?:enchanted|equipped) (?:creature|permanent|artifact|land|planeswalker|enchantment|Equipment|Vehicle|Plains|Island|Swamp|Mountain|Forest)$/;
  // Whether some words are the name of the card, or "this creature".
  const itselfOf = (name) => (words) =>
    words === "~" ||
    (/^this [A-Za-z]+$/.test(words) && !/^this (?:spell|card|turn|ability|door)$/.test(words)) ||
    (/^[A-Z]/.test(words) && !/^(?:The|A|An)$/.test(words) && (name.startsWith(words + " ") || name.startsWith(words + ",")));

  /* ---- Which cards ---- */

  const WITH = /^(.+?) (with|without) (flying|reach|defender|haste|first strike|double strike|deathtouch|lifelink|menace|trample|vigilance|indestructible|infect|shadow|horsemanship|hexproof|shroud|skulk)$/,
    SIZED = /^(.+?) with (power|toughness|mana value) (\d+|X)( or less| or greater)?$/,
    WORN = /^(.+?) with (?:an? (\S+) counter|(?:a |one or more )?counters?|(\+1\/\+1) counters) on (?:it|them)$/,
    // A side of the text that only the person can check, of something that they point at.
    LOOSE = [
      / that (?:was|were) dealt damage (?:this turn|by ~ this turn|by this creature this turn)$/,
      / that (?:dealt|has dealt) (?:combat )?damage to (?:you|one of your opponents) this turn$/,
      / that blocked or was blocked by an? [a-z ]+ this turn$/,
      / that(?:'s| is) attacking alone$/,
      / that(?:'s| is| are) attacking you(?: or a planeswalker you control)?$/,
      / that(?:'s| is| are)(?: attacking or| attacking,)? (?:blocking|enchanted|equipped|modified|enchanted or equipped)$/,
      / (?:blocking|blocked by|blocking or blocked by) (?:~|this creature|it|equipped creature|enchanted creature)$/,
      / that (?:attacked|blocked|was blocked|became blocked|attacked or blocked|entered|entered the battlefield|came under your control|became tapped) this turn$/,
      / that (?:shares?|each share) an? (?:color|creature type|card type)(?: with (?:(?! and ).)+)?$/,
      / that targets? (?:you|~|this creature|enchanted creature|only a single creature|a creature|a permanent|a creature or player|an? (?:[a-zA-Z]+ )*?(?:creature|permanent|land|artifact|planeswalker)(?: or (?:planeswalker|player|artifact))? you control|you or an? (?:[a-z]+ )*(?:creature|permanent) you control|one or more creatures you control)$/,
      / with a single target$/,
      / whose controller was dealt combat damage by (?:~|this creature) this turn$/,
      / with mana value less than or equal to the number of cards in its controller's graveyard$/,
      / that wasn't cast from its owner's hand$/,
      / with \{X\} in its mana cost$/,
      / that has an activated ability with \{T\} in its cost$/,
      / that doesn't have the same name as another permanent you control$/,
      / (?:~|it|this creature)(?:'s| is) blocking$/,
      / with total power and toughness \d+ or (?:less|greater)$/,
      / attached to (?:~|this creature)$/,
      / with (?:different|the same) names?$/,
      / controlled by different players$/,
      / with equal (?:power|toughness)$/,
      / with different (?:powers|mana values|controllers)$/,
      / attached to (?:an?|another|target) (?:creature|permanent|land|artifact)(?: you control| an opponent controls)?$/,
    ],
    LOOSELY = /^(nonattacking|blocked|unblocked|modified|enchanted|equipped|face-down|suspected) /,
    SIDES = [
      [/ you control$/, "mine"],
      [/ (?:an opponent controls|your opponents control|each opponent controls|you don't control)$/, "theirs"],
      // Whoever was named before, or came with the moment.
      [/ defending player controls$/, "theirs"],
      [/ (?:that player|that opponent|they|that player or that planeswalker's controller) controls?$/, "them"],
      [/ target player controls$/, "target player"],
      [/ target opponent controls$/, "target opponent"],
    ],
    PLACES = [
      [/ (?:from|in) your graveyard$/, "graveyard", "mine"],
      [/ (?:from|in) (?:a graveyard|graveyards|any graveyard|all graveyards|each graveyard)$/, "graveyard", "any"],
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
  const ALSO = / that(?:'s|'re| is| are) (?:either )?((?:an? )?(?:token|artifact|enchantment|legendary|[A-Z][a-z]+)(?:(?:, or |, | or )(?:an? )?(?:token|artifact|enchantment|legendary|[A-Z][a-z]+))*)$/,
    OUTLAWS = ["Assassin", "Mercenary", "Pirate", "Rogue", "Warlock"];
  const thingOf = (said, x, isAll = false) => plainOf(said, x, isAll) || eachOf(said, x, isAll);
  function plainOf(said, x, isAll) {
    const kind = {},
      found = { kind };
    said = said.replace(/^([^,]*?cards?) each (?=with )/, "$1 ");
    // "noncreature artifact or noncreature enchantment": what neither of them is is said of each.
    const [, not, one0, two0] = /^non(creature|land) (artifact|enchantment|land|planeswalker) or non\1 (artifact|enchantment|land|planeswalker)$/.exec(said) || [];
    if (not) return { kind: { without: [capital(not)], types: [[capital(one0)], [capital(two0)]] } };
    let left = said,
      also = null,
      cut;
    const take = (how) => (cut = how.exec(left)) && ((left = left.slice(0, cut.index)), true),
      keep = (how) => (cut = how.exec(left)) && ((left = cut[1]), true);
    if (take(/ other than (?:~|this [a-z]+)$/)) found.other = true;
    if (take(/ that entered(?: the battlefield)? this turn$/)) kind.entered = true;
    for (let again = true; again; ) {
      again = false;
      for (const [how, zone, side] of PLACES) if (!found.zone && !found.side && take(how)) (Object.assign(found, { zone, side }), (again = true));
      for (const [how, side] of SIDES) if (!found.zone && !found.side && take(how)) ((found.side = side), (again = true));
      if (!found.side && take(/ on the battlefield$/)) ((found.side = "any"), (again = true));
      if (!kind.color && take(/ that(?:'s|'re| is| are) one or more colors$/)) ((kind.color = Object.values(COLORS)), (again = true));
      if (!kind.color && take(new RegExp(` that(?:'s|'re| is| are) (${COLOR})(?: or (${COLOR}))?$`))) ((kind.color = [cut[1], cut[2]].filter(Boolean).map((word) => COLORS[word])), (again = true));
      if (!kind.not && take(/ that (?:isn't|aren't) of the chosen (type|color)$/)) ((kind.not = { chosen: cut[1] }), (again = true));
      if (!kind.chosen && !/ that (?:isn't|aren't) of/.test(left) && take(/ (?:of (?:the chosen|that) |that(?:'s|'re| is| are) (?:the chosen|that) )(type|color)$/)) ((kind.chosen = cut[1]), (again = true));
      if (!kind.not && take(/ without an? (\S+) counter on (?:it|them)$/)) ((kind.not = { counter: cut[1] }), (again = true));
      if (!kind.not && take(/ (?:with no|without any) (?:(\S+) )?counters on (?:it|them)$/)) ((kind.not = { counter: cut[1] || "any" }), (again = true));
      if (!kind.parity && take(/ with (?:an )?(odd|even) (power|toughness|mana value)$/)) ((kind.parity = { of: cut[2] === "mana value" ? "mv" : cut[2], odd: cut[1] === "odd" }), (again = true));
      if (!kind.worn && take(/ that(?:'s|'re| is| are) (enchanted|equipped|modified)$/)) ((kind.worn = cut[1]), (again = true));
      if (!kind.not && take(/ that (?:isn't|aren't) (enchanted|equipped|modified)$/)) ((kind.not = { worn: cut[1] }), (again = true));
      if (!kind.not && !found.side && take(/ except for (commanders|tokens|lands and tokens|artifact creatures|legendary creatures)$/)) ((kind.not = cut[1] === "lands and tokens" ? { types: [["Land"], ["Token"]] } : plainOf(cut[1], x, true).kind), (again = true));
      if (!kind.not && take(/ that(?:'s| is|'re| are) not historic$/)) ((kind.not = { types: [["Artifact"], ["Legendary"], ["Saga"]] }), (again = true));
      // "That's an artifact or a Human", of each of the ones before.
      if (!also && take(ALSO)) ((also = cut[1].split(/, or |, | or /).map((word) => capital(word.replace(/^an? /, "")))), (again = true));
      if (!kind.without && take(/ that (?:isn't|aren't) (?:an? )?(legendary|[A-Z][a-z]+)$/)) ((kind.without = [capital(one(cut[1]))]), (again = true));
      if (!kind.without && take(/ that (?:isn't|aren't) an? ((?:[A-Z][a-z]+, )*[A-Z][a-z]+,? or [A-Z][a-z]+)$/)) ((kind.without = cut[1].split(/, or |, | or /)), (again = true));
      if (!kind.without && take(/ except for ((?:[A-Z][a-z]+, )*(?:and )?[A-Z][a-z]+s)$/)) ((kind.without = cut[1].split(/, and |, | and /).map(one)), (again = true));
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
      } else if (keep(WORN)) ((kind.counter = cut[2] || cut[3] || "any"), (again = true));
    }
    if (found.side === "single") ((found.side = "any"), (found.single = true));
    if (take(/ that attacked this turn$/)) kind.attacked = true;
    // Only of what came to the person the table keeps when it did.
    if (kind.entered && (found.side !== "mine" || found.zone)) return null;
    const cards = / cards?$|^cards?$/.test(left);
    if (cards !== ["graveyard", "hand"].includes(found.zone || "") && !(cards && !found.zone && !found.side)) return null;
    // With a space after it, "green card" has its color to be read as in "green creature card".
    if (cards) ((left = left.replace(/ ?cards?$/, "").replace(/.$/, "$& ")), (found.card = true));
    const without = [];
    let narrow = false; // a word that would be of the first of several kinds, or of all of them
    for (;;) {
      if ((cut = /^commanders?$/.exec(left))) kind.commander = true;
      else if ((cut = /^other /.exec(left))) found.other = true;
      else if ((cut = /^nontoken,? /.exec(left))) kind.token = false;
      else if ((cut = /^(\d+)\/(\d+) (?=creatures?$)/.exec(left)) && !kind.power && !kind.toughness) for (const [at, what] of ["power", "toughness"].entries()) kind[what] = { least: Number(cut[at + 1]), most: Number(cut[at + 1]) };
      else if ((cut = /^(mono|multi)colored /.exec(left))) kind.hues = cut[1] === "mono" ? { least: 1, most: 1 } : { least: 2 };
      else if ((cut = new RegExp(`^non(${COLOR}),? `).exec(left))) kind.notColor = [...(kind.notColor || []), COLORS[cut[1]]];
      else if (!kind.not && (cut = /^noncommander /.exec(left))) kind.not = { commander: true };
      else if ((cut = /^commander (?=creatures?$)/.exec(left))) kind.commander = true;
      else if ((cut = /^non-outlaw /.exec(left))) without.push(...OUTLAWS);
      else if ((cut = /^non-?(land|creature|artifact|enchantment|planeswalker|basic|legendary|snow|[A-Z][a-z]+),? /.exec(left))) without.push(capital(cut[1]));
      else if ((cut = /^(un)?tapped /.exec(left))) kind.tapped = !cut[1];
      else if ((cut = /^(modified|enchanted|equipped) (?=creatures?$|permanents?$)/.exec(left))) kind.state = [cut[1]];
      else if ((cut = /^attacking or blocking /.exec(left))) kind.attacking = kind.blocking = true;
      else if ((cut = /^(attacking|blocking) /.exec(left))) kind[cut[1]] = true;
      else if ((cut = new RegExp(`^((?:${COLOR}, )*${COLOR}),? or (${COLOR}) `).exec(left))) kind.color = [...cut[1].split(", "), cut[2]].map((word) => COLORS[word]);
      else if ((cut = new RegExp(`^(${COLOR}) `).exec(left))) kind.color = [COLORS[cut[1]]];
      else if ((cut = /^colorless /.exec(left))) kind.color = [];
      else if (!kind.worn && (cut = /^(enchanted|equipped|modified) /.exec(left))) kind.worn = cut[1];
      else break;
      // "A tapped artifact or creature" is a tapped one whichever it is.
      if (!/^other|^nontoken|^(?:un)?tapped|^legendary/.test(cut[0])) narrow = true;
      left = left.slice(cut[0].length);
    }
    left = left.trim();
    if (left === "historic") {
      if (narrow) return null;
      kind.types = [["Artifact"], ["Legendary"], ["Saga"]];
      return found;
    }
    // "Assassins, Mercenaries, Pirates, Rogues, and Warlocks are outlaws."
    if (!also && /^outlaws?(?: creatures?)?$/.test(left)) {
      kind.types = OUTLAWS.map((word) => [word, ...(/creature/.test(left) ? ["Creature"] : [])]);
      if (without.length) kind.without = [...(kind.without || []), ...without];
      return found;
    }
    if (/^tokens?$| tokens?$/.test(left)) {
      if (kind.token != null) return null;
      ((kind.token = true), (left = left.replace(/ ?tokens?$/, "")), (narrow = true));
    }
    if (also && (!left || cards || /[ ,](?:and|or|and\/or) /.test(left))) return null;
    if (without.length) kind.without = [...(kind.without || []), ...without];
    if (!left) return cards || kind.token != null || kind.commander ? found : null;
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
        // "Another creature or a Blood token"
        else if (/^tokens?$/.test(word) && words.length) words.push("Token");
        else if (/^[A-Z][a-z'-]+(?:-[A-Z][a-z]+)?$/.test(word)) words.push(plain);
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
    if (also) kind.types = also.map((word) => [...lists[0], word]);
    else if (lists.some((words) => words.length)) kind.types = lists;
    return found;
  }

  /* Two kinds that are each what it says, where one word for both would be wrong: "land or nonblack
   * creature", "artifact, enchantment, or creature with power 4 or greater". What comes before the
   * first may be of both, so it is only read when that one is a single word, or when each of them
   * has its own article: "a red creature card or an artifact creature card". */
  const WHERE = / (?:(?:you control|an opponent controls|you don't control|your opponents control|on the battlefield)|from (?:your graveyard|a graveyard|your hand|an opponent's graveyard))$/;
  function eachOf(said, x, isAll) {
    const [tail = ""] = WHERE.exec(said) || [],
      // "Artifact and/or enchantment cards each with mana value 2 or less" is said of all of them.
      [sized = "", of] = / each( with (?:mana value|power|toughness) \S+ or (?:less|greater))$/.exec(said.slice(0, said.length - tail.length)) || [],
      parts = said.slice(0, said.length - tail.length - sized.length).split(isAll ? /,? (?:and\/or|or|and) (?!less\b|greater\b|more\b)|, / : /,? (?:and\/)?or (?!less\b|greater\b|more\b)|, /);
    // "A creature card and/or a land card" may be one of each.
    if (parts.length < 2 || parts.length > 5 || (!isAll && / and\/or an? /.test(said))) return null;
    const last = parts.at(-1),
      isApart = parts.slice(1).every((part) => /^an? /.test(part)) || parts.every((part) => /^[A-Za-z ]+ card$/.test(part)),
      heads = parts.slice(0, -1).map((part) => part.replace(/^an? /, "")),
      isCard = /\bcards?\b/.test(last);
    if (!isApart) {
      // "A blue or artifact card" is either, and "a red or nontoken creature" nobody knows.
      const isHue = heads.some((part) => COLORS[part]);
      if (!heads.every((part) => /^(?:[A-Z][a-z'-]+|basic|token|(?:land |artifact |enchantment )?[a-z]+)(?: cards?)?$/.test(part) && (isHue || !/^(?:non|legendary|snow|tapped|untapped|attacking|blocking|other|colorless|historic|multicolored)/.test(part))) || /^an? /.test(last)) return null;
      if (isHue && !(heads.length === 1 && /^[a-z]+ card$/.test(last))) return null;
      // A size is only of the creature, and any other thing that is said at the end may be of all.
      if (/ (?:with|without|that|named|other than|except|in|from|of) /.test(last) && (!/^[^,]*\bcreatures?(?: cards?)? with (?:power|toughness) \S+(?: or less| or greater)?$/.test(last) || heads.some((part) => /^(?:creature|permanent|Vehicle|token|card|[A-Z])/.test(part)))) return null;
    }
    const all = [...heads, last.replace(/^an? /, "")].map((part) => plainOf(part + (isCard && !/\bcards?\b/.test(part) ? " card" : "") + (of || "") + tail, x, isAll)),
      [first] = all;
    if (!all.every((thing) => thing && thing.side === first.side && thing.zone === first.zone && !thing.card === !first.card && !thing.single && Object.keys(thing.kind).length)) return null;
    const isPlain = all.every(({ kind }) => kind.types?.length === 1 && Object.keys(kind).length === 1);
    return { ...first, kind: isPlain ? { types: all.map(({ kind }) => kind.types[0]) } : { or: all.map(({ kind }) => kind) }, ...(all.some(({ other }) => other) && { other: true }) };
  }

  /* The same in the middle of a text: "that player controls" is of whoever was named, "of the
   * chosen type" of the type that was, and a size may be compared with something that is counted. */
  const COMPARED = /^(.+?) with (power|toughness|mana value) (less than or equal to|greater than or equal to|equal to|less than|greater than) (.+?)((?: (?:you control|an opponent controls|you don't control|your opponents control|from your graveyard|from a graveyard|from your hand))?)$/;
  /* The same of what the person points at, who also sees what is written nowhere on this table, as
   * the damage that it was dealt: `loose` has those words, and it is for them to go by. */
  function pointed(said, about, read = seen, known = false) {
    const found = read(said, about);
    if (found) return found;
    const loose = [];
    // Who has it on the table is who it is of, but for what was taken from somebody.
    if (/ you own$/.test(said)) {
      const thing = pointed(said.replace(/own$/, "control"), about, read);
      return thing && { ...thing, kind: { ...thing.kind, loose: [...(thing.kind.loose || []), "you own"] } };
    }
    let left = said;
    for (let again = true; again; ) {
      again = false;
      for (const how of LOOSE) {
        const cut = how.exec(left);
        if (cut) (loose.push(cut[0].trim()), (left = left.slice(0, cut.index)), (again = true));
      }
      const [first, word] = LOOSELY.exec(left) || [];
      if (first) (loose.push(word), (left = left.slice(first.length)), (again = true));
    }
    const thing = loose.length ? read(left, about) : null;
    return thing ? { ...thing, kind: { ...thing.kind, loose } } : known ? null : loosely(said, about, read);
  }
  /* The last words of what is pointed at, when nobody here knows them: "target creature with the
   * highest toughness". Whose it is has to be known, and nothing else that is done may hide in them. */
  const HIDES = /[,.;:«»~]|\bor (?:an? )?(?:[a-z]+ )*(?:creature|permanent|card|artifact|enchantment|land|planeswalker|player|spell)s?\b|\bwho does\b|\b(?:and(?!\/)|then|if|unless|until|for each|each|where|instead|during|may|to(?! its|(?= the))|choice|X|you|your|chosen|graveyards?|library|libraries|hand|exile|exiled|this way|that player|with that|they|their|gains?|gets?|loses?|deals)\b/;
  function loosely(said, about, read) {
    const [, whose = ""] = /( (?:you control|an opponent controls|your opponents control|you don't control))(?= (?:that|with|without|other than|whose|attached|blocking|blocked) )/.exec(said) || [],
      plain = said.replace(whose, "");
    for (const { index } of [...plain.matchAll(/ (?=(?:that|with|without|other than|whose|attached|blocking|blocked) )/g)].reverse()) {
      const tail = plain.slice(index + 1),
        thing = !HIDES.test(tail) && !/ that$|^(?:that|with) (?:can|has|have|doesn't|untap)\b/.test(tail) && read(plain.slice(0, index) + whose, about);
      // "Artifact or creature with power 4 or greater": of which of them it is said, nobody knows.
      if (thing) return thing.kind.types?.length > 1 ? null : { ...thing, kind: { ...thing.kind, loose: [tail] } };
    }
    return null;
  }
  /* "Creature cards with different names from your graveyard": what nobody here knows comes before
   * the place, and is for who chooses them. "All" of some that only the person can tell are as
   * many as they say. */
  const THERE = /^ that (?:were|was) put there from (?:the battlefield|anywhere) this turn$|^ that you (?:cycled or discarded|discarded|cycled) this turn$/;
  function placed(said, about) {
    const [, head, sized = "", tail, place] = /^(.+? cards?)( with (?:mana value|power|toughness) (?:\d+|X) or less)?( (?:that|with|other than) .+?)( from (?:your graveyard|a graveyard|a single graveyard|an opponent's graveyard|your hand))$/.exec(said) || [],
      thing = head && (THERE.test(tail) || !HIDES.test(tail)) && seen(head + sized + place, about);
    return thing ? { ...thing, kind: { ...thing.kind, loose: [tail.trim()] } } : null;
  }
  const LESSER = / with (?:an )?(equal or )?(lesser|greater) (power|toughness|mana value)\b/;
  /* "With lesser mana value" says nothing of what it is less than: it is the one that the moment
   * was about, or the card itself when nothing else was named. */
  function lesserOf([all, equal, way, what], said, about, isAll) {
    const { prior = [], came, own } = about;
    if (about.spell || prior.length) return null;
    const on = came === "one" ? { came: "card" } : own ? "self" : null,
      thing = on && seen(said.replace(all, ""), about, isAll),
      key = MEASURES[what];
    if (!thing || thing.kind[key]) return null;
    const n = { of: key, on, ...(!equal && { plus: way === "lesser" ? -1 : 1 }) };
    thing.kind[key] = way === "lesser" ? { most: n } : { least: n };
    return thing;
  }
  /* "Each other creature you control that shares a creature type with it": `kin` is that one, and
   * "other" is said of it. */
  const KIN = / that shares? (?:a|at least one) creature type with (.+)$/;
  function kinOf([all, whom], said, about, isAll) {
    const on = whomOf(whom, about),
      thing = on && !on.paid && isOne(on, about) && seen(said.replace(all, ""), about, isAll);
    if (!thing || thing.kind.chosen) return null;
    const { other, ...rest } = thing;
    return { ...rest, kind: { ...thing.kind, kin: { on, ...(other && { other }) } } };
  }
  function seen(said, about, isAll = false) {
    const kin = KIN.exec(said);
    if (kin) return about ? kinOf(kin, said, about, isAll) : null;
    const lesser = LESSER.exec(said);
    if (lesser) return lesserOf(lesser, said, about, isAll);
    let [, start, what, how, than, tail] = COMPARED.exec(said) || [];
    // "less than or equal to the number of Plains you control": the Plains are yours, and it may be anybody's.
    if (tail && /^the number of /.test(than) && /^ (?:you|your|an) .*control/.test(tail)) [than, tail] = [than + tail, ""];
    const thing = thingOf(start ? start + tail : said, about.x, isAll);
    if (!thing) return null;
    if (start) {
      const n = than === "X" ? about.x : measureOf(than, about),
        by = how === "less than" ? -1 : how === "greater than" ? 1 : 0,
        key = MEASURES[what];
      if (!n || typeof n === "number" || (n.plus && by) || thing.kind[key] || /among/.test(than) || (n.of === "counters" && n.on !== "self")) return null;
      const end = by ? { ...n, plus: by } : n;
      thing.kind[key] = { ...(!/less/.test(how) && { least: end }), ...(!/greater/.test(how) && { most: end }) };
    }
    if (thing.side === "them") {
      const i = (about.prior || []).findLastIndex(points);
      if (i >= 0) thing.side = { same: i };
      else if (about.player) thing.side = { came: "player" };
      // Of the only opponent there is, when what was pointed at is an opponent's.
      else if (about.prior?.length && about.prior.at(-1).on?.side === "theirs" && about.prior.at(-1).on.target) thing.side = "theirs";
      else return null;
    } else if (/^target/.test(thing.side || "")) thing.side = { target: thing.side.slice(7) };
    const { chosen = thing.kind.not?.chosen } = thing.kind;
    if (chosen) {
      const i = (about.prior || []).findLastIndex((each) => each.do === "name" && each.what === chosen);
      if (i < 0 && (about.spell || about.gone)) return null;
      (thing.kind.chosen ? thing.kind : thing.kind.not).chosen = i < 0 ? { what: chosen } : { what: chosen, pick: i };
    }
    return thing;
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
  const HOLDS =
      /^(?:destroy|exileIt|bounce|raise|recall|damage|pump|give|tap|untap|count|send|search|sacrifice|attach|create|copy|point|become|control|double|phase|fog|regenerate|freeze|flip|clear|fight|mill|exile|reveal|discard|dig|until|counter|tuck|manifest|again)$/,
    // Of these it is a card that is not on the table, and only some things are said of one.
    AWAY = /^(?:mill|exile|reveal|discard|dig|until|counter|tuck)$/,
    // What came from there to the table is as any other on it.
    isAway = ({ do: what, to }) => AWAY.test(what) && to !== "battlefield",
    ASIDE = /^(?:draw|gain|lose|total|drain|treat|burn|hurt|look|player|shuffle|helper|repeat|mana|poison|pay|name|roll|later|proliferate|put|ask|allow)$/,
    SINGLE = /^(?:it|he|she|him|her|that (?:creature|permanent|artifact|enchantment|land|planeswalker|card|token|spell|Equipment|Aura|Vehicle)|the (?:token|creature|artifact|permanent|(?:exiled|milled|revealed|discarded) card))$/,
    SEVERAL = /^(?:they|them|those (?:creatures|permanents|artifacts|lands|cards|tokens)|the (?:tokens|(?:exiled|milled|revealed|discarded) cards)|each of (?:them|those (?:creatures|permanents|tokens))|all those cards)$/;
  // Whether an item is about one card only.
  function isAlone(prior, i) {
    const { do: what, on, n, take } = prior[i];
    if (what === "until") return !n || n === 1;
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
  const NO_CREATURE = /^(?:Land|Artifact|Enchantment|Planeswalker|Forest|Island|Swamp|Mountain|Plains)$/,
    isNoCreature = (types) => !!types?.every((words) => !words.includes("Creature") && words.some((word) => NO_CREATURE.test(word)));
  /* The last thing that was named before, as an index in the list, or "self" and "host". Nothing
   * when the words do not agree with it, or when what came before has no card of its own. */
  function backTo(words, { prior, own, came }, off = false) {
    // "Return the chosen cards to the battlefield", which were pointed at before.
    const [, picked] = /^the chosen (creature|permanent|card)s?$/.exec(words) || [];
    if (picked) {
      const i = prior.findLastIndex((each) => each.do === "point" && !isPlayer(each.on));
      return i >= 0 && prior.filter((each) => each.do === "point").length === 1 ? { same: i } : null;
    }
    const single = SINGLE.test(words);
    if (came === "spell" && words === "that spell" && !prior.some((each) => each.do === "counter")) return { came: "card" };
    if (came === "one" && /^that [A-Z][a-z]+$/.test(words) && !single) return { came: "card" };
    if (!single && !SEVERAL.test(words)) return null;
    for (let i = prior.length - 1; i >= 0; i--) {
      const { do: what, on, who } = prior[i];
      if (ASIDE.test(what) || prior[i].rider || (what === "fog" && !on) || (what === "point" && isPlayer(on))) continue;
      // What was only told of the one that was chosen leaves it as the one that is meant.
      if (what === "hand" && i && prior[i - 1].do === "point" && /\bthat (?:creature|permanent|land|artifact|planeswalker)\b/i.test(prior[i].says) && !/\b(?:create|target(?! of)|tokens?|cards?|another|other)\b/i.test(prior[i].says)) continue;
      if (what === "hand" && words === "that spell" && /\bthat spell\b/.test(prior[i].says) && !/\b(?:target(?!s)|cast|copy)\b/.test(prior[i].says)) continue;
      // "Create a token, then mill two cards. Put a counter on the token"
      if (/^the tokens?$/.test(words) && !/^(?:create|copy)$/.test(what)) continue;
      if (what === "again" && !(off && words === "it")) return null;
      if (what === "damage" && (who || isPlayer(on))) continue;
      // A token that was just made is no card.
      if (what === "create" && words === "that card") {
        if (!came) return null;
        continue;
      }
      // "The exiled card" is of the last thing only when that one exiled it.
      const [, way] = /^the (exiled|milled|revealed|discarded) cards?$/.exec(words) || [];
      const stacked = what === "counter" || (what === "point" && on.zone === "stack");
      if ((stacked ? words !== "that spell" && !(off && words === "it") : words === "that spell") || (way && !(way === "revealed" ? what === "reveal" : WAYS[way].includes(what)))) return null;
      if (on === "self" && /^that /.test(words) && !own) continue;
      // "You may sacrifice a Forest. If you do, that creature..." is the one that set it off.
      if (came && /creature/.test(words) && isNoCreature((on?.choose || on?.target)?.types)) continue;
      if (came && words === "that land" && !JSON.stringify((on?.choose || on?.target)?.types || []).includes("Land")) continue;
      if (!HOLDS.test(what) || who || isPlayer(on) || (isAway(prior[i]) && !off)) return null;
      if (isAlone(prior, i) !== single || (what === "send" && !on)) return null;
      if (/^(?:copy|dig|until|mill|exile|reveal|discard)$/.test(what)) return { same: i };
      return on === "self" || on === "host" || on?.same != null || on?.came ? on : { same: i };
    }
    if (own && /^(?:it|he|she|him|her|they|them)$/.test(words)) return "self";
    /* The one that the moment was about: "Whenever another creature you control enters, it gains
     * haste." Of a spell only some things are said, and of the two that met in a block only "that
     * creature" says which one it is. */
    if (came === "spell") return off && words === "it" ? { came: "card" } : null;
    if (words === "that spell" || !came) return null;
    if (came === "that") return !prior.length && /^that (?:creature|permanent)$/.test(words) ? { came: "card" } : null;
    return single === (came === "one") ? { came: single ? "card" : "cards" } : null;
  }
  const isPlayer = (on) => (typeof on?.target === "string" && on.target !== "any") || on?.came === "player",
    // Whether an item points at a player, to be "that player" later.
    points = ({ on, who }) => isPlayer(on) || isPlayer(who);

  // The only one that "all other creatures" of a spell leaves out: the ones made or pointed at.
  const besides = (prior) => {
    const found = prior.flatMap(({ do: what, on }, i) => (what === "create" || what === "copy" || (on?.target && !isPlayer(on)) ? [i] : []));
    return found.length === 1 ? found[0] : -1;
  };

  /* Which cards some words are about, as `on` has them. `choose` allows a choice without target,
   * and `plural` the ones that are all of them with no word that says it: "creatures you control
   * get +1/+1". */
  const AMONG = "(?:them|those cards|the (?:milled|exiled|revealed|discarded) cards|the cards (?:milled|exiled|revealed|discarded) this way|cards (?:milled|exiled|revealed|discarded) this way)";
  function aimOf(said, about, { choose = false, plural = false, off = false, loose = false } = {}) {
    const words = said.replace(/^each of (?=up to |two |three |X |any number )/, "").replace(/^one or two target/, "up to two target");
    if (about.itself(words) || (about.own && words === "this card")) return about.gone ? null : "self";
    if (HOSTED.test(words)) return about.spell ? null : "host";
    const back = backTo(words, about, off);
    if (back) return back === "self" && about.gone ? null : back;
    // "Each creature that had a +1/+1 counter put on it this way"
    const [, marks] = /^each \w+ that (?:became a creature|had an? (\S+(?: strike)?) counter put on it) this way$/.exec(words) || [];
    if (/^each \w+ that /.test(words) && / this way$/.test(words)) {
      const i = about.prior.findLastIndex((each) => (marks ? each.do === "count" && each.kind === marks : each.do === "become" && each.types.includes("Creature")));
      if (i >= 0 && (marks || / became a creature /.test(words))) return { same: i };
    }
    /* "The exiled card", where another ability of the same card sent it away: the table keeps which
     * card each one was exiled by. */
    const [, exiler] = /^(?:all|each) cards? exiled with (.+)$/.exec(words) || [];
    if (off && !about.spell && (exiler ? exiler === "it" || about.itself(exiler) : /^the exiled cards?$/.test(words)) && !about.prior.some((each) => /^exile/.test(each.do))) return { linked: true };
    // "A creature card exiled with this artifact", of which one or some are taken.
    const [, kept, keeper, sized = ""] = /^(.+? cards?) exiled with ([^.]+?)( with mana value .+)?$/.exec(words.replace(/^(.+? cards?)( with mana value X) (exiled with .+)$/, "$1 $3$2")) || [];
    if (kept && !about.spell && about.itself(keeper)) {
      const on = aimOf(`${kept}${sized} from a graveyard`, about, { choose: choose && "any", plural, off }),
        way = on?.zone === "graveyard" && on.side === "any" && !on.other && ["all", "choose", "target"].find((each) => on[each]);
      return way ? { ...on, zone: "exile", [way]: { ...on[way], sentBy: "self" } } : null;
    }
    // "Choose target creature you control and target creature you don't control": which of the two.
    const [, whose] = /^the creature (you control|you don't control|an opponent controls)$/.exec(words) || [];
    if (whose) {
      const mine = whose === "you control",
        i = about.prior.findLastIndex(({ do: what, on }) => what === "point" && on.n === 1 && !on.upTo && on.side === (mine ? "mine" : "theirs"));
      return i >= 0 ? { same: i } : null;
    }
    // One of the several that came with the moment.
    if (about.came === "many" && about.prior.every((each) => each.do === "ask") && /^one of (?:them|those (?:creatures|cards|permanents))$/.test(words)) return { choose: {}, side: "any", zone: "among", among: { came: "cards" }, n: 1 };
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
    // "Destroy all creatures, then return a creature card put into a graveyard this way"
    const [, whole, few, some, sort, place] = (off && new RegExp(`^(?:(all|each)|(up to )?${MANY}) ((?:.+? )?cards?) put into (a|your) graveyards? this way$`).exec(words)) || [];
    if (sort) {
      const i = about.prior.findLastIndex((each) => /^(?:destroy|sacrifice|mill|discard)$/.test(each.do)),
        thing = thingOf(sort, about.x);
      if (i < 0 || about.prior[i].who || isPlayer(about.prior[i].on) || !thing || thing.zone || thing.side || thing.other) return null;
      const kind = { ...thing.kind, buried: place === "your" ? "mine" : true },
        there = { side: "any", zone: "among", among: { same: i } };
      return whole ? { all: kind, ...there } : { choose: kind, ...there, n: countOf(some), ...(few && { upTo: true }) };
    }
    found = new RegExp(`^(?:(up to )?${MUCH} |(any number of ))?(other |another )?target (.+)$`).exec(words.replace(/^one or more /, "any number of "));
    if (found) {
      const [, upTo, many, any, other, what] = found,
        thing = waitingOf(what, about.x) || pointed(what, about, (words, { x }) => waitingOf(words, x)) || pointed(what, about) || placed(what, about),
        n = any ? 99 : many ? numberOf(many, about) : 1;
      // Other than the last one, which is not kept.
      // "Another target creature" after one that was pointed at is any but that one.
      const before = other ? about.prior.findLastIndex(({ on }) => on?.target && !isPlayer(on)) : -1,
        // After an Equipment, "one other target creature" is any but the creature that says so.
        first = about.prior[before]?.on.target.types?.flat() || [],
        isOwn = !about.spell && !!first.length && first.every((kind) => /^(?:Artifact|Enchantment|Land|Equipment|Aura)$/.test(kind)) && !!thing?.kind.types?.every((kinds) => kinds.length === 1 && kinds[0] === "Creature"),
        apart = isOwn ? -1 : before;
      if (!thing || !n || (other && apart < 0 && about.spell) || (thing.other && (other || about.spell || about.gone)) || (thing.card && !thing.zone) || thing.side?.target) return null;
      return { target: thing.kind, side: thing.side || "any", ...(thing.zone && { zone: thing.zone }), n, ...((upTo || any) && { upTo: true }), ...(thing.single && { single: true }), ...(other && apart >= 0 ? { apart } : (other || thing.other) && { other: true }) };
    }
    found = /^(?:(all|each) )?(.+)$/.exec(words);
    const [, all, what] = found;
    // Who blocks is not known here, so the person says which of them do.
    if (!all && plural && /^(?:blocking|blocked|unblocked) creatures(?: you control)?$/.test(what)) return { choose: { types: [["Creature"]], loose: [what.split(" ")[0]] }, side: / you control$/.test(what) ? "mine" : "any", n: 99, upTo: true, some: true };
    if (all || (plural && /s\b/.test(what) && !/^an? /.test(what))) {
      const thing = seen(what.replace(/^the /, ""), about, true);
      if (thing && !thing.kind.blocking && !(thing.card && !thing.zone)) {
        const { kind, side = "any", zone, other } = thing;
        // "Create X tokens. Destroy all other creatures."
        const apart = other && about.spell ? besides(about.prior) : -1;
        if (other && about.spell && apart < 0) return null;
        if (apart >= 0) return { all: kind, side, ...(zone && { zone }), apart };
        if (side === "mine" && !zone && JSON.stringify(kind) === '{"types":[["Creature"]]}') return other ? "others" : "each";
        return { all: kind, side, ...(zone && { zone }), ...(other && { other }) };
      }
      // "Destroy all creatures that entered this turn": which ones those are is for the person to say.
      const told = all && pointed(what, about, (words, context) => seen(words, context, true), true);
      // What is said of the first of two kinds is not of the other, and nothing else that is done may hide in it.
      const words = told?.kind.loose || [],
        isClear = told && (told.kind.blocking || words.length) && words.every((word) => !/\b(?:all|untap|or untap|own)\b/.test(word)) && !(words.some((word) => !/ /.test(word)) && (told.kind.or || told.kind.types?.length > 1));
      if (isClear && !told.zone && !told.card && !told.other && typeof told.side !== "object") return { choose: told.kind, side: told.side || "any", n: 99, upTo: true, ...(plural && { some: true }) };
      const some = all === "all" && choose && placed(what, about);
      if (some) return { choose: some.kind, side: some.side, zone: some.zone, n: 99, upTo: true };
    }
    if (!choose) return null;
    found = new RegExp(`^(?:(up to |any number of )?(?:(?<=^any number of )|${MUCH} )|(another) )(.+)$`).exec(words);
    if (!found) return null;
    const thing = seen(found[4], about) || (!found[2] && !found[3] && !/\bcards?\b/.test(found[4]) && seen(found[4], about, true)) || (loose && pointed(found[4], about)) || placed(found[4], about),
      n = found[3] ? 1 : !found[2] ? 99 : numberOf(found[2], about),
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
    const [, half] = /^half-(up|down) X$/.exec(word) || [];
    if (half) return x && typeof x === "object" && !x.times && !x.half && !x.plus ? { ...x, half } : null;
    const [, times] = /^(\S+)(?: times)? X$/.exec(word) || [];
    if (times) return x == null ? null : typeof x === "number" ? x * (times === "twice" ? 2 : countOf(times)) : x.times || x.half || x.plus ? null : { ...x, times: times === "twice" ? 2 : countOf(times) };
    const [, twice, much] = /^(twice )?that (many|much)$/.exec(word) || [];
    if (much) {
      const n = thatOf(much, about) || (that && { that: true });
      return n ? { ...n, ...(twice && { times: 2 }) } : null;
    }
    return countOf(word) || null;
  }
  const VARIES = ({ n, on, how }) => typeof n === "object" || n === 99 || on?.n === 99 || typeof on?.n === "object" || !!on?.all || on?.upTo || how === "all";
  const isSpent = (each) => each?.do === "player" && each.kind === "energy" && each.n.x && each.n.times < 0;
  /* "Discard any number of cards, then draw that many": as many as the last thing was done to.
   * With a number of the moment as well, only one that varies can be meant. */
  function thatOf(much, { prior, that }) {
    const i = prior.length - 1,
      last = prior[i];
    if (!last || (that && !VARIES(last))) return null;
    if (last.who || isPlayer(last.on)) return null;
    if (isSpent(last) || (last.do === "lose" && last.n.x)) return { x: true, says: last.n.says };
    // "You may pay life equal to its power. If you do, put that many counters on it."
    if (last.do === "lose" && typeof last.n === "object") return { made: i, sum: true };
    if (much === "much") return /^(?:damage|gain|lose|drain|burn)$/.test(last.do) ? { made: i, sum: true } : null;
    return /^(?:discard|sacrifice|exileIt|destroy|bounce|recall|mill|put|tap|untap|send|tuck|put)$/.test(last.do) ? { made: i } : null;
  }
  // "creature you control", "cards in your hand", "+1/+1 counters on it": what there is to count.
  const WAYS = { discarded: ["discard"], destroyed: ["destroy"], exiled: ["exile", "exileIt"], sacrificed: ["sacrifice"], milled: ["mill"], revealed: ["reveal"], tapped: ["tap"], untapped: ["untap"], returned: ["bounce", "recall", "raise"], "put into your graveyard": ["mill", "discard"], "put into a graveyard": ["destroy", "sacrifice"], "put into your hand": ["dig"] };
  // The last thing before this one that was done that way: "each creature destroyed this way".
  // What the others did of the same is not here to be counted (`shared`).
  const wayOf = (way, { prior }) => {
    const i = prior.findLastIndex((each) => WAYS[way]?.includes(each.do) && !each.who && !isPlayer(each.on));
    return prior[i]?.shared || (way === "put into your hand" && prior[i]?.to !== "hand") ? -1 : i;
  };
  function countable(said, about) {
    if (!about.prior) about = { ...about, prior: [] };
    const [, kind, where] = /^(?:(\S+(?: strike)?) )?counters? on (.+)$/.exec(said) || [];
    if (where) {
      const on = !(about.dim && where === "it") && whomOf(where, about);
      return on && isOne(on, about) ? { of: "counters", on, ...(kind && { kind }) } : null;
    }
    // Once it is gone nobody knows what it had on.
    const [, worn, by] = /^(Auras?|Equipment|Auras? and(?:\/or)? Equipment) attached to (.+)$/.exec(said) || [];
    if (worn) return !about.left && !about.gone && !about.spell && whomOf(by, about) === "self" ? { worn: { types: ["Aura", "Equipment"].filter((word) => worn.includes(word)).map((word) => [word]) } } : null;
    // The counters that were taken just before, or as the price.
    const [, removed, gone] = /^(?:(\S+) )?(counters?) removed this way$/.exec(said) || [];
    if (gone) {
      const i = about.prior.findLastIndex(({ do: what, n }) => what === "clear" || what === "strip" || (what === "count" && (n < 0 || n?.times < 0))),
        { clear, counters } = about.paid || {},
        { kind } = i >= 0 ? about.prior[i] : clear ? { kind: clear } : counters || {};
      if (removed && kind !== removed) return null;
      if (i >= 0) return { made: i, sum: true };
      return clear ? { made: { paid: "clear" }, sum: true } : counters?.n.x ? counters.n : null;
    }
    const [, types, by_] = /^(card types?) among (cards (?:discarded|milled|exiled) this way)$/.exec(said) || [];
    if (types) {
      const all = countable(by_, about);
      return all?.made >= 0 && !all.kind && !all.also ? { ...all, sorts: "types" } : null;
    }
    // "Creatures you controlled that were destroyed this way"
    const [, whose, done] = /^(.+?) you controlled that (?:was|were) ((?:destroyed|exiled|sacrificed) this way)$/.exec(said) || [];
    if (whose) {
      const all = countable(`${whose} ${done}`, about);
      return all?.made >= 0 && !all.also ? { ...all, mine: true } : null;
    }
    // How many were shown from the hand, which is for who shows them to say.
    const last = about.prior.at(-1);
    if (last?.do === "hand" && /^Reveal any number of .+ your hand\.$/.test(last.says) && /^cards? revealed this way$/.test(said)) return about.asking && !about.asking.never && (!about.x || about.spell) ? { x: true, says: "cards revealed" } : null;
    // "Whenever you discard one or more cards, ... for each card discarded this way"
    if (about.that && /^cards? discarded this way$/.test(said) && !about.prior.some((each) => each.do === "discard")) return { that: true };
    // The ones of a dig that were not taken.
    const dug = about.prior.at(-1);
    if (/^cards? put into your graveyard this way$/.test(said) && dug?.do === "dig" && dug.rest === "graveyard" && dug.to !== "graveyard") return { made: about.prior.length - 1, sum: true };
    const shown = about.prior.at(-1)?.do === "until" && about.prior.at(-1).to !== "exile" && /^cards? revealed this way$/.test(said);
    if (shown) return { made: about.prior.length - 1, sum: true };
    const [, what, way] = /^(.+?) (discarded|destroyed|exiled|sacrificed|milled|revealed|tapped|untapped|returned|put into your graveyard|(?<=^cards? (?:you )?)put into your hand) this way$/.exec(said.replace(/^(cards?) you put into your hand/, "$1 put into your hand")) || [];
    if (way) {
      const i = wayOf(way, about),
        thing = i >= 0 && thingOf(what, about.x, true);
      if (i < 0 && way !== "revealed") return paidOf(what, way, about);
      if (!thing || thing.side || thing.zone || thing.other) return null;
      if (about.prior[i].parley) {
        const { asking, x, spell } = about;
        // What the others show is not here, and who plays sees it.
        if (!asking || asking.never || (asking.said && asking.said !== said) || (x && !spell) || !Object.keys(thing.kind).length) return null;
        asking.said = said;
        return { made: i, kind: thing.kind, also: { x: true, says: what.replace(/\bcard$/, "cards") + " that the others reveal", others: true } };
      }
      // "Destroy target artifact and target land. ... for each permanent destroyed this way" is of both.
      const kind = Object.keys(thing.kind).length && !/^creatures?$/.test(what) && { kind: thing.kind },
        before = about.prior.slice(0, i).flatMap((each, at) => (WAYS[way].includes(each.do) && each.do === about.prior[i].do && !/^(?:tap|untap)$/.test(each.do) ? [at] : []));
      if (before.some((at) => about.prior[at].who || about.prior[at].shared || isPlayer(about.prior[at].on))) return null;
      return [...before, i].reduce((also, made) => ({ made, ...kind, ...(also && { also }) }), null);
    }
    if (/^opponents?(?: you have)?$/.test(said)) return { foes: true };
    if (about.that && /^1 life you (?:gained|lost)$/.test(said)) return { that: true };
    if (/^(?:1 )?life your opponents (?:have )?lost this turn$/.test(said)) return { past: "theirLost" };
    const [, hued] = /^of (.+?)(?:'s|(?<=it)s) colors$/.exec(said) || /^colors? (.+) (?:is|was)$/.exec(said) || [],
      tinted = hued && whomOf(hued, about);
    if (hued) return tinted && isOne(tinted, about) ? { of: "colors", on: tinted } : null;
    const [, held] = /^(experience|poison|rad) counters? you have$/.exec(said) || [];
    if (held) return { held };
    if (/^(?:the amount of )?\{E\} paid this way$/.test(said)) return thatOf("many", { prior: about.prior.filter(isSpent) });
    if (/^creatures? in your party$/.test(said)) return { party: true };
    const [, deck] = /^cards? in (your|that player's) library$/.exec(said) || [],
      whose0 = deck && about.prior.findLastIndex(points);
    if (deck) return deck === "your" ? { count: {}, side: "mine", zone: "library" } : whose0 >= 0 ? { count: {}, side: { same: whose0 }, zone: "library" } : null;
    const [, piles] = /^card types? among cards in (your graveyard|all graveyards)$/.exec(said) || [];
    if (piles) return { sorts: "types", side: piles === "your graveyard" ? "mine" : "any", zone: "graveyard" };
    if (/^cards you've discarded this turn$/.test(said)) return { past: "discarded" };
    if (/^basic land types? among lands you control$/.test(said)) return { domain: true };
    if (/^colors? among permanents you control$/.test(said)) return { hues: true };
    const [, another, spells] = /^(other )?((?:\S+ )*?)spells? you(?:'ve)? cast(?: before it)? this turn$/.exec(said) || [];
    // The one that is being cast, or was just now, is there already.
    if (spells != null && !(another && !about.spell && about.came !== "spell")) {
      const thing = spells && thingOf(spells + "card", null, true);
      if (!spells || (thing && Object.keys(thing.kind).join() === "types")) return { past: "cast", ...(thing && { kind: thing.kind }), ...(another && { plus: -1 }) };
    }
    if (/^cards? you(?:'ve)? drawn this turn$/.test(said)) return { past: "drew" };
    const thing = seen(said, about, true);
    if (!thing?.side && thing?.kind.attacking && thing.kind.kin) return { count: thing.kind, side: "mine" };
    if (!thing?.side || thing.side?.target || thing.kind.attacking || thing.kind.blocking || (thing.other && about.spell)) return null;
    return { count: thing.kind, side: thing.side, ...(thing.zone && { zone: thing.zone }), ...(thing.other && { other: true }) };
  }
  // What was sacrificed, discarded or tapped as the price, which is done before this (`joined`).
  function paidOf(what, way, { paid, x }) {
    const key = { sacrificed: "sacrifice", discarded: "discard", exiled: "exile", returned: "bounce", tapped: "tapOther" }[way],
      thing = key && paid?.[key]?.choose && !paid.also && thingOf(what, x, true);
    if (!thing || thing.side || thing.zone || thing.other) return null;
    return { made: { paid: key }, ...(Object.keys(thing.kind).length && !/^creatures?$/.test(what) && { kind: thing.kind }) };
  }
  const isOne = (on, { prior }) => on === "self" || on === "host" || !!on.paid || (on.same != null && isAlone(prior, on.same)) || on.came === "card";
  const MEASURES = { power: "power", toughness: "toughness", "mana value": "mv" };
  /* Whose the size is, which is also asked of a card that is gone: what it had there is known. */
  function whomOf(words, about) {
    // "Sacrifice another creature: Draw X cards, where X is that creature's power."
    if (/^that (?:creature|artifact|permanent)$/.test(words) && !about.came && !about.prior.length && about.paid?.sacrifice?.n === 1) return { paid: "sacrifice" };
    const [, way] = /^the (sacrificed|discarded|exiled|destroyed|milled|returned|tapped) (?:creature|card|permanent|artifact|enchantment|land)$/.exec(words) || [];
    if (way) {
      const i = wayOf(way, about);
      if (i >= 0) return { same: i };
      // One that was the price, which is done before this (`joined`).
      if ((way === "exiled" && about.paid?.exileTop === 1) || (way === "milled" && about.paid?.mill === 1)) return { paid: way === "exiled" ? "exileTop" : "mill" };
      const what = { sacrificed: "sacrifice", discarded: "discard", exiled: "exile", returned: "bounce", tapped: "tapOther" }[way],
        paid = about.paid?.[what];
      return paid && (paid === "self" || paid.n === 1) ? { paid: what } : null;
    }
    if (about.itself(words) || (words === "it" && about.own && backTo("it", about, true) === "self")) return "self";
    return aimOf(words, about, { off: true });
  }
  /* What nobody can count from here, as how many creatures attack or how much mana was spent, the
   * person is asked for, as X. It has to be so before anything is done, and only one of them in
   * the same text. */
  const TOLD = /^(?:(?:twice |half )?the (?:total |greatest |highest )?(?:number|amount|power|toughness|mana value|difference) [^,.«»]+|(?:\+1\/\+1 counters?|poison counters?|equipped|enchanted|instant|sorcery|noncreature|legendary|creatures?|artifacts?|(?:white |blue |black |red |green )?cards?|spells?|permanents?|lands?|players?|opponents?|colors?|counters?|[A-Z][a-z]+s?|attacking|other|nontoken|mana|times?|tapped|different|differently|basic|token)\b[^,.«»]*)$/,
    MOVES = /\b(?:this way|revealed|the result|its?|it's|that (?:card|creature|spell|player|permanent|opponent|land|artifact|token|much|many|damage|attacked|deck)|those|them|they|their|the (?:sacrificed|discarded|exiled|milled|returned|chosen|copied|destroyed|difference)|chosen|target|X|enters|and(?!\/)|minus|plus|exiled|combat|dealt|prevented|enchanted|equipped|excess)\b/;
  /* The hand and the creatures of somebody that is still to be named are there before any of it, and
   * how a spell was paid for, or what its creature devoured, is over by then. */
  const THEIRS = /^(?:(?:twice )?the (?:total )?(?:number|amount) of )?(?:the (?:total )?(?:amount of )?damage dealt to your opponents this turn|opponents? (?:that|who) were dealt combat damage this turn|(?:creatures?|lands?|artifacts?|nonbasic lands?|permanents?) (?:they|that player|target opponent|target player|those opponents) controls?|cards? in their hand|(?:colors? of )?(?:mana|\{S\}) spent to cast (?:it|this spell|that spell)|times? it was kicked|[A-Za-z]+ it devoured|creatures? blocking (?:it|that [A-Za-z]+)|cards looked at while scrying this way|cards? in (?:target (?:player|opponent)|that player)'s hand|tapped creatures? target opponent controls)$/;
  function told(said, about) {
    const { asking, prior } = about;
    // What all of them pay together is known before anything is done with it.
    if (said === "the total amount of mana paid this way" && asking && !asking.never && prior.length === 1 && /any amount of mana\.$/.test(prior[0].says)) return { x: true, says: said };
    /* What the others did of the sentence before, which the person sees. Who of them took an offer
     * is known before the rest too, also when something of the person's was done in between. What is
     * milled nobody knows before, and the horde does it at this table. */
    const last = prior?.at(-1),
      isTheirs = (each) => (each.do === "hand" ? /^(?:(?:Then,? )?[Ee]ach (?:other player|opponent)|(?:Any number of t|T)arget opponents?) /.test(each.says) : each.hang == null && each.do !== "mill" && (each.who === "opponents" || each.on?.target === "opponent")),
      others = last && isTheirs(last) && /^(?:opponents? who (?:does|doesn't|can't|searches a library this way)$|.+ this way$)/.test(said),
      plain = others ? said.replace(/ this way$/, "") : said,
      known = others && / who (?:does|doesn't|can't|searches a library this way)$/.test(said);
    // How a spell was paid for is over, whatever was done since.
    const isPaid = about.spell && / spent to cast this spell$/.test(said) && !/\btarget\b/.test(said);
    if (!asking || asking.never || (!known && !isPaid && prior.some((each) => !/^(?:hand|point|name|fog|regenerate|turns|combats)$/.test(each.do) && !(others && isTheirs(each)))) || (about.x && !about.spell) || !(THEIRS.test(said) || (TOLD.test(plain) && !MOVES.test(plain))) || / for as long as | until /.test(said) || !/ /.test(said)) return null;
    if (asking.said && asking.said !== said) return null;
    asking.said = said;
    return { x: true, says: said };
  }
  const sized = (n) => (n?.of === "power" ? { ...n, of: "gap" } : null);
  // What comes after "equal to" and "where X is".
  function measureOf(said, about) {
    let found;
    const is = (how) => (found = how.exec(said)),
      more = (inner, add) => {
        const n = measureOf(inner, about);
        return n && typeof n === "object" && !n.plus && !n.half ? { ...n, ...add(n) } : null;
      };
    if (is(/^twice (.+)$/) || is(/^two times (.+)$/)) return more(found[1], (n) => ({ times: 2 * (n.times || 1) }));
    if (is(/^the (power|toughness|mana value) of (the (?:sacrificed|discarded|exiled|milled|returned|destroyed) [a-z]+)$/)) return measureOf(`${found[2]}'s ${found[1]}`, about);
    if (is(/^(three|four|five) times (.+)$/)) {
      const many = countOf(found[1]);
      return more(found[2], (n) => ({ times: many * (n.times || 1) }));
    }
    /* The damage over what was enough to kill it. What it had been dealt before in the turn is not
     * known here, as nothing of it is written. */
    if (is(/^(?:the (?:amount of )?|that )?excess damage(?: dealt(?: to that [a-z]+)? this way)?$/)) {
      const i = about.prior.findLastIndex((each) => each.do === "damage");
      return i >= 0 && !isPlayer(about.prior[i].on) ? { made: i, over: true } : null;
    }
    // "The total mana value of cards discarded this way"
    if (is(/^the (greatest|highest|total) (power|toughness|mana value) (?:among|of) (?:all )?(?:the )?(.+ this way)$/)) {
      const [, which, size, what] = found,
        all = countable(what, about);
      if (all?.made != null && !all.sum && !/"others"/.test(JSON.stringify(all)) && (which === "total" || !all.also)) {
        const sized = ({ also, ...one }) => ({ ...one, size: MEASURES[size], ...(which !== "total" && { most: true }), ...(also && { also: sized(also) }) });
        return sized(all);
      }
    }
    if (is(new RegExp(`^(.+) minus ${MANY}$`))) return more(found[1], () => ({ plus: -countOf(found[2]) }));
    if (is(new RegExp(`^${MANY} minus (the number of .+)$`))) return more(found[2], (n) => ({ times: -(n.times || 1), plus: countOf(found[1]) }));
    if (is(new RegExp(`^${MANY} plus (.+)$`))) {
      // "2 plus the number of other spells you've cast this turn", which is one less than all of them.
      const spells = measureOf(found[2], about);
      if (spells?.past === "cast" && spells.plus) return { ...spells, plus: spells.plus + countOf(found[1]) };
      return more(found[2], () => ({ plus: countOf(found[1]) }));
    }
    if (is(new RegExp(`^(.+) plus ${MANY}$`))) return more(found[1], () => ({ plus: countOf(found[2]) }));
    if (is(/^half (.+), rounded (up|down)$/)) return more(found[1], () => ({ half: found[2] }));
    if (is(/^that (?:much|many)$/)) return numberOf(said, about);
    if (is(/^the amount of \{E\} paid this way$/)) return countable(said, about);
    if (is(/^the (?:total )?(?:amount of )?(?:life lost|life gained|damage dealt) this way$/)) {
      const i = about.prior.length - 1;
      return i >= 0 && /^(?:lose|drain|gain|damage|burn)$/.test(about.prior[i].do) ? { made: i, sum: true } : null;
    }
    // "The number of creatures you control plus the number of planeswalkers you control"
    if (is(/^(the number of .+?) plus (the number of .+)$/)) {
      const [one, two] = [found[1], found[2]].map((each) => measureOf(each, about));
      return one && two && !one.says && !two.says && !one.plus && !one.half ? { ...one, also: two } : null;
    }
    if (is(/^the (power|toughness|mana value) of the (creature|card|permanent|artifact|enchantment|land) (sacrificed|tapped|discarded|exiled|destroyed|returned) this way$/)) return measureOf(`the ${found[3]} ${found[2]}'s ${found[1]}`, about);
    if (is(/^(?:the (?:amount of )?)?life you(?:'ve)? (gained|lost) this turn$/)) return { past: found[1] + "Life" };
    if (is(/^the (?:total )?amount of life your opponents (?:have )?lost this turn$/)) return { past: "theirLost" };
    if (about.that && is(/^the amount of life you (?:gained|lost)$/)) return { that: true };
    if (about.that && !about.prior.length && is(/^that damage$/)) return { that: true };
    if (is(/^your life total$/)) return { life: true };
    // The card that was the price was only shown, and who showed it knows.
    if (about.spell && !about.prior.length && about.asking && !about.asking.never && !about.asking.said && is(/^the revealed card's mana value$/)) {
      about.asking.said = said;
      return { x: true, says: said };
    }
    if (is(/^your starting life total$/)) return { start: true };
    if (is(/^the number of cards exiled with (.+)$/) && (found[1] === "it" || about.itself(found[1]))) return about.spell || about.came ? null : { count: { sentBy: "self" }, side: "any", zone: "exile" };
    // Of whichever kind they are.
    if (is(/^the number of counters (?:(?:it|he|she) had )?on (.+)$/)) {
      const on = !(about.dim && found[1] === "it") && whomOf(found[1], about);
      return on && isOne(on, about) ? { of: "counters", on } : null;
    }
    // Everybody showed how many they had before it, and whoever plays has seen it.
    if (is(/^the greatest number of cards a player discarded this way$/)) {
      const { do: what, how, who } = about.prior.at(-1) || {};
      if (what !== "discard" || how !== "all" || who !== "each" || about.prior.length > 1 || !about.asking || about.asking.never || about.asking.said) return null;
      about.asking.said = said;
      return { x: true, says: said };
    }
    if (is(new RegExp(`^your devotion to (${COLOR})(?: and (${COLOR}))?$`))) return { devotion: [found[1], found[2]].filter(Boolean).map((word) => COLORS[word]) };
    if (about.end && is(/^(that|the other) result$/)) {
      const i = about.prior.findLastIndex((each) => each.do === "roll");
      return { made: i, end: (found[1] === "that") === (about.end === "high") ? "high" : "low" };
    }
    if (is(/^the result$/)) {
      const i = about.prior.findLastIndex((each) => each.do === "roll");
      return i >= 0 ? { made: i, sum: true } : null;
    }
    // "The difference between its power and toughness", whichever is greater.
    if (is(/^the difference between (.+?) power and (?:its )?toughness$/)) return sized(measureOf(found[1] + " power", about));
    if (is(/^the number of (.+)$/)) return countable(found[1], about) || told(said, about);
    if (is(/^(its|.+?'s?) (power|toughness|mana value)$/)) {
      const whose = found[1] === "its" ? "it" : found[1].replace(/'s?$/, ""),
        on = !(about.dim && whose === "it") && whomOf(whose, about);
      if (!on || !isOne(on, about)) return null;
      return { of: MEASURES[found[2]], on };
    }
    if (is(/^the (greatest|highest|total) (power|toughness|mana value) (?:among|of) (.+)$/)) {
      const thing = seen(found[3].replace(/^other /, ""), about, true);
      if (!thing?.side || thing.side.target || thing.kind.attacking || (/^other /.test(found[3]) && about.spell)) return told(said, about);
      if (/^other /.test(found[3])) return { [found[1] === "total" ? "sum" : "most"]: MEASURES[found[2]], count: thing.kind, side: thing.side, other: true };
      return { [found[1] === "total" ? "sum" : "most"]: MEASURES[found[2]], count: thing.kind, side: thing.side, ...(thing.zone && { zone: thing.zone }) };
    }
    return told(said, about);
  }
  // `n` of them for each of something.
  function forEach(n, said, about) {
    const each = countable(said, about) || told(said, about);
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
      if (about.player) return { on: { came: "player" } };
      // "Destroy target land an opponent controls. That player may search their library...".
      const { do: what, on } = about.prior.at(-1) || {};
      return words === "that player" && /^(?:destroy|exileIt|bounce)$/.test(what) && on?.target && on.side === "theirs" && on.n === 1 ? { who: { same: about.prior.length - 1 } } : null;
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
    if (!power) {
      // "a green Treefolk creature token with «This token's power and toughness are each equal to ...»"
      const own = /«(\d+)»/.exec(said)?.[1],
        sized = own && /^This token's power and toughness are each equal to /.test(quotes[own]) && !/^(?:legendary )?\S+\/|\bVehicle\b/.test(said) && tokenOf(said.replace(/^(legendary )?/, "$10/0 "), quotes);
      return sized ? { ...sized, power: "*", toughness: "*" } : thingToken(said, quotes);
    }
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
    return adorned(token, more, quotes);
  }
  // One that is no creature: a Vehicle, an Equipment, a land.
  function thingToken(said, quotes) {
    const [, legendary, power, toughness, colors, kinds = "", types, more] =
      /^(legendary )?(?:(\d+)\/(\d+) )?(?:((?:colorless|white|blue|black|red|green)(?:(?:, and |, | and )(?:white|blue|black|red|green))*) )?((?:[A-Z][A-Za-z'-]+ )+)?((?:(?:artifact|enchantment|land|snow) )+)tokens?(.*)$/.exec(said) || [];
    if (!types || !!power !== /\bVehicle\b/.test(kinds) || (!kinds && !/ named /.test(more))) return null;
    const colored = colors ? colorsOf(colors) : [],
      names = kinds.trim().split(" ").filter(Boolean);
    if (!colored) return null;
    return adorned({ name: names.join(" "), ...(power && { power, toughness }), colors: colored, kinds: names, types: types.trim().split(" ").map(capital), ...(legendary && { legendary: true }) }, more, quotes);
  }
  // In the middle of a sentence an ability in quotes has no full stop, or has the comma of the sentence.
  const stopped = (words) => words.replace(/,$/, "").replace(/[^.!)"']$/, "$&.");
  // Its own name, and what it is able to do.
  function adorned(token, more, quotes) {
    let left = more;
    // "a land token named Everywhere that is every basic land type"
    if (left.endsWith(" that is every basic land type") && !token.kinds.length) {
      left = left.replace(/ that is every basic land type$/, "");
      token.kinds = ["Plains", "Island", "Swamp", "Mountain", "Forest"];
    }
    const named = / named ([A-Z](?:[^«",]|, (?![a-z]))*?)(?= with |$|, [a-z])/.exec(left);
    if (named) {
      token.name = named[1];
      left = left.replace(named[0], "");
    }
    if (!token.name) return null;
    // "with «...» and equip {1}"
    left = left.replace(/^ with ((?:«\d+»(?: and |, and |, )?)+)((?:equip|crew) \S+)$/, (_, own, word) => ` with ${word} and ${own.replace(/(?: and |, and |, )$/, "")}`);
    const [, words, own] = new RegExp(`^ with (${WORD}(?:(?:, and |, | and )${WORD})*)?(?:,? and )?((?:«\\d+»(?: and |, and |, )?)*)$`).exec(left) || [];
    if (left && !words && !own) return null;
    // Crewing it has a line of its own.
    const [, first = words, crew] = /^(.+?),? and (crew \d+)$/.exec(words || "") || [],
      text = [first && capital(first), crew && capital(crew), ...(own?.match(/\d+/g) || []).map((i) => stopped(quotes[i]))].filter(Boolean);
    return { ...token, ...(words && { words: words.split(/, and |, | and /) }), ...(text.length && { text: text.join("\n") }) };
  }
  function createOf(said, about, player) {
    const { quotes } = about;
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`).exec(said));
    // What is told goes before the token, which is then one place further for what is said of it.
    const at = about.prior.length,
      further = (each) => (each.on?.same === at ? { ...each, on: { ...each.on, same: at + 1 } } : each);
    // They join an attack that is still to be made (offers.js). In any other moment they come
    // tapped, and the rest is said.
    const [whole, , sent, each = ""] = /^(.+?)( that(?:'s|'re| is| are) (?:tapped and )?attacking(?: (?:that player|that opponent|that player or a planeswalker they control))?| tapped and attacking)( for each [^,;]+)?$/.exec(said) || [];
    if (whole) {
      const some = createOf(said.slice(0, said.length - sent.length - each.length) + each, about, player);
      // What is said of "them" next is of the tokens, which come last.
      return some && [{ do: "hand", says: capital(said) + ".", attacking: true }, ...[some].flat().map((each) => (/^(?:create|copy)$/.test(each.do) ? { ...each, ...(/ tapped and /.test(sent) && { tapped: true }), attacking: true } : further(each)))];
    }
    // "Create a tapped and attacking token that's a copy of it"
    const [, many, onward] = new RegExp(`^create ${MUCH} tapped and attacking (.+)$`).exec(said) || [];
    if (many) {
      const some = createOf(`create ${many} tapped ${onward}`, about, player);
      return some && [{ do: "hand", says: capital(said) + ".", attacking: true }, ...[some].flat().map((each) => (/^(?:create|copy)$/.test(each.do) ? { ...each, attacking: true } : further(each)))];
    }
    const made = (n, tapped, what) => {
      const token = n && tokenOf(what, quotes);
      return token && { do: "create", n, token, ...(tapped && { tapped: true }), ...player };
    };
    // "... token that's tapped and attacking for each creature card in your graveyard": the number said first.
    const [, those, arrive, per] = /^(create an? [^.]+? token)( that's tapped and attacking)( for each .+)$/.exec(said) || [];
    if (those) {
      const come = createOf(those + per + arrive, about, player);
      return Array.isArray(come) ? come.map((each) => (each.do === "hand" ? { ...each, says: capital(said) + "." } : each)) : come;
    }
    // "create a token that's a copy of that creature, except it has haste"
    if (is(`create ${MUCH} (tapped )?tokens? that(?:'s|'re| are) (?:a )?cop(?:y|ies) of (.+?)(?:,? except (.+))?`)) {
      // An ability between quotes that it has besides is told, or is what happens to it at the end.
      const [, kept = "", own] = / ?(.*?)(?:,? and |^)(?:(?:has|have) )?«(\d+)»$/.exec(found[4] || "") || [];
      if (own) {
        const made = createOf(said.replace(/,? except .+$/, "") + (kept ? `, except ${kept}` : ""), about, player);
        return made?.do === "copy" && !made.on.target?.none ? [made, ...ownOf(own, about, about.prior.length)] : null;
      }
      const n = numberOf(found[1], about),
        on = whomOf(found[3], about),
        as = found[4] && exceptOf(found[4]);
      if (!n || !on || on.zone === "hand" || as === null || player.who || player.on) return null;
      return { do: "copy", on, n, ...(as && { as }), ...(found[2] && { tapped: true }) };
    }
    // "create Boo, a legendary 1/1 red Hamster creature token with trample and haste"
    if (is("create ([A-Z][^«,]*(?:, (?:the )?[A-Z][^«,]*)?), a (legendary .+)")) {
      const token = tokenOf(found[2], quotes);
      return token && !/ named /.test(found[2]) && { do: "create", n: 1, token: { ...token, name: found[1] }, ...player };
    }
    if (is("create a number of (tapped )?(.+) equal to (.+)")) return made(measureOf(found[3], about), found[1], found[2]);
    if (is(`create ${MUCH} (tapped )?(.+?) for each (.+)`)) return made(quantity(found[1], found[4], about), found[2], found[3]);
    /* "create an X/X green Ooze creature token": it comes with the size that the token has printed,
     * and then it gets this one. */
    if (is(`create ${MUCH} (tapped )?((?:legendary )?)X/(?:X|(\\d)) (.+)`) || is(`create ${MUCH} (tapped )?((?:legendary )?)([^/]+? creature tokens?.*?) with base power and toughness X/X`)) {
      const item = about.x && !player.on && !player.who && made(numberOf(found[1], about), found[2], `${found[3]}0/0 ${found[5] || found[4]}`);
      if (!item) return null;
      Object.assign(item.token, { power: "*", toughness: /^\d$/.test(found[4]) ? found[4] : "*", sized: true });
      return [item, { do: "become", on: { same: about.prior.length }, types: [], pt: [about.x, /^\d$/.test(found[4]) ? Number(found[4]) : about.x] }];
    }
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
  /* What a token that was just made has between quotes. To go away at the end of the turn is done
   * then, and any other is for the person to keep in mind. */
  function ownOf(i, about, at) {
    const words = about.quotes[i],
      [, away] = /^At the beginning of the end step, (sacrifice|exile) this (?:token|creature|permanent|artifact)\.$/.exec(words) || [];
    return away ? [{ do: "later", at: "end", does: [{ do: away === "exile" ? "exileIt" : "sacrifice", on: { same: at } }] }] : [{ do: "hand", says: `It has "${words}"`, rider: true }];
  }
  // The Roles, as they are printed: each is an Aura that goes on a creature.
  const ROLES = {
    Cursed: "Enchanted creature has base power and toughness 1/1.",
    Monster: "Enchanted creature gets +1/+1 and has trample.",
    Royal: "Enchanted creature gets +1/+1 and has ward {1}.",
    Sorcerer: 'Enchanted creature gets +1/+1 and has "Whenever this creature attacks, scry 1."',
    Virtuous: "Enchanted creature gets +1/+1 for each enchantment you control.",
    Wicked: "Enchanted creature gets +1/+1.\nWhen this token is put into a graveyard, each opponent loses 1 life.",
    "Young Hero": 'Enchanted creature has "Whenever this creature attacks, if its toughness is 3 or less, put a +1/+1 counter on it."',
  };
  function roleOf(said, about) {
    const [, which, whom] = /^create an? ([A-Z][a-z]+(?: [A-Z][a-z]+)?) Role token attached to (.+)$/.exec(said) || [];
    if (!ROLES[which]) return null;
    const on = aimOf(whom, about),
      at = about.prior.length,
      first = on?.target ? [{ do: "point", on }] : [];
    if (!on || on.zone || !(on.target ? on.n === 1 : isOne(on, about))) return null;
    const hang = on.upTo ? { hang: at } : {},
      token = { name: which + " Role", colors: which === "Cursed" || which === "Wicked" ? ["B"] : which === "Royal" ? ["W"] : which === "Sorcerer" ? ["U"] : which === "Virtuous" ? ["W"] : ["R"], kinds: ["Aura", "Role"], types: ["Enchantment"], text: "Enchant creature\n" + ROLES[which] };
    return [...first, { do: "create", n: 1, token, ...hang }, { do: "attach", what: { same: at + first.length }, on: on.target ? { same: at } : on, role: true, ...hang }];
  }
  // What a copy has that the card does not: "it isn't legendary and has haste".
  function exceptOf(said) {
    const as = {},
      left = said.replace(/^(?:the tokens?|it|they|that token)(?='s|'re| )/, "").replace(/(,? and|,) (?:the tokens?|it|they)(?='s|'re| )/g, "$1")
        .replace(/ an (artifact|enchantment),? and loses all other card types$/, " only an $1");
    for (const each of left.split(/,? and (?=(?:has|have|is|are|isn't|aren't|not)\b|'s|'re)|, /)) {
      const plain = each.trim().replace(/^(?:'s|'re|is|are) /, "is ");
      let found;
      if (/^(?:is not|isn't|aren't) legendary$/.test(plain)) as.nonlegendary = true;
      else if (plain === "is legendary") as.types = [...(as.types || []), "Legendary"];
      else if ((found = /^is only an (artifact|enchantment)$/.exec(plain))) Object.assign(as, { types: [capital(found[1])], set: true });
      else if ((found = new RegExp(`^(?:has|have) (${GIVEN}(?:(?:, and |, | and )${GIVEN})*)$`).exec(plain))) as.words = [...(as.words || []), ...found[1].split(/, and |, | and /)];
      else if ((found = /^is (?:an? )?(?:(\d+)\/(\d+)(?: |$))?(.*?)( in addition to (?:its|their) other (?:colors and )?(?:creature )?types)?$/.exec(plain))) {
        // "a 4/4 Dragon creature with flying in addition to its other types"
        const [, form, gives] = new RegExp(`^(.+?) with (${GIVEN}(?:(?:, and |, | and )${GIVEN})*)$`).exec(found[3]) || [];
        if (gives) ((found[3] = form), (as.words = [...(as.words || []), ...gives.split(/, and |, | and /)]));
        const kinds = found[3] ? formOf(found[3].replace(/(^| )creatures?$/, "$1creature")) : { types: [] };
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
    if (isYou && is("discard cards equal to (.+)")) return item("discard", measureOf(found[1], about), { how: "choose" });
    if (is("mill half (?:their|your) library, rounded (up|down)")) {
      const half = { count: {}, side: "mine", zone: "library", half: found[1] };
      if (isYou) return { do: "mill", n: half };
      if (!player.on) return null;
      const side = player.on.target ? { same: about.prior.length } : player.on;
      return [...(player.on.target ? [{ do: "point", on: player.on }] : []), { do: "mill", n: { ...half, side }, on: side }];
    }
    if (!isYou && is("lose life equal to the (?:amount of )?life (?:they|that player) (?:have )?lost this turn")) return item("lose", { theirs: "lost" });
    if (is(`(gain|lose) ${MUCH} life(?: for each (.+))?`) || is("(gain|lose) life equal to ()(.+)")) {
      const n = found[2] ? quantity(found[2], found[3], about) : measureOf(found[3], about);
      if (!n) return null;
      if (player.who === "opponents") return { do: found[1] === "lose" ? "drain" : "treat", n };
      return item(found[1], n);
    }
    if (!isYou && is("lose half (?:their|your) life, rounded (up|down)")) return item("lose", { theirs: true, half: found[1] });
    if (isYou && is("discard half the cards in your hand, rounded (up|down)")) return { do: "discard", n: { count: {}, side: "mine", zone: "hand", half: found[1] }, how: "choose" };
    if (isYou && is("sacrifice half the ([a-z]+) you control(?: of your choice)?, rounded (up|down)")) {
      const thing = thingOf(found[1]);
      return thing && { do: "sacrifice", on: { choose: thing.kind, side: "mine", n: { count: thing.kind, side: "mine", half: found[2] } } };
    }
    if (isYou && is("lose half your life, rounded (up|down)")) return item("lose", { life: true, half: found[1] });
    if (!isYou && is("shuffle their (graveyard|hand|hand and graveyard) into their library")) return { do: "tuck", zones: found[1].split(" and "), ...player };
    if (isYou && is("discard all the cards in your hand")) return { do: "discard", how: "all" };
    if (isYou && is("get ((?:\\{E\\})+)")) return { do: "player", kind: "energy", n: found[1].length / 3 };
    if (isYou && (is("get (X|(?:twice )?that many) \\{E\\}") || is("get an amount of \\{E\\} equal to (.+)") || is("get \\{E\\} for each (.+)"))) {
      const n = / for each /.test(said) ? forEach(1, found[1], about) : / equal to /.test(said) ? measureOf(found[1], about) : numberOf(found[1], about);
      return n && { do: "player", kind: "energy", n };
    }
    if (isYou && is(`get ${MANY} (experience|rad) counters?`)) return { do: "player", kind: found[2], n: countOf(found[1]) };
    if (is(`get ${MUCH} poison counters?`)) return item("poison", numberOf(found[1], about));
    // "Draw three cards, then discard two of them": which ones those are is for who holds them to know.
    if (isYou && is(`discard ${MANY} of them`) && about.prior.at(-1)?.do === "draw" && !about.prior.at(-1).who && !about.prior.at(-1).on) return { do: "discard", n: countOf(found[1]), how: "choose", on: { choose: { loose: ["drawn this way"] }, side: "mine", zone: "hand", n: countOf(found[1]) } };
    if (is("discard (?:your|their) hand")) return { do: "discard", how: "all", ...player };
    if (is(`discard ${MUCH} cards?( at random)?`)) return item("discard", numberOf(found[1], about), { how: found[2] ? "random" : "choose" });
    if (isYou && is(`discard ${MUCH} ((?:[a-z]+ )*(?:[a-z]+|[A-Z][a-z]+)) cards?`)) {
      const thing = thingOf(found[2] + " card from your hand"),
        n = numberOf(found[1], about);
      return thing && n && !thing.other && /^(?:non[a-z]+|[A-Z][a-z]+|creature|artifact|enchantment|land|planeswalker|instant|sorcery|basic|legendary|historic|white|blue|black|red|green|colorless|multicolored)\b/.test(found[2]) ? { do: "discard", n, how: "choose", on: { choose: thing.kind, side: "mine", zone: "hand", n } } : null;
    }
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
    const gang = gangOf(said, about);
    if (gang) return gang;
    const [, who, rest] = /^(.+?) deals? (.+)$/.exec(said) || [];
    if (!who) return null;
    // After the name of the card "its power" is of the card, whatever else set it off.
    if (about.itself(who) && /\bequal to its\b/.test(rest) && backTo("it", about, true)?.came) return null;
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
  /* "They each deal damage equal to their power to target creature an opponent controls": of several,
   * each with its own. */
  function gangOf(said, about) {
    const [, who, to] = /^(.+?) each deal damage equal to their power to (.+)$/.exec(said) || /^(each .+?) deals damage equal to its power to (.+)$/.exec(said.replace(/ to itself equal to its power$/, " equal to its power to itself")) || [];
    if (!who) return null;
    const first = [],
      by = [];
    for (const [i, part] of who.split(/ and (?=(?:up to one )?(?:other |another )?target )/).entries()) {
      const on = aimOf(part, { ...about, prior: [...about.prior, ...first] }, { choose: !i && /^(?:any number of|up to) /.test(part) });
      if (!on || on === "self" || on === "host" || on.zone || on.choose) return null;
      if (!on.target) by.push(on);
      else if (first.push({ do: "point", on })) by.push({ same: about.prior.length + first.length - 1 });
    }
    const item = { do: "damage", gang: true, by: by.length > 1 ? by : by[0] };
    if (to === "itself") return first.length ? null : { ...item, on: "dealer" };
    const aimed = /\btarget\b/.test(to),
      hit = hitOf(1, to, aimed ? { ...about, prior: [...about.prior, ...first] } : about);
    if (!hit || Array.isArray(hit) || !/^(?:damage|burn)$/.test(hit.do)) return null;
    return [...first, { ...item, ...(hit.do === "burn" ? { who: "opponents" } : { ...(hit.on && { on: hit.on }), ...(hit.who && { who: hit.who }) }) }];
  }
  function blowOf(rest, about) {
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`).exec(rest));
    // "3 damage divided as you choose among one, two, or three targets"
    if (is(`${MUCH} damage divided as you choose among (?:one or two|(one, two, or three)|(any number of)|up to (two|three|four|five|six|eight)) (?:(other) )?(target.*?|)(?:targets)?`)) {
      const [, many, three, any, most, other, what] = found,
        n = numberOf(many, about),
        on = n && (what !== "targets" && what ? aimOf(what, about) : { target: "any" });
      if (!n || !on || (other && about.spell)) return null;
      return { do: "damage", n, on: { ...on, n: any ? 99 : three ? 3 : most ? countOf(most) : 2, upTo: true, ...(other && { other: true }) }, divide: true };
    }
    if (is(`${MUCH} damage to itself`) && about.own && !about.gone) return { do: "damage", n: numberOf(found[1], about), on: "self" };
    if (is(`${MUCH} damage to each of (one or two|one, two, or three) targets`)) {
      const n = numberOf(found[1], about);
      return n && { do: "damage", n, on: { target: "any", n: found[2] === "one or two" ? 2 : 3, upTo: true } };
    }
    if (is(`${MUCH} damage to (.+)`)) return hitOf(numberOf(found[1], about), found[2], about);
    if (is("damage equal to (.+?) to (.+)")) return hitOf(measureOf(found[1], about), found[2], about);
    if (is("damage to (.+?) equal to (.+)")) return hitOf(measureOf(found[2], beside(found[1] === "you" && "self", about)), found[1], about);
    return null;
  }
  function hitOf(n, said, about) {
    if (!n) return null;
    if (said === "you") return { do: "hurt", n };
    if (said === "itself" && about.own && !about.gone) return { do: "damage", n, on: "self" };
    // "To each opponent equal to the number of cards in that player's hand" is another number for each.
    if (/^each /.test(said) && /\bthat player\b/.test(n.says || "")) return null;
    if (/^(?:each opponent|each of your opponents)$/.test(said)) return { do: "burn", n };
    if (said === "each player") return { do: "damage", n, who: "each" };
    // All but the one that was hit, whom the moment tells (offers.js).
    if (said === "each other opponent" && about.player && !about.prior.length) return { do: "damage", n, who: { came: "others" } };
    // "each opponent and each creature they control"
    const [, whom, whose] = /^(each opponent|target (?:player|opponent)(?: or planeswalker)?) and each (creature|planeswalker|creature and planeswalker) (?:they|that player|that player or that planeswalker's controller) controls?$/.exec(said) || [];
    if (whom) {
      const all = seen(whose, about, true),
        first = hitOf(n, whom, about);
      return all && [first, { do: "damage", n, on: { all: all.kind, side: first.do === "burn" ? "theirs" : { same: about.prior.length } } }];
    }
    const [, never] = /^any target that isn't an? (commander|[A-Z][a-z]+)$/.exec(said) || [];
    if (never) return { do: "damage", n, on: { target: "any", n: 1, not: thingOf(never).kind } };
    let found = new RegExp(`^(?:any (other )?target|each of (up to )?${MUCH} (other )?targets)$`).exec(said);
    if (found) {
      const [, one, upTo, many, others] = found,
        other = one || others,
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
    // What lasts until the next turn of the person, or to the end of it, goes the same way.
    const [, long] = / until (your next turn|the end of your next turn)(?=$| and )/.exec(whole) || [];
    if (long) {
      const list = about.till ? null : growsOf(whole.replace(" until " + long, ""), { ...about, turn: true, till: long === "your next turn" ? "next" : "nextEnd" });
      return list && [list].flat().every((each) => /^(?:pump|give)$/.test(each.do) && !each.stays && !each.twice) ? [list].flat().map((each) => ({ ...each, till: long === "your next turn" ? "next" : "nextEnd" })) : null;
    }
    let turn = about.turn;
    const said = whole.replace(/ until end of turn|(?<!(?:drawn|cast|lost|gained|died|discarded|entered|attacked|dealt|sacrificed)) this turn(?=$| and )/, () => ((turn = true), "")),
      bound = /^(.+?) (?:each )?(can't be blocked|can't block|can't attack or block|can't attack)$/.exec(said),
      [, whom, does] = /^(.+?) (?:each )?((?:gets?|gains?|has|have|loses? all abilities and ha(?:s|ve)) .+)$/.exec(said) || [],
      // "gain trample and get +X/+X"
      rest = does?.replace(/^(gains? .+?),? and (gets? [+-].+)$/, "$2 and $1");
    if (bound && turn) {
      const on = aimOf(bound[1], about, { plural: true });
      return on && !on.zone && !on.choose ? { do: "give", words: BOUND[bound[2]], on } : null;
    }
    if (!whom || / until | this turn/.test(said.replace(/ (?:drawn|cast|lost|gained|died|discarded) this turn/g, ""))) return null;
    // The table has no way to give all the types.
    const [, before, every] = /^(.+?),? and (gains? all creature types)$/.exec(rest) || [];
    if (every && turn) {
      const all = growsOf(`${whom} ${before}`, { ...about, turn });
      return all && [...[all].flat(), { do: "hand", says: `${[all].flat()[0].on?.n > 1 ? "They gain all creature types" : `${capital([all].flat()[0].on?.target ? "it" : whom)} ${every}`} until end of turn.` }];
    }
    // An ability between quotes is for the person to keep in mind.
    const [, plainly, quoted] = turn ? /^(gets? [+-]\S+|gains? .+?)?(?:,? and )?(?:gains? )?«(\d+)»$/.exec(rest) || [] : [];
    if (quoted) {
      const back = undying(whom, plainly, about.quotes[quoted], { ...about, turn });
      if (back) return back;
      const all = plainly && growsOf(`${whom} ${plainly}`, { ...about, turn }),
        first = all && all[0],
        whose = capital(first?.on?.target ? "it" : whom);
      return all && [...all, { do: "hand", says: `${whose} ${/^(?:they|creatures)\b/i.test(whose) ? "gain" : "gains"} "${about.quotes[quoted]}" until end of turn.` }];
    }
    const on = aimOf(whom, about, { plural: true });
    if (!on || on.zone || (on.choose && !on.some) || (on.all && on.side.same != null)) return null;
    delete on.some;
    if (!turn && !(on.same != null && /^gains? /.test(rest))) return null;
    // "Target creature you control gains protection from the color of your choice"
    if (/^gains? protection from the color of your choice$/.test(rest)) {
      const at = about.prior.length;
      return [{ do: "name", what: "color" }, { do: "give", words: ["protection from"], pick: at, on }];
    }
    // "Choose a color. White creatures you control gain protection from the chosen color"
    if (/^gains? protection from the chosen color$/.test(rest)) {
      const pick = about.prior.findLastIndex((each) => each.do === "name" && each.what === "color");
      return pick >= 0 && turn ? { do: "give", words: ["protection from"], pick, on } : null;
    }
    const [, naked, sizes] = /^(loses? all abilities and )?(?:has|have) base power and toughness (\d+\/\d+|X\/X)$/.exec(rest) || [];
    if (sizes && (sizes !== "X/X" || about.x)) {
      const item = { do: "become", on, pt: sizes === "X/X" ? [about.x, about.x] : sizes.split("/"), turn: true };
      // What is pointed at comes first, for the words to be of it.
      if (naked && on.n === 1) return [item, { do: "hand", says: "It loses all abilities until end of turn." }];
      return naked ? [{ do: "hand", says: `${capital(whom)} lose all abilities until end of turn.` }, item] : item;
    }
    const [, plus, power, more, tough, each, gives] =
        /^gets? (?:twice (?=[+-]X\/[+-]X$))?([+-])(\d+|X)\/([+-])(\d+|X)(?: for each (.+?))?(?:,? and (?:gains?|has|have) (.+)|,? and can't (?:be blocked|block))?$/.exec(rest) || [],
      after = / and (can't be blocked|can't block)$/.exec(rest)?.[1],
      words = gives || after || /^(?:gains?|has|have) (.+)$/.exec(rest)?.[1],
      found = [];
    if (power) {
      const size = (sign, n) => {
        const by = sign === "-" ? -1 : 1;
        if (n === "X") return about.x && !each ? scaled(about.x, / twice /.test(" " + rest) ? 2 * by : by) : null;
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
  /* "When this creature dies, return it to the battlefield tapped under its owner's control": given
   * to one creature until the end of the turn, the table can wait for it. */
  function undying(whom, plainly, quote, about) {
    const [, back] = /^When this (?:creature|permanent) (?:dies|is put into a graveyard from the battlefield), (return (?:it|this card) to the battlefield.*)\.$/.exec(quote) || [],
      first = back && (plainly ? growsOf(`${whom} ${plainly}`, about) : [{ do: "point", on: aimOf(whom, about) }]),
      on = first && first[0].on,
      at = about.prior.length,
      of = on?.target ? { same: at } : on;
    if (!on || !(on === "self" || on === "host" || (on.target ? on.n === 1 : isOne(on, about))) || (on.target && on.zone)) return null;
    const does = listOf(back.replace("this card", "it"), { prior: [...about.prior, { do: "destroy", on }], itself: () => false, name: about.name, quotes: [], asking: { never: true } });
    return does?.[0].do === "raise" && !does.some((each) => each.on?.target || each.may) ? [...(on.target || plainly ? first : []), { do: "later", at: "dies", of, brief: true, does }] : null;
  }
  const scaled = (n, by) => (by === 1 ? n : typeof n === "number" ? n * by : n.plus || n.half ? null : { ...n, times: by * (n.times || 1) });

  // Looking for cards in the library, whose sentence has commas of its own.
  const IT = "(?:it|them|that card|those cards|the card)",
    TOP = new RegExp(`^(.+?), (?:reveal ${IT}, )?then shuffle and put (?:that card|it|the card|(those cards|them)) on top(?: of (?:it|your library))?(?: in any order)?$`),
    BOTH = /^(.+?), reveal (?:those cards|them),(?: and)? put one onto the battlefield( tapped)? and the (?:other|rest) into your hand, then shuffle$/,
    FOUND = new RegExp(
      `^(.+?)(?:, reveal ${IT},? (?:and )?|, | and )(?:put ${IT} (into your hand|into your graveyard|onto the battlefield(?: under your control)?)|(exile) ${IT}(?: face down)?)( tapped)?(, discard a card at random)?,? (?:then|and) shuffle$`,
    );
  function searchOf(said, about) {
    // What is done with the card that was found, before the library is shuffled.
    const [, before, kind, worn, after] = /^(.+? onto the battlefield(?: tapped)?)(?: with an additional (\S+) counter on it|, (attach it to a creature you control))(,? (?:then|and) shuffle)$/.exec(said) || [];
    if (before) {
      const first = searchOf(before + after, about),
        same = { same: about.prior.length };
      if (!first || Array.isArray(first) || first.n !== 1) return null;
      return [first, worn ? { do: "attach", what: same, on: { choose: { types: [["Creature"]] }, side: "mine", n: 1 } } : { do: "count", n: 1, kind, on: same }];
    }
    const [, sought_, tail_] = /^(search your library for an? .+?, (?:reveal it, )?put it into your) hand or graveyard(, then shuffle)$/.exec(said) || [];
    if (sought_) {
      const two = ["hand", "graveyard"].map((to) => [to, searchOf(`${sought_} ${to}${tail_}`, about)]);
      return two.every(([, each]) => each && !Array.isArray(each)) ? { do: "either", list: two.map(([to, each]) => ({ says: `Put it into your ${to}`, does: [each] })) } : null;
    }
    const [, deep, nth] = /^(search your library for an? .+?, then shuffle and put that card) (second|third|fourth|fifth|seventh) from the top$/.exec(said) || [];
    if (deep) {
      const first = searchOf(deep + " on top", about);
      return first && !Array.isArray(first) && first.n === 1 ? [first, { do: "send", n: 1, to: ["first", "second", "third", "fourth", "fifth", "sixth", "seventh"].indexOf(nth), on: { same: about.prior.length } }] : null;
    }
    // "Put one into your hand and the other into your graveyard": one search for each of them.
    const [, two_] = /^search your library for (?:up to )?two (cards|[a-z]+ cards)(?:,| and) (?:reveal them[.,] )?put one into your hand and the other into your graveyard[.,] then shuffle$/i.exec(said) || [];
    if (two_) {
      const one = (to) => searchOf(`search your library for a${/^[aeiou]/.test(two_) ? "n" : ""} ${two_.replace(/s$/, "")}, put it into your ${to}, then shuffle`, about),
        pair = [one("hand"), one("graveyard")];
      return pair.every((each) => each && !Array.isArray(each)) ? pair : null;
    }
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
    // "a Forest card and a Plains card": one of each, which are looked for apart.
    const [, one, two] = /^(an? .+? card) and(?:\/or)? (an? .+? card)$/.exec(found[1]) || [];
    if (one && !to.rest && !/battlefield attached/.test(left)) {
      const pair = [one, two].map((each) => searchOf(said.replace(found[1], each), about));
      return pair.every((each) => each && !Array.isArray(each)) ? pair : null;
    }
    const [, upTo, many, any, what] = new RegExp(`^(?:(up to )?${MUCH}|(any number of)) (.+)$`).exec(found[1]) || [],
      sought = (words) => {
        // "a basic land card or a Gate card": each of them by itself.
        const either = words.split(/ or an? | and\/or | or (?=[A-Z][a-z]+ cards?$)/).map((each) => seen(each, about)),
          plain = either.length > 1 && either.every((each) => each?.card && !each.side && !each.zone && !each.other && Object.keys(each.kind).every((key) => /^(?:types|has)$/.test(key)));
        return seen(words, about) || (plain ? { ...either[0], kind: { types: either.flatMap(({ kind }) => (kind.types || [[]]).map((all) => [...all, ...(kind.has || [])])) } } : pointed(words, about) || soughtBy(words, about));
      },
      thing = what && !(many === "an" && / and\/or /.test(what)) && sought(what.replace(/ with a basic land type$/, () => ((to.basics = true), ""))),
      n = thing && (any ? 99 : numberOf(many, about));
    if (!n || !thing.card || thing.side || thing.zone || thing.other || (to.rest && n !== 2 && n !== 3)) return null;
    if (to.basics) {
      if (JSON.stringify(thing.kind) !== '{"types":[["Land"]]}') return null;
      thing.kind.types = ["Plains", "Island", "Swamp", "Mountain", "Forest"].map((word) => ["Land", word]);
      delete to.basics;
    }
    const item = { do: "search", kind: thing.kind, n, ...((upTo || any) && { upTo: true }), ...to, ...(both && { graves: true }) };
    // As many as were found lie there in the order that the person wants.
    if (to.to === "top" && found[2]) return n > 1 ? [item, { do: "look", how: "order", n: { made: about.prior.length } }] : null;
    return found[5] ? [item, { do: "discard", n: 1, how: "random" }] : item;
  }
  /* What is looked for in the library is seen by who looks, so the words that this table does not
   * know stay beside the cards: "with total mana value 6 or less", "named Shivan Dragon". */
  function soughtBy(words, about) {
    const [, plain, tail] = /^(.*?cards?)((?: (?:with|that|whose|not|named|or|and\/or) .+))$/.exec(words) || [],
      thing = plain && !/[;:«»~]|\b(?:this way|chosen|put|reveal|target|X|you may|shuffle)\b| and\/or an? /.test(tail) && thingOf(plain, about.x);
    return thing && { ...thing, kind: /^ (?:or|and\/or) | or an? .*card/.test(tail) ? { loose: [words] } : { ...thing.kind, loose: [tail.trim()] } };
  }
  // The same in more than one sentence, as if it was only one.
  const oneSearch = (text) =>
    text
      .replace(/\.$/, "")
      .replace(/\. If you search your library this way, shuffle$/, ", then shuffle")
      .replace(/(, put (?:it|that card) into your hand), then shuffle(?=\.|$)/, "$1, then shuffle")
      .replace(/\. (Put|Reveal|Then|Exile) /g, (_, word) => ", " + word.toLowerCase() + " ");

  /* ---- The first cards of the library ---- */

  const REST = "(?:the rest|the others?|the other cards|all other cards revealed this way|the remaining cards|the cards you didn't put into your hand|all cards revealed this way that weren't put onto the battlefield|those cards that weren't put onto the battlefield|the rest of the revealed cards|the revealed cards not (?:cast|put into your hand|put onto the battlefield) this way)",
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
    const shows = how === "reveal" && { reveal: true },
      at = about.prior.length;
    // The piles are made, or chosen, by somebody else, and it is the person who takes one.
    const [, piles, mine, other] =
      /^(an opponent separates those cards into two piles)\. put (one pile) into your hand and the other (.+)$/i.exec(left) ||
      /^separate them into a face-down pile and a face-up pile\. (an opponent chooses one of (?:those|the) piles)\. put (that pile) into your hand and the other (.+)$/i.exec(left) ||
      [];
    if (piles && new RegExp(`^${PLACE}$`).test(other)) return [{ do: "hand", says: capital(piles) + "." }, { do: "dig", n, take: { kind: { loose: [mine.toLowerCase()] }, n: 99, upTo: true }, to: "hand", ...restOf(other), ...shows }];
    /* "Put one of them into your hand, one on top of your library, and one on the bottom of your
     * library": one after the other, and what the person is asked says for which. */
    const [, second, third] = (n === 3 && /^put one of (?:them|those cards) into your hand, (?:put )?one (?:of them )?(on top of your library|on the bottom of your library|into your graveyard),? and ((?:put )?one (?:of them )?on the bottom of your library|exile one of them)$/i.exec(left)) || [];
    if (second) {
      const isExiled = /^exile/.test(third);
      if (isExiled !== /bottom/.test(second)) return null;
      const next = isExiled ? "exile" : /top/.test(second) ? "library" : "graveyard";
      return [
        { do: "dig", n, take: { kind: { loose: ["into your hand"] }, n: 1 }, to: "hand", rest: "top", ...shows },
        { do: "dig", n: 2, take: { kind: { loose: [isExiled ? third : second] }, n: 1 }, to: next, rest: "bottom" },
      ];
    }
    // What is left goes back with everything else: "..., then shuffle".
    const [, mixing] = /^(.+?)(?:, then shuffle|\. then shuffle)(?: the rest into your library)?$/i.exec(left) || [];
    if (!body && !mixing) return null;
    const [, may, verb, all, upTo, some, any, what = "", to, tapped, counter] =
      new RegExp(
        `^(you may )?(put|reveal|exile) (?:(all)|(up to )?${MUCH}|(any number of))((?: [A-Za-z',/-]+)*?(?: cards?)?(?: with (?:mana value|power|toughness) (?:less than or equal to [A-Za-z~' ]+?|\\S+(?: or less| or greater)?))?)(?:(?: of)? (?:them|those cards)| from among (?:them|those cards|the revealed cards)| revealed this way)?(?:(?: and|,| and then|, then) put (?:it|them|that card|those cards|the revealed cards?))?(?: (into your hand|onto the battlefield|(?:back )?on top of your library)( tapped)?(?: with (an? [^,.]+? counter) on (?:it|them))?| face down)?$`,
        "i",
      ).exec(mixing || body) || [];
    // Only what is exiled says by itself where it goes.
    if (!verb || (verb.toLowerCase() === "exile") === !!to) return castOf(mixing || body, n, place, shows, about);
    const plain = what.trim(),
      thing = plain ? /cards?\b/.test(plain) && (thingOf(plain, about.x) || seen(plain, about)) : { kind: {} },
      count = any || all ? 99 : numberOf(some, about);
    if (!thing || thing.side || thing.zone || thing.other || !count) return null;
    const onTop = /top/.test(to || "");
    if (onTop && (mixing || count !== 1)) return null;
    const counts = counter && /battlefield$/.test(to) && sentenceOf(`put ${counter} on ${count === 1 ? "it" : "them"}`, { ...about, prior: [...about.prior, { do: "raise", on: { target: { types: [["Creature"]] }, side: "mine", zone: "graveyard", n: count } }] });
    if (counter && !(counts && counts.length === 1 && counts[0].do === "count" && counts[0].on?.same === at)) return null;
    const item = {
      do: "dig",
      n,
      take: { ...(Object.keys(thing.kind).length && { kind: thing.kind }), n: count, ...((may || upTo || any) && { upTo: true }), ...(all && { all: true }) },
      to: !to ? "exile" : onTop ? "library" : /hand/.test(to) ? "hand" : "battlefield",
      ...(tapped && { tapped: true }),
      ...(mixing ? { rest: "top" } : restOf(place)),
      ...shows,
    };
    return counts || mixing ? [item, ...(counts || []), ...(mixing ? [{ do: "shuffle" }] : [])] : item;
  }
  // "You may cast a spell with mana value 3 or less from among them without paying its mana cost."
  function castOf(body, n, place, shows, about) {
    const [, an, what, with0 = "", with1 = ""] = /^you may cast (an?) ((?:[A-Za-z]+(?: (?:and\/)?or )?)*?) ?spell( with mana value [^,]+?)? from among (?:them|those cards|cards revealed this way)( with mana value [^,]+?)? without paying its mana cost$/i.exec(body) || [],
      thing = an && place && (thingOf(`${what || "nonland"} card${with0 || with1}`, about.x) || seen(`${what || "nonland"} card${with0 || with1}`, about));
    if (!thing || thing.side || thing.zone || thing.other) return null;
    return { do: "dig", n, take: { kind: thing.kind, n: 1, upTo: true }, to: "stack", ...restOf(place), ...shows };
  }
  /* "Look at the top card of your library. If it's a land card, you may put it onto the battlefield."
   * It is the same as looking at several, and what is said for when it was not taken comes after it. */
  function topOf(text, about) {
    const [, what, to, tapped] = /^look at the top card of your library\. if it's an? (.+? card(?: of the chosen type)?), you may (?:reveal it and put it (into your hand)|put it onto the battlefield( tapped)?)\.$/i.exec(text) || [],
      thing = what && thingOf(what, about.x);
    if (!thing || thing.side || thing.zone || thing.other) return null;
    return { do: "dig", n: 1, take: { kind: thing.kind, n: 1, upTo: true }, to: to ? "hand" : "battlefield", ...(tapped && { tapped: true }), rest: "top" };
  }
  // "Reveal cards from the top of your library until you reveal a creature card. ..."
  function untilOf(text, about) {
    const [, way, many, what, left] = new RegExp(`^(reveal|exile) cards from the top of your library until you (?:reveal|exile) (an?|two|three|X|that many) ([^,.]+?(?:, [^,.]+?)? cards?(?: with [^,.]+?| of the chosen type| that shares? [^,.]+?)?)(?:\\. |, then (?=put ))(.+)\\.$`, "i").exec(text) || [];
    if (!left) return null;
    const thing = thingOf(what, about.x) || seen(what, about),
      n = numberOf(many.toLowerCase().replace("x", "X"), about),
      several = !/^an?$/i.test(many);
    if (!thing?.card && !/ cards?\b/.test(what)) return null;
    if (!thing || !n || thing.side || thing.zone || thing.other) return null;
    const until = { do: "until", kind: thing.kind, ...(several && { n }) };
    const at = about.prior.length,
      plays = way === "exile" && playOf(lower(left), { ...about, prior: [...about.prior, { ...until, to: "exile", rest: "exile" }] });
    if (plays) return [{ ...until, to: "exile", rest: "exile" }, ...plays];
    if (way === "exile" && LEAVE.test(lower(left))) return { ...until, to: "exile", rest: "exile" };
    // One that may be cast waits in exile for it, and only the others go to the bottom.
    const [, cast, last, low] = (way === "exile" && !several && /^(you may cast (?:that card|it|the exiled card) without paying its mana cost(?: if [^.]+)?)\. ((?:then )?put (?:the rest|(the exiled cards (?:that weren't|not) cast this way)) (on the bottom of your library(?: in (?:a random|any) order)?))$/i.exec(left)) || [];
    const now = cast && playOf(lower(cast), { ...about, prior: [...about.prior, { ...until, to: "exile" }] });
    if (now) return [{ ...until, to: "exile", ...restOf(last) }, ...now, ...(low ? [{ do: "send", to: "bottom", on: { same: at }, hang: at + 1, not: true }] : [])];
    if (cast) return [{ ...until, to: "exile", ...restOf(last) }, { do: "hand", says: capital(cast) + "." }, ...(low ? [{ do: "hand", says: "Put the exiled card on the bottom of your library if it wasn't cast this way." }] : [])];
    // "Put all cards revealed this way into your hand"
    const [, whole] = (way === "reveal" && /^put (?:all cards revealed this way|those cards|the revealed cards) into your (hand|graveyard)$/i.exec(left)) || [];
    if (whole && !(several && /those/.test(left))) return { ...until, to: whole, rest: whole };
    const TAKEN = several ? "(?:those (?:[a-z]+ )?cards|(?:all |the )[a-z ]+ cards revealed this way)" : "(?:that card|it)",
      [, to, tapped, place, lost, mixing] = new RegExp(`^put ${TAKEN} (into your hand|onto the battlefield|into your graveyard)( tapped)?(?:(?:\\. put |, then put |,? (?:and|then) (?:put )?)${REST} ${PLACE}|,? and (exile) ${REST}|,? (?:and|then) (shuffle) ${REST} into your library)$`, "i").exec(left) || [];
    if (!to || way === "exile") return null;
    const item = { ...until, to: /hand/.test(to) ? "hand" : /graveyard/.test(to) ? "graveyard" : "battlefield", ...(tapped && { tapped: true }), ...(lost ? { rest: "exile" } : mixing ? { rest: "top" } : restOf(place)) };
    return mixing ? [item, { do: "shuffle" }] : item;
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
    // Each of them of its own color.
    if (is(`${MANY} mana in any combination of (?:colors|(\\{[WUBRGC]\\}(?:(?:, |,? and/or |,? and )\\{[WUBRGC]\\})+))`)) {
      const n = countOf(found[1]),
        colors = found[2] ? found[2].match(/[WUBRGC]/g) : [..."WUBRG"];
      return n && n <= 10 ? Array.from({ length: n }, () => ({ do: "mana", n: 1, colors })) : null;
    }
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
      buried = (on) => on?.same != null && about.prior[on.same].do === "point" && about.prior[on.same].on.zone === "graveyard",
      comes = (on) => (on.came || buried(on) || /^(?:exileIt|sacrifice|destroy|mill|exile|reveal|discard)$/.test(about.prior[on.same].do)),
      sent = (words) => about.itself(words) || words === "this card" || (about.own && /^(?:it|him|her)$/.test(words) && backTo(words, about) === "self");
    // "Return to your hand target artifact card in your graveyard with lesser mana value": the place is said first.
    if (is("return (from your graveyard )?(to (?:your hand|the battlefield(?: tapped)?|their owners' hands)) ((?:all|any number of|up to|target|another|an?|each) .+)")) {
      const [, own, to, what] = found,
        [, head, tail = ""] = /^(.+? cards?) in your graveyard( .+)?$/.exec(what) || [],
        plain = (head ? head + tail : what).replace(/^(.+?) that each have a different mana value X or less$/, "$1 with mana value X or less with different mana values");
      return moveOf(`return ${plain}${own || head ? " from your graveyard" : ""} ${to}`, about);
    }
    // "Return this card from your graveyard to the battlefield attached to target creature"
    if (is("(?:return|put) (.+?) (?:to|onto) the battlefield attached to (.+)")) {
      const [, what, whom] = found,
        on = aimOf(whom, about),
        first = on?.target ? [{ do: "point", on }] : [],
        next = { ...about, prior: [...about.prior, ...first] },
        come = on && on !== "host" && !on.zone && (on.target ? on.n === 1 : isOne(on, about)) && moveOf(`return ${what} to the battlefield`, next),
        at = about.prior.length + first.length;
      if (come?.do !== "raise" || !(come.on === "self" || come.on.n === 1)) return null;
      return [...first, come, { do: "attach", ...(come.on !== "self" && { what: { same: at } }), on: on.target ? { same: at - 1 } : on, hang: at }];
    }
    // "Return target creature you control and target creature you don't control to their owners' hands."
    if (is("return ((?:up to one )?target [^,]+?) and ((?:up to one (?:other )?)?target [^,]+?)( from your graveyard)? to (their owners' hands|your hand|the battlefield(?: tapped)?)")) {
      const [, one, two, from = "", to] = found,
        hand = / hands$/.test(to) ? "its owner's hand" : to,
        first = moveOf(`return ${one}${from} to ${hand}`, about),
        rest = first && !Array.isArray(first) && moveOf(`return ${two}${from} to ${hand}`, { ...about, prior: [...about.prior, first] });
      return rest && !Array.isArray(rest) ? [first, rest] : null;
    }
    if (is("put this card from your graveyard into your library (second|third|fourth) from the top")) return { do: "send", n: 1, to: ["first", "second", "third", "fourth"].indexOf(found[1]), on: "self" };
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
    // "Return all creatures to their owners' hands except for Krakens and Serpents"
    const [, before, apart] = /^(return all [a-z]+) to their owners' hands( except for [^.]+)$/.exec(said) || [];
    if (before) return moveOf(`${before}${apart} to their owners' hands`, about);
    if (is(`return (.+?) to ${OWNERS.replace("(?:hands?|librar(?:y|ies))", "hands?")}`)) {
      if (sent(found[1])) return about.gone ? null : { do: "send", n: 1, to: "hand" };
      const on = aimOf(found[1], about, { choose: true, off: true });
      if (!on || on === "self" || on.zone === "hand") return null;
      if (at(on) === "among" || on.linked || shown(on) || (on.came && about.prior.length > 0 && about.prior.at(-1).do === "exileIt")) return { do: "recall", on };
      return { do: on.zone === "graveyard" || on.zone === "exile" || buried(on) ? "recall" : "bounce", on };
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
      const on = aimOf(what, about, { choose: / from a graveyard$/.test(what) ? "any" : true, off: true }),
        from = at(on);
      if (!on || on === "host") return null;
      // It sent itself away just before.
      if (on === "self") return about.prior.some((each) => each.do === "exileIt" && each.on === "self") ? { do: "raise", on, ...more } : null;
      if (from === "among" || (from === "linked" && under)) return { do: "raise", on, ...more };
      // It only comes back from where the same text sent it.
      if (from === "back") return comes(on) ? { do: "raise", on, ...more } : null;
      if (from !== "graveyard" && !(from === "hand" && on.choose) && !(from === "exile" && (under || on.target))) return null;
      return { do: "raise", on, ...more };
    }
    // Several of them go in the order that the person wants, which is asked when they are there.
    if (is("put ((?:up to |any number of |two |three )?target .+? cards? from your graveyard) on top of your library(?: in any order)?")) {
      const on = aimOf(found[1], about);
      if (on?.target && (on.n > 1 || on.upTo)) return [{ do: "send", n: 1, to: "top", on }, ...(on.n > 1 ? [{ do: "look", how: "order", n: { made: about.prior.length } }] : [])];
    }
    if (is(`put (.+?) on (?:the )?(top|bottom) of (?:${OWNERS.replace("(?:hands?|librar(?:y|ies))", "librar(?:y|ies)")}|(your library))`)) {
      const [, what, to, yours] = found;
      if (sent(what)) return about.gone || yours ? null : { do: "send", n: 1, to };
      const [, many] = new RegExp(`^${MUCH} cards? from your hand$`).exec(what) || [];
      if (many) {
        const n = yours && numberOf(many, about);
        return n ? { do: "put", from: "hand", n, to } : null;
      }
      if (yours && what === "any number of cards from your hand") return { do: "put", from: "hand", n: 99, upTo: true, to };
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
    if (is("put (.+?) into their owners' hands")) return / exiled with /.test(found[1]) ? moveOf(`return ${found[1]} to their owners' hands`, about) : null;
    if (is("(?:return|put) (all|each|all other|each other) cards? exiled with (.+?) (?:in)?to (?:its|their) (?:owner's|owners') graveyards?") && about.itself(found[2])) {
      const i = about.prior.findLastIndex((each) => each.do === "exileIt");
      if (/other/.test(found[1]) && i < 0) return null;
      return { do: "send", n: 1, to: "graveyard", on: { all: { sentBy: "self" }, side: "any", zone: "exile", ...(/other/.test(found[1]) && { apart: i }) } };
    }
    if (is("put (.+?) into (?:your|its owner's|their owner's|their owners') graveyards?")) {
      const on = aimOf(found[1], about, { choose: / exiled with /.test(found[1]), off: true });
      return shown(on) || on?.zone === "exile" ? { do: "send", n: 1, to: "graveyard", on } : null;
    }
    if (is(`put (.+?) into (?:(?:its|their|his|her) owner's|your) library (second|third|fourth) from the top`)) {
      if (sent(found[1])) return about.gone ? null : { do: "send", n: 1, to: ["second", "third", "fourth"].indexOf(found[2]) + 1 };
      const on = aimOf(found[1], about);
      return on && typeof on !== "string" && on.n === 1 && !on.zone ? { do: "send", n: 1, to: ["second", "third", "fourth"].indexOf(found[2]) + 1, on } : null;
    }
    // Said on the card itself, whose owner is the person.
    if (about.own && is("its owner shuffles their graveyard into their library")) return { do: "tuck", zones: ["graveyard"] };
    if (is("shuffle (.+?) into (?:your library|(?:its|their) owner's library|their owners' libraries)(?: from your graveyard)?")) {
      const piles = { "your graveyard": ["graveyard"], "your hand": ["hand"], "your hand and graveyard": ["hand", "graveyard"] }[found[1]];
      if (piles) return { do: "tuck", zones: piles };
      const [, both] = /^(.+) and your graveyard$/.exec(found[1]) || [];
      if (both && sent(both) && !about.gone) return [{ do: "tuck", on: "self" }, { do: "tuck", zones: ["graveyard"] }];
      if (sent(found[1]) || (about.spell && (about.itself(found[1]) || found[1] === "this spell"))) return about.gone ? null : { do: "tuck", on: "self" };
      const own = about.left && (about.itself(found[1]) || found[1] === "this card");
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
  const LONG = /^until (your next turn|the end of your next turn), (.+)$/;
  /* What the table keeps for the rest of the turn, or for longer: more turns and combats, what
   * regenerates, the damage that is prevented and who was goaded. */
  function stateOf(said, about) {
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`).exec(said)),
      many = { an: 1, two: 2, three: 3 };
    if (is("(?:(you|target player) )?takes? (an|two|three) extra turns? after this (?:one|turn)")) return { do: "turns", n: many[found[2]], ...(found[1] === "target player" && { on: { target: "player", n: 1 } }) };
    if (/\bafter this (?:main |combat )?(?:phase|one)\b/.test(said) && is("(?:after this (main |combat )?phase, )?there(?:'s| is| are) (an|two) additional combat phases?(?: after this (?:phase|one))?(,? followed by an additional main phase)?"))
      return { do: "combats", n: many[found[2]], ...(found[3] && { main: true }), ...(found[1] === "main " && { from: "main" }) };
    if (is("(regenerate|goad) (.+)")) {
      const on = aimOf(found[2], about, { plural: true });
      if (!on || on.zone || on.choose || on.linked || isPlayer(on) || on.side?.same != null) return null;
      return found[1] === "goad" ? { do: "give", words: ["goaded"], on, till: "next" } : { do: "regenerate", on };
    }
    // Of a player, what the table knows of it is the damage.
    if (said === "you gain protection from everything until your next turn") return { do: "fog", to: ["you"], till: "next" };
    if (is("prevent all (combat |)damage (.+)")) return fogOf(found[2], !!found[1], about);
    return frozenOf(said, about) || shieldOf(said, about);
  }
  // "That creature doesn't untap during its controller's next untap step", or for as long as this card is there.
  function frozenOf(said, about) {
    const [, who, , many, , held] = /^(.+?) (?:doesn't|don't|won't) untap during (your|its controller's|their controllers?'s?|that player's|the player's) (?:next (two )?)?(untap steps?)(?: for as long as (.+))?$/.exec(said) || [];
    if (!who || / next /.test(said) === !!held) return null;
    const on = aimOf(who, about, { plural: true }),
      isOwn = (words) => about.itself(words) || (about.own && words === "it"),
      parts = held ? held.replace(/^you control (.+) and \1 remains tapped$/, "$1 remains tapped").split(/ and (?=you control )/) : [];
    if (!on || on.zone || on.choose || on.linked || isPlayer(on) || typeof on.side === "object") return null;
    let tapped = false;
    for (const part of parts) {
      const [, mine, lies, how] = /^(?:you control (.+)|(.+) remains (tapped|on the battlefield))$/.exec(part) || [];
      if (!isOwn(mine || lies || "")) return null;
      if (how === "tapped") tapped = true;
    }
    return { do: "freeze", on, ...(many && { n: 2 }), ...(held && { by: "self" }), ...(tapped && { tapped }) };
  }
  // "A red source of your choice": what is on the table, of the color or of the type that is said.
  function sourceOf(words) {
    const [, which = ""] = /^an? (?:(.+) )?source of your choice$/.exec(words) || [],
      color = which.split(" or ").map((word) => COLORS[word]);
    if (!/^an? (?:.+ )?source of your choice$/.test(words)) return null;
    const kind = !which ? {} : color.every(Boolean) ? { color } : /^(?:artifact|land|creature)$/.test(which) ? { types: [[capital(which)]] } : null;
    return kind && { on: { choose: kind, side: "any", n: 1 }, way: "by" };
  }
  // What stops only some damage: "the next 3 damage that would be dealt", or the one of the next time.
  function shieldOf(said, about) {
    const [, many, combat, sooner, whom, later] = /^prevent the next (\d+|X) (combat |)damage that would be dealt( this turn)? to (.+?)( this turn)?$/.exec(said) || [];
    if (many && !sooner !== !later) {
      const n = numberOf(many, about),
        on = !TAKES[whom] && (whom === "any target" ? { target: "any", n: 1 } : whom === "target player" ? { target: "player", n: 1 } : aimOf(whom, about)),
        item = { do: "fog", n, ...(combat && { combat: true }) };
      if (!n || (!TAKES[whom] && (!on || on.zone || on.choose || on.linked || on.divide || typeof on.side === "object"))) return null;
      return TAKES[whom] ? { ...item, to: TAKES[whom] } : { ...item, on, way: "to" };
    }
    const [, who, fight, to] = /^the next time (.+?) would deal (combat |)damage(?: to (.+?))? this turn, prevent that damage$/.exec(said) || [];
    if (!who || (to && !TAKES[to])) return null;
    const by = sourceOf(who) || { on: aimOf(who, about), way: "by" };
    if (!by.on || by.on.zone || by.on.linked || isPlayer(by.on) || typeof by.on.side === "object") return null;
    return { do: "fog", once: true, ...(fight && { combat: true }), ...(to && { to: TAKES[to] }), ...by };
  }
  /* "that would be dealt to you this turn", "target creature would deal this turn". Who deals it and who
   * takes it are words of their own, and one that is not known leaves all of it out. */
  const TAKES = {
      you: ["you"],
      players: ["you"],
      "you and planeswalkers you control": ["you", "walkers"],
      "you and creatures you control": ["you", "mine"],
      "you and permanents you control": ["you", "mine", "walkers"],
      "creatures you control": ["mine"],
      "permanents you control": ["mine", "walkers"],
    },
    HUES = Object.entries(COLORS);
  function fogOf(said, combat, about) {
    const [turn] = / this (?:turn|combat)(?=$| by )/.exec(said) || / this (?:turn|combat)(?= to )/.exec(said) || [];
    if (!turn) return null;
    const left = said.replace(turn, ""),
      item = { do: "fog", ...(combat && { combat }) },
      // Cards that are named one by one, or "it".
      those = (words, way) => {
        const on = aimOf(words, about);
        return on && !on.zone && !on.choose && !on.linked && !isPlayer(on) && typeof on.side !== "object" ? { on, way } : null;
      },
      by = (words) => {
        // Only an attacker hits a player.
        if (combat && (words === "creatures" || (words === "attacking creatures" && TAKES[second]?.join() === "you"))) return {};
        if (/^(?:sources you don't control|creatures (?:your opponents|you don't) control)$/.test(words)) return { by: "theirs" };
        const [, kinds] = /^creatures other than ([A-Z][a-z]+(?:,? and [A-Z][a-z]+)*)$/.exec(words) || [],
          [, kind] = /^non-([A-Z][a-z]+) creatures$/.exec(words) || [],
          hue = HUES.find(([word]) => words === `non${word} creatures`);
        if (kinds || kind) return { without: (kind ? [kind] : kinds.split(/,? and /)).map(one) };
        if (hue) return { hue: hue[1] };
        if (words === "other creatures" && !about.spell && !about.gone) return { except: true };
        const source = sourceOf(words);
        if (source) return source;
        return those(words, "by");
      },
      to = (words) => (TAKES[words] ? { to: TAKES[words] } : those(words, "to"));
    const [, both] = /^that would be dealt to and dealt by (.+)$/.exec(left) || [];
    if (both) {
      const on = those(both, "both");
      return on && { ...item, ...on };
    }
    const [, whom, who] = /^that would be dealt(?: to (.+?))?(?: by (.+))?$/.exec(left) || [],
      [, deals, takes] = (!/^that would/.test(left) && /^(?:that )?(.+?) would deal(?: to (.+))?$/.exec(left)) || [],
      first = deals || who,
      second = takes || whom;
    // To nobody in particular there has to be a combat.
    if (!first && !second) return left === "that would be dealt" && combat ? item : null;
    const a = first ? by(first) : {},
      b = second ? to(second) : {};
    return a && b && !(a.on && b.on) ? { ...item, ...a, ...b } : null;
  }
  function clauseOf(said, about) {
    const made = clauseIn(said, about);
    // "Each opponent loses life equal to the number of cards in their hand" is another number for each.
    return [made].flat().some((each) => each && (each.who === "opponents" || each.who === "each" || /^(?:drain|burn|treat)$/.test(each.do)) && /\b(?:they|their|that player)\b/.test(each.n?.says || "")) ? null : made;
  }
  function clauseIn(said, about) {
    const { itself, own } = about,
      self = (words) => !about.gone && (itself(words) || (own && /^(it|him|her|them)$/.test(words) && backTo(words === "them" ? "it" : words, about) === "self"));
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`).exec(said));
    for (const [which, how] of HELPERS) if (said === how) return { do: "helper", n: 1, which };
    const state = stateOf(said, about);
    if (state) return state;
    const [, long, then] = LONG.exec(said) || [];
    if (long) return growsOf(`${then} until ${long}`, about);
    // "You untap all lands you control": an order with who does it said.
    if (is("you ((?:untap|tap|return|put|exile|destroy|attach|proliferate|search|manifest|goad|recruit|investigate|scry|surveil|add)\\b.*)")) return clauseOf(found[1], about);
    // "You gain life equal to target creature's power" is the same as the power of target creature.
    // "Destroy all creatures with power greater than target creature's power": that one is pointed at first.
    if (is("((?:destroy|exile|return|tap) (?:all|each) .+ (?:greater|less) than (?:or equal to )?)(target [^,']+?)'s (power|toughness|mana value)( .+)?")) {
      const on = aimOf(found[2], about),
        rest = on?.target && on.n === 1 && !on.zone && clauseOf(`${found[1]}that creature's ${found[3]}${found[4] || ""}`, { ...about, prior: [...about.prior, { do: "point", on }] });
      return rest ? [{ do: "point", on }, ...[rest].flat()] : null;
    }
    if (is("(.* equal to )(target [^,']+?)'s (power|toughness|mana value)") && !/target/.test(found[1])) return clauseOf(`${found[1]}the ${found[3]} of ${found[2]}`, about);
    // "Draw cards equal to the power of target creature you control": it is pointed at first.
    if (is("(.* equal to )the (power|toughness|mana value) of (target [^,]+)") && !/target/.test(found[1])) {
      const [, before, what, whom] = found,
        on = aimOf(whom, about),
        rest = on?.target && on.n === 1 && !on.zone && clauseOf(`${before}that creature's ${what}`, { ...about, prior: [...about.prior, { do: "point", on }] });
      return rest ? [{ do: "point", on }, ...[rest].flat()] : null;
    }
    /* "For each opponent, exile up to one target creature that player controls": one of each of them,
     * and it is for who points to take them from different players. */
    if (is("for (each opponent|each player|any number of opponents), (?:you )?(?:may )?([^,]+?) (up to one |)target (.+?) (?:that player controls|(from|in) that player's graveyard)(.*)")) {
      const [, whose, way, few, what, from, after] = found,
        side = whose === "each player" ? (from ? " from a graveyard" : "") : from ? " from an opponent's graveyard" : " an opponent controls",
        made = clauseOf(`${way} up to two target ${plural(what)}${side}${after.replace(/\bits owner's\b/, "their owners'")}`, about) || clauseOf(`${way} target ${what}${side}${after}`, about);
      if (!made || Array.isArray(made) || !made.on?.target) return null;
      const n = whose === "each player" ? { foes: true, plus: 1 } : { foes: true };
      return { ...made, on: { ...made.on, n, ...((few || / may | opponents,/.test(said)) && { upTo: true }), target: { ...made.on.target, loose: [...(made.on.target.loose || []), from ? "each from the graveyard of another player" : "each controlled by another player"] } } };
    }
    /* "Destroy target creature and all other creatures with the same name as that creature": that one is
     * among the ones that have its name. */
    if (is("(.*?)(target [^,]+?) and (?:all|each) (?:other ([a-z ]+?(?: tokens?)?)|(tokens))( (?:that player|its controller|you|your opponents) controls?)?( with the same name as that \\w+(?:'s name)?)( .*|)") && !(found[4] && !found[5])) {
      const [, before, whom, others, tokens, side = "", , after] = found,
        what = (others ? (/s$/.test(others) ? others : others + "s") : tokens) + side.replace("its controller", "that player"),
        [place] = / from your graveyard| from a graveyard/.exec(after) || [""],
        on = aimOf(whom + place, about),
        first = { do: "point", on },
        made = on?.target && on.n === 1 && !on.upTo && !on.target.loose && [clauseOf(`${before}all ${what}${after}`, { ...about, prior: [...about.prior, first] })].flat();
      if (!made || !made[0]?.on?.all) return null;
      // One that is no token is not among them.
      const own = tokens && clauseOf(`${before}that permanent${after}`, { ...about, prior: [...about.prior, first] });
      if (tokens && (!own || Array.isArray(own) || made.length > 1)) return null;
      return [first, ...made.map((each) => (each.on?.all ? { ...each, on: { ...each.on, all: { ...each.on.all, twin: { same: about.prior.length } } } } : each)), ...(own ? [own] : [])];
    }
    // "For each opponent, create a 1/1 white Human creature token that's tapped and attacking that player"
    if (is("for each opponent, (create an? .+ that's tapped and attacking that player(?: or a planeswalker they control)?)")) {
      const made = clauseOf(found[1], about);
      return made?.length === 2 && made[1].n === 1 ? [{ ...made[0], says: capital(said) + "." }, { ...made[1], n: { foes: true } }] : null;
    }
    // "For each token you control, create a token that's a copy of that permanent"
    if (is(`for each (.+?), (?:you )?create ${MUCH} (tapped )?tokens? that(?:'s|'re| are) (?:a )?cop(?:y|ies) of (?:it|that \\w+)(?:,? except (.+))?`)) {
      const [, what, many, tapped, more] = found,
        [, target] = /^of (.*\btarget .+)$/.exec(what) || [],
        on = aimOf(target || "each " + what, about) || sentAway(what, about),
        n = numberOf(many, about),
        as = more && exceptOf(more);
      return on && n && as !== null && on !== "self" && on !== "host" && on.zone !== "hand" ? { do: "copy", on, n, ...(as && { as }), ...(tapped && { tapped: true }) } : null;
    }
    /* "Each player shuffles the cards from their hand into their library, then draws that many cards":
     * the person does theirs, and the others are told. */
    if (is("each player (shuffles the cards from their hand into their library|discards all the cards in their hand|discards their hand), then draws that many cards( minus one)?")) {
      const at = about.prior.length;
      return [
        /^shuffles/.test(found[1]) ? { do: "tuck", zones: ["hand"] } : { do: "discard", how: "all" },
        { do: "draw", n: { made: at, ...(found[2] && { plus: -1 }) } },
        { do: "hand", says: capital(said.replace(/^each player/, "each other player")) + "." },
      ];
    }
    /* "Each player exiles all creature cards from their graveyard, then sacrifices all creatures they
     * control, then puts all cards they exiled this way onto the battlefield." */
    if (is("each player exiles all (creature|artifact) cards from their graveyard, then sacrifices all \\1s they control, then puts all cards they exiled this way onto the battlefield")) {
      const all = { types: [[capital(found[1])]] };
      return [
        { do: "exileIt", on: { all, side: "mine", zone: "graveyard" } },
        { do: "sacrifice", on: { all, side: "mine" } },
        { do: "raise", on: { same: about.prior.length } },
        { do: "hand", says: capital(said.replace(/^each player/, "each other player")) + "." },
      ];
    }
    // "Exile the top card of each player's library": the one of the person is here.
    if (is(`exile the top (?:${MANY} cards|card) of each player's library`))
      return [
        { do: "exile", n: found[1] ? countOf(found[1]) : 1, shared: true },
        { do: "hand", says: capital(said.replace("each player's", "each other player's")) + "." },
      ];
    // "Deals damage to each player equal to the number of nonbasic lands that player controls": of
    // the others nobody counts them here.
    if (is("(.+?) deals? damage to each player equal to (.+)") && /\bthat player(?:'s| controls)\b/.test(found[2])) {
      const mine = measureOf(found[2].replace(/\bthat player controls$/, "you control").replace(/\bthat player's (?=hand$|graveyard$|life total\b)/, "your "), about);
      return mine && !mine.says && (itself(found[1]) || (own && found[1] === "it")) ? [{ do: "hurt", n: mine }, { do: "hand", says: capital(said.replace("each player", "each other player")) + "." }] : null;
    }
    // "Return target spell or nonland permanent to its owner's hand": one of this table is done here.
    if (is("(.*\\btarget )spell or (.+)") && !/^(?:counter|copy|choose) /.test(said)) {
      const made = [clauseOf(found[1] + found[2], about)].flat();
      return made[0]?.on?.target && typeof made[0].on.target === "object" && !made[0].on.zone
        ? { do: "either", list: [{ says: capital(found[2].replace(/^.*?\b(creature|permanent)\b.*$/, "$1")), does: made }, { says: "Spell", does: [{ do: "hand", says: capital(found[1]) + "spell" + found[2].replace(/^.*?\b(?:creature|permanent)(?: (?:an opponent controls|you don't control|with mana value \d+ or greater))?/, "") + "." }] }] }
        : null;
    }
    if (is("put (?:your commander|a commander you own) into your hand from the command zone")) return { do: "recall", on: { choose: { commander: true }, side: "mine", zone: "command", n: 1 } };
    // "Each player sacrifices all permanents they control that are one or more colors."
    if (is("each player sacrifices all ((?:other )?[^,]+?) they control( that (?:is|are) [^,]+)?")) {
      const made = clauseOf(`sacrifice all ${found[1]} you control${found[2] || ""}`, about);
      return made?.on?.all ? [made, { do: "hand", says: capital(said.replace(/^each player/, "each other player")) + "." }] : null;
    }
    // "You and permanents you control gain hexproof": what the person has is told.
    if (is("you and (.+? you control) gain ([^;«»]+?)( until end of turn)?")) {
      const until = found[3] || (about.turn ? " until end of turn" : ""),
        made = until ? listOf(`${found[1]} gain ${found[2]} until end of turn`, { ...about, turn: false }) : null;
      return made && made.every((each) => each.do === "give" && each.words) ? [...made, { do: "hand", says: `You gain ${found[2]} until end of turn.` }] : null;
    }
    // "loses all abilities and becomes a green Elk creature with base power and toughness 3/3"
    if (is("(.+?) loses? all abilities and becomes? (an? |)(.+?)( until end of turn)?")) {
      const [, whom, , what, until] = found,
        list = becomesOf([, whom, , what, until], about, self),
        on = list?.[0].on,
        turn = !!until || !!about.turn;
      return list && [...list, { do: "hand", says: `${on === "self" || on.n === 1 ? "It loses" : "They lose"} all abilities${turn ? " until end of turn" : ""}.` }];
    }
    if (is(`each player gets ${MUCH} rad counters?`) && numberOf(found[1], about)) return [{ do: "player", kind: "rad", n: numberOf(found[1], about) }, { do: "hand", says: capital(said).replace("Each player", "Each other player") + "." }];
    if (about.own && !about.prior.length && said === "its owner shuffles their graveyard into their library") return { do: "tuck", zones: ["graveyard"] };
    // "That creature is a black Zombie in addition to its other colors and types"
    if (!about.prior.some((each) => each.do === "later") && is("(it|he|she|they|that \\w+|those \\w+)(?:'s|'re| is| are) (an? |)(.+?) in addition to (?:its|their|his|her) other ((?:creature |colors and )?types)")) return becomesOf([, found[1], , `${found[3]} in addition to its other ${found[4]}`], about, self);
    if (is(`(?:you )?(scry|surveil) (\\d+|X)`)) {
      const n = numberOf(found[2], about);
      return n && { do: "look", how: found[1], n };
    }
    if (is("(.+?) explores") && self(found[1])) return { do: "explore", n: 1 };
    const lots = (word) => (word === "X" ? numberOf("X", about) : Number(word));
    if (is("bolster (\\d+|X)")) return lots(found[1]) && { do: "bolster", n: lots(found[1]) };
    if (is("amass (?:([A-Z][a-z]+?)s )?(\\d+|X)")) return lots(found[2]) && { do: "amass", n: lots(found[2]), kind: found[1] || "Zombie" };
    if (is("incubate (\\d+|X)")) return lots(found[1]) && { do: "incubate", n: lots(found[1]) };
    if (is("proliferate( twice)?")) return { do: "proliferate", n: found[1] ? 2 : 1 };
    if (is("proliferate X times")) return lots("X") && { do: "proliferate", n: lots("X") };
    // A creature that is pointed at may explore too.
    if (is("(.+?) explores")) {
      const on = self(found[1]) ? null : aimOf(found[1], about);
      if (on && !on.zone && (on.target ? on.n === 1 : isOne(on, about))) return { do: "explore", n: 1, on };
    }
    if (is(`investigate ${MUCH} times`)) {
      const n = numberOf(found[1], about);
      return n && { do: "create", n, token: { name: "Clue" } };
    }
    if (is("investigate for each (.+)")) {
      const n = countable(found[1], about);
      return n && { do: "create", n, token: { name: "Clue" } };
    }
    if (is("investigate( twice)?")) return { do: "create", n: found[1] ? 2 : 1, token: { name: "Clue" } };
    if (is("shuffle(?: your library)?")) return { do: "shuffle" };
    if (is("exile the top card") && about.prior.at(-1)?.do === "shuffle") return { do: "exile", n: 1 };
    if (is("shuffle your graveyard and hand into your library")) return { do: "tuck", zones: ["hand", "graveyard"] };
    if (is("manifest a card from your hand")) return { do: "raise", on: { choose: {}, side: "mine", zone: "hand", n: 1 }, down: true };
    // One that was sent to fight and comes back, which the table has as any other creature.
    if (is("remove (target .+?|~|this creature) from combat and untap it") || is("untap (target .+?|~|this creature) and remove it from combat")) {
      const made = clauseOf(`untap ${found[1]}`, about);
      return made && !Array.isArray(made) ? [made, { do: "hand", says: "Remove it from combat." }] : null;
    }
    // "Choose up to two creatures, then destroy the rest."
    if (is("(destroy|exile) (?:the rest|all other creatures|the other creatures)") && about.prior.at(-1)?.do === "point") {
      const at = about.prior.length - 1,
        { on } = about.prior[at],
        what = on.choose || on.target;
      if (at || typeof what !== "object" || on.zone || on.side !== "any" || what.loose) return null;
      return { do: found[1] === "destroy" ? "destroy" : "exileIt", on: { all: what, side: "any", apart: at } };
    }
    // "Discard X cards, then return a card from your graveyard to your hand for each card discarded this way."
    if (is("return an? ((?:[^,]+ )?)card from your graveyard to your hand for each ([^,]+)")) {
      const n = countable(found[2], about),
        thing = n && thingOf(found[1] + "card from your graveyard");
      return thing && !thing.other ? { do: "recall", on: { choose: thing.kind, side: "mine", zone: "graveyard", n } } : null;
    }
    if (is("return this card and (.+ from your graveyard) to (the battlefield(?: tapped)?|your hand)")) {
      const own = clauseOf("return this card from your graveyard to " + found[2], about),
        rest = own && !Array.isArray(own) && clauseOf(`return ${said.slice("return this card and ".length)}`, { ...about, prior: [...about.prior, own] });
      return rest && !Array.isArray(rest) ? [own, rest] : null;
    }
    if (is("return (.+? from your graveyard) to the battlefield attached to (an? [^,;]+ you control)")) {
      const came = clauseOf(`return ${found[1]} to the battlefield`, about),
        on = aimOf(found[2], about, { choose: true });
      return came && !Array.isArray(came) && came.on?.n === 1 && on?.choose ? [came, { do: "attach", what: { same: about.prior.length }, on }] : null;
    }
    // An ability on the stack is not here, and a spell may be.
    if (is("copy target instant spell, sorcery spell, activated ability, or triggered ability")) return { do: "either", list: [{ says: "Spell", does: [clauseOf("copy target instant or sorcery spell", about)] }, { says: "Ability", does: [{ do: "hand", says: capital(said) + "." }] }] };
    if (is("(copy target creature spell(?: you control)?), except it isn't legendary(?: if the spell is legendary)?")) return [clauseOf(found[1], about), { do: "hand", says: "The copy isn't legendary." }];
    if (is("copy target instant or sorcery spell, except that the copy is red")) return [clauseOf("copy target instant or sorcery spell", about), { do: "hand", says: "The copy is red." }];
    // "..., except it enters with an additional +1/+1 counter on it", of the token that it makes.
    if (is("(create .+ cop(?:y|ies) of .+?), except (?:it enters|they enter) with (an|two|three) additional (\\S+) counters? on (?:it|them)")) {
      const made = clauseOf(found[1], about);
      return made && !Array.isArray(made) && made.do === "copy" ? [made, { do: "count", n: countOf(found[2]), kind: found[3], on: { same: about.prior.length } }] : null;
    }
    // Who else gets it is for the others to see.
    if (is("each player who (controls .+) (draws a card|gains \\d+ life|loses \\d+ life)")) {
      const asked = conditionOf("you " + found[1].replace(/^controls/, "control"), {}),
        mine = asked && clauseOf(found[2].replace(/^(draw|gain|lose)s/, "you $1"), about);
      return mine && !Array.isArray(mine) ? [{ ...mine, if: asked }, { do: "hand", says: `Each other player who ${found[1]} ${found[2]}.` }] : null;
    }
    if (is("tap an untapped (.+ you control)")) {
      const on = aimOf("an untapped " + found[1], about, { choose: true });
      return on?.choose && !on.zone ? { do: "tap", n: 1, on } : null;
    }
    if (is("put the cards in your hand on the bottom of your library in any order")) return { do: "send", n: 1, to: "bottom", on: { all: {}, side: "mine", zone: "hand" } };
    // Three times as much is twice as much besides.
    if (is("triple (.+?)'s power( and toughness)?( until end of turn)?") && (found[3] || about.turn)) {
      const on = self(found[1]) ? "self" : aimOf(found[1], about),
        aimed = !!on?.target,
        whom = aimed ? { same: about.prior.length } : on;
      if (!on || on.zone || on.choose || (aimed && (on.n !== 1 || on.upTo))) return null;
      const more = (of) => ({ of, on: whom, times: 2 });
      return [...(aimed ? [{ do: "point", on }] : []), { do: "pump", power: more("power"), toughness: found[2] ? more("toughness") : 0, on: whom }];
    }
    if (is("return target commander you own from the battlefield to your hand")) return { do: "bounce", on: { target: { commander: true }, side: "mine", n: 1 } };
    // "Each player's life total becomes the number of creatures they control"
    if (is("each player's life total becomes (the number of .+) they control")) {
      const n = measureOf(found[1] + " you control", about);
      return n && !n.says ? [{ do: "total", n }, { do: "hand", says: capital(said.replace("each player's", "each other player's")) + "." }] : null;
    }
    if (is("put all (creatures|[a-z]+ creatures|nonland permanents) on the bottom of their owners' libraries")) {
      const on = aimOf("all " + found[1], about);
      return on?.all ? [{ do: "send", n: 1, to: "bottom", on }, { do: "hand", says: "The owner of several of them chooses their order there." }] : null;
    }
    // Of the library of the others there is nothing here, and the person's is.
    if (is("exile the top card of each player's library")) return [{ do: "exile", n: 1 }, { do: "hand", says: "Exile the top card of each other player's library." }];
    if (is(`exile the top (?:${MUCH} )?cards? of your library(?: face up| face down(?: and look at (?:it|them))?)?`)) {
      const n = found[1] ? numberOf(found[1], about) : 1;
      return n && { do: "exile", n };
    }
    const more = rarelyOf(said, about) || otherOf(said, about, self) || marked(said, about);
    if (more) return more;
    if (is("(tap|untap) (.+)")) {
      const [, do_, what] = found,
        // "Tap two untapped creatures you control": any of them, as it is for a cost.
        on = aimOf(what, about, { choose: do_ === "untap" ? "any" : /\buntapped .+ you control$/.test(what) });
      if (on?.kind?.attacking && !on.all) return null;
      return on && !on.zone ? { do: do_, n: 1, on } : null;
    }
    if (is("put (a number of \\S+ counters) (equal to .+?) on ((?:up to |each |target |another |it$).*)")) return clauseOf(`put ${found[1]} on ${found[3]} ${found[2]}`, about);
    if (is(`put (?:a number of|${MUCH}) (\\S+|first strike|double strike) counters? on (.+)`)) {
      const [, many, kind, rest] = found;
      if (!/^([+-]\d\/[+-]\d|[a-z]+( strike)?)$/.test(kind) || /^(more|additional|those|of|other|such)$/.test(kind)) return null;
      // "Distribute three +1/+1 counters among": the same, and the person divides them.
      const [, onto, equal, each] = /^(.+?)(?: equal to (.+)| for each (.+))$/.exec(rest) || [, rest],
        on = aimOf(onto, about, { choose: true }),
        near = beside(on, about);
      // "Put a number of +1/+1 counters on target creature equal to that creature's power"
      const [, size] = (!many && on?.target && on.n === 1 && !on.zone && /^that [a-z]+'s (power|toughness|mana value)$/.exec(equal || "")) || [],
        at = { same: about.prior.length };
      if (size) return [{ do: "point", on }, { do: "count", n: { of: MEASURES[size], on: at }, kind, on: at }];
      const         n = many ? !equal && quantity(many, each, near) : equal && measureOf(equal, near);
      return on && n && !on.zone ? { do: "count", n, kind, on } : null;
    }
    // "Counter all other spells", and what an overload makes of "target spell you don't control".
    if (is("counter (?:all|each) (other )?((?:.+ )?spells?(?: you don't control| your opponents control| an opponent controls)?)")) {
      const thing = waitingOf(found[2].replace("your opponents control", "you don't control"), about.x);
      return thing && { do: "counter", on: { all: thing.kind, side: thing.side, zone: "stack", ...((found[1] || about.spell) && { other: true }) } };
    }
    // A spell is done here, and an ability that waits is for the person.
    if (is("counter target (?:(spell) or ability|(spell), activated ability, or triggered ability|activated ability, triggered ability, or ([a-z]+ spell)|(instant) spell, sorcery spell, or triggered ability)( that targets [^,;«»]+)?")) {
      const what = found[1] || found[2] || found[3] || "instant or sorcery spell",
        made = clauseOf(`counter target ${what}`, about);
      if (made?.do !== "counter") return null;
      if (found[5]) made.on.target = { ...made.on.target, loose: [found[5].trim()] };
      return { do: "either", list: [{ says: "Spell", does: [made] }, { says: "Ability", does: [{ do: "hand", says: capital(said) + "." }] }] };
    }
    // "unless its controller pays" is for whoever has the spell, who is not asked here.
    if (is("counter (target .+?|that spell)(?: unless its controller pays ((?:\\{[^}]+\\})+))?")) {
      const on = aimOf(found[1], about);
      return on && (on.zone === "stack" || (on.same != null && about.prior[on.same].on?.zone === "stack")) ? { do: "counter", on, ...(found[2] && { unless: found[2] }) } : null;
    }
    return damageOf(said, about) || searchOf(said, about) || manaOf(said, about) || moveOf(said, about) || growsOf(said, about) || playerDoes(said, about);
  }
  // "For each creature card exiled this way": the cards themselves, which are still there.
  function sentAway(said, about) {
    const [, what, way] = /^((?:.+ )?cards?) (exiled|milled|revealed|discarded) this way$/.exec(said) || [],
      i = way ? wayOf(way, about) : -1,
      thing = i >= 0 && thingOf(what, about.x);
    return thing && !thing.side && !thing.zone && !thing.other && !about.prior[i].parley ? { all: thing.kind, side: "any", zone: "among", among: { same: i } } : null;
  }
  // What comes to the table, or goes to exile, with counters on it.
  function marked(said, about) {
    const [, before, many, kind, after = ""] = new RegExp(`^((?:return|put|create|exile) .+?) with (?:${MUCH}(?: additional)?) (\\S+) counters? on (?:it|them|him|her|each of them)( under .+ control)?$`).exec(said) || [],
      [, two, first, second] = (!before && /^((?:return|put|create|exile) .+?) with an? (\S+) counter and an? (\S+) counter on (?:it|them)$/.exec(said)) || [];
    if (two) {
      const made = marked(`${two} with a ${first} counter on it`, about);
      return made && [...made, { ...made[1], kind: second }];
    }
    const n = before && /^(?:[+-]\d\/[+-]\d|[a-z]+)$/.test(kind) && numberOf(many, about),
      made = n && clauseOf(before + after, about);
    if (!made || Array.isArray(made) || !/^(?:raise|create|copy|exileIt)$/.test(made.do) || made.who) return null;
    return [made, { do: "count", n, kind, on: { same: about.prior.length } }];
  }
  // Only the first time, which the word that stays on the card tells.
  const monstrous = (grown, at) => [{ do: "give", words: ["monstrous"], on: "self", stays: true, if: { not: { fits: { has: ["monstrous"] }, on: "self" } } }, { ...grown, hang: at, joint: true }];
  // What is less common, each with a way of its own on the table.
  function otherOf(said, about, self) {
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`).exec(said)),
      at = about.prior.length;
    // How much of it is asked first, and nothing of the rest is done when it is none.
    if (is("pay (any amount of|one or more) \\{E\\}") && !about.x?.says && (!about.x || about.spell) && !about.asking?.never) return { do: "player", kind: "energy", n: { x: true, says: found[1] + " {E}", times: -1 } };
    if (is("(?:pay|waterbend) ((?:\\{[^}]+\\})+)")) {
      if (/^(?:\{E\})+$/.test(found[1])) return { do: "pay", energy: found[1].length / 3 };
      // How much of it is for the person to say, and is what X is in the rest.
      if (/X/.test(found[1])) return MANA.test(found[1]) && !about.spell && !about.x ? { do: "pay", mana: found[1], n: { x: true, says: found[1] } } : null;
      return MANA.test(found[1]) ? { do: "pay", mana: found[1] } : null;
    }
    if (is("pay (\\d+) life")) return { do: "pay", life: Number(found[1]) };
    // As much life as something else says, which is lost like any other.
    if (is("pay any amount of life")) return !about.x && !about.spell && !about.asking?.never ? { do: "lose", n: { x: true, says: "any amount of life" } } : null;
    if (is("pay (X|that much) life") || is("pay life equal to (.+)")) {
      const n = / equal to /.test(said) ? measureOf(found[1], about) : numberOf(found[1], about);
      return n && { do: "lose", n };
    }
    if (is("pay ((?:\\{[^}]+\\})+) and (\\d+) life")) return MANA.test(found[1]) && !/X/.test(found[1]) ? { do: "pay", mana: found[1], life: Number(found[2]) } : null;
    // It has menace and cannot block for as long as it is suspected.
    if (is("suspect (.+)")) {
      const on = self(found[1]) ? "self" : aimOf(found[1], about, { plural: true });
      return on && !on.zone && !on.choose ? { do: "give", words: ["suspected", "menace", "can't block"], on, stays: true } : null;
    }
    if (is("(.+?) becomes? prepared")) {
      const on = self(found[1]) ? "self" : aimOf(found[1], about, { plural: true });
      return on && !on.zone && !on.choose ? { do: "give", words: ["prepared"], on, stays: true } : null;
    }
    if (is("recruit"))
      return [
        { do: "draw", n: 1 },
        { do: "discard", n: 1, how: "choose" },
        { do: "create", n: 1, token: { name: "Human Soldier", power: "1", toughness: "1", colors: ["W"], kinds: ["Human", "Soldier"], types: ["Creature"] }, if: { fits: { without: ["Land"] }, on: { same: at + 1 } } },
      ];
    // The loyalty goes on a Jace that is there already, or on one that comes for it.
    if (is("empower Jace (\\d+|X)")) {
      const n = numberOf(found[1], about) || Number(found[1]),
        jace = { types: [["Jace", "Planeswalker"]], token: true };
      return n && [
        { do: "create", n: 1, token: { name: "Jace", colors: ["U"], kinds: ["Jace"], types: ["Planeswalker"], text: "[−1]: Surveil 1.\n[−3]: Draw a card." }, if: { not: { control: { types: [["Jace"]], token: true }, least: 1 } } },
        { do: "count", n, kind: "loyalty", on: { choose: jace, side: "mine", n: 1 } },
      ];
    }
    if (is("collect evidence (\\d+)")) return { do: "exileIt", on: { choose: {}, side: "mine", zone: "graveyard", n: 99, upTo: true, total: { of: "mv", least: Number(found[1]) } } };
    if (is("airbend (.+)")) {
      const made = moveOf("exile " + found[1], about),
        one = made && made.do === "exileIt" && (typeof made.on === "string" || made.on.n === 1 || made.on.came === "card" || made.on.same != null);
      return made && [made, { do: "allow", on: { same: about.prior.length }, owner: true, cast: true, cost: "{2}", says: one ? "While it's exiled, its owner may cast it for {2} rather than its mana cost." : "While each one is exiled, its owner may cast it for {2} rather than its mana cost." }];
    }
    // The luck of the game says which.
    if (/ at random(?= from your graveyard)/.test(said)) {
      const made = clauseOf(said.replace(/ at random(?= from your graveyard)/, ""), about);
      return made?.on?.choose && !made.on.upTo ? { ...made, on: { ...made.on, random: true } } : null;
    }
    if (is("put (.+?) from your (?:hand or graveyard|graveyard or hand) onto the battlefield( tapped)?")) {
      const two = ["hand", "graveyard"].map((zone) => [zone, clauseOf(`put ${found[1]} from your ${zone} onto the battlefield${found[2] || ""}`, about)]);
      return two.every(([, made]) => made?.on?.choose) ? { do: "either", list: two.map(([zone, made]) => ({ says: `From your ${zone}`, does: [made] })) } : null;
    }
    // "put your choice of a flying or lifelink counter on it", "a +1/+1 counter and a trample counter on it"
    if (is("put (?:your choice of )?an? ((?:[^ ]+(?: strike)?(?:, |,? or ))+[^ ]+(?: strike)?) counter on (.+)")) {
      const kinds = found[1].split(/, or |, | or /),
        on = aimOf(found[2], about, { choose: true });
      if (!on || on.zone || !kinds.every((kind) => new RegExp(`^(?:[+-]\\d/[+-]\\d|${GIVEN}|loyalty|charge)$`).test(kind))) return null;
      const first = on.target ? [{ do: "point", on }] : [];
      return [...first, { do: "either", list: kinds.map((kind) => ({ says: capital(kind), does: [{ do: "count", n: 1, kind, on: on.target ? { same: at } : on }] })) }];
    }
    if (is(`put ${MUCH} (\\S+) counters? and ${MUCH} (\\S+(?: strike)?) counters? on (.+)`)) {
      const [, n, kind, m, other, whom] = found,
        one = clauseOf(`put ${n} ${kind} counter${countOf(n) === 1 ? "" : "s"} on ${whom}`, about),
        two = numberOf(m, about);
      return one?.do === "count" && two && /^(?:[+-]\d\/[+-]\d|[a-z]+(?: strike)?)$/.test(other) ? [one, { ...one, n: two, kind: other, on: typeof one.on === "object" && one.on.same == null && !one.on.came ? { same: at } : one.on }] : null;
    }
    // "a flying counter, a deathtouch counter, and a lifelink counter": as many kinds as there are.
    if (is("put ((?:\\S+ \\S+(?: strike)? counters?(?:, and |, | and )){2,}\\S+ \\S+(?: strike)? counters?) on (.+)")) {
      const list = found[1].split(/, and |, | and /).map((each) => each.replace(/^(\S+) (.+?)( counters?)$/, "$1 $2$3")),
        whom = found[2],
        first = clauseOf(`put ${list[0]} on ${whom}`, about);
      if (first?.do !== "count") return null;
      const same = typeof first.on === "object" && first.on.same == null && !first.on.came ? { same: at } : first.on,
        rest = list.slice(1).map((each) => /^(\S+) ([+-]\d\/[+-]\d|[a-z]+(?: strike)?) counters?$/.exec(each));
      return rest.every((each) => each && numberOf(each[1], about)) ? [first, ...rest.map(([, n, kind]) => ({ ...first, n: numberOf(n, about), kind, on: same }))] : null;
    }
    if (is("for each color among permanents you control, add one mana of that color")) return Object.values(COLORS).map((sign) => ({ do: "mana", n: 1, colors: [sign], if: { control: { color: [sign] }, least: 1 } }));
    if (is("(your|target player's|target opponent's|that player's) life total becomes (\\d+)")) {
      const player = found[1] === "your" ? {} : playerOf(found[1].slice(0, -2), about);
      return player && { do: "total", n: Number(found[2]), ...player };
    }
    if (is("your life total becomes (half your starting life total, rounded (?:up|down))")) return { do: "total", n: measureOf(found[1], about) };
    if (is("double your life total")) return { do: "gain", n: { life: true } };
    if (is("double target player's life total")) return { do: "gain", n: { theirs: true }, on: { target: "player", n: 1 } };
    // "Gains your choice of flying, vigilance, or haste until end of turn"
    if (is("(.+?) gains? your choice of (.+?)( until end of turn)?") && (found[3] || about.turn)) {
      const on = self(found[1]) ? "self" : aimOf(found[1], about, { plural: true }),
        said = found[2].split(/, or |, | or /),
        words = said.map((each) => wordsIn(each));
      if (!on || on.zone || on.choose || words.length < 2 || !words.every(Boolean)) return null;
      return [...(on.target ? [{ do: "point", on }] : []), { do: "either", list: words.map((each, i) => ({ says: capital(said[i]), does: [{ do: "give", words: each, on: on.target ? { same: at } : on }] })) }];
    }
    // "Attach any number of target Equipment you control to it", and all of them.
    if (is("attach (any number of|all) (.+?) to (.+)")) {
      // A player may have some of them too, and that is for the person.
      if (/ or player$/.test(found[3])) {
        const made = clauseOf(said.replace(/ or player$/, ""), about);
        return made && { do: "either", list: [{ says: capital(found[3].replace(/^target | or player$/g, "")), does: made }, { says: "Player", does: [{ do: "hand", says: capital(said.replace(/target .+ or player$/, "target player")) + "." }] }] };
      }
      const all = found[1] === "all",
        what = aimOf("all " + found[2].replace(/^target /, ""), about, { plural: true }),
        first = !all && what?.all ? [{ do: "point", on: { [/^target /.test(found[2]) ? "target" : "choose"]: what.all, side: what.side, n: 99, upTo: true } }] : [],
        on = self(found[3]) ? "self" : aimOf(found[3], /\btarget\b/.test(found[3]) ? { ...about, prior: [...about.prior, ...first] } : about);
      if (!what?.all || what.zone || !on || on === "host" || on.zone || !(on.target ? on.n === 1 : isOne(on, about))) return null;
      return [...first, { do: "attach", what: all ? what : { same: at }, on }];
    }
    if (is("attach ((?:target \\S+(?: or \\S+)? attached to an? \\w+(?: you control)?)|(?:up to one )?target .+?|an? (?:Equipment|Aura)(?: you control)?|it|that Equipment) to (.+)")) {
      const what = aimOf(found[1], about, { choose: true }),
        picked = what?.target || what?.choose,
        first = picked ? [{ do: "point", on: what }] : [],
        next = { ...about, prior: [...about.prior, ...first] },
        on = what && !what.zone && (picked ? what.n === 1 : isOne(what, about)) && (self(found[2]) ? "self" : aimOf(found[2], /\btarget\b/.test(found[2]) ? next : about));
      return on && on !== "host" && !on.zone && (on.target ? on.n === 1 : isOne(on, next)) && what !== "self" ? [...first, { do: "attach", what: picked ? { same: at } : what, on }] : null;
    }
    const role = roleOf(said, about);
    if (role) return role;
    // "For each land you control, create a Treasure token" is a Treasure for each land.
    if (is("for each (opponent who (?:does|doesn't|can't)|[^,]+ this way), (?:you )?([^,]+?)(?:,? and (?:you )?([^,]+))?") && !/\b(?:that|it|its|them|their|those|equal|X|they)\b/.test(`${found[2]} ${found[3] || ""}`.replace(/ put it onto the battlefield$/, ""))) {
      const [whole, each, ...parts] = found,
        // One card each time is as many as times.
        [, only] = /^for each [^,]+, search your library for an? (.+?) and put it onto the battlefield$/.exec(whole) || [],
        times = only && told(each, about),
        search = times && searchOf(`search your library for an ${only}, put it onto the battlefield, then shuffle`, about);
      if (search?.do === "search") return { ...search, n: times, upTo: true };
      const list = parts.filter(Boolean).map((does) => clauseOf(`${does} for each ${each}`, about));
      return list.every((one) => one && [one].flat().some(({ n, power }) => typeof (power || n) === "object")) ? list.flat() : null;
    }
    if (is("for each ([^,]+), (?:you )?((?:create|draw|gain|put) (?:an?|\\d+|two|three) [^,]+)") && !/\b(?:that|it|its|them|their|those|equal|X)\b/.test(found[2])) {
      const [, each, does] = found;
      return clauseOf(`${does} for each ${each}`, about);
    }
    if (is("choose a (color|creature type)(?: other than Wall)?")) return { do: "name", what: found[1] === "color" ? "color" : "type" };
    if (is("(?:reveal|look at) the top card of your library")) return { do: "reveal", n: 1 };
    if (is("choose (target .+?) and (target .+)")) {
      const one = aimOf(found[1], about),
        first = { do: "point", on: one },
        other = one?.target && aimOf(found[2], { ...about, prior: [...about.prior, first] });
      return other?.target && !one.zone && !other.zone ? [first, { do: "point", on: other }] : null;
    }
    if (is("(?:those creatures|the chosen creatures|they) fight each other")) {
      const last = about.prior.findLastIndex((each) => each.do === "point"),
        two = about.prior.slice(Math.max(0, last - 1), last + 1);
      return two.length === 2 && two.every(({ do: what, on }) => what === "point" && on.target && on.n === 1 && !on.upTo) ? { do: "fight", on: { same: last - 1 }, with: { same: last } } : null;
    }
    // It is shown already, and the rest is where it goes.
    if (is("reveal (?:it|that card) and (put (?:it|that card) into your hand)") && about.prior.some((each) => each.do === "reveal")) return clauseOf(found[1], about);
    if (is("shuffle the cards from your hand into your library")) return { do: "tuck", zones: ["hand"] };
    // "It gains haste and «...»", of a token that was just made.
    const last = about.prior.at(-1);
    if (last?.do === "copy" && is("(?:it|that token|the token) gains (?:(.+) and )?«(\\d+)»")) {
      const words = found[1] ? wordsIn(found[1]) : [],
        on = { same: at - 1 };
      return words && [...(words.length ? [{ do: "give", words, on, stays: true }] : []), ...ownOf(found[2], about, at - 1)];
    }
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
    if (is("(target .+?) becomes? an? (artifact creature with (?:base )?power and toughness|creature in addition to its other types and has base power and (?:base )?toughness) each equal to its mana value( until end of turn)?")) {
      const on = aimOf(found[1], about),
        same = about.prior.length,
        size = { of: "mv", on: { same } };
      if (!on?.target || on.zone || on.n !== 1) return null;
      return [{ do: "point", on }, { do: "become", on: { same }, types: /^artifact/.test(found[2]) ? ["Artifact", "Creature"] : ["Creature"], pt: [size, size], ...((found[3] || about.turn) && { turn: true }) }];
    }
    if (is("choose (?:target (player|opponent)|an (opponent)|a (player))")) return { do: "point", on: { target: found[1] || found[2] || found[3], n: 1 } };
    if (is(`choose (up to \\S+ .*target .+|target .+|(?:any number of|${MUCH}) target .+)`)) {
      const on = aimOf(found[1], about);
      return on?.target && (!on.zone || on.zone === "graveyard" || (on.zone === "stack" && on.n === 1)) ? { do: "point", on } : null;
    }
    // "Choose a creature you control. It gains indestructible until end of turn."
    if (is(`choose ((?:an?|another|up to ${MUCH}) [^,]+)`)) {
      const on = aimOf(found[1], about, { choose: "any" });
      return on?.choose && (!on.zone || (on.zone === "graveyard" && on.side === "mine")) ? { do: "point", on } : null;
    }
    // What has to be paid is told in words when it is more than mana: "{1} for each Elf you control".
    if (is("counter ((?:up to one )?target .+?|that spell) unless its controller pays (.+)")) {
      const on = aimOf(found[1], about);
      return on?.zone === "stack" ? { do: "counter", on, unless: found[2] } : null;
    }
    if (is("(.+?) phases? out")) {
      const on = self(found[1]) ? "self" : aimOf(found[1], about, { plural: true });
      return on && !on.zone && !on.choose ? { do: "phase", on } : null;
    }
    if (is("(?:(?:transform|convert|flip) (?!a coin|the )(.+)|(.+?) transforms)")) {
      const on = self(found[1] || found[2]) ? "self" : aimOf(found[1] || found[2], about);
      return on && !on.zone && !on.choose ? { do: "flip", on } : null;
    }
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
    if (is("(.+?) connives?( X| \\d+)?") && !/^(?:each|they)/.test(found[1])) {
      const on = self(found[1]) ? "self" : aimOf(found[1], about),
        lots = !found[2] ? 1 : found[2] === " X" ? about.x : Number(found[2]);
      if (!lots) return null;
      if (!on || !(isOne(on, about) || (on.target && on.n === 1)) || on.zone) return null;
      const first = on.target ? [{ do: "point", on }] : [],
        d = at + first.length + 1;
      if (lots !== 1) return [...first, { do: "draw", n: lots }, { do: "discard", n: lots, how: "choose" }, { do: "count", n: { made: d, kind: { without: ["Land"] } }, kind: "+1/+1", on: on.target ? { same: at } : on }];
      return [...first, { do: "draw", n: 1 }, { do: "discard", n: 1, how: "choose" }, { do: "count", n: 1, kind: "+1/+1", on: on.target ? { same: at } : on, if: { fits: { without: ["Land"] }, on: { same: d } } }];
    }
    if (about.own && !about.gone && is("adapt (\\d+)")) return { do: "count", n: Number(found[1]), kind: "+1/+1", on: "self", if: { counters: "+1/+1", most: 0 } };
    if (is("support (\\d+|X)") && (found[1] !== "X" || about.x)) return { do: "count", n: 1, kind: "+1/+1", on: { target: { types: [["Creature"]] }, side: "any", n: found[1] === "X" ? about.x : Number(found[1]), upTo: true, ...(!about.spell && { other: true }) } };
    // "If this creature isn't monstrous": what it has then is only the word.
    if (about.own && !about.gone && is("monstrosity (\\d+|X)")) {
      const n = numberOf(found[1], about);
      return n && monstrous({ do: "count", n, kind: "+1/+1", on: "self" }, at);
    }
    if (about.own && !about.gone && is("it becomes renowned")) return { do: "give", words: ["renowned"], on: "self", stays: true };
    if (is("(.+?) endures (\\d+)")) {
      const on = self(found[1]) ? "self" : aimOf(found[1], about),
        n = Number(found[2]),
        many = n === 1 ? "a +1/+1 counter" : `${NUMBERS[n] || n} +1/+1 counters`,
        token = { name: "Spirit", power: found[2], toughness: found[2], colors: ["W"], kinds: ["Spirit"], types: ["Creature"] };
      if (!on || on.target || on.zone || !isOne(on, about)) return null;
      return { do: "either", list: [{ says: `Put ${many} on it`, does: [{ do: "count", n, kind: "+1/+1", on }] }, { says: `Create a ${n}/${n} white Spirit creature token`, does: [{ do: "create", n: 1, token }] }] };
    }
    // What the copy does is what the spell does, with its own things to choose.
    if (is("copy (.+?)( twice| for each (?:.+))?")) {
      const [, what, more] = found,
        twice = more === " twice",
        each = more && !twice ? forEach(1, more.slice(" for each ".length), about) : 1,
        thing = /^target .*spell/.test(what) && waitingOf(what.slice("target ".length), about.x),
        on = /^target .*spell/.test(what) ? thing && { target: thing.kind, side: thing.side, zone: "stack", n: 1, other: true } : about.came === "spell" && aimOf(what, about, { off: true });
      return on && each && (thing || on.came) ? { do: "again", on, n: twice ? 2 : each } : null;
    }
    if (is("switch (.+?)(?:'s?)? power and toughness until end of turn")) {
      const on = self(found[1]) || found[1] === "its" ? backTo("it", { ...about, own: true }) : aimOf(found[1], about, { plural: true });
      return on && !on.zone && !on.choose ? { do: "pump", twice: "switch", on: self(found[1]) ? "self" : on } : null;
    }
    // "put its counters on target creature", of the one that left or is still there
    if (is("(?:put|move) (?:(its|those) counters|(?:(all|an?|any number of|one or more) )?(?:([+-]\\d/[+-]\\d|[a-z]+) )?counters? from (.+?)) (?:on|onto) (.+)")) {
      const [, its, many, kind, whose, onto] = found,
        // How many is asked before the rest, with these words.
        some = /^(?:any|one)\b/.test(many) && { n: { x: true, says: `${many} ${kind ? kind + " " : ""}counters` } },
        by = its ? (self("it") || (about.left && about.own) ? "self" : aimOf("it", about, { off: true })) : self(whose) ? "self" : aimOf(whose, about),
        first = by?.target ? [{ do: "point", on: by }] : [],
        source = by?.target ? { same: at } : by,
        toSelf = by && !by.target && by !== "self" && !by.zone && !by.choose && its && self(onto);
      // "Whenever a creature you control leaves the battlefield, put its counters on this artifact"
      if (toSelf) return { do: "pass", by: source, on: "self" };
      const on = by && aimOf(onto.replace(/^(?:another|a second) target/, "other target").replace(/^other target/, "target"), { ...about, prior: [...about.prior, ...first] });
      if (!on?.target || on.n !== 1 || on.zone || by.zone || by.choose || (by.target && by.n !== 1) || (!its && !many) || (/^an?$/.test(many) && !kind && about.gone) || (some && (about.x?.says || (about.x && !about.spell) || about.asking?.never))) return null;
      return [...first, { do: "pass", by: source, on: { ...on, ...(/^(?:another|a second)/.test(onto) && (first.length ? { apart: at } : { other: true })) }, ...(kind && { kind }), ...(/^an?$/.test(many) && { n: 1 }), ...some }];
    }
    if (is("(target player|target opponent|its controller|its owner|that (?:creature|permanent|land|artifact)'s (?:controller|owner)|that player|each player|each opponent) (?:(may) )?search(?:es)? their library for (.+)")) {
      const player = playerOf(found[1], about),
        item = player && searchOf("search your library for " + found[3].replace(/that player shuffles$/, "shuffle").replace(/shuffles and puts (that card) on top$/, "shuffle and put $1 on top").replace(/shuffles$/, "shuffle").replace(/(, |and )(put|reveal|exile)s (?=it|them|that|those)/g, "$1$2 "), { ...about, prior: [] });
      if (!item || Array.isArray(item)) return player && / library for that many /.test(said) ? { do: "hand", says: capital(said) + "." } : null;
      return { ...item, who: player.on || player.who, ...(found[2] && { may: true, says: "Search your library for " + found[3] + "." }) };
    }
    if (is("target (?:player|opponent) shuffles (up to .+? target cards) from their graveyard into their library")) {
      const on = aimOf(found[1] + " from a single graveyard", about);
      return on?.target ? { do: "tuck", on } : null;
    }
    if (is("roll a d(\\d+) and (add|subtract) (.+)")) {
      const [, sides, way, of] = found,
        n = measureOf(of, about);
      return n && !n.says ? { do: "roll", n: 1, sides: Number(sides), add: way === "add" ? n : { ...n, times: -(n.times || 1) } } : null;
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
    if (is("(?:you )?gain control of (.+?)( until end of turn| for as long as (?:you control (.+)|(.+) remains on the battlefield))?")) {
      found[3] ??= found[4];
      const on = aimOf(found[1], about);
      if (!on || typeof on === "string" || on.zone || about.prior[on.same]?.on?.zone === "stack" || on.side === "mine" || (found[3] && !about.itself(found[3]))) return null;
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
    if (is(`distribute ${MUCH} ([+-]1/[+-]1) counters among (?:one or two|(one, two, or three)|(any number of)|up to (two|three|four|five)) (other )?(target .+)`)) {
      const on = aimOf(found[7], about),
        n = numberOf(found[1], about);
      if (!n || !on?.target || on.zone || (found[6] && about.spell)) return null;
      return { do: "count", n, kind: found[2], on: { ...on, n: found[4] ? 99 : found[3] ? 3 : countOf(found[5] || "two"), upTo: true, ...(found[6] && { other: true }) }, divide: true };
    }
    if (is("you get an emblem with ((?:«\\d+»(?:,? and |, )?)+)")) return { do: "create", n: 1, token: { name: "Emblem", emblem: true, text: found[1].match(/\d+/g).map((i, _, all) => (all.length > 1 ? stopped(about.quotes[i]) : about.quotes[i])).join("\n") } };
    // "Put a +1/+1 counter on equipped creature if it's red"
    if (is(`(.+ (?:equipped|enchanted) creature(?: .+)?) if it's (?:an? )?(${COLOR}|[a-z]+)`)) {
      const made = clauseOf(found[1], about),
        thing = made?.on === "host" && !made.if && thingOf(`${found[2]} permanent`);
      return thing ? { ...made, if: { fits: thing.kind, on: "host" } } : null;
    }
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
    if (is("put ~ into its owner's library (second|third|fourth|fifth|sixth|seventh) from the top") && about.spell) return { do: "send", n: 1, to: ["first", "second", "third", "fourth", "fifth", "sixth", "seventh"].indexOf(found[1]) };
    if (is("shuffle (?:this card|~) into your library from your graveyard")) return { do: "tuck", on: "self" };
    if (is("(?:(.+?)'s owner|the owner of (.+?)) puts it into their library second from the top or on the bottom")) {
      const on = aimOf(found[1] || found[2], about);
      if (!on?.target || on.zone || on.n !== 1 || on.upTo) return null;
      return [{ do: "point", on }, { do: "either", list: [[1, "second from the top"], ["bottom", "on the bottom"]].map(([to, where]) => ({ says: `Put it ${where} of the library`, does: [{ do: "send", n: 1, to, on: { same: about.prior.length } }] })) }];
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
    // "Choose a creature type other than Wall. Target creature becomes that type until end of turn."
    if (is("(.+?) becomes? (?:that|the chosen) type( until end of turn)?")) {
      const pick = about.prior.findLastIndex((each) => each.do === "name" && each.what === "type"),
        on = pick >= 0 && aimOf(found[1], about, { plural: true });
      return on && !on.zone && !on.choose ? { do: "become", on, types: [], set: true, pick, ...((found[2] || about.turn) && { turn: true }) } : null;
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
  // What only a few cards say.
  function rarelyOf(said, about) {
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`).exec(said)),
      at = about.prior.length,
      told = (words) => ({ do: "hand", says: capital(quotedIn(words, about)) + "." });
    // Flashback for the turn is to cast it from where it lies, and then it goes to exile.
    if (is("(each|target) (.+ card) in your graveyard gains flashback" + (about.turn ? "" : " until end of turn"))) {
      const on = aimOf(`${found[1]} ${found[2]} from your graveyard`, about);
      return on && (on.all || on.target).types?.every((words) => /^(?:Instant|Sorcery)$/.test(words[0])) ? { do: "allow", on, till: true, cast: true, ends: "exile", says: capital(said) + "." } : null;
    }
    if (is(`put ${MUCH} cards? from the top of your library into your hand`)) {
      const n = numberOf(found[1], about);
      return n && { do: "dig", n, take: { n: 99, all: true }, to: "hand", rest: "top" };
    }
    if (is("look at the exiled cards and put them on top of your library in any order")) {
      const i = about.prior.findLastIndex((each) => each.do === "exileIt");
      return i >= 0 ? [{ do: "send", n: 1, to: "top", on: { same: i } }, { do: "look", how: "order", n: { made: i } }] : null;
    }
    // "Up to X land cards from your hand and/or graveyard": what is left of them comes from the hand.
    if (is(`put up to ${MUCH} (.+? cards) from your (?:hand and/or graveyard|graveyard and/or hand) onto the battlefield( tapped)?`)) {
      const [, many, what, tapped = ""] = found,
        n = numberOf(many, about),
        made = n && clauseOf(`put up to ${many} ${what} from your graveyard onto the battlefield${tapped}`, about);
      if (made?.do !== "raise" || !made.on?.choose || (typeof n === "object" && (n.plus || n.also))) return null;
      return [made, { ...made, on: { ...made.on, zone: "hand", n: typeof n === "number" ? { made: at, times: -1, plus: n } : { ...n, also: { made: at, times: -1 } } } }];
    }
    // "Return up to two target Aura cards from your graveyard to the battlefield attached to that creature"
    if (is("return (up to (?:two|three) target .+ cards from your graveyard) to the battlefield attached to (that creature|it)")) {
      const on = aimOf(found[2], about),
        come = on?.same != null && clauseOf(`return ${found[1]} to the battlefield`, about);
      return come?.do === "raise" ? [come, { do: "attach", what: { same: at }, on, hang: at }] : null;
    }
    if (is("choose any number of (.+ you control) that had a counter put on them this way") && about.prior[at - 1]?.do === "proliferate") {
      const on = aimOf("any number of " + found[1], about, { choose: true });
      return on?.choose && !on.zone ? { do: "point", on: { ...on, choose: { ...on.choose, counter: "any", loose: ["that had a counter put on them this way"] } } } : null;
    }
    if (is("tap all untapped ([a-z]+) target player controls, or untap all tapped \\1 that player controls")) {
      const types = [[capital(found[1]).replace(/s$/, "")]],
        way = (what, tapped) => ({ says: capital(what), does: [{ do: what, n: 1, on: { all: { tapped, types }, side: { same: at } } }] });
      return TYPES.includes(types[0][0]) ? [{ do: "point", on: { target: "player", n: 1 } }, { do: "either", list: [way("tap", false), way("untap", true)] }] : null;
    }
    // Each of them may be left alone, which is to point at none.
    if (is("you may (tap or untap) (target [a-z]+), then you may \\1 another \\2")) {
      const on = aimOf(found[2], about),
        way = (i) => ({ do: "either", list: ["tap", "untap"].map((what) => ({ says: capital(what), does: [{ do: what, n: 1, on: { same: i } }] })), hang: i });
      return on?.target ? [{ do: "point", on: { ...on, upTo: true } }, way(at), { do: "point", on: { ...on, upTo: true, apart: at } }, way(at + 2)] : null;
    }
    if (is("for each nonland card type, you may cast a spell of that type from among the exiled cards without paying (?:its|their) mana costs?")) {
      const among = exiledBy("those cards", about);
      return among && [{ do: "allow", on: { all: { without: ["Land"] }, side: "any", zone: "among", among }, till: true, cast: true, free: true, says: capital(said) + "." }, told((about.turn ? "until end of turn, " : "") + said)];
    }
    if (is("(?:target opponent|that player) gains control of (.+)") && about.itself(found[1])) return told(said);
    if (is("target artifact becomes an artifact creature") && !about.turn) return { do: "become", on: aimOf("target artifact", about), types: ["Artifact", "Creature"] };
    if (is("create a token that's a copy of (an? .*card exiled with .+)")) {
      const on = aimOf(found[1], about, { choose: true });
      return on?.choose ? { do: "copy", on, n: 1 } : null;
    }
    if (is("for each player, choose (an? .+ card) in that player's graveyard")) {
      const on = aimOf(found[1] + " from a graveyard", about, { choose: "any" });
      return on?.choose ? { do: "point", on: { ...on, choose: { ...on.choose, loose: ["each from the graveyard of another player"] }, n: { foes: true, plus: 1 }, upTo: true } } : null;
    }
    // Who it is for is asked first, as only one of them has a table here.
    if (is("target player (creates .+ tokens?(?: with «\\d+»)?)")) {
      const made = clauseOf(found[1].replace("creates", "create"), about);
      return made && !Array.isArray(made) && made.do === "create" ? { do: "either", list: [{ says: "You", does: [made] }, { says: "Another player", does: [told(said)] }] } : null;
    }
    if (is("target player (scries|surveils) (\\d+|X), then draws (a card|\\w+ cards)")) {
      const made = listOf(`${found[1].slice(0, -1).replace("scrie", "scry")} ${found[2]}, then draw ${found[3]}`, about);
      return made && { do: "either", list: [{ says: "You", does: made }, { says: "Another player", does: [told(said)] }] };
    }
    if (is("you and that (?:player|opponent) each (create .+)")) {
      const made = clauseOf(found[1], about);
      return made && [...[made].flat(), told("that player " + found[1].replace("create", "creates"))];
    }
    if (is("two target players each (draw a card|draw \\w+ cards|gain \\d+ life)")) {
      const made = clauseOf("target player " + found[1].replace(/^(draw|gain)/, "$1s"), about);
      return made?.on?.target ? { ...made, on: { ...made.on, n: 2, upTo: true } } : null;
    }
    // "Exile all creatures except those that share a creature type with ...": the person says which stay.
    if (is("(destroy|exile) all ([a-z]+) except those that ([^,.;:«»]+?)((?:, all [a-z]+)*,? and all [a-z]+)?")) {
      const [, way, what, tail, rest] = found,
        on = aimOf("all " + what, about),
        more = rest && clauseOf(`${way} all ${rest.match(/(?<=all )[a-z]+/g).join(" and ")}`, about);
      if (!on?.all || on.side !== "any" || (rest && !more?.on?.all)) return null;
      return [{ do: "point", on: { choose: { ...on.all, loose: ["that " + tail] }, side: "any", n: 99, upTo: true } }, { do: way === "destroy" ? way : "exileIt", on: { ...on, apart: at } }, ...(more ? [more] : [])];
    }
    // Discover 10, and one token for each that the card was short of it.
    if (is("if the discovered card's mana value is less than (\\d+), (create) a number of (.+ tokens) equal to the difference")) {
      const last = about.prior[at - 1],
        made = last?.do === "discover" && last.n === Number(found[1]) && clauseOf(`create two ${found[3]}`, about),
        on = { same: at - 1 };
      return made?.do === "create" ? { ...made, n: { of: "mv", on, times: -1, plus: last.n }, if: { fits: {}, on } } : null;
    }
    // Two to the power of X, as the signs of a card write it.
    if (is("(target player draws|you draw|draw) 2ˣ cards")) {
      const made = about.x && clauseOf(`${found[1]} two cards`, about);
      return made?.do === "draw" ? { ...made, n: { ...about.x, pow: 2 } } : null;
    }
    // The ones of the card that was the price, which the table knows as it left.
    if (about.left && about.own && is("put (.+?)'s counters on (that creature|it)(?: and attach an Equipment that was attached to ~ to that creature)?")) {
      const on = about.itself(found[1]) && aimOf(found[2], about),
        more = / and attach /.test(said);
      return on?.same != null ? [{ do: "pass", by: "self", on }, ...(more ? [].concat(rarelyOf(said.split(" and ")[1], about) || []).map((each) => (each.do === "attach" ? { ...each, what: { same: at + 1 } } : each)) : [])] : null;
    }
    if (is("attach an Equipment that was attached to (.+?) to (that creature|it)")) {
      const on = about.itself(found[1]) && aimOf(found[2], about);
      return on?.same != null ? [{ do: "point", on: { choose: { types: [["Equipment"]], loose: ["that was attached to ~"] }, side: "mine", n: 1, upTo: true } }, { do: "attach", what: { same: at }, on }] : null;
    }
    if (is("a player of your choice adds ((?:\\{[WUBRGC]\\})+)")) {
      const made = clauseOf("add " + found[1], about);
      return made && { do: "either", list: [{ says: capital(found[0]), does: [made] }, { says: "Another player", does: [told(said)] }] };
    }
    if (about.spell && is("exile (?:it|~|this spell), then put it onto the battlefield transformed under its owner's control with an? (\\S+) counter on it")) return [{ do: "raise", on: "self", turned: true }, { do: "count", n: 1, kind: found[1], on: "self" }];
    // Said of one that was just made into something else.
    if (is("it has base power and toughness (\\d+)/(\\d+)")) {
      const i = about.prior.findLastIndex((each) => each.do === "become");
      return i === at - 1 && i >= 0 && !about.prior[i].turn && isAlone(about.prior, i) ? { do: "become", on: { same: i }, types: [], pt: [found[1], found[2]] } : null;
    }
    return null;
  }
  // Who becomes a copy. "Each other creature" is any but the copied one, which is never changed.
  function copier(whom, about, self) {
    const words = whom.replace(/ each$/, "").replace(/^each other /, "each ");
    return self(words) ? "self" : aimOf(words, about, { plural: true });
  }
  /* "... becomes a copy of target creature until end of turn, except it has haste": `as` is what
   * changes, `own` keeps the ability that says it, and `named` the name of the card. */
  function clonedOf(onto, said, until, about, self) {
    const [, whose, turned, but] = /^(.+?)( until end of turn)?(?:,? except (.+))?$/.exec(said),
      turn = until || !!turned,
      at = about.prior.length,
      // The first of two targets is pointed at before the other.
      first = onto.target ? [{ do: "point", on: onto }] : [],
      words = first.length ? whose.replace(/^(?:another|a second) target /, "target ") : whose,
      isList = /^(?:another )?target [a-z]+(?:, [a-z]+)+, or [a-z]+$/.test(whose),
      of = / until |, /.test(whose) && !isList ? null : whomOf(words, /^that /.test(whose) ? about : { ...about, prior: [...about.prior, ...first] }),
      as = but ? exceptionsOf(but, about, self) : {};
    if (!of || typeof of !== "object" || !as || !(of.same != null || of.came || (of.target && of.n === 1)) || isPlayer(of)) return null;
    if (of.same != null && !isAlone([...about.prior, ...first], of.same)) return null;
    if (onto.target && of.target && !/^(?:another|a second) target /.test(whose)) return null;
    return [
      ...first,
      {
        do: "clone",
        on: first.length && of.target ? { ...of, apart: at } : of,
        onto: first.length ? { same: at } : onto,
        ...as,
        ...(/\bcard$/.test(whose) && { card: true }),
        ...(turn && { turn: true }),
      },
    ];
  }
  function exceptionsOf(said, about, self) {
    const found = {};
    let left = said
      .replace(/\b(?:he|she)(?='s| has| is)/g, "it")
      .replace(/^(?:those creatures|they) aren't /, "it isn't ")
      .replace(/^(?:its|his|her) name is (.+?)(?=$|,? and |, it)/, (whole, name) => (self(name) || about.itself(name) ? ((found.named = true), "") : whole))
      .replace(/^(?:,? and |, )/, "");
    if (/^it has this ability$/.test(left)) return { ...found, own: true };
    left = left.replace(/,? and (?:(?:it )?has )?this ability$/, () => ((found.own = true), ""));
    if (!left) return found;
    const as = exceptOf(left);
    // Other types instead of its own would need the rest of the card to go as well.
    return as && !as.set ? { ...found, as } : null;
  }
  /* "This land becomes a 3/3 red Dragon creature with flying until end of turn." What it was is
   * gone (`set`) unless the text says that it stays, here or right after. */
  function becomesOf([, whom, , what, until], about, self) {
    what = what.replace(/ in addition to (?:their|his|her) other /, " in addition to its other ");
    const turn = !!until || !!about.turn,
      isCopy = /^cop(?:y|ies) of /.test(what),
      on = isCopy ? copier(whom, about, self) : self(whom) ? "self" : aimOf(whom, about, { plural: true });
    if (!on || on.zone || on.choose || /^the /.test(what)) return null;
    let found = /^cop(?:y|ies) of (.+)$/.exec(what);
    if (found) return clonedOf(on, found[1], turn, about, self);
    // "One or more target creatures become red until end of turn"
    if (COLORS[what] || what === "colorless") return { do: "become", on, types: [], colors: COLORS[what] ? [COLORS[what]] : [], ...(turn && { turn: true }) };
    // "a Dragon with base power and toughness 5/5 and flying"
    const [, form0, base, rest = ""] = /^(.+?) with base power and toughness (\d+\/\d+|X\/X)(.*)$/.exec(what) || [];
    if (base) {
      const [, gives, also] = /^(?:,? and (?!loses)(.+?))?( in addition to its other (?:creature |colors and )?types)?$/.exec(rest) || [];
      if (rest && !gives && !also) return null;
      what = `${base} ${form0}${/\b(?:creatures?|artifacts?|enchantments?)\b/.test(form0) ? "" : " creature"}${gives ? " with " + gives : ""}${also || ""}`;
    }
    // "... with vigilance and all creature types": the same with the words first.
    what = what.replace(/ with ([^,]+?)((?:, [^,]+)*),? and all creature types$/, " with $1$2 with all creature types");
    // The types of a changeling are told.
    if (/ with all creature types$/.test(what)) {
      const all = becomesOf([, whom, , what.replace(/ with all creature types$/, ""), until], about, self);
      return all && [...all, { do: "hand", says: `${on === "self" || on.n === 1 ? "It has" : "They have"} all creature types${turn ? " until end of turn" : ""}.` }];
    }
    found = /^(?:(\d+|X)\/(\d+|X) )?(.+?)(?: with (.+?))?( in addition to its other (?:creature |colors and )?types| that's still an? \w+)?$/.exec(what);
    if (!found) return null;
    // An ability in quotes is told, after the words that the table knows.
    const [, power, toughness, said, words1, still] = found,
      // A tax on who points at it is for the others to mind.
      [tax] = /\b(?:ward \{\d\}|annihilator \d+|firebending \d+|prowess)/.exec(words1 || "") || [],
      words0 = tax ? words1.replace(tax, "").replace(/^(?:,? and |, )|(?:,? and |, )$|, (?=,? and )/g, "").replace(/,, |, , /, ", ") || undefined : words1,
      gained = words0?.match(/«\d+»/g),
      words = gained ? words0.replace(/(?:,? and |, )?«\d+»/g, "") : words0,
      form = /\b(?:creatures?|artifacts?|enchantments?|lands?)\b/.test(said) || still ? formOf(said) : null,
      own = words ? wordsIn(words) : [];
    if (!form || !form.types.length || !own || form.types.some((word) => /^(?:Legendary|Snow|Basic)$/.test(word))) return null;
    const size = (n) => (n === "X" ? about.x : n);
    // A 0/0 would not live for the person to add what its own words give it.
    if (power && (!size(power) || !size(toughness) || (gained && toughness === "0"))) return null;
    // A creature with no size would be nothing.
    const rides = !power && !still && /\bVehicles?\b/.test(whom) && form.types.join() === "Artifact,Creature";
    if (!power && form.types.includes("Creature") && !still && !rides) return null;
    const item = {
      do: "become",
      on,
      types: form.types,
      ...(power && { pt: [size(power), size(toughness)] }),
      ...(form.colors && { colors: form.colors, ...(/colors and/.test(still || "") && { more: true }) }),
      ...(!still && !rides && { set: true }),
      ...(turn && { turn: true }),
    };
    const back = typeof on === "object" && on.same == null && !on.came ? { same: about.prior.length } : on;
    return [
      item,
      ...(own.length ? [{ do: "give", words: own, on: back, ...(!turn && { stays: true }) }] : []),
      ...(tax ? [{ do: "hand", says: `${on === "self" || on.n === 1 ? "It has" : "They have"} ${tax}${turn ? " until end of turn" : ""}.` }] : []),
      ...(gained ? [{ do: "hand", says: quotedIn(`${on === "self" || on.n === 1 ? "It gains" : "They gain"} ${gained.join(" and ")}${turn ? " until end of turn" : ""}.`, about) }] : []),
    ];
  }
  // "You may have it deal 2 damage to any target": the same as a thing that it does.
  const HAVE = /^have (.+?) (deal|get|gain|lose|draw|fight|become|discard|mill|sacrifice|create|explore|connive|phase) ?(.*)$/;
  const toldOf = (said) => said.replace(HAVE, (_, who, verb, rest) => `${who} ${who === "you" || /^(?:they|creatures|those)\b/.test(who) ? verb : verb + "s"} ${rest}`.trim());
  /* What the person says yes or no to in the middle of a text. One question is enough for all
   * that it has: the others hang from the first (`joint` is only for doesOf). */
  function optional(items, at, says) {
    // A yes is asked together with who it is of, when there is only that to ask.
    if (!items || items[0].may || items.some((each) => each.who || (isPlayer(each.on) && (items.length > 1 || !/^(?:lose|gain|draw|discard|mill|damage)$/.test(each.do))))) return null;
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
    if (/^you may tap or untap .+, then you may /.test(said)) return rarelyOf(said, about);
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
    const [, one, other, whom] = /^(tap) or (untap) (.+)$/.exec(said) || [];
    if (one) {
      const on = about.itself(whom) && !about.gone ? "self" : aimOf(whom, about),
        at = about.prior.length;
      if (!on || on.zone || !(on.target || isOne(on, about))) return null;
      if (!on.target) return [{ do: "either", list: [one, other].map((way) => ({ says: capital(way), does: [{ do: way, n: 1, on }] })) }];
      return [{ do: "point", on }, { do: "either", list: [one, other].map((way) => ({ says: capital(way), does: [{ do: way, n: 1, on: { same: at } }] })) }];
    }
    // "This creature gets +1/-1 or -1/+1 until end of turn."
    const [, who, ...sizes] = /^(.+?) gets ([+-](?:\d+|X)\/[+-](?:\d+|X)) or ([+-](?:\d+|X)\/[+-](?:\d+|X)) until end of turn$/.exec(said) || [];
    if (who) {
      const on = about.itself(who) && !about.gone ? "self" : aimOf(who, about),
        at = about.prior.length,
        sized = (part) => (/X/.test(part) ? scaled(about.x, part[0] === "-" ? -1 : 1) : Number(part));
      if ((/X/.test(sizes.join()) && !about.x) || sizes.some((size) => size.split("/").some((part) => sized(part) == null))) return null;
      if (!on || on.zone || !(on.target ? on.n === 1 && !on.upTo : isOne(on, about))) return null;
      return [
        ...(on.target ? [{ do: "point", on }] : []),
        { do: "either", list: sizes.map((size) => ({ says: size, does: [{ do: "pump", power: sized(size.split("/")[0]), toughness: sized(size.split("/")[1]), on: on.target ? { same: at } : on }] })) },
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
      `^(?:(?:${WHILE}|for as long as (?:it|that card|they|those cards) remains? exiled), )?(?:you )?may (?:play|cast) (?:it|them|that card|those cards|cards exiled this way|the exiled cards?|(?:spells|cards) from among (?:them|those cards|the exiled cards))(?: this turn| ${WHILE}| for as long as (?:it|that card|they|those cards) remains? exiled)?(?: without paying (?:its|their) mana costs?)?(?:,? and (?:you may spend )?mana (?:of any type|as though it were mana of any (?:color|type))(?: can be spent)? to cast (?:it|them|that spell|those spells))?$`,
    ),
    // The same of only some of them, which are told.
    SOME_LEAVE = new RegExp(
      `^(?:${WHILE}, )?you may (?:play|cast) (?:(?:up to )?(?:an?|one|two|three)|any number of) (?:[a-z]+ |instant or sorcery |instant and/or sorcery )?(?:spells?|cards?|lands?)(?: with mana value \\S+ or less)? from among (?:them|those (?:exiled )?cards|the exiled cards|cards exiled this way)(?: this turn| ${WHILE})?(?: without paying (?:its|their) mana costs?)?$`,
    ),
    // How long something may be played for, before or after what it is.
    TILL = {
      "this turn": true,
      "until end of turn": true,
      "until the end of your next turn": "nextEnd",
      "until your next end step": "endStep",
      "until your next turn": "next",
    },
    WHEN = "this turn|until end of turn|until the end of your next turn|until your next end step|until your next turn|for as long as (?:it|that card|they|those cards|the exiled cards?) remains? exiled|for as long as (?:you control [^,.]+?|[^,.]+? remains on the battlefield)",
    // The mana is counted by who plays, so of whichever color it may be there is nothing to do.
    ANY_MANA = /(?:,? and (?:you may spend )?|^(?:if you cast (?:a spell|spells|it) this way, )?(?:you may spend )?)mana (?:of any type|as though it were mana of any (?:color|type))(?: can be spent)? to cast (?:it|them|that spell|those spells|(?:a spell|spells) this way)$/,
    ONCE = /^this ability triggers only once each turn$/,
    DONCE = /^do this only once each turn$/,
    COUNTERED =
      /^if (?:that|a|the) spell is countered this way, (exile it(?: with (?:two|three|four) [a-z]+ counters on it)?|put it (?:into its owner's hand|on (?:the )?(top|bottom) of its owner's library)) instead of (?:putting it )?into (?:its owner's|that player's|a) graveyard$/,
    // For who would regenerate instead.
    BURIED = /^(?:it|they|the creature|that creature|those creatures|(?:a creature|creatures) destroyed this way|creatures that would be destroyed this way) can't be regenerated$/,
    STILL = /^(?:it's|they're) still (?:an? )?(?:land|artifact|enchantment)s?$/,
    // What can be the price of the rest of a sentence, and is seen to be done or not.
    PRICE = /^(?:discard|sacrifice|exileIt|bounce|lose)$/,
    // And to tap what the person chooses of their own.
    isPrice = ({ do: what, on }) => PRICE.test(what) || (what === "tap" && !!on?.choose);
  /* What leaves nothing on the table. It is not done here, and the person is told with the words
   * of the card (`hand`), as long as the table has something else to do. */
  const TARGETED = "(?:(?:up to (?:one|two|three) )?(?:other |another )?target (?:[a-z]+ )*?(?:creatures?|permanents?|artifacts?|lands?)(?: (?:you control|an opponent controls|you don't control))?|it|they|that (?:creature|permanent|land|artifact)|those (?:creatures|permanents|lands)|~|this creature|enchanted creature|creatures your opponents control)",
    BY_HAND = [
      /^only [^,;«»]+ can attack during that combat phase$/i,
      /^prevent (?:all|the next \S+) (?:combat |noncombat )?damage that would be dealt .*(?:this turn|this combat)(?: by .+)?$/,
      /^(?:damage|that damage|this damage|combat damage) can't be prevented(?: this turn)?$/,
      /^the copy isn't legendary$/,
      /^(?:spells you control|this spell|creature spells you control|the next spell you cast this turn|that spell|it) can't be countered(?: this turn)?$/,
      /^regenerate (?:~|this creature|it|enchanted creature|(?:another )?target creature|each creature you control)$/,
      /^(?:you )?takes? an extra turn after this one$/,
      /^starting with you, each player may pay any amount of mana$/,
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
      /^clash with (?:an opponent|defending player|target opponent)$/,
      /^venture into the dungeon$/,
      /^skip your next (?:turn|untap step|draw step|combat phase)$/,
    ],
    // Whoever or whatever a sentence is about, up to its verb. The words are told as they are, so it
    // does not matter which they are, but another thing that is done may not hide in them.
    NP = "(?!(?:put|return|create|destroy|exile|sacrifice|draw|tap|untap|search|choose|then|if|when|whenever|for|until|at|you may|you draw|you gain) )(?:(?! and (?!\\/|other |all |up |each |target |their |planeswalkers|creatures|permanents|lands|artifacts|players|you )| (?:gets?|gains?|deals?|draws?|enters?|becomes?|dies|loses?|has|have|put|return|create|destroy|exile|sacrifice)s? )[^,.;:«»])+?",
    FOR = "(?:this turn|this combat|until end of turn|until your next turn|until the end of your next turn|until (?:its|their) controllers?'?s? next turn|for the rest of the game|this game|during (?:that player's|their|its controller's|your) next turn|each combat this turn)",
    /* The same, of what can be about anybody: who may block whom, what is prevented or cannot be done,
     * who chooses, what is played from another place, and the turns there will be. */
    NO_TRACE = [
      `${NP} (?:can't|can) (?:block|be blocked|attack|attack or block|be regenerated|crew|be the target of|phase|untap)\\b[^,;«»]*? ${FOR}(?: (?:unless|except|by) [^,;«»]+)?`,
      `${NP} can (?:attack|block) ${FOR} as though (?:it|they|he|she) (?:didn't have defender|had (?:reach|flying|haste)|weren't tapped|were untapped)`,
      `${NP} can't be regenerated`,
      `regenerate ${NP}`,
      `(?:all creatures able to block ${NP}|${NP} able to block it) ${FOR} do so`,
      `${NP} (?:attacks?|blocks?|must be blocked)(?: ${NP})? ${FOR}(?: by ${NP})? if able`,
      `(?:goad|detain) ${NP}`,
      "(?:prevent|the next time|the next \\w+ damage|all damage that would be dealt|all combat damage that would be dealt) [^;«»]*(?:prevent that damage|this turn|this combat|instead)(?: by [^,;«»]+)?",
      `(?:this|that|the|combat )?\\s?damage ${FOR}? ?can't be prevented(?: ${FOR})?`,
      "excess damage is dealt to that (?:creature|permanent|planeswalker)'s controller instead",
      `${NP} (?:assigns? no combat damage|assigns combat damage equal to its toughness rather than its power) ${FOR}`,
      `${NP} loses? (?:all abilities|all other abilities|${GIVEN}|${GIVEN}(?:,| and| or) ${GIVEN}|${GIVEN}, ${GIVEN}, (?:and|or) ${GIVEN}|all landwalk abilities) ${FOR}`,
      `${NP} (?:doesn't|don't|won't) untap during [^,;«»]*untap steps?(?: [^,;«»]+)?`,
      "change the targets? of [^,;«»]+",
      "(?:you may )?choose new targets for (?:target [^,;«»]+|it|that spell|the cop(?:y|ies))",
      "change the text of [^,;«»]+",
      "(?:you )?take (?:an|two|three) extra turns? after this (?:one|turn)",
      `(?:target player|that player|target opponent|each opponent|${NP}) (?:takes? (?:an|two) extra turns? after this one|skips (?:their|all combat phases of their|the) next [^,;«»]+)`,
      "(?:you )?skip your next (?:\\w+ turns|turn|combat phase|untap step|draw step|main phase)",
      "there (?:is|are) an additional [^,;«»]+ after this (?:phase|one)",
      "after this (?:main |combat )?phase, there (?:is|are) (?:an additional|two additional) [^;«»]+",
      "you (?:win|lose) the game|(?:target player|target opponent|that player|each opponent) (?:loses|wins) the game",
      `(?:you may |until end of turn, you may |until the end of your next turn, you may )(?:play|cast) (?:target |the |a |an |that |it|them|up to |any number of |one |spells|lands|cards)[^,;«»]*?(?:${FOR}|from (?:your|a|that player's|an opponent's) (?:hand|graveyard)|without paying (?:its|their) mana costs?)(?: without paying (?:its|their) mana costs?)?`,
      "the next [^,;«»]*spell you cast this turn (?:costs \\{.+\\} less to cast|has [a-z ]+|can't be countered|can be cast [^,;«»]+)",
      `(?:${NP}) can't (?:cast|play|activate|gain life|search|draw|lose|win|be countered|be targeted|attack you)\\b[^,;«»]*? ${FOR}`,
      "(?:creature |instant and sorcery |noncreature )?spells you (?:cast|control) (?:this turn )?can't be countered(?: this turn)?",
      "(?:target opponent|that player|defending player|target player|each opponent|that opponent) (?:exiles|reveals|puts|looks|discards|skips|may draw|may scry|may search|scries|surveils|adds|gets|manifests|investigates|gains control of|shuffles) (?:(?:a|an|one|two|three|four|all|up to \\w+|the top|that many|\\w+) )?[^,;«»]*?(?:from (?:their|his or her) (?:hand|graveyard)|(?:their|of their) (?:hand|library)|\\{.+\\}|mana of any (?:one )?color|of target [^,;«»]+|cards?|this (?:artifact|enchantment|creature|land|permanent)|~|scry \\w+)",
      "(?:target opponent|that player|defending player|each opponent|that opponent|the player to your (?:right|left)|an opponent|an opponent chosen at random) gains control of (?:it|~|this [a-z]+|that [a-z]+|target [^,;«»]+)(?: until end of turn)?",
      "(?:target opponent|that player|target player|each opponent) gets an emblem with «\\d+»",
      "(?:target opponent|that player|target player|each opponent|defending player|its controller|its owner) (?:creates [^;]*tokens?[^,;]*|gets \\w+ rad counters?|gets rad counters equal to [^,;«»]+)",
      "exile the top (?:\\w+ )?cards? of (?:target (?:player|opponent)|that player|each player|each opponent|defending player)'s library(?: face down)?",
      "exchange (?:life totals with target (?:player|opponent)|control of [^,;«»]+)",
      "time travel(?: (?:twice|three times))?|(?:harness|flip) ~|clash with an opponent",
      "counter (?:up to one )?target [^;«»]*\\bability\\b[^;«»]*",
      "look at a card at random in [^,;«»]+'s hand",
      "each opponent mills cards equal to the number of cards in their hand",
      "(?:this spell|it|~|that spell) can't be countered(?:,| and)? (?:and )?the damage can't be prevented",
      "return [^,;«»]*target cards? from an opponent's graveyard to their hand",
      "you and that (?:player|opponent) each gain control of [^;«»]+",
      "copy target (?:activated or triggered|activated|triggered) ability you control from [^,;«»]+",
      "(?:that player|target opponent|its controller) investigates(?: for each [^,;«»]+)?",
      "if it's a creature, it can't be regenerated this turn, and if it would die this turn, exile it instead",
      "X can't be (?:0|greater than [^,;«»]+)",
      "lock or unlock a door of target Room you control|you choose an? [a-z, ]*card from that player's graveyard or hand and exile it",
      "choose any number of target opponents",
      "if the creature you control has trample, excess damage is dealt to that creature's controller instead",
      "(?:you may )?(?:reveal|put|choose) [^;«»]*?\\bcards?\\b[^;«»]* from outside the game[^;«»]*",
      "if the (?:\\{[^}]+\\})+ cost was paid, an opponent [^;«»]+",
      "each of th(?:e|o)se tokens fights a different one of those creatures",
      "each creature that convoked this spell [^,;«»]+",
      "at the beginning of each (?:combat|end step) this turn, [^;«»]+",
      "you may play (?:X|an|two|three) additional lands? this turn|lands you control enter tapped this turn",
      "at the beginning of the next end step, if any of those cards remain exiled, [^;«»]+",
      "if (?:that spell|those spells) would be put into your graveyard(?: this turn)?, exile (?:it|them) instead",
      "(?:until end of turn, )?(?:you don't lose unspent [a-z ]*mana as steps and phases end|your life total can't change)",
      "until end of combat, you don't lose this mana as steps (?:and phases )?end",
      "if it's the first end step of the turn, there is an additional end step after this step",
      "at the beginning of your next end step, [^;«»]+ for each of those cards that are still exiled",
      "for as long as that (?:land|creature|permanent) has an? \\S+ counter on it, [^;]+",
      "if a player is dealt damage this way, they can't gain life for the rest of the game",
      "move any number of counters from among creatures you control onto that creature",
      "each other player may (?:choose|put) [^;«»]+|destroy each permanent chosen this way|if a player does, creatures that player controls can't attack you [^;«»]+",
      "each other player sacrifices half the [^;«»]+",
      "goad each creature that had counters put on it this way|an opponent of your choice returns a card from their graveyard to their hand",
      "if it entered under your control, put an? \\S+ counter on (?:~|[A-Z]\\w+)",
      "that creature is an? [^,;«»]+ in addition to its other colors and types",
      "target player becomes the monarch|they gain decayed",
      "if an Equipment is put onto the battlefield this way, you may attach it to a creature you control",
      "when you put one or more Equipment onto the battlefield this way, you may attach one of them to [^,;«»]+",
      "if the token isn't a creature, it becomes [^,;«»]+ in addition to its other types",
      "if that creature is legendary, those tokens are attacking",
      "if that spell is a permanent spell, the copy gains haste and «\\d+»",
      "you can't cast (?:additional )?spells(?: [^,;«»]+)? this turn",
      "for as long as (?:it|that card) remains exiled, (?:you|its owner|that player) may (?:cast|play) it(?: (?:if|without) [^;«»]+)?",
      "(?:until end of turn|this turn), you may (?:play|cast) (?:one of )?(?:those|the exiled) cards(?: without paying their mana costs?)?",
      "if you cast a spell this way, (?:you may spend mana as though it were mana of any (?:color|type) to cast it|mana of any type can be spent to cast it|pay life equal to [^;«»]+)",
      "mana of any type can be spent to cast (?:a spell|spells) this way",
      "creatures that player controls can't attack [^;«»]+ until your next turn",
      "the exiled card's owner [^;«»]+",
      "add (?:one mana of any color|\\{[WUBRGC]\\} or \\{[WUBRGC]\\}) for each [^,;«»]+ this way",
      "add X mana in any combination of [^,;«»]+",
      "reveal any number of [^,;«»]*cards?(?: with [^,;«»]+)? (?:in|from) your hand",
      "(?:the|that) player puts that card onto the battlefield, then shuffles [^;«»]+",
      "end the turn|you control target (?:player|opponent) during that player's next turn",
      "(?:copy|counter) target (?:activated|triggered)(?: or triggered)? ability you (?:control|don't control)|counter target spell, activated ability, or triggered ability",
      "when you next cast an? [a-z ]*spell this turn, (?:copy (?:that spell|it)(?: [a-z ]+)?|that spell [^,;«»]+)",
      "if a card would be put into your graveyard from anywhere this turn, exile that card instead",
      "you gain life equal to the damage prevented this way|for each 1 damage prevented this way, [^,;«»]+",
      "(?:if it doesn't have suspend, )?it gains suspend",
      "(?:the|those) tokens? (?:is|are) goaded for the rest of the game",
      "(?:mana of any type can be spent|you may spend mana as though it were mana of any (?:color|type)) to cast (?:it|that spell|those spells|them)",
      "look at (?:the top (?:\\w+ )?cards? of (?:target (?:player|opponent)|that player|each player|each opponent|defending player)'s library|target face-down creature|target (?:player|opponent)'s hand(?: and choose [^,;«»]+)?|any face-down [^,;«»]+)",
      `(?:remove|untap) ${NP} from combat`,
      // What came back in the middle of an attack.
      "it's attacking",
      "choose two cards in your hand drawn this turn|for each of those cards, pay \\d+ life or put the card on top of your library",
      "put (?:up to )?one of (?:them|those cards) on top of your library and the rest on the bottom of your library in (?:a random|any) order",
      "if X is greater than or equal to the number of cards in your library, you win the game",
      "for each opponent who (?:doesn't|can't|does), [^;«»]+",
      "(?:until end of turn, )?you may (?:play|cast) (?:that card|those cards)",
      `${NP} becomes? (?:blocked|unblocked)`,
      "it becomes (?:day|night)|venture into [a-z ]+|planeswalk|(?:you may )?planeswalk",
      `you gain (?:hexproof|shroud|protection from [^,;«»]+) ${FOR}`,
      `${NP} (?:gets?|gains?|has|have) [^,;«»]+ (?:until your next turn|until the end of your next turn|for as long as [^,;«»]+)`,
      `until (?:your next turn|the end of your next turn), ${NP} (?:gets?|gains?|has|have|can't|loses?|doesn't|becomes?) [^;«»]+`,
      "spend this mana only [^;«»]+|this mana can't be spent [^;«»]+|you don't lose this mana [^;«»]+|you may spend [^,;«»]*mana as though it were mana of any (?:color|type)[^,;«»]*",
      "each player's maximum hand size [^,;«»]+|your maximum hand size [^,;«»]+",
      "counter target (?:activated|triggered)(?: or triggered)? ability(?: [^,;«»]+)?",
      "if (?:it|that creature|that permanent|that token|this creature) would leave the battlefield, exile it instead of putting it anywhere else",
      "if (?:a|that|the) (?:creature|permanent|spell|card|noncreature permanent)?(?: or planeswalker)?[^,;«»]* would (?:die|be put into [^,;«»]+ graveyard)(?: this turn)?, exile it instead",
      `(?:${NP}|until end of turn, ${NP}) gains? «\\d+»(?:(?:,| and) «\\d+»)*(?: ${FOR})?`,
      // What waits for something of the turn, and what the others choose of their own.
      "when(?:ever)? [^«»;]+? this (?:turn|combat), [^«»;]+",
      "(?:until your next turn|until end of turn|until the end of your next turn), when(?:ever)? [^«»;]+",
      "each (?:opponent|other player|player) (?:who [^,;«»]+ )?(?:sacrifices|exiles|chooses|discards|loses|reveals|blights|may|gains control of) [^;«»]+",
      `${NP} (?:gains?|has|have) [^,;«»]+ until end of turn`,
      `${NP} (?:becomes?|loses?) [^;«»]+ until end of turn(?:, except [^;«»]+)?`,
      "(?!.* if )(?:its|their|that \\w+'s) (?:controller|owner)s? (?:may )?(?:draws?|manifests?|gains?|gets?|loses?|discards?|sacrifices?|reveals?|exiles?|puts?|cloaks?|blights?|creates?|search(?:es)?|scry|scries|surveils?|investigates?|mills?|chooses?|shuffles?) [^;«»]+",
      "(?:any number of|two|up to (?:one|two)) target (?:players|opponents) (?:each )?[^;«»]+",
      "exile any number of target players' graveyards",
      "for each [^,;«»]+ (?:exiled|destroyed|sacrificed|put into a graveyard) this way, (?:its|that \\w+'s) (?:controller|owner) [^;«»]+",
      "those players [^;«»]+",
      "at the beginning of your next main phase, add [^;«»]+",
      "destroy all Equipment attached to (?:it|that creature|those creatures)",
      "each opponent mills half their library, rounded (?:up|down)",
      "(?:that player|they|you) may copy this spell and may choose (?:a new target|new targets) for (?:that|the) copy",
      "each creature deals [^,;«»]+ to its controller",
      "the flashback cost is equal to its mana cost",
      "(?:you may )?(?:play|cast) (?:that card|it|those cards|them) for as long as (?:it remains|they remain) exiled(?:,? and [^;«»]+)?",
      "you may play that card (?:for as long as you control (?:~|this [a-z]+)|until you exile another card with (?:~|this [a-z]+))",
      `${NP} can't (?:attack|block)\\b[^;«»]*? for as long as [^,;«»]+`,
      "for as long as [^,;«»]+, (?:it|that creature)(?:'s| is) [^,;«»]+",
      "each player other than its controller [^;«»]+",
      "only creatures can be enchanted this way|it has no abilities|choose 1, 2, or 3 at random|note the type of [^;«»]+",
      "remove up to (?:two|three|\\d+) counters from target [^,;«»]+",
      "each creature your opponents control gets [^,;«»]+ its controller [^,;«»]+",
      `(?:~|it) deals damage to each opponent equal to [^;«»]*\\bthat player\\b[^;«»]*|(?:~|it) deals \\d+ damage to each opponent who [^,;«»]+`,
      "gain control of that spell and you may choose new targets for it",
      "add [^,;«»]+ at the beginning of your next main phase",
      "if target player has fewer than nine poison counters, they get [^;«»]+|separate all permanents target player controls into two piles|choose left or right",
      "exchange (?:target opponent's|your) life total with [^,;«»]+|if you both own and control [^;«»]+, exile them, then meld them into [^;«»]+",
      "(?:until your next turn|until end of turn), (?:[a-z ]+ )?spells you cast cost [^,;«»]+ less to cast|until your next turn, you may cast [^,;«»]+ as though (?:it|they) had flash",
      `${NP} loses? [^,;«»]+ and can't have [^,;«»]+`,
      "choose a player with the most life or tied for most life|the next time target creature adapts this turn, [^;«»]+",
      `${NP} becomes? [^;«»]+ until your next turn|it's still an? [a-z]+`,
      "target opponent chooses an? [a-z ]+ they control and [^;«»]+|(?:gain control of all commanders|put all commanders from the command zone onto the battlefield under your control)",
      "copy target activated or triggered ability you control X times|this ability can't be copied and X can't be 0",
      "exile all cards from target player's library, then that player shuffles their hand into their library",
      "your opponents and creatures your opponents control with hexproof can be the targets of [^,;«»]+",
      "choose a counter on target permanent or player|give that permanent or player another counter of that kind",
      "until your next turn, if [^;«»]+ would [^;«»]+|(?:until end of turn, )?if one or more tokens would be created under your control, [^;«»]+ instead",
      "choose an exiled card an opponent owns with [^,;«»]+|you may copy the exiled card|when that creature dies, its owner loses the game",
      "you may play (?:it|that card) until you exile another card with (?:~|this [a-z]+)|for each planeswalker you control, you may activate one of its loyalty abilities [^,;«»]+",
      "return that card to the battlefield under its owner's control at the beginning of that player's next end step",
      "choose up to one target artifact, up to one target creature, and up to one target land|(?:untap the chosen permanents you control|tap the chosen permanents you don't control)",
      "for each opponent, exile up to one target [^,;«»]+ from that player's graveyard and put [^,;«»]+ on it|put an? [^,;«»]+ card from their graveyard onto the battlefield[^,;«»]* under your control",
      "until your next turn, your life total can't change and you gain protection from everything",
      "the «\\d+» doesn't apply to permanents you control this turn",
      "if the creature the opponent controls is dealt excess damage this way, add that much \\{[WUBRGC]\\}",
      "(?:during any turn you [^,;«»]+|until end of combat on your next turn|for as long as (?:it|that card) remains exiled), you may play (?:that card|it)(?: if you [^,;«»]+)?",
    ].map((how) => new RegExp(`^(?:${how})$`));
  /* What the person may play from where it lies: "You may play that card this turn" leaves the card
   * marked until then (`allow`), and with no time to it ("You may cast that card without paying its
   * mana cost") it is now or never (`cast`), from wherever it is. */
  function playOf(said, about) {
    const then = /^(.+?),? (?:and then|then) ((?:until [^,]+, )?you may (?:play|cast) .+)$/.exec(said),
      first = then && !/^(?:if|when|until|you may) /.test(said) && !/ may /.test(then[1]) && listOf(then[1], about);
    if (first) {
      const next = playOf(then[2], { ...about, prior: [...about.prior, ...first] });
      return next && [...first, ...next];
    }
    // One of them, before what may be done with it.
    if (/^(?:then )?choose one of (?:them|those cards)$/.test(said)) {
      const among = exiledBy("those cards", about);
      return /^exile(?:It)?$/.test(about.prior[among?.same]?.do) ? [{ do: "point", on: { choose: {}, side: "any", zone: "among", among, n: 1 } }] : null;
    }
    // Who it is of, which the table knows of each one.
    const [, which, does, theirs] = /^(?:for each of (those cards), |for as long as (?:that card|it) remains exiled, )its owner may (play|cast) it( until the end of their next turn| for as long as it remains exiled)?$/.exec(said) || [];
    if (does) {
      const on = exiledBy(which || "that card", about);
      return on && [{ do: "allow", on, owner: true, ...(/until/.test(theirs || "") && { till: "nextEnd" }), ...(does === "cast" && { cast: true }), says: capital(said) + "." }];
    }
    // "If it's an instant or sorcery card, you may cast it", and the same the other way around.
    const [, until = "", type, rest] = new RegExp(`^((?:${WHEN}), )?if (?:it|that card|the exiled card)(?:'s| is) an? (.+?) card, (you may .+)$`).exec(said) || [],
      [, whole, late] = (!type && /^(.*you may (?:play|cast) .+) if it's an? (.+?) (?:spell|card)$/.exec(said)) || [];
    if (type || late) {
      const kind = cardsOf((type || late) + " card", about),
        [one, more] = (kind && playOf(whole || until + rest, about)) || [];
      if (!one || more || one.on.all || (one.on.choose && (one.on.zone !== "among" || one.on.choose.types || one.on.choose.mv))) return null;
      const told = { says: capital((about.turn ? "until end of turn, " : "") + quotedIn(said, about)) + "." };
      if (one.do === "cast") return [{ ...one, on: { ...one.on, choose: kind }, ...told }];
      return one.on.target ? null : [{ ...one, on: { all: kind, side: "any", zone: "among", among: one.on }, ...told }];
    }
    let found = new RegExp(`^(?:(${WHEN}), )?you may (play|cast) (.+)$`).exec(said.replace(ANY_MANA, ""));
    if (!found) return null;
    let [, when = about.turn ? "until end of turn" : "", verb, what] = found;
    const cut = (how) => (found = how.exec(what)) && ((what = what.replace(how, "")), true);
    let free = false,
      size = null,
      only = null; // what the table does not know of it
    for (let again = true; again; ) {
      again = false;
      if (!free && cut(/ without paying (?:its|their) mana costs?(?= if |$)/)) free = again = true;
      if (!size && cut(/ if (?:(?:its|the spell's|that spell's|that card's) mana value is|it's a spell with mana value) (?:(\d+) or less|(less than or equal to|less than) (.+))$/)) {
        const n = found[1] ? Number(found[1]) : measureOf(found[3], about);
        if (!n || n.says) return null;
        size = { most: typeof n === "number" ? n : found[2] === "less than" ? { ...n, plus: (n.plus || 0) - 1 } : n };
        again = true;
      }
      if (!when && cut(new RegExp(` (${WHEN})$`))) ((when = found[1]), (again = true));
    }
    if (!when && verb === "cast" && cut(/ if ((?:it's a spell with|its mana value is|(?:that|the) spell's mana value is) [^.]+)$/)) {
      only = found[1];
      if (!free) free = cut(/ without paying (?:its|their) mana costs?$/);
    }
    const till = TILL[when] ?? false,
      [, held] = /^for as long as (?:you control (.+)|(.+) remains on the battlefield)$/.exec(when)?.filter((one, i) => !i || one) || [];
    if (held && !(about.itself(held) || (about.own && held === "it"))) return null;
    const lasting = { ...(till && { till }), ...(held && { by: "self" }) },
      how = { ...(verb === "cast" && { cast: true }), ...(free && { free: true }) },
      // Nobody casts a land.
      kindOf = (kind) => ({ ...kind, ...(verb === "cast" && !kind.types && { without: [...new Set([...(kind.without || []), "Land"])] }), ...(size && { mv: size }) }),
      says = { says: capital((about.turn ? "until end of turn, " : "") + quotedIn(said, about)) + "." };
    if (size && when) return null;
    const some = someOf(what, verb, about);
    if (some) {
      const { on, n, kind, all, side = "any" } = some;
      if (kind.mv && size) return null;
      // The ones of the others are sent away by hand, and that is where the person reads of playing them.
      const others = on.same != null && about.prior.slice(on.same).find((each) => each.do === "hand" && /^Exile the top [^.]+ other player's library\.$/.test(each.says));
      if (others) others.says += " " + says.says;
      if (when && all && !Object.keys(kind).length) return [{ do: "allow", on, ...lasting, ...(n && { most: n }), ...how, ...says }];
      const among = { side, zone: "among", among: on };
      if (only) kind.loose = [only];
      if (when) return [{ do: "allow", on: { all: kindOf(kind), ...among }, ...lasting, ...(n && { most: n }), ...how, ...says }];
      return [{ do: "cast", on: { choose: kindOf(kind), ...among, n: n || 99, ...((n !== 1 || !all) && { upTo: true }) }, ...how, may: true, ...says }];
    }
    // What is pointed at in a graveyard, or what is in the hand.
    if (/^(?:up to (?:one|two|three) )?target /.test(what)) {
      const on = aimOf(what, about);
      if (!on?.target || on.zone !== "graveyard" || (verb === "cast" && !on.target.types && !on.target.without)) return null;
      const aim = { ...on, ...(size && { target: { ...on.target, mv: size } }) };
      return when ? [{ do: "allow", on: aim, ...lasting, ...how, ...says }] : [{ do: "cast", on: aim, ...how, ...(!on.upTo && { may: true, ...says }) }];
    }
    // The whole graveyard for the turn, or one card of it.
    const [, one, theirs0] = (when && !held && / from your graveyard$/.test(what) && /^(?:an? (.+ spell)|(lands and cast spells|cards)) from your graveyard$/.exec(what)) || [],
      sort0 = one && verb === "cast" ? cardsOf(one, about) : theirs0 && verb === "play" && {};
    if (sort0) return [{ do: "allow", on: { all: kindOf(sort0), side: "mine", zone: "graveyard" }, ...lasting, ...(one && { most: 1 }), ...how, ...says }];
    const [, mine, of, zone, tail = ""] = (!when && !size && verb === "cast" && /^an? (.+) from (your|a|an opponent's) (hand|graveyard)( with mana value .+)?$/.exec(what)) || [],
      thing = mine && (zone === "graveyard" || (free && of === "your")) && cardsOf(mine + tail, about);
    return thing ? [{ do: "cast", on: { choose: kindOf(thing), side: { your: "mine", a: "any" }[of] || "theirs", zone, n: 1 }, ...how, may: true, ...says }] : null;
  }
  // "Instant or sorcery spell with mana value 3 or less", as a kind of card.
  function cardsOf(words, about) {
    const plain = words.replace(/ and\/or /g, " or ").replace(/^(?:((?:[A-Za-z',-]+ )*?))(?:spells?|cards?)(?= with |$)/, "$1card"),
      thing = /(?:^| )card(?: with |$)/.test(plain) && (thingOf(plain, about.x) || seen(plain, about));
    return thing && !thing.side && !thing.zone && !thing.other ? thing.kind : null;
  }
  // Which of the cards of before: { on, n, kind, all }, where `all` is for the ones with no other word.
  function someOf(what, verb, about) {
    const THOSE = "(?:it|them|that card|those cards|the card|the exiled cards?|that exiled card|those exiled cards|(?:the )?cards exiled this way)",
      [, one] = new RegExp(`^(${THOSE})$`).exec(what) || [],
      [, few, those] = new RegExp(`^(one|up to two|two) of (${THOSE})$`).exec(what) || [],
      [, much, words = "", from] = new RegExp(`^(?:(an?|one|up to (?:one|two|three)|any number of) )?(.+?) from among (${THOSE}|those nonland cards|the nonland cards exiled this way|cards revealed this way)$`).exec(what) || [];
    const ref = one || those || from;
    // What this card sent there, whenever it was.
    const [, much1, words1 = "", from1, own, by] = (!ref && /^(?:(an?|any number of) )?(?:(.+?) from among )?((?:the )?cards?)( you own)? exiled with (.+)$/.exec(what)) || [];
    if (by) {
      const kind = about.itself(by) && (/^(?:|cards|spells|lands and cast spells)$/.test(words1) ? {} : verb === "cast" && cardsOf(words1, about));
      if (!kind || (from1 === "card" && words1)) return null;
      return { on: { linked: true }, kind, ...(own && { side: "mine" }), all: !own && !Object.keys(kind).length, ...(/^an?$/.test(much1 || "") && { n: 1 }) };
    }
    if (!ref) return null;
    const on = exiledBy(ref.replace("nonland ", ""), about);
    if (!on) return null;
    if (one) return { on, kind: {}, all: true };
    if (few) return { on, kind: {}, all: true, n: /two$/.test(few) ? 2 : 1 };
    const kind = /^(?:lands and cast spells|spells|cards)$/.test(words) ? {} : cardsOf(words, about);
    if (!kind || (verb === "play" && !/^(?:lands and cast spells|cards?)$/.test(words)) || (!much && !/s\b/.test(words))) return null;
    return { on, kind, all: !Object.keys(kind).length && !/^up to/.test(much || ""), ...(much && much !== "any number of" && { n: /two$/.test(much) ? 2 : /three$/.test(much) ? 3 : 1 }) };
  }
  // The cards that were sent away, shown or chosen before.
  function exiledBy(words, about) {
    const { prior } = about,
      plain = words.replace(/^that exiled card$|^the card$/, "that card").replace(/^those exiled cards$|^(?:the )?cards (?:exiled|revealed) this way$/, "those cards"),
      on = aimOf(plain, about, { off: true });
    // One of two before it, and nobody knows from here which.
    if (on?.same > 0 && prior[on.same].hang != null && prior[on.same - 1].not && prior[on.same - 1].hang === prior[on.same].hang) return null;
    if (on && on !== "self" && on !== "host") return on;
    // "Exile the top card of each player's library. ... those cards", of which one is of the person.
    const i = prior.findLastIndex((each) => !ASIDE.test(each.do) && each.do !== "hand");
    return /^(?:them|those cards|the exiled cards)$/.test(plain) && i >= 0 && prior[i].do === "exile" && prior.some((each, at) => at > i && each.do === "hand" && /^Exile the top /.test(each.says)) ? { same: i } : null;
  }
  /* A copy of a card that is cast is not one the table can make: what it is of is in its place, and the
   * rest is told, with whatever else is said of it. */
  function copied(said, about) {
    const last = about.prior.at(-1),
      isCopy = /^Copy |^For each card exiled this way, copy /.test((last?.do === "hand" && last.says) || "");
    if (isCopy && /^(?:you may cast (?:(?:the|any number of the) cop(?:y|ies)|the spell)\b|if you do, )/.test(said)) {
      last.says += " " + capital(quotedIn(said, about)) + ".";
      return [];
    }
    if (!about.prior.some((each) => /^(?:exile|exileIt|until|point)$/.test(each.do) || (each.do === "dig" && each.to === "exile"))) return null;
    return /^(?:for each card exiled this way, |then )?copy (?:it|that card|those cards|the exiled cards?|each card exiled with .+)(?: (?:twice|three times))?(?:,? (?:then |and )?you may cast the cop(?:y|ies)(?: without paying (?:its|their) mana costs?)?)?$/.test(said)
      ? [{ do: "hand", says: capital(quotedIn(said.replace(/^then /, ""), about)) + "." }]
      : null;
  }
  // What is said of the ones that were just played or not: "Put the rest on the bottom of your library."
  function afterPlay(said, about) {
    const at = about.prior.length - 1,
      last = about.prior[at];
    if (!/^(?:cast|allow)$/.test(last?.do)) return null;
    if (ANY_MANA.test(said)) return [];
    const told = { do: "hand", says: capital(quotedIn(said, about)) + "." };
    if (last.do === "allow" && /^if a card would be put into your graveyard from anywhere this turn, exile that card instead$/.test(said)) {
      last.ends = "exile";
      return [told];
    }
    if (last.do === "allow" && last.most === 1 && /^if you do, it enters with [^.]+$/.test(said)) return [told];
    // "If you don't cast it, draw a card": the card itself is in the next lines.
    const [, other] = (last.do === "cast" && /^if you (?:don't|didn't)(?: cast (?:it|that card|the card|a spell)(?: this way)?)?, (.+)$/.exec(said)) || [],
      [, low1] = /^put (?:it|that card) (into your hand|on the bottom of your library)$/.exec(other || "") || [];
    if (low1 && last.on.among) return [{ do: "send", to: /hand$/.test(low1) ? "hand" : "bottom", on: { all: {}, side: "any", zone: "among", among: last.on.among, apart: at } }];
    if (other) return hung(listOf(other, about), at, true);
    const [, kept, low] = /^if (?:that spell|(?:a|an instant or sorcery) spell cast this way|a spell cast from your graveyard this way|those spells|it) would be put into (?:your|a|their|its owner's) graveyards?, (?:(exile (?:it|them))|put it on the (bottom) of its owner's library) instead$/.exec(said) || [];
    if (kept || low) {
      last.ends = kept ? "exile" : "bottom";
      return [];
    }
    const from = last.do === "cast" && (last.on.among || null),
      [, , place] = (from && new RegExp(`^(?:then )?put (the rest|(?:all |the )?(?:exiled |revealed )?cards (?:(?:that weren't|not) cast this way|exiled this way that weren't cast|revealed this way that weren't cast)|the rest of the exiled cards|(?:it|that card|the exiled card)(?= .+ if (?:you don't cast it|it wasn't cast)(?: this way)?$)) (on the bottom of your library(?: in (?:a random|any) order)?|into your (?:hand|graveyard))(?: if .+)?$`).exec(said)) || [];
    if (!place) return null;
    return [{ do: "send", to: /hand$/.test(place) ? "hand" : /graveyard$/.test(place) ? "graveyard" : "bottom", on: { all: {}, side: "any", zone: "among", among: from, apart: at }, ...(/random/.test(place) && { mixed: true }) }];
  }
  const plural = (what) => what.replace(/^([^ ]+(?:(?:, |,? or | )[^ ]+)*?)$/, (all) => all.replace(/\b(creature|artifact|enchantment|land|planeswalker|permanent|card|spell)\b(?!.*\b(?:creature|artifact|enchantment|land|planeswalker|permanent|card|spell)\b)/, "$1s"));
  const quotedIn = (said, { quotes = [] }) => said.replace(/«(\d+)»/g, (_, i) => `"${quotes[i]}"`),
    byHand = (said, about) => [...BY_HAND, ...NO_TRACE].some((how) => how.test(said)) && [{ do: "hand", says: capital(quotedIn((about.turn ? "until end of turn, " : "") + said, about)) + "." }];

  // Whether a condition holds is read by answers.js, which comes after this file and says how.
  const conditionOf = (said, about) => answersNow()?.conditionOf(said, about) || null;
  /* What a sentence asks for before it does anything: a condition of conditions.js, or whether
   * the cards of something before are of a kind: { fits: KIND, on, least? }. */
  function askedIn(said, about) {
    // "Put a counter on it. Then if it has three or more counters on it" is still of the card.
    const own = about.own && !about.gone && (!about.prior.length || backTo("it", about) === "self"),
      known = conditionOf(said, { itself: (words) => !about.gone && !about.spell && about.itself(words), own });
    if (known) return known;
    // "If excess damage was dealt this way"
    if (/^excess damage was dealt(?: to (?:that|an?|the) [a-z]+)? this way$/.test(said)) {
      const n = measureOf("excess damage", about);
      return n && { much: n, least: 1 };
    }
    let found = about.x && /^X is (\d+) or (more|greater|less)$/.exec(said);
    if (found) return { much: about.x, [found[2] === "less" ? "most" : "least"]: Number(found[1]) };
    found = /^(an?|one or more|two or more|three or more) (.+?) (?:is|was|were|are) (milled|discarded|exiled|sacrificed|destroyed|revealed|put into your graveyard|put into a graveyard) this way$/.exec(said);
    if (found) {
      const i = wayOf(found[3], about),
        thing = i >= 0 && thingOf(found[2], about.x);
      if (!thing || thing.side || thing.zone || thing.other) return null;
      return { fits: thing.kind, on: { same: i }, ...(/^(?:two|three)/.test(found[1]) && { least: countOf(found[1].split(" ")[0]) }) };
    }
    // "If you return four or more nontoken permanents you control this way"
    found = new RegExp(`^you (?:return|returned|sacrifice|sacrificed|destroyed) ${MANY} or more (.+?) you control this way$`).exec(said);
    if (found) {
      const i = about.prior.length - 1,
        thing = /^(?:bounce|sacrifice|destroy)$/.test(about.prior[i]?.do) && thingOf(found[2], null, true);
      return thing && !thing.side && !thing.zone && !thing.other ? { much: { made: i, mine: true, kind: thing.kind }, least: countOf(found[1]) } : null;
    }
    // "If you put a Cave onto the battlefield this way, you gain 4 life"
    found = /^you put an? (.+?)(?: card)? (onto the battlefield|into your hand) this way$/.exec(said);
    if (found) {
      const i = about.prior.length - 1,
        thing = about.prior[i]?.do === (/hand/.test(found[2]) ? "recall" : "raise") && about.prior[i].hang == null && thingOf(found[1], about.x);
      return thing && !thing.side && !thing.zone && !thing.other ? { fits: thing.kind, on: { same: i } } : null;
    }
    found = /^you (win|won|lose|lost) the flip$/.exec(said);
    if (found) {
      const i = about.prior.findLastIndex((each) => each.do === "roll" && each.sides === 2);
      return i >= 0 ? { rolled: /^w/.test(found[1]) ? 1 : 2, on: { same: i } } : null;
    }
    found = /^the result is (\d+)(?: to (\d+)| (or more)| (or less))?$/.exec(said);
    if (found) {
      const i = about.prior.findLastIndex((each) => each.do === "roll");
      return i >= 0 ? { rolled: found[4] ? [-99, Number(found[1])] : found[3] ? [Number(found[1])] : [Number(found[1]), Number(found[2] || found[1])], on: { same: i } } : null;
    }
    found = /^(it|(?:that|the (?:sacrificed|discarded|exiled|milled|revealed|destroyed)) (?:card|creature|permanent|artifact|land|token))(?:'s| is| was)(n't| not)? (?:an? )?(.+)$/.exec(said);
    const sized = !found && /^(it|that (?:creature|permanent)|the (?:sacrificed|exiled|destroyed) creature) (?:has|had) (.+)$/.exec(said);
    if (sized) found = [, sized[1], null, "permanent with " + sized[2]];
    if (!found) return null;
    let on = whomOf(found[1] === "the revealed card" ? "it" : found[1], about);
    // "Whenever a land enters, tap target creature. If that land is an Island": not the creature.
    const [, sort] = /^that (creature|artifact|land)$/.exec(found[1]) || [],
      aimed = sort && about.prior[on?.same]?.on?.target?.types;
    if (aimed && about.came && !aimed.some((kinds) => kinds.includes(capital(sort)))) on = { came: "card" };
    // "If that land was nonbasic": one word that says how it is.
    const plain = /^(?:nonbasic|legendary|nonlegendary|snow|colorless|multicolored|white|blue|black|red|green)$/.test(found[3]) ? found[3] + " permanent" : found[3],
      thing = on && thingOf(/ permanent card\b|^permanent card\b/.test(plain) ? plain : plain.replace(/ card(?= with |$)/, ""), about.x);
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
  const PLACED = new Set(["same", "hang", "made", "pick", "apart", "since"]);
  const when = (items, asked) => items && !items.some((each) => each.if) && items.map((each) => ({ ...each, if: asked }));
  /* A condition that this table has no way to check, though the person has: how something was paid
   * for, what an opponent did, what was cast in another turn. It is asked with the words of the
   * card, as { do: "ask", may, says }, and the rest hangs from the answer.
   *
   * What would be is not a condition but something that takes the place of another, and what is
   * said of "it" after naming one more thing may be of that one. */
  const NO_FACT = /\b(?:would|able|instead|if|X)\b|(?:(?:^|~ |it |it's )(?:is |was )?|card (?:is |was ))(?:in|on|exiled|suspended)(?: your (?:graveyard|hand)| the (?:battlefield|stack)|$)|^(?:you|they|the player|that player|a player|no one|it) (?:do|does|don't|doesn't|can|can't)$|^(?:you|they) (?:do|don't|can't|pay|choose|put|didn't put|discard|sacrifice|reveal|exile|return|search) |\bkicked\b/,
    NAMES_ONE = /\b(?:an?|another|one or more|(?:two|three)(?! or (?!more cards exiled))|target|the (?:sacrificed|discarded|exiled|milled|chosen)|enchanted|equipped) (?!half\b)[A-Za-z]/,
    BACK = /\b(?:it|its|it's|they|them|their|they're|that (?!much|many)[a-z]+(?:'s)?|those)\b/,
    BACK_HERE = /^(?:it|its|it's|that|this|they|their|he|she|~|you|your|no|there|tribute)\b/;
  // How something was paid for is one of these too, in the middle of a text.
  const isPaidFor = (asked) => JSON.stringify(asked).includes('"kicked"');
  function isFact(said, rest, about) {
    const { prior } = about,
      known = askedIn(said, about);
    if (known && isPaidFor(known)) return true;
    // After a comma that is not of a list ("a Bird, Frog, or Rat") something else has begun.
    if (/, (?!(?:(?:or|and) )?(?:an? )?(?:[A-Z]|non))/.test(said)) return false;
    if (NO_FACT.test(said) || !/^[a-z~{]/.test(said) || (/\bthis way\b/.test(said) && !prior.length)) return false;
    // "It" may be what the condition speaks of, and not the one before.
    return !BACK.test(rest.replace(/«[^»]*»/g, "").replace(about.came === "spell" ? /\bthat spell\b/g : /«»/g, "")) || (BACK_HERE.test(said) && !NAMES_ONE.test(said.replace(/ (?:to|from|under|on|by|in|with|than) .+$/, "").replace(/^(?:it|that \w+|~|this \w+)(?:'s| is| was| has| had| isn't| wasn't)(?: not)? (?:an?|another|one or more) /, "")));
  }
  const saidOf = (text, { name, quotes }) => capital(text.replace(/«(\d+)»/g, (_, i) => `"${quotes?.[i]}"`).split("~").join(name || "~")) + ".",
    question = (text, about) => ({ do: "ask", may: true, says: saidOf(text, about) }),
    // What it does when the answer is yes, after the question.
    asking = (whole, rest, about) => {
      const ask = question(whole, about),
        at = about.prior.length,
        items = sentenceOf(rest, { ...about, prior: [...about.prior, ask] });
      // Nothing here changes with the answer, and it is all told.
      if (items?.length && items.every((each) => each.do === "hand")) return [{ do: "hand", says: ask.says }];
      return items && !items.instead && items[0].do !== "ask" ? [ask, ...hung(items, at)] : null;
    };
  const hung = (items, at, not) => items && items.map((each) => (each.hang != null ? each : { ...each, hang: at, ...(not && { not: true }) }));
  /* One sentence, with what comes before it in `prior` and `last`, the places of what the
   * sentence before did. It may ask for something first, or be the price's other half. */
  const sentenceOf = (said, about, last = null) => playOf(said, about) || apartOf(said, about) || knownOf(said, about, last) || toldOnly(said, about, last);
  // "Draw two cards, then discard a card unless you attacked this turn": it is only said of the last.
  function apartOf(said, about) {
    const [, before, after] = (!/^if /.test(said) && /^(.+), then (.+ (?:if (?!able)|unless ).+)$/.exec(said)) || [];
    if (!before || / (?:if|unless) /.test(before)) return null;
    const first = listOf(before, about),
      rest = first && sentenceOf(after, { ...about, prior: [...about.prior, ...first] });
    return rest && !rest.instead ? [...first, ...rest] : null;
  }
  function knownOf(said, about, last) {
    const at = about.prior.length;
    said = said.replace(/^when ((?:an?|one or more) [^,]+? (?:is|are|was|were) (?:milled|discarded|exiled|sacrificed|destroyed|put into your graveyard) this way), /, "if $1, ");
    // "When you discard a card this way, ...", which is what was just done.
    const [, way, which, next] = /^(?:if|when) you (discard|sacrifice|exile|mill)e?d? an? ([^,]+?) this way, (.+)$/.exec(said) || [];
    if (way) {
      const i = wayOf({ discard: "discarded", sacrifice: "sacrificed", exile: "exiled", mill: "milled" }[way], about),
        thing = i >= 0 && thingOf(which, about.x),
        rest = thing && !thing.side && !thing.zone && !thing.other && sentenceOf(next, about);
      if (rest && !rest.instead) return /^(?:card|creature|permanent)$/.test(which) ? hung(rest, i) : when(rest, { fits: thing.kind, on: { same: i } });
    }
    // The library is always searched, when nobody asks whether it is.
    const [, found0] = /^when you search your library this way, (.+)$/.exec(said) || [];
    if (found0) return about.prior.some((each) => each.do === "search" && each.may == null && each.hang == null && !each.if && !each.who) ? sentenceOf(found0, about) : null;
    let found = /^(?:if|when) you do, (.+)$/.exec(said);
    // "Draw a card, then you may discard a card. If you do" is about what one may.
    if (last?.may != null && (found || /^if you don't, /.test(said))) last = { from: last.may };
    if (found) {
      if (!last) return null;
      const [first, ...others] = about.prior.slice(last.from),
        isAsked = first?.hang != null && about.prior[first.hang]?.do === "ask" && !first.not;
      // Of several things that were done, nobody knows here if all of them were.
      if (!first || (first.hang != null && !isAsked) || /^(?:hand|ask)$/.test(first.do) || !others.every((each) => each.hang === last.from && each.joint)) return null;
      // What was left for later is only done by then, and what hangs from it waits with it.
      if (first.do === "later") {
        const inner = [...about.prior.slice(0, last.from), ...first.does],
          rest = !others.length && first.does.length === 1 && !/^(?:hand|ask)$/.test(first.does[0].do) && hung(sentenceOf(found[1], { ...about, prior: inner, waits: true }), last.from);
        return rest && !rest.some((each) => each.on?.target || each.who?.target) ? { instead: [{ ...first, does: [...first.does, ...rest] }] } : null;
      }
      return hung(sentenceOf(found[1], about), last.from);
    }
    // "Each player sacrifices a creature. If you sacrificed a creature this way, ...": only of the person.
    found = /^if you sacrificed an? (?:creature|permanent) this way, (.+)$/.exec(said);
    if (found && last && about.prior[last.from]?.do === "sacrifice" && last.from === at - 1 && !about.prior[last.from].hang) {
      const isOther = / another (?=(?:permanent|creature) card )/.test(found[1]),
        list = sentenceOf(found[1].replace(/ another (?=(?:permanent|creature) card )/, " a "), about);
      if (!list || list.instead || (isOther && !list[0].on?.choose)) return null;
      return hung(isOther ? [{ ...list[0], on: { ...list[0].on, choose: { ...list[0].on.choose, loose: ["other than the one you sacrificed"] } } }, ...list.slice(1)] : list, last.from);
    }
    // Whether the card that was looked at was taken.
    found = /^(?:if|when) you (don't |didn't )?put (?:it|(?:the|a|an?) (?:[a-z]+ )?card) (into your hand|onto the battlefield)(?: this way)?, (.+)$/.exec(said);
    if (found) {
      const taken = last && about.prior[last.from],
        [, not, to, then] = found;
      if (taken?.do !== "dig" || taken.to !== (/hand/.test(to) ? "hand" : "battlefield") || last.from !== at - 1) return null;
      const [, may, away] = /^(you may )?put it (into your hand|into your graveyard|on the bottom of your library)$/.exec(then) || [];
      if (!not) return away || BACK.test(then) ? null : hung(sentenceOf(then, about), last.from);
      if (!away) return / (?:it|that card)\b/.test(then) ? null : hung(sentenceOf(then, about), last.from, true);
      if (taken.n !== 1 || taken.rest !== "top") return null;
      // Leaving it there or not is what one does when looking at one card.
      if (may) return /hand/.test(away) ? null : [{ do: "look", how: /graveyard/.test(away) ? "surveil" : "scry", n: 1, hang: last.from, not: true }];
      return { instead: [{ ...taken, ...restOf(away) }] };
    }
    found = /^(if you don't|if you can't|otherwise), (.+)$/.exec(said);
    if (found) {
      const from = last && root(about.prior, last.from),
        first = last && about.prior[from];
      // "If ..., you win the game. Otherwise, ..." had nothing to ask for until now.
      if (found[1] === "otherwise" && first?.do === "hand" && !first.if && first.hang == null && /^If /.test(first.says)) {
        const rest = sentenceOf(found[2], about);
        if (!rest || rest.instead) return null;
        Object.assign(first, { do: "ask", may: true });
        return hung(rest, from, true);
      }
      if (!first || (first.do === "ask" && found[1] !== "otherwise")) return null;
      // One counter that was not there to be taken.
      if (first.do === "count" && first.n < 0 && first.on === "self" && found[1] === "if you can't" && !first.if) return hung(sentenceOf(found[2], about), from, true);
      // After two of them in a row, of which one is the other way?
      const of = first.if?.on && JSON.stringify(first.if.on);
      if (of && about.prior.slice(0, from).some((each) => each.if?.on && JSON.stringify(each.if.on) === of && JSON.stringify(each.if) !== JSON.stringify(first.if))) return null;
      const rest = sentenceOf(found[2], about);
      // "Otherwise" is also when the person did not want to, but not when it was of somebody else to want.
      if (first.if) return found[1] !== "otherwise" ? null : first.may && !first.who ? hung(rest, from, true) : when(rest, { not: first.if });
      return first.may || isPrice(first) ? hung(rest, from, true) : null;
    }
    if (/^if /.test(said))
      for (const { index } of said.matchAll(/, /g)) {
        const asked = askedIn(said.slice(3, index), about);
        if (!asked || isPaidFor(asked)) continue;
        // "If it has three or more bore counters on it, remove those counters and transform it."
        const those = typeof asked.counters === "string" && `remove all ${asked.counters} counters from ~`;
        // "If this enchantment has three or more counters on it, transform it" is not the token made before.
        const [, subject, place] = /^if (.+?) (?:has|have) |\b(?:counters? on|exiled with) (.+)$/.exec(said.slice(0, index)) || [],
          isMine = !about.gone && !about.spell && [subject, place].some((words) => words && words !== "it" && about.itself(words)),
          then = isMine ? said.slice(index + 2).replace(/^((?:you may )?(?:transform|convert|flip|sacrifice|exile|return|tap|untap)) it\b/, "$1 ~") : said.slice(index + 2);
        const rest = then.replace(/^(you may )?remove (?:those counters|all of them|them all)(?: from it)?(?=,| and |$)/, (all, may = "") => (those ? may + those : all)).replace(/^also (?=create |draw |destroy |put |return |exile |you |it |~ )/, ""),
          [, instead] = /^instead (.+)$|^(.+?) instead$/.exec(rest)?.filter(Boolean) || [];
        return instead ? insteadOf(instead, asked, about, last, rest.startsWith("instead ")) : when(sentenceOf(rest, about, last), asked);
      }
    const [, one, two] = /^(.+? if it's an? [a-z]+) and ((?:an?|one|two) .+? if it's an? [a-z]+)$/.exec(said) || [];
    if (one) {
      const first = knownOf(one, about, last),
        [verb] = one.split(" "),
        rest = first && !first.instead && knownOf(`${verb} ${two}`, { ...about, prior: [...about.prior, ...first] }, null);
      return rest && !rest.instead ? [...first, ...rest] : null;
    }
    found = /^(.+?)( instead)? if (?!able)(.+)$/.exec(said);
    const asked = found && askedIn(found[3], about);
    if (asked && !isPaidFor(asked) && !found[2]) {
      const list = sentenceOf(found[1], about),
        whose = list?.[0]?.on,
        named = whose === "host" ? whose : whose?.same != null && { same: whose.same };
      // "Put a counter on the creature you control if it has power 4 or greater": it is that one.
      return tailed(when(list, asked.fits && /^it\b/.test(found[3]) && named ? { ...asked, on: named } : asked));
    }
    if (asked && !isPaidFor(asked)) return insteadOf(found[1], asked, about, last);
    found = /^(.+?) unless (.+)$/.exec(said);
    const kept = found && askedIn(found[2], about);
    if (kept && !isPaidFor(kept)) return when(sentenceOf(found[1], about), { not: kept });
    found = /^(.+?) unless you (.+)$/.exec(said);
    // Each of them is paid for by itself.
    if (found && !/^for each /.test(found[1])) {
      const [price, more] = listOf(found[2], about) || [];
      // A counter of the card itself, which is not taken where there is none.
      const isTaken = price?.do === "count" && price.n === -1 && price.on === "self";
      if (!price || more || price.may || price.who || !(price.do === "pay" || price.do === "mill" || isTaken || isPrice(price)) || isPlayer(price.on)) return null;
      const rest = listOf(found[1], about);
      return rest && [{ ...price, may: true, says: capital(found[2]) + "." }, ...hung(shifted(rest, at, 1), at, true)];
    }
    // What a player does instead is asked, and only told when that cannot be.
    const told = () => toldLast(said, about) || byHand(said, about);
    return laterOf(said, about) || listOf(said, about) || (/ unless they /.test(said) && toldOnly(said, about, last)) || sharedOf(said, about) || told();
  }
  /* "Each player may put a creature card from their hand onto the battlefield": the person does
   * theirs, and the others are told. What is counted after it is of everybody (`shared`). */
  const THEY_DO = { draws: "draw", discards: "discard", exiles: "exile", puts: "put", returns: "return", sacrifices: "sacrifice", creates: "create", searches: "search", mills: "mill", gains: "gain", loses: "lose", shuffles: "shuffle", untaps: "untap", gets: "get" };
  function sharedOf(said, about) {
    if (said === "each player reveals the top card of their library") return [{ do: "reveal", n: 1, parley: true }, { do: "hand", says: "Each other player reveals the top card of their library." }];
    if (said === "each player reveals the top card of their library, then draws a card") return [{ do: "reveal", n: 1, parley: true }, { do: "draw", n: 1, who: "each" }, { do: "hand", says: "Each other player reveals the top card of their library before drawing it." }];
    const [, may = "", does] = /^each player (may )?(.+)$/.exec(said) || [];
    if (!does || /\b(?:this way|that player|each|votes?|among|you|your|target|chooses?)\b/.test(does.replace(/ for each (?=[^,]+ (?:they control|in their [a-z]+)$)/, " "))) return null;
    const mine = (may ? does : does.replace(/\b[a-z]+s\b/g, (word) => THEY_DO[word] || word)).replace(/\btheir\b/g, "your").replace(/\bthey control\b/g, "you control"),
      list = !/\b(?:they|them)\b/.test(mine) && listOf((may && "you may ") + mine, about);
    return list && isDone(list) && !list.some((each) => each.do === "hand") ? [...list.map((each) => ({ ...each, shared: true })), { do: "hand", says: capital(said.replace(/^each player/, "each other player")) + "." }] : null;
  }
  /* "Create a 2/2 green Bear creature token and goad target creature": the last thing may be one that
   * leaves no trace. */
  function toldLast(said, about) {
    for (const { index, 0: cut } of said.matchAll(/,? and (?:then )?(?=until your next turn, |goad |detain |regenerate |you |target |that player |prevent |it |it's attacking$|remove (?:it|this creature|that creature) from combat$|after this phase, there is |change |look |they |creatures |skip |all )|, then (?=goad |detain |look |target |that player |you |any number of target |its controller )/g)) {
      const first = listOf(said.slice(0, index), about),
        kept = first && stateOf(said.slice(index + cut.length), { ...about, prior: [...about.prior, ...first] }),
        rest = first && (kept ? [kept] : byHand(said.slice(index + cut.length), about));
      // It is so of the one that came, when it did.
      if (rest && first.length === 1 && first[0].may && /^(?:it's attacking|remove )/.test(said.slice(index + cut.length))) return [...first, ...hung(rest, about.prior.length)];
      if (rest) return [...first, ...rest];
    }
    // "It gets +2/+2 until end of turn and can't be regenerated": of the same one as before.
    const [, whom, does, more] = new RegExp(`^((?:target |up to one target |another target |it|this |~|enchanted |equipped |creatures )?.*?)( gets .+?| gains .+?)(?: until end of turn)?,? and ((?:doesn't untap|can't|can|loses|blocks?|attacks?|must|assigns) .+)$`).exec(said) || [],
      first = more && !/^and /.test(whom) && listOf(whom + does + (/ until end of turn$/.test(does) ? "" : " until end of turn"), about),
      rest = first && byHand((first[0].on?.target ? "that creature " : whom + " ") + more, about);
    return rest ? [...first, ...rest] : null;
  }
  // The same where what it asks for is only known by the person.
  function toldOnly(said, about, last) {
    // What is done later has not come yet.
    if (about.prior.at(-1)?.do === "later") return null;
    if (/^if /.test(said))
      for (const { index } of said.matchAll(/, /g)) {
        const rest = said.slice(index + 2),
          [, instead] = /^instead (.+)$|^(.+?) instead$/.exec(rest)?.filter(Boolean) || [];
        if (!isFact(said.slice(3, index), instead || rest, about)) continue;
        const items = instead ? insteadOf(instead, { ask: said }, about, last, rest.startsWith("instead ")) : asking(said, rest, about);
        if (items) return items;
      }
    let found = /^(.+?)( instead)? if (?!able)(.+)$/.exec(said);
    if (found && !/^if /.test(said) && !/, /.test(found[3]) && isFact(found[3], "", about)) {
      const items = found[2] ? insteadOf(found[1], { ask: said }, about, last) : tailed(asking(said, found[1], about));
      if (items) return items;
    }
    found = /^(.+?) unless (.+)$/.exec(said);
    if (found && !/^if /.test(said)) {
      // What somebody else may pay, or what was already so or not. The mana is counted by who plays.
      if (/^you pay (?:\{[^}]+\})+ for each [^,.]+$/.test(found[2]) || /^(?:that player|its controller|they|an opponent|target opponent) (?:pays?|discards?|sacrifices?) /.test(found[2]) || (/^(?:you(?:'ve| (?:attacked|cast|control|have|had|were))|it (?:was|escaped|had)|\{[WUBRGC]\}|an opponent (?:has|was|lost|controls)|this |~)/.test(found[2]) && isFact(found[2], "", about))) {
        const items = !/\beach\b/.test(found[1]) && asking(said, found[1], about);
        if (items) return items;
      }
    }
    return null;
  }
  // Of "target creature gets +2/+0 if it's night" the target is there also when it is not night.
  const tailed = (items) => items && items.map((each) => (each.on?.target ? { ...each, tail: true } : each));
  const speaksOf = (value, i) => !!value && typeof value === "object" && (value.same === i || Object.values(value).some((each) => speaksOf(each, i)));
  /* One that is pointed at by what may not be done, and is spoken of again by what is: "Target
   * creature gets +2/+0 if it's night. Then it fights..." It is pointed at before anything. */
  function pointedFirst(all, start) {
    const isOther = (each, other) =>
      (each.hang != null && each.hang === other.hang && !each.not !== !other.not) ||
      (each.if && other.if && (JSON.stringify(other.if) === JSON.stringify({ not: each.if }) || (each.if.rolled && other.if.rolled && each.if.rolled !== other.if.rolled)));
    // "You lose life equal to its mana value if ... Otherwise, each opponent loses that much life."
    all = all.map((each) => {
      const one = all[each.n?.made - start];
      return one && !each.n.times && !each.n.plus && isOther(one, each) ? { ...each, n: one.n } : each;
    });
    const i = all.findIndex((each, i) => each.on?.target && (each.if || each.hang != null) && all.some((other, k) => k > i && speaksOf(other, start + i) && (each.tail ? other.hang !== each.hang || !other.hang : isOther(each, other))));
    if (i < 0) return all;
    const { on, ...rest } = all[i],
      at = rest.hang ?? start + i;
    if (at < start) return null;
    const back = (value) => (Array.isArray(value) ? value.map(back) : value && typeof value === "object" ? (value.same === start + i ? { ...value, same: -1 } : Object.fromEntries(Object.entries(value).map(([key, each]) => [key, back(each)]))) : value),
      home = (value) => (Array.isArray(value) ? value.map(home) : value && typeof value === "object" ? (value.same === -1 ? { ...value, same: at } : Object.fromEntries(Object.entries(value).map(([key, each]) => [key, home(each)]))) : value),
      moved = home(shifted(back(all.map((each, k) => (k === i ? { ...rest, on: { same: start + i } } : each))), at, 1));
    return [...moved.slice(0, at - start), { do: "point", on }, ...moved.slice(at - start)];
  }
  // After "If you do, ..." what is said of "if you don't" is about the same one.
  const root = (prior, i) => prior[i]?.hang ?? i;
  /* "Draw a card. If you control an artifact, draw two cards instead." The one before is done
   * when what is asked for does not hold. */
  function insteadOf(said, asked, about, last, whole = false) {
    if (!last || about.prior.length <= last.from) return null;
    const before = about.prior[last.from];
    if (about.prior.length > last.from + 1 || before.may || before.hang != null) return allInstead(said, asked, about, last.from, whole);
    if (before.if) return null;
    const [, many] = new RegExp(`^(?:it|~|this \\w+) deals ${MUCH} damage$|^that creature gets ([+-]\\d+/[+-]\\d+) until end of turn$`).exec(said) || [];
    let made;
    const at_ = last.from,
      [, more, sent] = new RegExp(`^create ${MUCH} of those tokens( that are tapped and attacking)?$`).exec(said) || [],
      // "Return target card to your hand. If ..., return that card to the battlefield instead."
      [onto, tapped] = (before.do === "recall" && before.on?.target && /^(?:return|put) (?:it|that (?:[a-z]+ )*card) (?:from your graveyard )?(?:on)?to the battlefield( tapped)?$/.exec(said)) || [];
    if (onto) made = [{ do: "raise", on: { same: at_ }, ...(tapped && { tapped: true }) }];
    else if (more && !sent && /^(?:create|copy)$/.test(before.do) && !before.on?.target) made = [{ ...before, n: numberOf(more, about) }];
    else if (many && before.do === "damage" && !before.divide) made = [{ ...before, n: numberOf(many, about) }];
    else made = listOf(said, about) || toldLast(said, about);
    // The points of the same targets are divided again, with another number.
    const [, shared] = (before.divide && new RegExp(`^(?:it|~|this \\w+) deals ${MUCH} damage divided as you choose among them$`).exec(said)) || [],
      n = shared && !asked.ask && numberOf(shared, about);
    if (n) return { instead: [{ ...before, if: { not: asked } }, { ...before, n, if: asked }] };
    if (!made || made.some((each) => each.may || each.if)) return null;
    // One that only the person can answer is asked before both.
    const either = (first, then) => {
      if (!asked.ask) return [...first, { ...before, ...(first.length && { on: { same: at_ } }), if: { not: asked } }, ...when(then, asked)];
      const at = at_ + first.length;
      return [...first, question(asked.ask, about), { ...before, ...(first.length && { on: { same: at_ } }), hang: at, not: true }, ...hung(shifted(then, at + 1, 1), at)];
    };
    // Both are about the same one, which is pointed at only once.
    if (before.on?.target) {
      const { from: at } = last;
      if (many) made = [{ ...made[0], on: { same: at } }];
      if (made.some((each) => each.on?.target || !JSON.stringify(each).includes(`"same":${at}`))) return null;
      return { instead: either([{ do: "point", on: before.on }], shifted(made, at + 1, 1)) };
    }
    // "Those creatures" are the ones that the other way would have been about.
    const { from: at } = last,
      own = made.map((each) => (each.on?.same === at && before.on ? { ...each, on: before.on } : each));
    if (JSON.stringify(own).includes(`"same":${at}`)) return null;
    return { instead: either([], own) };
  }
  /* The same of a sentence with more than one thing, or of what comes after a price: "You may pay
   * {1}. If you do, draw a card. If ..., draw two cards instead." Of several things only an "instead"
   * that comes first is surely in the place of all of them. */
  function allInstead(said, asked, about, from, whole) {
    const old = about.prior.slice(from),
      [{ hang, may }] = old,
      made = listOf(said, about),
      isFree = ({ on, who, if: also, do: what }) => !on?.target && !who?.target && !also && !/^(?:ask|pay|point|later|either)$/.test(what);
    if (!made || (old.length > 1 && (!whole || may)) || (asked.ask && (hang != null || may))) return null;
    if (!old.every((each) => isFree(each) && each.hang === hang && !each.not && !each.may === !may) || !made.every((each) => isFree(each) && each.hang == null && !each.may === !may) || (may && made.length > 1)) return null;
    if ([...old, ...made].some((each) => about.prior.some((_, i) => i >= from && speaksOf(each, i)) || each.n?.made >= from)) return null;
    if (asked.ask) return { instead: [question(asked.ask, about), ...hung(shifted(old, from, 1), from, true), ...hung(shifted(made, from, 1), from)] };
    return { instead: [...when(old, { not: asked }), ...when(made, asked).map((each) => (hang == null ? each : { ...each, hang }))] };
  }
  /* What waits for another moment of the game: "Return it to the battlefield at the beginning of
   * the next end step." The places in its own list go on from its own. */
  const MOMENTS = [
    [/^the next end step$/, "end"],
    [/^your next end step$/, "myEnd"],
    [/^your next upkeep$/, "upkeep"],
    [/^the next (?:turn's )?upkeep$/, "anyUpkeep"],
    [/^that combat$/, "combat"],
  ];
  function laterOf(said, about) {
    const [, away, whose] = /^((?:for each opponent, )?exile .+?) until (.+) leaves the battlefield$/.exec(said) || [];
    if (away) {
      if (about.spell || !(about.itself(whose) || (whose === "it" && about.own))) return null;
      const items = listOf(away, about),
        on = items?.length === 1 && items[0].do === "exileIt" && items[0].on;
      // What was in a hand or a graveyard goes back there, which is another thing to do.
      if (!on || typeof on !== "object" || on.zone) return null;
      return [items[0], { do: "later", at: "leaves", does: [{ do: "raise", on: { same: about.prior.length }, owner: true }] }];
    }
    // "Return it and attach this Aura to it. When this Aura leaves the battlefield, ..."
    const [, sent] = /^(exile .+?) until an opponent becomes the monarch$/.exec(said) || [],
      gone = sent && listOf(sent, about);
    if (gone) return gone.length === 1 && gone[0].do === "exileIt" && !gone[0].on.zone ? [...gone, { do: "hand", says: capital(said) + "." }] : null;
    const [, holder] = /^when (.+) leaves the battlefield, that creature's controller sacrifices it$/i.exec(said) || [];
    if (holder) {
      const at = about.prior.findLastIndex((each) => each.do === "raise");
      return at >= 0 && about.itself(holder) ? [{ do: "later", at: "leaves", does: [{ do: "sacrifice", on: { same: at } }] }] : null;
    }
    // "When that creature dies this turn, return that card to its owner's hand."
    const [, dying, comes] = /^when (that creature|it) dies this turn, ([^«»]+)$/.exec(said) || [],
      of = dying && aimOf(dying, about);
    if (of?.same != null) {
      const prior = about.prior.map((each, i) => (i === of.same ? { do: "destroy", on: each.on } : each)),
        does = listOf(comes, { ...about, prior, x: null, asking: { never: true } }),
        // By then it is a card, which goes back from the graveyard.
        back = does?.map((each) => (each.do === "bounce" ? { ...each, do: "recall" } : each));
      if (back && !back.some((each) => each.on?.target || each.who || each.may || (each.on?.same === of.same && !/^(?:raise|recall|exileIt)$/.test(each.do)))) return [{ do: "later", at: "dies", of, brief: true, does: back }];
    }
    // "When that token leaves the battlefield, put the exiled card into your hand."
    const [, parts] = /^when that token leaves the battlefield, put the exiled card into your hand$/.exec(said) ? [null, true] : [];
    if (parts) {
      const i = about.prior.findLastIndex((each) => each.do === "exile" && each.n === 1);
      return i >= 0 && /^(?:create|copy)$/.test(about.prior.at(-1).do) && about.prior.at(-1).n === 1 ? [{ do: "later", at: "left", of: { same: about.prior.length - 1 }, does: [{ do: "recall", on: { same: i } }] }] : null;
    }
    const [, first, then] = /^at the beginning of ((?:the|your) next [^,]+|that combat), (.+)$/.exec(said) || [],
      [, does, step] = (!first && /^(.+?) (?:at the beginning of ((?:the|your) next .+)|at end of combat)$/.exec(said)) || [];
    if (!then && !does) return null;
    const at = then || step ? MOMENTS.find(([how]) => how.test(first || step))?.[1] : "combatEnd";
    if (!at || (at === "combat" && about.prior.at(-1)?.do !== "combats")) return null;
    // By then it was somewhere else, but it is still known which cards they were.
    const list = listOf((then || does).replace(/^(return (?:it|that creature)) to your hand$/, (all, what) => (about.prior.some((each) => each.do === "raise" || (each.do === "search" && each.to === "battlefield")) ? what + " to its owner's hand" : all)), { ...about, waits: true });
    if (!list || list.some((each) => each.on?.target || each.who?.target)) return null;
    return [{ do: "later", at, does: list }];
  }
  /* All that a text does: { does, may, turn }, or nothing. `prior` are the things of the lines
   * before it, that this one may speak of. */
  function doesOf(said, given) {
    const read = anyOf(said, given);
    // What is told of something that was only chosen if they did goes with that choice.
    read?.does.forEach((each, i, all) => {
      const before = all[i - 1];
      if (before?.do === "again" && before.may && each.says === "The copy isn't legendary.") each.hang = i - 1;
      if (each.do === "hand" && each.hang === undefined && before?.hang !== undefined && /^(?:Whenever that|That|Those|If that|It gains) /.test(each.says)) Object.assign(each, { hang: before.hang, ...(before.not && { not: true }) });
    });
    return read;
  }
  function anyOf(said, given) {
    // How much one may pay is good to know before it is paid.
    said = said.replace(/^(.*\byou may pay \{X\}\. .+\.) (X can't be greater than [^.]+\.)$/, "$2 $1");
    const read = textOf(said, given);
    if (read && isDone(read.does)) return read;
    // "Destroy it if {R} was spent to cast this spell and draw a card if {U} was spent to cast this spell."
    const spent = said.replace(/(^|\. )([^.]+?) if (\{[WUBRG]\} was spent to cast this spell)(?:,? and ([^.]+?) if (\{[WUBRG]\} was spent to cast this spell))?(?=\.)/g, (all, start, one, first, two, second) => {
      const [verb] = /^(?:~ deals|You gain) (?=[\dX])/.exec(one) || [""],
        next = two && (/^[\dX]/.test(two) ? verb + two : two);
      return /^(?:If|Then)\b| if /.test(one) || (two && /^(?:can't|[\dX])/.test(next)) ? all : `${start}If ${first}, ${/^[~]/.test(one) ? one : lower(one)}${two ? `. If ${second}, ${/^You /.test(next) ? lower(next) : next}` : ""}`;
    });
    if (spent !== said) return textOf(spent, given) || read;
    const again = chosenFirst(said);
    return (again && textOf(again, given)) || read;
  }
  /* "Target creature can't be regenerated this turn. It gets -2/-2.": what is said of it first is only
   * told, and then it has to be pointed at for the rest. */
  function chosenFirst(said) {
    const [whole, noun] = /\btarget (?:(?:instant or sorcery|nonattacking|nonblack|attacking|blocking|tapped|untapped|artifact|legendary|white|blue|black|red|green) )*(creature|permanent|land|artifact|planeswalker|spell)(?: with flying| with a single target)?(?: (?:you control|an opponent controls|you don't control))?\b(?! (?:with|that|named|of)\b)/i.exec(said) || [];
    if (!whole || (said.replace(/ with a single target/g, "").match(/\btargets?\b(?! of )/gi) || []).length !== 1 || /^(?:If|Choose|When|Until)\b/.test(said)) return null;
    const [first] = said.split(/(?<=\.)\s+/),
      rest = said.slice(first.length);
    if (/\bup to one target /i.test(first)) {
      const which = new RegExp("up to one " + whole, "i").exec(first)?.[0];
      return which ? `Choose ${lower(which)}. ${capital(first.replace(which, "that " + noun))}${rest}` : null;
    }
    if (!first.includes(whole) || / or target|or planeswalker|or player/i.test(first) || !/\b(?:it|its|that [a-z]+(?:'s)?)\b/i.test(rest)) return null;
    return `Choose ${lower(whole)}. ${capital(first.replace(whole, "that " + noun))}${rest}`;
  }
  const KINDS = "artifact|creature|enchantment|land|planeswalker|nonland";
  function waysOf(said) {
    if (said === "choose a permanent type") return ["artifact", "battle", "creature", "enchantment", "land", "planeswalker"];
    const [, list] = new RegExp(`^choose ((?:${KINDS}|odd|even|${GIVEN})(?:(?:, or |, | or )(?:${KINDS}|odd|even|${GIVEN}))+)$`).exec(said) || [];
    return list ? list.split(/, or |, | or /) : null;
  }
  function chosenIn(said, way) {
    const isKind = new RegExp(`^(?:${KINDS}|battle)$`).test(way),
      said_ = /^(?:odd|even)$/.test(way)
        ? said.replace(/ with (power|toughness|mana value) of (?:the chosen|that) quality\b/g, ` with ${way} $1`)
        : isKind
          ? said
              .replace(/\ba card of (?:the chosen|that) (?:type|kind)\b/g, `${/^[aeiou]/.test(way) ? "an" : "a"} ${way} card`)
              .replace(/\bcards of (?:the chosen|that) (?:type|kind)\b/g, way + " cards")
              .replace(/\bpermanents of (?:the chosen|that) (?:type|kind)\b/g, way + "s")
          : said.replace(/\bgains? that ability\b/g, (all) => all.replace("that ability", way));
    return said_ !== said && !/\b(?:chosen|that (?:type|kind|quality|ability))\b/.test(said_) ? said_ : null;
  }
  function textOf(said, given) {
    // How many of the hand are shown is for the person to say.
    const [shown, color] = /^Reveal any number of (\w+) cards in your hand\. /.exec(said) || [];
    if (shown) said = said.slice(shown.length).replace(/for each card revealed this way/g, `for each ${color} card you reveal from your hand`).replace(/the number of cards revealed this way/g, `the number of ${color} cards you reveal from your hand`);
    // "Choose a number between 0 and 10", which is X from there on.
    const [range, number] = (given.spell && !given.asking?.never && !/\bX\b/.test(said) && /^Choose (a number between \d+ and \d+)\. /.exec(said)) || [];
    if (range) (said = said.slice(range.length).replace(/\bthe chosen number\b/g, "X")), (given = { ...given, x: { x: true, says: number } });
    // A few that do in two halves what others say in one, with the same end.
    said = said
      .replace(/\bThis spell deals\b/g, "~ deals")
      .replace(/^(Search your library for [^.]+?), shuffle, then (discard a card at random)(?=\.)/, "$1, then shuffle. $2")
      .replace(/\. discard a card at random\./, ". Discard a card at random.")
      .replace(/, those (?:permanents|creatures) are (?=\d+\/\d+ creatures in addition)/g, ", they're ")
      .replace(/\bdraw another card\b/g, "draw a card")
      .replace(/^(.*\byou may pay \{X\}), where X is less than or equal to ([^.,]+)\. (.+)$/, "X can't be greater than $2. $1. $3")
      // "Each of them is a 1/1 Spirit with flying in addition to its other types."
      .replace(/\b(?:Each of (?:them|those (?:creatures|cards|permanents)) is an?|They're) ([^.«]+?) in addition to (?:its|their) other (?=(?:colors and )?types\b)/g, (_, what) => `They become ${/^\d/.test(what) ? "a " : ""}${what} in addition to its other `)
      .replace(/^(Search your library for [^.]+)\. Shuffle, then ([a-z])/, (_, first, next) => `${first}, then shuffle. ${next.toUpperCase()}`)
      .replace(/( to the battlefield) with a number of (\S+ counters on it equal to [^.]+\.)/, "$1. Put a number of $2")
      .replace(/\b(search your library for )a number of ([^.,]+? cards) equal to ([^.,]+), (?=put )/gi, "$1X $2, where X is $3, ")
      // By then the first one is not there any more.
      .replace(/^(Return an? ([^.,]+? cards?) from your graveyard to the battlefield), then return another (?=\2 from your graveyard to your hand\.$)/, "$1, then return a ")
      .replace(/ that are still lands(?=\.)/, ". They're still lands")
      .replace(/^Exile (cards from the top of your library until you) exile (an? [^.,]+? card)\. (?=Put that card onto the battlefield)/, "Reveal $1 reveal $2. ")
      // "Scry X, where X is the greatest mana value among permanents you control, then draw three cards."
      .replace(/^([^.]+?, where X is [^.,]+), then (?=[^.X]+\.$)/, (all, first) => first + ". Then ")
      .replace(/\b(equal to|where X is) the (mana value|power|toughness) of the (sacrificed|discarded|exiled) (creature|permanent|artifact|land|card)\b/g, "$1 the $3 $4's $2")
      .replace(/\b(any number of|an?|all|up to \w+) ((?:(?!from )[a-z] ?)*?cards?) (milled|exiled) this way (?=(?:into your hand|onto the battlefield)\b)/g, "$1 $2 from among them ")
      // Those counters are put on it as it comes.
      .replace(/(?<=^|\. |, )(it) enters with (an|two|three) additional (\S+) counters? on it(?= if |\.)/gi, (all, it, many, kind) => `${it === "It" ? "Put" : "put"} ${many === "an" ? "a" : many} ${kind} counter${many === "an" ? "" : "s"} on it`)
      .replace(/(?<=^|\. )(If [^,.]+, )((?:(?!\b(?:unless|may)\b)[^.])+?) and (repeat this process\.)$/, "$1$2. $1$3")
      .replace(/\. If a creature enters this way, put /, ". If it's a creature, put ")
      .replace(/(?<=^Return [^.,]+?) with an? (\S+) counter and an? (\S+) counter on it\./, " with a $1 counter on it. Put a $2 counter on it.")
      // What a token can do may be a sentence apart.
      .replace(/^((?:.+ )?[Cc]reate (?:an?|two|three|X) [^.«]*?\btokens?( with [^.«]+)?)\. (?:It has|They have|Those tokens have) («\d+»)\.?$/, (all, first, has, quoted) => `${first}${has ? " and" : " with"} ${quoted}.`)
      .replace(/\bsearch(es)? (your|their) library for any card\b/gi, "search$1 $2 library for a card")
      .replace(/\bhalf ((?:the|their|your) [^,.]+?)(?= of their choice| of your choice|,|\.)([^.]*)\. Round (up|down) each time\./g, (all, _, __, way) => all.replace(/\. Round (?:up|down) each time\.$/, ".").replace(/\bhalf ((?:the|their|your) [^,.]+?)(?= of their choice|, then|\.)/g, `half $1, rounded ${way}`))
      .replace(/(, then |(?<=^|\. )(?:Then )?)you may pay (?=(?:any amount of|one or more) \{E\}\.)/gi, (_, before) => (/^,/.test(before) ? ". Pay " : "Pay "))
      // "If excess damage was dealt this way, create that many Treasure tokens."
      .replace(/(If excess damage was dealt [^.,]*this way, )([^.]+)\./, (_, asked, then) => asked + then.replace(/\bcreate that many (.+ tokens)$/, "create a number of $1 equal to the excess damage dealt this way").replace(/\bthat excess damage$/, "the excess damage dealt this way") + ".")
      .replace(/(earch your library for an? [^.,]+?) and (put it onto the battlefield)(?=\. Each opponent may search )/, "$1, $2, then shuffle")
      .replace(/ Then each player who searched (?:a|their) library this way shuffles\.$/, "")
      .replace(/(?<=\. If [^.]+ damage to )the (land|creature|artifact|permanent)'s controller\b/, "that $1's controller")
      .replace(/(exile (?:up to one )?target creature you own), then search (your library for an? [^.,]+?)\. Put both cards (onto the battlefield) under your control, then shuffle\.$/i, "$1, then return that card $3 under your control. Search $2, put it $3, then shuffle.")
      .replace(/\b(an? [^.,]*?)( from your graveyard) at random\b/g, "$1 at random$2")
      .replace(/\b(exile [^.]+?)(?:,? and|, then) copy (it|each card exiled with [^.]+)(?=\.)/gi, "$1. Copy $2")
      .replace(/\b(exile [^.]+?), then choose one of them(?=\.)/gi, "$1. Choose one of them");
    said = said
      .replace(/\b([Tt]arget|[Ee]ach) card that's an? ([a-z]+(?: or [a-z]+)*)(?= from )/g, "$1 $2 card")
      // Each half of what lasts for the turn is a sentence of its own.
      .replace(/(^|\. )Until end of turn, ([^.,]+ can't change), and ([^.,]+ gains? [^.]+)\./, "$1Until end of turn, $2. Until end of turn, $3.")
      .replace(/^Until end of turn, ([^.,]*target [^.,]+ gains [a-z]+), can (attack as though it didn't have defender), and (assigns combat damage equal to its toughness rather than its power)\./, "$1 until end of turn. It can attack this turn as though it didn't have defender. It $3 this turn.")
      .replace(/( onto the battlefield)\. If that card (has mana value \d+ or less), (put (?:a|two|three) \S+ counters? on it)\. (Put the rest [^.]+\.)/, "$1. $4 If it $2, $3.")
      // Of whoever is pointed at what they have is counted once it is known who it is.
      .replace(/(^|\. )Target (player|opponent) ([^.]+?), where X is (the (?:number|greatest [a-z]+|total [a-z]+) [^.,]+?) they control( [^.,]+)?\./, (_, start, who, does, n, tail = "") => `${start}Choose target ${who}. That ${who === "player" ? who : "opponent"} ${does}, where X is ${n}${/^ of /.test(tail) ? tail : ""} that player controls${/^ of /.test(tail) ? "" : tail}.`)
      .replace(/\b([Ll]ook at) (\w+|twice X) cards from the top of your library\./g, "$1 the top $2 cards of your library.")
      .replace(/(^|\. )Target player draws cards equal to (half the number of cards in) their library(?:, rounded (?:up|down))? and loses half their life, rounded (up|down)(?=\.)/, "$1Choose target player. That player draws cards equal to $2 that player's library, rounded $3. That player loses half their life, rounded $3")
      .replace(/, exile it face down, then shuffle\. Put the exiled card into your hand if it wasn't cast this way\.$/, ", put it into your hand, then shuffle.")
      .replace(/^You may choose new targets for (target [a-z ]*spell)\. Then copy that spell\. /, "Copy $1. You may choose new targets for that spell. ")
      .replace(/^(Exile (?:any number of|\w+) cards? from your hand) face down(?=\.)/, "$1")
      .replace(/\bYou may cast instant and sorcery spells from among them /g, "You may cast instant or sorcery spells from among them ")
      .replace(/ from any graveyard onto /g, " from a graveyard onto ")
      .replace(/(ach player searches their library for up to X [^.,]+), (where X is the total amount of mana paid this way), ([^.]+)\./, "$1, $3, $2.")
      .replace(/ and has no abilities\.$/, ". It has no abilities.")
      .replace(/\breveal (cards from the top of (?:your library|it) until you) reveal (an? [^.,]+? card)\. Exile that card and put the rest ([^.]+)\. You may cast the exiled card (without paying its mana cost)\./, "exile $1 exile $2. You may cast that card $4. Put the rest $3.");
    // "Half X cards, rounded down", or "round down each time" after all of them.
    const [, each] = / Round (up|down) each time\.$/.exec(said) || [];
    said = each ? said.replace(/ Round (?:up|down) each time\.$/, "").replace(/\bhalf X\b/g, `half-${each} X`) : said.replace(/\bhalf X ([^,.]+), rounded (up|down)\b,?/g, "half-$2 X $1");
    const about = { prior: [], asking: {}, ...given },
      { prior } = about,
      // What is done with the library after something else is a sentence of its own.
      sentences = said.split(/(?<=\.)\s+/).flatMap((each) => {
        const [, first, next] = /^(?!(?:Then )?(?:You may|If|When|Until|At|(?:Look at|Reveal|Exile) (?:the top|cards from)) )(.+?), then ((?:(?:reveal|exile) cards from|(?:look at|reveal) the top \S+ cards of) .+)$/i.exec(each) || [];
        return first ? [first + ".", capital(next).replace(/ the top of it\b/, " the top of your library")] : [each];
      });
    // "Put it onto the battlefield tapped and attacking": it comes tapped, and that it attacks is told.
    let arrives = null;
    sentences.forEach((each, i) => {
      const [, before, at = ""] = ARRIVES.exec(each) || [];
      if (!before) return;
      arrives = `${/(?<!\bamong )\bthem$|\bcards$/.test(before.replace(/ (?:onto|to) the battlefield.*$/, "")) ? "They enter" : "It enters"} tapped and attacking${at}.`;
      sentences[i] = each.replace(ARRIVES, "$1 tapped");
    });
    let all = [],
      turn = false,
      once = false,
      worth = null,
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
      if ((i || about.opens) && !named && !/^(?!(?:If|Creatures|Artifacts|Enchantments|Lands|Planeswalkers|Permanents|Tokens|Spells|Cards|Others|All|Other|Those|These|Attacking|Blocking|Unblocked|Blocked|White|Blue|Black|Red|Green|Colorless|Multicolored|Monocolored|Tapped|Untapped|Nontoken|Token|Enchanted|Equipped|Modified|Legendary|Commander|Snow|Artifact|Enchantment|Creature|Land|Target|Each|Such|Both|Any|No|Suspected|Goaded|Non[a-z]+) )[A-Z][a-z]+(?:(?:,? and|,) (?:[A-Z][a-z]+|(?:modified )?creatures))* (?:you control|creatures (?:you control|get|gain)) |^X /.test(plain)) plain = lower(plain);
      // "It also gets +2/+0", and "remove those counters", which are the ones that were just counted.
      if (about.spell && [...prior, ...all].some((each) => each.do === "damage" && !each.by)) plain = plain.replace(/(^|, )it also deals /, "$1~ deals ");
      plain = plain.replace(/(^|[ ,])also (?=(?:gains?|gets?|has|have|loses?|discards?|draws?|deals?|creates?)\b)/, "$1").replace(/^(if (?:there are|it has) \S+ or more (\S+) counters on (it|~|this \w+), (?:you may )?)remove (?:those counters|all of them|them all|them)\b/, "$1remove all $2 counters from $3");
      // "Target creature becomes green and gains fear until end of turn": both only last until then.
      plain = plain.replace(/^(.+? becomes? (?!the monarch|renowned|until )(?:(?!until end of turn).)+?) and (?=(?:gains?|gets?) [^,]+ until end of turn$)/, "$1 until end of turn and ");
      const made = all.at(-1);
      // "You may cast that card. If you don't, ...": only who plays knows whether they did.
      const [, unless] = (made && /^(?:exile|exileIt|until)$/.test(made.do) && /^you may cast (?:it|that card|the exiled card)(?: without paying its mana cost)?$/.test(plain) && /^If you don't(?: cast (?:it|that card|the exiled card)(?: this way)?)?, (.+)\.$/.exec(sentences[i + 1] || "")) || [];
      if (unless) {
        const ask = question(plain, about),
          at = prior.length + all.length,
          items = sentenceOf(unless, { ...about, prior: [...prior, ...all, ask] });
        if (!items || items.instead || items[0].do === "ask") return null;
        all.push(ask, ...hung(items, at, true));
        last = null;
        i++;
        continue;
      }
      // The whole of it once more, for as long as the person wants or as what it asks for holds.
      const [, asked0, , often] = /^(if (.+), )?(?:you may )?repeat this process( any number of times| once| (?:X|two|three|four|five|six) (?:more )?times)?$/.exec(plain) || [],
        // "You may put it onto the battlefield. If you do, repeat this process."
        done = asked0 === "if you do, " && !often && i === sentences.length - 1 && !prior.length ? all.findLastIndex((each) => each.may && each.hang == null) : -1;
      if (done >= 0) {
        all.push({ do: "repeat", since: 0, hang: done });
        last = null;
        continue;
      }
      if (/repeat this process/.test(plain) && (asked0 != null || often || /^(?:you may )?repeat this process$/.test(plain)) && !prior.length && all.length && !all.some((each) => each.do === "repeat")) {
        const asks = asked0 && askedIn(asked0.slice(3, -2), { ...about, prior: [...prior, ...all] }),
          wished = /^(?:if .+, )?you may /.test(plain),
          [, many] = /^ (X|two|three|four|five|six|once)/.exec(often || "") || [],
          n = many === "once" ? 1 : many && numberOf(many, about);
        // With nothing to stop it, it would never end.
        if ((asked0 && !asks) || (many && !n) || (!asks && !wished && !n) || i < sentences.length - 1) return null;
        all.push({ do: "repeat", since: 0, ...(n && { n }), ...(asks && { if: asks }), ...(wished && { may: true, says: "Repeat this process." }) });
        last = null;
        continue;
      }
      const so = afterPlay(plain, { ...about, prior: [...prior, ...all] }) || copied(plain, { ...about, prior: [...prior, ...all] });
      if (so) {
        all.push(...so);
        continue;
      }
      if (made?.do === "fog" && (made.once || made.n) && plain === "you gain life equal to the damage prevented this way") {
        made.gain = true;
        continue;
      }
      // What is made of that number is for who counts it.
      if (made?.do === "fog" && (made.once || made.n) && /^(?:if|when|whenever) damage (?:from [^,«»]+ )?is prevented this way(?: this turn)?, [^«»]+$/.test(plain)) {
        all.push({ do: "hand", says: capital(plain) + "." });
        last = null;
        continue;
      }
      if (made?.do === "destroy" && BURIED.test(plain)) {
        made.final = true;
        continue;
      }
      if (all.some((each) => /^(?:exile|exileIt|until)$/.test(each.do)) && (LEAVE.test(plain) || SOME_LEAVE.test(plain)) && !playOf(plain, { ...about, prior: [...prior, ...all] })) {
        all.push({ do: "hand", says: capital(plain) + "." });
        last = null;
        continue;
      }
      // The Pacts: what is owed is told, as nobody is asked for mana here.
      if (/^at the beginning of your next upkeep, pay \{/.test(plain) && sentences[i + 1] === "If you don't, you lose the game.") {
        all.push({ do: "hand", says: `${sentences[i]} ${sentences[i + 1]}` });
        last = null;
        i++;
        continue;
      }
      // "Choose a color. Add an amount of mana of that color equal to your devotion to that color."
      const [, mana] = (plain === "choose a color" && /^Add (.+ of that color.*)\.$/.exec(sentences[i + 1] || "")) || [];
      if (mana) {
        const ways = Object.entries(COLORS).map(([word, sign]) => {
          const said = mana.replace(/^an amount of mana of that color /, `an amount of {${sign}} `).replace(/^(one|two|three|\d+) mana of that color/, (_, n) => `{${sign}}`.repeat(countOf(n))).replace(/to that color$/, "to " + word),
            item = !/that color/.test(said) && manaOf("add " + said, { ...about, prior: [...prior, ...all] });
          return { says: capital(word), does: [item].flat() };
        });
        if (!ways.every(({ does }) => does[0])) return null;
        last = { from: prior.length + all.length };
        all.push({ do: "either", list: ways });
        i++;
        continue;
      }
      // "Roll two d12 and choose one result.": the rest is read with each of them as that one.
      const [, sides] = /^roll two d(\d+) and choose one result$/.exec(plain) || [];
      if (sides && i < sentences.length - 1) {
        const roll = { do: "roll", n: 2, sides: Number(sides) },
          list = ["high", "low"].map((end) => {
            const read = textOf(sentences.slice(i + 1).join(" "), { ...about, opens: true, end, prior: [...prior, ...all, roll] });
            return read && !read.may ? { says: `Take the ${end === "high" ? "higher" : "lower"} result first`, does: read.does } : null;
          });
        if (!list.every(Boolean)) return null;
        all.push(roll, { do: "either", list: list.map((each) => JSON.parse(JSON.stringify(each), (key, value) => value)) });
        break;
      }
      // "Choose odd or even.", "Choose creature or land.": the rest is read once with each of the words.
      const ways = waysOf(plain);
      if (ways && i < sentences.length - 1) {
        const rest = sentences.slice(i + 1).join(" "),
          list = ways.map((way) => {
            const words = chosenIn(rest, way),
              read = words && textOf(words, { ...about, opens: true, prior: [...prior, ...all] });
            return read && !read.may && !read.turn && !read.once ? { says: capital(way), does: read.does } : null;
          });
        if (!list.every(Boolean)) return null;
        all.push({ do: "either", list });
        break;
      }
      if (all.some((each) => each.do === "again") && /^you may choose new targets for the cop(?:y|ies)$/.test(plain)) continue;
      // Where a spell that was countered goes instead: "exile it instead of putting it into...".
      const [, away, ontop] = (made?.do === "counter" && COUNTERED.exec(plain)) || [];
      if (away) {
        made.to = ontop || (away.startsWith("exile") ? "exile" : "hand");
        const [, many, kind] = / with (\w+) ([a-z]+) counters on it$/.exec(away) || [];
        if (many) all.push({ do: "count", n: countOf(many), kind, on: { same: prior.length + all.length - 1 } });
        continue;
      }
      // "The owner of target permanent shuffles it into their library, then reveals the top card of their library."
      const [, whom1, then1] = /^the owner of (target [^,]+?) shuffles it into their library(?:, then (.+))?$/.exec(plain) || [];
      if (whom1) {
        const on = aimOf(whom1, { ...about, prior: [...prior, ...all] });
        if (!on?.target) return null;
        last = { from: prior.length + all.length };
        all.push({ do: "tuck", on });
        const also = then1 && /^If it's an? [a-z ]+ card, (?:they|that player) puts? [^.]+\.$/.test(sentences[i + 1] || "") ? " " + sentences[++i] : "",
          rest = then1 && ((!also && sentenceOf("its owner " + then1, { ...about, prior: [...prior, ...all] })) || [{ do: "hand", says: `Its owner ${then1}.${also}` }]);
        if (rest) all.push(...rest);
        continue;
      }
      /* "If it enters as a creature, it enters with an additional +1/+1 counter on it", of what only
       * comes back later. */
      const comesBack = made?.do === "later" && made.does[0].do === "raise" && prior.length + all.length - 1,
        adds = comesBack !== false && comesBack >= 0 && /^(?:if it enters as an? (\w+), )?(?:(?:it|each of them) enters with an additional|put a) (\S+) counter on it(?: if it's an? (\w+))?(?: and an additional (\S+) counter on it if it's an? (\w+))?$/.exec(plain);
      if (adds) {
        const [, as, one, first, two, second] = adds,
          count = (kind, sort) => ({ do: "count", n: 1, kind, on: { all: sort ? { types: [[capital(sort)]] } : {}, side: "any", zone: "among", among: { same: comesBack } } });
        made.does.push(count(one, as || first), ...(two ? [count(two, second)] : []));
        last = null;
        continue;
      }
      // What is told of somebody else, or of a moment still to come, goes on in the sentences after it.
      if (made?.do === "hand" && !made.if && made.hang == null && goesOn(made.says, plain)) {
        made.says += " " + capital(quotedIn(plain, about)) + ".";
        last = null;
        continue;
      }
      const [, next1] = (made?.do === "hand" && /^(?:Target opponent|That player) gains control of /.test(made.says) && /^when they do, (.+)$/.exec(plain)) || [];
      if (next1) plain = next1;
      const formed = all.findLast((each) => each.do === "become");
      if (formed && STILL.test(plain)) {
        delete formed.set;
        continue;
      }
      // One that comes back as another thing: "return it to the battlefield. It's an enchantment."
      const [, only] = (made?.do === "raise" && made.on && !made.hang && !made.if && /^it's an? (artifact|enchantment)$/.exec(plain)) || [];
      if (only) {
        all.push({ do: "become", on: made.on === "self" ? "self" : made.on.same != null ? made.on : { same: prior.length + all.length - 1 }, types: [capital(only)], set: true });
        continue;
      }
      // "Ragavan enters tapped and attacking.": the token that was just made.
      const joins = /^(.+?) enters? tapped and attacking(?: (?:that player|that opponent))?$/.exec(plain),
        token = joins && all.findLast((each) => !each.rider);
      if (token && /^(?:create|copy)$/.test(token.do) && (/^(?:it|they|(?:the|that|those) tokens?)$/i.test(joins[1]) || token.token?.name.toLowerCase().startsWith(joins[1].toLowerCase()))) {
        Object.assign(token, { tapped: true, attacking: true });
        all.push({ do: "hand", says: capital(plain) + ".", attacking: true, rider: true, ...(token.hang != null && { hang: token.hang }) });
        continue;
      }
      // What the token just made has: "They have "Sacrifice this token: Add {C}.""
      const [, told] = (made?.do === "create" && made.token.power && /^(?:it has|they have|the tokens? ha(?:s|ve)) «(\d+)»$/.exec(plain)) || [];
      if (told) {
        made.token.text = [made.token.text, about.quotes[told]].filter(Boolean).join("\n");
        continue;
      }
      const now = { ...about, prior: [...prior, ...all] },
        from = now.prior.length;
      // Of the first cards of the library X comes before the words that say what is done with them.
      const [wished] = /^(?:(?:If|When) you do|(?:Then )?[Ii]f [^,.]+), (?=(?:look at|reveal) the top |(?:reveal|exile) cards from the top )/.exec(sentences[i]) || [""],
        begins = wished ? capital(sentences[i].slice(wished.length)) : sentences[i],
        [, much, ofX, onward = ""] = (/^(?:Then,? )?(?:You may )?(?:look at the top|reveal the top|(?:reveal|exile) cards from|search your library) /i.test(begins) && /^(.*\bX\b.*?), where X is (.+?)(, (?:put|reveal|exile) .+)?\.$/.exec(begins)) || [],
        counted = much && measureOf(ofX, now),
        rows = [counted ? `${much}${onward}.` : begins, ...sentences.slice(i + 1)];
      if (counted) now.x = counted;
      // What is told in more than one sentence.
      const wide = wideOf(rows, now),
        // "If you do" before it hangs from the same as it would before anything else, and so does
        // a condition.
        [first, ...others] = (wide && wished && sentenceOf(lower(wished.replace(/^Then /, "")) + "shuffle", now, last)) || [],
        wish = first?.do === "ask" ? { hang: from, first } : first && !others.length && (first.hang != null || first.if) && { ...(first.hang != null && { hang: first.hang }), ...(first.not && { not: true }), ...(first.if && { if: first.if }) };
      if (wide && (!wished || wish)) {
        if (wish?.first) {
          const again = wideOf(rows, { ...now, prior: [...now.prior, first] });
          all.push({ ...first, says: sentences[i].replace(/^Then i/, "I") }, ...hung(again.items, from));
        } else all.push(...(wish ? wide.items.map((each) => (each.hang != null ? each : { ...each, ...wish })) : wide.items));
        last = { from };
        i += wide.used - 1;
        continue;
      }
      if (counted && !wished) plain = lower(rows[0].slice(0, -1));
      // "That player may pay {2}. If the player does, untap it.": what somebody else does is asked.
      const other = /^(any player|an opponent|target opponent|that player|defending player|they|(?:its|that [a-z]+'s|enchanted [a-z]+'s) controller) may (.+)$/.exec(plain),
        did = other && /^If (?:the player|that player|that opponent|an opponent|a player|they|no one|(?:its|that [a-z]+'s) controller) (?:does|do|doesn't|don't), (.+)\.$/.exec(sentences[i + 1] || "");
      if (did && !/\b(?:you|your)\b|~|\bthis \w+\b|\bcop(?:y|ies)\b/.test(other[2]) && !(/^(?:an|any|target)/.test(other[1]) && /\b(?:that player|they|their)\b/.test(did[1]))) {
        const ask = question(plain + ". " + sentences[i + 1].slice(0, -1), now),
          items = sentenceOf(did[1], { ...now, prior: [...now.prior, ask] });
        if (!items || items.instead || items[0].do === "ask") return null;
        all.push(ask, ...hung(items, from));
        last = { from: from + 1 };
        i++;
        continue;
      }
      // "Until end of turn, target creature gets +2/+2": the turn said first.
      const lasts = /^until end of turn, /.test(plain),
        [, before, x] = /^(.+?), where X is (.+)$/.exec(plain) || [];
      now.turn = lasts;
      // What the price was is said once, and "its power" after it is of the same.
      if (about.paid?.sacrifice?.n === 1) plain = plain.replace(/(the sacrificed creature's .+? equal to )its (power|toughness|mana value)\b/, "$1the sacrificed creature's $2");
      if (lasts) plain = plain.slice("until end of turn, ".length);
      if (x) {
        now.x = measureOf(x, beside(!/\b(?:target|another|each|creatures)\b/.test(before) && "self", now));
        plain = lasts ? before.slice("until end of turn, ".length) : before;
      }
      // "Target creature gets +X/+X until end of turn, where X is its power": it is pointed at first.
      const [, whom0, does0] = (x && !now.x && /^((?:another |other )?target [^,]*?(?:creature|permanent)(?: you control| an opponent controls| you don't control)?) ((?:gets?|deals?|gains [a-z ]+ and gets) .+)$/.exec(before)) || [];
      if (whom0) {
        const on = aimOf(whom0, now),
          next = on?.target && on.n === 1 && { ...now, prior: [...now.prior, { do: "point", on }] };
        if (!next || !(next.x = measureOf(x, next)) || next.x.says) return null;
        const list = sentenceOf("it " + does0, next);
        if (!list || list.instead) return null;
        all.push({ do: "point", on }, ...list);
        last = { from };
        continue;
      }
      // "Destroy all creatures, then create an X/X token, where X is the number of creatures destroyed this way."
      const [, one1, two1] = (x && !now.x && /^(.+?), then (.*\bX\b.*)$/.exec(before)) || [];
      if (one1 && !/\bX\b/.test(one1)) {
        const list = sentenceOf(one1, now),
          next = list && !list.instead && { ...now, prior: [...now.prior, ...list] },
          n = next && measureOf(x, next),
          rest = n && !n.says && sentenceOf(two1, { ...next, x: n });
        if (!rest || rest.instead) return null;
        all.push(...list, ...rest);
        last = { from };
        continue;
      }
      if (x && !now.x) return null;
      // "Create half X Food tokens, rounded up", "Round down each time."
      const [, way] = (now.x?.x && !now.x.half && /\bhalf X\b/.test(plain) && !/(?<!half )X\b/.test(plain) && (/, rounded (up|down)$/.exec(plain) || /^Round (up|down) each time\.$/.exec(sentences[i + 1] || ""))) || [];
      if (way) {
        if (!/, rounded \w+$/.test(plain)) i++;
        now.x = { ...now.x, half: way };
        plain = plain.replace(/\bhalf X\b/g, "X").replace(/, rounded \w+$/, "");
      }
      // "... where X is the number of artifacts you control. You gain X life.": it is still that one.
      if (!x && !now.x && worth && /\bX\b/.test(plain)) now.x = worth;
      // A row of a die has nothing to do with what the other ones did, and the ones that are not
      // known here are told, all of it, when it is the one that came.
      const [head] = /^if the result is [^,]+, /.exec(plain) || [],
        mine = head && JSON.stringify(askedIn(head.slice(3, -2), now));
      if (mine) now.prior = now.prior.map((each) => (each.if?.rolled && JSON.stringify(each.if) !== mine && !(each.on === "self" || each.on?.same != null) ? { do: "ask", says: "" } : each));
      let list = sentenceOf(plain, now, last);
      if (!list && head) {
        const first = capital(head),
          start = sentences.findIndex((each) => each.startsWith(first)),
          rows = sentences.filter((each) => each.startsWith(first)),
          asks = askedIn(head.slice(3, -2), now),
          // Where the ones of this row that were read begin.
          kept = all.findIndex((each) => each.if && JSON.stringify(each.if) === JSON.stringify(asks));
        if (!asks || (start !== i && kept < 0)) return null;
        if (kept >= 0) all.length = kept;
        all.push({ do: "hand", says: rows.map((each) => capital(each.slice(first.length))).join(" "), if: asks });
        last = null;
        i = start + rows.length - 1;
        continue;
      }
      if (!list) return null;
      // "If you do, each opponent may sacrifice one. For each opponent who doesn't, ...": of the same price.
      const { do: told0, hang: under } = all.at(-1) || {};
      if (told0 === "hand" && under != null && !all.at(-1).not && !list.instead && /^for each (?:of those|opponent who) /.test(plain)) list = list.map((each) => (each.do === "hand" && each.hang == null ? { ...each, hang: under } : each));
      const isPast = now.x?.on?.same != null && now.prior[now.x.on.same]?.do === "sacrifice";
      worth = x && !list.instead && list.every((each) => /^(?:burn|drain|treat|hurt|gain|lose)$/.test(each.do) || (isPast && /^(?:damage|draw)$/.test(each.do))) ? now.x : null;
      // The color that is chosen only sometimes: what is said of it goes with it.
      const chosen = / the chosen (?:color|type)/.test(plain) && !list.instead && all.findLast((each) => each.do === "name")?.if;
      if (chosen) list = list.map((each) => (each.if ? each : { ...each, if: chosen }));
      // What is only told keeps all of its words.
      if (x && !list.instead) list = list.map((each) => (each.do === "hand" && /\bX\b/.test(each.says) ? { ...each, says: each.says.replace(/\.$/, `, where X is ${x}.`) } : each));
      if (list.instead) {
        all.splice(last.from - prior.length, Infinity, ...list.instead);
        last = null;
      } else {
        all.push(...list);
        if (!about.x && list.some((each) => each.do === "pay" && each.n)) about.x = { x: true };
        // After "If ..., you may ..." it is about what may be done, and not about the condition.
        const wish = list.findLastIndex((each) => each.may && each.hang == null);
        last = { from: list[0].do === "ask" && list.length > 1 ? from + 1 : from, ...(wish > 0 && list.slice(wish + 1).every((each) => each.hang === from + wish) && { may: from + wish }) };
      }
    }
    if (arrives) {
      const at = all.findLastIndex((each) => /^(?:raise|dig|until|search)$/.test(each.do));
      if (at < 0) return null;
      all[at] = { ...all[at], ...(all[at].says && { says: all[at].says.replace(/( the battlefield.*? tapped)/, "$1 and attacking") }), attacking: true };
      all.push({ do: "hand", says: arrives, attacking: true, hang: prior.length + at, if: { on: { same: prior.length + at }, fits: {} }, rider: true });
    }
    all = pointedFirst(all, prior.length);
    all = all && settled(all, prior.length);
    if (!all) return null;
    // Who casts it or pays for it has said yes already, but not to what the card asks for.
    const may = !prior.length && !about.lines && all[0].may && !(all[0].do === "ask" && (about.spell || about.begun));
    // What may be done again is asked about each time.
    if (may && !all.some((each) => each.do === "repeat") && all.every((each, i) => !i || (each.hang != null && !each.not))) {
      // What is optional is all of it, and one yes at the start is for the whole.
      const [{ may: _, says, ...first }, ...rest] = all,
        isPaid = isPrice(first) && !first.who && !isPlayer(first.on) && rest.some((each) => each.hang === 0 && !each.joint);
      all = [isPaid ? { ...first, must: true } : first, ...rest.map(({ hang, joint, ...each }) => (hang && !joint ? { ...each, hang } : joint || isPaid ? each : { ...each, hang }))];
    }
    // "Creatures destroyed this way can't be regenerated", told after something else.
    all.forEach((each, i) => each.do === "hand" && /\bcan't be regenerated\b/.test(each.says) && all.slice(0, i).forEach(buried));
    const does = named(all.map(({ joint, tail, shared, rider, ...each }) => each), about);
    if (once && !may && does.filter((each) => each.may).length !== 1) return null;
    return { does, ...(may && !does[0].may && { may: true }), ...(turn && { turn }), ...(once && { once }) };
  }
  /* Whether a sentence only goes on with what was told before it: what the others do next, or what
   * the tokens of another moment are like. Nothing in it is of the person. */
  const THEIR_OWN = /^(?:(?:Then )?[Ee]ach (?:opponent|other player)|Its (?:controller|owner)|Target (?:player|opponent)|That player|Choose 1, 2, or 3 at random|Separate|Exile (?:all cards from|the top (?:\w+ )?cards? of) target (?:player|opponent)'s library|Look at the top (?:\w+ )?cards? of target (?:player|opponent)'s library)\b/;
  function goesOn(told, plain) {
    if (/^(?:Whenever|When) [^.]+ this turn, create [^.]+\.$/.test(told)) return /^(?:sacrifice|exile) (?:it|them|those tokens) at the beginning of the next end step$|^those tokens have «\d+»$/.test(plain);
    if (/, then create [^.]+ for each [^.]+\.$/.test(told) && /^At the beginning of /.test(told)) return /^(?:those tokens|they) have «\d+»$/.test(plain);
    if (/^You may copy the exiled card\.$/.test(told)) return /^if you do, you may cast the copy\b/.test(plain);
    if (!THEIR_OWN.test(told) || / you (?!may put that card on the bottom of that player's library$|may (?:play|cast|spend) )|\byour\b(?! next turn)/.test(" " + plain)) return false;
    return /^(?:then )?(?:they|that player|that opponent) |^if they (?:do|don't), (?:they|that player) |^you may put that card on the bottom of that player's library$/.test(plain) || (/library/.test(told) && /^(?:choose one of them|(?:then )?put the exiled cards that weren't cast this way on the bottom of that library.*|(?:until [^,]+, )?you may (?:play|cast) (?:that card|up to X [a-z/ ]+ from among (?:them|cards exiled this way))(?:,? .+)?)$/.test(plain));
  }
  function buried(each) {
    if (each.do === "destroy" || each.do === "damage") each.final = true;
    for (const { does } of each.list || []) does?.forEach(buried);
  }
  // The words that the person reads have the name of the card, and so have those of its token.
  // What was between quotes goes back to its place, and has the full stop of the sentence inside.
  const named = (value, about) =>
    !about.name || !value || typeof value !== "object" ? value : Array.isArray(value) ? value.map((each) => named(each, about)) : Object.fromEntries(Object.entries(value).map(([key, each]) => [key, (key === "says" || key === "text") && typeof each === "string" ? wordsOf(each, about) : named(each, about)]));
  const wordsOf = (text, about) => (about.quotes?.length ? quotedIn(text, about).replace(/\."\.$/, '."') : text).split("~").join(about.name);
  // The things of a whole text, or nothing when a part of it makes no sense by itself.
  function settled(all, before) {
    if (!all.length || !all.every(({ n, do: what }) => typeof n !== "number" || (what === "count" ? n && Math.abs(n) <= 100 : n > 0 && n <= (what === "drain" ? 1000 : 100)))) return null;
    // What a table under it does with the number is not known here.
    if (all.some((each, i) => each.do === "roll" && !(all.length === 1 && !before && each.sides === 2) && !new RegExp(`"(?:made|same)":${before + i}\\b`).test(JSON.stringify(all)))) return null;
    // What is paid buys something.
    if (all.some((each, i) => /^(?:pay|ask)$/.test(each.do) && !(each.may && all.some((other) => other.hang === before + i && !other.joint)))) return null;
    return all;
  }
  // Whether there is something in it that the table does.
  // "Each player sacrifices the rest. Create a token for each creature your opponents control.": the
  // person does the first part, and until then the table would count the ones that are to go.
  const isEarly = (does) => {
    const at = does.findIndex((each) => each.do === "hand" && /\bsacrifices?\b/i.test(each.says));
    return at >= 0 && does.slice(at).some(({ n }) => n?.count && !n.zone);
  };
  const isDone = (does) => does.some((each) => !/^(?:hand|point|name|pay|roll|ask|repeat)$/.test(each.do));
  const REVEALED = /^target (?:opponent|player) reveals their hand(?: and you|\. you) (?:may )?choose [^.]+?(?: from it| from among them)?\. (?:that player discards (?:that card|those cards)|exile (?:that card|those cards))\.$|^target (?:opponent|player) reveals their hand\. you choose [^.]+? from it(?: with [^.]+?)? and exile that card\.$/i;
  const ARRIVES = /^(.+ (?:onto|to) the battlefield(?: under your control)?) tapped and attacking( (?:that player|that opponent|defending player)(?: or a planeswalker they control)?)?(?= and the rest | with an? [^ ]+ counter |, where X is |\.$)/;
  // The cards of the library, that take a sentence to look at and another to say where they go.
  function wideOf(sentences, about) {
    // The hand of somebody else is not here: who plays asks for all of it.
    for (const used of [3, 2]) {
      const text = sentences.slice(0, used).join(" ");
      if (sentences.length >= used && REVEALED.test(text)) return { items: [{ do: "hand", says: capital(text) }], used };
    }
    for (const used of [3, 2, 1]) {
      const items = sentences.length >= used && togetherOf(sentences.slice(0, used).join(" "), about, used);
      if (items) return { items, used };
    }
    // Somebody else chooses what goes where: the two halves of what was found are looked for apart.
    const four = sentences.slice(0, 4).join(" ").replace(/, then shuffle\.( .+)?$/, ". Then shuffle.$1"),
      [whole, upTo, all, what, who, few, chosen, rest] =
        /^Search your library for (up to )?(three|four) ((?:[a-z]+ )?cards(?: with different [a-z]+)?) and reveal them\. (Target opponent|An opponent) chooses (one|two)(?: of those cards)?\. (Put (?:the chosen cards|that card) into your (?:hand|graveyard)|Shuffle the chosen cards into your library) and (?:put )?the rest (into your (?:hand|graveyard)|onto the battlefield tapped)\.(?: Then shuffle\.)?/.exec(four) || [];
    if (whole) {
      const n = countOf(few),
        half = (many, to) => searchOf(`search your library for ${upTo || ""}${many === 1 ? "a" : ["two", "three"][many - 2]} ${many === 1 ? what.replace(/cards/, "card") : what}, put ${many === 1 ? "it" : "them"} ${to}, then shuffle`.replace("up to a ", "a "), about),
        list = [/^Shuffle/.test(chosen) ? [] : half(n, /hand/.test(chosen) ? "into your hand" : "into your graveyard"), half(countOf(all) - n, rest)];
      // They stay in the library when that is where the chosen ones go.
      if (list.every((each) => each)) return { items: [{ do: "hand", says: `Show ${upTo || ""}${all} ${what}, and ${lower(who)} chooses ${few} of them.` }, ...list.flat()], used: / [Tt]hen shuffle\.$/.test(sentences[2]) || /^Shuffle/.test(chosen) ? 3 : 4 };
    }
    for (let used = Math.min(5, sentences.length); used; used--) {
      const text = sentences.slice(0, used).join(" "),
        [, may, rest] = /^(?:Then,? )?(you may )?(.+)$/i.exec(text),
        at = about.prior.length;
      if (!/^(?:look at the top|reveal the top|reveal cards from|exile cards from|search your)/i.test(rest)) return null;
      const plain = lower(rest),
        item = digOf(plain.replace(/^(look at the top [^.]+)\. if you do, /i, (whole, first) => (may ? first + ". " : whole)), about) || (/^If you (?:don't |didn't )?put /.test(sentences[used] || "") && topOf(plain, about)) || untilOf(plain, about) || (used > 1 && searchOf(oneSearch(plain), about));
      if (item) return { items: may ? optional([item].flat(), at, rest.replace(/\.$/, "")) : [item].flat(), used };
    }
    return null;
  }
  /* What takes more than one sentence to say and is one thing. What everybody does with their own
   * the person does here, and the others are told. */
  function togetherOf(text, about, used) {
    const at = about.prior.length,
      told = (words) => ({ do: "hand", says: capital(words) });
    // "Each player chooses a creature they control. Destroy the rest."
    const [, one, two] =
        /^Each player (chooses|puts an? \S+ counter on) ([^.]+?) they control(?: with total [a-z ]+ \d+ or less)?(?:,? (?:and|then)) sacrifices (?:the rest|all other creatures they control)\.$/.exec(text) ||
        /^Each player (chooses) ([^.]+?) they control\. Destroy the rest\.$/.exec(text) ||
        /^For each player, (?:you )?(choose) ([^.]+?) that player controls\. (?:Then )?[Ee]ach player sacrifices all [a-z]+ they control not chosen this way\.$/.exec(text) ||
        [],
      [, sorts, left] = /^For each player, you choose from among the permanents that player controls (an? [^.]+)\. Then each player sacrifices all other (nonland permanents) they control\.$/.exec(text) || [];
    if (one || sorts) {
      const on = one && aimOf(two + " you control", about, { choose: "any" }),
        // What one of each is, the person knows.
        kind = sorts ? thingOf(left, null, true)?.kind : on?.choose,
        [, total] = /( with total [a-z ]+ \d+ or less)/.exec(text) || [],
        [, counter] = /^Each player puts an? (\S+) counter on /.exec(text) || [];
      if (!kind || (one && (!on.choose || on.zone || on.other))) return null;
      return [
        { do: "point", on: sorts ? { choose: { ...kind, loose: [sorts] }, side: "mine", n: sorts.split(/, and |, /).length, upTo: true } : { ...on, side: "mine", ...(total && { choose: { ...kind, loose: [total.trim()] } }) } },
        ...(counter ? [{ do: "count", n: 1, kind: counter, on: { same: at } }] : []),
        { do: / Destroy the rest/.test(text) ? "destroy" : "sacrifice", on: { all: kind, side: "mine", apart: at } },
        told(text.replace(/^Each player/, "Each other player").replace(/^For each player/, "For each other player").replace(/(?<=\. )(?:Then e|E)ach player sacrifices/, "Each of them sacrifices")),
      ];
    }
    /* "Put it onto the battlefield tapped if it's a land card. Otherwise, put it into your hand.": one
     * search for each of the places. */
    const [, sought, tapped = "", sort] = /^Search your library for an? (.+? card)(?: and|,) reveal it\. Put it onto the battlefield( tapped)? if it's an? ([a-z]+) card\. Otherwise, put it into your hand\. Then shuffle\.$/.exec(text.replace(/(?<=hand\.)$/, " Then shuffle.")) || [],
      [, other, asked, sleeps = ""] = /^Search your library for an? (.+? card)(?: and|,) reveal it\. If ([^.]+?), you may put (?:it|that card) onto the battlefield( tapped)?\. If you don't put the card onto the battlefield, put it into your hand\.$/.exec(text) || [];
    if ((sought || other) && used === 3) {
      const look = (what, to) => searchOf(`search your library for a ${what}, ${to}, then shuffle`, about),
        there = look(sought ? sort + " card" : other, "put it onto the battlefield" + (tapped || sleeps)),
        hand = look(sought || other, "reveal it, put it into your hand");
      if (there?.do !== "search" || hand?.do !== "search") return null;
      if (sought) hand.kind = { ...hand.kind, without: [...(hand.kind.without || []), capital(sort)] };
      return [{ do: "either", list: [{ says: sought ? `${capital(sort)} card` : `Put it onto the battlefield${sleeps} if ${asked}`, does: [there] }, { says: sought ? "Another card" : "Put it into your hand", does: [hand] }] }];
    }
    // "Each player looks at the top five cards of their library and may reveal ... from among them."
    const [, many, some, rest] = /^Each player looks at the top (\w+) cards of their library and may reveal ([^.]+) from among them\. Each player puts the cards they revealed this way into their hand and the rest ([^.]+)\.$/.exec(text) || [];
    if (many) {
      const pair = /^an? (.+? card) and\/or an? (.+? card)$/.exec(some),
        kinds = pair?.slice(1).map((each) => thingOf(each)?.kind.types);
      if (!kinds?.every(Boolean) || !countOf(many) || !/^on the bottom of their library/.test(rest)) return null;
      return [{ do: "dig", n: countOf(many), take: { kind: { types: kinds.flat(), loose: [some] }, n: 2, upTo: true }, to: "hand", ...restOf(rest.replace("their", "your")), reveal: true }, told(text.replace(/Each player/g, "Each other player"))];
    }
    // "Each player chooses a creature type", of which the table knows the one of the person.
    if (/^Each player chooses a creature type\. Each player returns all creature cards of a type chosen this way from their graveyard to the battlefield\.$/.test(text))
      return [{ do: "name", what: "type" }, { do: "raise", on: { all: { types: [["Creature"]], chosen: { what: "type", pick: at } }, side: "mine", zone: "graveyard" } }, told(text.replace(/^Each player/, "Each other player"))];
    const [, kept] = /^Each player chooses an? ([a-z ]+) they control\. Return all \1s not chosen this way to their owners' hands\. Then you draw a card for each opponent who [^.]+\.$/.exec(text) || [],
      all = kept && aimOf(`a ${kept} you control`, about, { choose: "any" });
    if (all?.choose) return [{ do: "point", on: all }, { do: "bounce", on: { all: all.choose, side: "mine", apart: at } }, told(text.replace(/^Each player/, "Each other player"))];
    // One card after another, for as long as none of them is taken.
    const [, same] = /^Exile the top card of your library\. You may (put that card into your hand) unless it has the same name as another card exiled this way\. Repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first\.$/.exec(text) || [];
    if (same && !at) return [{ do: "exile", n: 1 }, { do: "recall", on: { same: 0 }, may: true, says: text.split(". ")[1] + "." }, { do: "repeat", since: 0, hang: 1, not: true, may: true, says: text.split(". ")[2] }];
    const [, deep] = /^Look at the top (\w+) cards of target player's library, then put them back in any order\. You may have that player shuffle\.$/.exec(text) || [];
    if (deep && countOf(deep)) return [{ do: "either", list: [{ says: "You", does: [{ do: "look", how: "order", n: countOf(deep) }, { do: "shuffle", may: true, says: "Shuffle your library." }] }, { says: "Another player", does: [told(text)] }] }];
    const [, shown] = /^Reveal a card from your hand or the top card of your library\. If you reveal an? ([a-z]+ card) this way, put it onto the battlefield\.$/.exec(text) || [],
      bare = shown && thingOf(shown);
    if (bare) {
      return [{ do: "either", list: [{ says: "From your hand", does: [{ do: "raise", on: { choose: bare.kind, side: "mine", zone: "hand", n: 1 } }] }, { says: "The top card of your library", does: [{ do: "dig", n: 1, take: { kind: bare.kind, n: 1, all: true }, to: "battlefield", rest: "top", reveal: true }] }] }];
    }
    const [, both] = /^Choose two target players\. Each of them searches their library for (.+), then shuffles and puts that card on top\.$/.exec(text) || [],
      item = both && searchOf(`search your library for ${both}, then shuffle and put that card on top`, about);
    if (item?.do === "search") return [{ do: "point", on: { target: "player", n: 2, upTo: true } }, { ...item, who: { same: at } }, told(text.slice(text.indexOf("Each of them")))];
    // "That player simultaneously sacrifices the artifact and returns the artifact card".
    const [, sold] = /^Choose target ([a-z]+) a player controls and target \1 card in that player's graveyard\. If both targets are still legal as this ability resolves, that player simultaneously sacrifices the \1 and returns the \1 card to the battlefield\.$/.exec(text) || [];
    if (sold) {
      const target = { types: [[capital(sold)]] };
      return [
        { do: "point", on: { target, side: "any", n: 1 } },
        { do: "point", on: { target: { ...target, loose: ["in that player's graveyard"] }, side: "any", zone: "graveyard", n: 1 } },
        { do: "sacrifice", on: { same: at } },
        { do: "raise", on: { same: at + 1 }, owner: true },
      ];
    }
    return null;
  }
  /* Whether a moment comes too late, or too soon, for what is done. A card that left has nowhere to
   * put a counter, and can only go somewhere from the graveyard. The table hears of an attack with
   * its damage, too late for a counter, and most times of the upkeep with the card of the turn already
   * drawn, too late for what is on top and for the hand as it was. */
  function isLate(what, self, does, side) {
    const some = (how) => does.some((each) => how.test(each.do)),
      gone = self && (what === "dies" || what === "leaves" || what === "sacrificed");
    // One that came back is there for what is said of it next.
    const back = does.findIndex(({ do: way, on }) => way === "raise" && on === "self");
    if (gone && does.some(({ do: way, on, onto }, i) => way === "explore" || (on === "self" && !/^(?:raise|recall|exileIt|tuck|copy)$/.test(way) && !(way === "become" && back >= 0 && i > back)) || onto === "self")) return true;
    if (what === "leaves" && does.some(({ do: way, on, to }) => (way === "send" && !on && typeof to !== "number") || (on === "self" && /^(?:raise|recall|exileIt)$/.test(way)))) return true;
    // The attack of the others is told before its damage.
    if (what === "attacks" && side !== "theirs" && (does.some((each) => each.attacking) || some(/^(?:count|explore|bolster|amass|send|pump|give|become|double|phase|flip|proliferate)$/))) return true;
    return what === "upkeep" && (some(/^(?:mill|look|exile|explore|search|discard|dig|until|reveal|discover|manifest|put)$/) || /"zone":"hand"/.test(JSON.stringify(does)));
  }
  // The things several texts do, one after the other, each still pointing at its own, and at what
  // was paid with when the price came first.
  const PAID = { sacrifice: "sacrifice", discard: "discard", exile: "exileIt", bounce: "bounce", tapOther: "tap", clear: "clear", exileTop: "exile", mill: "mill" };
  function joined(lists) {
    const shift = (value, all) => {
      if (Array.isArray(value)) return value.map((each) => shift(each, all));
      if (!value || typeof value !== "object") return value;
      const at = value.paid ? all.findIndex((each) => each.must && each.do === PAID[value.paid]) : -1;
      if (at >= 0) return { same: at };
      // How many of them it was paid with.
      const by = value.made?.paid ? all.findIndex((each) => each.must && each.do === PAID[value.made.paid]) : -1;
      if (by >= 0) return { ...value, made: by };
      return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, PLACED.has(key) && typeof each === "number" ? each + all.length : shift(each, all)]));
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
        .replace(/» (?=[A-Z])/g, "». ")
        .replace(/» (?=where X is )/g, "», ")
        // "Exile Blood for the Blood God!", whose name ends the sentence.
        .replace(/~$/, /[!?.]$/.test(name) ? "~." : "~")
        // What is missing for a hand of so many cards.
        .replace(/(\byou have fewer than (\w+) cards in hand, draw cards equal to )the difference(?=\.)/, "$1$2 minus the number of cards in your hand")
        .trim()
    );
  }
  // The lines of a text, without what only reminds of a rule.
  const linesOf = (text) =>
    rolledIn((text || "").replace(/\s*\([^)]*\)/g, ""))
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  // The rows of a die, "10—19 | Draw two cards.", as sentences of the line that rolls it.
  function rolledIn(text) {
    const row = ([, least, most, up, does]) =>
      does
        .split(/(?<=[.»"]) (?=[A-Z])/)
        .map((each) => ` If the result is ${least}${up ? " or more" : most ? " to " + most : ""}, ${/^(?:This|Look|When|If|Its|Their|They|Any|Reveal|Attach|Target|Each|Another|You|Create|Draw|Return|Put|Exile|Destroy|Tap|Untap|It|That|Those|Until|Search|Scry|Creatures|Discard|Sacrifice|Copy|Choose|All|Up|Add|Mill|Gain)\b/.test(each) ? lower(each) : each}`)
        .join("");
    // The rows of a level are written in the same way.
    return text.replace(/(\b[Rr]oll an? d\d+[^\n]*)((?:\n\d+(?:—\d+|\+)? \| [^\n]+)+)/g, (_, rolls, all) => {
      // "Create two of those tokens", which are the ones of a row before.
      const [, what, more = ""] = /\bcreate an? ([^.\n]*?\btoken)( with [^.\n]+?)?(?= and |[.,])/i.exec(all) || [],
        rows = what ? all.replace(/\b([Cc]reate) (two|three|four|five) of those tokens\b/g, (_, verb, many) => `${verb} ${many} ${what}s${more}`) : all;
      return rolls + [...rows.matchAll(/\n(\d+)(?:—(\d+)|(\+))? \| (.+)/g)].map(row).join("");
    });
  }

  /* ---- An instant or a sorcery ---- */

  /* A word before the ability that says nothing of its own ("Landfall — Whenever..."). */
  const SAYS_NOTHING =
    /^(Landfall|Alliance|Constellation|Eerie|Heroic|Enrage|Inspired|Magecraft|Raid|Morbid|Survival|Valiant|Rally|Flurry|Void|Celebration|Battalion|Pack tactics|Eminence|Lieutenant|Coven|Corrupted|Revolt|Delirium|Threshold|Metalcraft|Hellbent|Ferocious|Formidable|Repartee|Infusion|Opus|Disappear|Paradox|Vivid|Domain|Parley) — /,
    // The same before what a spell does, which always tells the condition as well.
    NAMES = /^(?:Tempting [Oo]ffer|Join forces|Sweep|Strange new worlds|Spell mastery|Fateful hour|Addendum|Adamant|Undergrowth|Converge|Fathomless descent|Descend \d+) — /;
  const SIGNS = "((?:\\{[^}]+\\})+)";
  /* What only matters before it resolves: what it costs, when and from where it is cast. A price
   * that changes what the spell does is told by the spell itself, which is then not read. The
   * ones that change it with no word more, as overload and storm, are read before these. */
  const COST = "(?: |—).+",
    ASIDES = [
      /^As an additional cost to cast this spell, .+\.$/,
      /^(?:This spell|~) (?:can't be countered|can't be copied|costs .+ (?:less|more) to cast.*)\.$/,
      /^(?:You may cast (?:this spell|~) (?:as though it had flash|without paying its mana cost).*|If .+, you may cast this spell without paying its mana cost|(?:If .+, )?[Yy]ou may .+ rather than pay this spell's mana cost(?: if .+)?)\.$/,
      /^(?:This spell|~) has flash as long as .+\.$/,
      /^(?:Cast this spell only .+|Spend only .+ mana on X)\.$/,
      /^(?:Convoke|Delve|Improvise|Undaunted|Assist|Devoid|Split second|Retrace|Jump-start|Flash|Aftermath|Ascend|Fuse|Compleated|Changeling|Cascade, cascade|Epic)$/,
      new RegExp(`^(?:Flashback|(?:[A-Za-z]+ )?[A-Za-z]*[Cc]ycling|Affinity for|Foretell|Madness|Miracle|Suspend|Plot|Emerge|Spectacle|Surge|Prowl|Freerunning|Evoke|Escape|Harmonize|Mayhem|Disturb|Transmute|Splice onto|Escalate|Dredge|Waterbend|Awaken|Forecast|Web-slinging)${COST}$`),
      /^When you cycle (?:this card|~), .+$/,
      // What sets off from the graveyard is for the person to remember.
      /^(?:When|Whenever|At the beginning of) [^:•]*\b(?:return|exile) this card from your graveyard\b[^:•]*$/,
      /^Strive — This spell costs \{.+\} more to cast for each target beyond the first\.$/,
      /^A deck can have .+$/,
      // What is done with the card itself, from the hand or from the graveyard, is an ability apart (`pressesOf`).
      /^(?:[^:«•]+, )?(?:[Dd]iscard this card|[Ee]xile this card from your graveyard)(?:, [^:«•]+)?: .+$/,
      /^You may cast (?:this card|~) from your graveyard(?: (?:as long as|if) .+)?\.$/,
      /^When you cast this spell, copy it for each time you've cast your commander from the command zone this game\.(?: You may choose new targets for the copies\.)?$/,
      // Copies of it, or other spells, that come while it is being cast.
      new RegExp(`^(?:Cascade|Conspire|Demonstrate|Gravestorm|(?:Casualty|Ripple) .+|(?:Recover|Reinforce|Sneak|Beam me up|Surge)${COST})$`),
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
      // Only an ability can be used again.
      "Choose one that hasn't been chosen —": [1, 1, "game"],
      "Choose one that hasn't been chosen this turn —": [1, 1, "turn"],
      Spree: [1, Infinity],
      Tiered: [1, 1],
    },
    MODES = { "both": [2, 2], "both instead": [2, 2], "any number instead": [1, Infinity], "one or more instead": [1, Infinity], "two instead": [2, 2], "any number": [1, Infinity] },
    /* The ones that the person may pay for besides, and the words with which the spell then asks
     * whether they did. */
    ASKS = [
      ["kicker", new RegExp(`^Kicker(?: |—)(.+?)\\.?$`), "this spell was kicked"],
      ["bargain", /^Bargain$/, "this spell was bargained"],
      ["gift", /^Gift an? (.+)$/, "the gift was promised"],
      ["teamwork", /^Teamwork (\d+)$/, "this spell was cast using teamwork"],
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
    LED = /^Choose one\. If you control a commander as you cast this spell, you may choose both instead\.$/,
    // And the same of anything else that it can see.
    MORE_IF = /^Choose one\. If (.+?)(?: as you cast this spell)?, you may choose (?:both|two) instead\.$/,
    // "You may choose the same mode more than once."
    REPEATED = /^Choose (two|three|four)\. You may choose the same mode more than once\.$/,
    // What takes the place of the line before it, or adds to it, when something is so.
    RIDER = /^(?:That (?:creature|card|spell)|It|~|Add|Copy|Counter that|Return that|Destroy that|Create|If [^,]+,) .*\b(?:instead|also)\b/;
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
      // What only comes when it was not paid for: "If the gift wasn't promised, you lose 2 life."
      const [, unless] = (!found && new RegExp(`^(?:Then )?[Ii]f ${asks.replace(/ was /, " wasn't ")}, (.+)\\.$`).exec(sentence)) || [];
      if (unless && asks.includes(" was ")) {
        if (/ instead\b/.test(unless)) return null;
        found = true;
        base.push(capital(unless) + ".");
        continue;
      }
      // "If the gift was promised and that creature isn't legendary, create a token"
      const [, also, then] = new RegExp(`^(?:Then )?[Ii]f ${asks} and (.+?), (.+)\\.$`).exec(sentence) || [];
      if (also && !found && !/ instead\b/.test(then)) {
        found = "more";
        paid.push(`If ${also}, ${then}.`);
        continue;
      }
      // "Search your library for up to three basic Forest cards instead of two."
      const [, most, than] = new RegExp(`^(?:Then )?[Ii]f ${asks}, search your library for up to (three|four|five) .+ instead of (one|two|three)\\.$`).exec(sentence) || [];
      if (most && !found && paid.length) {
        const at = paid.findIndex((each) => each.startsWith(`Search your library for up to ${than} `));
        if (at < 0) return null;
        found = true;
        paid[at] = paid[at].replace(` up to ${than} `, ` up to ${most} `);
        continue;
      }
      const first = new RegExp(`^(?:Then )?[Ii]f ${asks}, (.+)\\.$`).exec(sentence),
        last = !first && new RegExp(`^(.+?) if ${asks}\\.$`).exec(sentence);
      if (first) said = first[1];
      else if (last && (/ instead$/.test(last[1]) || /^(?:That creature|It) also /.test(last[1]))) said = last[1];
      // "Put a +1/+1 counter on it if the gift was promised."
      else if (last && !/ (?:if|unless) /.test(last[1])) said = last[1];
      if (said == null) {
        base.push(sentence);
        paid.push(sentence);
        continue;
      }
      const instead = /^instead |,? instead$| instead(?= of | until )/.test(said),
        plain = capital(said.replace(/^instead |,? instead$/, "").replace(/^it also deals /, base.concat(paid).some((each) => /~ deals /.test(each)) ? "~ deals " : "$&").replace(/(^|[ ,])also (?=(?:gains?|gets?|has|have|loses?|discards?|draws?|deals?|creates?)\b)/, "$1"));
      // Of two that ask, nobody knows which of them the second one is about, unless both only add to it.
      if (found && (instead || found !== "more")) return null;
      found = instead ? true : "more";
      if (!instead) {
        paid.push(plain + ".");
        continue;
      }
      if (/ instead\b/.test(plain)) return null;
      const old = paid.at(-1),
        // "Counter that spell instead.", of one that may be paid for.
        [, stopped, price] = /^(Counter that spell)( unless its controller pays \{\d+\})?$/.exec(plain) || [],
        [, twice] = /^Copy that spell (twice|three times)$/i.exec(plain) || [],
        // "Destroy that creature if it has mana value 4 or less instead", of the one pointed at before.
        [, does, whom, rest] = /^([A-Z][a-z]+) that ([a-z]+)( .+)?$/.exec(plain) || [],
        many = /^(?:create|draw) (\w+) (?:of those tokens|cards?)$/i.exec(plain),
        hurt = /^(?:it|~|this spell) deals (\d+|X|twice X) damage(?: to (?:it|that (?:creature|permanent|player|target)|each of them|(each .+)))?$/i.exec(plain),
        gets = /^(?:it|that creature|they|those creatures) (gets? [+-]\S+(?:(?: and gains? [a-z ,]+?)? until end of turn)?)$/i.exec(plain),
        // "Return it to your hand. If this spell was kicked, instead put that card onto the battlefield."
        [, onto] = /^(?:put|return) that card (?:from your graveyard )?((?:on)?to the battlefield(?: tapped)?)$/i.exec(plain) || [];
      if (!old) return null;
      // "That player discards four cards instead": the same with another number.
      const [, verb, many1, what1] = /^That player (discards|draws|loses|mills|sacrifices) (\w+) (.+)$/.exec(plain) || [],
        [, whose, , after] = (verb && new RegExp(`^(Target (?:player|opponent) ${verb}) (\\w+)( .+)$`).exec(old)) || [];
      if (verb) {
        if (!whose || after.replace(/s?\.$/, "") !== " " + what1.replace(/s$/, "")) return null;
        paid[paid.length - 1] = `${whose} ${many1} ${what1}.`;
        continue;
      }
      const aimed = does && new RegExp(`^${does} (target [^.]*?\\b${whom})(?= |\\.)`).exec(old);
      if (stopped) {
        if (!/^Counter target .+ unless its controller pays \{\d+\}\.$/.test(old)) return null;
        paid[paid.length - 1] = old.replace(/ unless its controller pays \{\d+\}\.$/, (price || "") + ".");
      } else if (twice) {
        if (!/^Copy target [^.]+\.$/.test(old)) return null;
        paid[paid.length - 1] = old.replace(/\.$/, ` ${twice}.`);
      } else if (hurt) {
        if (!/ deals (?:\d+|X) damage/.test(old) || (hurt[2] && !old.endsWith(` damage to ${hurt[2]}.`))) return null;
        paid[paid.length - 1] = old.replace(/ deals (?:\d+|X) damage/, ` deals ${hurt[1]} damage`);
      } else if (gets) {
        if (!/ gets? [+-]\S+ until end of turn/.test(old)) return null;
        paid[paid.length - 1] = old.replace(/ gets? [+-]\S+(?: until end of turn)?/, " " + gets[1]);
      } else if (onto && / to your hand\.$/.test(old)) {
        paid[paid.length - 1] = old.replace(/ to your hand\.$/, ` ${onto.replace(/^onto/, "to")}.`);
      } else if (onto) {
        return null;
      } else if (whom) {
        // "It deals 3 damage to target creature. ... destroy that creature instead."
        const [, hit] = (!aimed && /^(?:Destroy|Exile)$/.test(does) && new RegExp(`^~ deals \\S+ damage to (target [^.]*?\\b${whom})\\.$`).exec(old)) || [];
        if (!aimed && !hit) return null;
        paid[paid.length - 1] = `${does} ${aimed?.[1] || hit}${rest || ""}.`;
      } else if (many && /of those tokens/.test(plain)) {
        if (!/^Create (?:an?|two|three|four|five|six) (?:.+ )?token/.test(old)) return null;
        paid[paid.length - 1] = old.replace(/^Create \w+ /, `Create ${many[1]} `).replace(/ token(?!s| creature)/, " tokens").replace(/ that's a copy /, " that are copies ");
      } else if (/^(?:It|They|That [a-z]+|Those [a-z]+)\b/.test(plain) && /\btarget\b/.test(old)) return null;
      else if (paid.length === 1) paid[0] = plain + ".";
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
    /(?:^|\. )(?:That creature|It) also .+? if (.+?)\./,
  ];
  // What has to be so for a part of the words of a spell, when the table can check it.
  function forkIn(line) {
    for (const how of CONDITIONS) {
      const [, said] = how.exec(line) || [];
      if (!said || /^you do$|this spell (?!was cast from )|this way|\bgift\b|^that\b|^it\b/.test(said)) continue;
      const condition = conditionOf(said, { itself: () => false });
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
      // Where the card goes afterwards, and what may be done with it from there on.
      if (!modes && /^(?:Cipher|Paradigm)$/.test(line)) {
        if (line === "Paradigm") does.push({ do: "exileIt", on: "self" });
        does.push({ do: "hand", says });
        continue;
      }
      if (modes && /^[•+] /.test(line)) {
        const [, price, said] = /^\+ ((?:\{[^}]+\})+) — (.+)$/.exec(line) || /^• [^—]+ — ((?:\{[^}]+\})+) — (.+)$/.exec(line) || [, null, line.slice(2).replace(/^[A-Z][^—.:]{1,40} — /, "")],
          read = doesOf(said, about);
        modes.list.push({ says: says.slice(2), does: read?.does || null, ...(read?.may && { may: true }), ...(price && { cost: { mana: price } }) });
        continue;
      }
      // "{P}{P} — Exile target nonland permanent.": a mode that is worth two of what there is to choose with.
      const [, worth, most] = /^(Choose up to five \{P\} worth of modes)\. You may choose the same mode more than once\.$/.test(line) ? [null, 5, 5] : [];
      if (worth) {
        if (modes || may || does.length > prior.length) return null;
        modes = { least: 1, most, worth, list: [] };
        continue;
      }
      const [, pays, gives] = (modes?.worth && /^((?:\{P\})+) — (.+)$/.exec(line)) || [];
      if (pays) {
        const read = doesOf(gives, about),
          each = { says, does: read?.does || null, ...(read?.may && { may: true }), worth: pays.length / 3 };
        modes.list.push(...Array(Math.floor(modes.worth / each.worth)).fill(each));
        continue;
      }
      const [, chosen] = /^Choose one\. If (?:this spell was (?:kicked|cast using teamwork)|this spell's additional cost was paid), choose (.+?)\.$/.exec(line) || [],
        [, asked] = (!LED.test(line) && MORE_IF.exec(line)) || [],
        condition = asked && conditionOf(asked, {}),
        [, times] = REPEATED.exec(line) || [],
        again = times && countOf(times),
        range = about.kicked && chosen ? MODES[chosen] : CHOOSE[chosen ? "Choose one —" : line] || ((LED.test(line) || condition) && [1, 1]) || (again && [again, again]);
      if (range) {
        if (modes || may || does.length > prior.length) return null;
        modes = { least: range[0], most: range[1], ...(LED.test(line) && { led: 2 }), ...(condition && { more: { if: condition, most: 2 } }), ...(again && { again }), list: [] };
        continue;
      }
      const read = !modes && !may && doesOf(line, { ...about, prior: does, lines: lines.length > 1 });
      if (!read || read.turn || read.once || (read.may && does.length)) return null;
      if (read.may) may = true;
      does.push(...read.does);
    }
    if (modes) {
      // Each of them is there as many times as it can be chosen.
      if (modes.again) modes.list = modes.list.flatMap((mode) => Array(modes.again).fill(mode));
      modes.most = Math.min(modes.most, modes.list.length);
      modes.least = Math.min(modes.least, modes.list.length);
      if (!modes.list.some((mode) => mode.does && isDone(mode.does))) return null;
    } else if ((!isDone(does.slice(prior.length)) && !(about.bare && does.length)) || isEarly(does)) return null;
    return { does: does.slice(prior.length), ...(may && { may }), ...(modes && { modes }) };
  }
  /* The whole card, or nothing: { spell: true, does, may, modes, asides }. A mode that is not
   * understood keeps its words and has nothing in `does`. Besides:
   *
   *   price      the additional cost, or { or: [cost, cost] } with one to choose
   *   instead    { cost, if }: what may be paid in place of its mana
   *   kicker, bargain, gift   { cost, does, may, modes }: all that it does when that was paid
   *   teamwork, overload, cleave   { cost, does }: the same
   *   multikicker, replicate, buyback, entwine, escalate, strive   { cost }
   *   owed       the words of a price that is not known here, for the person to pay
   *   storm, rebound          true
   *   so         { if, does, may, modes }: all that it does while a condition holds */
  // A spell that is done goes there by itself, and nothing else would put it in a graveyard here.
  const INSTEAD = /^If ~ would be put into a graveyard from anywhere, reveal ~ and shuffle it into its owner's library instead\.$/;
  function spellOf(text, name, type = "", mana = "") {
    if (!/\b(?:Instant|Sorcery)\b/.test(type)) return null;
    const quotes = [],
      itself = (words) => words === "~" || itselfOf(name)(words),
      about = { itself, name, quotes, spell: true, opens: true, x: { x: true }, asking: { never: /X/.test(mana) } },
      asides = [],
      lines = [],
      spell = {};
    let asks = null;
    for (const whole of linesOf(text)) {
      const line = lineOf(whole, name, quotes).replace(SAYS_NOTHING, "").replace(INSTEAD, "Shuffle ~ into its owner's library.").replace(NAMES, "").replace(/\bif it was (?=kicked,)/i, "If this spell was ");
      let found;
      const way = ASKS.find(([, how]) => (found = how.exec(line)));
      if (way) {
        const [what, , words] = way,
          cost = what === "kicker" ? toldCost(found[1], about) : what === "teamwork" ? CREW(Number(found[1])) : what === "bargain" ? { sacrifice: { choose: { types: [["Artifact"], ["Enchantment"], ["Token"]] }, side: "mine", n: 1 } } : {};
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
      if ((found = new RegExp(`^Cleave ${SIGNS}$`).exec(line))) {
        spell.cleave = { cost: { mana: found[1] }, says: whole };
        continue;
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
        // One that may be paid is as a kicker, where the spell asks whether it was.
        const words = ["this spell's additional cost was paid", "evidence was collected"].find((each) => text.includes(each)),
          wished = /^you may /.test(found[1]) && words && !asks && toldCost(found[1].slice(8), about);
        if (wished) {
          asks = { what: "kicker", cost: wished, words, says: whole };
          continue;
        }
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
          condition = said && conditionOf(said, {});
        if (cost && !cost.or) spell.instead = { cost, says: whole, ...(condition ? { if: condition } : said && { only: said }) };
        asides.push(whole);
        continue;
      }
      // "If you control a Forest, rather than pay this spell's mana cost, you may have an opponent gain 3 life."
      if (/^If [^,.]+, rather than pay this spell's mana cost, you may [^.]+\.$/.test(line)) {
        asides.push(whole);
        continue;
      }
      const before = lines.at(-1);
      if (ASIDES.some((how) => how.test(line))) asides.push(whole);
      // "Metalcraft — It deals 4 damage instead if you control three or more artifacts.",
      // "Threshold — Add {B}{B}{B}{B}{B} instead if ...": it is about the line before it. A condition over more than one
      // sentence stays in its own line, for all of them to hang from it.
      else if (
        before &&
        !/^[•+]/.test(before.line) &&
        !/^(?:Choose|Spree|Tiered)/.test(before.line) &&
        ((RIDER.test(line) && !/\. [A-Z~]/.test(line)) || / instead of (?:one|two|three)\.$/.test(line) || (/\binstead\b(?! of)/.test(line) && !/^If (?!you|there|a |an |this|X)/.test(line)))
      )
        Object.assign(before, { line: before.line + " " + line, says: before.says + "\n" + whole });
      else lines.push({ line, says: whole });
    }
    // Cleaved, it has no words in square brackets, and otherwise they are words as any other.
    if (spell.cleave) {
      const each = doneBy(lines.map(({ line, says }) => ({ says, line: capital(line.replace(/ ?\[[^\]]*\](,?)/g, "$1").trim()) })), about);
      if (!each) return null;
      Object.assign(spell.cleave, each);
      for (const each of lines) each.line = each.line.replace(/[[\]]/g, "");
    }
    const wholeText = lines.map(({ line }) => line).join("\n"),
      done = (list, more) => doneBy(list, { ...about, ...more }),
      // The same lines with each one as it is when something is so, or is not.
      both = (words) => {
        const two = lines.map(({ line, says }) => ({ says, fork: (line.includes(words) || line.includes(words.replace(" was ", " wasn't "))) && !/^Choose one\. If (?:this spell was (?:kicked|cast using teamwork)|this spell's additional cost was paid), /.test(line) ? forked(line, quoted(words)) : [line, line] }));
        return two.every(({ fork }) => fork) ? [0, 1].map((i) => two.flatMap(({ fork, says }) => (fork[i] ? [{ line: fork[i], says }] : []))) : null;
      };
    let plain;
    if (asks) {
      const two = both(asks.words),
        paid = two && done(two[1], { kicked: true, bare: true });
      // One of them may be only told, as long as the other does something here.
      plain = two && done(two[0], { bare: !!paid && (!!paid.modes || isDone(paid.does)) });
      if (!plain || !paid) return null;
      const given = asks.gift && (GIFTS[asks.gift] || null);
      spell[asks.what] = { cost: asks.cost, says: asks.says, ...paid, ...(asks.gift && { gift: asks.gift, ...(given && { does: joined([given, paid.does]) }) }) };
    } else {
      // What is only told is still worth its price, when that is more than mana.
      const owes = spell.price || [spell.instead, spell.buyback].some((each) => each && Object.keys(each.cost).some((key) => key !== "mana"));
      plain = done(lines, { bare: !!owes });
      // Where the sentences could not be read each with its own condition, or something of them is
      // for the person, the whole of it is read twice: as it is and as it is when that holds.
      const asked = (!plain || plain.modes || plain.does.some((each) => each.do === "hand")) && forkIn(wholeText),
        two = asked && both(asked.said),
        then = two && done(two[1]),
        // A line that is only there when it is so.
        base = then && (two[0].length ? done(two[0]) : { does: [] });
      if (base) (plain = base), (spell.so = { if: asked.condition, ...then });
    }
    if (!plain) return null;
    if (spell.overload) {
      const each = done(lines.map(({ line, says }) => ({ says, line: line.replace(/\btarget\b/g, "each").replace(/\bTarget\b/g, "Each") })));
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
        const condition = how[1] && conditionOf(how[1], {});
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
    // "Sacrifice Mount Doom and a legendary artifact"
    said = said.replace(/([Ss]acrifice )([A-Z~][^,]*?)(?= and (?:an?|two|three) )/, (all, what, name) => (about.itself(name) ? what + "this permanent" : all));
    // "An artifact, creature, or land" has no more commas than one thing to pay.
    said = said.replace(/\b((?:an?|another|two|three) (?:untapped )?[A-Za-z]+)((?:, [A-Za-z]+)+), (?:and\/)?or ([A-Za-z]+)\b(?! card)/g, (all, first, more, last) => (/^(?:an?|another|two|three) (?:untapped )?(?:tap|sacrifice|discard|exile|pay)/i.test(first) ? all : `${first}${more.replace(/, /g, " or ")} or ${last}`));
    // "Sacrifice a Swamp and a Forest": the first is asked for as any other, and `also` has the rest.
    const [all, first, others] = /[Ss]acrifice ((?:an?|two|three|thirteen|this) [^,:]+?)((?:(?:, | and |, and )(?:an?|two|three|thirteen|another|this) (?!untapped)[^,:]+?)+)(?=$|, (?![a-z]|\{T\}))/.exec(said) || [];
    if (all) {
      const each = [first, ...others.split(/, and |, | and /).filter(Boolean)].map((one) => costOf("sacrifice " + one, about)?.sacrifice),
        rest = each.every(Boolean) && said !== all ? costOf(said.replace(all, "").replace(/^, |, $/g, "").replace(/, , /, ", "), about) : {};
      return each.every(Boolean) && rest && rest.sacrifice == null ? { ...rest, sacrifice: each[0], also: each.slice(1) } : null;
    }
    for (const part of said.replace(/ and (sacrifice|exile) it$/, ", $1 this permanent").split(/, (?!rounded )(?:and )?/)) {
      let found;
      const add = (what, value) => cost[what] == null && value != null && value !== false && ((cost[what] = value), true),
        is = (how) => (found = how.exec(part)),
        many = (word) => (word === "X" ? about.x || null : countOf(word));
      const one = (what, words, zone) => {
        if (about.itself(words)) return add(what, "self");
        if (!zone && HOSTED.test(words)) return add(what, "host");
        // "A land card or Shrine card", and "an artifact or another creature", which is never this one.
        const plain = zone ? words.replace(/^(an? \S+) card or (?:an? )?(\S+) card$/, "$1 or $2 card") : words.replace(/^an? (\S+) or another (\S+)$/, "another $1 or $2"),
          // The words that the table cannot check are shown where it is chosen.
          on = aimOf(plain + (zone && !plain.endsWith(zone) ? zone : ""), about, { choose: "any", loose: true });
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
              : is(/^[Pp]ay (?:(\d+|X) life|life equal to (.+)|(half your life, rounded up))$/)
                ? add("life", found[3] ? { life: true, half: "up" } : found[2] ? measureOf(found[2], about) || hues(found[2]) : found[1] === "X" ? about.x : Number(found[1]))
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
                      : is(/^[Dd]iscard (.+ cards?(?: (?:with|named|of) .+)?|an? card)$/)
                        ? one("discard", found[1], " from your hand")
                        : is(/^[Ee]xile this card from your (graveyard|hand)$/)
                          ? add("exile", "self") && ((cost.zone = found[1]), true)
                          : is(new RegExp(`^[Ee]xile the top (?:${MANY} )?cards? of your library$`))
                            ? add("exileTop", found[1] ? countOf(found[1]) : 1)
                            : is(new RegExp(`^[Mm]ill ${MANY} cards?$`))
                              ? add("mill", countOf(found[1]))
                              : is(/^[Ee]xile (.+ from a graveyard)$/) && !/^(?:any|one or more)/.test(found[1])
                              ? anywhere(found[1], about, add)
                              : is(/^[Ee]xile (.+ from your graveyard)$/)
                                ? one("exile", found[1].replace(/^one or more /, "any number of "), " from your graveyard")
                                : is(/^[Ee]xile (.+ from your hand)$/)
                                  ? one("exile", found[1], " from your hand")
                                  : is(/^[Ee]xile (.+)$/)
                                    ? one("exile", found[1])
                                    : is(/^[Tt]ap (.+)$/) && / untapped |^untapped |^another untapped /.test(found[1]) && / you control\b/.test(found[1])
                                      ? one("tapOther", found[1])
                                      : is(/^[Uu]ntap (.+)$/) && /\btapped .+ you control$/.test(found[1])
                                      ? one("untapOther", found[1])
                                      : is(/^[Rr]eturn (.+) to (?:its|their) owner's hand$/)
                                        ? one("bounce", found[1])
                                        : is(new RegExp(`^[Rr]emove (${MANY.slice(1, -1)}|X) (\\S+) counters? from (.+)$`)) && about.itself(found[3]) && many(found[1])
                                          ? add("counters", { kind: found[2], n: many(found[1]) })
                                          : is(/^[Rr]emove all (\S+) counters from (.+)$/) && about.itself(found[2])
                                          ? add("clear", found[1])
                                          // How many is for the person to say, as with X.
                                          : is(/^[Rr]emove ((?:one or more|any number of) (\S+) counters) from (.+)$/) && about.itself(found[3]) && !about.x
                                          ? add("counters", { kind: found[2], n: { x: true, says: found[1] } })
                                          : is(new RegExp(`^[Pp]ut ${MANY} (\\S+) counters? on (.+)$`)) && about.itself(found[3])
                                            ? add("put", { kind: found[2], n: countOf(found[1]) })
                                            : is(/^[Uu]nattach (.+)$/) && about.itself(found[1])
                                              ? add("detach", true)
                                              : more(part, about, is, many, add);
      if (!known) return null;
    }
    return Object.keys(cost).length ? cost : null;
  }
  // Cards of whichever graveyard, as long as they fit.
  function anywhere(words, about, add) {
    const on = aimOf(words, about, { choose: "any" });
    return !!on?.choose && on.zone === "graveyard" && !on.choose.loose && add("exile", on);
  }
  /* What is less common to pay with: counters of any card, one that is exerted, one that is only
   * shown, and what is exiled until it adds up to something. */
  function more(part, about, is, many, add) {
    const found = is(new RegExp(`^[Rr]emove (${MANY.slice(1, -1)}|X)(?: (\\S+))? counters? from (.+)$`)),
      [, some] = /^among (.+ you control)$/.exec(found?.[3]) || [];
    // From several of them, one counter at a time.
    if (some) {
      const n = many(found[1]),
        kind = found[2] || "any",
        thing = aimOf("one " + some.replace(/^other /, "another "), about, { choose: true });
      if (!(typeof n === "number" && n <= 10) || !thing?.choose || thing.zone || thing.choose.counter) return false;
      return add("strip", { kind, n, on: { ...thing, choose: { ...thing.choose, counter: kind } }, apart: true });
    }
    if (found) {
      const isOwn = about.itself(found[3]),
        n = many(found[1]);
      if (!n || (isOwn && found[2])) return false;
      const thing = !isOwn && aimOf(found[3], about, { choose: "any" }),
        kind = found[2] || "any";
      if (!isOwn && (!thing?.choose || thing.zone || thing.n !== 1 || thing.upTo || thing.choose.counter || thing.side !== "mine")) return false;
      return add("strip", { kind, n, on: isOwn ? "self" : { ...thing, choose: { ...thing.choose, counter: kind }, side: "mine" } });
    }
    const host = is(/^[Tt]ap (enchanted (?:creature|land))$/);
    if (host) return add("tapOther", "host");
    if (is(/^[Ee]xert (.+)$/)) return about.itself(part.replace(/^[Ee]xert /, "")) && add("exert", true);
    // What is only shown leaves no trace, and how many they are is asked as X.
    if (is(/^[Rr]eveal (?:X|two) (?:[a-z]+ )?cards from your hand(?: that share a color)?$/)) return add("shown", true);
    if (is(/^[Rr]eveal this (?:card|creature) from your hand$/)) return add("shown", true) && add("zone", "hand");
    if (is(/^[Pp]ut a card from your hand on top of your library$/)) return add("stow", 1);
    const back = is(/^[Pp]ut (an? (?:[a-z]+ )?card exiled with .+) into its owner's graveyard$/);
    if (back) {
      const on = aimOf(back[1], about, { choose: "any" });
      return on?.zone === "exile" && !!on.choose && add("release", on);
    }
    // Which one is the top one is seen by who pays with it.
    const over = is(/^[Ee]xile the top (creature )?card of your graveyard$/);
    if (over) return add("exile", { choose: { ...(over[1] && { types: [["Creature"]] }), loose: [`the top ${over[1] || ""}card`] }, side: "mine", zone: "graveyard", n: 1 });
    const sum = is(/^[Cc]ollect evidence (\d+)$/);
    if (sum) return add("exile", { choose: {}, side: "mine", zone: "graveyard", n: 99, upTo: true, total: { of: "mv", least: Number(sum[1]) } });
    return false;
  }
  const hues = (said) => (/^the number of colors in your commander(?:s'|'s) color identity$/.test(said) ? { hues: "commander" } : null);
  /* What is paid is done as any other thing, before the rest. The mana is not: whoever counts it
   * has it in the column. What has to be chosen goes first, so that nothing is paid when the
   * person gives up. */
  function priceOf({ also = [], clear, blight, strip, exert, tap, untap, life, energy, sacrifice, discard, exile, bounce, tapOther, untapOther, crew, counters, put, mill, exileTop, detach, loyalty, stow, release } = {}) {
    const paid = [],
      asked = [],
      minus = (n) => (typeof n === "number" ? -n : { ...n, times: -(n.times || 1) }),
      go = (what, on) => on && (on.choose ? asked : paid).push({ do: what, on, must: true });
    if (tap) paid.push({ do: "tap", n: 1, on: "self" });
    if (untap) paid.push({ do: "untap", n: 1, on: "self" });
    for (const on of [tapOther, crew]) if (on) (on === "host" ? paid : asked).push({ do: "tap", n: 1, on, must: true });
    if (blight) asked.push({ do: "count", n: blight, kind: "-1/-1", on: { choose: { types: [["Creature"]] }, side: "mine", n: 1 }, must: true, price: true });
    if (strip?.apart) for (let i = 0; i < strip.n; i++) asked.push({ do: strip.kind === "any" ? "strip" : "count", n: strip.kind === "any" ? 1 : -1, ...(strip.kind !== "any" && { kind: strip.kind }), on: strip.on, must: true, price: true });
    else if (strip) (strip.on === "self" ? paid : asked).push({ do: strip.kind === "any" ? "strip" : "count", n: strip.kind === "any" ? strip.n : minus(strip.n), ...(strip.kind !== "any" && { kind: strip.kind }), on: strip.on, must: true, price: true });
    if (exert) paid.push({ do: "freeze", on: "self" });
    if (untapOther) asked.push({ do: "untap", n: 1, on: untapOther, must: true });
    if (life) paid.push({ do: "lose", n: life, must: true });
    if (energy) paid.push({ do: "player", kind: "energy", n: minus(energy) });
    if (counters) paid.push({ do: "count", n: minus(counters.n), kind: counters.kind, on: "self", price: true });
    if (put) paid.push({ do: "count", n: put.n, kind: put.kind, on: "self", price: true });
    if (loyalty) paid.push({ do: "count", n: loyalty, kind: "loyalty", on: "self", price: true });
    if (detach) paid.push({ do: "attach", on: null });
    if (stow) asked.push({ do: "put", from: "hand", n: stow, to: "top", must: true });
    if (release) asked.push({ do: "send", n: 1, to: "graveyard", on: release, must: true });
    if (mill) paid.push({ do: "mill", n: mill, must: true });
    if (exileTop) paid.push({ do: "exile", n: exileTop, must: true });
    if (clear) paid.push({ do: "clear", kind: clear, on: "self", must: true, price: true });
    for (const on of [sacrifice, ...also]) go("sacrifice", on);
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
            const condition = part === "during your turn" ? { yourTurn: true } : conditionOf(part, { itself: about.itself, own: true });
            if (condition && !limits.if) limits.if = condition;
            else if (!limits.only?.includes(said)) only(said);
          }
        }
      } else if (/^Activate only once\.$/.test(said)) limits.ever = true;
      else {
        only(said);
        if (/ but only as a sorcery\.$/.test(said)) limits.sorcery = true;
      }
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
    if (is(`Reinforce (\\d+|X)${PRICE}`))
      return made(paid(found[2], { discard: "self" }), [{ do: "count", n: found[1] === "X" ? { x: true } : Number(found[1]), kind: "+1/+1", on: { target: CREATURES, side: "any", n: 1 } }], hand);
    if (is(`Plot${PRICE}`)) return made(paid(found[1]), [{ do: "exileIt", on: "self" }], { ...hand, sorcery: true });
    if (is(`Dredge (\\d+)`)) return [{ cost: { mill: Number(found[1]) }, does: [{ do: "recall", on: "self" }], ...grave, instead: "draw" }];
    if (is(`${SIGNS}: (?:Adapt|Monstrosity) (\\d+|X)`)) {
      const n = found[2] === "X" ? { x: true } : Number(found[2]),
        adapt = /: Adapt/.test(line),
        grown = { do: "count", n, kind: "+1/+1", on: "self" };
      return made(paid(found[1]), adapt ? [grown] : monstrous(grown, 0), adapt ? { if: { counters: "+1/+1", most: 0 } } : { ever: true });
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
        .replace(/^(?:Descend \d|[A-Z][^—:«•{}\d]{1,50}) — (?=[^:«•]+: )/, (all) => (/^(?:Forecast|Boast|Exhaust|Power-up|Max speed|Solved|Renew) /.test(all) ? all : "")),
      about = { itself: itselfOf(name), name, quotes, own: true, opens: true, begun: true },
      [, special, plain] = /^(Forecast|Boast|Exhaust|Power-up|Renew|Max speed|Solved) — (.+)$/.exec(line) || [, null, line],
      equip = equipOf(plain, about) || wordOf(plain, about);
    if (equip) return equip.map((each) => ({ ...each, ...(special === "Exhaust" && { ever: true }) }));
    const loyal = /\bPlaneswalker\b/.test(type) && LOYALTY.exec(plain),
      [, paid, rest] = loyal || /^([^:«•]+): (.+)$/.exec(plain) || [];
    if (!rest || /^(?:When|Whenever|At the|As |If )/.test(paid)) return [];
    // "{3}, {T} or {B}, {T}" is one ability that can be paid for in two ways.
    const [, one, other] = (!loyal && /^((?:\{[^}]+\})+, \{T\}) or ((?:\{[^}]+\})+, \{T\})$/.exec(paid)) || [];
    if (one) return [one, other].flatMap((way) => pressOf(says.replace(paid, way), name, type, lines, at));
    // "{3}, {T}, Sacrifice an artifact or discard a nonland card": each of them is a way.
    const [, start, this_, that_] = (!loyal && /^((?:[^:]+, )?)((?:[Ss]acrifice|[Dd]iscard|[Pp]ay|[Tt]ap|[Ee]xile|[Rr]emove) [^,]+?|(?:\{[^}]+\})+) or ((?:sacrifice|discard|pay|tap|exile|remove) [^,]+|(?:\{[^}]+\})+)$/.exec(paid)) || [];
    if (this_ && (/^[a-z]/.test(that_) || (/^\{/.test(that_) && !/^\{/.test(this_)))) return [this_, capital(that_)].flatMap((way) => pressOf(says.replace(paid, start + way), name, type, lines, at));
    if (/\bForage$/.test(paid)) return ["Exile three cards from your graveyard", "Sacrifice a Food"].flatMap((way) => pressOf(says.replace("Forage", way), name, type, lines, at));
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
    if (special === "Forecast") Object.assign(limits, { once: true, only: "Activate only during your upkeep." });
    const { zone, ...price } = cost;
    const way = left.replace(/^(Choose [a-z' ]+)\.$/, "$1 —");
    if (CHOOSE[way]) {
      const list = [];
      for (let i = at + 1; i < lines.length && /^• /.test(lines[i]); i++) {
        const own = [],
          read = doesOf(lineOf(lines[i].slice(2), name, own).replace(/^[A-Z][^—.:]{1,40} — /, ""), { ...about, quotes: own });
        list.push({ says: lines[i].slice(2), does: read?.does || null, ...(read?.may && { may: true }) });
      }
      const [least, most, fresh] = CHOOSE[way];
      if (!list.some((mode) => mode.does && isDone(mode.does))) return [];
      return [{ cost: price, does: [], modes: { least, most: Math.min(most, list.length), ...(fresh && { fresh }), list }, ...limits, ...(zone && { zone }) }];
    }
    const read = doesOf(left, about) || fromHand(left, about);
    // With nothing to do for the table, nor to pay, it is all for the person.
    if (!read || read.turn || read.once || (!isDone(read.does) && Object.keys(price).every((each) => each === "mana"))) return [];
    // From where it lies: "Return this card from your graveyard to your hand."
    const lies = zone || (/only if this card is suspended/.test(limits.only) && "exile") || read.zone || (/\bput this card from your graveyard into your library\b/i.test(left) && "graveyard") || (read.does.some(({ do: what, on }) => /^(?:raise|recall)$/.test(what) && on === "self") && !about.gone && "graveyard");
    // What only makes mana needs nobody to answer it, and cards.js has it already (`makes`).
    if (!loyal && /\bAdd /.test(left) && read.does.some((each) => each.do === "mana") && !read.does.some(({ on }) => on?.target)) return [];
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
      spell = spellOf(face.oracle_text, face.name, own, face.mana_cost),
      presses = pressesOf(face.oracle_text, face.name, own),
      casts = castsOf(face.oracle_text, face.name, own, face.mana_cost);
    return { ...(spell && { spell }), ...(presses.length && { presses }), ...(casts.length && { casts }) };
  }

  return { spellOf, pressesOf, castsOf, stageOf, of, SAYS_NOTHING, LATER, read: doesOf, isDone, isLate, joined, priceOf, itselfOf, lineOf, linesOf, rolledIn, one, countOf, capital, COLORS, TYPES, HOSTED, thingOf, tokenOf };
});
