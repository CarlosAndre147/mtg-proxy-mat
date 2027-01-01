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
    // The ghost comes after this file, and its cards are only asked for when it answers.
    () => (node ? require("./ghost-cards.js") : root.PlayGhostCards),
  );
  if (node) module.exports = api;
  else root.PlayOffers = api;
})(globalThis, function (Game, Cards, Keywords, Conditions, Aims, Random, Instead, Boosts, ghostCards) {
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

  /* What each moment has to look at. Who it was of the others is told by the names of aims.js, "horde"
   * and "foe:0", and "rival:0" for one of the ghost, who has no numbers here. */
  function happened(before, game, told, action, { gained = [], lost = [], theirLoss = [], step = [], their = [] }) {
    const were = new Map(everyone(before).map((one) => [one.id, one])),
      are = new Map(everyone(game).map((one) => [one.id, one])),
      gone = new Map(told.filter((each) => each.what === "gone").map((each) => [each.id, each.zone])),
      left = [...were.values()].filter(({ id }) => !are.has(id)),
      stayed = [...are.values()].filter(({ id }) => were.has(id)),
      buried = (id) => gone.get(id) === "graveyard" || game.seats.some(({ zones }) => zones.graveyard.includes(id)),
      whither = (id) => gone.get(id) || zoneOf(game, id),
      mine = (ids) => ids.filter((id) => were.get(id)?.seat === PERSON).map((id) => ({ id, seat: PERSON })),
      // A turn starts with nothing written down, so all that is there is new.
      fresh = told.some(({ what }) => what === "turn" || what === "wake"),
      old = (fresh ? null : before.past) || {},
      added = (key) => (game.past?.[key] || []).slice(old[key]?.length || 0),
      drawn = (game.past?.drew || 0) - (old.drew || 0),
      acts = [action, ...(action?.then || [])].filter(Boolean),
      changed = new Set(acts.flatMap(({ type, ids }) => (/^(?:count|strength|gain|double|settle|resize|attach|set)$/.test(type) && ids) || [])),
      graves = [before, game].map(({ seats }) => seats[PERSON].zones.graveyard),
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
      enters: { state: game, ones: [...are.values()].filter(({ id }) => !were.has(id)).map((one) => ({ ...one, from: zoneOf(before, one.id) })) },
      // What was changed in the same step that it left: nobody knows from here how it was then.
      blurred: new Set(left.map(({ id }) => id).filter((id) => changed.has(id) || acts.some(({ type }) => type === "proliferate"))),
      leaves: { state: before, ones: left.map((one) => ({ ...one, to: whither(one.id) })) },
      dies: { state: before, ones: left.filter(({ id }) => buried(id)) },
      // The person's, one line for each who was attacked, and the ones of the horde.
      attacks: [
        ...told.flatMap(({ what, ids, foe }) => ((what === "attack" && foe != null) || what === "hit") && ids?.length ? [{ who: what === "hit" ? "horde" : "foe:" + foe, ones: mine(ids) }] : []),
        ...told.flatMap(({ what, ids, foe }) => (what === "attack" && foe == null && ids ? [{ who: "you", theirs: true, ones: ids.map((id) => ({ id, seat: HORDE })) }] : [])),
      ],
      // The ghost sends nobody that can be seen.
      unseen: told.some(({ what, kind, ok, by }) => what === "answer" && kind === "attack" && ok && by > 0),
      // Each of the person's that blocks, with the ones that it blocks.
      blocks: Object.entries(
        told.flatMap(({ what, blocks }) => (what === "block" ? Object.entries(blocks).flatMap(([other, by]) => by.map((id) => [id, other])) : [])).reduce((all, [id, other]) => ({ ...all, [id]: [...(all[id] || []), other] }), {}),
      ).flatMap(([id, others]) => mine([id]).map((one) => ({ ...one, others }))),
      tapped: turned(true),
      untapped: turned(false),
      wakes: told.some(({ what }) => what === "turn"),
      up: { state: game, ones: stayed.filter(({ id }) => before.cards[id].down && !game.cards[id].down) },
      turned: { state: game, ones: stayed.filter(({ id }) => !before.cards[id].down && !game.cards[id].down && before.cards[id].side !== game.cards[id].side) },
      counters: grown,
      // The blows of each opponent that was hit, one line for each, and the ones of the horde.
      hits: told.flatMap(({ what, hits, foe }) => {
        if (what === "combat") return [{ who: "you", blows: Object.entries(hits || {}).filter(([, n]) => n > 0) }];
        return hits?.length ? [{ who: what === "hit" ? "horde" : "foe:" + foe, blows: hits.filter(([id]) => were.get(id)?.seat === PERSON) }] : [];
      }).map((line) => ({ ...line, blows: line.blows.map(([id, n]) => [id, n, were.get(id)?.seat]) })),
      // The ones that hit a creature: how much it was is not told.
      fought: told.some(({ what }) => what === "combat") ? mine([...new Set(Object.values(before.horde?.combat?.blocks || {}).flat())]) : [],
      cast: { added: added("cast"), old: old.cast || [], theirs: theirSpells(before, game, told), counts: old.theirs?.cast || {} },
      discard: { added: added("discarded"), old: old.discarded || [] },
      sacrificed: { state: before, ones: added("sacrificed") },
      drawn: {
        n: drawn,
        old: old.drew || 0,
        ids: told.flatMap(({ what, ids }) => (what === "draw" ? ids.filter((id) => game.cards[id]?.seat === PERSON) : [])),
        turn: told.some(({ what }) => what === "turn") || (!!before.holding && !game.holding),
        theirs: theirDraws(before, told),
        counts: old.theirs?.drew || {},
      },
      life: { all: gained, old: old.gainedLife || 0 },
      lost: { all: lost, old: old.lostLife || 0, theirs: theirLoss, counts: old.theirs?.lost || {} },
      made: { state: game, ones: told.flatMap(({ what, ids }) => (what === "create" ? ids.flatMap((id) => (are.get(id)?.seat === PERSON ? [are.get(id)] : [])) : [])) },
      landed: landsOf(before, game, action),
      buried: {
        state: game,
        ones: game.seats.flatMap(({ zones }, seat) => zones.graveyard.filter((id) => !before.seats[seat]?.zones.graveyard.includes(id)).map((id) => ({ id, seat, from: zoneOf(before, id) }))),
      },
      banished: game.seats[PERSON].zones.exile.filter((id) => /^(?:library|graveyard)$/.test(zoneOf(before, id))),
      looked: acts.filter(({ type }) => type === "arrange"),
      energy: (game.seats[PERSON].counters.energy || 0) - (before.seats[PERSON].counters.energy || 0),
      ...attachments(before, game, [...are.values()], [...were.values()]),
      dug: { state: before, ones: graves[0].filter((id) => !graves[1].includes(id)).map((id) => ({ id, seat: PERSON })) },
      milled: {
        state: game,
        ones: told.flatMap(({ what, ids, zone }) => (what === "mill" && zone === "graveyard" ? ids.map((id) => ({ id, seat: game.cards[id]?.seat })) : [])),
        // The library of an opponent of a race is a number.
        unseen: told.some(({ what, foe, mill, drew }) => what === "hit" && foe != null && mill > (drew || 0)),
        theirs: told.flatMap(({ what, foe, mill, drew }) => (what === "hit" && foe != null && mill > (drew || 0) ? [{ who: "foe:" + foe, n: mill - (drew || 0) }] : [])),
      },
      mana: acts.flatMap(({ type, ids, mana }) => (type === "tapFor" ? ids.filter((id) => are.has(id) && !before.cards[id]?.tapped).map((id) => ({ ...are.get(id), mana })) : [])),
      cycled: told.flatMap(({ what, cycled, ids }) => (what === "move" && cycled ? ids : [])),
      tempted: Math.max(0, temptations(game) - temptations(before)),
      proliferated: told.filter(({ what }) => what === "proliferate").length,
      // A coin is no die.
      rolled: told.flatMap(({ what, sides, results }) => (what === "roll" && sides > 2 ? [sum(results || [])] : [])),
      flipped: told.flatMap(({ what, sides, results }) => (what === "roll" && sides === 2 ? results.filter((n) => n === 1) : [])).length,
      monstrous: { state: game, ones: told.flatMap(({ what, word, on, ids }) => (what === "gain" && word === "monstrous" && on ? ids.flatMap((id) => (are.has(id) && !(word in (before.cards[id]?.gains || {})) ? [are.get(id)] : [])) : [])) },
      step,
      their,
    };
  }
  // What is on another card now and was not, and the other way around, each with that other one.
  function attachments(before, game, are, were) {
    const on = (state, id) => (zoneOf(state, id) === "battlefield" ? state.cards[id].on : null) ?? null,
      moved = (list, state) => list.filter(({ id }) => on(before, id) !== on(game, id) && on(state, id) != null).map((one) => ({ ...one, host: on(state, one.id) }));
    // A card that left takes nothing with it that can still be found.
    return { attached: moved(are, game), unattached: moved(were, before).filter(({ host }) => zoneOf(game, host) === "battlefield") };
  }
  // How many times the Ring tempted the person, which is written on its card.
  function temptations(game) {
    const own = ownOf(game, HELPERS.ring);
    return own ? game.cards[own].counters[COUNTED] || 1 : 0;
  }
  // The spells of the others: a card of the horde, or one that only the ghost has. What the ghost
  // did in its turn, and not to stop a spell, is of its turn.
  const theirSpells = (before, game, told) =>
    told.flatMap(({ what, id, kind, ok }) => {
      if (what === "cast" && game.cards[id]) return [{ who: "horde", id, def: game.cards[id].def, side: game.cards[id].side, from: zoneOf(before, id) }];
      const asked = what === "answer" && ok && kind !== "attack" && before.ghost?.asks.find((each) => each.id === id),
        card = asked && ghostCards().find(asked.card);
      if (!card) return [];
      const who = "rival:" + asked.rival;
      return [{ who, from: "hand", spell: { ...card, cmc: card.mana, tint: [...card.colors] }, ...(kind !== "counter" && { turn: who }) }];
    });
  /* The cards the others draw: one in the turn of each, that comes with the turn of the person, and
   * the ones that a text told them to. */
  const theirDraws = (before, told) =>
    told.flatMap(({ what, foe, drew, extra }) => {
      if (what === "turn" && extra) return [];
      if (what === "turn") return rivalsOf(before).map((who) => ({ who, n: 1, turn: who }));
      return what === "hit" && foe != null && drew > 0 ? [{ who: "foe:" + foe, n: drew }] : [];
    });
  // Whose turns come between two of the person, when it is not the horde.
  const rivalsOf = (game) => (game.horde ? [] : game.race ? alive(game).map((n) => "foe:" + n) : (game.ghost?.rivals || []).map((_, n) => "rival:" + n));
  /* The lands that were played: from the hand they are, when nothing else put them there, and from
   * the exile, the graveyard or the top of the library they may have been. */
  function landsOf(before, game, action) {
    if (action?.type !== "move" || action.zone !== "battlefield" || action.cast === false || action.seat) return [];
    const [top] = before.seats[PERSON].zones.library;
    return action.ids.flatMap((id) => {
      const from = zoneOf(before, id);
      return game.cards[id] && (from === "hand" || from === "exile" || from === "graveyard" || id === top) ? [{ id, seat: PERSON, from, unsure: from !== "hand" && !action.played && !before.cards[id].plays }] : [];
    });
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
        is(state, one.id, when, id),
    );
  }
  // Whether a spell may be pointed at something, as far as its words are understood.
  const mayAim = ({ type, spell }) => Cards.has(type, "Aura") || (Cards.isSpell(type) && !(spell && !/"target"/.test(JSON.stringify(spell))));
  // One time for each of them, or only one for all.
  const each = (ids, once) => (once && ids.length ? [{ ids }] : ids.map((id) => ({ ids: [id] })));
  const sum = (list) => list.reduce((all, n) => all + n, 0);
  // The person, the others or both, as a moment has it.
  const ofWho = (when, own, theirs) => [...(when.whose === "theirs" ? [] : own), ...(when.whose ? theirs : [])];
  // Which one of the turn, of some that came now after the ones there were.
  const nthOf = (when, had, now) => (when.nth > had && when.nth <= had + now.length ? [now[when.nth - had - 1]] : []);
  // The words of a kind, without the ones that say who and when.
  const KIND = ["types", "token", "without", "color", "power", "toughness", "mv", "has", "lacks", "chosen", "inCost", "hues", "adventure", "mark", "grown", "tall", "base"],
    plain = (when) => !KIND.some((key) => key in when) && !when.from;

  /* One card that fights another, as a moment of who is hit. The faster of the two may leave no
   * other blow, one with double strike gives two, and of several blockers, or with trample, how
   * much each one takes is not told. */
  const has = (state, id, word) => is(state, id, { has: [word] }, id),
    isFast = (state, id) => has(state, id, "first strike") || has(state, id, "double strike");
  function blow(state, from, to, { shared } = {}) {
    const n = Aims.sizeOf(state, from, "power") || 0,
      unsure = has(state, from, "double strike") || (isFast(state, to) && !isFast(state, from)) || shared;
    return n > 0 ? [{ ids: [to], ...(unsure ? { unsure } : !has(state, from, "trample") && { n }) }] : [];
  }

  // What was attached or fell off, and what came of the two is the one that the moment names last.
  const onto = (id, { against, onto: to, ...when }, ones, state) =>
    meant(id, when, state, ones)
      .filter(({ host }) => (to ? host === id : meant(id, against, state, [{ id: host, seat: seatOf(state, host) }]).length))
      .map((one) => ({ ids: [against ? one.host : one.id] }));
  // A moment with `unsure` may have come or not, and only the person knows.
  const EVENTS = {
    life: (id, when, { life }) => (when.first && life.old ? [] : when.first ? life.all.slice(0, 1) : life.all),
    lost: (id, when, { lost }) =>
      ofWho(
        when,
        when.first && lost.old ? [] : when.first ? lost.all.slice(0, 1) : lost.all,
        lost.theirs.filter(({ who }) => !(when.first && lost.counts[who])),
      ),
    attacks(id, when, news, game, before) {
      const fits = ({ theirs, ones }) =>
          theirs ? (when.you || when.with ? [] : meant(id, when, game, ones)) : when.you ? ones.filter((one) => (when.led ? one.id === id || before.cards[one.id]?.commander : is(before, one.id, when, id))) : meant(id, when, before, ones),
        lines = news.attacks.filter(({ theirs }) => !when.side || (when.side === "theirs") === !!theirs || when.self || when.host),
        whole = when.per ? lines : [false, true].map((theirs) => lines.filter((line) => !!line.theirs === theirs)).filter((some) => some.length).map((some) => ({
          theirs: some[0].theirs,
          ones: some.flatMap(({ ones }) => ones),
          at: new Map(some.flatMap(({ ones, who }) => ones.map(({ id }) => [id, who]))),
        })),
        found = whole.flatMap((line) => {
          const fit = fits(line).filter((one) => !(when.first && before.past?.attacked?.includes(one.id)));
          const power = line.theirs ? 0 : sum(line.ones.map((one) => Aims.sizeOf(before, one.id, "power") || 0));
          if (fit.length < (when.least || 1) || (when.total && power < when.total) || (when.alone && line.ones.length !== 1) || (when.with && line.ones.filter((one) => !fit.includes(one) && (!when.among || is(before, one.id, when.among, id))).length < when.with)) return [];
          const ids = fit.map((one) => one.id);
          return (when.you || when.once ? [{ ids }] : ids.map((one) => ({ ids: [one] }))).map((event) => ({ ...event, ...((when.blocked != null || when.most || when.cursed) && { unsure: true }), power, who: line.who || line.at.get(event.ids[0]) }));
        });
      return news.unseen && when.side === "theirs" && when.once ? [...found, { ids: [], unsure: true }] : found;
    },
    cast(id, when, { cast }, game) {
      if (when.self) return cast.added.filter((one) => one.id === id).map(() => ({ ids: [id] }));
      const fits = (one) =>
          was(game, one, when, id) &&
          !(when.other && one.id === id) &&
          (!when.from || (when.from === "elsewhere" ? one.from !== "hand" : one.from === when.from)),
        told = (one) => ({ ids: one.id ? [one.id] : [], who: one.who, ...(one.spell && { spell: one.spell }), ...(one.turn && { turn: one.turn }) }),
        found = cast.added.filter(fits),
        own = when.nth ? nthOf(when, cast.old.filter(fits).length, found) : found;
      if (when.kicked) return found.filter(({ def, side }) => Cards.faceOf(game.defs[def], side)?.marks?.includes("kicker")).map((one) => ({ ...told(one), unsure: true }));
      if (when.aims) {
        const theirs = cast.theirs.filter((one) => fits(one) && mayAim(one.spell || Cards.faceOf(game.defs[one.def], one.side)));
        return ofWho(when, own.filter(({ def, side }) => mayAim(Cards.faceOf(game.defs[def], side))), theirs).map((one) => ({ ...told(one), unsure: true }));
      }
      if (!when.nth) return ofWho(when, own.map(told), cast.theirs.filter(fits).map(told));
      // Of the others only how many there were is written, and the ghost casts some that nobody sees.
      const theirs = [...new Set(cast.theirs.map(({ who }) => who))].flatMap((who) => {
        const now = cast.theirs.filter((one) => one.who === who),
          had = cast.counts[who] || 0;
        if (who === "horde" && (plain(when) || !had)) return nthOf(when, had, now.filter(fits));
        return now.some(fits) ? [{ ...now.find(fits), unsure: true }] : [];
      });
      return ofWho(when, own.map(told), theirs.map((one) => ({ ...told(one), ...(one.unsure && { unsure: true }) })));
    },
    drawn(id, when, { drawn }) {
      const own = Array.from({ length: Math.max(0, drawn.n) }, (_, i) => ({ ids: drawn.ids.slice(i, i + 1) })),
        // Not the first one of the draw step, which comes with the turn.
        kept = when.but && drawn.turn ? own.slice(1) : own,
        once = (list, who) => (when.once && list.length ? [{ ids: list.flatMap(({ ids }) => ids || []), ...(who && { ...list[0] }) }] : list),
        theirs = drawn.theirs.flatMap(({ who, n, turn }) => {
          const all = Array.from({ length: n }, () => ({ who, ...(turn && { turn }) }));
          if (when.but && turn) return [];
          return when.nth ? nthOf(when, turn ? 0 : drawn.counts[who] || 0, all) : once(all, who);
        });
      return ofWho(when, when.nth ? nthOf(when, drawn.old, own) : once(kept), theirs);
    },
    blocks: (id, when, { blocks }, game) =>
      meant(id, when, game, blocks).flatMap((one) => (when.against ? each(one.others.filter((other) => is(game, other, when.against, id)), when.once) : [{ ids: [one.id] }])),
    discard(id, when, { discard: { added, old } }, game) {
      const fits = (one) => is(game, one, when, id),
        found = each(added.filter(fits), when.once);
      return when.first ? (old.some(fits) ? [] : found.slice(0, 1)) : found;
    },
    sacrificed(id, when, { sacrificed: { state, ones } }) {
      const found = ones.filter((one) =>
        when.self ? one.id === id : !(when.other && one.id === id) && was(state, one, when, id),
      );
      return each(found.map((one) => one.id), when.once);
    },
    hits(id, when, { hits, fought }, game, before) {
      // Damage to anything counts the blows between creatures too, which are left to the person.
      const apart = when.any && meant(id, when, before, fought).length ? [{ ids: [], late: true }] : [];
      const found = hits.flatMap(({ who, blows: line }) => {
        if ((when.side === "theirs") !== (who === "you") && (when.side || when.self || when.host)) return [];
        const fit = new Set(meant(id, when, before, line.map(([one, , seat]) => ({ id: one, seat }))).map((one) => one.id)),
          blows = line.filter(([one]) => fit.has(one));
        if (!when.once) return blows.map(([one, n]) => ({ ids: [one], n, who }));
        return blows.length ? [{ ids: [...fit], n: sum(blows.map(([, n]) => n)), who }] : [];
      });
      if (apart.length) return [...found, ...apart];
      return when.joint && when.once && found.length > 1 ? [{ ids: [...new Set(found.flatMap(({ ids }) => ids))], n: sum(found.map(({ n }) => n)) }] : found;
    },
    /* Who blocked one of the horde hit it and was hit by it, unless one of them was faster or has no
     * power, or there were others there to take the blows. */
    struck: (id, when, { fought }, game, before) =>
      meant(id, when, before, fought).flatMap((one) =>
        Object.entries(before.horde.combat.blocks)
          .filter(([, by]) => by.includes(one.id))
          .flatMap(([other]) => blow(before, one.id, other)),
      ),
    slain: (id, when, { fought }, game, before) =>
      meant(id, when, before, fought).flatMap((one) =>
        Object.entries(before.horde.combat.blocks)
          .filter(([other, by]) => by.includes(one.id) && zoneOf(game, other) !== "battlefield")
          .flatMap(([other]) => blow(before, one.id, other).map(({ n, ...each }) => each)),
      ),
    hurt: (id, when, { fought }, game, before) =>
      meant(id, when, before, fought).flatMap((one) =>
        Object.entries(before.horde.combat.blocks)
          .filter(([, by]) => by.includes(one.id))
          .flatMap(([other, by]) => blow(before, other, one.id, { shared: by.length > 1 })),
      ),
    // The last of them that the person had is gone, or there was none as the card came.
    none(id, when, _, game, before) {
      const { side, other, ...kind } = when,
        seats = (state) => (side ? state.seats : [state.seats[PERSON]]),
        has = (state) => seats(state).some(({ zones }) => zones.battlefield.some((one) => !state.cards[one].out && !(other && one === id) && is(state, one, kind, id)));
      // What the opponents of a race have, or the ghost, is not here to be seen.
      const doubt = side && (game.race || game.ghost) && { unsure: true };
      return zoneOf(game, id) === "battlefield" && !has(game) && (has(before) || zoneOf(before, id) !== "battlefield") ? [{ ...doubt }] : [];
    },
    // The same of the ones that are there at last.
    gathered(id, { what, least, ...kind }, _, game, before) {
      const many = (state) => (zoneOf(state, id) === "battlefield" ? state.seats[PERSON].zones.battlefield.filter((one) => !state.cards[one].out && is(state, one, kind, id)).length : 0);
      return many(game) >= least && many(before) < least ? [{}] : [];
    },
    emptied: (id, { kind }, _, game, before) => (zoneOf(game, id) === "battlefield" && before.cards[id]?.counters[kind] > 0 && !(game.cards[id].counters[kind] > 0) ? [{ ids: [id] }] : []),
    flipped: (id, when, { flipped }) => Array(flipped).fill({}),
    counters(id, when, { counters }, game) {
      const amount = ({ added }) => (when.kind ? added[when.kind] || 0 : sum(Object.values(added))),
        // "When the fourth plan counter is put on it"
        reached = ({ id: one, added }) => !when.to || (game.cards[one].counters[when.kind] >= when.to && game.cards[one].counters[when.kind] - added[when.kind] < when.to),
        found = meant(id, when, game, counters).filter((one) => amount(one) > 0 && reached(one));
      // In the turn of the horde it may be the horde who puts them.
      const doubt = when.yours && game.horde?.on && { unsure: true };
      if (when.once) return found.length ? [{ ids: found.map((one) => one.id), n: sum(found.map(amount)), ...doubt }] : [];
      if (when.each) return found.flatMap((one) => Array(amount(one)).fill({ ids: [one.id], ...doubt }));
      return found.map((one) => ({ ids: [one.id], n: amount(one), ...doubt }));
    },
    landed: (id, when, { landed }, game) =>
      meant(id, when, game, landed)
        .filter(({ from }) => !when.from || (when.from === "elsewhere" ? from !== "hand" : from === when.from))
        .map((one) => ({ ids: [one.id], ...(one.unsure && { unsure: true }) })),
    milled(id, when, { milled }, game) {
      const found = each(meant(id, when, game, milled.ones).map((one) => one.id), when.once);
      return milled.unseen && when.side !== "mine" ? [...found, { ids: [], unsure: true }] : found;
    },
    mana: (id, when, { mana }, game) => meant(id, when, game, mana)
        .filter((one) => !when.made || one.mana.includes(when.made === "chosen" ? game.cards[id]?.chosen?.color : when.made))
        .filter((one) => !when.twin || game.seats.some(({ zones }) => zones.exile.some((other) => game.cards[other].by === id && Game.defOf(game, game.cards[other]).plain === Game.defOf(game, game.cards[one.id]).plain)))
        .map((one) => ({ ids: [one.id], mana: one.mana })),
    cycled: (id, when, { cycled }) => each(cycled.filter((one) => !when.self || one === id)),
    tempted: (id, when, { tempted }, game) => (when.bearer && !creaturesOf(game).length ? [] : Array(tempted).fill({})),
    // A scry puts nothing into the graveyard.
    looked: (id, when, { looked }) => (looked.some(({ graveyard }) => when.how !== "scry" || !graveyard?.length) ? [{ unsure: true }] : []),
    energy: (id, when, { energy }) => (energy > 0 ? [{ n: energy }] : []),
    attached: (id, when, { attached }, game) => onto(id, when, attached, game),
    unattached: (id, when, { unattached }, game, before) => onto(id, when, unattached, before),
    banished: (id, when, { banished }) => each(banished, when.once),
    buried(id, when, { buried, milled }, game) {
      const found = each(
        meant(id, when, game, buried.ones)
          .filter(({ from }) => !when.from || (when.from === "elsewhere" ? from !== "battlefield" : from === when.from))
          .map((one) => one.id),
        when.once,
      );
      // How many cards an opponent of a race lost is known, and not which.
      if (when.side === "theirs")
        return [...found, ...milled.theirs.flatMap(({ who, n }) => Array(when.once || !plain(when) ? 1 : n).fill({ ids: [], who, ...(!plain(when) && { unsure: true }) }))];
      return milled.unseen && !when.self && !when.side ? [...found, { ids: [], unsure: true }] : found;
    },
    proliferated: (id, when, { proliferated }) => Array(proliferated).fill({}),
    rolled: (id, when, { rolled }) => rolled.map((n) => ({ n })),
  };
  // As many times as the others on the table make of it (instead.js).
  const timesOf = (state, id, { what }, events, then) => events.flatMap((one) => Array(1 + Instead.more(state, id, what, one.ids || [], then)).fill(one));
  // The times that a card answers to one of its moments, each with what came with it.
  function eventsOf(id, when, news, game, before) {
    const found = allOf(id, when, news, game, before);
    if (!when.during) return found;
    // Whose turn it was. The ones of an opponent of a race come all with the next one.
    return found.filter(({ turn }) => (when.during === "theirs") === (!!turn || !!game.horde?.on));
  }
  const PLACE_OF = { elsewhere: (to) => to !== "graveyard", exile: (to) => to === "exile" };
  function allOf(id, when, news, game, before) {
    if (EVENTS[when.what]) return EVENTS[when.what](id, when, news, game, before);
    const now = news[when.what];
    if (now) {
      const found = meant(id, when, now.state, now.ones).filter(
        (one) =>
          (!when.from || one.from === when.from) && (!when.step || news.wakes) && (!when.to || PLACE_OF[when.to](one.to)) && (when.tapped == null || now.state.cards[one.id].tapped === when.tapped),
      );
      // One that may be paid for enters before anybody says whether it was.
      const { pay, reveal } = (when.tapped != null && when.self && found.length && Game.faceOf(game, game.cards[id]).enters) || {};
      return each(found.map((one) => one.id), when.once).map((one) => (pay || reveal ? { ...one, unsure: true } : one));
    }
    const host = when.whose === "host" && zoneOf(game, game.cards[id]?.on) === "battlefield" && (seatOf(game, game.cards[id].on) === PERSON ? "you" : "horde");
    if (when.whose === "host") return host === "you" ? (news.step.includes(when.what) ? [{ who: "you" }] : []) : host ? news.their.filter(({ what }) => what === when.what) : [];
    const own = when.whose !== "theirs" && news.step.includes(when.what) ? [{ who: "you" }] : [];
    return when.whose ? [...own, ...news.their.filter(({ what }) => what === when.what)] : own;
  }
  // The moments that are about what was there before the action.
  const LOOKS_BACK = /^(?:dies|leaves|attacks|hits|struck|slain|hurt|sacrificed|dug|unattached)$/;
  /* What came with the moments, for what the card does with "that much" or "that creature". A
   * life that changed keeps its own, which grows while it is still being pressed. */
  function newsOf(events) {
    if (events.length === 1 && events[0].n != null && !events[0].ids) return events[0];
    const ids = events.flatMap((one) => one.ids || []),
      counted = events.some((one) => one.n != null),
      n = counted ? sum(events.map((one) => one.n || 0)) : ids.length;
    return n ? { n, ids } : null;
  }
  const says = (what) => (does) => JSON.stringify(does).includes(what),
    usesThat = says('"that"'),
    usesCame = says('"came"'),
    isTimed = says('"resolved"');
  /* What it does with the card or the player that came with the moment put in its place, or nothing
   * when that is not known from here. A size of a card that is still there is measured when it is
   * done, and of one that left it is what it was. */
  function settled(does, event, { id, game, before, gone, blurred }) {
    const [came] = event.ids || [],
      LOST = {}; // something nobody can tell
    const measured = (value, one) => {
        // Nobody wrote down which number X was.
        const { cost } = value.of === "mv" && event.cast ? Game.faceOf(game, game.cards[one]) : {};
        if (cost?.includes("{X}")) return LOST;
        if (one && zoneOf(game, one) === "battlefield") return { ...value, on: { ids: [one] } };
        if (!one || !(before.cards[one] || game.cards[one]) || (blurred.has(one) && value.of !== "mv")) return LOST;
        return amount(zoneOf(before, one) === "battlefield" ? before : game, { ...value, on: { ids: [one] } }) ?? LOST;
      },
      deep = (value) => {
        if (value === LOST || !value || typeof value !== "object") return value;
        if (Array.isArray(value)) {
          const list = value.map(deep);
          return list.includes(LOST) ? LOST : list;
        }
        if (value.of && value.on?.came) {
          const { spell } = event;
          if (spell) return value.of === "mv" && !spell.cost.includes("{X}") ? spell.cmc * (value.times ?? 1) + (value.plus || 0) : LOST;
          return measured(value, came);
        }
        if (value.of && value.on === "self" && gone && zoneOf(before, id) === "battlefield") return measured(value, id);
        if (ofPlayer(value)) return isOthers ? LOST : deep({ ...value, side: that === "horde" ? "theirs" : "mine" });
        // The ones that attack are known now, also when the attack is only about to be made.
        if (value.all?.attacking && event.sent) return { ids: idsOf(game, value, { id }), joining: value };
        // A token that left is nowhere to be asked for what it was.
        if (value.kin?.on.came && came && !game.cards[came]) return before.cards[came] ? { ...value, kin: { kinds: Aims.kindsOf(before, came) } } : LOST;
        if (value.count?.attacking && event.sent) return amount(game, { ...value, count: deep(value.count) }, { id }) ?? LOST;
        if (/^cards?$/.test(value.came)) return event.ids?.length ? { ids: event.ids } : LOST;
        const entries = Object.entries(value).map(([key, each]) => [key, deep(each)]);
        return entries.some(([, each]) => each === LOST) ? LOST : Object.fromEntries(entries);
      },
      // "That player controls": of an opponent of a race only the numbers are here.
      isOthers = !!event.who && event.who !== "you" && event.who !== "horde",
      ofPlayer = ({ side }) => side?.came === "player",
      // The one that it is said of, or whose the card is that came.
      that = event.who || (came && !event.spell ? ownerOf(before.cards[came] ? before : game, came) : "you");
    const item = (one) => {
      const { on, who, by, colors, list, does: inner, ...rest } = one,
        // Who that player is, or the one that has that card.
        player = on?.came === "player" || who?.came === "player" ? that : who?.came && who.came !== "others" ? (event.spell ? event.who : ownerOf(before.cards[came] ? before : game, came)) : null;
      // What died goes back to a hand from the graveyard, and not from the battlefield.
      if (one.do === "bounce" && on?.came && came && zoneOf(game, came) !== "battlefield") rest.do = "recall";
      if (on && ofPlayer(on) && isOthers) return { do: "none" };
      let more = { ...(on && { on }), ...(who && { who }), ...(colors && { colors }) };
      if (player) {
        const { on: _, who: __, ...others } = more;
        more = others;
        if (player === "horde") more.who = "opponents";
        else if (player !== "you") {
          // Of an opponent of a race only the numbers are here, and of the ghost nothing.
          if (!player.startsWith("foe:") || !COUNTED_ON_THEM.test(one.do) || game.race?.foes[player.slice(4)]?.out) return { do: "none" };
          more.on = { ids: [player] };
        }
      }
      if (colors?.[0] === "came") more.colors = event.mana ? [...new Set(event.mana)] : LOST;
      if (colors?.[0] === "chosen") more.colors = game.cards[id]?.chosen?.color ? [game.cards[id].chosen.color] : LOST;
      // The same of what comes later, and of each one there is to choose from.
      const later = inner && inner.map(item),
        lists = list && list.map((each) => ({ ...each, does: each.does.map(item) }));
      if ([later, ...(lists || []).map(({ does }) => does)].some((all) => all?.includes(LOST))) return LOST;
      if (who?.came === "others") {
        const rest = event.who?.startsWith("foe:") ? alive(game).map((n) => "foe:" + n).filter((each) => each !== event.who) : [];
        if (!rest.length) return { do: "none" };
        delete more.who;
        more.on = { ids: rest };
      }
      const known = deep({ ...rest, ...more, ...(by && (by.came ? { by: rest.do === "pass" ? { ids: [came] } : came } : { by })) });
      return known === LOST ? LOST : { ...known, ...(later && { does: later }), ...(lists && { list: lists }) };
    };
    const found = does.map(item);
    return found.includes(LOST) || found.some(({ do: what }) => !what) ? null : found;
  }
  /* The same for a moment that the person tells of (costs.js): no card came with it, and of
   * whoever it is about only the player is known. */
  const toldBy = (game, id, does, who) => (/"that"|"came":(?!"player")/.test(JSON.stringify(does)) ? null : settled(does, who ? { who } : {}, { id, game, before: game, gone: false, blurred: new Set() }));
  const ownerOf = (game, id) => ((Game.whereIs(game, id)?.zone === "battlefield" ? Game.whereIs(game, id).seat : game.cards[id]?.seat) === HORDE ? "horde" : "you");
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
    total: ["gain", "lose"],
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
    COUNTED_ON_THEM = /^(?:draw|mill|gain|lose|damage|poison|total)$/,
    pointsAt = ({ on, who }) => [on, who].find((each) => typeof each?.target === "string")?.target,
    isAgainst = (each) => FOES.includes(each.do) || each.who === "opponents" || (pointsAt(each) === "opponent" && !each.on?.walkers);
  /* What the horde sacrifices is chosen by chance, as all that it chooses. Not when the rest goes by
   * what was sacrificed, nor when it may decline. */
  const isByChance = (does, i) => !!does[i].on?.choose && !does[i].may && !new RegExp(`"(?:same|made|hang|pick)":${i}\\b`).test(JSON.stringify(does.slice(i + 1)));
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
      // It was about somebody who has nothing here.
      if (what === "none") {
        drops();
        continue;
      }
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
      if ([each.by].flat().some((one) => one?.same >= 0 && !place.has(one.same))) return null;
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
      // Nobody else has a card to show.
      if (!race && !horde && /"others":true/.test(said)) each = alone(each);
      if (isAgainst(each)) {
        if (!race && !horde) {
          drops();
          continue;
        }
        // The horde has no life to lose, no hand and nothing to choose: only damage and milling
        // take cards from it. What the person gets besides still comes.
        if (horde && !/^(?:burn|damage|mill)$/.test(what)) {
          if (what === "create" || (what === "sacrifice" && !isByChance(does, i))) return null;
          if (what !== "sacrifice") {
            drops();
            continue;
          }
        }
        if (race && !alive(game).length) return [];
        if (race && !FOES.includes(what) && !COUNTED_ON_THEM.test(what)) {
          drops();
          continue;
        }
      }
      if (horde && each.who === "each" && (what === "create" || (what === "sacrifice" && !isByChance(does, i)))) return null;
      if (/^(?:burn|damage)$/.test(what) && !each.by && ["lifelink", "infect", "wither"].some((word) => words.has(word))) return null;
      place.set(i, kept.length);
      kept.push([each, i]);
    }
    const some = kept.map(([each]) => each);
    // Of what was left out there may only be the pointing, or what is said and not done.
    if (missed && some.every((each) => /^(?:point|name|hand|pay|roll|ask)$/.test(each.do))) return [];
    return some.length === does.length ? some : kept.map(([each, i], now) => moved(each, (at) => (at < 0 ? at : at > i || (at === i && each.does) ? now + at - i : place.get(at))));
  }
  const alone = (value) => (Array.isArray(value) ? value.map(alone) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).flatMap(([key, each]) => (each?.others ? [] : [[key, alone(each)]]))) : value);
  // As often as the person wants has an end as well, for what nobody is asked about.
  const MOST_TIMES = 999;
  // The keys that hold the place of another thing of the list (effects.js).
  const PLACED = ["same", "hang", "made", "pick", "apart", "since"];
  // The same thing with what it points back to in another place of the list.
  function moved(value, to) {
    if (Array.isArray(value)) return value.map((each) => moved(each, to));
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, PLACED.includes(key) && typeof each === "number" ? to(each) : moved(each, to)]));
  }

  // Of each choice only what there is to do here. One with nothing left is for the person.
  function modesFor(game, id, { list, wider, ...rest }, news, settle) {
    // "If you control a commander, you may choose both instead."
    if (wider) {
      const { if: asked, ...more } = wider;
      if (Conditions.unsure(game, asked, id)) return null;
      if (Conditions.holds(game, id, asked)) rest = { ...rest, ...more };
    }
    const kept = list.map(({ does, may, early, ...mode }) => {
      const known = does && settle(does),
        part = known && partOf(game, id, known, news);
      // With what there is to remember of it, once it is chosen.
      return { ...mode, does: part?.length ? part : null, ...(may && { may }), ...(rest.fresh && { pick: pickOf(game, rest, mode) }) };
    });
    return kept.some(({ does }) => does) ? { ...rest, list: kept } : null;
  }
  /* "Choose one that hasn't been chosen this turn": the card remembers each that was among the
   * abilities that it used (game.js). The turn of the horde is another one. */
  const pickOf = (game, { fresh }, { says, pick }) => {
      if (!fresh || pick) return pick;
      const brief = fresh === "turn";
      return { do: "use", what: "• " + says + (brief && game.horde?.on ? " (horde)" : ""), ...(brief && { brief }) };
    },
    isPicked = (game, id, modes, mode) => !!modes.fresh && pickOf(game, modes, mode).what in (game.cards[id]?.used || {}),
    picksOf = (game, modes, places) => places.map((i) => pickOf(game, modes, modes.list[i])).filter(Boolean);
  /* The offer of what was chosen from its `modes`, by their places in the list: one after the other,
   * as they are written. */
  function picked(offer, places) {
    const { modes, ...rest } = offer,
      does = offer.gone ? [] : places.map((i) => modes.list[i].pick).filter(Boolean),
      chosen = [...places].sort((a, b) => a - b).map((i) => modes.list[i]);
    for (const mode of chosen) {
      const from = does.length;
      does.push(...(mode.does || []).map((each) => moved(each, (at) => at + from)));
    }
    const one = { ...rest, does, ...(chosen.some(({ may }) => may) && { may: true }) };
    WORDS.set(one, WORDS.get(offer));
    return one;
  }

  // Alone at the table, what is only about an opponent asks for nothing.
  const concerns = (game, says) => !!(game.race || game.horde || game.ghost) || !/\b(?:opponents?|defending player)\b/.test(says);

  // The words of the card that an offer comes from.
  const WORDS = new WeakMap(),
    saysOf = (offer) => WORDS.get(offer);

  /* ---- Following a game ---- */

  /* With `modes`, what has choices is offered with them ({ does: [], modes }), and `picked` makes the
   * offer of what was chosen. With `unsure`, what hangs from something that only the person knows, as
   * whether it was kicked, is offered as well ({ may, unsure }). Without them it is left by hand. */
  function watch({ modes: chooses = false, unsure: asks = false } = {}) {
    let run = null, // a life changed point by point, which is one thing that happened
      hand = [], // what the last action left for the person
      seen = [], // the steps of the turn that already came: [name, turn, record.at]
      begun = null; // the turn that was going on already when this began to look
    let declared = null; // the attack that was told of before it was made: { ids, at }
    const pressed = new Map(); // a life that changed -> [record.at, how much] of each press
    // One more press of the life of somebody, that was `from` and is `to`. Only the first is told.
    function press(who, from, to, at) {
      if (run?.who !== who) run = { who, from, gained: null, lost: null };
      const by = to - run.from,
        found = { gained: [], lost: [] };
      for (const [way, n] of [["gained", by], ["lost", -by]]) {
        if (n <= 0) continue;
        if (!run[way]) {
          run[way] = { n, ...(who !== "you" && { who }) };
          found[way] = [run[way]];
          pressed.set(run[way], []);
        }
        run[way].n = n;
        pressed.get(run[way]).push([at, n]);
      }
      return found;
    }
    // What the life gained and lost, each time it happened, and what the others lost.
    function lifeOf(before, game, told, action, at) {
      if (action.type === "life" && !action.then && !action.seat) return press("you", before.seats[PERSON].life, game.seats[PERSON].life, at);
      const [one] = told;
      if (action.type === "hit" && !action.then && one?.foe != null)
        return { theirLoss: press("foe:" + one.foe, before.race.foes[one.foe]?.life, game.race.foes[one.foe]?.life, at).lost };
      run = null;
      const own = told.filter((line) => !line.seat);
      return {
        gained: own.filter(({ what, from, to }) => what === "life" && to > from).map(({ from, to }) => ({ n: to - from })),
        lost: own.flatMap(({ what, from, to, by }) =>
          what === "life" && to < from ? [{ n: from - to }] : what === "damage" && by > 0 ? [{ n: by }] : [],
        ),
        theirLoss: told.flatMap(({ what, foe, life }) => ((what === "hit" || what === "attack") && foe != null && life > 0 ? [{ who: "foe:" + foe, n: life }] : [])),
      };
    }
    function stepsOf(before, game, told, at) {
      const step = [],
        their = [],
        said = (what) => told.some((line) => line.what === what);
      // The card of the turn may wait for what comes in the upkeep (`hold` in game.js).
      if (game.turn > before.turn) step.push("upkeep", ...(game.holding ? [] : ["draw", "main"]));
      else if (before.holding && !game.holding) step.push("draw", "main");
      // A combat may come right after another one.
      else if ((game.phase !== before.phase || again(game) > again(before)) && !game.horde?.on && ["combat", "second", "end"].includes(game.phase)) step.push(game.phase);
      // The turn of the horde goes on at the table, and its end step is over when it is heard of.
      if (said("wake")) their.push({ what: "upkeep", who: "horde" }, { what: "draw", who: "horde" }, { what: "main", who: "horde" });
      if (said("attack") && game.horde?.on) their.push({ what: "combat", who: "horde" });
      if (said("sleep")) their.push({ what: "end", who: "horde", state: before });
      // The turns of the others are between two of the person, and come with the second of them.
      const then = { ...before, past: null, away: true };
      if (game.turn > before.turn && before.turn && !told.some(({ extra }) => extra))
        for (const who of rivalsOf(before)) for (const what of ["upkeep", "draw", "main", "combat", "end"]) their.push({ what, who, turn: who, state: then });
      return {
        // What comes with a combat more than the one of every turn is heard again.
        step: step.filter((each) => first(each + (/^(?:combat|second)$/.test(each) ? again(game) || "" : ""), game, at)),
        their: their.filter(({ what, who }) => first(`their ${what} ${who}`, game, at)),
      };
    }
    // How many combats there were in this turn besides the first one.
    const again = (game) => game.past?.again || 0;
    function first(step, game, at) {
      if (seen.some(([name, turn]) => name === step && turn === game.turn)) return false;
      seen.push([step, game.turn, at]);
      return true;
    }
    /* Which time of the turn an ability answers now, for one that does something else the second time.
     * Nothing when this began to look after things had happened in the turn. */
    function timeOf(who, game, at) {
      const name = "time " + who;
      seen.push([name, game.turn, at]);
      return begun === game.turn ? null : seen.filter(([one, turn]) => one === name && turn === game.turn).length;
    }
    /* Where the cards that may answer are: on the battlefield, as they are and, for what looks back, as
     * they were; the ones that are heard from the graveyard or the command zone, when they were there
     * already; and one that was cast, cycled or put into the graveyard, that hears of itself. */
    function heard(before, game, news) {
      const mine = fieldOf(game, PERSON),
        old = fieldOf(before, PERSON),
        found = [];
      for (const id of [...mine, ...old.filter((id) => !mine.includes(id))])
        for (const back of [false, true]) {
          const state = back ? before : game;
          if (!(back ? old : mine).includes(id) || !speaks(state, id)) continue;
          found.push({
            id,
            state,
            gone: !mine.includes(id),
            zone: "battlefield",
            // What came with it is seen by a card that just entered, the counters that it came with
            // and that it was cast. Nothing else is.
            hears: ({ what, self }) => LOOKS_BACK.test(what) === back && (back || what === "enters" || (self && (what === "counters" || what === "cast")) || old.includes(id)),
          });
        }
      for (const zone of ["graveyard", "command"]) {
        const were = before.seats[PERSON].zones[zone];
        for (const id of were) if (game.cards[id]) found.push({ id, state: before.cards[id] ? before : game, gone: true, zone, hears: ({ self }) => !self });
      }
      const own = [
        ...news.cast.added.filter(({ id }) => !mine.includes(id)).map(({ id }) => [id, "cast"]),
        ...news.cycled.map((id) => [id, "cycled"]),
        ...news.buried.ones.filter(({ seat }) => seat === PERSON).map(({ id }) => [id, "buried"]),
      ];
      for (const [id, moment] of own) if (game.cards[id]) found.push({ id, state: game, gone: true, zone: "battlefield", hears: ({ what, self }) => self && what === moment });
      return found;
    }
    // Whether what it asks for is so when it came: true, false, or null when nobody knows from here.
    function met(asked, id, event, { game, before, gone, back, blurred }) {
      if (!asked) return true;
      if (asked.both) {
        const all = asked.both.map((each) => met(each, id, event, { game, before, gone, back, blurred }));
        return all.includes(false) ? false : all.includes(null) ? null : true;
      }
      if (asked.either) {
        const all = asked.either.map((each) => met(each, id, event, { game, before, gone, back, blurred }));
        return all.includes(true) ? true : all.includes(null) ? null : false;
      }
      if (asked.sent) return event.power >= asked.sent;
      // The attack is told with its damage done, and before it nobody was hit yet.
      const early = back && event.sent && asked.turn !== "attacked" && asked.self !== "attacking" && !asked.led,
        then = event.state || (asked.it || asked.came ? (back ? before : game) : gone || early ? before : game),
        ids = event.ids || [];
      if (event.spell && asked.it) return null;
      if (back && asked.it && ids.some((one) => blurred.has(one))) return null;
      if (gone && blurred.has(id) && (asked.of || asked.counters !== undefined || asked.is)) return null;
      if (Conditions.holds(then, id, asked, ids)) return Conditions.trusted(then, asked, id, ids) ? true : null;
      return Conditions.unsure(then, asked, id, ids) ? null : false;
    }
    function find(before, game, told, news, at, attack = "") {
      const bent = bentIn(before, game),
        offers = [],
        // Whether the card of the turn came with the turn itself, before anything of the upkeep.
        drawnBy = game.options.draw && !game.holding;
      hand = [];
      for (const { id, state, gone, zone, hears } of heard(before, game, news)) {
        const card = state.cards[id],
          face = Game.faceOf(state, card),
          // What others on the table give to it is as its own (boosts.js).
          given = zone === "battlefield" ? Boosts.granted(state, id) : { answers: [], says: [], hand: [] },
          worded = (answers = [], texts = []) => answers.map((one, i) => ({ ...one, says: texts[i] }));
        [...worded(face.answers, face.says), ...(face.hand || []), ...worded(given.answers, given.says), ...given.hand].forEach(({ when, does, may, turn, once: lone, if: asked, zone: from = "battlefield", modes, unless, ...more }, i) => {
          // What is said in the command zone is also said on the battlefield.
          if (from !== zone && !(from === "command" && zone === "battlefield")) return;
          const { says } = more,
            self = when.some(({ what, self }) => self && (what === "cast" || what === "cycled" || what === "buried")),
            all = when
              .filter(hears)
              .filter(({ soon }) => (attack === "coming" ? soon : attack !== "told" || !soon))
              .filter(({ what }) => !(what === "dies" && bent.has("dies")))
              .flatMap((each) => timesOf(state, id, each, eventsOf(id, each, news, game, before), LOOKS_BACK.test(each.what) ? before : game).map((event) => ({ ...event, own: event, back: LOOKS_BACK.test(each.what), sent: each.what === "attacks", cast: each.what === "cast", late: event.late || (!!each.soon && (each.what === "upkeep" ? !modes && drawnBy && event.who !== "horde" : !attack)), past: !!each.soon && each.what === "upkeep" && drawnBy && event.who !== "horde" })));
          if (!all.length || all.length > MOST) return;
          const judged = all.map((event) => [event, event.unsure ? null : met(asked, id, event, { game, before, gone: gone && !self, back: event.back, blurred: news.blurred })]).filter(([, is]) => is !== false);
          if (!judged.length) return;
          const one = { id, def: card.copy || card.def, side: card.side },
            leave = () => void hand.push({ ...one, says, ...(gone && { gone }) }),
            // The turn of each of the others is another one.
            // "Do this only once each turn" counts from when the person says yes (game.past.once).
            only = lone && [id, i, !!game.horde?.on].join(),
            once = (event) => !turn || first([id, i, event.turn ?? !!game.horde?.on].join(), game, at);
          // All of them were chosen already.
          if (modes?.list.every((mode) => isPicked(state, id, modes, mode))) return;
          // Nobody here to do it to.
          if (!does && !concerns(game, says)) return;
          if (only && game.past?.once?.includes(only)) return;
          const settle = (event) => (list) => settled(list, event, { id, game, before, gone, blurred: news.blurred }),
            // Each time apart when what it does is with what came then.
            apart = does && usesCame(modes ? modes.list : does),
            // What only the person knows is asked of each one by itself.
            groupsOf = (some, doubt) => (apart || doubt ? some.map((event) => [event]) : some.length ? [some] : []).map((events) => ({ events, doubt })),
            [sure, maybe] = [true, null].map((how) => judged.filter(([event, is]) => is === how && !event.late).map(([event]) => event));
          let left = (maybe.length > 0 && !asks) || !does || judged.some(([event]) => event.late);
          if (does)
            for (const { events, doubt } of [...groupsOf(sure, false), ...(asks ? groupsOf(maybe, true) : [])]) {
              const that = newsOf(events.map(({ own }) => own)),
                list = !modes && settle(events[0])(does),
                part = modes ? [] : list && partOf(state, id, list, that),
                // Of several things to choose from, only the ones that touch the library had to come before.
                open = modes && events[0].past ? { ...modes, list: modes.list.map((mode) => (mode.early ? { ...mode, does: null } : mode)) } : modes,
                choice = modes && chooses && modesFor(state, id, open, that, settle(events[0]));
              // Nor is there anything to ask about +0/+0.
              if (!modes && part?.every((each) => each.do === "pump" && [each.power, each.toughness].every((n) => amount(state, n, { id }) === 0))) continue;
              if (gone && zone === "battlefield" && !self && part?.some((each) => each.do === "count" && each.on === "self")) continue;
              const things = choice ? choice.list.flatMap(({ does }) => does || []) : part;
              if ((modes && !choice) || !part || bent.has("all") || things.some((each) => bentBy(each, bent))) {
                left = true;
                continue;
              }
              const now = turn ? events.filter(once) : only ? events.slice(0, 1) : events;
              if (!now.length) continue;
              // With numbers of their own that it asks for, each time is apart.
              const times = isTimed(things),
                each = now.length > 1 && (times || (usesThat(things) && now.some((event) => event.n != null)));
              for (const group of each ? now.map((event) => [event]) : [now]) {
                const came = newsOf(group.map(({ own }) => own)),
                  had = /"by"/.test(JSON.stringify(things)) && hadOf(before, game, [...(gone ? [id] : []), ...(came?.ids || [])]),
                  offer = {
                    ...one,
                    n: group.length,
                    does: part,
                    ...(times && { time: timeOf([id, i, !!game.horde?.on].join(), game, at) }),
                    ...((may || doubt) && { may: true }),
                    ...(doubt && { unsure: true }),
                    ...(gone && { gone }),
                    ...(attack === "coming" && { coming: true }),
                    ...(came && { news: came }),
                    ...(had && { had }),
                    ...(only && { once: only }),
                    ...(choice && { modes: choice }),
                    ...(unless && { unless }),
                  };
                offers.push(offer);
                WORDS.set(offer, says);
              }
            }
          if (left && once(judged[0][0])) leave();
        });
      }
      return [...offers, ...waited(before, game, news, at)];
    }
    /* What an effect left for later (`later` in effects.js), when its moment came: a step of the
     * turn, the card that said it leaving, or the ones it was about dying. */
    function waited(before, game, news, at) {
      const left = news.leaves.ones.map(({ id }) => id),
        lost = left.filter((id) => ["graveyard", "exile"].includes(zoneOf(game, id))),
        gone = { lost, left, dies: news.dies.ones.map(({ id }) => id) },
        came = {
          end: news.step.includes("end") || news.their.includes("end"),
          myEnd: news.step.includes("end"),
          upkeep: news.step.includes("upkeep"),
          anyUpkeep: news.step.includes("upkeep") || news.their.includes("upkeep"),
          combat: news.step.includes("combat"),
          combatEnd: news.step.includes("second") || news.step.includes("end") || (news.step.includes("combat") && again(game) > 0) || news.their.includes("end"),
        };
      return (game.later || []).flatMap(({ key, at: moment, of = [], id, says, turn, ...one }) => {
        const is = moment === "leaves" ? left.includes(id) : gone[moment] ? of.some((each) => gone[moment].includes(each)) : came[moment];
        // What was put away in this very action is not over yet.
        if (!is || !(before.later || []).some((each) => each.key === key) || !first("later " + key, game, at)) return [];
        const part = partOf(game, id, one.does, one.news);
        if (!part?.length) return [];
        const offer = { ...one, id, n: 1, does: part, gone: true, later: key, ...(moment === "leaves" && { back: true }) };
        WORDS.set(offer, says);
        return [offer];
      });
    }
    const playing = (game) => game.step === "play";
    return {
      // After an action: what may be offered now. `at` is where the record is.
      acted(before, game, told, action, at = 0) {
        begun ??= Object.keys(before.past || {}).length ? before.turn : -1;
        const again = [action, ...(action.then || [])].some(({ type }) => ["restart", "swap", "mulligan"].includes(type));
        if (again || !playing(before) || !playing(game)) {
          run = null;
          hand = [];
          if (again) seen = [];
          return [];
        }
        const came = { ...lifeOf(before, game, told, action, at), ...stepsOf(before, game, told, at) },
          news = happened(before, game, told, action, came);
        // What had to come before the damage of this attack was told already.
        const own = news.attacks.filter(({ theirs }) => !theirs);
        const known = own.length > 0 && !!declared && sorted(own.flatMap(({ ones }) => ones.map(({ id }) => id))) === declared.ids;
        if (own.length || game.turn !== before.turn) declared = null;
        return find(before, game, told, news, at, known ? "told" : "");
      },
      /* An attack that is about to be made, while there is time for what has to come before the damage:
       * `sent` has the attackers for each opponent of a race, as the action "attack", or for "horde".
       * The action that makes it, with the same attackers, tells of the rest. */
      attacking(sent, game, at = 0) {
        hand = [];
        if (!playing(game)) return [];
        const told = Object.entries(sent).map(([foe, ids]) => (foe === "horde" ? { what: "hit", ids } : { what: "attack", foe: Number(foe), ids })),
          ids = told.flatMap((line) => line.ids),
          then = { ...game, past: { ...game.past, attacked: [...new Set([...(game.past?.attacked || []), ...ids])] } };
        declared = { ids: sorted(ids), at };
        // The ones that bring others to the attack go first, so that what is for all of them
        // reaches those too.
        const brings = ({ does }) => does.some((each) => each.attacking && each.do !== "hand"),
          found = find(game, then, told, happened(game, then, told, null, {}), at, "coming");
        return [...found.filter(brings), ...found.filter((offer) => !brings(offer))];
      },
      // A step of the turn that comes with no action, as the combat while the attack is chosen.
      came(step, game, at = 0) {
        hand = [];
        if (!playing(game) || !first(step + (again(game) || ""), game, at)) return [];
        return find(game, game, [], happened(game, game, [], null, { step: [step] }), at);
      },
      byHand: () => hand,
      // The game went back, or on again, to another point of its record.
      went(at) {
        run = null;
        if (declared?.at > at) declared = null;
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
        that = usesThat(offer.does) || usesThat(offer.modes || []),
        key = JSON.stringify([offer.def, offer.side, offer.may, offer.does, offer.modes, offer.unless, about, that && offer.news, offer.had, offer.later]);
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
  const ctxOf = ({ id, x, news, chosen, had, met }) => ({ id, x, news, had, chosen: { ...chosen }, about: {}, was: new Map(), did: {}, sums: {}, over: {}, done: {}, met: { ...met } });
  const ANYWHERE = /^(?:raise|recall|exileIt|send|point|reveal|tuck|counter|copy|clone|again|allow|cast)$/,
    zoneOf = (game, id) => (game.cards[id] ? Game.whereIs(game, id)?.zone : null);
  // The cards it is about, where that is told by the table or was chosen.
  function onOf(game, offer, each, ctx = ctxOf(offer), i = offer.does?.indexOf(each)) {
    const { do: what, on, to } = each,
      zone = zoneOf(game, offer.id);
    if (what === "bolster") return [weakest(game)].filter(Boolean);
    if (what === "amass") return armiesOf(game);
    if (to && !on && what === "send") return zone === (offer.gone ? "graveyard" : "battlefield") || (offer.gone && zone === "exile" && typeof to === "number") ? [offer.id] : [];
    if (what === "explore" && !on) return zone === "battlefield" ? [offer.id] : [];
    if (on?.side?.target) ctx = { ...ctx, sided: ctx.chosen[i] };
    return idsOf(game, on, ctx, i).filter((id) => {
      if (isPlayer(id)) return true;
      const at = zoneOf(game, id);
      // By then it may have gone somewhere else.
      if (what === "raise" && offer.back) return at === "exile";
      if (what === "raise" && offer.later) return at === "exile" || at === "graveyard";
      if (what === "raise") return at && at !== "battlefield";
      if (what === "recall") return at === "graveyard" || at === "exile" || (at === "library" && (on.same != null || !!on.among || !!on.ids));
      // "Exile it with three time counters on it", and what a suspended card takes from itself.
      if (what === "count" && at === "exile") return on.same != null ? offer.does?.[on.same]?.do === "exileIt" : on === "self" && !!offer.gone && each.kind === "time";
      return at && (at === "battlefield" || ANYWHERE.test(what) || what === "discard" || (at === "stack" && what === "bounce"));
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
    if (asked.resolved) return offer.time ? asked.resolved.includes(offer.time) : "unsure";
    if (asked.much != null) {
      const n = amount(game, asked.much, ctx);
      return n == null ? "unsure" : n >= (asked.least ?? -Infinity) && n <= (asked.most ?? Infinity);
    }
    if (asked.rolled) {
      const sum = ctx.sums[asked.on.same],
        [least, most = Infinity] = Array.isArray(asked.rolled) ? asked.rolled : [asked.rolled, asked.rolled];
      return sum >= least && sum <= most;
    }
    if (!asked.fits) return Conditions.unsure(game, asked) ? "unsure" : Conditions.holds(game, offer.id, asked);
    const ids = asked.on === "self" ? [offer.id] : asked.on === "host" ? [game.cards[offer.id]?.on].filter((id) => id != null) : idsOf(game, asked.on, ctx),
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
      // One that comes to the table first is there for the rest: "It gains haste."
      const comes = on === "self" && kept.some((at) => offer.does[at].do === "raise" && offer.does[at].on === "self");
      if ((on === "host" || on === "self" || ((what === "explore" || what === "send") && !on)) && !ids.length && !comes) {
        // It is not where it was. What does not ask for that still comes.
        if (first && !each.may && !each.if) return [];
        continue;
      }
      if (must || (first && isOwn)) {
        const from = on?.choose ? choices(game, each, ctx).length : (what === "discard" && isOwn && !on) || what === "put" ? handOf(game).length : null;
        // "Any number" of them is as many as it takes (`total`), and none is not a price.
        if (must && on?.upTo && from === 0) return [];
        if (must && from != null && !on?.upTo && from < (what === "discard" || what === "put" ? (amount(game, each.n, ctx) ?? 1) : on.n)) return [];
        if (must && what === "lose" && game.seats[PERSON].life < (amount(game, each.n, ctx) ?? 0)) return [];
        if (from === 0) continue;
      }
      if (first && (amount(game, each.n, ctx) === 0 || (on?.all && !on.all.sentBy && !ids.length))) continue;
      if (what === "tap" || what === "untap") {
        // "Those creatures don't untap": they still matter to what comes after it.
        const isMeant = ids.length && offer.does.slice(i + 1).some((each) => each.do === "freeze" && each.on?.same === i);
        if ((typeof on === "string" || on.all) && !isMeant && !ids.some((id) => game.cards[id].tapped === (what === "untap"))) continue;
      } else if (what === "helper") {
        const own = ownOf(game, HELPERS[each.which]);
        if (own && (each.which !== "ring" || game.cards[own].counters[COUNTED] >= LAST)) continue;
      } else if (what === "proliferate" && first && !growing(game)) continue;
      else if ((what === "double" || what === "clear") && first && !ids.some((id) => (each.kind ? game.cards[id].counters[each.kind] > 0 : Object.keys(game.cards[id].counters).length))) {
        if (!on?.target) continue;
      }
      kept.push(i);
    }
    // A question that leads to nothing is not asked.
    return kept.every((i) => offer.does[i].do === "ask") ? [] : kept;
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
    if (on?.random) return each.may ? { i, ask: "may", says: each.says, ids: [] } : null;
    if (on?.choose || (what === "discard" && each.how === "choose" && !on)) {
      const ids = on ? choices(game, each, ctx) : handOf(game),
        n = amount(game, on ? on.n : each.n, ctx) ?? 1,
        upTo = !!(on?.upTo || each.upTo);
      if (!ids.length || n < 1 || (yes && !upTo && ids.length < n)) return null;
      return ids.length <= n && !upTo && !yes ? null : { i, n: Math.min(n, ids.length), upTo, ids: [...ids], kind: on?.choose || {}, ...(on?.total && { total: on.total }), ...yes };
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
      return { i, ask: "may", says: each.says, ids: cards, ...(each.mana && { mana: each.mana.replace(/\{X\}/g, `{${ctx.x ?? "X"}}`) }) };
    }
    if (what === "either") return { i, ask: "mode", n: 1, upTo: false, ids: each.list.map((_, at) => at), options: each.list.map(({ says }) => says), ways: each.list.map(({ does }) => does) };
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
   *   { x: true, says }                       how much X is, which goes in `offer.x`. `says` are the
   *                                           words of what nobody can count from here
   *   { i, n, upTo, ids, kind }               cards, players or colors of mana (`kind: "mana"`)
   *   { ..., may: true }                      the same of something optional: an empty list is a no,
   *                                           and any other has `n`, or up to it with `upTo`
   *   { i, ask: "may", says, ids, mana }      yes, ["yes"], or no, []. `says` are the words of the
   *                                           card, `ids` the cards it is about, which may be one
   *                                           that was just looked at, and `mana` what is paid
   *   { i, ask: "mode", ids, options, ways }  one of a few things: [0] for the first of `options`,
   *                                           and `ways` what each one does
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
      text = offer.x == null && JSON.stringify(kept.map((i) => offer.does[i])),
      // The words of what it is, when it is not what was paid.
      [, says] = (text && /"x":true,"says":("(?:[^"\\]|\\.)*")/.exec(text)) || [],
      found = text && /"x":true/.test(text) ? [{ x: true, ...(says && { says: JSON.parse(says) }) }] : [];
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
  // The token as its text tells it, where what is said inside other words has a single quote, with the picture of `part`, what the card says it makes.
  function written(token, part) {
    const type = token.types
      ? `Token ${token.legendary ? "Legendary " : ""}${token.types.join(" ")}${token.kinds.length ? " — " + token.kinds.join(" ") : ""}`
      : part?.type_line || `Token Artifact — ${token.name}`;
    const card = {
      id: part?.id || "text-" + JSON.stringify(token),
      name: token.name,
      layout: "token",
      type_line: type,
      power: token.power,
      toughness: token.toughness,
      color_identity: token.colors || [],
      oracle_text: token.text?.replace(/(^|\s)'|([.!])'/g, '$1$2"') || "",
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
    if (!token.types && !KNOWN.includes(token.name) && !(part && !/\bCreature\b/.test(part.type_line))) return null;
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
    return { type: "hit", foe, ...(what === "draw" || what === "mill" ? { mill: n, ...(what === "draw" && { drew: n }) } : { life: what === "gain" ? -n : n }) };
  }
  /* Damage to a card. One creature it kills goes to the graveyard, and of the others nothing is
   * written: who plays has the damage of a turn in mind, as with real cards. */
  function strike(game, ids, whole, from, final, spent = {}) {
    return struck(game, ids, [[from, whole]], final, spent);
  }
  // The same of several that deal it at once: `hits` has who and how much of each of them.
  function struck(game, ids, hits, final, spent = {}) {
    const dead = [],
      kept = [],
      acts = [],
      count = (id, kind, n) => acts.push({ type: "count", ids: [id], kind, by: -Math.min(n, game.cards[id].counters[kind] || 0) });
    for (const id of ids) {
      const card = game.cards[id],
        words = Aims.wordsOf(game, id),
        { type } = Game.faceOf(game, card),
        lots = hits.flatMap(([from, whole]) => {
          if (Aims.isFrom(game, words, from, "protection") || Game.prevented(game, from, id)) return [];
          const n = Game.through(game, from, id, Instead.much(game, "damage", whole, { from, to: id }), spent);
          return !n && whole ? [] : [[from, n]];
        }),
        n = sum(lots.map(([, n]) => n)),
        deadly = lots.some(([from, n]) => n > 0 && game.cards[from] && Keywords.on(game, from, Game).has("deathtouch"));
      if (!lots.length) continue;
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
      if (deadly || (toughness != null && n >= toughness)) (card.regen && !final ? kept : dead).push(id);
    }
    return [...acts, ...saves(kept), ...bury(dead)];
  }
  // What is over after what was enough for a card: its toughness, or the counters it lives by.
  function excess(game, id, n, from) {
    const card = game.cards[id],
      deadly = game.cards[from] && Keywords.on(game, from, Game).has("deathtouch"),
      { type } = Game.faceOf(game, card),
      enough = [
        ...(Game.isCreature(game, card) ? [deadly ? 1 : Aims.sizeOf(game, id, "toughness") ?? n] : []),
        ...(!card.down && Cards.has(type, "Planeswalker") ? [card.counters.loyalty || 0] : []),
        ...(!card.down && Cards.has(type, "Battle") ? [card.counters.defense || 0] : []),
      ];
    return Aims.isFrom(game, Aims.wordsOf(game, id), from, "protection") || card.counters.shield || !enough.length ? 0 : Math.max(0, n - Math.min(...enough));
  }
  const bury = (ids) => (ids.length ? [{ type: "move", ids, zone: "graveyard" }] : []),
    // One that regenerates is tapped instead.
    saves = (ids) => (ids.length ? [{ type: "regenerate", ids, used: true }] : []);
  // A shield counter goes instead of the card that has it. With `final` nothing regenerates.
  function destroy(game, ids, final) {
    const soft = ids.filter((id) => !Aims.wordsOf(game, id).has("indestructible")),
      safe = soft.filter((id) => game.cards[id].counters.shield),
      kept = soft.filter((id) => !final && game.cards[id].regen && !safe.includes(id));
    return [...(safe.length ? [{ type: "count", ids: safe, kind: "shield", by: -1 }] : []), ...saves(kept), ...bury(soft.filter((id) => !safe.includes(id) && !kept.includes(id)))];
  }
  // The cards that were chosen, or all there are when there was nothing to choose.
  const takenOf = (game, each, i, ctx, n) => (ctx.chosen[i] || (each.on ? (each.on.random ? Random.shuffle(choices(game, each, ctx), Random.seed())[0] : choices(game, each, ctx)) : handOf(game))).slice(0, n);

  // The points of something that is divided, as [who, how many] of each.
  const shares = (list) => [...new Set(list)].map((id) => [id, list.filter((each) => each === id).length]);
  /* The ordinary actions of one thing it does, as if the person did them, in the game as it is by
   * then, and the cards it was about. `n` is how many, already counted, and `kindOf` gives the
   * kind of card of what comes to the table. Nothing comes back for what cannot be told. */
  /* What becomes a copy of a card, which may be gone by then: it is copied as it last was, unless
   * the words are of the card itself. Nothing when the table does not know what it was. */
  function cloned(game, offer, { on, onto, as, own, named, card, turn, seen }, ctx, [of]) {
    const done = (acts, about) => ({ acts, about });
    // Nobody was pointed at, or the one of before is not there.
    if (of == null) return on.upTo || (on.ids || (on.same != null && (ctx.about[on.same] || [])))?.length === 0 ? done([], []) : null;
    const isHere = zoneOf(game, of) === "battlefield",
      past = !isHere && !card && !on.zone ? seen || ctx.was.get(of)?.cards[of] : null,
      from = past || (isHere || card || on.zone ? game.cards[of] : null),
      ids = idsOf(game, onto, ctx).filter((id) => id !== of && zoneOf(game, id) === "battlefield");
    if (!from || from.down || ids.some((id) => game.cards[id].down)) return null;
    if (!ids.length) return done([], []);
    const base = Game.defOf(game, from),
      self = game.cards[offer.id],
      ability = own && ownAbility(game, offer);
    if ((own && !ability) || (named && !self)) return null;
    const changes = as && (as.nonlegendary || as.types || as.power || as.colors),
      def = changes || own || named ? Cards.varied(base, from.side, as, { own: ability, ...(named && { name: Cards.faceOf(game.defs[self.def]).name }) }) : past ? base : null,
      brief = turn && { brief: true };
    return done([{ type: "copy", ids, of, ...(def && { def, side: from.side }), ...brief }, ...(as?.words || []).map((word) => ({ type: "gain", ids, word, ...brief }))], ids);
  }
  // The ability that an offer is of, as its face has it, for a copy that keeps it.
  function ownAbility(game, { def, side, says }) {
    const face = Cards.faceOf(game.defs[def], side),
      press = face.presses?.find((each) => each.says === says),
      hand = face.hand?.find((each) => each.says === says),
      at = face.says?.indexOf(says) ?? -1;
    return press ? { press } : at >= 0 ? { answer: face.answers[at], says } : hand ? { hand } : null;
  }
  function actionsOf(game, offer, each, i, ctx, n, kindOf) {
    const { do: what, on, kind, which, tapped, how } = each,
      ids = on?.choose ? takenOf(game, each, i, ctx, amount(game, on.n, ctx)) : onOf(game, offer, each, ctx, i),
      count = (kind, ids, by = n) => (ids.length ? [{ type: "count", ids, kind, by }] : []),
      some = (action) => (ids.length ? [{ ...action, ids }] : []),
      players = () => playersOf(game, each, i, ctx),
      // The ones that come attacking say who brought them, for the attack that waits for them.
      joins = each.attacking && offer.coming && { attacking: offer.id },
      joining = (act) => (joins && act.type === "move" && act.zone === "battlefield" ? { ...act, ...joins } : act),
      done = (acts, about = ids) => ({ acts: acts.filter(Boolean).map(joining), about }),
      // What others on the table make of that number (instead.js).
      much = (what, to, many = n) => Instead.much(game, what, many, { from: offer.id, to });
    if (/^(?:draw|mill|gain|lose|poison)$/.test(what)) {
      const all = players(),
        lots = all.map((player) => (each.n?.theirs ? (amount(game, each.n, { ...ctx, player }) ?? 0) : n));
      ctx.sums[i] = sum(lots);
      return done(all.map((player, at) => (lots[at] ? toPlayer(player, what, much(what, player, lots[at])) : null)), all);
    }
    // What this card exiled may have been sent away by hand, and then only who plays knows it.
    if ((on?.linked || (on?.choose || on?.all)?.sentBy) && !ids.length) return null;
    // Each of several deals as much as its own power, all of it at once.
    if (what === "damage" && each.gang) {
      const from = [...new Set([each.by].flat().flatMap((by) => idsOf(game, by, ctx)))],
        // One that the same text just killed deals it all the same, as it was.
        then = from.map((id) => (zoneOf(game, id) === "battlefield" ? game : game.cards[id] && ctx.was.get(id)));
      if (!then.every(Boolean)) return null;
      const hits = from.map((id, at) => [id, Math.max(0, Aims.sizeOf(then[at], id, "power") ?? NaN), Aims.wordsOf(then[at], id)]);
      if (hits.some(([, n, words]) => Number.isNaN(n) || words.has("infect") || words.has("wither"))) return null;
      const isOwn = on === "dealer",
        all = isOwn ? [] : on && !isAlone(on) ? ids.filter(isPlayer) : players(),
        cards = isOwn ? [] : ids.filter((id) => !isPlayer(id)),
        // Counted once for each of them, as what prevents only some of it is spent by then.
        spent = {},
        count = (to, took) => hits.map((hit) => (isOwn && hit[0] !== to) || Game.prevented(game, hit[0], to) ? 0 : Game.through(game, hit[0], to, Instead.much(game, "damage", hit[1], { from: hit[0], to }), took)),
        faced = all.map((player) => count(player, spent)),
        seen = structuredClone(spent),
        parts = [...faced, ...(isOwn ? from : cards).map((id) => count(id, seen))],
        whole = (hit) => sum(parts.map((part) => part[hits.indexOf(hit)])),
        gained = sum(hits.filter(([id, , words]) => words.has("lifelink") && seatOf(game, id) === PERSON).map(whole)),
        blows = isOwn ? hits.flatMap((hit) => struck(game, [hit[0]], [hit], false, spent)) : struck(game, cards, hits, false, spent),
        dead = blows.flatMap((act) => (act.type === "move" ? act.ids : []));
      ctx.sums[i] = sum(hits.map(whole));
      return done(
        [...all.map((player, at) => toPlayer(player, what, sum(faced[at]))), ...blows.filter((act) => act.type !== "move"), ...bury(dead), gained && { type: "life", by: gained }, ...Game.spend(game, spent)],
        isOwn ? from : ids.length ? ids : all,
      );
    }
    if (what === "damage") {
      // Who deals it may be another one, with abilities of its own.
      const from = each.by ? (each.by === "self" ? offer.id : typeof each.by === "string" ? each.by : idsOf(game, each.by, ctx)[0]) : offer.id,
        words = each.by && game.cards[from] ? Aims.wordsOf(game, from) : new Set();
      if (each.by && (!from || words.has("infect") || words.has("wither"))) return from ? null : done([], []);
      const all = on && !isAlone(on) ? ids.filter(isPlayer) : players(),
        cards = ids.filter((id) => !isPlayer(id)),
        gained = (sum) => (words.has("lifelink") && seatOf(game, from) === PERSON && sum ? [{ type: "life", by: sum }] : []);
      // What others on the table make of that number (instead.js), which `strike` counts by itself.
      const spent = {},
        dealt = (to, many, took = spent) => (Game.prevented(game, from, to) ? 0 : Game.through(game, from, to, Instead.much(game, "damage", many, { from, to }), took));
      if (each.divide) {
        ctx.over[i] = sum(shares(ids).map(([id, part]) => (isPlayer(id) ? 0 : excess(game, id, dealt(id, part, {}), from))));
        ctx.sums[i] = ids.length;
        return done([...shares(ids).flatMap(([id, part]) => (isPlayer(id) ? [toPlayer(id, what, dealt(id, part))] : strike(game, [id], part, from, each.final, spent))), ...gained(ids.length), ...Game.spend(game, spent)], [...new Set(ids)]);
      }
      // Seen once before it is done, in the same order.
      const seen = {},
        whole = sum([...all, ...cards].map((id) => dealt(id, n, seen)));
      if (JSON.stringify(offer.does).includes('"over":true')) ctx.over[i] = sum(cards.map((id) => excess(game, id, dealt(id, n, {}), from)));
      ctx.sums[i] = whole;
      return done([...all.map((player) => toPlayer(player, what, dealt(player, n))), ...strike(game, cards, n, from, each.final, spent), ...gained(whole), ...Game.spend(game, spent)], ids.length ? ids : all);
    }
    if (what === "fight") {
      const [one] = onOf(game, offer, each, ctx, i),
        [other] = each.with?.same != null ? idsOf(game, each.with, ctx) : ctx.chosen[i] || [],
        fit = [one, other].every((id) => id && zoneOf(game, id) === "battlefield" && Game.isCreature(game, game.cards[id]));
      if (!fit) return done([], []);
      const sizes = [one, other].map((id) => Aims.sizeOf(game, id, "power")),
        words = [one, other].map((id) => Aims.wordsOf(game, id));
      if (sizes.includes(null) || words.some((all) => all.has("infect") || all.has("wither"))) return null;
      const spent = {},
        hits = [strike(game, [other], Math.max(0, sizes[0]), one, false, spent), strike(game, [one], Math.max(0, sizes[1]), other, false, spent)],
        // Both at the same time: whoever dies of it dies together.
        dead = hits.flat().flatMap((act) => (act.type === "move" ? act.ids : [])),
        won = [one, other].reduce((sum, id, at) => sum + (words[at].has("lifelink") && seatOf(game, id) === PERSON ? Math.max(0, sizes[at]) : 0), 0);
      return done([...hits.flat().filter((act) => act.type !== "move"), ...bury([...new Set(dead)]), won && { type: "life", by: won }, ...Game.spend(game, spent)], [one, other]);
    }
    if (what === "exile") return done([{ type: "mill", n, zone: "exile" }]);
    if (what === "hurt") {
      const spent = {},
        by = Game.through(game, offer.id, "you", much("damage", "you"), spent);
      return done([by ? { type: "life", by: -by } : null, ...Game.spend(game, spent)]);
    }
    if (what === "turns") {
      // Of an opponent there is no turn here to add another to.
      const all = on ? players() : ["you"];
      return all.includes("you") ? done([{ type: "extra", turns: n }], all) : null;
    }
    if (what === "combats") {
      // Who speaks of it in the middle of a combat is heard once the blows are dealt, and the phase
      // that it means is that combat, unless it can only be a main phase.
      const over = game.phase === "second" && each.from !== "main" && !each.main && !/\bmain phase\b/.test(saysOf(offer) || offer.says || "");
      return done([{ type: "extra", combats: n, ...(each.main && { main: true }), ...(over && { over }) }]);
    }
    if (what === "allow") {
      const mine = each.owner ? ids.filter((id) => seatOf(game, id) === PERSON) : ids;
      if (!mine.length) return done([]);
      return done([{ type: "allow", ids: mine, ...(each.cost && { cost: each.cost }), ...(each.till && { till: each.till }), ...(each.by && { by: offer.id }), ...(each.most && { n: each.most }), ...(each.cast && { cast: true }), ...(each.free && { free: true }), ...(each.ends && { ends: each.ends }) }]);
    }
    // A land goes straight to its place, and the spells wait on the stack.
    if (what === "cast") {
      const { ends } = each,
        isLand = (id) => Cards.has(Game.faceOf(game, game.cards[id]).type, "Land"),
        lands = each.cast ? [] : ids.filter(isLand),
        spells = ids.filter((id) => !isLand(id));
      return done([spells.length && { type: "move", ids: spells, zone: "stack", ...(ends && { ends }) }, lands.length && { type: "move", ids: lands, zone: "battlefield", played: true }], each.cast ? spells : ids);
    }
    if (what === "regenerate") return done(some({ type: "regenerate", ids }));
    if (what === "freeze") return done(some({ type: "freeze", ids, ...(each.n && { n: each.n }), ...(each.by && { by: offer.id }), ...(each.tapped && { tapped: true }) }));
    if (what === "fog") {
      // The source may be somewhere that is not on the table.
      if (on && !ids.length) return on.choose ? null : done([], []);
      const { combat, way, by, to, without, hue, except, till, once, gain } = each,
        whole = { ...(combat && { combat }), ...(to && { to }), ...(by && { by }), ...(without && { without }), ...(hue && { hue }), ...(except && { except: [offer.id] }), ...(till && { till }), ...(each.n != null && { left: n }), ...(once && { once }), ...(gain && { gain }) },
        rules = !on ? [whole] : [...(way !== "by" ? (whole.left != null ? ids.map((id) => ({ ...whole, to: [id] })) : [{ ...whole, to: [...ids] }]) : []), ...(way !== "to" ? [{ ...whole, by: [...ids] }] : [])];
      return done(rules.map((rule) => ({ type: "fog", rule })));
    }
    if (what === "player") return done([{ type: "player", kind, by: n }]);
    if (what === "pay") return done([each.life && { type: "life", by: -each.life }, each.energy && { type: "player", kind: "energy", by: -each.energy }], []);
    if (what === "create") {
      const def = () => ({ type: "create", def: kindOf(each, offer), n, tapped: !!tapped, ...joins });
      return done(players().map((player) => (player === "you" ? def() : player === "horde" ? { ...def(), seat: HORDE } : null)));
    }
    // A token that is a copy of something of somebody who is not here cannot be made.
    if (what === "copy") {
      const from = ids.filter((id) => game.cards[id]);
      return from.length ? done([{ type: "create", of: from, n, ...((tapped && { tapped: true })), ...joins, seat: PERSON }]) : null;
    }
    if (what === "clone") return cloned(game, offer, each, ctx, ids);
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
    if (what === "count" && typeof n === "number") ctx.sums[i] = Math.abs(n) * ids.length;
    if (what === "count" && each.divide) return done(shares(ids).map(([id, part]) => ({ type: "count", ids: [id], kind, by: part })), [...new Set(ids)]);
    // One that has fewer than what is taken from it does not lose any.
    if (what === "count" && n < 0) {
      const able = ids.filter((id) => (game.cards[id].counters[kind] || 0) >= -n);
      ctx.sums[i] = -n * able.length;
      return done(count(kind, able), able);
    }
    if (what === "count") return done(count(kind, ids));
    // Of whichever kind, when it has only one. Which of several is for the person to say.
    if (what === "strip") {
      const lots = ids.map((id) => [id, Object.keys(game.cards[id].counters).filter((one) => game.cards[id].counters[one] >= n)]);
      if (lots.some(([, kinds]) => kinds.length > 1)) return null;
      const able = lots.filter(([, kinds]) => kinds.length);
      ctx.sums[i] = n * able.length;
      return done(able.flatMap(([id, [one]]) => count(one, [id], -n)), able.map(([id]) => id));
    }
    if (what === "clear") {
      const kinds = (id) => (kind ? [kind] : Object.keys(game.cards[id].counters)).filter((each) => game.cards[id].counters[each] > 0);
      ctx.sums[i] = sum(ids.flatMap((id) => kinds(id).map((each) => game.cards[id].counters[each])));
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
      return done(until.some(Boolean) ? some({ type: "strength", ids, until, ...(each.till && { till: each.till }) }) : []);
    }
    if (what === "give") {
      const picked = each.pick != null ? ctx.about[each.pick]?.[0] : each.value,
        words = "pick" in each || "value" in each ? each.words.map((word) => `${word} ${picked}`) : each.words;
      return done(ids.length ? words.map((word) => ({ type: "gain", ids, word, brief: each.till || !each.stays })) : []);
    }
    if (what === "become") {
      const pt = each.pt?.map((size) => (typeof size === "object" ? amount(game, size, ctx) : size));
      if (pt?.includes(null)) return null;
      return done(some({ type: "become", ids, types: each.pick != null ? ctx.about[each.pick] : each.types || [], ...(each.colors && { colors: each.colors.pick != null ? ctx.about[each.colors.pick] : each.more ? [...new Set([...ids.flatMap((id) => Aims.colorsOf(game, id)), ...each.colors])] : each.colors }), ...(each.set && { set: true }), ...(pt && { pt }), ...(each.turn && { brief: true }) }));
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
      const lots = Object.entries(has).flatMap(([one, many]) => ((!kind || one === kind) && many > 0 && (each.n == null || n > 0) ? [[one, Math.min(many, each.n == null ? many : n)]] : []));
      // "A counter", of whichever kind: which of several is for the person to say.
      if (!kind && each.n && lots.length > 1) return null;
      if (!to || to === from) return done([], []);
      return done(lots.flatMap(([kind, by]) => [here && { type: "count", ids: [from], kind, by: -by }, { type: "count", ids: [to], kind, by }]), lots.length ? [to] : []);
    }
    if (what === "destroy") return done(destroy(game, ids, each.final));
    if (what === "use") return done([{ type: "use", ids: [offer.id], what: each.what, ...(each.brief && { brief: true }) }]);
    if (what === "sacrifice") return done(some({ type: "move", ids, zone: "graveyard", sacrifice: true }));
    if (what === "exileIt") return done(some({ type: "move", ids, zone: "exile", ...(zoneOf(game, offer.id) === "battlefield" && !ids.includes(offer.id) && { by: offer.id }) }));
    if (what === "bounce" || what === "recall") return done(some({ type: "move", ids, zone: "hand" }));
    if (what === "send") {
      const zone = /^(?:hand|graveyard)$/.test(each.to) ? { zone: each.to } : { zone: "library", place: each.to };
      return done(some({ type: "move", ids: each.mixed ? Random.shuffle(ids, Random.seed())[0] : ids, ...zone }));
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
    if (what === "counter") {
      // One that somebody could pay for is left where it is, for the person to say.
      const hit = ids.filter((id) => !Game.faceOf(game, game.cards[id]).words?.own?.includes("uncounterable")),
        to = each.to || "graveyard";
      return done(hit.length ? [{ type: "move", ids: hit, ...(/^(?:top|bottom)$/.test(to) ? { zone: "library", place: to } : { zone: to }) }] : [], hit);
    }
    // The only opponent there is was not asked for.
    if (what === "point" && isAlone(on)) return done([], players());
    if (what === "point" || what === "ask") return done([]);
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
      ctx.sums[i] = all.length - taken.length;
      return done(sorting(game, taken, all.filter((id) => !taken.includes(id)), each), taken);
    }
    if (what === "until") {
      // As many of them as it says, and all that were over the last one.
      const { library } = game.seats[PERSON].zones,
        fit = library.filter((id) => Aims.suits(game, id, each.kind, ctx)),
        most = each.n == null ? 1 : n,
        taken = fit.slice(0, Math.max(0, most)),
        over = (most <= 0 ? [] : fit.length < most ? library : library.slice(0, library.indexOf(taken.at(-1)))).filter((id) => !taken.includes(id));
      ctx.sums[i] = taken.length + over.length;
      if (each.to === "exile" && each.rest === "exile") return done([{ type: "mill", n: over.length + taken.length, zone: "exile" }], taken);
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
    // One that is not the card itself: a Role that was just made, or an Equipment that was pointed at.
    if (what === "attach" && each.what) {
      const [to] = ids.filter((id) => zoneOf(game, id) === "battlefield"),
        those = idsOf(game, each.what, ctx).filter((id) => id !== to && zoneOf(game, id) === "battlefield"),
        [one] = those;
      if (!one || !to) return done([], []);
      // Of two Roles of the same person on a creature only the new one stays.
      const old = each.role ? Game.attachedTo(game, to).filter((card) => card.id !== one && seatOf(game, card.id) === seatOf(game, one) && Cards.has(Game.faceOf(game, card).type, "Role")) : [];
      return done([{ type: "attach", ids: those, to }, ...bury(old.map(({ id }) => id))], [to]);
    }
    if (what === "total")
      return done(
        players().map((player) => {
          if (player === "you") return { type: "life", to: n };
          const foe = player.startsWith("foe:") && game.race?.foes[player.slice(4)];
          return foe ? { type: "hit", foe: Number(player.slice(4)), life: foe.life - n } : null;
        }),
        players(),
      );
    if (what === "attach" && !each.on) return done([{ type: "attach", ids: [offer.id], to: null }]);
    if (what === "attach") return done(ids.length && fieldOf(game, PERSON).includes(offer.id) ? [{ type: "attach", ids: [offer.id], to: ids[0] }] : []);
    // What hears of a card that was cycled knows it from one that was only discarded.
    if (what === "discard" && each.on === "self") return done(bury(ids).map((act) => ({ ...act, ...(each.cycled && { cycled: true }) })));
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
      return done([{ type: "later", add: { ...laterBy(offer), at: each.at, does, ...(of && { of }), ...(each.brief && { brief: true }) } }], []);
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
    // Something that nobody here knows how to do is said to the person, and not done as another.
    if (!FOES.includes(what)) return { acts: null, about: [] };
    // Only opponents are left: one that loses life or gains it, or damage to each of them.
    const them = game.horde ? (what === "burn" ? ["horde"] : []) : alive(game).map((foe) => "foe:" + foe),
      lots = them.map((id) => (what === "burn" ? much("damage", id) : n));
    ctx.sums[i] = sum(lots);
    if (game.horde) return done(lots.map((n) => ({ type: "horde", do: "hit", n })));
    return done(alive(game).map((foe, at) => ({ type: "hit", foe, life: what === "treat" ? -n : lots[at] })));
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
    return [...seats].map(([seat, ids]) => ({ type: "move", ids, zone: "battlefield", seat, ...(tapped && { tapped: true }), ...(down && { down: true }), ...(ids.some((id) => zoneOf(game, id) === "hand" || game.cards[id].plays) && { cast: false }) }));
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
  // What is copied after a question may have left before it: how it was goes along.
  function lastSeen(now, { do: what, on }, ctx) {
    const [id] = (what === "clone" && on.same != null && now.on.ids) || [],
      was = id != null && ctx.was.get(id)?.cards[id];
    return was ? { ...now, seen: { def: was.def, copy: was.copy, side: was.side, ...(was.down && { down: true }) } } : now;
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
        if (!isKnown) return lastSeen(back(game, offer, ready, i, ctx), ready, ctx);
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
    if (/^(?:pay|shuffle|later|tuck|point|ask)$/.test(what)) return what !== "point" || !!ctx.about[i].length;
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
    // How it was paid for is not written on the stack, so one that goes by that is not known either.
    if (!spell?.does?.length || spell.modes || spell.so || spell.kicker || spell.bargain || spell.gift || spell.teamwork || spell.overload || spell.cleave || /"on":"self"|"paid"/.test(JSON.stringify(spell.does))) return null;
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
  const isForOne = ({ do: what, on, who }) => /^(?:discard|sacrifice|search)$/.test(what) && !!(who || (what === "discard" && on && on !== "self" && !on.choose && !on.all));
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
      // What may be done all over again keeps the whole of it, as it is before anything of it is done.
      const again = !offer.whole && offer.does.find((each) => each.do === "repeat");
      if (again) offer = { ...offer, whole: offer.does.slice(again.since).map((each) => moved(each, (at) => at - again.since)) };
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
          if (what === "sacrifice" && players.includes("horde") && each.on?.choose) {
            const open = among(game, { kind: each.on.choose, side: "theirs" }, ctx),
              ids = [];
            for (let left = Math.min(amount(game, each.on.n, ctx) ?? 1, open.length); left > 0; left--) {
              const told = act({ type: "pick", ids: open.filter((id) => !ids.includes(id)) }, ctx);
              ids.push(...told.find((one) => one.what === "pick").ids);
            }
            if (ids.length) act({ type: "move", ids, zone: "graveyard", sacrifice: true }, ctx);
          }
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
        // What the other side has in its exile is not in reach here, and the person has the words.
        if (what === "allow" && !each.owner && onOf(game, offer, each, ctx, i).some((id) => seatOf(game, id) !== PERSON && zoneOf(game, id) === "exile")) {
          leave(offer, i, ctx, each.says);
          continue;
        }
        if (what === "hand") {
          // They are attacking already.
          if (!each.attacking || !offer.coming) leave(offer, i, ctx, each.says);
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
        if (n === 0 && what !== "pay") continue;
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
        if (what === "repeat") {
          const { chosen: _, met: __, whole, times = n ?? MOST_TIMES, ...rest } = offer;
          if (times > 0) left.unshift({ ...rest, n: 1, does: whole, whole, times: times - 1 });
          ctx.done[i] = true;
          break;
        }
        if (what === "roll") {
          const add = each.add ? amount(game, each.add, ctx) : 0;
          if (add == null) {
            leave(offer, i, ctx);
            break;
          }
          // One at a time, so that the page shows each of them.
          const results = Array.from({ length: n }, () => act({ type: "roll", sides: each.sides, n: 1 }, ctx).flatMap(({ results: one }) => one || [])).flat();
          ctx.rolls = { ...ctx.rolls, [i]: results };
          ctx.sums[i] = sum(results) + add;
          ctx.done[i] = true;
        } else if (what === "look") look = n;
        else if (what === "explore") {
          const [top] = game.seats[PERSON].zones.library,
            [who] = onOf(game, offer, each, ctx, i);
          if (!top || !who) continue;
          ctx.about[i] = [who];
          if (Cards.has(Game.defOf(game, game.cards[top]).faces[0].type, "Land")) act({ type: "move", ids: [top], zone: "hand" }, ctx);
          else {
            act({ type: "count", ids: [who], kind: "+1/+1", by: Instead.counted(game, who, "+1/+1", 1) }, ctx);
            look = 1;
          }
        } else {
          const made = actionsOf(game, offer, each, i, ctx, n, kindOf);
          if (!made) {
            // The rest of it may still be known, but not what is said of this one.
            leave(offer, i, ctx);
            break;
          }
          const { acts: plain, about } = made,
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
            if (/^(?:create|copy)$/.test(what)) ctx.about[i] = [...(action === acts[0] ? [] : ctx.about[i]), ...made];
            // One that comes with counters gets as many as the others on the table make of them.
            for (const [kind, had] of what === "helper" ? [] : Object.entries(action.counters || {}))
              for (const id of made) {
                const by = Instead.counted(game, id, kind, had) - had;
                if (by > 0) act({ type: "count", ids: [id], kind, by }, ctx);
              }
            if (what === "exile" || (what === "mill" && about.length === 1 && about[0] === "you" && !who && !on)) ctx.about[i] = told.flatMap(({ what, ids }) => (what === "mill" ? ids : []));
          }
          if (what === "copy" && each.as) for (const action of dressed(ctx.about[i], each.as)) act(action, ctx);
          // The ones that are gone, of those that were to go.
          if (/^(?:destroy|sacrifice)$/.test(what)) ctx.did[i] = about.filter((id) => zoneOf(game, id) !== "battlefield");
          ctx.done[i] = isDone(each, acts, ctx, i, game);
          // One with no toughness left dies of it, whatever keeps it from being destroyed.
          // One that becomes a 0/0 may still get its counters in the next words.
          if (/^(?:pump|count|clear)$/.test(what) || (what === "become" && each.pt && !offer.does.slice(i + 1).some((next) => next.do === "count"))) {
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

  /* Whether some card of the person has something for the upkeep that comes before the card of the
   * turn, for whoever passes the turn to do it with `hold`. */
  const waits = (game) =>
    [...fieldOf(game, PERSON).filter((id) => speaks(game, id)), ...game.seats[PERSON].zones.graveyard].some((id) =>
      [...(Game.faceOf(game, game.cards[id]).answers || []), ...Boosts.granted(game, id).answers].some(
        ({ when, zone = "battlefield" }) => zone === zoneOf(game, id) && when.some(({ what, soon }) => what === "upkeep" && soon),
      ),
    );

  return { watch, waits, toldBy, picked, picksOf, isPicked, is, saysOf, grouped, stands, partOf, changed, parts, asks, amount, onOf, tokenOf, tokenFor, helperFor, growing, answer };
});
