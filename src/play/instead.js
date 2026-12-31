/* What a card on the table changes in what others do: twice the tokens, one more counter, damage
 * that is doubled, an ability that triggers once more, a land that gives more mana when it is
 * tapped. Only whole sentences are read. The ones that are not known stay in `bends`
 * (answers.js), and while one of those is on the table what it changes is left to the person.
 *
 *   swaps  { what, times, plus, ... }   what an effect does, with another number
 *            create       of: kind of token, plus: { n or "same", token }, each: names, as: token
 *            count        kind, on: { kind, side, other }, effect: only what an effect puts, player
 *            damage       from: kind of source, other, to: "foes" | "foe" | "any"
 *            gain         to: "you" | "foes" | "any", with no times at all for "can't gain life"
 *            draw, proliferate, mill (of an opponent)
 *            goes         where a card goes that would go to a graveyard: to: "exile" | "hand" |
 *                         "top" | "bottom" | "shuffle", of: "self" or a kind with its side, die:
 *                         only from the battlefield, card: no tokens, whose: "mine" | "theirs"
 *   again  { when, kind, side } or { of, other, side, chosen }   how many times it triggers
 *   taps   { to: "host" or a kind, times } or { to, add: "GG" | "same" | "any" | "chosen" }
 *
 * With several of them the person would choose the order. What adds goes before what doubles,
 * which is never worse for them. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  // The table is only asked about in the middle of a game, when the files after this one are here.
  const later = node ? { Game: () => require("./game.js"), Aims: () => require("./aims.js") } : { Game: () => root.PlayGame, Aims: () => root.PlayAims };
  const api = factory(node ? require("./effects.js") : root.PlayEffects, later);
  if (node) module.exports = api;
  else root.PlayInstead = api;
})(globalThis, function (Effects, later) {
  "use strict";
  const PERSON = 0,
    TIMES = { twice: 2, double: 2, triple: 3, "three times": 3 },
    NUMBER = "(one|two|three|four|five|\\d+)",
    countOf = (word) => Effects.countOf(word);
  // A kind of card, with whose it is and whether it is another one.
  function thing(said) {
    const found = Effects.thingOf(said.replace(/^(?:an?|another) /, ""));
    if (!found || found.zone || found.card) return null;
    return { kind: found.kind, ...(found.side && { side: found.side }), ...((found.other || /^another /.test(said)) && { other: true }) };
  }
  const tokenOf = (said, quotes = []) => Effects.tokenOf(said, quotes);

  /* ---- Reading ---- */

  function swapOf(said, itself) {
    let found;
    const is = (how) => (found = new RegExp(`^${how}\\.$`).exec(said)),
      kindOfTokens = (word) => (word ? { of: word.trim() } : {});
    // Tokens
    if (
      is("If an effect would create one or more tokens under your control, it creates (twice|three times) that many of those tokens instead") ||
      is("If one or more tokens would be created(?: under your control)?, (twice|three times) that many of those tokens are created instead")
    )
      return { what: "create", times: TIMES[found[1]] };
    if (is("If one or more ([a-z]+|[A-Z][a-z]+) tokens would be created under your control, (twice|three times) that many of those tokens are created instead"))
      return { what: "create", ...kindOfTokens(found[1]), times: TIMES[found[2]] };
    if (
      is("If one or more (?:([a-z]+|[A-Z][a-z]+) )?tokens would be created under your control, those tokens plus (an additional|an?|that many) (.+? tokens?)( with .+?)? are created instead") ||
      is("If you would create one or more (?:([a-z]+|[A-Z][a-z]+) )?tokens, instead create those tokens plus (an additional|an?|that many) (.+? tokens?)( with .+?)?")
    ) {
      const token = tokenOf(found[3] + (found[4] || ""));
      return token && { what: "create", ...kindOfTokens(found[1]), plus: { n: found[2] === "that many" ? "same" : 1, token } };
    }
    if (is("If one or more creature tokens would be created under your control, that many (.+? tokens?)( with .+?)? are created instead")) {
      const token = tokenOf(found[1] + (found[2] || ""));
      return token?.power && { what: "create", of: "creature", as: token };
    }
    if (is("If you would create a ([A-Z][a-z]+(?:, [A-Z][a-z]+)*, or [A-Z][a-z]+) token, instead create one of each")) return { what: "create", each: found[1].split(/, or |, /) };
    // Counters
    const count = (kind, on, how, more) => {
      const amount = TIMES[how.replace(/ that many$/, "")] ? { times: TIMES[how.replace(/ that many$/, "")] } : { plus: countOf(/plus (\w+)$/.exec(how)?.[1]) };
      if (!amount.times && !(amount.plus > 0)) return null;
      if (itself(on)) return { what: "count", ...(kind && { kind }), on: "self", ...amount };
      const [, target, player] = /^(.+?)(?: or (?:on )?(yourself|player))?$/.exec(on),
        where = thing(target);
      return where && { what: "count", ...(kind && { kind }), on: where, ...(player && { player: true }), ...amount, ...more };
    };
    const HOW = "(that many plus one|twice that many)";
    if (is(`If one or more (?:(\\S+) )?counters would be put on (.+?), ${HOW} (?:of each of those kinds of |(\\S+) )?counters are put on (?:it|that (?:creature|permanent)) instead`))
      return found[4] && found[4] !== found[1] ? null : count(found[1], found[2], found[3]);
    if (is("If an effect would put one or more counters on (.+?), it puts (twice that many) of those counters on that permanent instead")) return count(null, found[1], found[2], { effect: true });
    if (is(`If you would put one or more counters on (.+?), put ${HOW} of each of those kinds of counters on that permanent(?: or player)? instead`)) return count(null, found[1], found[2]);
    // Life, cards
    if (is(`If you would gain life, you gain (twice) that much life instead`)) return { what: "gain", times: 2 };
    if (is(`If you would gain life, you gain that much life plus ${NUMBER} instead`)) return { what: "gain", plus: countOf(found[1]) };
    if (is("(You|Your opponents|Players) can't gain life")) return { what: "gain", times: 0, to: { You: "you", Players: "any" }[found[1]] || "foes" };
    if (is("If you would draw a card(?: except the first one you draw in each of your draw steps)?, draw (two|three) cards instead")) return { what: "draw", times: countOf(found[1]) };
    if (is("If you would proliferate, proliferate twice instead")) return { what: "proliferate", times: 2 };
    if (is("If an opponent would mill one or more cards, they mill twice that many cards instead")) return { what: "mill", times: 2 };
    if (is(`If an opponent would mill one or more cards, they mill that many cards plus ${NUMBER} instead`)) return { what: "mill", plus: countOf(found[1]) };
    // Where a card goes in place of the graveyard.
    const WHERE = "(exile (?:it|that card|that creature)|(?:reveal .+? and )?shuffle it into its owner's library|return it to its owner's hand|put it on (?:top|the bottom) of its owner's library)",
      where = (words) => (/^exile/.test(words) ? "exile" : /shuffle/.test(words) ? "shuffle" : /hand$/.test(words) ? "hand" : / top /.test(words) ? "top" : "bottom");
    if (is(`If (.+?) would (die|be put into a graveyard from anywhere), ${WHERE} instead`)) {
      const [, who, how, words] = found,
        goes = { what: "goes", ...(how === "die" && { die: true }), to: where(words) };
      if (itself(who)) return { ...goes, of: "self" };
      if (how !== "die") return /^a card( or token)?$/.test(who) ? { ...goes, ...(who === "a card" && { card: true }) } : null;
      const nontoken = /^a nontoken /.test(who),
        of = thing(who.replace(/ nontoken /, " "));
      return of && { ...goes, of, ...(nontoken && { card: true }) };
    }
    if (is(`If a card( or token)? would be put into (your|an opponent's) graveyard from anywhere, (?:${WHERE} instead|instead exile it with an? (\\S+) counter on it)`)) {
      const [, token, whose, words, counter] = found;
      return { what: "goes", to: words ? where(words) : "exile", whose: whose === "your" ? "mine" : "theirs", ...(!token && { card: true }), ...(counter && { counter }) };
    }
    if (is(`If a permanent would be put into a graveyard, ${WHERE} instead`)) return { what: "goes", left: true, to: where(found[1]) };
    // Damage. What is told here is never of a combat.
    const TO = "(an opponent or a permanent an opponent controls|a permanent or player|an opponent)",
      HURT = `(?:it|that source) deals (?:(double|triple) that damage|that much damage plus ${NUMBER})(?: to that (?:permanent or player|player or permanent|player))? instead`;
    if (is(`If (a|another) (.+?) would deal (?:noncombat )?damage to ${TO}, ${HURT}`)) {
      const [, other, who, to, times, plus] = found,
        source = /^(?:(.+?) )?source( you control)?$/.exec(who),
        kinds = source ? (source[1] ? source[1].split(" or ") : []) : null,
        from = source ? (kinds.length ? kinds.map((word) => (Effects.COLORS[word] ? { color: [Effects.COLORS[word]] } : { types: [[Effects.capital(word)]] })) : null) : thing(who);
      if (!source && (!from || from.side !== "mine" || from.other)) return null;
      return {
        what: "damage",
        ...(from && { from: source ? from : [from.kind] }),
        ...(other === "another" && { other: true }),
        to: to === "an opponent" ? "foe" : /permanent an/.test(to) ? "foes" : "any",
        ...(times ? { times: TIMES[times] } : { plus: countOf(plus) }),
      };
    }
    return null;
  }

  function againOf(said) {
    const CAUSE = "(?:causes) a triggered ability of a permanent you control to trigger, (?:that ability|it) triggers an additional time";
    let found;
    const is = (how) => (found = new RegExp(`^If ${how}\\.$`).exec(said));
    if (is(`(an?) (.+?) (entering|dying|attacking)(?: or (leaving))?(?: the battlefield)? ${CAUSE}`)) {
      const [, , said2, first, second] = found,
        // "a legendary permanent or an artifact"
        kinds = said2.split(/ or an? /).map((each) => thing(each));
      if (!kinds.every(Boolean)) return null;
      const when = [first, second].filter(Boolean).map((way) => ({ entering: "enters", dying: "dies", attacking: "attacks", leaving: "leaves" })[way]);
      return kinds.flatMap((kind) => when.map((what) => ({ when: what, ...kind })));
    }
    if (is(`you casting or copying an instant or sorcery spell ${CAUSE}`)) return [{ when: "cast", kind: { types: [["Instant"], ["Sorcery"]] } }];
    if (is("a triggered ability of (.+?) triggers, (?:that ability|it) triggers an additional time")) {
      const who = found[1];
      if (/^equipped creature$/.test(who)) return [{ of: "host" }];
      const [, chosen] = /^(.+?) of the chosen type$/.exec(who) || [],
        // "a Shaman or another Wizard you control"
        parts = (chosen || who).split(/ or (?=another )/),
        mine = / you control$/.test(chosen || who),
        kinds = parts.map((each) => thing(mine && !/ you control$/.test(each) ? each + " you control" : each));
      if (!mine || !kinds.every(Boolean)) return null;
      return kinds.map(({ kind, other }) => ({ of: kind, ...(other && { other }), ...(chosen && { chosen: true }) }));
    }
    return null;
  }

  function tapOf(said) {
    let found;
    const is = (how) => (found = new RegExp(`^${how}\\.$`).exec(said)),
      MORE = "((?:\\{[WUBRGC]\\})+|one mana of any color|one mana of the chosen color|one mana of any type that [a-z ]+ produced)",
      add = (what) => (what.startsWith("{") ? what.replace(/[{}]/g, "") : / chosen /.test(what) ? "chosen" : / type /.test(what) ? "same" : "any");
    if (is(`Whenever enchanted (?:land|[A-Z][a-z]+) is tapped for mana, its controller adds (?:an additional )?${MORE}`)) return { to: "host", add: add(found[1]) };
    if (is(`Whenever you tap (an? .+?) for mana, add (?:an additional )?${MORE}`)) {
      const to = thing(found[1]);
      return to && { to: to.kind, add: add(found[2]) };
    }
    if (is(`Whenever (an? [A-Za-z ]+?) is tapped for mana, its controller adds (?:an additional )?${MORE}`)) {
      const to = !/same name/.test(found[1]) && thing(found[1]);
      return to && { to: to.kind, add: add(found[2]) };
    }
    if (is("If you tap (an? .+?) for mana, it produces (twice|three times) as much of that mana instead")) {
      const to = thing(found[1]);
      return to && { to: to.kind, times: TIMES[found[2]] };
    }
    return null;
  }
  /* { swaps, again, taps, rest }: the lines that were read, and the text without them, for whoever
   * says what bends the others. A line that only counts under a condition is left there. */
  function read(text, name, type = "") {
    const found = { swaps: [], again: [], taps: [] },
      rest = [],
      itself = Effects.itselfOf(name);
    if (!text || /\b(?:Instant|Sorcery|Room)\b/.test(type)) return { ...found, rest: text || "" };
    let later = false; // the levels of a class come after this
    for (const whole of text.split("\n")) {
      later ||= Effects.LATER.test(whole);
      // What only holds the other side back changes nothing of what the person does.
      if (/^If an opponent would put one or more counters on a permanent or player, they put half /.test(whole)) continue;
      const line = whole.replace(/\s*\([^)]*\)/g, "").trim().split(name).join("~"),
        swap = !later && swapOf(line, itself),
        again = !swap && !later && againOf(line),
        tap = !swap && !again && !later && tapOf(line);
      if (swap) found.swaps.push(swap);
      else if (again) found.again.push(...again);
      else if (tap) found.taps.push(tap);
      if (!swap && !again && !tap) rest.push(whole);
    }
    return { ...found, rest: rest.join("\n") };
  }
  const of = ({ swaps, again, taps }) => ({ ...(swaps.length && { swaps }), ...(again.length && { again }), ...(taps.length && { taps }) });

  /* ---- On the table ---- */

  // The entries of one name that the cards of the person have now, each with its card.
  function* told(game, name) {
    const Game = later.Game();
    for (const from of game.seats[PERSON].zones.battlefield) {
      const card = game.cards[from];
      if (card.down || card.out) continue;
      const list = Game.faceOf(game, card)[name];
      if (!list || Game.attachedTo(game, from).some((on) => !on.down && !on.out && Game.faceOf(game, on).bends?.includes("host"))) continue;
      for (const one of list) yield { one, from };
    }
  }
  const mineIs = (game, id) => later.Game().whereIs(game, id)?.seat === PERSON,
    suits = (game, id, kind, from) => later.Aims().suits(game, id, kind, { id: from });
  // What is added and by how much it is multiplied, of the entries that say something of it.
  const summed = (entries, n) => (n > 0 ? entries.reduce((n, { plus = 0 }) => n + plus, n) * entries.reduce((n, { times = 1 }) => n * times, 1) : n);

  /* How much an effect does once those on the table changed it: `what` is draw, gain, mill,
   * proliferate or damage, and `to` the card or the player it is done to. */
  function much(game, what, n, { from = null, to = "you" } = {}) {
    const hits = [...told(game, "swaps")].filter(({ one, from: teller }) => {
      if (one.what !== what) return false;
      if (what === "mill") return to !== "you";
      if (what === "gain") return one.to === "any" || (one.to === "foes") === (to !== "you");
      if (what !== "damage") return to === "you";
      const isPlayer = later.Aims().isPlayer(to),
        theirs = isPlayer ? to !== "you" : !mineIs(game, to);
      if (one.other && teller === from) return false;
      if ((one.to === "foes" && !theirs) || (one.to === "foe" && !(isPlayer && theirs))) return false;
      return !one.from || (!!game.cards[from] && one.from.some((kind) => suits(game, from, kind, teller)));
    });
    return summed(hits.map(({ one }) => one), n);
  }
  // Counters that something puts on a card: how many come. `price` is for what is paid.
  function counted(game, id, kind, n, { price = false, seat } = {}) {
    if (!(n > 0) || kind === "level") return n;
    const hits = [...told(game, "swaps")].filter(({ one, from }) => {
      if (one.what !== "count" || (one.kind && one.kind !== kind) || (one.effect && price)) return false;
      if (one.on === "self") return id === from;
      if (one.on.other && id === from) return false;
      const mine = seat == null ? mineIs(game, id) : seat === PERSON;
      return (one.on.side !== "mine" || mine) && (one.on.side !== "theirs" || !mine) && suits(game, id, one.on.kind, from);
    });
    return summed(hits.map(({ one }) => one), n);
  }
  /* Where a card goes that would be put into the graveyard of its owner, as { to, counter }, or
   * nothing when it does go there. It is asked before the card leaves its place: one that
   * exiles the others does it to itself too. */
  function goes(game, id) {
    const Game = later.Game(),
      card = game.cards[id],
      at = Game.whereIs(game, id),
      field = at?.zone === "battlefield",
      dies = field && Game.isCreature(game, card),
      isMute = field && Game.attachedTo(game, id).some((on) => !on.down && !on.out && Game.faceOf(game, on).bends?.includes("host"));
    const own = card.down || isMute ? null : Game.faceOf(game, card).swaps?.find((one) => one.what === "goes" && one.of === "self" && (!one.die || dies));
    if (own) return own;
    for (const { one, from } of told(game, "swaps")) {
      if (one.what !== "goes" || one.of === "self" || (one.die && !dies) || (one.left && !field) || (one.card && card.token)) continue;
      if (one.whose && (one.whose === "mine") !== (card.seat === PERSON)) continue;
      const { kind, side, other } = one.of || {};
      if (side && (side === "mine") !== (at.seat === PERSON)) continue;
      if ((other && from === id) || (kind && !suits(game, id, kind, from))) continue;
      return one;
    }
    return null;
  }
  const onPlayer = (game, n) => summed([...told(game, "swaps")].filter(({ one }) => one.what === "count" && one.player).map(({ one }) => one), n);

  // Whether a token of this kind is one of those: "creature", "artifact", "Treasure".
  const isOf = (def, word) => !word || new RegExp(`\\b${Effects.capital(word)}\\b`).test(def.faces[0].type) || def.plain === word;
  /* The tokens that come in place of the ones of an action. `kindOf` makes the kind of card of a
   * token that is only words, and `offer` is what it is made for. */
  function created(game, action, kindOf, offer) {
    const Game = later.Game(),
      swaps = [...told(game, "swaps")].flatMap(({ one }) => (one.what === "create" ? [one] : []));
    if (!swaps.length || (action.seat ?? PERSON) !== PERSON) return [action];
    const defOf = ({ def, key, of }) => def || (of ? Game.defOf(game, game.cards[[of].flat()[0]]) : game.defs[key]),
      made = (token, n) => ({ type: "create", def: kindOf({ do: "create", token }, offer), n });
    let all = [{ ...action, n: action.n ?? 1 }];
    for (const { of, plus } of swaps)
      if (plus && all.some((each) => isOf(defOf(each), of)))
        all = [...all, made(plus.token, plus.n === "same" ? all.reduce((sum, { n }) => sum + n, 0) : plus.n)];
    for (const { each: names } of swaps)
      if (names) all = all.flatMap((one) => (names.includes(defOf(one).plain) ? names.map((name) => (name === defOf(one).plain ? one : { ...made({ name }, one.n), ...(one.tapped && { tapped: true }) })) : [one]));
    for (const { of, times } of swaps) if (times) all = all.map((one) => (isOf(defOf(one), of) ? { ...one, n: one.n * times } : one));
    for (const { of, as } of swaps) if (as) all = all.map((one) => (isOf(defOf(one), of) ? { ...made(as, one.n), ...(one.tapped && { tapped: true }) } : one));
    return all.every(({ def, of, key }) => def || of || key) ? all : null;
  }
  /* The ordinary actions of one thing that a card does, changed by the ones that change them. Null
   * when a token that has to come is not known. */
  function changed(game, each, actions, kindOf, offer) {
    if (each.do === "helper") return actions;
    const out = [];
    for (const action of actions) {
      if (action.type === "create") {
        const all = created(game, action, kindOf, offer);
        if (!all) return null;
        out.push(...all);
      } else if (action.type === "count" && action.by > 0 && action.kind !== "stun") {
        const groups = new Map();
        for (const id of action.ids) {
          const by = counted(game, id, action.kind, action.by, { price: each.price });
          groups.set(by, [...(groups.get(by) || []), id]);
        }
        for (const [by, ids] of groups) out.push({ ...action, ids, by });
      } else if (action.type === "player" && action.by > 0 && !action.seat) out.push({ ...action, by: onPlayer(game, action.by) });
      else out.push(action);
    }
    return out;
  }
  /* How many times more an ability of a card triggers, for something that happened: `what` is the
   * moment and `ids` the cards it was about, looked at in the game `then`. */
  function more(game, id, what, ids = [], then = game) {
    let n = 0;
    const seen = new Set();
    for (const { one, from } of told(game, "again")) {
      if (seen.has(from)) continue;
      const hit = one.when
        ? one.when === what && ids.some((each) => (then.cards[each] ? suits(then, each, one.kind, from) && (!one.side || (one.side === "mine") === (later.Game().whereIs(then, each)?.seat === PERSON)) : false))
        : one.of === "host"
          ? game.cards[from].on === id
          : !!game.cards[id] && !(one.other && from === id) && suits(game, id, one.of, from) && (!one.chosen || suits(game, id, { types: [[game.cards[from].chosen?.type || "none"]] }, from));
      if (!hit) continue;
      seen.add(from);
      n++;
    }
    return n;
  }
  /* What a card gives when it is tapped for `mana` ("GG"): every way it can be, with what others
   * add to it. */
  function tapped(game, id, mana) {
    let times = 1,
      all = [""];
    const letters = [...new Set(mana)];
    for (const { one, from } of told(game, "taps")) {
      if (one.to === "host" ? game.cards[from].on !== id : !suits(game, id, one.to, from)) continue;
      if (one.times) times *= one.times;
      else {
        const chosen = game.cards[from].chosen?.color,
          adds = one.add === "same" ? letters : one.add === "any" ? [..."WUBRG"] : one.add === "chosen" ? (chosen ? [chosen] : []) : [one.add];
        if (adds.length) all = all.flatMap((had) => adds.map((each) => had + each));
      }
    }
    return [...new Set(all.map((more) => mana.repeat(times) + [...more].sort().join("")))];
  }

  return { read, of, much, counted, goes, changed, more, tapped };
});
