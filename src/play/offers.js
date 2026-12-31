/* What the table may offer to do after an action: a card of the person answers to something that
 * just happened (answers.js), and here is told which card it was, how many times and with what
 * ordinary actions it is done. Nothing here changes the game, and nothing goes in its record
 * until the person says yes: what is offered is only forgotten when nobody wants it.
 *
 * An offer is { id, def, side, n, does, may, gone, x, news, chosen }: the card, its kind, how many
 * times it answered, what it does each time (effects.js), and whether the card had already left.
 * What the table saw come and does not know how to do is in `byHand`: { id, def, side, gone, says }.
 *
 * `asks` says what the person still has to choose for it, and the answers go in `x` and in
 * `chosen`, by the place of each thing in `does`. An empty list there is somebody who is not on
 * this table. `news` is what came with the moment: { n, ids }, "that much" and "that creature". A spell that resolves and an
 * ability that was paid for are offers as well: { id, def, side, n: 1, does }. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(
    node ? require("./game.js") : root.PlayGame,
    node ? require("./cards.js") : root.PlayCards,
    node ? require("./keywords.js") : root.PlayKeywords,
    node ? require("./conditions.js") : root.PlayConditions,
    node ? require("./aims.js") : root.PlayAims,
    node ? require("./random.js") : root.PlayRandom,
    node ? require("./instead.js") : root.PlayInstead,
    node ? require("./boosts.js") : root.PlayBoosts,
  );
  if (node) module.exports = api;
  else root.PlayOffers = api;
})(globalThis, function (Game, Cards, Keywords, Conditions, Aims, Random, Instead, Boosts) {
  "use strict";
  const { PERSON, HORDE, amount, among, creaturesOf, foesOf, idsOf, isPlayer } = Aims,
    MOST = 100; // times one card answers to one action: past that it is no longer a table
  const PICTURE = (id) => `https://cards.scryfall.io/normal/front/${id[0]}/${id[1]}/${id}.jpg`;

  /* ---- What is on the table ---- */

  const fieldOf = (game, seat) => game.seats[seat]?.zones.battlefield || [],
    everyone = (game) => game.seats.flatMap((_, seat) => fieldOf(game, seat).map((id) => ({ id, seat })));
  // Whether a card is there with its text: not face down, not phased out, and with nothing on it
  // that takes its abilities away.
  function speaks(game, id) {
    const card = game.cards[id];
    return (
      !card.down &&
      !card.out &&
      !Game.attachedTo(game, id).some((on) => !on.down && !on.out && Game.faceOf(game, on).bends?.includes("host"))
    );
  }
  // What the cards on the table change in what others do.
  function bentIn(...games) {
    const found = new Set();
    for (const game of games)
      for (const { id } of everyone(game)) {
        const card = game.cards[id];
        if (!card.down && !card.out) for (const what of Game.faceOf(game, card).bends || []) found.add(what);
      }
    return found;
  }
  const { is, was } = Conditions;

  /* ---- What just happened ---- */

  function happened(before, game, told, { gained = [], lost = [], step = [], their = [] }) {
    const were = new Map(everyone(before).map((one) => [one.id, one])),
      are = new Map(everyone(game).map((one) => [one.id, one])),
      gone = new Map(told.filter((each) => each.what === "gone").map((each) => [each.id, each.zone])),
      left = [...were.values()].filter(({ id }) => !are.has(id)),
      stayed = [...are.values()].filter(({ id }) => were.has(id)),
      buried = (id) => gone.get(id) === "graveyard" || game.seats.some(({ zones }) => zones.graveyard.includes(id)),
      mine = (ids) => ids.filter((id) => were.get(id)?.seat === PERSON).map((id) => ({ id, seat: PERSON })),
      // The attack of the person, in a race or against the horde.
      sent = new Set(told.flatMap(({ what, ids }) => ((what === "attack" || what === "hit") && ids) || [])),
      // A turn starts with nothing written down, so all that is there is new.
      fresh = told.some(({ what }) => what === "turn" || what === "wake"),
      old = (fresh ? null : before.past) || {},
      added = (key) => (game.past?.[key] || []).slice(old[key]?.length || 0),
      drawn = (game.past?.drew || 0) - (old.drew || 0),
      turned = (to) => ({ state: game, ones: stayed.filter(({ id }) => game.cards[id].tapped === to && before.cards[id].tapped !== to) });
    // The counters that came, also to a card that came with them.
    const grown = [...are.values()].flatMap((one) => {
      const had = were.has(one.id) ? before.cards[one.id].counters : {},
        more = Object.entries(game.cards[one.id].counters)
          .map(([kind, n]) => [kind, n - (had[kind] || 0)])
          .filter(([, n]) => n > 0);
      return more.length ? [{ ...one, added: Object.fromEntries(more) }] : [];
    });
    return {
      enters: { state: game, ones: [...are.values()].filter(({ id }) => !were.has(id)) },
      leaves: { state: before, ones: left },
      dies: { state: before, ones: left.filter(({ id }) => buried(id)) },
      attacks: { state: before, ones: mine([...sent]) },
      blocks: { state: game, ones: mine([...new Set(told.flatMap(({ what, blocks }) => (what === "block" ? Object.values(blocks).flat() : [])))]) },
      tapped: turned(true),
      untapped: turned(false),
      counters: grown,
      // The blows of each opponent that was hit, one line for each.
      hits: told.flatMap(({ hits }) => (hits?.length ? [hits.filter(([id]) => were.get(id)?.seat === PERSON)] : [])),
      cast: { added: added("cast"), old: old.cast || [] },
      discard: added("discarded"),
      sacrificed: { state: before, ones: added("sacrificed") },
      drawn: {
        n: drawn,
        old: old.drew || 0,
        ids: told.flatMap(({ what, ids }) => (what === "draw" ? ids.filter((id) => game.cards[id]?.seat === PERSON) : [])),
      },
      life: gained,
      lost,
      step,
      their,
    };
  }

  /* ---- How many times a card answers ---- */

  // Of the ones it is told of, those that a moment is about.
  function meant(id, when, state, ones) {
    if (when.self) return ones.filter((one) => one.id === id && one.seat === PERSON);
    if (when.host) return ones.filter((one) => one.id === state.cards[id]?.on);
    return ones.filter(
      (one) =>
        !(when.other && one.id === id) &&
        (!when.side || (when.side === "mine") === (one.seat === PERSON)) &&
        is(state, one.id, when),
    );
  }
  // One time for each of them, or only one for all.
  const each = (ids, once) => (once && ids.length ? [{ ids }] : ids.map((id) => ({ ids: [id] })));
  const sum = (list) => list.reduce((all, n) => all + n, 0);

  const EVENTS = {
    life: (id, when, news) => news.life,
    lost: (id, when, news) => news.lost,
    attacks(id, when, news) {
      const { state, ones } = news.attacks;
      if (when.you) {
        const fit = ones.filter((one) => is(state, one.id, when));
        return fit.length >= (when.least || 1) ? [{ ids: fit.map((one) => one.id) }] : [];
      }
      if (when.alone && ones.length !== 1) return [];
      if (when.with && ones.length <= when.with) return [];
      return each(meant(id, when, state, ones).map((one) => one.id), when.once);
    },
    cast(id, when, { cast }, game) {
      const found = cast.added.filter((one) => was(game, one, when));
      if (!when.nth) return each(found.map((one) => one.id), false);
      const before = cast.old.filter((one) => was(game, one, when)).length,
        one = found[when.nth - before - 1];
      return one ? [{ ids: [one.id] }] : [];
    },
    drawn(id, when, { drawn }) {
      if (drawn.n <= 0) return [];
      if (when.nth) {
        const at = when.nth - drawn.old - 1;
        return at >= 0 && at < drawn.n ? [{ ids: drawn.ids.slice(at, at + 1) }] : [];
      }
      return when.once ? [{ ids: drawn.ids }] : Array.from({ length: drawn.n }, (_, i) => ({ ids: drawn.ids.slice(i, i + 1) }));
    },
    discard: (id, when, news, game) => each(news.discard.filter((one) => is(game, one, when)), when.once),
    sacrificed(id, when, { sacrificed: { state, ones } }) {
      const found = ones.filter((one) =>
        when.self ? one.id === id : !(when.other && one.id === id) && was(state, one, when),
      );
      return each(found.map((one) => one.id), when.once);
    },
    hits(id, when, { hits }, game, before) {
      return hits.flatMap((line) => {
        const fit = new Set(meant(id, when, before, line.map(([one]) => ({ id: one, seat: PERSON }))).map((one) => one.id)),
          blows = line.filter(([one]) => fit.has(one));
        if (!when.once) return blows.map(([one, n]) => ({ ids: [one], n }));
        return blows.length ? [{ ids: [...fit], n: sum(blows.map(([, n]) => n)) }] : [];
      });
    },
    counters(id, when, { counters }, game) {
      const amount = ({ added }) => (when.kind ? added[when.kind] || 0 : sum(Object.values(added))),
        found = meant(id, when, game, counters).filter((one) => amount(one) > 0);
      if (when.once) return found.length ? [{ ids: found.map((one) => one.id), n: sum(found.map(amount)) }] : [];
      if (when.each) return found.flatMap((one) => Array(amount(one)).fill({ ids: [one.id] }));
      return found.map((one) => ({ ids: [one.id], n: amount(one) }));
    },
  };
  // The times that a card answers to one of its moments, each with what came with it.
  function eventsOf(id, when, news, game, before) {
    if (EVENTS[when.what]) return EVENTS[when.what](id, when, news, game, before);
    const now = news[when.what];
    if (now) return each(meant(id, when, now.state, now.ones).map((one) => one.id), when.once);
    const mine = when.whose !== "theirs" && news.step.includes(when.what),
      theirs = !!when.whose && news.their.includes(when.what);
    return mine || theirs ? [{}] : [];
  }
  // The moments that are about what was there before the action.
  const LOOKS_BACK = /^(?:dies|leaves|attacks|hits|sacrificed)$/;
  /* What came with the moments, for what the card does with "that much" or "that creature". A
   * life that changed keeps its own, which grows while it is still being pressed. */
  function newsOf(events) {
    if (events.length === 1 && events[0].n != null && !events[0].ids) return events[0];
    const ids = events.flatMap((one) => one.ids || []),
      counted = events.some((one) => one.n != null),
      n = counted ? sum(events.map((one) => one.n || 0)) : ids.length;
    return n ? { n, ids } : null;
  }
  const usesThat = (does) => JSON.stringify(does).includes('"that"');

  // What changes each thing it does, when it is not told by its own name.
  const BENT = {
    drain: ["lose"],
    burn: ["lose", "burn"],
    hurt: ["lose", "burn"],
    treat: ["gain"],
    damage: ["burn", "lose", "dies"],
    destroy: ["dies"],
    sacrifice: ["dies"],
    discard: ["mill"],
    ...Object.fromEntries(["player", "bolster", "explore", "proliferate"].map((what) => [what, ["count"]])),
    ...Object.fromEntries(["amass", "incubate"].map((what) => [what, ["create", "count"]])),
  };
  const bentBy = ({ do: what }, bent) => (BENT[what] || [what]).some((each) => bent.has(each));
  // Whether a card on the table changes what an effect does, so that nobody knows it from here.
  function changed(game, does) {
    const bent = bentIn(game);
    return does.some((each) => bentBy(each, bent));
  }
  const alive = (game) => (game.race && !game.race.over ? game.race.foes.flatMap((foe, n) => (foe.out ? [] : [n])) : []);
  const FOES = ["drain", "burn", "treat"],
    // What the numbers of an opponent of a race can show.
    COUNTED_ON_THEM = /^(?:draw|mill|gain|lose|damage)$/,
    pointsAt = ({ on, who }) => [on, who].find((each) => typeof each?.target === "string")?.target,
    isAgainst = (each) => FOES.includes(each.do) || each.who === "opponents" || (pointsAt(each) === "opponent" && !each.on?.walkers);
  /* What of it there is to do in this game: nothing at all when it is all about somebody who is
   * not here, and null when a part of it is not for the table, which leaves it to the person.
   * `news` is the number of what happened, when there is one. */
  function partOf(game, id, does, news) {
    const { race, horde } = game,
      words = game.cards[id] ? Keywords.on(game, id, Game) : new Set(),
      kept = [],
      place = new Map(); // where each one that stays was before
    for (const [i, own] of does.entries()) {
      let each = own;
      const { do: what, on, who } = each,
        n = [each.n, each.power, each.toughness, on?.n].filter((one) => typeof one === "object");
      if (n.some((one) => (one.that && news == null) || (one.side === "theirs" && !horde))) return null;
      // What the cards of the other side had is not known where there are none.
      if (n.some((one) => one.on?.same != null && !place.has(one.on.same))) return null;
      if (on?.same != null && !place.has(on.same)) continue;
      if (on?.side === "theirs" && !horde) continue;
      if (who?.same != null && !place.has(who.same)) {
        // "Its controller loses 2 life": one of the opponents, and the person knows which.
        if (!race || !COUNTED_ON_THEM.test(what)) continue;
        const { who: _, ...rest } = each;
        each = { ...rest, on: { target: "opponent", n: 1 } };
      }
      if (isAgainst(each)) {
        if (!race && !horde) continue;
        // The horde has no life to lose, no hand and nothing to choose: only damage and milling
        // take cards from it. What the person gets besides still comes.
        if (horde && !/^(?:burn|damage|mill)$/.test(what)) {
          if (what === "sacrifice") return null;
          continue;
        }
        if (race && !alive(game).length) return [];
        if (race && !FOES.includes(what) && !COUNTED_ON_THEM.test(what)) continue;
      }
      if (horde && who === "each" && /^(?:sacrifice|create)$/.test(what)) return null;
      if (/^(?:burn|damage)$/.test(what) && ["lifelink", "infect", "wither"].some((word) => words.has(word))) return null;
      place.set(i, kept.length);
      kept.push(each);
    }
    return kept.length === does.length ? kept : kept.map((each) => moved(each, (at) => ({ same: place.get(at) })));
  }
  // The same thing with what it points back to in another place of the list.
  function moved(value, to) {
    if (Array.isArray(value)) return value.map((each) => moved(each, to));
    if (!value || typeof value !== "object") return value;
    if (value.same != null) return to(value.same);
    return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, moved(each, to)]));
  }

  // Alone at the table, what is only about an opponent asks for nothing.
  const concerns = (game, says) => !!(game.race || game.horde || game.ghost) || !/\b(?:opponents?|defending player)\b/.test(says);

  // The words of the card that an offer comes from.
  const WORDS = new WeakMap(),
    saysOf = (offer) => WORDS.get(offer);

  /* ---- Following a game ---- */

  function watch() {
    let run = null, // the life changed point by point, which is one thing that happened
      hand = [], // what the last action left for the person
      seen = []; // the steps of the turn that already came: [name, turn, record.at]
    const pressed = new Map(); // a life that changed -> [record.at, how much] of each press
    // What the life gained and lost, each time it happened.
    function lifeOf(before, game, told, action, at) {
      if (action.type !== "life" || action.then || action.seat) {
        run = null;
        const own = told.filter((line) => !line.seat);
        return {
          gained: own.filter(({ what, from, to }) => what === "life" && to > from).map(({ from, to }) => ({ n: to - from })),
          lost: own.flatMap(({ what, from, to, by }) =>
            what === "life" && to < from ? [{ n: from - to }] : what === "damage" && by > 0 ? [{ n: by }] : [],
          ),
        };
      }
      run ||= { from: before.seats[PERSON].life, gained: null, lost: null };
      const by = game.seats[PERSON].life - run.from,
        found = { gained: [], lost: [] };
      for (const [way, n] of [["gained", by], ["lost", -by]]) {
        if (n <= 0) continue;
        if (!run[way]) {
          run[way] = { n };
          found[way] = [run[way]];
          pressed.set(run[way], []);
        }
        run[way].n = n;
        pressed.get(run[way]).push([at, n]);
      }
      return found;
    }
    function stepsOf(before, game, told, at) {
      const step = [],
        their = [],
        said = (what) => told.some((line) => line.what === what);
      if (game.turn > before.turn) step.push("upkeep", "draw", "main");
      else if (game.phase !== before.phase && !game.horde?.on && ["combat", "second", "end"].includes(game.phase)) step.push(game.phase);
      // The only other side that has turns is the horde.
      if (said("wake")) their.push("upkeep");
      if (said("sleep")) their.push("end");
      if (said("attack") && game.horde?.on) their.push("combat");
      return {
        step: step.filter((each) => first(each, game, at)),
        their: their.filter((each) => first("their " + each, game, at)),
      };
    }
    function first(step, game, at) {
      if (seen.some(([name, turn]) => name === step && turn === game.turn)) return false;
      seen.push([step, game.turn, at]);
      return true;
    }
    function find(before, game, told, news, at) {
      const bent = bentIn(before, game),
        offers = [];
      hand = [];
      const mine = fieldOf(game, PERSON),
        old = fieldOf(before, PERSON),
        here = [...mine, ...old.filter((id) => !mine.includes(id))];
      for (const id of here) {
        // The one that left is read as it was, and so is what it saw leave with it.
        for (const looksBack of [false, true]) {
          const state = looksBack ? before : game;
          if (!(looksBack ? old : mine).includes(id) || !speaks(state, id)) continue;
          const card = state.cards[id],
            face = Game.faceOf(state, card);
          // What others on the table give to it is as its own (boosts.js).
          const given = Boosts.granted(state, id),
            worded = (answers = [], texts = []) => answers.map((one, i) => ({ ...one, says: texts[i] }));
          [...worded(face.answers, face.says), ...(face.hand || []), ...worded(given.answers, given.says), ...given.hand].forEach(({ when, does, may, turn, if: asked, says }, i) => {
            const
              gone = !mine.includes(id),
              moments = when
                .filter(({ what }) => LOOKS_BACK.test(what) === looksBack)
                /* What came with it is seen by a card that just entered, and the counters that
                 * it came with. Nothing else is. */
                .filter(({ what, self }) => looksBack || what === "enters" || (what === "counters" && self) || old.includes(id))
                .filter(({ what }) => !(what === "dies" && bent.has("dies")));
            // As many times as the others on the table make of it (instead.js).
            let events = moments.flatMap((each) =>
              eventsOf(id, each, news, game, before).flatMap((one) => Array(1 + Instead.more(state, id, each.what, one.ids, looksBack ? before : game)).fill(one)),
            );
            if (!events.length || events.length > MOST) return;

            // The end step of the other side is over, with its turn, when the table hears of it.
            const then = gone || (news.their.includes("end") && moments.some(({ what, whose }) => what === "end" && whose)) ? before : game,
              met = !asked || Conditions.holds(then, id, asked);
            if (!met && !Conditions.unsure(then, asked)) return;
            const part = does && partOf(state, id, does, newsOf(events));
            // Nobody here to do it to.
            if (does && part ? !part.length : !concerns(game, says)) return;
            if (gone && part?.some((each) => each.do === "count" && each.on === "self")) return;
            // Once each turn, and the turn of the horde is another one.
            if (turn && !first([id, i, !!game.horde?.on].join(), game, at)) return;
            if (turn) events = events.slice(0, 1);
            const byHand = !met || !part || bent.has("all") || part.some((each) => bentBy(each, bent));
            const one = { id, def: card.copy || card.def, side: card.side };
            if (byHand) return void hand.push({ ...one, says, ...(gone && { gone }) });
            // With numbers of their own that it asks for, each time is apart.
            const apart = events.length > 1 && usesThat(part) && events.some((each) => each.n != null);
            for (const group of apart ? events.map((each) => [each]) : [events]) {
              const came = newsOf(group),
                offer = { ...one, n: group.length, does: part, ...(may && { may }), ...(gone && { gone }), ...(came && { news: came }) };
              offers.push(offer);
              WORDS.set(offer, says);
            }
          });
        }
      }
      return offers;
    }
    const playing = (game) => game.step === "play";
    return {
      // After an action: what may be offered now. `at` is where the record is.
      acted(before, game, told, action, at = 0) {
        const again = [action, ...(action.then || [])].some(({ type }) => ["restart", "swap", "mulligan"].includes(type));
        if (again || !playing(before) || !playing(game)) {
          run = null;
          hand = [];
          if (again) seen = [];
          return [];
        }
        const came = { ...lifeOf(before, game, told, action, at), ...stepsOf(before, game, told, at) };
        return find(before, game, told, happened(before, game, told, came), at);
      },
      // A step of the turn that comes with no action, as the combat while the attack is chosen.
      came(step, game, at = 0) {
        hand = [];
        if (!playing(game) || !first(step, game, at)) return [];
        return find(game, game, [], happened(game, game, [], { step: [step] }), at);
      },
      byHand: () => hand,
      // The game went back, or on again, to another point of its record.
      went(at) {
        run = null;
        seen = seen.filter(([, , then]) => then <= at);
        // And a life that went on being pressed is what it was there.
        for (const [change, presses] of pressed) {
          const held = presses.filter(([then]) => then <= at);
          if (held.length) change.n = held.at(-1)[1];
          pressed.set(change, held);
        }
      },
    };
  }

  // The same answer of the same kind of card is one line, however many times it came.
  function grouped(offers) {
    const groups = new Map();
    for (const offer of offers) {
      const about = offer.does.some(({ on }) => on === "host") && offer.id,
        key = JSON.stringify([offer.def, offer.side, offer.may, offer.does, about, usesThat(offer.does) && offer.news]);
      if (groups.has(key)) groups.get(key).push(offer);
      else groups.set(key, [offer]);
    }
    return [...groups.values()];
  }
  // Whether it can still be done. A card that left takes with it what it had not done yet.
  const stands = (game, offer) => offer.gone || fieldOf(game, PERSON).includes(offer.id);

  /* ---- What there is to do now ---- */

  const HELPERS = { monarch: "The Monarch", initiative: "The Initiative", ring: "The Ring" },
    COUNTED = "level", // on the Ring, how many times it tempted
    LAST = 4; // abilities of the Ring
  const isNamed = (def, name) => def.plain.split(" // ").includes(name),
    ownOf = (game, name) => fieldOf(game, PERSON).find((id) => isNamed(Game.defOf(game, game.cards[id]), name)),
    armiesOf = (game) => creaturesOf(game).filter((id) => !game.cards[id].down && Cards.has(Game.faceOf(game, game.cards[id]).type, "Army"));
  // The one that bolster is for. With two that are as weak, the person chooses.
  function weakest(game) {
    const all = creaturesOf(game).map((id) => [id, Number(Game.strengthOf(game, game.cards[id])?.[1])]);
    if (all.some(([, n]) => Number.isNaN(n))) return null;
    const least = Math.min(...all.map(([, n]) => n)),
      found = all.filter(([, n]) => n === least);
    return found.length === 1 ? found[0][0] : null;
  }
  // What is known while an offer is done (aims.js).
  const ctxOf = ({ id, x, news, chosen }) => ({ id, x, news, chosen: chosen || {}, about: {}, was: new Map() });
  const ANYWHERE = /^(?:raise|recall|exileIt|send)$/,
    zoneOf = (game, id) => (game.cards[id] ? Game.whereIs(game, id)?.zone : null);
  // The cards it is about, where that is told by the table or was chosen.
  function onOf(game, offer, each, ctx = ctxOf(offer), i = offer.does?.indexOf(each)) {
    const { do: what, on, to } = each,
      zone = zoneOf(game, offer.id);
    if (what === "bolster") return [weakest(game)].filter(Boolean);
    if (what === "amass") return armiesOf(game);
    if (to && !on && what === "send") return zone === (offer.gone ? "graveyard" : "battlefield") ? [offer.id] : [];
    if (what === "explore") return zone === "battlefield" ? [offer.id] : [];
    return idsOf(game, on, ctx, i).filter((id) => {
      if (isPlayer(id)) return true;
      const at = zoneOf(game, id);
      if (what === "raise") return at && at !== "battlefield";
      if (what === "recall") return at === "graveyard" || at === "exile";
      return at && (at === "battlefield" || ANYWHERE.test(what) || what === "discard" || (at === "stack" && /^(?:counter|bounce)$/.test(what)));
    });
  }
  // Nobody chooses these for themselves when proliferating all at once.
  const UNWANTED = ["-1/-1", "-1/-0", "-0/-1", "stun", "poison", "rad"];
  function growing(game) {
    const { counters } = game.seats[PERSON],
      some = (has) => Object.keys(has).some((kind) => has[kind] > 0 && !UNWANTED.includes(kind)),
      ids = fieldOf(game, PERSON).filter((id) => some(game.cards[id].counters)),
      player = some(counters),
      rivals = game.seats.some(({ counters: has }, i) => i !== PERSON && (has.poison > 0 || has.rad > 0));
    return ids.length || player || rivals
      ? { type: "proliferate", ids, player, ...(rivals && { rivals }), not: UNWANTED }
      : null;
  }
  /* What of it is still to do: nothing yet while the card is on nothing, or while there is
   * somebody to choose, and without the parts that would change nothing, as tapping what is
   * already tapped. */
  const parts = (game, offer) => standing(game, offer).map((i) => offer.does[i]);
  // The same, as the places of them in the list.
  function standing(game, offer, ctx = ctxOf(offer)) {
    const kept = [];
    for (const [i, each] of offer.does.entries()) {
      const { do: what, on, who, must } = each,
        ids = onOf(game, offer, each, ctx, i),
        // What comes after another thing may only have something to do once that is done.
        first = !kept.length,
        isOwn = !who && !pointsAt(each);
      if (what === "bolster" && !ids.length) {
        if (creaturesOf(game).length) return [];
        continue;
      }
      if (what === "amass" && ids.length > 1) return [];
      // One that comes to the table first is there for the rest: "It gains haste."
      const comes = on === "self" && kept.some((at) => offer.does[at].do === "raise" && offer.does[at].on === "self");
      if ((on === "host" || on === "self" || what === "explore" || (what === "send" && !on)) && !ids.length && !comes) return [];
      if (must || (first && isOwn)) {
        const from = on?.choose ? choices(game, each, ctx).length : what === "discard" && isOwn && !on ? handOf(game).length : null;
        // "Any number" of them is as many as it takes (`total`), and none is not a price.
        if (must && on?.upTo && from === 0) return [];
        if (must && from != null && !on?.upTo && from < (what === "discard" ? (amount(game, each.n, ctx) ?? 1) : on.n)) return [];
        if (must && what === "lose" && game.seats[PERSON].life < each.n) return [];
        if (from === 0) continue;
      }
      if (first && (amount(game, each.n, ctx) === 0 || (on?.all && !ids.length))) continue;
      if (what === "tap" || what === "untap") {
        if ((typeof on === "string" || on.all) && !ids.some((id) => game.cards[id].tapped === (what === "untap"))) continue;
      } else if (what === "helper") {
        const own = ownOf(game, HELPERS[each.which]);
        if (own && (each.which !== "ring" || game.cards[own].counters[COUNTED] >= LAST)) continue;
      } else if (what === "proliferate" && first && !growing(game)) continue;
      kept.push(i);
    }
    return kept;
  }

  /* ---- What there is to choose ---- */

  const handOf = (game) => game.seats[PERSON].zones.hand,
    choices = (game, { on }, ctx) => among(game, { ...on, kind: on.choose }, ctx);
  // The mana it can make, each as the letters of what comes at once.
  function manaOf(game, { colors }) {
    const led = Object.values(game.cards).flatMap((card) => (card.commander ? game.defs[card.def].colors : []));
    return [...new Set(colors.flatMap((each) => (each === "id" ? led : each)))];
  }
  /* What the person has to choose for one thing, or nothing when there is no choice to make: all
   * that there is has to go, or there is only one opponent. What is pointed at is always asked,
   * even with one card that fits, as whoever it is for may not be on this table. */
  function askOf(game, offer, i, ctx, isNow) {
    const each = offer.does[i],
      { do: what, on, who } = each,
      point = [on, who].find((one) => one?.target);
    if (ctx.chosen[i]) return null;
    if (point) {
      const ids = Aims.targetsOf(game, point, ctx, what);
      if (point.target === "opponent" && !point.walkers && ids.length < 2) return null;
      return { i, n: amount(game, point.n, ctx) ?? 1, upTo: !!point.upTo, ids, kind: point.target };
    }
    if (!isNow || who) return null;
    if (on?.choose || (what === "discard" && each.how === "choose" && !on)) {
      const ids = on ? choices(game, each, ctx) : handOf(game),
        n = amount(game, on ? on.n : each.n, ctx) ?? 1;
      return ids.length <= n && !on?.upTo ? null : { i, n, upTo: !!on?.upTo, ids: [...ids], kind: on?.choose || {}, ...(on?.total && { total: on.total }) };
    }
    if (what === "search") {
      const ids = among(game, { kind: each.kind, side: "mine", zone: "library" }, ctx);
      return { i, n: amount(game, each.n, ctx) ?? 1, upTo: true, ids, kind: each.kind };
    }
    if (what === "mana") {
      const ids = manaOf(game, each);
      return ids.length > 1 ? { i, n: 1, upTo: false, ids, kind: "mana" } : null;
    }
    return null;
  }
  /* What still has to be chosen before an offer can be done: { x: true } for a number, and
   * { i, n, upTo, ids, kind } for cards, players or colors. What is pointed at is asked for at
   * once. A choice without target waits for what comes before it, as a card to discard waits for
   * the ones that are drawn: `answer` stops there, and what is left asks for it. */
  function asks(game, offer, ctx = ctxOf(offer)) {
    const kept = standing(game, offer, ctx),
      found = offer.x == null && /"x":true/.test(JSON.stringify(kept.map((i) => offer.does[i]))) ? [{ x: true }] : [];
    for (const i of kept) {
      const ask = askOf(game, offer, i, ctx, i === kept[0]);
      if (ask) found.push(ask);
    }
    return found;
  }

  /* ---- Doing it ---- */

  const sorted = (list) => [...(list || [])].sort().join();
  const halves = (type) => type.split(" // ")[0].replace(/^Token |\bToken /g, "").split(" — ");
  // Whether a kind of card is the token a text describes.
  function fits(def, token) {
    if (!def.token) return false;
    const face = def.faces[0],
      name = def.plain.split(" // ")[0];
    if (!token.power) return name === token.name;
    const [types, kinds = ""] = halves(face.type);
    return (
      name === token.name &&
      face.power === token.power &&
      face.toughness === token.toughness &&
      sorted(kinds.split(" ")) === sorted(token.kinds) &&
      sorted(types.split(" ")) === sorted([...token.types, ...(token.legendary ? ["Legendary"] : [])]) &&
      sorted(face.words?.own) === sorted(written(token).faces[0].words?.own)
    );
  }
  const KNOWN = ["Treasure", "Food", "Clue", "Blood", "Map", "Gold", "Powerstone", "Junk"];
  // The token as its text tells it, with the picture of `part`, what the card says it makes.
  function written(token, part) {
    const type = token.power
      ? `Token ${token.legendary ? "Legendary " : ""}${token.types.join(" ")} — ${token.kinds.join(" ")}`
      : part?.type_line || `Token Artifact — ${token.name}`;
    const card = {
      id: part?.id || "text-" + JSON.stringify(token),
      name: token.name,
      layout: "token",
      type_line: type,
      power: token.power,
      toughness: token.toughness,
      color_identity: token.colors || [],
      oracle_text: token.text?.replace(/'/g, '"') || "",
      ...(part && { image_uris: { normal: PICTURE(part.id), large: PICTURE(part.id).replace("/normal/", "/large/") } }),
    };
    return Cards.define({ card });
  }
  /* The kind of card of a token: one of those the deck brought, or else the same one made from
   * the text, whose picture comes when it can. `own` are the ones that the card itself makes and
   * `parts` what is known of them before they come. Nothing for one that is only a name and
   * could be anything. */
  function tokenFor(token, { own = [], all = [], parts = [] } = {}) {
    for (const list of [own, all]) {
      const some = list.filter((def) => fits(def, token));
      if (some.length) return some.find((def) => sorted(def.colors) === sorted(token.colors)) || some[0];
    }
    const part = parts.find(
      ({ name, type_line: type = "" }) => name.split(" // ")[0] === token.name && (token.kinds || []).every((kind) => Cards.has(type, kind)),
    );
    // It turns into a creature with no size but its counters.
    if (token === INCUBATOR) return part ? fromPart(part, [{}, { power: "0", toughness: "0" }]) : null;
    if (!token.power && !KNOWN.includes(token.name) && !(part && !/\bCreature\b/.test(part.type_line))) return null;
    return written(token, part);
  }

  // Both sides of a card of which only the names, the types and the picture are known.
  function fromPart(part, more = []) {
    const names = part.name.split(" // "),
      types = part.type_line.split(" // "),
      picture = (i) => PICTURE(part.id).replace("/front/", i ? "/back/" : "/front/"),
      faces = names.map((name, i) => ({
        name,
        type_line: types[i] || types[0],
        oracle_text: "",
        image_uris: { normal: picture(i), large: picture(i).replace("/normal/", "/large/") },
        ...more[i],
      })),
      card = { id: part.id, name: part.name, color_identity: [], type_line: part.type_line };
    return Cards.define({ card: names.length > 1 ? { ...card, layout: "double_faced_token", card_faces: faces } : { ...card, ...faces[0], layout: "token" } });
  }
  // The card that reminds of a rule: the one the game has, or what is known of it.
  function helperFor(which, { all = [], parts: known = [] } = {}) {
    const name = HELPERS[which],
      def = all.find((each) => isNamed(each, name));
    if (def) return def;
    const part = known.find((each) => each.name.split(" // ").includes(name));
    return part ? fromPart(part) : null;
  }
  const ARMY = (kind) => ({ name: kind + " Army", power: "0", toughness: "0", colors: ["B"], kinds: [kind, "Army"], types: ["Creature"] }),
    INCUBATOR = { name: "Incubator" };
  // The token that it makes, and the one of an army nobody has yet.
  const tokenOf = ({ do: what, token, kind }) => (what === "incubate" ? INCUBATOR : what === "amass" ? ARMY(kind) : token);

  /* ---- One thing after the other ---- */

  // Who some cards are of, or were when they left.
  function ownersOf(game, ids, ctx) {
    const seats = ids.map((id) => (isPlayer(id) ? id : seatOf(ctx.was.get(id) || game, id) === PERSON ? "you" : "horde"));
    return [...new Set(seats)];
  }
  const seatOf = (game, id) => Game.whereIs(game, id)?.seat ?? PERSON;
  // The players that do it.
  function playersOf(game, { on, who }, i, ctx) {
    if (who === "opponents") return foesOf(game);
    if (who === "each") return ["you", ...foesOf(game)];
    if (who?.players) return who.players;
    if (who?.same != null) return ownersOf(game, ctx.about[who.same] || [], ctx);
    if (typeof (on || who)?.target === "string" || who?.target) return ctx.chosen[i] || foesOf(game);
    const back = on?.same != null ? ctx.about[on.same] || [] : on?.ids;
    return back ? back.filter(isPlayer) : ["you"];
  }
  // What happens to a player, as the ordinary action for whoever it is. The horde has no life and
  // no hand, and of an opponent of a race only the numbers are here.
  function toPlayer(player, what, n) {
    if (player === "you") return what === "draw" || what === "mill" ? { type: what, n } : { type: "life", by: what === "gain" ? n : -n };
    if (player === "horde") return what === "damage" ? { type: "horde", do: "hit", n } : what === "mill" ? { type: "mill", n, seat: HORDE } : null;
    const foe = Number(player.slice(4));
    return { type: "hit", foe, ...(what === "draw" || what === "mill" ? { mill: n } : { life: what === "gain" ? -n : n }) };
  }
  /* Damage to a card. One creature it kills goes to the graveyard, and of the others nothing is
   * written: who plays has the damage of a turn in mind, as with real cards. */
  function strike(game, ids, whole, from) {
    const dead = [],
      acts = [],
      count = (id, kind, n) => acts.push({ type: "count", ids: [id], kind, by: -Math.min(n, game.cards[id].counters[kind] || 0) }),
      deadly = game.cards[from] && Keywords.on(game, from, Game).has("deathtouch");
    for (const id of ids) {
      const card = game.cards[id],
        n = Instead.much(game, "damage", whole, { from, to: id }),
        words = Aims.wordsOf(game, id),
        { type } = Game.faceOf(game, card);
      if (Aims.isFrom(game, words, from, "protection")) continue;
      if (card.counters.shield) {
        acts.push({ type: "count", ids: [id], kind: "shield", by: -1 });
        continue;
      }
      if (!card.down && Cards.has(type, "Planeswalker")) {
        if ((card.counters.loyalty || 0) <= n) dead.push(id);
        else count(id, "loyalty", n);
      } else if (!card.down && Cards.has(type, "Battle")) count(id, "defense", n);
      if (!Game.isCreature(game, card) || words.has("indestructible") || dead.includes(id)) continue;
      const toughness = Aims.sizeOf(game, id, "toughness");
      if (deadly || (toughness != null && n >= toughness)) dead.push(id);
    }
    return [...acts, ...bury(dead)];
  }
  const bury = (ids) => (ids.length ? [{ type: "move", ids, zone: "graveyard" }] : []);
  // A shield counter goes instead of the card that has it.
  function destroy(game, ids) {
    const soft = ids.filter((id) => !Aims.wordsOf(game, id).has("indestructible")),
      safe = soft.filter((id) => game.cards[id].counters.shield);
    return [...(safe.length ? [{ type: "count", ids: safe, kind: "shield", by: -1 }] : []), ...bury(soft.filter((id) => !safe.includes(id)))];
  }
  // The cards that were chosen, or all there are when there was nothing to choose.
  const takenOf = (game, each, i, ctx, n) => (ctx.chosen[i] || (each.on ? choices(game, each, ctx) : handOf(game))).slice(0, n);

  /* The ordinary actions of one thing it does, as if the person did them, in the game as it is by
   * then, and the cards it was about. `n` is how many, already counted, and `kindOf` gives the
   * kind of card of what comes to the table. */
  function actionsOf(game, offer, each, i, ctx, n, kindOf) {
    const { do: what, on, kind, which, tapped, how } = each,
      ids = on?.choose ? takenOf(game, each, i, ctx, amount(game, on.n, ctx)) : onOf(game, offer, each, ctx, i),
      count = (kind, ids, by = n) => (ids.length ? [{ type: "count", ids, kind, by }] : []),
      some = (action) => (ids.length ? [{ ...action, ids }] : []),
      players = () => playersOf(game, each, i, ctx),
      done = (acts, about = ids) => ({ acts: acts.filter(Boolean), about }),
      // What others on the table make of that number (instead.js).
      much = (what, to) => Instead.much(game, what, n, { from: offer.id, to });
    if (/^(?:draw|mill|gain|lose)$/.test(what)) {
      const all = players();
      return done(all.map((player) => toPlayer(player, what, much(what, player))), all);
    }
    if (what === "damage") {
      const all = on && !isAlone(on) ? ids.filter(isPlayer) : players();
      return done([...all.map((player) => toPlayer(player, what, much(what, player))), ...strike(game, ids.filter((id) => !isPlayer(id)), n, offer.id)], ids.length ? ids : all);
    }
    if (what === "exile") return done([{ type: "mill", n, zone: "exile" }]);
    if (what === "hurt") return done([{ type: "life", by: -much("damage", "you") }]);
    if (what === "player") return done([{ type: "player", kind, by: n }]);
    if (what === "create") {
      const def = () => ({ type: "create", def: kindOf(each, offer), n, tapped: !!tapped });
      return done(players().map((player) => (player === "you" ? def() : player === "horde" ? { ...def(), seat: HORDE } : null)));
    }
    if (what === "incubate") return done([{ type: "create", def: kindOf(each, offer), counters: { "+1/+1": n } }]);
    if (what === "amass" && !ids.length) return done([{ type: "create", def: kindOf(each, offer), counters: { "+1/+1": n } }]);
    if (what === "amass" || what === "bolster") return done(count("+1/+1", ids));
    if (what === "helper") {
      const own = ownOf(game, HELPERS[which]);
      if (own) return done(which === "ring" ? count(COUNTED, [own], 1) : []);
      return done([{ type: "create", def: kindOf(each, offer), ...(which === "ring" && { counters: { [COUNTED]: 1 } }) }]);
    }
    if (what === "tap" || what === "untap") return done(some({ type: "tap", ids, on: what === "tap" }));
    if (what === "proliferate") return done(Array(much(what, "you")).fill(growing(game)));
    if (what === "count") return done(count(kind, ids));
    if (what === "pump") {
      const until = [each.power, each.toughness].map((size) => amount(game, size, ctx) || 0);
      return done(until.some(Boolean) ? some({ type: "strength", ids, until }) : []);
    }
    if (what === "give") return done(ids.length ? each.words.map((word) => ({ type: "gain", ids, word, brief: true })) : []);
    if (what === "destroy") return done(destroy(game, ids));
    if (what === "use") return done([{ type: "use", ids: [offer.id], what: each.what, ...(each.brief && { brief: true }) }]);
    if (what === "counter") {
      // One that somebody could pay for is left where it is, for the person to say.
      const hit = ids.filter((id) => !Game.faceOf(game, game.cards[id]).words?.own?.includes("uncounterable")),
        to = each.to || "graveyard";
      return done(hit.length ? [{ type: "move", ids: hit, ...(/^(?:top|bottom)$/.test(to) ? { zone: "library", place: to } : { zone: to }) }] : [], hit);
    }
    if (what === "sacrifice") return done(bury(ids));
    if (what === "exileIt") return done(some({ type: "move", ids, zone: "exile" }));
    if (what === "bounce" || what === "recall") return done(some({ type: "move", ids, zone: "hand" }));
    if (what === "send") return done(some({ type: "move", ids, ...(each.to === "hand" ? { zone: "hand" } : { zone: "library", place: each.to }) }));
    if (what === "raise") return done(comeIn(game, ids, each), ids);
    if (what === "attach" && !each.on) return done([{ type: "attach", ids: [offer.id], to: null }]);
    if (what === "attach") return done(ids.length && fieldOf(game, PERSON).includes(offer.id) ? [{ type: "attach", ids: [offer.id], to: ids[0] }] : []);
    if (what === "discard" && each.on === "self") return done(bury(ids));
    if (what === "discard") {
      const hand = handOf(game),
        gone = how === "all" ? [...hand] : how === "random" ? Random.shuffle(hand, Random.seed())[0].slice(0, n) : takenOf(game, each, i, ctx, n);
      return done(bury(gone), gone);
    }
    if (what === "shuffle") return done([{ type: "shuffle", seat: PERSON }]);
    if (what === "search") {
      const found = (ctx.chosen[i] || []).slice(0, n),
        // Of two, the first goes to one place and the other to another.
        lots = each.rest ? [[found.slice(0, 1), each.to], [found.slice(1), each.rest]] : [[found, each.to]],
        go = lots.flatMap(([ids, to]) => {
          if (!ids.length) return [];
          if (to === "battlefield") return comeIn(game, ids, each);
          return [{ type: "move", ids, ...(to === "top" ? { zone: "library", place: "top" } : { zone: to }) }];
        }),
        mix = { type: "shuffle", seat: PERSON };
      return done(each.to === "top" ? [mix, ...go] : [...go, mix], found);
    }
    if (what === "mana") {
      const [made = ""] = ctx.chosen[i] || manaOf(game, each);
      return done([...new Set(made)].map((color) => ({ type: "mana", color, by: n * made.split(color).length - n })));
    }
    // Something that nobody here knows how to do is said to the person, and not done as another.
    if (!FOES.includes(what)) return { acts: null, about: [] };
    // Only opponents are left: one that loses life or gains it, or damage to each of them.
    if (game.horde) return done(what === "burn" ? [{ type: "horde", do: "hit", n: much("damage", "horde") }] : []);
    return done(alive(game).map((foe) => ({ type: "hit", foe, life: what === "treat" ? -n : what === "burn" ? much("damage", "foe:" + foe) : n })));
  }
  const isAlone = (on) => typeof on.target === "string" && on.target !== "any" && !on.walkers;
  // To the battlefield, under the person or under who each card is of.
  function comeIn(game, ids, { tapped, owner }) {
    const seats = new Map();
    for (const id of ids) {
      const seat = owner ? game.cards[id].seat : PERSON;
      seats.set(seat, [...(seats.get(seat) || []), id]);
    }
    return [...seats].map(([seat, ids]) => ({ type: "move", ids, zone: "battlefield", seat, ...(tapped && { tapped: true }) }));
  }
  /* What is left of an offer from one of its things on, with what the ones before it were about
   * written down: they are not in the list any more. */
  function from(game, offer, i, ctx) {
    const { chosen, ...rest } = offer,
      back = (value) => {
        if (Array.isArray(value)) return value.map(back);
        if (!value || typeof value !== "object") return value;
        if (value.of && value.on?.same < i) return amount(game, value, ctx) ?? 0;
        if (value.same != null) return value.same >= i ? { same: value.same - i } : { ids: ctx.about[value.same] || [] };
        return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, back(each)]));
      },
      does = offer.does.slice(i).map((each) => back(each.who?.same < i ? { ...each, who: { players: ownersOf(game, ctx.about[each.who.same] || [], ctx) } } : each)),
      later = Object.entries(chosen || {}).flatMap(([at, ids]) => (at >= i ? [[at - i, ids]] : []));
    return { ...rest, n: 1, does, ...(later.length && { chosen: Object.fromEntries(later) }) };
  }
  /* All of them in one step to undo, and who it was for the log. It stops where the person has
   * to look at a card or to choose something: `look` is how many cards, and `rest` what is
   * offered again after that, the first of it with something in `asks`. In `undone` are the
   * offers with a number that nobody can tell from here, such as the power of a star. */
  function answer(game, offers, kindOf) {
    const by = [],
      then = [],
      undone = [],
      left = [...offers],
      halves = new WeakSet(), // what is left of an offer that was named already
      act = (action, ctx) => {
        const before = game,
          step = Game.apply(game, action);
        then.push(action);
        game = step.game;
        for (const { id } of everyone(before)) if (zoneOf(game, id) !== "battlefield") ctx.was.set(id, before);
        return step.told;
      };
    let look = 0;
    while (left.length && !look) {
      const offer = left.shift(),
        ctx = ctxOf(offer),
        does = standing(game, offer, ctx);
      if (does.length && asks(game, offer, ctx).length) {
        left.unshift(offer);
        break;
      }
      if (offer.n > 1) {
        const { chosen, ...again } = offer;
        left.unshift({ ...again, n: offer.n - 1 });
      }
      if (!does.length) continue;
      if (!halves.has(offer)) by.push({ def: offer.def, side: offer.side });
      const stop = (i) => {
        const rest = from(game, offer, i, ctx);
        halves.add(rest);
        left.unshift(rest);
      };
      for (const [at, i] of does.entries()) {
        const each = offer.does[i],
          { do: what, on, who } = each;
        ctx.about[i] = [];
        if (at && askOf(game, offer, i, ctx, true)) {
          stop(i);
          break;
        }
        // Who loses a card chooses it. Of the others nothing is here, and for the person it is a
        // choice like any other.
        if (/^(?:discard|sacrifice)$/.test(what) && (who || (what === "discard" && on && on !== "self" && !on.choose))) {
          const players = playersOf(game, each, i, ctx);
          ctx.about[i] = players;
          if (!players.includes("you")) continue;
          const after = from(game, offer, i, ctx),
            [first, ...later] = after.does,
            { who: _, on: what_, ...mine } = first;
          after.does = [{ ...mine, ...(what_?.choose && { on: what_ }) }, ...later.map((one) => moved(one, (same) => (same ? { same } : { ids: players })))];
          if (after.chosen) delete after.chosen[0];
          halves.add(after);
          left.unshift(after);
          break;
        }
        const n = amount(game, each.n, ctx),
          sizes = [each.power, each.toughness, on?.n].map((one) => amount(game, one ?? 0, ctx));
        if ((each.n != null && n == null) || sizes.includes(null)) {
          undone.push(from(game, offer, i, ctx));
          break;
        }
        if (n === 0) continue;
        if (what === "look") look = n;
        else if (what === "explore") {
          const [top] = game.seats[PERSON].zones.library;
          if (!top) continue;
          if (Cards.has(Game.defOf(game, game.cards[top]).faces[0].type, "Land")) act({ type: "move", ids: [top], zone: "hand" }, ctx);
          else {
            act({ type: "count", ids: [offer.id], kind: "+1/+1", by: Instead.counted(game, offer.id, "+1/+1", 1) }, ctx);
            look = 1;
          }
        } else {
          const { acts: plain, about } = actionsOf(game, offer, each, i, ctx, n, kindOf),
            // Whoever may pay for it is not here, so it is the person who says whether it was.
            acts = plain && !(what === "counter" && each.unless && about.length) && Instead.changed(game, each, plain, kindOf, offer);
          ctx.about[i] = about;
          if (!acts) {
            undone.push(from(game, offer, i, ctx));
            break;
          }
          for (const action of acts) {
            const told = act(action, ctx);
            const made = action.type === "create" ? told.flatMap(({ what, ids }) => (what === "create" ? ids : [])) : [];
            if (what === "create") ctx.about[i] = [...(action === acts[0] ? [] : ctx.about[i]), ...made];
            // One that comes with counters gets as many as the others on the table make of them.
            for (const [kind, had] of what === "helper" ? [] : Object.entries(action.counters || {}))
              for (const id of made) {
                const by = Instead.counted(game, id, kind, had) - had;
                if (by > 0) act({ type: "count", ids: [id], kind, by }, ctx);
              }
          }
          // One with no toughness left dies of it, whatever keeps it from being destroyed.
          if (/^(?:pump|count)$/.test(what)) {
            const isDead = (id) => zoneOf(game, id) === "battlefield" && Game.isCreature(game, game.cards[id]) && (Aims.sizeOf(game, id, "toughness") ?? 1) <= 0;
            for (const action of bury(about.filter(isDead))) act(action, ctx);
          }
        }
        // The price could not be paid, and what hangs from it does not happen.
        if (each.must && what !== "lose" && !ctx.about[i]?.length) break;
        if (!look) continue;
        const after = does[at + 1];
        if (after != null) stop(after);
        break;
      }
    }
    return { action: { type: "answer", by, then }, look, rest: left, undone };
  }

  return { watch, is, saysOf, grouped, stands, partOf, changed, parts, asks, amount, onOf, tokenOf, tokenFor, helperFor, growing, answer };
});
