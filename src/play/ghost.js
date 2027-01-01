/* The ghost: opponents nobody sees, who counter a spell, kill a creature or sweep the table
 * now and then. Each one has colours, a deck with as many answers as real ones have
 * (ghost-odds.js), lands, and the answers it is holding; so it has more to say as the turns
 * go by, and nothing to say when it is out of cards or of mana.
 *
 * What it does is asked and not done. The question waits in `ghost.asks` without stopping
 * the game, and the person answers yes, no, or yes to some of the cards; the next turn takes
 * yes for an answer. What cannot be hit is already left out (keywords.js).
 *
 * All of it is in the game and comes from its own luck: undoing brings the hand of the ghost
 * back, and with or without a ghost the same seed shuffles the deck the same way. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports,
    api = factory(
      node ? require("./random.js") : root.PlayRandom,
      node ? require("./cards.js") : root.PlayCards,
      node ? require("./game.js") : root.PlayGame,
      node ? require("./keywords.js") : root.PlayKeywords,
      node ? require("./ghost-odds.js") : root.PlayGhostOdds,
      node ? require("./ghost-cards.js") : root.PlayGhostCards,
    );
  if (node) module.exports = api;
  else root.PlayGhost = api;
})(globalThis, function (Random, Cards, Game, Keywords, Odds, Pool) {
  "use strict";
  const { KINDS, LEVELS, USED } = Odds,
    TYPES = { c: "Creature", a: "Artifact", e: "Enchantment", w: "Planeswalker", l: "Land" },
    COLORS = { W: "white", U: "blue", B: "black", R: "red", G: "green" };

  /* ---- Choices, not measures ---- */

  const REST = 3, // turns after a sweeper before there can be another
    A_TURN = 2, // answers in one turn that ask something, the sweeper and the attack aside
    // How often it takes the greatest threat, the second and the third.
    AIM = { easy: [0.5, 0.3, 0.2], normal: [0.7, 0.2, 0.1], hard: [0.85, 0.1, 0.05] },
    WORTH = 3, // a threat this big is worth a card at any time; less, with two in hand
    SWEEP = 7, // and this much in all, on two or more cards, is worth a sweeper
    GRAVES = 5, // cards in the graveyard that bother someone
    APART = 0x5bd1e995, // keeps its luck away from the one that shuffles the deck
    HELD = 3; // answers in hand when it sits down in the middle of a game

  const formatOf = (game) =>
    Odds.FORMATS[game.options.format]
      ? game.options.format
      : game.list?.some((line) => line.zone === "command")
        ? "commander"
        : "constructed";

  // The ghost while it is changed: a copy of its own, with its luck.
  function draft(ghost) {
    const next = {
      ...ghost,
      rivals: ghost.rivals.map((rival) => ({ ...rival, hand: [...rival.hand] })),
      asks: [...ghost.asks],
    };
    const roll = () => {
      const [n, luck] = Random.next(next.luck);
      next.luck = luck;
      return n;
    };
    return { next, roll, pick: (list) => list[Math.floor(roll() * list.length)] };
  }
  // One of a list, each with its weight.
  function weighed(roll, list, weightOf) {
    let left = roll() * list.reduce((sum, each) => sum + weightOf(each), 0);
    return list.find((each) => (left -= weightOf(each)) < 0) || list.at(-1);
  }

  /* ---- The hand of a rival ---- */

  // The cards of the list are not played equally: most removals and counterspells deal with
  // creatures, and in the fast formats the sweepers are the cheap ones.
  function weightOf(format, fit) {
    const { creature, cheap } = Odds.FORMATS[format],
      wide = fit.filter((card) => card.hits.includes("c")).length;
    return (card) => {
      if (card.kind === "wipe") return card.mana ** -cheap;
      const part = creature[card.kind];
      if (!part || !wide || wide === fit.length) return 1;
      return card.hits.includes("c") ? part / wide : (1 - part) / (fit.length - wide);
    };
  }

  function drawn(it, rival) {
    const deck = Odds.deckOf(it.next.format, rival.colors, it.next.level);
    let left = it.roll();
    const [kind] = Object.entries(deck).find(([, part]) => (left -= part) < 0) || [];
    if (kind === "land") rival.lands++;
    else if (kind === "rock") rival.rocks++;
    else if (kind) {
      const fit = Pool.LIST.filter((card) => card.kind === kind && Pool.fits(card, it.next.format, rival.colors));
      if (fit.length) rival.hand.push(weighed(it.roll, fit, weightOf(it.next.format, fit)).name);
    }
  }
  function sit(it) {
    const { decks } = Odds.FORMATS[it.next.format],
      colors = weighed(it.roll, Object.keys(decks), (each) => decks[each][0]);
    let rival;
    // A hand with no lands, or with nothing else, goes back.
    for (let i = 0; i < 4 && !(rival?.lands >= 2 && rival.lands <= 5); i++) {
      rival = { colors, lands: 0, rocks: 0, mana: 0, spent: 0, hand: [] };
      for (let n = 0; n < 7; n++) drawn(it, rival);
    }
    return rival;
  }
  // A turn of a rival, up to where it has its mana.
  function grow(it, rival) {
    drawn(it, rival);
    if (it.roll() < Odds.EXTRA) drawn(it, rival);
    if (rival.lands) {
      rival.lands--;
      rival.mana++;
    }
    rival.spent = 0;
    if (rival.rocks && rival.mana >= 2) {
      rival.rocks--;
      rival.mana++;
      rival.spent = 2;
    }
  }
  function begin(game, { level = "normal", off = [], seed = game.luck }) {
    const it = draft({
      level,
      off,
      seed,
      format: formatOf(game),
      luck: (seed ^ APART) >>> 0,
      wiped: -REST,
      last: 0,
      rivals: [],
      asks: [],
    });
    for (let i = 0; i < Odds.FORMATS[it.next.format].rivals; i++) it.next.rivals.push(sit(it));
    for (let turn = 1; turn < game.turn; turn++) for (const rival of it.next.rivals) grow(it, rival);
    if (game.turn > 1) for (const rival of it.next.rivals) rival.hand = rival.hand.slice(-HELD);
    return it.next;
  }

  /* ---- What is worth it ---- */

  const typeOf = (game, id) => (game.cards[id].down ? "Creature" : Game.faceOf(game, game.cards[id]).type);
  const is = (type, letter) => Cards.has(type, TYPES[letter]);
  const valueOf = (game, card) => (card.down ? 3 : Game.defOf(game, card).cmc || 0);
  const numberOf = (text) => Math.max(0, parseInt(text, 10) || 0);

  // How much a card on the table bothers the others: what it costs, how hard it hits, what
  // was put into it. A land bothers nobody.
  function threat(game, id) {
    const card = game.cards[id],
      type = typeOf(game, id),
      [power] = Game.strengthOf(game, card) || [];
    if (card.out) return 0;
    const worn = Game.attachedTo(game, id).length * 1.5;
    if (is(type, "c")) return valueOf(game, card) + numberOf(power) + worn + (card.commander ? 2 : 0);
    if (is(type, "l")) return 0;
    if (is(type, "w")) return valueOf(game, card) + 3 + (card.counters.loyalty || 0) / 2;
    return valueOf(game, card) + (card.commander ? 2 : 0) + (card.on ? 0 : 1);
  }

  // Why a card of the ghost does nothing to a card on the table, or null. `aimed` when it
  // points at that one; `mana` is what is left to pay for a ward.
  function saved(game, id, card, { aimed = false, mana = 0 } = {}) {
    const words = Keywords.on(game, id, Game),
      { does } = card,
      own = game.cards[id];
    if (own.out) return "out";
    if (aimed && does !== "sacrifice") {
      for (const word of ["hexproof", "shroud"]) if (words.has(word)) return word;
      for (const word of words) {
        const [name, n] = word.split(" ");
        if (name === "ward" && !(Number(n) <= mana)) return "ward";
      }
    }
    if (aimed ? does !== "sacrifice" : does === "damage")
      for (const word of words)
        if (/^(protection|hexproof) from/.test(word) && (aimed || word.startsWith("protection")))
          if (/from everything/.test(word) || [...card.colors].some((color) => word.includes(COLORS[color])))
            return "protection";
    if (does === "destroy" && words.has("indestructible")) return "indestructible";
    if ((does === "damage" || does === "shrink") && is(typeOf(game, id), "c")) {
      if (does === "damage" && words.has("indestructible")) return "indestructible";
      if (numberOf(Game.strengthOf(game, own)?.[1]) > card.n) return "toughness";
    }
    if (does === "damage" && is(typeOf(game, id), "w") && (own.counters.loyalty || 0) > card.n) return "loyalty";
    return null;
  }
  // Whether it is the kind of card that one deals with.
  function suits(game, id, card) {
    const type = typeOf(game, id),
      own = game.cards[id],
      value = valueOf(game, own);
    if (![...card.hits].some((letter) => TYPES[letter] && is(type, letter))) return false;
    if (card.not && !own.down && Cards.has(type, card.not)) return false;
    if (card.only === "colored" && (own.down || !Game.defOf(game, own).colors.length)) return false;
    return !(card.up != null && value > card.up) && !(card.least != null && value < card.least);
  }

  /* ---- What it wants to do ---- */

  const mine = (game) => game.seats[0].zones;

  // The one it takes: the greatest threat, most of the time.
  function aim(it, game, ids) {
    const by = ids.map((id) => [id, threat(game, id)]).sort((a, b) => b[1] - a[1]),
      [id] = weighed(it.roll, by.slice(0, 3), (each) => AIM[it.next.level][by.indexOf(each)]);
    return id;
  }
  const PLANS = {
    spot(it, game, card, rival) {
      const mana = rival.mana - rival.spent - card.mana,
        // Whoever has two of them does not wait for something better.
        least = rival.hand.filter((name) => Pool.find(name).kind === "spot").length > 1 ? 1 : WORTH,
        fit = mine(game).battlefield.filter(
          (id) => suits(game, id, card) && !saved(game, id, card, { aimed: true, mana }),
        );
      // The person chooses what to sacrifice; the least of them waits to be confirmed.
      if (card.does === "sacrifice")
        return fit.length && fit.every((id) => threat(game, id) >= least)
          ? { ids: [fit.reduce((a, b) => (threat(game, b) < threat(game, a) ? b : a))], among: "battlefield" }
          : null;
      const good = fit.filter((id) => threat(game, id) >= least);
      return good.length ? { ids: [aim(it, game, good)] } : null;
    },
    wipe(it, game, card) {
      const hit = mine(game).battlefield.filter((id) => suits(game, id, card)),
        safe = Object.fromEntries(hit.map((id) => [id, saved(game, id, card)]).filter(([, why]) => why)),
        ids = hit.filter((id) => !safe[id]);
      const sum = ids.reduce((n, id) => n + threat(game, id), 0);
      return { ids, safe, worth: ids.length > 1 && sum >= SWEEP };
    },
    hand(it, game, card) {
      const { hand } = mine(game);
      if (!hand.length) return null;
      if (card.does !== "look") {
        const left = [...hand],
          ids = [];
        // Of the person's choice too: these are only the ones that wait to be confirmed.
        while (left.length && ids.length < card.n) ids.push(...left.splice(Math.floor(it.roll() * left.length), 1));
        return { ids, ...(card.does === "discard" && { among: "hand" }) };
      }
      const fit = hand.filter((id) => {
        const type = typeOf(game, id);
        const letter = Cards.isSpell(type) ? card.hits.includes("i") : false;
        return !is(type, "l") && (letter || suits(game, id, card)) && !(card.up < valueOf(game, game.cards[id]));
      });
      // It looked, and there was nothing to take.
      return fit.length ? { ids: [aim(it, game, fit)] } : { ids: [] };
    },
    hate(it, game, card) {
      const { graveyard } = mine(game);
      if (graveyard.length < GRAVES) return null;
      return { ids: card.hits === "1" ? [aim(it, game, graveyard)] : [...graveyard] };
    },
  };

  function ask(it, game, kind, more) {
    const each = { id: "g" + ++it.next.last, kind, turn: game.turn, ...more };
    it.next.asks.push(each);
    return each;
  }
  const without = (rival, card) => {
    rival.hand.splice(rival.hand.indexOf(card.name), 1);
    rival.spent += card.mana;
  };

  // The turn of the others, after one of the person. `turn` is the number of the one that ended.
  function others(it, game, turn) {
    const { rivals, off, level, format } = it.next,
      { rivals: many, early, life } = Odds.FORMATS[format];
    let asked = 0;
    rivals.forEach((rival, n) => {
      grow(it, rival);
      for (const name of [...rival.hand]) {
        const card = Pool.find(name),
          { kind } = card;
        if (kind === "counter") {
          // The spells of the other opponents meet counterspells too.
          if (many > 1 && card.mana <= rival.mana && it.roll() < 1 - (1 - USED.counter) ** (many - 1))
            without(rival, card);
          continue;
        }
        if (card.mana > rival.mana - rival.spent) continue;
        if (kind === "wipe" && turn - it.next.wiped <= REST) continue;
        const plan = PLANS[kind](it, game, card, rival);
        if (kind === "wipe") {
          // With more people at the table, it may be for what somebody else has.
          if (!(plan.worth || (many > 1 && turn > 3 && it.roll() < 1 - 1 / many)) || it.roll() >= USED.wipe) continue;
          without(rival, card);
          it.next.wiped = turn;
          if (plan.ids.length && !off.includes(kind))
            ask(it, game, kind, { card: name, rival: n, ids: plan.ids, safe: plan.safe });
          continue;
        }
        if (it.roll() >= USED[kind]) continue;
        if (!card.each && it.roll() >= 1 / many) {
          without(rival, card);
          continue;
        }
        if (!plan || off.includes(kind) || asked >= A_TURN) continue;
        without(rival, card);
        asked++;
        const { ids, among } = plan;
        ask(it, game, kind, { card: name, rival: n, ids, ...(among && { among }) });
      }
    });
    if (off.includes("attack")) return;
    const { chance, much } = Odds.pressure(level, turn + early);
    if (it.roll() < chance) {
      const by = Math.round((it.pick(much) * life) / 20);
      if (by) ask(it, game, "attack", { by });
    }
  }

  // Whether somebody stops one of the spells that were just cast.
  function answered(it, game, ids) {
    if (it.next.off.includes("counter") || it.next.asks.some((each) => each.kind === "counter")) return;
    const [id] = ids.sort((a, b) => valueOf(game, game.cards[b]) - valueOf(game, game.cards[a])),
      type = typeOf(game, id),
      value = valueOf(game, game.cards[id]);
    if (Keywords.on(game, id, Game).has("uncounterable")) return;
    // The dear ones meet a counterspell more often than the cheap ones: a choice, sized so that
    // the drafts come out with the counterspells that were measured in them.
    const often = USED.counter * Math.min(2.5, 0.6 + value * 0.4);
    it.next.rivals.some((rival, n) =>
      rival.hand.some((name) => {
        const card = Pool.find(name),
          fits = [...card.hits].some((letter) => (letter === "i" ? Cards.isSpell(type) : is(type, letter)));
        if (card.kind !== "counter" || !fits || card.mana > rival.mana - rival.spent || it.roll() >= often)
          return false;
        without(rival, card);
        return ask(it, game, "counter", { card: name, rival: n, ids: [id] });
      }),
    );
  }

  /* ---- What comes of it ---- */

  const PLACE = { counter: ["stack", "battlefield"], hand: ["hand"], hate: ["graveyard"] };
  // The ones of a question that are still where it reaches them.
  const reached = (game, each, ids = each.ids) =>
    ids.filter((id) => (PLACE[each.kind] || ["battlefield"]).includes(Game.whereIs(game, id)?.zone));
  // What the person may touch to change a question: all it could hit in a sweeper, and in a
  // sacrifice or a discard of theirs, whatever they may give up instead.
  function choices(game, each) {
    const card = Pool.find(each.card),
      { battlefield, hand } = mine(game);
    if (each.among === "hand") return [...hand];
    if (each.among) return battlefield.filter((id) => !game.cards[id].out && suits(game, id, card));
    return reached(game, each, [...each.ids, ...Object.keys(each.safe || {})]);
  }
  // The same answer with one card touched: out or in again, or in the place of another.
  function touched(each, ids, id) {
    if (!each.among) return ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id];
    return ids.includes(id) ? ids : [...ids.slice(ids.length < each.ids.length ? 0 : 1), id];
  }
  const TO = { exile: "exile", bounce: "hand", tuck: "library" };

  // The answer to a question: `ids`, when only some of the cards, or others, are hit.
  function settle(step, each, { ok = true, ids = each.ids, by = each.by } = {}) {
    const card = each.card && Pool.find(each.card),
      say = (more) => step.told.push({ what: "answer", id: each.id, kind: each.kind, ok, ...more });
    if (!ok) return say();
    if (each.kind === "attack") {
      say({ by });
      if (by) step.do({ type: "life", by: -by });
      return;
    }
    const here = reached(step.game, each, ids);
    say({ ids: here });
    // A shield counter goes instead of the card.
    const shielded = card.does === "destroy" ? here.filter((id) => step.game.cards[id].counters.shield) : [];
    if (shielded.length) step.do({ type: "count", ids: shielded, kind: "shield", by: -1 });
    const gone = here.filter((id) => !shielded.includes(id)),
      zone = card.away ? "exile" : TO[card.does] || "graveyard",
      // One that regenerates stays, whether it was the damage or not.
      saved = zone === "graveyard" && !card.final && /^(?:destroy|damage)$/.test(card.does) ? gone.filter((id) => step.game.cards[id].regen) : [],
      left = gone.filter((id) => !saved.includes(id)),
      // A commander goes back to its zone, as nearly everybody chooses.
      own = zone === "hand" ? [] : left.filter((id) => step.game.cards[id].commander),
      rest = left.filter((id) => !own.includes(id));
    if (saved.length) step.do({ type: "regenerate", ids: saved, used: true });
    const how = card.does === "sacrifice" && { sacrifice: true };
    if (own.length) step.do({ type: "move", ids: own, zone: "command", ...how });
    if (rest.length) step.do({ type: "move", ids: rest, zone, ...(zone === "library" && { tuck: true }), ...how });
    if (card.grave) {
      const { graveyard } = mine(step.game);
      if (graveyard.length) step.do({ type: "move", ids: graveyard, zone: "exile" });
    }
  }

  // A game on its way through several actions, that end up as one step to undo.
  function steps({ game, told }) {
    const it = {
      game,
      told: [...told],
      do(record) {
        const after = Game.apply(it.game, record);
        it.game = after.game;
        it.told.push(...after.told);
      },
      ghost: (ghost) => (it.game = { ...it.game, ghost }),
    };
    return it;
  }
  const close = (step, id) =>
    step.ghost({ ...step.game.ghost, asks: step.game.ghost.asks.filter((each) => each.id !== id) });

  const actions = {
    // Puts the ghost at the table, changes it or, with no level, sends it away.
    ghost(game, { level, off, seed }) {
      const now = game.ghost;
      if (level === null) return { game: { ...game, ghost: null }, told: [{ what: "ghost", level: null }] };
      const ghost =
        now && (!level || level === now.level) && seed == null
          ? { ...now, off: off || now.off, asks: now.asks.filter((each) => !(off || now.off).includes(each.kind)) }
          : begin(game, { level: level || now?.level, off: off || now?.off, seed });
      return { game: { ...game, ghost }, told: [{ what: "ghost", level: ghost.level }] };
    },
    answer(game, record) {
      const step = steps({ game, told: [] }),
        each = game.ghost?.asks.find((one) => one.id === record.id);
      if (each) {
        close(step, each.id);
        settle(step, each, record);
      }
      return step;
    },
  };

  // The cards an action took out of the hand, the command zone and so on to be cast.
  function cast(before, game, record) {
    if (record.type !== "move" || !["stack", "battlefield"].includes(record.zone) || record.down) return [];
    const from = record.zone === "stack" ? ["hand", "command", "graveyard", "exile", "library"] : ["hand", "command"];
    return record.ids.filter(
      (id) => game.cards[id] && from.includes(Game.whereIs(before, id)?.zone) && !is(typeOf(game, id), "l"),
    );
  }
  // After each action, whatever it was.
  function after(step, record, before) {
    const { game } = step;
    if (!game.ghost) return step;
    if (record.type === "restart" || record.type === "swap") {
      const { level, off } = game.ghost;
      return { game: { ...game, ghost: begin(game, { level, off }) }, told: step.told };
    }
    if (game.step !== "play" || (game.race?.over && record.type === "turn")) return step;
    const spells = cast(before, game, record);
    // Nobody else plays before one more turn of the person, and what was asked is still answered.
    const isExtra = step.told.some(({ what, extra }) => what === "turn" && extra);
    if (!spells.length && !(record.type === "turn" && before.active === 0)) return step;
    const it = steps(step),
      known = game.ghost.last;
    if (record.type === "turn")
      for (const each of game.ghost.asks) {
        close(it, each.id);
        settle(it, each);
      }
    const ghost = draft(it.game.ghost);
    if (spells.length) answered(ghost, it.game, spells);
    else if (!isExtra) others(ghost, it.game, before.turn);
    // Whoever had protection from everything until this turn was not hit in the ones before it.
    if (before.fog?.some(({ to, by, till }) => till && !by && to?.includes("you"))) ghost.next.asks = ghost.next.asks.filter(({ id, kind }) => kind !== "attack" || Number(id.slice(1)) <= known);
    it.ghost(ghost.next);
    for (const each of ghost.next.asks) if (Number(each.id.slice(1)) > known) it.told.push({ what: "ask", ...each });
    return { game: it.game, told: it.told };
  }

  const mode = { actions, after, last: true };
  Game.extend?.(mode);
  return { KINDS: [...KINDS, "attack"], LEVELS, mode, threat, saved, begin, reached, choices, touched };
});
