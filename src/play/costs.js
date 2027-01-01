/* What there is to pay for a spell or an ability in a game, and what is done once it was paid. The
 * words are read by effects.js; here they meet the cards of the table: whether there is what to
 * pay with, what the person has to say first, and the offers (offers.js) that do it all in one
 * step. Nothing here changes the game.
 *
 *   presses(game, id)          the abilities of a card that can be used from where it is
 *   press(game, id, one, says) the offer of one of them, paid for
 *   fires(game, id)            the abilities that the person can say the moment of
 *   fire(game, id, one, says)  the offer of one of them
 *   questions(game, id)        what the person has to say of a spell before it resolves
 *   resolve(game, id, says)    the offers of the spell, with its price in the first of them
 *   ends(game, id, says)       where the card goes afterwards, as an action
 *   casts(game, id)            how a card can be cast from the graveyard
 *   makes(game, ids)           the mana that some cards give when they are tapped
 *   landsAllowed, handLimit, priced   what the cards on the table change for the player
 *
 * The mana is never asked for: the person counts it, and here it is only told how much it is. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(
    node ? require("./game.js") : root.PlayGame,
    node ? require("./cards.js") : root.PlayCards,
    node ? require("./aims.js") : root.PlayAims,
    node ? require("./conditions.js") : root.PlayConditions,
    node ? require("./effects.js") : root.PlayEffects,
    node ? require("./boosts.js") : root.PlayBoosts,
    node ? require("./instead.js") : root.PlayInstead,
    node ? require("./offers.js") : root.PlayOffers,
  );
  if (node) module.exports = api;
  else root.PlayCosts = api;
})(globalThis, function (Game, Cards, Aims, Conditions, Effects, Boosts, Instead, Offers) {
  "use strict";
  const { PERSON, amount, among } = Aims;
  const faceOf = (game, id) => Game.faceOf(game, game.cards[id]),
    zoneOf = (game, id) => Game.whereIs(game, id)?.zone || null;
  // What it does in this game, or nothing when a part of it is not for the table.
  function known(game, id, does) {
    const part = does && Offers.partOf(game, id, does);
    return part && !Offers.changed(game, part) ? part : null;
  }
  const offerOf = (game, id, does, more) => {
    const { def, side, copy } = game.cards[id];
    return { id, def: copy || def, side, n: 1, does, ...more };
  };

  /* ---- Whether there is what to pay with ---- */

  // The cards one part of a cost can be paid with.
  const payable = (game, id, on) => among(game, { ...on, kind: on.choose }, { id });
  function canPay(game, id, cost) {
    if (cost.or) return cost.or.some((each) => canPay(game, id, each));
    const card = game.cards[id],
      person = game.seats[PERSON],
      { library, hand } = person.zones,
      // X is said later, and may be none.
      need = (n) => (typeof n === "number" ? n : n?.x ? 0 : (amount(game, n, { id }) ?? Infinity)),
      has = (kind) => card.counters[kind] || 0;
    if (cost.tap && (card.tapped || Game.sick(game, id))) return false;
    if (cost.untap && !card.tapped) return false;
    if (cost.life && need(cost.life) > person.life) return false;
    if (cost.energy && need(cost.energy) > (person.counters.energy || 0)) return false;
    if (cost.counters && need(cost.counters.n) > has(cost.counters.kind)) return false;
    if (typeof cost.loyalty === "number" && -cost.loyalty > has("loyalty")) return false;
    if ((cost.mill || 0) > library.length || (cost.exileTop || 0) > library.length) return false;
    if (cost.detach && !card.on) return false;
    if (cost.stow > hand.filter((each) => each !== id).length) return false;
    // What it is on, which has to be there to be paid with.
    if (Object.values(cost).includes("host") && !(card.on && (cost.tapOther !== "host" || !game.cards[card.on].tapped))) return false;
    if (cost.strip?.apart) {
      const { kind, n, on } = cost.strip,
        held = (each) => (kind === "any" ? Object.values(game.cards[each].counters).reduce((a, b) => a + Math.max(0, b), 0) : game.cards[each].counters[kind] || 0);
      if (payable(game, id, on).reduce((sum, each) => sum + held(each), 0) < n) return false;
    } else if (cost.strip) {
      const { kind, n, on } = cost.strip,
        able = (each) => (kind === "any" ? Object.values(game.cards[each].counters) : [game.cards[each].counters[kind] || 0]).some((many) => many >= Math.max(1, need(n)));
      if (!(on === "self" ? [id] : payable(game, id, on)).some(able)) return false;
    }
    if (cost.discard?.random > hand.length || (cost.blight && !Aims.creaturesOf(game).length)) return false;
    // Of two things to sacrifice, the same one is not both.
    if (cost.also) {
      const lists = [cost.sacrifice, ...cost.also].flatMap((on) => (on === "self" ? [[id]] : Array(on.n?.x ? 0 : on.n || 1).fill(payable(game, id, on)))),
        fits = (i, used) => i === lists.length || lists[i].some((each) => !used.includes(each) && fits(i + 1, [...used, each]));
      if (!fits(0, [])) return false;
    }
    return ["sacrifice", "discard", "exile", "bounce", "tapOther", "untapOther", "crew", "release"].every((what) => {
      const on = cost[what];
      if (!on?.choose) return true;
      const ids = on.zone === "hand" && !Object.keys(on.choose).length ? hand.filter((each) => each !== id) : payable(game, id, on);
      if (on.total) return ids.reduce((sum, each) => sum + Math.max(0, Aims.sizeOf(game, each, on.total.of) || 0), 0) >= on.total.least;
      return ids.length >= (on.upTo ? 1 : need(on.n ?? 1));
    });
  }

  /* ---- Abilities ---- */

  // What an ability that is used only once is remembered by.
  const markOf = ({ cost, says }) => (cost.loyalty != null ? "loyalty" : says);
  /* The abilities that a card has where it is: its own and the ones that others give to it. Each
   * is { press, can, used, less }: `can` is whether it can be paid for now, `used` that it was
   * already used and only can be once, and `less` how much less mana it asks for. */
  function presses(game, id) {
    const card = game.cards[id],
      zone = zoneOf(game, id);
    if (!card || card.down || card.out) return [];
    const own = zone === "battlefield" && isMute(game, id) ? [] : faceOf(game, id).presses || [];
    return [...own, ...(zone === "battlefield" ? Boosts.granted(game, id).presses : [])]
      .filter((press) => (press.zone || "battlefield") === zone && offered(game, id, press))
      .map((press) => {
        const used = markOf(press) in (card.used || {}),
          met = !press.if || Conditions.holds(game, id, press.if),
          less = press.less ? press.less.n * (amount(game, press.less.each, { id }) || 0) : 0;
        return { press, can: met && !used && canPay(game, id, press.cost), ...(used && { used }), ...(less && { less }) };
      });
  }
  const offered = (game, id, { does, modes }) => (modes ? modes.list.some((mode) => !Offers.isPicked(game, id, modes, mode) && known(game, id, mode.does)) : !!does && known(game, id, does)?.length !== 0);
  // What the table cannot do in this game is still paid for here, and told with its words.
  const byHand = ({ says }) => [{ do: "hand", says: says.replace(/^[^:"]*: /, "") }];
  const picks = (game, { modes }, places = []) => (modes ? Offers.picksOf(game, modes, places) : []);
  // Something on the card takes its abilities away.
  const isMute = (game, id) => Boosts.isPlain(game, id) || Game.attachedTo(game, id).some((on) => !on.down && !on.out && Game.faceOf(game, on).bends?.includes("host"));
  // `says.modes` are the places of the modes that were chosen, in the order of the card.
  function press(game, id, one, says = {}) {
    const does = one.modes ? Effects.joined((says.modes || []).map((i) => one.modes.list[i].does || [])) : one.does,
      part = known(game, id, does) || (does && !one.modes && byHand(one));
    if (!part) return null;
    const once = one.cost.loyalty != null || one.once || one.ever,
      use = once ? [{ do: "use", what: markOf(one), ...(!one.ever && { brief: true }) }] : [];
    const price = Effects.priceOf(one.cost).map((each) => (one.cycles && each.do === "discard" ? { ...each, cycled: true } : each));
    return offerOf(game, id, Effects.joined([price, use, picks(game, one, says.modes), part]), {
      says: one.says,
      ...(zoneOf(game, id) !== "battlefield" && { gone: true }),
      ...(one.may && { may: true }),
      ...(says.x != null && { x: says.x }),
    });
  }

  /* ---- Moments that the table does not see ---- */

  const STEP = /^(?:upkeep|draw|main|combat|second|end)$/,
    ANYBODY = /^(?:enters|dies|leaves|tapped|untapped)$/;
  /* Whether a moment that the table knows can come without it being seen. The horde has its cards
   * here. Of the other opponents there are none, and only a race has their turns and their life. */
  function unseen(game, { what, self, host, side, whose }) {
    if (game.horde || self || host) return false;
    if (whose === "theirs" || whose === "each") return !game.race || !(STEP.test(what) || what === "lost");
    return side === "theirs" || (!side && !whose && ANYBODY.test(what));
  }
  const needsWho = (does) => JSON.stringify(does).includes('"came":"player"');
  /* The abilities that go off when the person says so, as { fire, can, who }: what an opponent does
   * somewhere else, and the moments and conditions that are not read (answers.js). `who` has the
   * players it may be about, when that changes what it does. */
  function fires(game, id) {
    const card = game.cards[id],
      zone = zoneOf(game, id);
    if (!card || card.down || card.out || card.seat !== PERSON || (zone === "battlefield" && isMute(game, id))) return [];
    const { fires: own = [], answers = [], says = [] } = faceOf(game, id),
      read = answers.flatMap((one, i) => {
        if (!one.when.some((when) => unseen(game, when)) || own.some((each) => each.says === says[i])) return [];
        const { when, if: _, once, ...rest } = one;
        return [{ ...rest, ...(once && { turn: true }), says: says[i], who: "theirs" }];
      });
    return [...own, ...read].flatMap((fire) => {
      if ((fire.zone || "battlefield") !== zone) return [];
      const all = fire.modes ? fire.modes.list.flatMap(({ does }) => does || []) : fire.does,
        others = game.horde ? ["horde"] : (game.race && !game.race.over ? game.race.foes : []).flatMap((foe, n) => (foe.out ? [] : ["foe:" + n])),
        who = needsWho(all) ? [...(fire.who === "any" ? ["you"] : []), ...others] : [],
        does = (part) => part && fired(game, id, part, who[0])?.length;
      if (needsWho(all) && !who.length) return [];
      if (!(fire.modes ? fire.modes.list.some((mode) => !Offers.isPicked(game, id, fire.modes, mode) && does(mode.does)) : does(fire.does))) return [];
      const used = fire.turn && fire.says in (card.used || {});
      return [{ fire, can: !used && (!fire.if || Conditions.holds(game, id, fire.if)), who }];
    });
  }
  const fired = (game, id, does, who) => known(game, id, Offers.toldBy(game, id, does, who));
  function fire(game, id, one, { modes = [], who } = {}) {
    const part = fired(game, id, one.modes ? Effects.joined(modes.map((i) => one.modes.list[i].does || [])) : one.does, who);
    if (!part) return null;
    // Whoever says that it came has said yes to it.
    return offerOf(game, id, Effects.joined([one.turn ? [{ do: "use", what: one.says, brief: true }] : [], picks(game, one, modes), part]), {
      says: one.says,
      ...(zoneOf(game, id) !== "battlefield" && { gone: true }),
    });
  }

  /* ---- A spell ---- */

  const WAYS = ["kicker", "bargain", "gift", "teamwork", "overload", "cleave", "instead", "buyback", "entwine", "escalate", "multikicker", "replicate"],
    // The ones that can be paid for more than once.
    MANY = ["escalate", "multikicker", "replicate"];
  const castOf = (game, id) => (game.past?.cast || []).findLast((each) => each.id === id),
    // How it was cast, when that was from the graveyard.
    fromGrave = (game, id, says) => (castOf(game, id)?.from === "graveyard" && (halfOf(game, id, says)?.casts || faceOf(game, id).casts)?.[0]) || null;
  /* The part of the card that is the spell: the card itself, its only half that is one, or the
   * one of two that the person said. With "both" they are fused into one. */
  // The parts that it can be, from where it was cast: aftermath is only for the graveyard, and
  // is all that there is for it there.
  function openTo(game, id) {
    const { halves } = faceOf(game, id),
      late = castOf(game, id)?.from === "graveyard" || zoneOf(game, id) === "graveyard",
      after = halves.findIndex((each) => each.casts?.some((cast) => cast.way === "aftermath"));
    return halves.map((_, i) => i).filter((i) => after < 0 || (i === after) === late);
  }
  const halfSaid = (game, id, { half } = {}) => half ?? castOf(game, id)?.half;
  function halfOf(game, id, says) {
    const face = faceOf(game, id),
      { halves } = face,
      half = halfSaid(game, id, says);
    if (!halves) return face;
    const open = openTo(game, id);
    // A creature with an adventure is the creature, until its adventure is what was cast.
    if (half == null && !Cards.isSpell(face.type)) return face;
    if (half !== "both") return halves[open.length === 1 ? open[0] : half] || null;
    const spells = halves.map((each) => each.spell);
    // Two that ask for something else, or whose modes are chosen, are for the person.
    if (!face.fuse || spells.some((spell) => !spell?.does || Object.keys(spell).some((key) => key !== "spell" && key !== "does"))) return null;
    return { spell: { spell: true, does: Effects.joined(spells.map((spell) => spell.does)) } };
  }
  /* What the person has to say before a spell resolves, as data:
   *
   *   { what: "half", list: [{ says, half, known }] }          which part of a split card it is, before the rest
   *   { what: "price", list: [{ says, can }] }                 one of several prices
   *   { what: "ways", list: [{ way, says, can, many? }] }      what was paid for besides, any of them
   *   { what: "modes", least, most, list: [{ says, known }] }  what it does; `most` counts a commander.
   *          With `worth` each one has its own, and together they have no more than it
   *
   * The answer to all of them goes in one object: { half: 1, price: 0, ways: ["kicker"],
   * times: { replicate: 2 }, modes: [0, 2] }. Nothing is asked when there is nothing to choose. */
  function questions(game, id, says = {}) {
    const { halves, fuse } = faceOf(game, id),
      spell = halfOf(game, id, says)?.spell,
      asked = [];
    if (halves && Cards.isSpell(faceOf(game, id).type) && halfSaid(game, id, says) == null && openTo(game, id).length > 1) {
      const isKnown = (half) => !!halfOf(game, id, { half })?.spell;
      const list = halves.map((each, half) => ({ says: each.name, half, known: isKnown(half) }));
      // Only what is in the hand can be fused.
      if (fuse && castOf(game, id)?.from !== "graveyard") list.push({ says: halves.map((each) => each.name).join(" // "), half: "both", known: isKnown("both") });
      return [{ what: "half", list }];
    }
    if (!spell) return asked;
    if (spell.price?.or) asked.push({ what: "price", list: spell.price.or.map((cost) => ({ says: cost.says, can: canPay(game, id, cost) })) });
    const list = WAYS.flatMap((way) => {
      const one = spell[way];
      if (!one || (way === "instead" && isOnlyMana(one.cost))) return [];
      return [{ way, says: one.says, can: canPay(game, id, one.cost) && (!one.if || Conditions.holds(game, id, one.if)), ...(MANY.includes(way) && { many: true }) }];
    });
    if (list.length) asked.push({ what: "ways", list });
    const base = baseOf(game, id, says);
    if (base.modes && !says.ways?.includes("entwine")) {
      const { least, most, list, led, more, worth } = base.modes,
        // Whoever has a commander, or what else it asks for, may choose more.
        wider = led && Conditions.holds(game, id, { commander: "yours" }) ? led : more && Conditions.holds(game, id, more.if) ? more.most : most;
      asked.push({ what: "modes", least, most: wider, ...(worth && { worth }), list: list.map((mode) => ({ says: mode.says, known: !!known(game, id, mode.does), ...(mode.cost && { cost: mode.cost }), ...(mode.worth && { worth: mode.worth }) })) });
    }
    return asked;
  }
  const isOnlyMana = (cost) => Object.keys(cost).every((key) => key === "mana" || key === "says");
  // The text that counts, with what was paid for and with what is so now.
  function baseOf(game, id, says) {
    const { spell } = halfOf(game, id, says),
      { ways = [] } = says,
      paid = ["overload", "cleave", "kicker", "bargain", "gift", "teamwork"].find((way) => ways.includes(way) && spell[way]);
    if (paid) return spell[paid];
    return spell.so && Conditions.holds(game, id, spell.so.if) ? spell.so : spell;
  }
  /* The offers of a spell, the first of them with all that was paid, and one more for its copies.
   * Null when something that it would do is not for the table: a mode that nobody knows how to
   * do is for the person, and so is the whole spell then. */
  function resolve(game, id, says = {}) {
    const spell = halfOf(game, id, says)?.spell,
      { ways = [], times = {}, price = 0, modes = [], x } = says;
    if (!spell) return null;
    const base = baseOf(game, id, says),
      picked = ways.includes("entwine") ? base.modes?.list.map((_, i) => i) || [] : [...modes].sort((a, b) => a - b),
      lists = picked.map((i) => base.modes?.list[i]?.does);
    if (lists.some((does) => !does) || (base.modes && !picked.length)) return null;
    // More than the spell gives to choose with.
    if (base.modes?.worth && picked.reduce((sum, i) => sum + base.modes.list[i].worth, 0) > base.modes.worth) return null;
    const does = known(game, id, Effects.joined([base.does || [], ...lists]));
    if (!does) return null;
    const from = fromGrave(game, id, says),
      costs = [
        spell.price?.or ? spell.price.or[price] : spell.price,
        ...ways.flatMap((way) => (spell[way] ? Array(MANY.includes(way) ? times[way] || 1 : 1).fill(spell[way].cost) : [])),
        from?.cost,
      ].filter(Boolean),
      more = { gone: true, spell: true, ...(base.may && { may: true }), ...(x != null && { x }) };
    // The own price comes first: "the sacrificed creature" is the one of it.
    const paid = costs.map(Effects.priceOf),
      offers = [offerOf(game, id, Effects.joined([...paid, does]), more)],
      copies = copiesOf(game, id, says);
    if (copies) offers.push({ ...offerOf(game, id, does, more), n: copies });
    return offers;
  }
  // Storm copies it for each spell before it in this turn, and replicate for each time.
  function copiesOf(game, id, says) {
    const { spell } = halfOf(game, id, says),
      { ways = [], times = {} } = says,
      cast = game.past?.cast || [],
      at = cast.findLastIndex((each) => each.id === id);
    return (spell.storm ? (at < 0 ? cast.length : at) : 0) + (ways.includes("replicate") && spell.replicate ? times.replicate || 1 : 0);
  }
  // What was cast is called as it is, and not as the whole card.
  const nameOf = (game, id, says) => halfOf(game, id, says)?.name || faceOf(game, id).name;
  // Where the card goes when it is done. An adventure waits in exile, for its creature to be cast
  // from there, and an omen is shuffled into the library.
  function ends(game, id, says = {}) {
    const card = game.cards[id],
      { ways = [] } = says,
      part = halfOf(game, id, says),
      { spell, way } = part || {},
      { from, ends: instead } = castOf(game, id) || {};
    if (part && part === faceOf(game, id) && !Cards.isSpell(part.type)) return { type: "move", ids: [id], zone: "battlefield" };
    const zone = card.commander
        ? "command"
        : fromGrave(game, id, says)?.ends || (way === "adventure" ? "exile" : ways.includes("buyback") && spell?.buyback ? "hand" : spell?.rebound && from === "hand" ? "exile" : "graveyard");
    if (instead && zone === "graveyard") return { type: "move", ids: [id], ...(instead === "bottom" ? { zone: "library", place: "bottom" } : { zone: instead }) };
    // The creature of an adventure may be cast from there.
    if (way === "adventure" && zone === "exile") return { type: "move", ids: [id], zone, then: [{ type: "allow", ids: [id], cast: true }] };
    if (way === "omen" && zone !== "command") return { type: "move", ids: [id], zone: "library", then: [{ type: "shuffle" }] };
    return { type: "move", ids: [id], zone };
  }

  /* How a card can be cast from the graveyard: { cast, can }. A spell goes to the stack as any
   * other, and its price is paid when it resolves. A permanent has `offer`: its price and then
   * the card on the table. */
  function casts(game, id) {
    const zone = zoneOf(game, id),
      card = game.cards[id];
    const { halves = [], casts: own = [] } = faceOf(game, id);
    return [...own, ...halves.flatMap((each, half) => (each.casts || []).map((cast) => ({ ...cast, half })))]
      .filter((cast) => cast.zone === zone && card.seat === PERSON)
      .map((cast) => {
        const can = canPay(game, id, cast.cost) && (!cast.if || Conditions.holds(game, id, cast.if)),
          permanent = !Cards.isSpell(faceOf(game, id).type) && !cast.side && cast.half == null;
        return {
          cast,
          can,
          ...(permanent && {
            offer: offerOf(
              game,
              id,
              Effects.joined([Effects.priceOf(cast.cost), [{ do: "raise", on: "self" }, ...(cast.counters ? [{ do: "count", ...cast.counters, on: "self" }] : [])]]),
              { gone: true, says: cast.says },
            ),
          }),
        };
      });
  }

  /* ---- The mana that is made ---- */

  /* What each card gives when it is tapped, with what others add to it (instead.js) and the
   * abilities that they give to it (boosts.js). */
  function madeOf(game, id) {
    const card = game.cards[id];
    if (card.down) return [];
    const led = Object.values(game.cards).flatMap((one) => (one.commander && one.seat === PERSON ? game.defs[one.def].colors : [])),
      own = (faceOf(game, id).makes || []).flatMap((each) => (each === "id" ? led : [each])),
      all = [...new Set([...(isMute(game, id) ? [] : own), ...Boosts.madeBy(game, id)])];
    return [...new Set(all.flatMap((mana) => Instead.tapped(game, id, mana)))];
  }
  // What all of them could make, each one by itself.
  function makes(game, ids) {
    const [first = [], ...rest] = ids.map((id) => madeOf(game, id));
    return first.filter((each) => rest.every((list) => list.includes(each)));
  }
  /* The damage that comes with that mana: "Tapped for {W} or {U}, this land deals 1 damage to
   * you." A color that it also makes with no damage is not among those (cards.js). */
  function pain(game, ids, mana) {
    return ids.reduce((sum, id) => {
      const { pain: hurt, makes: own = [] } = faceOf(game, id);
      if (!hurt || isMute(game, id)) return sum;
      // What others add to it (instead.js) comes with either of them.
      const from = [...new Set([...own, ...hurt.colors])].filter((each) => Instead.tapped(game, id, each).includes(mana));
      return sum + (from.length && from.every((each) => hurt.colors.includes(each)) ? hurt.n : 0);
    }, 0);
  }

  /* ---- What the cards on the table change for the player ---- */

  // The rules of one name that the cards of the person, or of everybody, have now.
  function rules(game, name) {
    return game.seats[PERSON].zones.battlefield.flatMap((id) => {
      const card = game.cards[id],
        rule = !card.down && !card.out && !isMute(game, id) ? faceOf(game, id).rules?.[name] : null;
      return rule == null ? [] : [{ id, rule }];
    });
  }
  // How many lands may be played in this turn, counting those that were.
  const landsAllowed = (game) => 1 + [...rules(game, "lands"), ...rules(game, "landsEach")].reduce((sum, { rule }) => sum + rule, 0);
  // The most cards the hand keeps at the end of the turn, or Infinity. The last one to come counts.
  function handLimit(game) {
    if (rules(game, "noHandLimit").length) return Infinity;
    return rules(game, "handLimit").at(-1)?.rule ?? 7;
  }
  /* How much less and how much more mana a card asks for now: { less, more }. The tax of a
   * commander is in the game already. */
  function priced(game, id) {
    const face = faceOf(game, id),
      zone = zoneOf(game, id),
      sum = { less: 0, more: 0 };
    if (Cards.has(face.type, "Land")) return sum;
    for (const [name, key] of [["cheaper", "less"], ["dearer", "more"]])
      for (const { id: from, rule } of rules(game, name))
        for (const { kind, n, from: where, who } of rule) {
          if (who === "opponents" || (where && where !== zone)) continue;
          if (isOfSpell(game, id, kind, from)) sum[key] += n;
        }
    return sum;
  }
  function isOfSpell(game, id, { chosen, ...kind }, from) {
    if (!Conditions.is(game, id, kind)) return false;
    if (!chosen) return true;
    const type = game.cards[from].chosen?.type;
    return !!type && Aims.suits(game, id, { types: [[type]] }, { id: from });
  }

  return { canPay, presses, press, fires, fire, questions, resolve, ends, nameOf, casts, makes, pain, landsAllowed, handLimit, priced };
});
