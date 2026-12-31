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
  );
  if (node) module.exports = api;
  else root.PlayOffers = api;
})(globalThis, function (Game, Cards, Keywords, Conditions, Aims, Random) {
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
  const usesThat = (does) => JSON.stringify(does).includes('"that"'),
    // Whether it speaks of the one card that came with the moment.
    usesOne = (does) => /"(?:on|by|who|of)":\{"came":"card"/.test(JSON.stringify(does));
  /* What the cards that left were, for a card that says "its power" of one of them. */
  function hadOf(before, game, ids) {
    const left = [...new Set(ids)].filter((id) => before.cards[id] && zoneOf(before, id) === "battlefield" && zoneOf(game, id) !== "battlefield");
    if (!left.length) return null;
    return Object.fromEntries(
      left.map((id) => [
        id,
        { ...Object.fromEntries(["power", "toughness", "mv"].map((what) => [what, Aims.sizeOf(before, id, what)])), counters: before.cards[id].counters, seat: Game.whereIs(before, id).seat },
      ]),
    );
  }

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
    fight: ["burn", "dies"],
    copy: ["create"],
    poison: ["count"],
    double: ["count"],
    pass: ["count"],
    dig: ["mill"],
    ...Object.fromEntries(["player", "bolster", "explore", "proliferate"].map((what) => [what, ["count"]])),
    ...Object.fromEntries(["amass", "incubate"].map((what) => [what, ["create", "count"]])),
  };
  // Of what waits, or is one of two, all that it may come to do.
  const bentBy = ({ do: what, does, list }, bent) =>
    does || list ? [...(does || []), ...(list || []).flatMap((one) => one.does)].some((each) => bentBy(each, bent)) : (BENT[what] || [what]).some((each) => bent.has(each));
  // Whether a card on the table changes what an effect does, so that nobody knows it from here.
  function changed(game, does) {
    const bent = bentIn(game);
    return does.some((each) => bentBy(each, bent));
  }
  const alive = (game) => (game.race && !game.race.over ? game.race.foes.flatMap((foe, n) => (foe.out ? [] : [n])) : []);
  const FOES = ["drain", "burn", "treat"],
    // What the numbers of an opponent of a race can show.
    COUNTED_ON_THEM = /^(?:draw|mill|gain|lose|damage|poison)$/,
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
    let missed = false;
    for (const [i, own] of does.entries()) {
      let each = own;
      const { do: what } = each,
        said = JSON.stringify(each),
        drops = () => void (missed = true);
      // What hangs from something that is about nobody here never comes, or comes in any case.
      if (each.hang >= 0 && !place.has(each.hang)) {
        if (!each.not) {
          drops();
          continue;
        }
        const { hang, not, ...rest } = each;
        each = rest;
      }
      const { on, who } = each,
        n = [each.n, each.power, each.toughness, on?.n].filter((one) => one && typeof one === "object");
      if (n.some((one) => (one.that && news == null) || (one.side === "theirs" && !horde))) return null;
      // What the cards of the other side had is not known where there are none.
      if (n.some((one) => one.on?.same >= 0 && !place.has(one.on.same))) return null;
      if (n.some((one) => one.made != null && !place.has(one.made))) {
        // Nobody lost life, and how many cards somebody else had is not known.
        if (!n.some((one) => one.sum)) return null;
        drops();
        continue;
      }
      if (/"(?:if|kind|choose|target)":/.test(said) && [...said.matchAll(/"(?:same|pick)":(\d+)/g)].some(([, at]) => at < i && !place.has(Number(at)))) return null;
      if (on?.same >= 0 && !place.has(on.same)) {
        drops();
        continue;
      }
      if (each.with && each.with.side === "theirs" && !horde) {
        drops();
        continue;
      }
      if (on?.side === "theirs" && !horde) {
        drops();
        continue;
      }
      if (on?.side?.target || on?.side?.same != null) {
        // The cards of an opponent of a race are not here, and who plays alone has nobody else.
        if (!horde) {
          drops();
          continue;
        }
      }
      const isTheirs = on?.came === "player" || who?.came === "player";
      if (isTheirs || (who?.same >= 0 && !place.has(who.same))) {
        // "Its controller loses 2 life": one of the opponents, and the person knows which.
        if (horde && isTheirs) each = { ...each, on: undefined, who: "opponents" };
        else if (!race || !COUNTED_ON_THEM.test(what)) {
          drops();
          continue;
        } else {
          const { who: _, ...rest } = each;
          each = { ...rest, on: { target: "opponent", n: 1 } };
        }
      }
      if (isAgainst(each)) {
        if (!race && !horde) {
          drops();
          continue;
        }
        // The horde has no life to lose, no hand and nothing to choose: only damage and milling
        // take cards from it. What the person gets besides still comes.
        if (horde && !/^(?:burn|damage|mill)$/.test(what)) {
          if (what === "sacrifice") return null;
          drops();
          continue;
        }
        if (race && !alive(game).length) return [];
        if (race && !FOES.includes(what) && !COUNTED_ON_THEM.test(what)) {
          drops();
          continue;
        }
      }
      if (horde && each.who === "each" && /^(?:sacrifice|create)$/.test(what)) return null;
      if (/^(?:burn|damage)$/.test(what) && !each.by && ["lifelink", "infect", "wither"].some((word) => words.has(word))) return null;
      place.set(i, kept.length);
      kept.push([each, i]);
    }
    const some = kept.map(([each]) => each);
    // Of what was left out there may only be the pointing, or what is said and not done.
    if (missed && some.every((each) => /^(?:point|name|hand|pay|roll)$/.test(each.do))) return [];
    return some.length === does.length ? some : kept.map(([each, i], now) => moved(each, (at) => (at < 0 ? at : at > i || (at === i && each.does) ? now + at - i : place.get(at))));
  }
  // The keys that hold the place of another thing of the list (effects.js).
  const PLACED = ["same", "hang", "made", "pick", "apart"];
  // The same thing with what it points back to in another place of the list.
  function moved(value, to) {
    if (Array.isArray(value)) return value.map((each) => moved(each, to));
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, PLACED.includes(key) && typeof each === "number" ? to(each) : moved(each, to)]));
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
          const known = face.answers || [];
          [...known, ...(face.hand || [])].forEach(({ when, does, may, turn, once, if: asked, ...more }, i) => {
            const says = more.says || face.says?.[i],
              gone = !mine.includes(id),
              moments = when
                .filter(({ what }) => LOOKS_BACK.test(what) === looksBack)
                /* What came with it is seen by a card that just entered, and the counters that
                 * it came with. Nothing else is. */
                .filter(({ what, self }) => looksBack || what === "enters" || (what === "counters" && self) || old.includes(id))
                .filter(({ what }) => !(what === "dies" && bent.has("dies")));
            let events = moments.flatMap((each) => eventsOf(id, each, news, game, before));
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
            const only = once && [id, i, !!game.horde?.on].join();
            if (only && game.past?.once?.includes(only)) return;
            if (turn || once) events = events.slice(0, 1);
            const byHand = !met || !part || bent.has("all") || part.some((each) => bentBy(each, bent));
            const one = { id, def: card.copy || card.def, side: card.side };
            if (byHand) return void hand.push({ ...one, says, ...(gone && { gone }) });
            // With numbers of their own that it asks for, each time is apart.
            const apart = events.length > 1 && ((usesThat(part) && events.some((each) => each.n != null)) || usesOne(part));
            for (const group of apart ? events.map((each) => [each]) : [events]) {
              const came = newsOf(group),
                had = /"(?:of|came|self|by)"/.test(JSON.stringify(part)) && hadOf(before, game, [...(gone ? [id] : []), ...(came?.ids || [])]),
                offer = { ...one, n: group.length, does: part, ...(may && { may }), ...(gone && { gone }), ...(came && { news: came }), ...(had && { had }), ...(only && { once: only }) };
              offers.push(offer);
              WORDS.set(offer, says);
            }
          });
        }
      }
      return [...offers, ...waited(before, game, news, at)];
    }
    /* What an effect left for later (`later` in effects.js), when its moment came: a step of the
     * turn, the card that said it leaving, or the ones it was about dying. */
    function waited(before, game, news, at) {
      const left = news.leaves.ones.map(({ id }) => id),
        lost = left.filter((id) => ["graveyard", "exile"].includes(zoneOf(game, id))),
        came = {
          end: news.step.includes("end") || news.their.includes("end"),
          myEnd: news.step.includes("end"),
          upkeep: news.step.includes("upkeep"),
          anyUpkeep: news.step.includes("upkeep") || news.their.includes("upkeep"),
          combatEnd: news.step.includes("second") || news.step.includes("end") || news.their.includes("end"),
        };
      return (game.later || []).flatMap(({ key, at: moment, of = [], id, says, turn, ...one }) => {
        const is = moment === "leaves" ? left.includes(id) : moment === "lost" ? of.some((each) => lost.includes(each)) : came[moment];
        // What was put away in this very action is not over yet.
        if (!is || !(before.later || []).some((each) => each.key === key) || !first("later " + key, game, at)) return [];
        const part = partOf(game, id, one.does, one.news);
        if (!part?.length) return [];
        const offer = { ...one, id, n: 1, does: part, gone: true, later: key };
        WORDS.set(offer, says);
        return [offer];
      });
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
        key = JSON.stringify([offer.def, offer.side, offer.may, offer.does, about, usesThat(offer.does) && offer.news, offer.had, offer.later]);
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
  const ctxOf = ({ id, x, news, chosen, had, met }) => ({ id, x, news, had, chosen: { ...chosen }, about: {}, was: new Map(), did: {}, sums: {}, done: {}, met: { ...met } });
  const ANYWHERE = /^(?:raise|recall|exileIt|send|point|reveal|tuck|counter|copy|clone|again)$/,
    zoneOf = (game, id) => (game.cards[id] ? Game.whereIs(game, id)?.zone : null);
  // The cards it is about, where that is told by the table or was chosen.
  function onOf(game, offer, each, ctx = ctxOf(offer), i = offer.does?.indexOf(each)) {
    const { do: what, on, to } = each,
      zone = zoneOf(game, offer.id);
    if (what === "bolster") return [weakest(game)].filter(Boolean);
    if (what === "amass") return armiesOf(game);
    if (to && !on && what === "send") return zone === (offer.gone ? "graveyard" : "battlefield") ? [offer.id] : [];
    if (what === "explore") return zone === "battlefield" ? [offer.id] : [];
    if (on?.side?.target) ctx = { ...ctx, sided: ctx.chosen[i] };
    return idsOf(game, on, ctx, i).filter((id) => {
      if (isPlayer(id)) return true;
      const at = zoneOf(game, id);
      // By then it may have gone somewhere else.
      if (what === "raise" && offer.later) return at === "exile" || at === "graveyard";
      if (what === "raise") return at && at !== "battlefield";
      if (what === "bounce" && on.came) return at === "battlefield" || at === "graveyard";
      if (what === "recall") return at === "graveyard" || at === "exile" || (at === "library" && (on.same != null || !!on.among || !!on.ids));
      return at && (at === "battlefield" || ANYWHERE.test(what));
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
  // Whether there is enough for what is paid here. The mana is counted by who plays.
  const canPay = (game, { life = 0, energy = 0 }) => game.seats[PERSON].life >= life && (game.seats[PERSON].counters.energy || 0) >= energy;
  /* Whether a thing is to be done: it may hang from one before it, and it may ask for something.
   * A condition is looked at once, and what is done "otherwise" goes by the same answer. Null is
   * for what never came to be asked, and "unsure" for what nobody can tell from here. */
  function allowed(game, offer, each, ctx) {
    if (each.off) return null;
    if (each.hang != null) {
      const done = ctx.done[each.hang];
      if (each.not ? done !== false : !done) return null;
    }
    if (!each.if) return true;
    const asked = each.if.not || each.if,
      key = JSON.stringify(asked),
      is = (ctx.met[key] ??= holdsNow(game, offer, asked, ctx));
    return is === "unsure" ? is : each.if.not ? !is : is;
  }
  function holdsNow(game, offer, asked, ctx) {
    if (asked.rolled) return ctx.sums[asked.on.same] === asked.rolled;
    if (!asked.fits) return Conditions.unsure(game, asked) ? "unsure" : Conditions.holds(game, offer.id, asked);
    const ids = asked.on === "self" ? [offer.id] : idsOf(game, asked.on, ctx),
      fit = ids.filter((id) => !isPlayer(id)).map((id) => Aims.ofKind(game, id, asked.fits, ctx));
    return fit.includes(null) ? "unsure" : fit.filter(Boolean).length >= (asked.least || 1);
  }
  // The same, as the places of them in the list.
  function standing(game, offer, ctx = ctxOf(offer)) {
    const kept = [];
    if (offer.once && game.past?.once?.includes(offer.once)) return kept;
    for (const [i, each] of offer.does.entries()) {
      const { do: what, on, who, must } = each,
        // What comes after another thing may only have something to do once that is done.
        first = !kept.length,
        isOwn = !who && !pointsAt(each);
      if (each.off || (each.hang != null && !each.not && !kept.includes(each.hang))) continue;
      if (first && each.if && allowed(game, offer, { if: each.if }, ctx) === false) {
        ctx.done[i] = false;
        continue;
      }
      const ids = onOf(game, offer, each, ctx, i);
      if (what === "pay" && first && !each.may && !canPay(game, each)) return [];
      if (what === "bolster" && !ids.length) {
        if (creaturesOf(game).length) return [];
        continue;
      }
      if (what === "amass" && ids.length > 1) return [];
      if ((on === "host" || on === "self" || what === "explore" || (what === "send" && !on)) && !ids.length) {
        // It is not where it was. What does not ask for that still comes.
        if (first && !each.may && !each.if) return [];
        continue;
      }
      if (must || (first && isOwn)) {
        const from = on?.choose ? choices(game, each, ctx).length : (what === "discard" && isOwn && !on) || what === "put" ? handOf(game).length : null;
        if (must && from != null && from < (what === "discard" ? (amount(game, each.n, ctx) ?? 1) : on.n)) return [];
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
      else if ((what === "double" || what === "clear") && first && !ids.some((id) => (each.kind ? game.cards[id].counters[each.kind] > 0 : Object.keys(game.cards[id].counters).length))) {
        if (!on?.target) continue;
      }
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
  // The first cards of the library that a `dig` is about, and the ones that may be taken.
  function dugOf(game, { n, take }, ctx) {
    const all = game.seats[PERSON].zones.library.slice(0, amount(game, n, ctx) ?? 0);
    return { all, ids: take.kind ? all.filter((id) => Aims.suits(game, id, take.kind, ctx)) : all };
  }
  // The card that `discover` finds, after the ones over it.
  function foundOf(game, fits) {
    const { library } = game.seats[PERSON].zones,
      at = library.findIndex(fits);
    return { over: library.slice(0, at < 0 ? library.length : at), found: at < 0 ? null : library[at] };
  }
  const discovered = (game, n) => foundOf(game, (id) => !Cards.has(Game.defOf(game, game.cards[id]).faces[0].type, "Land") && Game.defOf(game, game.cards[id]).cmc <= n);
  // Of these what is chosen are the cards themselves, and none of them is a no.
  const picksCards = ({ do: what, on, how, with: other, list }) => !!(on?.target || on?.choose || other?.target || /^(?:search|dig|put)$/.test(what) || (what === "discard" && how === "choose" && !on)) && !list;
  /* What the person has to choose for one thing, or nothing when there is no choice to make: all
   * that there is has to go, or there is only one opponent. What is pointed at is always asked,
   * even with one card that fits, as whoever it is for may not be on this table. */
  function askOf(game, offer, i, ctx, isNow) {
    const each = offer.does[i],
      { do: what, on, who } = each,
      point = [on, who, each.with].find((one) => one?.target),
      yes = each.may && { upTo: true, may: true };
    if (ctx.chosen[i]) return null;
    // What may not come to be done waits until it is known.
    if (!isNow && (each.hang != null || each.if || each.may)) return null;
    if (on?.side?.target) {
      const ids = ["you", ...foesOf(game)].filter((id) => on.side.target !== "opponent" || id !== "you");
      return ids.length > 1 ? { i, n: 1, upTo: false, ids, kind: on.side.target } : null;
    }
    if (point) {
      const ids = Aims.targetsOf(game, point, ctx, what);
      if (each.divide) return { i, ask: "divide", n: amount(game, each.n, ctx) ?? 0, most: point.n, ids, kind: point.target };
      if (point.target === "opponent" && !point.walkers && ids.length < 2 && !yes) return null;
      return { i, n: amount(game, point.n, ctx) ?? 1, upTo: !!point.upTo, ids, kind: point.target, ...yes };
    }
    if (!isNow || (who && !(who === "you"))) return null;
    if (on?.choose || (what === "discard" && each.how === "choose" && !on)) {
      const ids = on ? choices(game, each, ctx) : handOf(game),
        n = amount(game, on ? on.n : each.n, ctx) ?? 1,
        upTo = !!(on?.upTo || each.upTo);
      if (!ids.length || (yes && !upTo && ids.length < n)) return null;
      return ids.length <= n && !upTo && !yes ? null : { i, n: Math.min(n, ids.length), upTo, ids: [...ids], kind: on?.choose || {}, ...yes };
    }
    if (what === "search") {
      const zones = ["library", ...(each.graves ? ["graveyard"] : [])],
        ids = zones.flatMap((zone) => among(game, { kind: each.kind, side: "mine", zone }, ctx));
      return { i, n: amount(game, each.n, ctx) ?? 1, upTo: true, ids, kind: each.kind, ...(yes && { may: true }) };
    }
    if (what === "dig") {
      const { all, ids } = dugOf(game, each, ctx),
        { n, upTo } = each.take;
      if (!all.length || each.take.all) return null;
      return { i, ask: "dig", n: Math.min(n, all.length), upTo: !!upTo || ids.length < n, ids, all, kind: each.take.kind || {}, to: each.to, rest: each.rest, ...(each.reveal && { reveal: true }), ...yes };
    }
    if (what === "put") {
      const ids = [...handOf(game)],
        n = Math.min(amount(game, each.n, ctx) ?? 1, ids.length);
      return !ids.length || (ids.length === 1 && !each.upTo && !yes) ? null : { i, ask: "order", n, upTo: !!each.upTo, ids, to: each.to, kind: {}, ...yes };
    }
    if (what === "mana") {
      const ids = manaOf(game, each);
      return ids.length > 1 || yes ? { i, n: 1, upTo: false, ids, kind: "mana", ...yes } : null;
    }
    if (each.may) {
      const cards = [...(on ? onOf(game, offer, each, ctx, i) : [])].filter((id) => !isPlayer(id));
      if (what === "pay" ? !canPay(game, each) : on && typeof on !== "string" && !cards.length) return null;
      return { i, ask: "may", says: each.says, ids: cards, ...(each.mana && { mana: each.mana }) };
    }
    if (what === "either") return { i, ask: "mode", n: 1, upTo: false, ids: each.list.map((_, at) => at), options: each.list.map(({ says }) => says) };
    if (what === "name") return { i, ask: each.what };
    if (what === "discover") {
      const { found } = discovered(game, amount(game, each.n, ctx) ?? 0);
      return found ? { i, ask: "discover", ids: ["cast", "hand"], card: found } : null;
    }
    return null;
  }
  /* What still has to be chosen before an offer can be done. What is pointed at is asked for at
   * once. A choice without target waits for what comes before it, as a card to discard waits for
   * the ones that are drawn: `answer` stops there, and what is left asks for it. `i` is the
   * place in `does`, and the answer goes in `chosen[i]`, always as a list:
   *
   *   { x: true }                             how much X is, which goes in `offer.x`
   *   { i, n, upTo, ids, kind }               cards, players or colors of mana (`kind: "mana"`)
   *   { ..., may: true }                      the same of something optional: an empty list is a no,
   *                                           and any other has `n`, or up to it with `upTo`
   *   { i, ask: "may", says, ids, mana }      yes, ["yes"], or no, []. `says` are the words of the
   *                                           card, `ids` the cards it is about, which may be one
   *                                           that was just looked at, and `mana` what is paid
   *   { i, ask: "mode", ids, options }        one of a few things: [0] for the first of `options`
   *   { i, ask: "color" }  { i, ask: "type" } the letter of a color, or a kind of creature
   *   { i, ask: "divide", n, most, ids }      `n` points among at most `most` of them, each one as
   *                                           many times in the list as it gets points
   *   { i, ask: "dig", n, upTo, ids, all, to, rest, reveal }   of the cards in `all`, which are
   *                                           looked at, some of `ids` that go `to` a zone
   *   { i, ask: "order", n, upTo, ids, to }   cards of the hand in the order they will lie, the
   *                                           first one on top, for the "top" or the "bottom"
   *   { i, ask: "discover", ids, card }       ["cast"] or ["hand"] for the card that was found */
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
    if (token.emblem) {
      // The one that the deck brought is of this card when the card makes no other.
      const some = own.filter((def) => /\bEmblem\b/.test(def.faces[0].type)),
        part = parts.find(({ type_line: type = "" }) => /\bEmblem\b/.test(type));
      if (some.length === 1) return some[0];
      const picture = part && { image_uris: { normal: PICTURE(part.id), large: PICTURE(part.id).replace("/normal/", "/large/") } };
      return Cards.define({ card: { id: part?.id || "text-" + JSON.stringify(token), name: part?.name || token.name, layout: "emblem", type_line: "Emblem", color_identity: [], oracle_text: token.text, ...picture } });
    }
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
    const seats = ids.map((id) => (isPlayer(id) ? id : (ctx.was.has(id) ? seatOf(ctx.was.get(id), id) : (ctx.had?.[id]?.seat ?? seatOf(game, id))) === PERSON ? "you" : "horde"));
    return [...new Set(seats)];
  }
  const seatOf = (game, id) => Game.whereIs(game, id)?.seat ?? PERSON;
  // The players that do it.
  function playersOf(game, { on, who }, i, ctx) {
    if (who === "opponents") return foesOf(game);
    if (who === "each") return ["you", ...foesOf(game)];
    if (who?.players) return who.players;
    if (who?.same != null) return ownersOf(game, ctx.about[who.same] || [], ctx);
    if (who?.came) return ownersOf(game, ctx.news?.ids || [], ctx);
    if (typeof (on || who)?.target === "string" || who?.target) return ctx.chosen[i] || foesOf(game);
    const back = on?.same != null ? ctx.about[on.same] || [] : on?.ids;
    return back ? back.filter(isPlayer) : ["you"];
  }
  // What happens to a player, as the ordinary action for whoever it is. The horde has no life and
  // no hand, and of an opponent of a race only the numbers are here.
  function toPlayer(player, what, n) {
    if (what === "poison") return player === "you" ? { type: "player", kind: "poison", by: n } : player === "horde" ? null : { type: "hit", foe: Number(player.slice(4)), poison: n };
    if (player === "you") return what === "draw" || what === "mill" ? { type: what, n } : { type: "life", by: what === "gain" ? n : -n };
    if (player === "horde") return what === "damage" ? { type: "horde", do: "hit", n } : what === "mill" ? { type: "mill", n, seat: HORDE } : null;
    const foe = Number(player.slice(4));
    return { type: "hit", foe, ...(what === "draw" || what === "mill" ? { mill: n } : { life: what === "gain" ? -n : n }) };
  }
  /* Damage to a card. One creature it kills goes to the graveyard, and of the others nothing is
   * written: who plays has the damage of a turn in mind, as with real cards. */
  function strike(game, ids, n, from) {
    const dead = [],
      acts = [],
      count = (id, kind) => acts.push({ type: "count", ids: [id], kind, by: -Math.min(n, game.cards[id].counters[kind] || 0) }),
      deadly = game.cards[from] && Keywords.on(game, from, Game).has("deathtouch");
    for (const id of ids) {
      const card = game.cards[id],
        words = Aims.wordsOf(game, id),
        { type } = Game.faceOf(game, card);
      if (Aims.isFrom(game, words, from, "protection")) continue;
      if (card.counters.shield) {
        acts.push({ type: "count", ids: [id], kind: "shield", by: -1 });
        continue;
      }
      if (!card.down && Cards.has(type, "Planeswalker")) {
        if ((card.counters.loyalty || 0) <= n) dead.push(id);
        else count(id, "loyalty");
      } else if (!card.down && Cards.has(type, "Battle")) count(id, "defense");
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

  // The points of something that is divided, as [who, how many] of each.
  const shares = (list) => [...new Set(list)].map((id) => [id, list.filter((each) => each === id).length]);
  /* The ordinary actions of one thing it does, as if the person did them, in the game as it is by
   * then, and the cards it was about. `n` is how many, already counted, and `kindOf` gives the
   * kind of card of what comes to the table. Nothing comes back for what cannot be told. */
  function actionsOf(game, offer, each, i, ctx, n, kindOf) {
    const { do: what, on, kind, which, tapped, how } = each,
      ids = on?.choose ? takenOf(game, each, i, ctx, amount(game, on.n, ctx)) : onOf(game, offer, each, ctx, i),
      count = (kind, ids, by = n) => (ids.length ? [{ type: "count", ids, kind, by }] : []),
      some = (action) => (ids.length ? [{ ...action, ids }] : []),
      players = () => playersOf(game, each, i, ctx),
      done = (acts, about = ids) => ({ acts: acts.filter(Boolean), about });
    if (/^(?:draw|mill|gain|lose|poison)$/.test(what)) {
      const all = players(),
        lots = all.map((player) => (each.n?.theirs ? (amount(game, each.n, { ...ctx, player }) ?? 0) : n));
      ctx.sums[i] = sum(lots);
      return done(all.map((player, at) => (lots[at] ? toPlayer(player, what, lots[at]) : null)), all);
    }
    // What this card exiled may have been sent away by hand, and then only who plays knows it.
    if (on?.linked && !ids.length) return null;
    if (what === "damage") {
      // Who deals it may be another one, with abilities of its own.
      const from = each.by ? (each.by === "self" ? offer.id : typeof each.by === "string" ? each.by : idsOf(game, each.by, ctx)[0]) : offer.id,
        words = each.by && game.cards[from] ? Aims.wordsOf(game, from) : new Set();
      if (each.by && (!from || words.has("infect") || words.has("wither"))) return from ? null : done([], []);
      const all = on && !isAlone(on) ? ids.filter(isPlayer) : players(),
        cards = ids.filter((id) => !isPlayer(id)),
        gained = (sum) => (words.has("lifelink") && seatOf(game, from) === PERSON && sum ? [{ type: "life", by: sum }] : []);
      if (each.divide) {
        ctx.sums[i] = ids.length;
        return done([...shares(ids).flatMap(([id, part]) => (isPlayer(id) ? [toPlayer(id, what, part)] : strike(game, [id], part, from))), ...gained(ids.length)], [...new Set(ids)]);
      }
      const hit = ids.length ? cards.length + all.length : all.length;
      ctx.sums[i] = n * hit;
      return done([...all.map((player) => toPlayer(player, what, n)), ...strike(game, cards, n, from), ...gained(n * hit)], ids.length ? ids : all);
    }
    if (what === "fight") {
      const [one] = onOf(game, offer, each, ctx, i),
        [other] = each.with?.same != null ? idsOf(game, each.with, ctx) : ctx.chosen[i] || [],
        fit = [one, other].every((id) => id && zoneOf(game, id) === "battlefield" && Game.isCreature(game, game.cards[id]));
      if (!fit) return done([], []);
      const sizes = [one, other].map((id) => Aims.sizeOf(game, id, "power")),
        words = [one, other].map((id) => Aims.wordsOf(game, id));
      if (sizes.includes(null) || words.some((all) => all.has("infect") || all.has("wither"))) return null;
      const hits = [strike(game, [other], Math.max(0, sizes[0]), one), strike(game, [one], Math.max(0, sizes[1]), other)],
        // Both at the same time: whoever dies of it dies together.
        dead = hits.flat().flatMap((act) => (act.type === "move" ? act.ids : [])),
        won = [one, other].reduce((sum, id, at) => sum + (words[at].has("lifelink") && seatOf(game, id) === PERSON ? Math.max(0, sizes[at]) : 0), 0);
      return done([...hits.flat().filter((act) => act.type !== "move"), ...bury([...new Set(dead)]), won && { type: "life", by: won }], [one, other]);
    }
    if (what === "exile") return done([{ type: "mill", n, zone: "exile" }]);
    if (what === "hurt") return done([{ type: "life", by: -n }]);
    if (what === "player") return done([{ type: "player", kind, by: n }]);
    if (what === "pay") return done([each.life && { type: "life", by: -each.life }, each.energy && { type: "player", kind: "energy", by: -each.energy }], []);
    if (what === "create") {
      const def = () => ({ type: "create", def: kindOf(each, offer), n, tapped: !!tapped });
      return done(players().map((player) => (player === "you" ? def() : player === "horde" ? { ...def(), seat: HORDE } : null)));
    }
    // A token that is a copy of something of somebody who is not here cannot be made.
    if (what === "copy") {
      const from = ids.filter((id) => game.cards[id]);
      return from.length ? done([{ type: "create", of: from, n, ...((tapped && { tapped: true })), seat: PERSON }]) : null;
    }
    if (what === "clone") {
      const [of] = ids,
        onto = each.onto === "host" ? idsOf(game, "host", ctx) : [offer.id].filter((id) => zoneOf(game, id) === "battlefield");
      return of && game.cards[of] ? done(onto.length ? [{ type: "copy", ids: onto, of }] : [], onto) : null;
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
    if (what === "proliferate") return done(Array(n).fill(growing(game)));
    if (what === "count" && each.divide) return done(shares(ids).map(([id, part]) => ({ type: "count", ids: [id], kind, by: part })), [...new Set(ids)]);
    // One that has fewer than what is taken from it does not lose any.
    if (what === "count" && n < 0) {
      const able = ids.filter((id) => (game.cards[id].counters[kind] || 0) >= -n);
      return done(count(kind, able), able);
    }
    if (what === "count") return done(count(kind, ids));
    if (what === "clear") {
      const kinds = (id) => (kind ? [kind] : Object.keys(game.cards[id].counters)).filter((each) => game.cards[id].counters[each] > 0);
      return done(ids.flatMap((id) => kinds(id).map((each) => ({ type: "count", ids: [id], kind: each, by: -game.cards[id].counters[each] }))));
    }
    if (what === "double") return done(some({ type: "double", ids, kind }));
    if (what === "pump" && each.twice) {
      const sizes = ids.map((id) => [id, Aims.sizeOf(game, id, "power"), Aims.sizeOf(game, id, "toughness")]);
      if (sizes.some(([, p, t]) => p == null || t == null)) return null;
      if (each.twice === "switch") return done(sizes.map(([id, p, t]) => ({ type: "strength", ids: [id], until: [t - p, p - t] })));
      return done(sizes.map(([id, p, t]) => ({ type: "strength", ids: [id], until: [p, each.twice === "both" ? t : 0] })));
    }
    if (what === "pump") {
      const until = [each.power, each.toughness].map((size) => amount(game, size, ctx) || 0);
      return done(until.some(Boolean) ? some({ type: "strength", ids, until }) : []);
    }
    if (what === "give") {
      const picked = each.pick != null ? ctx.about[each.pick]?.[0] : each.value,
        words = "pick" in each || "value" in each ? each.words.map((word) => `${word} ${picked}`) : each.words;
      return done(ids.length ? words.map((word) => ({ type: "gain", ids, word, brief: !each.stays })) : []);
    }
    if (what === "become") {
      const pt = each.pt?.map((size) => (typeof size === "object" ? amount(game, size, ctx) : size));
      if (pt?.includes(null)) return null;
      return done(some({ type: "become", ids, types: each.pick != null ? ctx.about[each.pick] : each.types || [], ...(each.colors && { colors: each.colors.pick != null ? ctx.about[each.colors.pick] : each.colors }), ...(each.set && { set: true }), ...(pt && { pt }), ...(each.turn && { brief: true }) }));
    }
    if (what === "phase") return done(some({ type: "set", ids, out: true }));
    if (what === "flip") return done(some({ type: "flip", ids }));
    if (what === "control") {
      // Back to whose it is, or to the person who took it.
      const lots = each.back ? [...new Set(ids.map((id) => game.cards[id].seat))].map((seat) => [seat, ids.filter((id) => game.cards[id].seat === seat)]) : [[PERSON, ids]],
        go = lots.map(([seat, all]) => [seat, all.filter((id) => seatOf(game, id) !== seat)]).filter(([, all]) => all.length);
      if (!each.back && !ids.length) return null;
      const back = each.until && go.length && { type: "later", add: { ...laterBy(offer), at: each.until === "leaves" ? "leaves" : "end", does: [{ do: "control", on: { ids: go.flatMap(([, all]) => all) }, back: true }] } };
      if (each.until === "leaves" && zoneOf(game, offer.id) !== "battlefield") return done([], []);
      return done([...go.map(([seat, all]) => ({ type: "move", ids: all, zone: "battlefield", seat })), back]);
    }
    if (what === "pass") {
      const [from] = each.by === "self" ? [offer.id] : idsOf(game, each.by, ctx),
        [to] = ids,
        here = from && zoneOf(game, from) === "battlefield",
        then = here ? game : ctx.was.get(from),
        has = then?.cards[from]?.counters || ctx.had?.[from]?.counters;
      if (!has) return null;
      const lots = Object.entries(has).flatMap(([one, many]) => ((!kind || one === kind) && many > 0 ? [[one, Math.min(many, each.n || many)]] : []));
      if (!to || to === from) return done([], []);
      return done(lots.flatMap(([kind, by]) => [here && { type: "count", ids: [from], kind, by: -by }, { type: "count", ids: [to], kind, by }]), lots.length ? [to] : []);
    }
    if (what === "destroy") return done(destroy(game, ids));
    if (what === "sacrifice") return done(some({ type: "move", ids, zone: "graveyard", sacrifice: true }));
    if (what === "exileIt") return done(some({ type: "move", ids, zone: "exile", ...(zoneOf(game, offer.id) === "battlefield" && !ids.includes(offer.id) && { by: offer.id }) }));
    if (what === "bounce" || what === "recall") return done(some({ type: "move", ids, zone: "hand" }));
    if (what === "send") {
      const zone = /^(?:hand|graveyard)$/.test(each.to) ? { zone: each.to } : { zone: "library", place: each.to };
      return done(some({ type: "move", ids, ...zone }));
    }
    if (what === "tuck") {
      if (each.zones && (each.who || on)) {
        // Of the horde there is a graveyard to shuffle.
        const acts = players().flatMap((player) => {
          const seat = player === "you" ? PERSON : player === "horde" ? HORDE : null;
          if (seat == null) return [];
          const all = each.zones.flatMap((zone) => game.seats[seat].zones[zone]);
          return [all.length ? { type: "move", ids: all, zone: "library", seat, tuck: true } : { type: "shuffle", seat }];
        });
        return done(acts, players());
      }
      const all = each.zones ? each.zones.flatMap((zone) => game.seats[PERSON].zones[zone]) : ids;
      return done([all.length ? { type: "move", ids: [...all], zone: "library", tuck: true } : { type: "shuffle", seat: PERSON }], all);
    }
    if (what === "counter") return each.unless && ids.length ? null : done(bury(ids));
    if (what === "point") return done([]);
    if (what === "raise") {
      const back = ids.filter((id) => game.cards[id]);
      return done([each.turned && back.length && { type: "flip", ids: back }, ...comeIn(game, back, each)], back);
    }
    if (what === "manifest") {
      const top = game.seats[PERSON].zones.library.slice(0, n);
      return done(top.length ? [{ type: "move", ids: top, zone: "battlefield", seat: PERSON, down: true }] : [], top);
    }
    if (what === "reveal") return done([], game.seats[PERSON].zones.library.slice(0, n));
    if (what === "dig") {
      const { all, ids: fit } = dugOf(game, each, ctx),
        taken = each.take.all ? fit : (ctx.chosen[i] || fit.slice(0, each.take.upTo ? 0 : each.take.n)).filter((id) => fit.includes(id));
      return done(sorting(game, taken, all.filter((id) => !taken.includes(id)), each), taken);
    }
    if (what === "until") {
      const { over, found } = foundOf(game, (id) => Aims.suits(game, id, each.kind, ctx)),
        taken = [found].filter(Boolean);
      if (each.to === "exile") return done([{ type: "mill", n: over.length + taken.length, zone: "exile" }], taken);
      return done(sorting(game, taken, over, each), taken);
    }
    if (what === "discover") {
      const { over, found } = discovered(game, n),
        [way] = ctx.chosen[i] || [];
      return done([...(found ? [{ type: "move", ids: [found], zone: way === "cast" ? "stack" : "hand" }] : []), ...sorting(game, [], over, { rest: "bottom", mixed: true })], [found].filter(Boolean));
    }
    if (what === "put") {
      const put = (ctx.chosen[i] || (each.upTo ? [] : handOf(game))).slice(0, n);
      return done(put.length ? [{ type: "move", ids: [...put], zone: "library", place: each.to }] : [], put);
    }
    if (what === "attach") return done(ids.length && fieldOf(game, PERSON).includes(offer.id) ? [{ type: "attach", ids: [offer.id], to: ids[0] }] : []);
    if (what === "discard") {
      const hand = handOf(game),
        gone = how === "all" ? [...hand] : how === "random" ? Random.shuffle(hand, Random.seed())[0].slice(0, n) : each.upTo && !ctx.chosen[i] ? [] : takenOf(game, each, i, ctx, n);
      return done(bury(gone), gone);
    }
    if (what === "shuffle") return done([{ type: "shuffle", seat: PERSON }]);
    if (what === "later") {
      const of = each.of && (each.of === "self" ? [offer.id] : idsOf(game, each.of, ctx)),
        { does } = back(game, offer, { does: each.does }, i, ctx);
      // Of what is only about cards that are not here there is nothing to wait for.
      if (does.every(({ on }) => on?.ids && !on.ids.length) || (each.at === "leaves" && zoneOf(game, offer.id) !== "battlefield")) return done([], []);
      return done([{ type: "later", add: { ...laterBy(offer), at: each.at, does, ...(of && { of }) } }], []);
    }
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
    // Only opponents are left: one that loses life or gains it, or damage to each of them.
    ctx.sums[i] = n * (game.horde ? Number(what === "burn") : alive(game).length);
    if (game.horde) return done(what === "burn" ? [{ type: "horde", do: "hit", n }] : []);
    return done(alive(game).map((foe) => ({ type: "hit", foe, life: what === "treat" ? -n : n })));
  }
  // What an offer leaves for later keeps whose it is and what was known.
  const laterBy = ({ id, def, side, x, news, says }) => ({ id, def, side, ...(x != null && { x }), ...(news && { news }), ...(says && { says }) });
  // The cards of the library that were taken, and where the others go.
  function sorting(game, taken, others, { to, tapped, down, rest, mixed }) {
    const come = !taken.length ? [] : to === "battlefield" ? comeIn(game, taken, { tapped, down }) : [{ type: "move", ids: taken, zone: to }];
    if (!others.length || rest === "top") return come;
    return [...come, rest === "bottom" ? { type: "arrange", bottom: others, ...(mixed && { mixed: true }), seat: PERSON } : { type: "move", ids: others, zone: rest }];
  }
  const isAlone = (on) => typeof on.target === "string" && on.target !== "any" && !on.walkers;
  // To the battlefield, under the person or under who each card is of.
  function comeIn(game, ids, { tapped, owner, down }) {
    const seats = new Map();
    for (const id of ids) {
      const seat = owner ? game.cards[id].seat : PERSON;
      seats.set(seat, [...(seats.get(seat) || []), id]);
    }
    return [...seats].map(([seat, ids]) => ({ type: "move", ids, zone: "battlefield", seat, ...(tapped && { tapped: true }), ...(down && { down: true }), ...(ids.some((id) => zoneOf(game, id) === "hand") && { cast: false }) }));
  }
  /* The same thing with what the ones before the i-th were about written down, as they are not in
   * the list any more, and the ones after them in their new places. */
  function back(game, offer, value, i, ctx) {
    const go = (value) => {
      if (Array.isArray(value)) return value.map(go);
      if (!value || typeof value !== "object") return value;
      const isGone = value.on === "self" && ctx.was.has(offer.id) && zoneOf(game, offer.id) !== "battlefield";
      if (value.of && (value.on?.same < i || isGone)) return amount(game, value, ctx) ?? 0;
      if (value.made < i) return amount(game, value, ctx) ?? 0;
      if (value.same < i) return { ids: ctx.about[value.same] || [] };
      const { pick, ...rest } = value;
      if (pick < i) return { ...go(rest), value: ctx.about[pick]?.[0] };
      return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, PLACED.includes(key) && typeof each === "number" ? each - i : go(each)]));
    };
    return go(value);
  }
  /* What is left of an offer from one of its things on. What hung from one that is over stays or
   * goes with how that one ended, and so does what goes by a condition that was looked at. */
  function from(game, offer, i, ctx) {
    const { chosen: _, met: __, ...rest } = offer,
      does = offer.does.slice(i).map((each) => {
        const { hang, not, ...own } = each,
          now = hang < i ? own : each,
          asked = now.if && (now.if.not || now.if),
          // A card it asks about may not be where it was the next time.
          isKnown = asked && (JSON.stringify(asked) in ctx.met || asked.on?.same < i || asked.on?.came);
        if (hang < i && (not ? ctx.done[hang] !== false : !ctx.done[hang])) return { ...own, off: true };
        const ready = now.who?.same < i ? { ...now, who: { players: ownersOf(game, ctx.about[now.who.same] || [], ctx) } } : now;
        if (!isKnown) return back(game, offer, ready, i, ctx);
        const { if: ___, ...free } = ready,
          is = allowed(game, offer, { if: now.if }, ctx);
        if (is === "unsure") return { do: "hand", says: offer.says };
        return { ...back(game, offer, free, i, ctx), ...(!is && { off: true, refused: true }) };
      }),
      later = Object.entries(ctx.chosen).flatMap(([at, ids]) => (at >= i ? [[at - i, ids]] : []));
    return { ...rest, n: 1, does, ...(Object.keys(ctx.met).length && { met: ctx.met }), ...(later.length && { chosen: Object.fromEntries(later) }) };
  }
  /* All of them in one step to undo, and who it was for the log. It stops where the person has
   * to look at a card or to choose something: `look` is how many cards, and `rest` what is
   * offered again after that, the first of it with something in `asks`. In `undone` are the
   * offers with a number that nobody can tell from here, such as the power of a star. */
  // How many have to be chosen for a yes: all that it says, unless it says "up to".
  function least(game, { on, n, upTo, take, do: what }, ctx) {
    if (upTo || on?.upTo || take?.upTo || what === "search") return 1;
    return amount(game, on?.choose || on?.target ? on.n : take ? take.n : n, ctx) ?? 1;
  }
  // Whether something was really done, for what hangs from it.
  function isDone({ do: what, on, n }, acts, ctx, i, game) {
    if (/^(?:pay|shuffle|later|tuck|point)$/.test(what)) return what !== "point" || !!ctx.about[i].length;
    if (ctx.did[i]) return ctx.did[i].length >= (on?.choose && !on.upTo ? amount(game, on.n, ctx) : 1);
    if (what === "discard" && typeof n === "number") return ctx.about[i].length >= Math.min(n, 1);
    return on && !isAlone(on) ? !!ctx.about[i].length : acts.length > 0;
  }
  /* What a copy of a spell does, as an offer of its own. Nothing for a spell that is not read, that
   * has modes or that sends itself somewhere, and what is no instant leaves a token to be made by
   * hand. */
  function spellAgain(game, id) {
    const card = game.cards[id],
      { spell } = Game.faceOf(game, card);
    if (!spell?.does?.length || spell.modes || /"on":"self"/.test(JSON.stringify(spell.does))) return null;
    const does = partOf(game, id, spell.does, null);
    return does && { id, def: card.copy || card.def, side: card.side, n: 1, does, gone: true, ...(spell.may && { may: true }) };
  }
  // What a copy has that the card does not.
  function dressed(ids, { words = [], power, toughness, types, set, colors }) {
    if (!ids.length) return [];
    return [
      ...words.map((word) => ({ type: "gain", ids, word })),
      ...(power || types || colors ? [{ type: "become", ids, types: types || [], ...(set && { set }), ...(colors && { colors }), ...(power && { pt: [power, toughness] }) }] : []),
    ];
  }
  /* Who loses a card, or looks for one, chooses it. Of the others nothing is here, and for the
   * person it is a choice like any other. */
  const isForOne = ({ do: what, on, who }) => /^(?:discard|sacrifice|search)$/.test(what) && !!(who || (what === "discard" && on && !on.choose && !on.all));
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
    // What the table cannot do, with the words of the card.
    const leave = (offer, i, ctx, says) => undone.push({ ...from(game, offer, i, ctx), ...(says && { says }) });
    while (left.length && !look) {
      let offer = left.shift();
      const ctx = ctxOf(offer),
        does = standing(game, offer, ctx);
      if (does.length && asks(game, offer, ctx).length) {
        left.unshift(offer);
        break;
      }
      if (offer.n > 1) {
        const { chosen, ...again } = offer;
        left.unshift({ ...again, n: offer.n - 1 });
      }
      if (offer.later) act({ type: "later", done: offer.later }, ctx);
      if (!does.length) continue;
      if (!halves.has(offer)) by.push({ def: offer.def, side: offer.side });
      const { later: _, once, ...rest } = offer;
      offer = { ...rest, does: [...offer.does] };
      // "Do this only once each turn": from the moment that the person says yes.
      const isOnce = once && !offer.does.some((each) => each.may);
      if (once && !isOnce) offer.once = once;
      if (isOnce) act({ type: "once", key: once }, ctx);
      const stop = (i) => {
        const rest = from(game, offer, i, ctx);
        halves.add(rest);
        left.unshift(rest);
      };
      for (const [at, i] of does.entries()) {
        let each = offer.does[i];
        const { do: what, on, who } = each;
        ctx.about[i] = [];
        const is = allowed(game, offer, each, ctx);
        if (is === "unsure") {
          leave(offer, i, ctx);
          break;
        }
        if (!is) {
          if (is === false || each.refused) ctx.done[i] = false;
          continue;
        }
        if (at && askOf(game, offer, i, ctx, true)) {
          stop(i);
          break;
        }
        if (each.may && !isForOne(each)) {
          const said = ctx.chosen[i];
          // Nothing to choose from is a no as well.
          if (!said?.length || (picksCards(each) && said.length < least(game, each, ctx))) {
            ctx.done[i] = false;
            continue;
          }
          const { may, says, ...sure } = each;
          offer.does[i] = each = sure;
          if (once) {
            delete offer.once;
            act({ type: "once", key: once }, ctx);
          }
          if (said[0] === "yes") {
            delete ctx.chosen[i];
            if (askOf(game, offer, i, ctx, true)) {
              stop(i);
              break;
            }
          }
        }
        if (isForOne(each)) {
          const players = playersOf(game, each, i, ctx);
          ctx.about[i] = players;
          if (!players.includes("you")) continue;
          const after = from(game, offer, i, ctx),
            [first, ...later] = after.does,
            { who: _, on: what_, ...mine } = first,
            to = (value) => {
              if (Array.isArray(value)) return value.map(to);
              if (!value || typeof value !== "object") return value;
              return value.same === 0 ? { ids: players } : Object.fromEntries(Object.entries(value).map(([key, each]) => [key, to(each)]));
            };
          after.does = [{ ...mine, ...(what_?.choose && { on: what_ }) }, ...(what === "search" ? later : later.map(to))];
          if (after.chosen) delete after.chosen[0];
          halves.add(after);
          left.unshift(after);
          break;
        }
        if (what === "hand") {
          leave(offer, i, ctx, each.says);
          continue;
        }
        if (what === "either") {
          // The one that was taken goes in its place, with the ones after it further on.
          const { does: taken } = each.list[ctx.chosen[i][0]],
            by = taken.length - 1,
            after = from(game, offer, i, ctx),
            [own, ...later] = after.does;
          after.does = [...own.list[ctx.chosen[i][0]].does, ...later.map((one) => moved(one, (at) => (at > 0 ? at + by : at)))];
          after.chosen = Object.fromEntries(Object.entries(after.chosen || {}).flatMap(([at, ids]) => (at > 0 ? [[Number(at) + by, ids]] : [])));
          halves.add(after);
          left.unshift(after);
          break;
        }
        if (what === "name") {
          ctx.about[i] = ctx.chosen[i];
          ctx.done[i] = true;
          continue;
        }
        const n = amount(game, each.n, ctx) ?? (each.n?.theirs || (/^(?:copy|raise|control|pass)$/.test(what) && each.n == null) ? 1 : null),
          sizes = [each.power, each.toughness, on?.n].map((one) => amount(game, one ?? 0, ctx));
        if ((each.n != null && n == null) || sizes.includes(null)) {
          leave(offer, i, ctx);
          break;
        }
        if (n === 0) continue;
        if (what === "again") {
          // The copy resolves first of all, once this one is done.
          const [id] = onOf(game, offer, each, ctx, i),
            card = game.cards[id],
            made = card && spellAgain(game, id);
          if (!made) {
            leave(offer, i, ctx);
            break;
          }
          for (let k = 0; k < n; k++) left.unshift({ ...made });
          ctx.about[i] = [id];
          ctx.done[i] = true;
          continue;
        }
        if (what === "roll") {
          const told = act({ type: "roll", sides: each.sides, n }, ctx);
          ctx.sums[i] = sum(told.flatMap(({ results }) => results || []));
          ctx.done[i] = true;
        } else if (what === "look") look = n;
        else if (what === "explore") {
          const [top] = game.seats[PERSON].zones.library;
          if (!top) continue;
          if (Cards.has(Game.defOf(game, game.cards[top]).faces[0].type, "Land")) act({ type: "move", ids: [top], zone: "hand" }, ctx);
          else {
            act({ type: "count", ids: [offer.id], kind: "+1/+1", by: 1 }, ctx);
            look = 1;
          }
        } else {
          const made = actionsOf(game, offer, each, i, ctx, n, kindOf);
          if (!made) {
            // The rest of it may still be known, but not what is said of this one.
            leave(offer, i, ctx);
            break;
          }
          const { acts, about } = made;
          ctx.about[i] = about;
          for (const action of acts) {
            const told = act(action, ctx);
            if (/^(?:create|copy)$/.test(what)) ctx.about[i] = told.flatMap(({ what, ids }) => (what === "create" ? ids : []));
            if (what === "exile" || (what === "mill" && about.length === 1 && about[0] === "you" && !who && !on)) ctx.about[i] = told.flatMap(({ what, ids }) => (what === "mill" ? ids : []));
          }
          if (what === "copy" && each.as) for (const action of dressed(ctx.about[i], each.as)) act(action, ctx);
          // The ones that are gone, of those that were to go.
          if (/^(?:destroy|sacrifice)$/.test(what)) ctx.did[i] = about.filter((id) => zoneOf(game, id) !== "battlefield");
          ctx.done[i] = isDone(each, acts, ctx, i, game);
          // One with no toughness left dies of it, whatever keeps it from being destroyed.
          if (/^(?:pump|count|clear)$/.test(what)) {
            const isDead = (id) => zoneOf(game, id) === "battlefield" && Game.isCreature(game, game.cards[id]) && (Aims.sizeOf(game, id, "toughness") ?? 1) <= 0;
            for (const action of bury(about.filter(isDead))) act(action, ctx);
          }
        }
        // The price could not be paid, and what hangs from it does not happen.
        if (each.must && what !== "lose" && !ctx.about[i]?.length) break;
        if (!look) continue;
        ctx.done[i] = true;
        const after = does[at + 1];
        if (after != null) stop(after);
        break;
      }
    }
    return { action: { type: "answer", by, then }, look, rest: left, undone };
  }

  return { watch, is, saysOf, grouped, stands, partOf, changed, parts, asks, amount, onOf, tokenOf, tokenFor, helperFor, growing, answer };
});
