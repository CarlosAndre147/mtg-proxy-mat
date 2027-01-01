/* The horde: a deck that plays itself on the other side of the table, on seat one.
 *
 * Its turn is a queue of steps kept in the game, and each step is one action of the engine:
 * the page asks `next` what comes, does it, shows it, and asks again. So a step is undone
 * like anything else, the person can answer between two of them, and what they do then is
 * what the next step finds. When a step needs the person, `next` says what to ask for and
 * the turn waits.
 *
 *   { action }        something to do as it is
 *   { ask, action }   something the person decides; `action`, if any, is to decide nothing
 *   null              nothing to do: it is the person's turn, or the game is over
 *
 * The horde has all the mana it wants, no life and no hands: damage to it takes cards from
 * its library, everything it has attacks if it can, and it never blocks. A card that asks it to
 * pay does nothing, and one that keeps a creature from attacking with no cost keeps it: what the
 * text says for sure is read (keywords.js), and the rest the person says, by `hold`. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(
    node ? require("./game.js") : root.PlayGame,
    node ? require("./cards.js") : root.PlayCards,
    node ? require("./random.js") : root.PlayRandom,
    node ? require("./abilities.js") : root.PlayAbilities,
    node ? require("./combat.js") : root.PlayCombat,
    node ? require("./horde-cards.js") : root.PlayHordeCards,
    node ? require("./plan.js") : root.PlayPlan,
  );
  if (node) module.exports = api;
  else root.PlayHorde = api;
})(globalThis, function (Game, Cards, Random, Abilities, Combat, List, Plan) {
  "use strict";
  const { RULES, HORDES } = List;
  const PERSON = 0,
    HORDE = 1,
    PLUS = "+1/+1",
    MINUS = "-1/-1";

  // How hard it is, chosen before the game.
  const { LEVELS, levelsFor } = Plan;

  /* ---- Reading ---- */

  const hordeOf = (game) => game.seats[HORDE],
    defOf = (game, id) => Game.defOf(game, game.cards[id]),
    ruleOf = (game, id) => (game.cards[id].down ? null : RULES[defOf(game, id).plain]) || null;
  // A card on the table as a rule sees it.
  function oneOf(game, id, seat) {
    const card = game.cards[id];
    return {
      id,
      seat,
      mine: seat === HORDE,
      token: !!(card.token || defOf(game, id).token),
      type: card.down ? "Creature" : Game.faceOf(game, card).type,
      cost: card.down ? "" : Game.faceOf(game, card).cost,
      mana: defOf(game, id).cmc,
      tapped: card.tapped,
      name: defOf(game, id).plain,
      counters: card.counters,
    };
  }
  const on = (game, seat, zone = "battlefield") =>
    (game.seats[seat]?.zones[zone] || []).map((id) => oneOf(game, id, seat));
  function lookAt(game) {
    const everyone = () => [...on(game, PERSON), ...on(game, HORDE)];
    return {
      everyone,
      zombies: ({ mine } = {}) => (mine ? on(game, HORDE) : everyone()).filter((one) => Cards.has(one.type, "Zombie")),
      creatures: (seat = HORDE) => on(game, seat).filter((one) => Cards.has(one.type, "Creature")),
      buried: (which = {}) => [
        ...on(game, HORDE, "graveyard"),
        ...(which.everyone ? on(game, PERSON, "graveyard") : []),
      ],
      devotion: (color) =>
        on(game, HORDE).reduce(
          (sum, { cost }) => sum + (cost.match(/\{[^}]+\}/g) || []).filter((symbol) => symbol.includes(color)).length,
          0,
        ),
      power: (id) => Number(strengthOf(game, game.cards[id])?.[0]) || 0,
    };
  }

  // Who gives something to others, found once for each state of the game.
  const givers = new WeakMap();
  function giversOf(game) {
    if (!givers.has(game))
      givers.set(
        game,
        !game.horde
          ? []
          : hordeOf(game).zones.battlefield.flatMap((id) => {
              const gives = ruleOf(game, id)?.gives;
              return gives && !game.cards[id].out ? [{ id, ...gives }] : [];
            }),
      );
    return givers.get(game);
  }
  function giftsTo(game, id) {
    const all = giversOf(game);
    if (!all.length || !game.seats.some(({ zones }) => zones.battlefield.includes(id))) return [];
    const seat = hordeOf(game).zones.battlefield.includes(id) ? HORDE : PERSON,
      one = oneOf(game, id, seat);
    return all.filter((giver) => (giver.all || one.mine) && (giver.itself || giver.id !== id) && giver.who(one));
  }
  // The power and toughness to show, counting what the cards of the horde do to each other. One
  // that the person took or copied still has its size.
  function strengthOf(game, card) {
    if (!game.horde) return Game.strengthOf(game, card);
    const size = !card.pt && ruleOf(game, card.id)?.size?.(lookAt(game)),
      more = [0, 0];
    for (const { pt } of giftsTo(game, card.id)) if (pt) ((more[0] += pt[0]), (more[1] += pt[1]));
    return Game.strengthOf(game, {
      ...card,
      ...(typeof size === "number" && { pt: [String(size), String(size)] }),
      until: [(card.until?.[0] || 0) + more[0], (card.until?.[1] || 0) + more[1]],
    });
  }
  const view = {
    strength: (game, id) => strengthOf(game, game.cards[id]),
    words: (game, id) => [
      ...Combat.plainView.words(game, id),
      ...(game.horde ? giftsTo(game, id).flatMap((giver) => giver.words || []) : []),
    ],
  };
  const can = (game, id, word) => view.words(game, id).includes(word);
  const toughness = (game, id) => {
    const text = view.strength(game, id)?.[1];
    return /^-?\d+$/.test(text) ? Number(text) : null;
  };
  const isCreature = (game, id) => Cards.has(oneOf(game, id).type, "Creature");
  // The card that keeps it from attacking, or its own id when it was the person who said so.
  const keptBy = (game, id) => (game.horde.held.includes(id) ? id : Combat.keeperOf(game, id, view));
  // The ones that attack when it is time to.
  const attackersOf = (game) =>
    hordeOf(game).zones.battlefield.filter((id) => !game.horde.held.includes(id) && Combat.canAttack(game, id, view));
  // What would come if it attacked with all it has, for the person to see beforehand.
  function threatOf(game) {
    const ids = hordeOf(game).zones.battlefield.filter((id) => isCreature(game, id) && !game.cards[id].out && !keptBy(game, id));
    return { creatures: ids.length, ...Combat.force(game, ids, view) };
  }

  /* ---- The end ---- */

  const MAKES = ["trigger", "return", "resolve", "cast", "ask"];
  function outcome(game) {
    if (!game.horde || game.step === "opening") return null;
    const [person, { zones }] = game.seats;
    if (person.life <= 0 || (person.counters.poison || 0) >= 10) return "lost";
    if ((game.seats[HORDE].counters.poison || 0) >= 10) return "won";
    if (zones.library.length || zones.hand.length || zones.stack.length) return null;
    if (zones.battlefield.some((id) => isCreature(game, id))) return null;
    return game.horde.queue.some((step) => MAKES.includes(step.do)) ? null : "won";
  }

  /* ---- Doing ---- */

  // What a step and a rule work with: the game as it goes, one action of the engine after another.
  function workOn(game) {
    let now = game;
    const told = [],
      it = {
        told,
        get game() {
          return now;
        },
        get look() {
          return lookAt(now);
        },
        say: (what, about) => void told.push({ what, ...about }),
        put: (change) => void (now = { ...now, ...change }),
        horde: (change) => it.put({ horde: { ...now.horde, ...change } }),
        first: (...steps) => it.horde({ queue: [...steps, ...now.horde.queue] }),
        do(action) {
          const step = Game.act(now, action);
          now = step.game;
          told.push(...step.told);
        },
        random(list) {
          if (!list.length) return undefined;
          const [n, luck] = Random.below(list.length, now.luck);
          it.put({ luck });
          return list[n];
        },
        // As many as there are of them, up to so many.
        some(list, most) {
          const left = [...list],
            taken = [];
          while (left.length && taken.length < most) {
            const one = it.random(left);
            left.splice(left.indexOf(one), 1);
            taken.push(one);
          }
          return taken;
        },
        here: (id, seat) =>
          seat == null
            ? now.seats.some(({ zones }) => zones.battlefield.includes(id))
            : now.seats[seat].zones.battlefield.includes(id),
        // In a zone of the horde.
        isIn: (id, zone) => hordeOf(now).zones[zone].includes(id),
        counters: (id, kind) => now.cards[id]?.counters[kind] || 0,
        life: () => now.seats[PERSON].life,
        hand: () => hordeOf(now).zones.hand,
        library: () => hordeOf(now).zones.library,
        nameOf: (id) => defOf(now, id).plain,
        typeOf: (id) => Game.faceOf(now, now.cards[id]).type,
        blockers: (id) => now.horde.combat?.blocks[id] || [],
        handOfPerson: () => now.seats[PERSON].zones.hand,
        // What the horde can point at on the other side: creatures, or anything with `all`.
        theirs(fits = () => true, { all = false, colors = ["B"] } = {}) {
          const from = { colors, face: { type: "Creature — Zombie" } };
          return (all ? on(now, PERSON) : it.look.creatures(PERSON)).filter((one) => {
            const words = view.words(now, one.id);
            return (
              fits(one) && !words.includes("hexproof") && !words.includes("shroud") && !Combat.guarded({ words }, from)
            );
          });
        },
        // The creatures of the person that the horde can point at, or its own if there is none.
        targets() {
          const open = it.theirs();
          return (open.length ? open : it.look.creatures()).map((one) => one.id);
        },

        mill: (n, seat = HORDE) => it.do({ type: "mill", n, seat }),
        drain: (n) => n > 0 && it.do({ type: "life", by: -n, seat: PERSON }),
        move: (ids, zone, how) => ids.length && it.do({ type: "move", ids, zone, ...how }),
        discard: (ids) =>
          it.move(
            ids.filter((id) => now.seats[PERSON].zones.hand.includes(id)),
            "graveyard",
          ),
        sacrifice: (ids) =>
          it.move(
            ids.filter((id) => id && it.here(id)),
            "graveyard",
            { sacrifice: true },
          ),
        // What dies with nobody having sacrificed it.
        fall: (ids) =>
          it.move(
            ids.filter((id) => it.here(id)),
            "graveyard",
          ),
        /* Exploit: one of its tokens, if it has another, and whether there was one. Who exploits
         * is asked first if it would do anything. */
        exploit() {
          const one = it.random(it.look.creatures().filter(({ id, token }) => token && id !== it.id));
          if (one) it.sacrifice([one.id]);
          return !!one;
        },
        // With `final` nothing regenerates.
        destroy(ones, { final } = {}) {
          const open = ones.filter(({ id }) => !can(now, id, "indestructible")).map((one) => one.id),
            shielded = open.filter((id) => it.counters(id, "shield")),
            kept = open.filter((id) => !final && now.cards[id].regen && !shielded.includes(id));
          if (shielded.length) it.do({ type: "count", ids: shielded, kind: "shield", by: -1 });
          if (kept.length) it.do({ type: "regenerate", ids: kept, used: true });
          it.fall(open.filter((id) => !shielded.includes(id) && !kept.includes(id)));
        },
        count(id, kind, by) {
          if (!it.here(id)) return;
          it.do({ type: "count", ids: [id], kind, by });
          it.bury([id]);
        },
        // Until the end of the turn.
        pump(id, power, tough) {
          if (it.here(id)) it.do({ type: "strength", ids: [id], until: [power, tough] });
        },
        // An ability, until the end of the turn.
        give: (ids, word) => ids.length && it.do({ type: "gain", ids, word, brief: true }),
        // They are tapped and do not untap in their next untap step.
        stun(ids) {
          if (!ids.length) return;
          it.do({ type: "tap", ids, on: true });
          it.do({ type: "freeze", ids });
        },
        shrink(all, n) {
          const ids = all.filter((id) => id && it.here(id));
          if (!ids.length) return;
          it.do({ type: "strength", ids, until: [-n, -n] });
          it.bury(ids);
        },
        // Those of the person with no toughness left. The ones of the horde go in `after`.
        bury: (ids) =>
          it.fall(
            ids.filter((id) => it.here(id, PERSON) && isCreature(now, id) && (toughness(now, id) ?? 1) <= 0),
          ),
        make(name, n, { tapped = false } = {}) {
          const key = now.horde.made[name];
          if (n < 1 || !key) return;
          it.as(HORDE, { type: "create", key, n, tapped });
        },
        // Another one like it, a token that enters as it would.
        twin(id) {
          if (!now.cards[id]) return;
          const rule = ruleOf(now, id),
            plus = it.plusOf(id);
          it.as(HORDE, { type: "create", of: id, tapped: !!rule?.tapped });
          const made = hordeOf(now).zones.battlefield.at(-1);
          it.marks(made, plus, rule);
        },
        // The Army gets the counters, and there is one if there was none.
        amass(n) {
          const army = () => it.look.creatures().find((one) => Cards.has(one.type, "Army"));
          if (!army()) it.make("Zombie Army", 1);
          it.count(army()?.id, PLUS, n);
        },
        // A Zombie of its graveyard, back on the battlefield.
        raise() {
          const one = it.random(
            it.look.buried().filter(({ type }) => Cards.has(type, "Zombie") && !Cards.isSpell(type)),
          );
          if (one) it.enter([one.id]);
        },
        // The counters it enters with, but for a number that the engine reads in its text and puts
        // by itself. A game that started before it did has them from here, and one with the
        // horde of before the moods has to go on as it went, or its steps cannot be made again.
        plusOf(id) {
          const read = now.reads && now.horde.deck.kinds && Game.faceOf(now, now.cards[id]).enters?.counters?.[PLUS];
          return (ruleOf(now, id)?.counters?.(it.look) || 0) - (typeof read === "number" ? read : 0);
        },
        marks(id, plus, rule) {
          for (const [kind, by] of Object.entries({ [PLUS]: plus, ...rule?.with }))
            if (by) it.do({ type: "count", ids: [id], kind, by });
        },
        // As if the horde were the one doing it.
        as(seat, action) {
          const { active } = now;
          it.put({ active: seat });
          it.do(action);
          it.put({ active });
        },
        /* The turn of a seat starts. The engine goes from each seat to the next one, and here
         * `active` is always the person: whatever is done with no seat told is done by them,
         * even while the horde plays. */
        turn(seat, how) {
          it.put({ active: (seat || now.seats.length) - 1 });
          it.do({ type: "turn", ...how });
          it.put({ active: PERSON });
        },
        // Together: what each one counts, it counts before any of them moves.
        enter(ids, { tapped, counters, less } = {}) {
          const { spells } = now,
            each = ids.map((id) => {
              const tap = tapped || !!ruleOf(now, id)?.tapped;
              return { id, tapped: tap, plus: it.plusOf(id) + (counters || 0) };
            });
          for (const { id, tapped } of each) it.move([id], "battlefield", { seat: HORDE, tapped });
          for (const { id, plus } of each) it.marks(id, plus, ruleOf(now, id));
          if (less) for (const id of ids) it.do({ type: "count", ids: [id], kind: MINUS, by: less });
          it.put({ spells });
        },
        // One of its cards, from wherever it is. With `exile` the spell does not go to the graveyard.
        cast: (id, { exile } = {}) => cast(it, id, exile),
        ask: (kind, n) => it.first({ do: "ask", kind, n, name: it.name, id: it.id }),
      };
    return it;
  }

  /* ---- The steps ---- */

  // The ones that come from the queue. The one being done is already out of it.
  const STEPS = {
    // One card from the top. A token enters and it goes on, if it still may; anything else is cast.
    reveal(it, step) {
      const [id] = hordeOf(it.game).zones.library;
      if (!id) return;
      if (!defOf(it.game, id).token) return cast(it, id);
      if (!step.left) it.first(step);
      else if (step.left > 1) it.first({ ...step, left: step.left - 1 });
      it.enter([id]);
    },
    cast(it, { id, from }) {
      if (hordeOf(it.game).zones[from].includes(id)) cast(it, id, from === "graveyard" && returns(it.game, id));
    },
    resolve(it, { id }) {
      if (!hordeOf(it.game).zones.stack.includes(id)) return;
      const again = it.game.horde.again === id;
      it.horde({ again: null });
      if (!Cards.isSpell(oneOf(it.game, id).type)) return it.enter([id]);
      Object.assign(it, { id, name: defOf(it.game, id).plain });
      ruleOf(it.game, id)?.cast?.(it);
      it.move([id], again ? "exile" : "graveyard");
    },
    trigger(it, { id, name, when, n = 1, ids }) {
      Object.assign(it, { id, name });
      it.say("trigger", { id, name, when, n });
      const rule = RULES[name];
      (rule[when]?.does || rule[when] || rule.seen[when].does)(it, { id, n, ids });
    },
    // Undying, or with `less` persist.
    return(it, { id, less }) {
      if (hordeOf(it.game).zones.graveyard.includes(id)) it.enter([id], less ? { less } : { counters: 1 });
    },
    attack(it) {
      const ids = attackersOf(it.game);
      if (!ids.length) return;
      it.do({ type: "tap", ids: ids.filter((id) => !can(it.game, id, "vigilance")), on: true });
      // Those that the attack itself tapped, for the table to tell them from the others.
      it.horde({ combat: { attackers: ids, blocks: {} }, tired: ids });
      it.first({ do: "block" }, { do: "damage" });
      // Those that see others attack, and then the ones that do.
      for (const id of hordeOf(it.game).zones.battlefield)
        if (ruleOf(it.game, id)?.seen?.attacks)
          it.first({ do: "trigger", id, name: defOf(it.game, id).plain, when: "attacks", n: ids.length });
      it.first(...own(it.game, "attacks", ids));
      it.say("attack", { ids });
    },
    block(it, _, { blocks = {} }) {
      const { combat } = it.game.horde,
        kept = Object.entries(blocks).filter(([id, by]) => combat.attackers.includes(id) && by.length);
      it.horde({ combat: { ...combat, blocks: Object.fromEntries(kept) } });
      it.first(
        ...own(
          it.game,
          "blocked",
          kept.map(([id]) => id),
        ),
      );
      it.say("block", { blocks: it.game.horde.combat.blocks });
    },
    damage(it, _, { result }) {
      const out = result || foresee(it.game),
        decayed = it.game.horde.combat.attackers.filter((id) => can(it.game, id, "decayed")),
        by = (out.gain || 0) - (out.life || 0);
      if (by) it.do({ type: "life", by, seat: PERSON });
      if (out.poison) it.do({ type: "player", kind: "poison", by: out.poison, seat: PERSON });
      for (const [id, kinds] of Object.entries(out.counters || {}))
        for (const [kind, by] of Object.entries(kinds)) if (it.here(id)) it.do({ type: "count", ids: [id], kind, by });
      it.horde({ combat: null });
      const hit = Object.keys(out.hits || {}).filter((id) => it.here(id, HORDE));
      it.first(...own(it.game, "hits", hit));
      // Whoever plays may have said that one of them dies all the same.
      const kept = (out.saved || []).filter((id) => it.here(id) && !out.dies.includes(id) && !decayed.includes(id));
      if (kept.length) it.do({ type: "regenerate", ids: kept, used: true });
      it.fall(out.dies || []);
      it.sacrifice(decayed);
      it.say("combat", { life: out.life || 0, dies: out.dies || [] });
    },
    // The end of its turn is the start of the person's.
    end(it) {
      it.horde({ on: false, combat: null });
      it.say("sleep");
      it.turn(PERSON, { usual: true });
    },
  };
  function cast(it, id, again = false) {
    const { zone } = Game.whereIs(it.game, id);
    it.move([id], "stack", { seat: HORDE });
    if (again) it.horde({ again: id });
    it.first({ do: "resolve", id });
    it.say("cast", { id, zone });
  }
  const returns = (game, id) => Game.faceOf(game, game.cards[id]).abilities?.includes("flashback");
  const own = (game, when, ids) =>
    ids.flatMap((id) => (ruleOf(game, id)?.[when] ? [{ do: "trigger", id, name: defOf(game, id).plain, when }] : []));

  // The ones that come from the person.
  const OTHERS = {
    // `deck` comes from `deckOf`; the rest says how hard it is.
    sit(it, { deck, set, mood }) {
      sit(it, deck, { ...levelsFor(it.game).normal, ...set }, mood);
    },
    leave(it) {
      const cards = Object.fromEntries(Object.entries(it.game.cards).filter(([, card]) => card.seat !== HORDE)),
        person = it.game.seats[PERSON],
        // What the person took from it goes with it.
        battlefield = person.zones.battlefield.filter((id) => cards[id]);
      it.put({ cards, horde: null, seats: [{ ...person, zones: { ...person.zones, battlefield } }] });
      for (const { id, on } of Object.values(cards))
        if (on && !cards[on]) it.do({ type: "attach", ids: [id], to: null });
    },
    wake(it) {
      const { options } = it.game;
      // An untap step like any other, with its stun counters, and no card drawn.
      it.put({ options: { ...options, untap: true, draw: false } });
      const said = it.told.length;
      it.turn(HORDE);
      it.told.length = said;
      it.put({ options });
      it.horde({ on: true, turns: it.game.horde.turns + 1, combat: null });
      const { plays } = it.game.horde.set,
        grow = it.game.horde.grow ?? it.game.horde.set.grow,
        // Growing, it reveals no more than one card in its first turns, then two, and so on.
        most = grow && { left: 1 + Math.floor((it.game.horde.turns - 1) / grow) },
        reveals = Array.from({ length: plays }, () => ({ do: "reveal", ...most }));
      it.horde({
        queue: [
          ...own(it.game, "upkeep", hordeOf(it.game).zones.battlefield),
          ...reveals,
          { do: "hand" },
          { do: "graveyard" },
          { do: "attack" },
          { do: "end" },
        ],
      });
      it.say("wake", { n: it.game.horde.turns });
    },
    answer(it, { ids = [] }) {
      const [step, ...queue] = it.game.horde.queue;
      if (step?.do !== "ask") throw Error("Nothing was asked");
      it.horde({ queue });
      Object.assign(it, { id: step.id, name: step.name });
      RULES[step.name].answered(it, ids, step.kind);
      it.say("answer", { ids, kind: step.kind });
    },
    // Damage to it, from the creatures that attacked or from anything else.
    hit(it, { ids: sent = [], n, attack }) {
      const ids = sent.filter((id) => ready(it.game, id));
      const force = Combat.force(it.game, ids, view),
        many = Math.max(0, n ?? force.n),
        tired = ids.filter((id) => !can(it.game, id, "vigilance"));
      if (tired.length) it.do({ type: "tap", ids: tired, on: true });
      if (force.gain) it.do({ type: "life", by: force.gain, seat: PERSON });
      it.say("hit", { n: many, ids });
      if (force.poison) it.do({ type: "player", kind: "poison", by: force.poison, seat: HORDE });
      if (many) it.do({ type: "mill", n: many, seat: HORDE });
      it.horde({ dealt: it.game.horde.dealt + many });
      // The combat is over with the blows, and what follows it is the second main.
      if (attack) it.do({ type: "phase", to: Game.afterBlows(it.game) });
    },
    // Creatures that the person says cannot attack, or can again. One that was attacking leaves
    // the combat; a card that only came then is too late for that, as its text is.
    hold(it, { ids, on = true }) {
      const { held, combat } = it.game.horde,
        rest = held.filter((id) => !ids.includes(id));
      it.horde({
        held: on ? [...rest, ...ids] : rest,
        combat: on && combat ? { ...combat, attackers: combat.attackers.filter((id) => !ids.includes(id)) } : combat,
      });
      it.say(on ? "hold" : "free", { ids });
    },
  };

  function pick(it, list, n) {
    const [mixed, luck] = Random.shuffle(list, it.game.luck);
    it.put({ luck });
    // More than there are: it starts again from the first.
    return Array.from({ length: list.length ? n : 0 }, (_, i) => mixed[i % mixed.length]);
  }
  /* A horde out of all the cards there are (horde-cards.js). It is in one mood, which most of its
   * cards go with, and a few others come along. How many of each, how many tokens and how soon
   * it reveals more change a little too. All of it comes from the luck of the game. */
  const LEAN = { cards: [0.55, 0.8], tokens: [0.1, 0.35], share: 0.04 };
  function gather(it, deck, set, wished) {
    const last = it.game.horde?.mood,
      mood = wished || it.random(Object.keys(deck.moods).filter((name) => name !== last)),
      between = ([low, high]) => low + ((high - low) * it.random(Array.from({ length: 11 }, (_, i) => i))) / 10,
      push = deck.moods[mood],
      fits = ({ moods }) => moods.includes(mood),
      token = ({ def }) => deck.kinds[def].token,
      plain = ({ def }) => deck.kinds[def].plain,
      /* Two that are never in the same horde, and which one stays out is drawn. One copies what
       * enters, and there cannot be two of the same legend. The other leaves a Zombie for each
       * that dies, and with one that is cast again as long as there is a Zombie it never ends. */
      isOut = [
        [(line) => plain(line) === "Necroduality", ({ def }) => /^Legendary/.test(deck.kinds[def].faces[0].type)],
        [(line) => plain(line) === "Open the Graves", (line) => !!RULES[plain(line)]?.rises],
      ].map((pair) => it.random(pair)),
      pool = deck.list.filter((line) => !isOut.some((out) => out(line))),
      chosen = [],
      // So many of these lines, no more than there may be of each, the ones of its mood first.
      take = (lines, many, { most = Infinity } = {}) => {
        const all = lines.flatMap((line) => Array(Math.min(line.n, most)).fill(line)),
          taken = pick(it, all, Math.min(all.length, Math.max(0, many)));
        chosen.push(...taken);
        return taken.length;
      },
      light = pool.filter(({ weight }) => weight <= Math.min(2, set.weight)),
      heavy = pool.filter(({ weight }) => weight > 2),
      cards = light.filter((line) => !token(line)),
      kinds = light.filter((line) => token(line) && line.moods.some(Boolean)),
      zombies = it.some(
        light.filter((line) => token(line) && line.n && !kinds.includes(line)),
        2,
      );

    // The heaviest: about a third of them are tokens, more among the giants.
    for (let i = 0; i < set.bosses; i++) {
      const left = heavy.filter((line) => chosen.filter((one) => one === line).length < line.n),
        want = it.random([0, 1, 2, 3, 4, 5]) < (mood === "giants" ? 3 : 2),
        some = left.filter((line) => !!token(line) === want),
        near = some.filter(fits),
        from = near.length && it.random([0, 1, 2]) ? near : some.length ? some : left;
      if (from.length) chosen.push(it.random(from));
    }

    const share = set.share + push + LEAN.share * (it.random([0, 1, 2, 3, 4]) / 2 - 1),
      many = Math.max(0, Math.round(set.cards * (1 - share)) - chosen.filter((line) => !token(line)).length),
      own = take(cards.filter(fits), Math.round(many * between(LEAN.cards))),
      others = take(
        cards.filter((line) => !fits(line)),
        many - own,
        { most: 1 },
      );
    take(
      cards.filter((line) => !chosen.includes(line)),
      many - own - others,
    );
    take(kinds.filter(fits), Math.round((set.cards - chosen.length) * between(LEAN.tokens)));
    // The rest are Zombies, as two people have drawn them.
    const [first, second = first] = zombies,
      rest = set.cards - chosen.length,
      few = Math.round(rest * between([0.2, 0.5]));
    for (let i = 0; i < rest; i++) chosen.push(i < few ? second : first);
    return {
      mood,
      grow:
        set.grow && set.grow + it.random(push > 0.03 ? [-1, -1, 0, 0] : push < -0.03 ? [0, 0, 1, 1] : [-1, 0, 0, 1]),
      made: { ...deck.made, Zombie: first.def },
      chosen: chosen.map(({ def }) => def),
      leads: new Set(cards.filter(fits).map(({ def }) => def)),
    };
  }
  function sit(it, deck, set, wished) {
    if (deck.kinds) return seat(it, deck, set, gather(it, deck, set, wished));
    // A game from before there were moods keeps the horde it had.
    const copies = (fits) => deck.list.flatMap((line) => (fits(line) ? Array(line.n).fill(line.def) : [])),
      isHeavy = ({ weight }) => weight > 2,
      isToken = (def) => deck.defs[def].token,
      bosses = pick(it, copies(isHeavy), Math.min(set.bosses, copies(isHeavy).length)),
      light = copies((line) => line.weight <= Math.min(2, set.weight)),
      // What is left for each kind once the bosses have their places.
      left = (wanted, kind) => Math.max(0, wanted - bosses.filter(kind).length),
      others = light.filter((def) => !isToken(def)),
      many = Math.min(
        others.length,
        left(Math.round(set.cards * (1 - set.share)), (def) => !isToken(def)),
      ),
      chosen = [...bosses, ...pick(it, others, many)];
    chosen.push(...pick(it, light.filter(isToken), Math.max(0, set.cards - chosen.length)));
    seat(it, deck, set, { chosen, made: deck.made });
  }
  // What was chosen, shuffled and at the table.
  function seat(it, deck, set, { chosen, made, mood, grow, leads }) {
    // Of a horde drawn from many cards, the game only has to know the ones that came.
    const defs = !deck.kinds
      ? deck.defs
      : Object.fromEntries([...new Set([...chosen, ...Object.values(made)])].map((def) => [def, deck.kinds[def]]));
    const list = [...new Set(chosen)].map((def) => ({ def, n: chosen.filter((other) => other === def).length }));
    const [seed, luck] = Random.below(2 ** 32, it.game.luck),
      own = Game.start(
        { defs, list: list.map((line) => ({ ...line, zone: "library" })) },
        { seed, options: { hand: 0, life: 0 } },
      ),
      name = (id) => id.replace("c", "h"),
      mine = Object.values(own.cards).map((card) => [name(card.id), { ...card, id: name(card.id), seat: HORDE }]);
    const { zones, ...rest } = own.seats[0],
      heavy = new Set(deck.list.filter(({ weight }) => weight > 2).map(({ def }) => def)),
      // The heaviest go under the first cards.
      calm = zones.library.filter((id) => !heavy.has(own.cards[id].def)).slice(0, set.calm),
      library = [...calm, ...zones.library.filter((id) => !calm.includes(id))].map(name);
    // The first card that it casts is one of its mood.
    if (leads) {
      const defOfOwn = (id) => own.cards[id.replace("h", "c")].def,
        first = library.findIndex((id) => !defs[defOfOwn(id)].token),
        lead = library.findIndex((id) => leads.has(defOfOwn(id)));
      if (lead > first) [library[first], library[lead]] = [library[lead], library[first]];
    }
    it.put({
      luck,
      defs: { ...it.game.defs, ...defs },
      cards: {
        ...Object.fromEntries(Object.entries(it.game.cards).filter(([, card]) => card.seat !== HORDE)),
        ...Object.fromEntries(mine),
      },
      seats: [it.game.seats[PERSON], { ...rest, zones: { ...zones, library } }],
      horde: {
        deck: deck.kinds ? deck : { list: deck.list, made: deck.made },
        made,
        set,
        ...(mood && { mood, grow }),
        on: false,
        turns: 0,
        dealt: 0,
        queue: [],
        combat: null,
        held: [],
        again: null,
      },
    });
    it.say("sit", { n: chosen.length });
  }

  /* ---- What follows from anything that was done ---- */

  function events(before, game, told) {
    const were = new Map(before.seats.flatMap((_, seat) => on(before, seat).map((one) => [one.id, one]))),
      are = new Map(game.seats.flatMap((_, seat) => on(game, seat).map((one) => [one.id, one]))),
      buried = new Set(told.filter((line) => line.what === "gone" && line.zone === "graveyard").map((line) => line.id));
    for (const { zones } of game.seats) for (const id of zones.graveyard) buried.add(id);
    return {
      enters: [...are.values()].filter((one) => !were.has(one.id)),
      dies: [...were.values()].filter(
        (one) => !are.has(one.id) && buried.has(one.id) && Cards.has(one.type, "Creature"),
      ),
      leaves: [...were.values()].filter((one) => !are.has(one.id)),
      // With the zone that each one was cast from.
      cast: told.flatMap((line) => (line.what === "cast" ? [{ ...oneOf(game, line.id, HORDE), from: line.zone }] : [])),
      sacrificed: told
        .flatMap((line) => (line.what === "move" && line.sacrifice ? line.ids : []))
        .flatMap((id) => (Cards.has(were.get(id)?.type || "", "Creature") ? [were.get(id)] : [])),
      wasted: on(game, PERSON, "graveyard").filter((one) => !before.seats[PERSON].zones.graveyard.includes(one.id)),
      milled: on(game, HORDE, "graveyard").filter((one) => before.seats[HORDE]?.zones.library.includes(one.id)),
      dug: on(before, HORDE, "graveyard").filter((one) => !game.seats[HORDE].zones.graveyard.includes(one.id)),
    };
  }
  function triggers(before, game, happened) {
    const steps = [];
    steps.push(
      ...own(
        game,
        "enters",
        happened.enters.flatMap((one) => (one.mine ? [one.id] : [])),
      ),
    );
    // Those that leave see what left with them.
    const watching = {
      enters: [game, happened.enters],
      cast: [game, happened.cast],
      anyCast: [game, happened.anyCast],
      theirCast: [game, happened.theirCast],
      wasted: [game, happened.wasted],
      milled: [game, happened.milled],
      sacrificed: [before, happened.sacrificed],
      dug: [before, happened.dug],
      dies: [before, happened.dies],
      leaves: [before, happened.leaves],
    };
    for (const [when, [state, all]] of Object.entries(watching)) {
      if (!all.length) continue;
      for (const id of hordeOf(state)?.zones.battlefield || []) {
        const seen = ruleOf(state, id)?.seen?.[when];
        if (!seen) continue;
        const ones = all.filter((one) => !seen.who || seen.who(one, id, (word) => can(state, one.id, word))),
          n = seen.power ? Number(view.strength(state, id)?.[0]) || 0 : ones.length,
          ids = when === "enters" && { ids: ones.map((one) => one.id) };
        if (ones.length) steps.push({ do: "trigger", id, name: defOf(state, id).plain, when, n, ...ids });
      }
    }
    // One that hears it from the graveyard.
    if (happened.cast.length)
      for (const id of hordeOf(game).zones.graveyard) {
        const lies = ruleOf(game, id)?.lies;
        if (lies && happened.cast.some(lies.who)) steps.push({ do: "trigger", id, name: defOf(game, id).plain, when: "lies" });
      }
    for (const { id, mine, token } of happened.dies)
      if (!mine || token) continue;
      else if (can(before, id, "undying") && !before.cards[id].counters[PLUS]) steps.push({ do: "return", id });
      else if (can(before, id, "persist") && !before.cards[id].counters[MINUS])
        steps.push({ do: "return", id, less: 1 });
    return steps;
  }

  // Steps that only say what comes next, opened when their time comes.
  const OPENS = {
    hand: (game) => hordeOf(game).zones.hand.map((id) => ({ do: "cast", id, from: "hand" })),
    graveyard: (game) => [
      ...hordeOf(game).zones.graveyard.flatMap((id) =>
        returns(game, id) || ruleOf(game, id)?.rises?.(lookAt(game)) ? [{ do: "cast", id, from: "graveyard" }] : [],
      ),
      ...own(game, "digs", hordeOf(game).zones.battlefield),
    ],
    reveal: (game, step) => (hordeOf(game).zones.library.length ? [step] : []),
    attack: (game, step) => (attackersOf(game).length ? [step] : []),
    block: (game, step) => (game.horde.combat?.attackers.length ? [step] : []),
    damage: (game, step) => (game.horde.combat?.attackers.length ? [step] : []),
    cast: (game, step) => (hordeOf(game).zones[step.from].includes(step.id) ? [step] : []),
    resolve: (game, step) => (hordeOf(game).zones.stack.includes(step.id) ? [step] : []),
    return: (game, step) => (hordeOf(game).zones.graveyard.includes(step.id) ? [step] : []),
  };
  function open(it) {
    for (;;) {
      const [step, ...rest] = it.game.horde.queue,
        steps = step && OPENS[step.do]?.(it.game, step);
      if (!steps || steps[0] === step) return;
      it.horde({ queue: [...steps, ...rest] });
    }
  }

  function after(step, record, before) {
    if (!step.game.horde) return step;
    const it = workOn(step.game);
    it.told.push(...step.told);
    if (record.type === "restart" || record.type === "swap") {
      const { deck, set } = it.game.horde;
      sit(it, deck.kinds ? deck : { ...deck, defs: it.game.defs }, set);
      return { game: it.game, told: it.told };
    }
    if (it.game.step === "opening" || record.do === "sit") return step;
    tidy(it);
    // What has no toughness left dies at once, and others may go with it.
    for (;;) {
      const gone = hordeOf(it.game).zones.battlefield.filter(
        (id) => isCreature(it.game, id) && toughness(it.game, id) <= 0 && toughness(it.game, id) != null,
      );
      if (!gone.length) break;
      it.move(gone, "graveyard");
    }
    // It waits for as many turns of the person as it was told, whatever more of them there are.
    if (!it.game.horde.turns && step.told.some(({ what, extra }) => what === "turn" && extra)) it.horde({ late: (it.game.horde.late || 0) + 1 });
    const { horde, seats } = it.game;
    // One that was being cast again goes to exile wherever it was sent.
    if (horde.again && !seats[HORDE].zones.stack.includes(horde.again)) {
      if (seats[HORDE].zones.graveyard.includes(horde.again)) it.move([horde.again], "exile");
      it.horde({ again: null });
    }
    // One that left is not kept any more, even if it comes back.
    const were = hordeOf(before)?.zones.battlefield || [],
      held = horde.held.filter((id) => it.here(id, HORDE) || !were.includes(id));
    if (held.length < horde.held.length) it.horde({ held });
    // One that regenerates leaves the combat, and who it blocked stays blocked.
    const left = horde.combat ? step.told.flatMap(({ what, ids }) => (what === "regenerated" ? ids : [])) : [];
    if (left.length)
      it.horde({ combat: { ...horde.combat, attackers: horde.combat.attackers.filter((id) => !left.includes(id)), away: [...(horde.combat.away || []), ...left] } });
    if (horde.combat) {
      const { combat } = it.game.horde,
        still = (id) => it.here(id),
        // One that changed sides is not attacking any more.
        attacks = (id) => it.here(id, HORDE);
      if (!combat.attackers.every(attacks) || !Object.values(combat.blocks).flat().every(still))
        it.horde({
          combat: {
            ...combat,
            attackers: combat.attackers.filter(attacks),
            blocks: Object.fromEntries(Object.entries(combat.blocks).filter(([id]) => attacks(id))),
          },
        });
    }
    const happened = events(before, it.game, it.told),
      byPerson = record.type === "horde" || record.type === "turn" ? 0 : Math.max(0, it.game.spells - before.spells);
    happened.theirCast = Array(byPerson).fill({ type: "" });
    happened.anyCast = [...happened.cast, ...happened.theirCast];
    const steps = triggers(before, it.game, happened);
    if (steps.length) it.first(...steps);
    open(it);
    return { game: it.game, told: it.told };
  }
  // The tokens of its deck are tokens on the battlefield, and nothing anywhere else.
  function tidy(it) {
    const { cards, defs, seats } = it.game,
      gone = [];
    const isToken = (id) => !cards[id].token && defs[cards[id].def].token;
    const real = seats.flatMap(({ zones }) => zones.battlefield.filter(isToken));
    if (real.length)
      it.put({ cards: { ...cards, ...Object.fromEntries(real.map((id) => [id, { ...cards[id], token: true }])) } });
    for (const zone of ["hand", "graveyard", "exile", "command", "stack", "sideboard"])
      for (const id of hordeOf(it.game).zones[zone]) if (isToken(id)) gone.push([id, zone]);
    if (!gone.length) return;
    const left = { ...it.game.cards },
      zones = { ...hordeOf(it.game).zones };
    for (const [id, zone] of gone) {
      delete left[id];
      it.say("gone", { id, zone, seat: HORDE });
    }
    for (const zone of new Set(gone.map(([, zone]) => zone))) zones[zone] = zones[zone].filter((id) => left[id]);
    it.put({ cards: left, seats: it.game.seats.map((seat, n) => (n === HORDE ? { ...seat, zones } : seat)) });
  }

  // The turn of the person, with the horde at the table: one that it does not play before.
  function turn(game, record) {
    if (!game.horde) return Game.act(game, record);
    const it = workOn(game);
    it.turn(PERSON);
    return { game: it.game, told: it.told };
  }
  function play(game, record) {
    const it = workOn(game);
    if (OTHERS[record.do]) OTHERS[record.do](it, record);
    else {
      const [step, ...queue] = game.horde?.queue || [];
      if (!STEPS[record.do] || step?.do !== record.do) throw Error("The horde does not do that now: " + record.do);
      it.horde({ queue });
      STEPS[record.do](it, step, record);
    }
    return { game: it.game, told: it.told };
  }

  /* ---- What the page asks ---- */

  // The blocks being made, without the attackers and the blockers that left meanwhile.
  function standing(game, blocks) {
    const attackers = game.horde.combat?.attackers || [],
      [own, its] = game.seats.map(({ zones }) => zones.battlefield);
    return Object.fromEntries(
      Object.entries(blocks)
        .filter(([id]) => attackers.includes(id) && its.includes(id))
        .map(([id, by]) => [id, by.filter((each) => own.includes(each))])
        .filter(([, by]) => by.length),
    );
  }
  const act = (step) => ({ type: "horde", ...step });
  const blockersOf = (game) =>
    Combat.blockersOf(game, game.horde.combat.attackers, game.seats[PERSON].zones.battlefield, view);
  // What the combat leads to with these blocks, or with the ones that were made.
  function foresee(game, blocks) {
    const { combat } = game.horde,
      here = (id) => game.seats.some(({ zones }) => zones.battlefield.includes(id)),
      made = Object.entries(blocks || combat.blocks).filter(([, by]) => by.length);
    // One that was blocked stays blocked when nobody that blocked it is still there.
    const out = Combat.predict(
        game,
        combat.attackers,
        Object.fromEntries(made.map(([id, by]) => [id, by.filter((one) => here(one) && !combat.away?.includes(one))])),
        view,
      ),
      // What blocking them costs is lost before the damage, and counts until it is.
      cost = game.horde.queue[0]?.do === "block" ? made.map(([id]) => ruleOf(game, id)?.afflict || 0) : [];
    return { ...out, life: cost.reduce((sum, n) => sum + n, out.life) };
  }
  function next(game) {
    if (!game.horde || game.step === "opening" || outcome(game)) return null;
    const [step] = game.horde.queue;
    if (!step) return null;
    if (step.do === "ask") {
      const { kind, n, name, id } = step,
        ids =
          kind === "discard"
            ? game.seats[PERSON].zones.hand
            : lookAt(game)
                .creatures(PERSON)
                .map((one) => one.id);
      // With no more than what is asked for there is nothing to choose.
      return ids.length <= n ? { action: act({ do: "answer", ids }) } : { ask: { kind, n, ids, name, id } };
    }
    if (step.do === "block")
      return {
        ask: { kind: "block", attackers: game.horde.combat.attackers, can: blockersOf(game) },
        action: act({ do: "block", blocks: {} }),
      };
    if (step.do === "damage") {
      const result = foresee(game);
      return result.unknown.length
        ? { ask: { kind: "number", unknown: result.unknown } }
        : { ask: { kind: "damage", result }, action: act({ do: "damage" }) };
    }
    return { action: act(step) };
  }
  // What the button of the next turn does: the horde plays between two turns of the person.
  function pass(game) {
    const { horde } = game;
    // One more turn of the person comes before the one of the horde.
    return horde && !horde.on && !game.extra && game.turn >= horde.set.prep + (horde.late || 0) && !outcome(game) ? act({ do: "wake" }) : { type: "turn" };
  }
  // A creature of the person that can be sent at it. One that is tapped has already attacked,
  // or was used for something else.
  const ready = (game, id) => !game.cards[id].tapped && !!view.strength(game, id);
  // Where in the record its last turn started, to go back over all of it.
  function turnStart(record) {
    for (let n = record.at - 1; n >= 0; n--) if (record.toldAt(n).some((line) => line.what === "wake")) return n;
    return null;
  }

  const pictureOf = (id, size) => `https://cards.scryfall.io/${size}/front/${id[0]}/${id[1]}/${id}.jpg`;
  /* From the cards as Scryfall gives them to what `sit` takes: every kind of card there is, and
   * the tokens that they make. Whoever plays with no connection may have an older file of
   * cards, and plays with the ones that are in it. */
  function deckOf(name, found) {
    const kinds = {},
      list = [],
      made = {},
      { makes, moods: all } = HORDES[name],
      cards = new Map(found.map((one) => [one.set + one.collector_number, one]));
    for (const { set, number, n, weight, moods, as, ...line } of HORDES[name].list) {
      const card = cards.get(set + number);
      if (!card) continue;
      const image_uris = card.image_uris || {
          normal: pictureOf(card.id, "normal"),
          large: pictureOf(card.id, "large"),
        },
        print = { ...card, image_uris },
        def = Abilities.mark(Cards.define({ english: print, prints: [print], printIndex: 0 }), card);
      kinds[def.key] = def;
      if (n) list.push({ def: def.key, n, weight, moods });
      if (makes.includes(as || line.name)) made[as || line.name] ||= def.key;
    }
    if (!made.Zombie) throw Error("The Zombies are missing");
    return { kinds, list, made, moods: all };
  }
  // The kinds of card of the horde of a game, for their pictures to come before they do.
  const kindsOf = (game) =>
    [
      ...new Set([...hordeOf(game).zones.library.map((id) => game.cards[id].def), ...Object.values(game.horde.made)]),
    ].map((def) => game.defs[def]);

  const api = {
    PERSON,
    HORDE,
    LEVELS,
    levelsFor,
    HORDES,
    deckOf,
    kindsOf,
    next,
    pass,
    ready,
    outcome,
    foresee,
    blockersOf,
    strengthOf,
    standing,
    threatOf,
    keptBy,
    turnStart,
    view,
    // What the engine is given: actions of its own, and what it does after any action.
    mode: { actions: { horde: play, turn }, after },
  };
  Game.extend?.(api.mode);
  return api;
});
