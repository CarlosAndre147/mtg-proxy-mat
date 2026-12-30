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
  );
  if (node) module.exports = api;
  else root.PlayHorde = api;
})(globalThis, function (Game, Cards, Random, Abilities, Combat, List) {
  "use strict";
  const { RULES, HORDES } = List;
  const PERSON = 0,
    HORDE = 1,
    PLUS = "+1/+1";

  /* What makes it harder:
   *   prep     turns of the person before its first one
   *   cards    how many it has, and `share`, how many of them are tokens
   *   plays    how many cards that are not tokens it plays in a turn
   *   grow     in its first turns it reveals one card at most, after this many two, then
   *            three; 0 for no limit, which is the rule it was invented with
   *   weight   1 for creatures that one creature can stop, 2 for larger ones too
   *   bosses   how many of the heaviest cards, and `calm`, how many cards come before them
   * With a commander there are 40 lives and more cards to draw, and it can be stronger. */
  const ORIGINAL = { prep: 3, cards: 100, share: 0.6, plays: 1, grow: 0, weight: 2, bosses: 17, calm: 0 },
    LEVELS = {
      commander: {
        easy: { ...ORIGINAL, prep: 4, cards: 40, grow: 4, weight: 1, bosses: 0 },
        normal: { ...ORIGINAL, prep: 4, cards: 60, grow: 4, bosses: 3, calm: 30 },
        hard: { ...ORIGINAL, cards: 70, grow: 3, bosses: 5, calm: 25 },
        original: ORIGINAL,
      },
      plain: {
        easy: { ...ORIGINAL, prep: 5, cards: 30, grow: 5, weight: 1, bosses: 0 },
        normal: { ...ORIGINAL, prep: 4, cards: 30, grow: 5, bosses: 1, calm: 15 },
        hard: { ...ORIGINAL, cards: 40, grow: 4, bosses: 2, calm: 20 },
        original: ORIGINAL,
      },
    };
  const levelsFor = (game) => LEVELS[game.list.some((line) => line.zone === "command") ? "commander" : "plain"];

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
    if (!all.length || !hordeOf(game).zones.battlefield.includes(id)) return [];
    const one = oneOf(game, id, HORDE);
    return all.filter((giver) => (giver.itself || giver.id !== id) && giver.who(one));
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
        here: (id, seat) =>
          seat == null
            ? now.seats.some(({ zones }) => zones.battlefield.includes(id))
            : now.seats[seat].zones.battlefield.includes(id),
        counters: (id, kind) => now.cards[id]?.counters[kind] || 0,
        hand: () => hordeOf(now).zones.hand,
        handOfPerson: () => now.seats[PERSON].zones.hand,
        // The creatures of the person that the horde can point at, or its own if there is none.
        targets() {
          const black = { colors: ["B"], face: { type: "Creature — Zombie" } },
            open = it.look.creatures(PERSON).filter(({ id }) => {
              const words = view.words(now, id);
              return !words.includes("hexproof") && !words.includes("shroud") && !Combat.guarded({ words }, black);
            });
          return (open.length ? open : it.look.creatures()).map((one) => one.id);
        },

        mill: (n) => it.do({ type: "mill", n, seat: HORDE }),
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
          ),
        destroy(ones) {
          const open = ones.filter(({ id }) => !can(now, id, "indestructible")).map((one) => one.id),
            shielded = open.filter((id) => it.counters(id, "shield"));
          if (shielded.length) it.do({ type: "count", ids: shielded, kind: "shield", by: -1 });
          it.sacrifice(open.filter((id) => !shielded.includes(id)));
        },
        count(id, kind, by) {
          if (!it.here(id)) return;
          it.do({ type: "count", ids: [id], kind, by });
          if (it.here(id, PERSON) && toughness(now, id) != null && toughness(now, id) <= 0) it.sacrifice([id]);
        },
        make(name, n, { tapped = false } = {}) {
          const key = now.horde.made[name];
          if (n < 1 || !key) return;
          it.as(HORDE, { type: "create", key, n, tapped });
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
        turn(seat) {
          it.put({ active: (seat || now.seats.length) - 1 });
          it.do({ type: "turn" });
          it.put({ active: PERSON });
        },
        // Together: what each one counts, it counts before any of them moves.
        enter(ids, { tapped, counters } = {}) {
          const { spells } = now,
            each = ids.map((id) => {
              const rule = ruleOf(now, id),
                plus = rule?.counters?.(it.look) || 0;
              return { id, tapped: tapped || !!rule?.tapped, plus: plus + (counters || 0) };
            });
          for (const { id, tapped } of each) it.move([id], "battlefield", { seat: HORDE, tapped });
          for (const { id, plus } of each) if (plus) it.do({ type: "count", ids: [id], kind: PLUS, by: plus });
          it.put({ spells });
        },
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
      if (hordeOf(it.game).zones[from].includes(id)) cast(it, id, from === "graveyard");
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
    trigger(it, { id, name, when, n = 1 }) {
      Object.assign(it, { id, name });
      it.say("trigger", { id, name, when, n });
      const rule = RULES[name];
      (rule[when] || rule.seen[when].does)(it, { id, n });
    },
    // Undying.
    return(it, { id }) {
      if (hordeOf(it.game).zones.graveyard.includes(id)) it.enter([id], { counters: 1 });
    },
    attack(it) {
      const ids = attackersOf(it.game);
      if (!ids.length) return;
      it.do({ type: "tap", ids: ids.filter((id) => !can(it.game, id, "vigilance")), on: true });
      // Those that the attack itself tapped, for the table to tell them from the others.
      it.horde({ combat: { attackers: ids, blocks: {} }, tired: ids });
      it.first({ do: "block" }, { do: "damage" });
      it.first(...own(it.game, "attacks", ids));
      it.say("attack", { ids });
    },
    block(it, _, { blocks = {} }) {
      const { combat } = it.game.horde,
        kept = Object.entries(blocks).filter(([id, by]) => combat.attackers.includes(id) && by.length);
      it.horde({ combat: { ...combat, blocks: Object.fromEntries(kept) } });
      it.say("block", { blocks: it.game.horde.combat.blocks });
    },
    damage(it, _, { result }) {
      const out = result || foresee(it.game),
        by = (out.gain || 0) - (out.life || 0);
      if (by) it.do({ type: "life", by, seat: PERSON });
      if (out.poison) it.do({ type: "player", kind: "poison", by: out.poison, seat: PERSON });
      for (const [id, kinds] of Object.entries(out.counters || {}))
        for (const [kind, by] of Object.entries(kinds)) if (it.here(id)) it.do({ type: "count", ids: [id], kind, by });
      it.horde({ combat: null });
      const hit = Object.keys(out.hits || {}).filter((id) => it.here(id, HORDE));
      it.first(...own(it.game, "hits", hit));
      it.sacrifice(out.dies || []);
      it.say("combat", { life: out.life || 0, dies: out.dies || [] });
    },
    // The end of its turn is the start of the person's.
    end(it) {
      it.horde({ on: false, combat: null });
      it.say("sleep");
      it.turn(PERSON);
    },
  };
  function cast(it, id, again = false) {
    it.move([id], "stack", { seat: HORDE });
    if (again) it.horde({ again: id });
    it.first({ do: "resolve", id });
    it.say("cast", { id });
  }
  const own = (game, when, ids) =>
    ids.flatMap((id) => (ruleOf(game, id)?.[when] ? [{ do: "trigger", id, name: defOf(game, id).plain, when }] : []));

  // The ones that come from the person.
  const OTHERS = {
    // `deck` comes from `deckOf`; the rest says how hard it is.
    sit(it, { deck, set }) {
      sit(it, deck, { ...levelsFor(it.game).normal, ...set });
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
      const { plays, grow } = it.game.horde.set,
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
      RULES[step.name].answered(it, ids);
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
      if (many) it.do({ type: "mill", n: many, seat: HORDE });
      it.horde({ dealt: it.game.horde.dealt + many });
      // The combat is over with the blows, and what follows it is the second main.
      if (attack) it.do({ type: "phase", to: "second" });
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
  function sit(it, deck, set) {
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
    const list = [...new Set(chosen)].map((def) => ({ def, n: chosen.filter((other) => other === def).length }));
    const [seed, luck] = Random.below(2 ** 32, it.game.luck),
      own = Game.start(
        { defs: deck.defs, list: list.map((line) => ({ ...line, zone: "library" })) },
        { seed, options: { hand: 0, life: 0 } },
      ),
      name = (id) => id.replace("c", "h"),
      mine = Object.values(own.cards).map((card) => [name(card.id), { ...card, id: name(card.id), seat: HORDE }]);
    const { zones, ...seat } = own.seats[0],
      heavy = new Set(deck.list.filter(isHeavy).map(({ def }) => def)),
      // The heaviest go under the first cards.
      calm = zones.library.filter((id) => !heavy.has(own.cards[id].def)).slice(0, set.calm),
      library = [...calm, ...zones.library.filter((id) => !calm.includes(id))].map(name);
    it.put({
      luck,
      defs: { ...it.game.defs, ...deck.defs },
      cards: {
        ...Object.fromEntries(Object.entries(it.game.cards).filter(([, card]) => card.seat !== HORDE)),
        ...Object.fromEntries(mine),
      },
      seats: [it.game.seats[PERSON], { ...seat, zones: { ...zones, library } }],
      horde: {
        deck: { list: deck.list, made: deck.made },
        made: deck.made,
        set,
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
      cast: told.flatMap((line) => (line.what === "cast" ? [oneOf(game, line.id, HORDE)] : [])),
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
      dies: [before, happened.dies],
    };
    for (const [when, [state, all]] of Object.entries(watching)) {
      if (!all.length) continue;
      for (const id of hordeOf(state)?.zones.battlefield || []) {
        const seen = ruleOf(state, id)?.seen?.[when];
        if (!seen) continue;
        const n = all.filter((one) => !seen.who || seen.who(one, id)).length;
        if (n) steps.push({ do: "trigger", id, name: defOf(state, id).plain, when, n });
      }
    }
    for (const { id, mine, token } of happened.dies)
      if (mine && !token && can(before, id, "undying") && !before.cards[id].counters[PLUS])
        steps.push({ do: "return", id });
    return steps;
  }

  // Steps that only say what comes next, opened when their time comes.
  const OPENS = {
    hand: (game) => hordeOf(game).zones.hand.map((id) => ({ do: "cast", id, from: "hand" })),
    graveyard: (game) =>
      hordeOf(game).zones.graveyard.flatMap((id) =>
        Game.faceOf(game, game.cards[id]).abilities?.includes("flashback")
          ? [{ do: "cast", id, from: "graveyard" }]
          : [],
      ),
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
      sit(it, { ...it.game.horde.deck, defs: it.game.defs }, it.game.horde.set);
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
    if (horde.combat) {
      const { combat } = it.game.horde,
        still = (id) => it.here(id),
        // One that changed sides is not attacking any more.
        attacks = (id) => it.here(id, HORDE);
      if (!combat.attackers.every(attacks) || !Object.values(combat.blocks).flat().every(still))
        it.horde({
          combat: {
            attackers: combat.attackers.filter(attacks),
            blocks: Object.fromEntries(Object.entries(combat.blocks).filter(([id]) => attacks(id))),
          },
        });
    }
    const happened = events(before, it.game, it.told),
      byPerson = record.type === "horde" || record.type === "turn" ? 0 : Math.max(0, it.game.spells - before.spells);
    happened.anyCast = [...happened.cast, ...Array(byPerson).fill({ type: "" })];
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
    return Combat.predict(
      game,
      combat.attackers,
      Object.fromEntries(made.map(([id, by]) => [id, by.filter(here)])),
      view,
    );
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
    return horde && !horde.on && game.turn >= horde.set.prep && !outcome(game) ? act({ do: "wake" }) : { type: "turn" };
  }
  // A creature of the person that can be sent at it. One that is tapped has already attacked,
  // or was used for something else.
  const ready = (game, id) => !game.cards[id].tapped && !!view.strength(game, id);
  // Where in the record its last turn started, to go back over all of it.
  function turnStart(record) {
    for (let n = record.at - 1; n >= 0; n--) if (record.toldAt(n).some((line) => line.what === "wake")) return n;
    return null;
  }

  /* From the cards as Scryfall gives them to what `sit` takes. The tokens that the cards
   * make are the ones of the deck. */
  function deckOf(name, found) {
    const defs = {},
      list = [],
      made = {};
    for (const line of HORDES[name].list) {
      const card = found.find((one) => one.set === line.set && one.collector_number === line.number);
      if (!card) throw Error(`${line.name} is missing`);
      const def = Abilities.mark(Cards.define({ english: card, prints: [card], printIndex: 0 }), card);
      defs[def.key] = def;
      list.push({ def: def.key, n: line.n, weight: line.weight });
      if (def.token) made[line.name] = def.key;
    }
    return { defs, list, made };
  }

  const api = {
    PERSON,
    HORDE,
    LEVELS,
    levelsFor,
    HORDES,
    deckOf,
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
