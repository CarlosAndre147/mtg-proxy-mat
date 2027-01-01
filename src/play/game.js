/* The game with no page: what is where, and what each action does to it.
 *
 * A game is one plain object that can be saved as it is. An action is a record such as
 * { type: "draw", n: 2 }, and `apply` returns a new game without touching the old one, so
 * undoing is only going back to it (record.js). There is no referee: any card can go
 * anywhere. What an action follows from the rules is only what nobody wants to do by hand.
 *
 * Every seat has its zones. In the library the first card is the top one; in the others
 * the last one is the newest. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(
    node ? require("./random.js") : root.PlayRandom,
    node ? require("./cards.js") : root.PlayCards,
    node ? require("./formats.js") : root.PlayFormats,
    node ? require("./keywords.js") : root.PlayKeywords,
    node ? require("./boosts.js") : root.PlayBoosts,
    node ? require("./instead.js") : root.PlayInstead,
  );
  if (node) module.exports = api;
  else root.PlayGame = api;
})(globalThis, function (Random, Cards, Formats, Keywords, Boosts, Instead) {
  "use strict";
  const ZONES = ["library", "hand", "battlefield", "graveyard", "exile", "command", "stack", "sideboard"],
    PHASES = ["upkeep", "draw", "main", "combat", "second", "end"],
    // Where a turn stops by itself. It untaps and draws before the first of them, and what
    // happens at the end belongs to a few cards: any of the six can still be chosen.
    STOPS = ["main", "combat", "second"],
    COLORS = ["W", "U", "B", "R", "G", "C"],
    HARMFUL = ["poison", "rad"], // counters that nobody wants on themselves
    // How much of the text of the cards a new game goes by. One that was saved keeps its number,
    // so that every step of it is made again as it was.
    READS = 6,
    MOST = 10000;

  const OPTIONS = {
    format: "constructed", // formats.js says what each one changes
    life: 20,
    hand: 7,
    freeMulligan: false, // the first one costs no card
    firstDraw: false, // whether turn one draws
    limit: 0, // damage of one commander that is the end
    untap: true, // what the next turn does by itself
    draw: true,
    free: false, // cards stay where they were dropped, out of the rows
  };
  const optionsFor = (deck) => ({ ...OPTIONS, ...Formats.optionsOf(deck.format || Formats.guess(deck)) });

  const blank = (id, def, seat) => ({
    id,
    def,
    seat, // whose card it is
    side: 0,
    down: false,
    tapped: false,
    turned: false, // upside down
    stay: false, // does not untap
    out: false, // phased out
    counters: {},
    pt: null, // written by hand
    until: null, // until the end of the turn
    was: null, // [what `pt` was before a number written for the turn]
    gains: null, // { an ability it was given: whether it is only for the turn, or the turn it ends with (LASTS) }
    note: "",
    on: null, // what it is attached to
    row: null,
    at: null, // where it was dropped, in parts of the battlefield
    copy: null,
    came: null, // the turn in which it came under the control of who has it
    used: null, // { an ability that was used: whether it comes back with the next turn }
  });
  // What stays with a card when it leaves the battlefield.
  const KEPT = ["id", "def", "seat", "token", "commander", "companion"];

  /* ---- The next game, written over the old one ---- */

  function draft(game) {
    const own = new Set(),
      next = {
        ...game,
        cards: { ...game.cards },
        seats: game.seats.map((seat) => ({ ...seat, zones: { ...seat.zones } })),
      },
      told = [];
    const it = {
      next,
      told,
      say: (what, about = {}) => told.push({ what, ...about }),
      card(id) {
        if (!own.has(id)) {
          own.add(id);
          next.cards[id] = { ...next.cards[id] };
        }
        return next.cards[id];
      },
      seatOf: (n = next.active) => next.seats[n],
      shuffled(list) {
        const [mixed, state] = Random.shuffle(list, next.luck);
        next.luck = state;
        return mixed;
      },
      below(limit) {
        const [n, state] = Random.below(limit, next.luck);
        next.luck = state;
        return n;
      },
    };
    return it;
  }

  /* ---- Reading a game ---- */

  function whereIs(game, id) {
    for (const [seat, { zones }] of game.seats.entries())
      for (const zone of ZONES) if (zones[zone].includes(id)) return { seat, zone };
    return null;
  }
  const defOf = (game, card) => game.defs[card.copy || card.def];
  const faceOf = (game, card) => {
    const face = Cards.faceOf(defOf(game, card), card.side);
    return card.as ? turnedInto(face, card.as) : face;
  };
  /* What a card became by an effect (`become`): other types besides its own, or instead of them
   * when `set`, and the colors that it was given. */
  function turnedInto(face, { types, colors, set }) {
    const [own, kinds = ""] = face.type.split(" // ")[0].split(" — "),
      isType = (word) => /^(?:Artifact|Battle|Creature|Enchantment|Land|Planeswalker)$/.test(word),
      // A land that becomes an Island is still all that it was before the line.
      anew = set && types.some(isType),
      // It stays legendary, and what is not a type of card goes after the line.
      first = [...new Set([...own.split(" ").filter((word) => !anew || !isType(word)), ...types.filter(isType)])],
      after = [...new Set([...(set ? [] : kinds.split(" ").filter(Boolean)), ...types.filter((word) => !isType(word))])];
    return { ...face, type: first.join(" ") + (after.length ? " — " + after.join(" ") : ""), ...(colors && { tint: colors }) };
  }
  const attachedTo = (game, id) => Object.values(game.cards).filter((card) => card.on === id);
  // What counters, what lasts for the turn and the other cards of the table (boosts.js) give to
  // its power (0) or its toughness (1).
  const SIZE = /^([+-]\d+)\/([+-]\d+)$/, // "+1/+1", "-0/-1"
    given = (game, card, i) =>
      Object.entries(card.counters).reduce(
        (sum, [kind, n]) => sum + n * Number(SIZE.exec(kind)?.[i + 1] || 0),
        (card.until?.[i] || 0) + (card.lasts || []).reduce((sum, { size }) => sum + size[i], 0) + Boosts.on(game, card.id, { faceOf, defOf, attachedTo, isCreature })[i],
      );
  // The power and toughness to show, counting what is on the card. A star stays a star.
  function strengthOf(game, card) {
    const face = faceOf(game, card),
      shape = game.reads >= 6 && !card.pt && !card.down && Boosts.shaped(game, card.id, tools).base,
      [p, t] = card.pt || (card.down ? ["2", "2"] : shape || [face.power, face.toughness]);
    if (p == null || t == null) return null;
    // A star that the text says how to count: "*", "1+*", "*+1", and what was added to it.
    const stars = game.reads >= 5 && /\*/.test(p + t) && Boosts.stars(game, card.id, { faceOf, defOf, attachedTo, isCreature });
    const counted = (base, i) =>
      stars?.[i] != null && /^[\d*+-]+$/.test(base)
        ? String(base.replace("*", stars[i]).match(/[+-]?\d+/g).reduce((sum, n) => sum + Number(n), 0))
        : base;
    const sum = (printed, i) => {
      const base = counted(printed, i),
        plus = given(game, card, i);
      // Half a point stays half a point.
      const [, whole, half] = /^(-?\d*)(½?)$/.exec(base) || [];
      if (whole || half) return plus && !whole ? plus + half : String(Number(whole) + plus || (half ? "" : 0)) + half;
      return plus ? `${base}${plus > 0 ? "+" : ""}${plus}` : base;
    };
    return [sum(p, 0), sum(t, 1)];
  }
  const tools = { faceOf, defOf, attachedTo, isCreature };
  // The stop after a phase, or nothing when what comes next is the next turn.
  const stopAfter = (phase) => STOPS.find((stop) => PHASES.indexOf(stop) > PHASES.indexOf(phase)) || null,
    // All of them, one after the other.
    stopsAfter = (phase) => STOPS.filter((stop) => PHASES.indexOf(stop) > PHASES.indexOf(phase));
  /* The stop that comes now in this game. With a combat more than the one of every turn, `ahead` has
   * the ones that are left, and whoever went back to an earlier phase has that one's first. */
  function nextStop(game, phase = game.phase) {
    const own = stopAfter(phase),
      due = game.ahead?.[0],
      // An additional combat has after it only what came with it.
      isMore = phase === "combat" && game.past?.again > 0;
    return !due || (own && !isMore && PHASES.indexOf(own) < PHASES.indexOf(due)) ? own : due;
  }
  /* Whether the damage that one card deals is prevented, by what was done in the turn (`fog` in the
   * actions). `to` is who takes it, or "you" for the person. With `shields` it is instead the list of the
   * ones that stop only some of it. */
  function prevented(game, from, to, inCombat = false, shields = false) {
    if (!game.fog) return shields ? [] : false;
    const own = game.seats[0].zones.battlefield,
      card = game.cards[from],
      typeOf = (id) => (game.cards[id].down ? "Creature" : faceOf(game, game.cards[id]).type),
      takes = {
        you: () => to === "you",
        mine: () => own.includes(to) && isCreature(game, game.cards[to]),
        walkers: () => own.includes(to) && Cards.has(typeOf(to), "Planeswalker"),
      };
    const stops = ({ combat, to: those, by, without, hue, except }) =>
        (!combat || inCombat) &&
        (!those || those.some((one) => (takes[one] ? takes[one]() : one === to))) &&
        (!by || (by === "theirs" ? !own.includes(from) : by.includes(from))) &&
        !except?.includes(from) &&
        // What a card is, it has to be known for.
        (!(without || hue) || !!card) &&
        !without?.some((kind) => Boosts.isOf(game, from, kind, Cards.has(typeOf(from), kind))) &&
        !(hue && !card.down && (defOf(game, card).colors || []).includes(hue)),
      all = game.fog.filter(stops);
    return shields ? all.filter(({ key }) => key) : all.some(({ key }) => !key);
  }
  /* What is left of `n` damage for `to`. What stops only so much, or only the next time (`fog` in the actions),
   * is written in `spent` by its key: one of them may be asked about many blows before the table does
   * any of it. The blows of one `time` are all at once. */
  function through(game, from, to, n, spent, { inCombat = false, time = 0 } = {}) {
    if (n <= 0 || !game.fog) return n;
    if (prevented(game, from, to, inCombat)) return 0;
    for (const { key, left } of prevented(game, from, to, inCombat, true)) {
      const so = spent[key] || { n: 0, time },
        takes = left != null ? Math.min(n, left - so.n) : so.time === time ? n : 0;
      if (takes > 0) spent[key] = { n: so.n + takes, time: so.time };
      n -= Math.max(0, takes);
    }
    return n;
  }
  // The actions for what was spent, with the life that some of it gives.
  function spend(game, spent) {
    const keys = Object.keys(spent),
      gain = (game.fog || []).reduce((sum, { key, gain }) => sum + (gain && spent[key] ? spent[key].n : 0), 0);
    return keys.length ? [{ type: "fog", spent: Object.fromEntries(keys.map((key) => [key, spent[key].n])) }, ...(gain ? [{ type: "life", by: gain }] : [])] : [];
  }
  // Where the table goes with the blows of an attack: to the main phase after it, or to another combat.
  const afterBlows = (game) => (game.phase === "combat" && game.ahead?.[0]) || "second";

  // One bestowed, or an equipment that was a creature, is none while it hangs from another. A
  // land that somebody gave a size to is one.
  function isCreature(game, card) {
    const face = faceOf(game, card),
      made = game.reads >= 6 && !card.down ? Boosts.shaped(game, card.id, tools).creature : null;
    if (made != null) return made && (!card.on || !/\bEquipment\b/.test(face.type));
    return !card.on && (card.down || Cards.has(face.type, "Creature") || (!!card.pt && face.power == null));
  }
  /* Summoning sickness, rule 302.6: it has not been with the person since their turn began. The
   * turns are counted by the person's, so one that came this turn stays so in the turn of the
   * other side too. It is only told and never forbids: something that is not here may give it
   * haste. A game saved before this was written down has nobody sick. */
  function sick(game, id) {
    const card = game.cards[id];
    return (
      card.came === game.turn &&
      isCreature(game, card) &&
      game.seats[0].zones.battlefield.includes(id) &&
      !Keywords.on(game, id, { faceOf }).has("haste")
    );
  }
  const owedOf = (seat, options) =>
    Math.min(seat.zones.hand.length, Math.max(0, seat.mulligans - (options.freeMulligan ? 1 : 0)));
  // The cards from the top until one that fits, which comes last. All of them if none does.
  function untilFound(game, seat, fits) {
    const { library } = game.seats[seat].zones,
      at = library.findIndex((id) => fits(game.defs[game.cards[id].def]));
    return { ids: library.slice(0, at < 0 ? library.length : at + 1), found: at >= 0 };
  }

  /* ---- Moving ---- */

  function take(it, id) {
    const from = whereIs(it.next, id);
    if (!from) return null;
    const { zones } = it.next.seats[from.seat];
    zones[from.zone] = zones[from.zone].filter((other) => other !== id);
    return from;
  }
  function insert(list, id, place) {
    const at = place === "top" ? 0 : place === "bottom" || place == null ? list.length : place;
    return [...list.slice(0, at), id, ...list.slice(at)];
  }
  // Whether the seat controls as many of those as it says, besides the card itself.
  function meets(game, seat, id, { least = 0, most = Infinity, what }) {
    const n = game.seats[seat].zones.battlefield.filter((other) => {
      const card = game.cards[other];
      if (other === id || card.down || card.out) return false;
      const { type } = faceOf(game, card);
      return what.some((kind) => kind.split(" ").every((word) => Cards.has(type, word)));
    }).length;
    return n >= least && n <= most;
  }
  // `place` in the library is "top", "bottom" or how many cards stay over it; elsewhere it
  // is the position in the zone.
  // With its loyalty, its first chapter, and tapped or with counters when its text says so. A
  // game that started before the text was read has every step made again as it was, so it
  // goes on without.
  // The first games to read the text (`reads` true) did not count what a land asks for.
  function enter(it, card, seat) {
    const face = faceOf(it.next, card),
      says = (it.next.reads && face.enters) || {},
      late = it.next.reads >= 2 && says.unless && !meets(it.next, seat, card.id, says.unless),
      // The other ways of asking, and what the cards on the table do to the one coming in.
      short = it.next.reads >= 5 && says.check && !Boosts.whenTrue(it.next, card.id, says.check, tools, seat),
      others = Boosts.arriving(it.next, card.id, seat, tools);
    card.tapped ||= !!(says.tapped || late || short || others.tapped);
    if (others.untapped) card.tapped = false;
    // A number that has to be counted or chosen is not put here: whoever offers it does.
    const printed = Object.entries(says.counters || {}).filter(([, n]) => typeof n === "number");
    card.counters = { ...Cards.startsWith(face), ...Object.fromEntries(printed) };
    // As many as the others make of them, itself too when that is what it says.
    if (it.next.reads >= 6 && !seat)
      for (const [kind, n] of Object.entries(card.counters)) if (kind !== "lore" || n > 0) card.counters[kind] = Instead.counted(it.next, card.id, kind, n, { seat });
    for (const [kind, n] of Object.entries(others.counters)) card.counters[kind] = (card.counters[kind] || 0) + n;
  }
  // Whether it is a creature of that type, with what the others on the table make of it.
  function isOne(game, id, kind) {
    const card = game.cards[id],
      { type, every } = faceOf(game, card);
    return !card.down && !card.out && isCreature(game, card) && Boosts.isOf(game, id, kind, Cards.has(type, kind) || !!every);
  }
  // The abilities that stay, or nothing when none does.
  function kept(gains, stays) {
    const left = Object.entries(gains || {}).filter(([word, brief]) => stays(brief, word));
    return left.length ? Object.fromEntries(left) : null;
  }
  /* Until when something lasts that was given: for good (false), for the turn (true), until the next
   * turn of the person begins ("next") or until that one ends ("nextEnd"). These two are kept with the
   * number of that turn. The turns of the others have the number of the one before them. */
  const LASTS = { next: (turn) => ({ from: turn + 1 }), nextEnd: (turn) => ({ past: turn + 1 }) },
    // The next end step is the one of this turn until the person comes to it.
    lasting = (game, brief) => (brief === "endStep" ? (game.active || game.horde?.on || game.phase === "end" ? LASTS.nextEnd(game.turn) : true) : (LASTS[brief]?.(game.turn) ?? brief)),
    isOver = (brief, old, now) => brief === true || (!!brief && (brief.from != null ? now >= brief.from : old >= brief.past));
  // One of its two numbers, written (`to`) or added to (`by`), for good or for the turn. A
  // star has nothing to count from, and what was no creature gets both of them.
  function resize(it, card, i, { to, by, brief }) {
    const face = faceOf(it.next, card),
      pt = card.pt || (card.down ? ["2", "2"] : [face.power ?? "0", face.toughness ?? "0"]),
      whole = /^-?\d+$/.test(pt[i]);
    if (brief && (by || (whole && card.pt) || (whole && face.power != null))) {
      const until = [...(card.until || [0, 0])];
      until[i] += by ?? to - (Number(pt[i]) + given(it.next, card, i));
      return void (card.until = until.some(Boolean) ? until : null);
    }
    if (brief) card.was ||= [card.pt];
    const next = by == null ? to - given(it.next, card, i) : whole ? Number(pt[i]) + by : pt[i] + (by < 0 ? "" : "+") + by;
    card.pt = pt.map((old, at) => (at === i ? String(next) : old));
  }
  /* What some cards ask about at another moment of the same turn, and what the table needs to
   * tell that a moment came (conditions.js, offers.js). It is all of the person, but for who
   * died and what is in `theirs`, and a turn starts with none of it. */
  function note(it, what, value) {
    it.next.past = { ...it.next.past, [what]: value(it.next.past?.[what]) };
  }
  const happened = (it, what) => {
      if (!it.next.past?.[what]) note(it, what, () => true);
    },
    more = (it, what, n) => note(it, what, (old = 0) => old + n),
    also = (it, what, each) => note(it, what, (old = []) => [...old, each]),
    // What only the games of now remember, so that the others are made again as they were.
    remembers = (it) => it.next.reads >= 6 && it.next.step === "play";
  // A permanent that came to the person, as it was then: it may be gone when somebody asks.
  function came(it, id) {
    const card = it.next.cards[id];
    if (!card.down) also(it, "entered", { id, def: card.copy || card.def, side: card.side, token: !!card.token });
  }
  /* What an effect lets the person play from where it lies (`plays` of a card): { till, cast, free, cost,
   * ends, lot, left }. `till` is as in `lasting`, or { while } for as long as that card is on the battlefield.
   * With `cast` a land is not meant, `free` is without paying, `cost` is paid instead, `ends` is where the spell goes instead of the
   * graveyard, and of the ones with the same `lot` only `left` more may be played. */
  const isPlays = (card, from, zone, to, type) => !!card.plays && /^(?:exile|graveyard)$/.test(from) && (zone === "stack" || (zone === "battlefield" && !to && !Cards.isSpell(type)));
  function playedOne(it, { lot, left }) {
    if (!lot) return;
    for (const { id, plays } of Object.values(it.next.cards)) if (plays?.lot === lot) it.card(id).plays = left > 1 ? { ...plays, left: left - 1 } : undefined;
  }
  const PERMANENT = /\b(?:Artifact|Battle|Creature|Enchantment|Land|Planeswalker)\b/;
  /* `sacrifice` is told by whoever knows that it was one: a card that only goes to the graveyard
   * may as well have been destroyed. `cast: false` is for a card that something puts on the
   * battlefield from the hand, which is not casting it, and `half` is the part that was cast of
   * one that has two. */
  function put(it, id, { zone, seat, place, down = false, tapped = false, row = null, at = null, on = null, sacrifice, cast, half, by, ends, played: isPlayed }) {
    const meant = zone,
      other = zone === "graveyard" && it.next.reads >= 6 && it.next.cards[id] && whereIs(it.next, id)?.zone !== zone ? Instead.goes(it.next, id) : null;
    // Something on the table may send it to another place (instead.js).
    if (other) {
      zone = { exile: "exile", hand: "hand" }[other.to] || "library";
      place = other.to === "bottom" ? "bottom" : other.to === "top" ? "top" : null;
    }
    const from = take(it, id);
    if (!from) return null;
    const card = it.card(id),
      left = from.zone === "battlefield" && zone !== "battlefield",
      playing = it.next.step === "play";
    if (left && !from.seat) happened(it, "left");
    if (left && zone === "graveyard" && isCreature(it.next, card)) {
      happened(it, "died");
      if (remembers(it)) more(it, "deaths", 1);
      if (!from.seat) happened(it, "diedMine");
    }
    if (playing && left && !from.seat) {
      if (sacrifice) also(it, "sacrificed", { id, def: card.copy || card.def, side: card.side, token: !!card.token });
      else if (zone === "graveyard") happened(it, "buried");
    }
    if (remembers(it) && from.zone === "graveyard" && zone !== "graveyard" && !from.seat) happened(it, "dug");
    if (playing && from.zone === "hand" && meant === "graveyard" && !from.seat) also(it, "discarded", id);
    // A permanent card put into the graveyard of the person, from anywhere: they descended.
    if (remembers(it) && zone === "graveyard" && !card.seat && !card.token && PERMANENT.test(it.next.defs[card.def].faces[0].type)) happened(it, "descended");
    if (left) for (const other of attachedTo(it.next, id)) it.card(other.id).on = null;
    if (left) for (const other of Object.values(it.next.cards)) if (other.plays?.till?.while === id) it.card(other.id).plays = undefined;
    // A token out of the battlefield is no longer anywhere.
    if (left && card.token) {
      delete it.next.cards[id];
      it.say("gone", { id, zone, seat: from.seat });
      return other ? { ...from, went: zone } : from;
    }
    const to = seat ?? (zone === "battlefield" || zone === "stack" ? it.next.active : card.seat),
      { zones } = it.next.seats[to];
    // On its way in, a card keeps the face it was turned to.
    if (from.zone !== zone && zone !== "stack" && zone !== "battlefield") {
      const fresh = blank(id, card.def, card.seat);
      for (const key of Object.keys(card)) if (!KEPT.includes(key)) card[key] = fresh[key];
    }
    // Which card exiled it, for the one that says "the exiled card".
    if (by && zone === "exile") card.by = by;
    else if (card.by) card.by = undefined;
    const { plays } = card,
      allowed = !card.token && cast !== false && isPlays(card, from.zone, zone, to, faceOf(it.next, card).type);
    if (plays && from.zone !== zone) card.plays = undefined;
    if (allowed) playedOne(it, plays);
    if (zone === "battlefield") {
      if (from.zone !== "battlefield" || from.seat !== to) card.came = it.next.turn;
      if (from.zone !== "battlefield") {
        Object.assign(card, { down, tapped });
        if (!down) enter(it, card, to);
        if (!down && Cards.has(faceOf(it.next, card).type, "Land")) it.next.lands++;
      }
      Object.assign(card, { row: row ?? card.row, at: at ?? card.at, on });
    } else if (zone === "exile" || zone === "stack") card.down = down;
    // At this table a permanent is cast by going from the hand straight to the battlefield, and
    // anything else by going to the stack.
    if (playing && !from.seat && !card.token && !card.down && cast !== false) {
      const { type } = faceOf(it.next, card),
        played =
          zone === "stack"
            ? from.zone !== "stack" && from.zone !== "battlefield"
            : zone === "battlefield" && !to && (from.zone === "hand" || from.zone === "command" || allowed || isPlayed) && !Cards.isSpell(type),
        instead = ends || (allowed && plays.ends);
      // A land that an effect brings is not one that was played.
      if (played && Cards.has(type, "Land") && (from.zone === "hand" || allowed || isPlayed) && zone === "battlefield") it.next.played = (it.next.played || 0) + 1;
      if (played && !Cards.has(type, "Land")) also(it, "cast", { id, def: card.copy || card.def, side: card.side, from: from.zone, ...(half != null && { half }), ...(instead && { ends: instead }) });
    }
    if (playing && zone === "battlefield" && from.zone !== "battlefield" && !to && !card.down && Cards.has(faceOf(it.next, card).type, "Land"))
      more(it, "landed", 1);
    if (remembers(it) && zone === "battlefield" && from.zone !== "battlefield" && !to) came(it, id);
    if (from.zone === "command" && (zone === "battlefield" || zone === "stack") && card.commander) {
      const own = it.next.seats[card.seat];
      own.tax = { ...own.tax, [id]: (own.tax[id] || 0) + 1 };
    }
    if (zone === "stack" || (zone === "battlefield" && from.zone !== "battlefield" && from.zone !== "stack"))
      if (!Cards.has(faceOf(it.next, card).type, "Land")) it.next.spells++;
    if (zone === "hand" && place == null) hold(it, { zones }, id);
    else zones[zone] = insert(zones[zone], id, place ?? (zone === "library" ? "top" : null));
    if (other?.to === "shuffle") zones.library = it.shuffled(zones.library);
    if (other?.counter) count(it, id, other.counter, 1);
    return other ? { ...from, went: zone } : from;
  }
  /* The hand of the person comes in order: the lands, then the rest by cost, by color and by
   * name. A card that comes later goes to its place, and one that was moved by hand stays
   * where it was left. Games that began before that (`reads` under 3) take it at the end. */
  function rankOf(game, id) {
    const { faces, cmc, colors, name } = defOf(game, game.cards[id]),
      isLand = Cards.has(faces[0].type, "Land"),
      color = colors.length === 1 ? COLORS.indexOf(colors[0]) : colors.length ? COLORS.length : COLORS.length + 1;
    return [isLand ? 0 : 1, isLand ? 0 : cmc, color, name];
  }
  const before = (a, b) => {
    const i = a.findIndex((each, at) => each !== b[at]);
    return i >= 0 && a[i] < b[i];
  };
  function hold(it, { zones }, id) {
    const isOrdered = it.next.reads >= 3 && zones === it.next.seats[0].zones,
      own = isOrdered && rankOf(it.next, id),
      // After the last of those that go before it.
      at = isOrdered && zones.hand.findLastIndex((other) => !before(own, rankOf(it.next, other))) + 1;
    zones.hand = insert(zones.hand, id, isOrdered ? at : null);
  }
  function draw(it, n, seat, from = "top") {
    const { zones } = it.seatOf(seat),
      many = Math.min(n, zones.library.length),
      ids = from === "bottom" ? zones.library.slice(-many || Infinity).reverse() : zones.library.slice(0, many);
    zones.library = zones.library.filter((id) => !ids.includes(id));
    for (const id of ids) hold(it, { zones }, id);
    if (many) it.say("draw", { ids, n: many });
    if (many && it.next.step === "play" && !(seat ?? it.next.active)) more(it, "drew", many);
    if (many < n) it.say("empty", {});
    return ids;
  }
  // Whether it stays as it is in this untap step, which is one less of the ones it was told of.
  function frozenNow(it, id, { n, by, tapped }) {
    const from = by && it.next.cards[by],
      holds = !by || (whereIs(it.next, by)?.zone === "battlefield" && (!tapped || from.tapped));
    if (!by || !holds) it.card(id).frozen = n > 1 ? { n: n - 1 } : undefined;
    return holds;
  }
  function untap(it, seat, { all = false } = {}) {
    const ids = [];
    for (const id of it.seatOf(seat).zones.battlefield) {
      const now = it.next.cards[id];
      if (now.out && !all) {
        it.card(id).out = false;
        continue;
      }
      // Its own text, or that of another card, may keep it tapped through this step.
      const held = !all && now.frozen && frozenNow(it, id, now.frozen);
      if (!now.tapped || held || (!all && (now.stay || Boosts.stays(it.next, id, tools)))) continue;
      const card = it.card(id);
      // A stun counter goes instead.
      if (card.counters.stun && !all) count(it, id, "stun", -1);
      else {
        card.tapped = false;
        ids.push(id);
      }
    }
    return ids;
  }
  // The ones that untap in the step of somebody else, which nothing of that step holds back.
  function wakeWith(it, seat) {
    for (const id of it.seatOf(seat).zones.battlefield) {
      const { tapped, out, counters } = it.next.cards[id];
      if (!tapped || out || !Boosts.wakes(it.next, id, tools)) continue;
      if (counters.stun) count(it, id, "stun", -1);
      else it.card(id).tapped = false;
    }
  }
  // The person names counters: "constructor" is not one that every object has.
  const countOf = (counters, kind) => (Object.hasOwn(counters, kind) ? counters[kind] : 0);
  function count(it, id, kind, by, to = null) {
    const card = it.card(id),
      n = Math.max(0, Math.min(MOST, to ?? countOf(card.counters, kind) + by)),
      { [kind]: _, ...rest } = card.counters;
    card.counters = n ? { ...card.counters, [kind]: n } : rest;
  }

  // The number that ends a game was just reached. It is only said: the game goes on.
  function reach(it, kind, old = 0, now, limit, about = {}) {
    if (limit && old < limit && now >= limit) it.say("limit", { kind, n: limit, ...about });
  }

  /* ---- The actions ---- */

  // The lines of a deck after some copies changed places with the sideboard. `swaps` has, for
  // each kind of card, how many came into the deck; less than zero, how many left it.
  function swapped(list, swaps = {}) {
    const next = list.map((line) => ({ ...line }));
    for (const [def, by] of Object.entries(swaps)) {
      const [from, to] = by > 0 ? ["sideboard", "library"] : ["library", "sideboard"];
      let left = Math.abs(by);
      for (const line of next.filter((each) => each.def === def && each.zone === from && !each.companion)) {
        const n = Math.min(line.n, left);
        line.n -= n;
        left -= n;
        if (n) next.push({ def, n, zone: to });
      }
    }
    return next.filter((line) => line.n);
  }
  // The cards of a deck, each in its place, for whoever sits at `n`.
  function seatWith(it, deck, options, n) {
    const { next } = it,
      zones = Object.fromEntries(ZONES.map((zone) => [zone, []]));
    next.defs = { ...next.defs, ...deck.defs };
    for (const line of deck.list)
      for (let i = 0; i < line.n; i++) {
        const id = "c" + ++next.last,
          card = (next.cards[id] = blank(id, line.def, n));
        if (line.zone === "command") card.commander = true;
        if (line.companion) card.companion = true;
        zones[line.zone].push(id);
      }
    zones.library = it.shuffled(zones.library);
    return { life: options.life, counters: {}, damage: {}, tax: {}, mulligans: 0, topOpen: false, zones };
  }
  // What was made and not spent yet. It goes away with each step of the turn.
  function addMana(it, color, by) {
    if (COLORS.includes(color))
      it.next.mana = { ...it.next.mana, [color]: Math.max(0, Math.min(MOST, (it.next.mana?.[color] || 0) + by)) };
  }
  // A new game from the lines of a deck, up to the first seven cards. `others` are more
  // seats, each one { deck, options }; the first is always the person's.
  function deal(it, deck, options, others = []) {
    const { next } = it;
    Object.assign(next, { cards: {}, tokens: deck.tokens || [] });
    Object.assign(next, { options, step: "opening", turn: 0, phase: "main", active: 0, last: 0, lands: 0, played: 0, spells: 0, past: null });
    for (const key of ["ahead", "extra", "fog", "fogs", "lots"]) delete next[key];
    next.mana = {};
    next.seed = next.luck; // what this one was shuffled with: the same one deals it again
    next.seats = [
      seatWith(it, { ...deck, list: swapped(deck.list, next.swaps) }, options, 0),
      ...others.map((other, i) => seatWith(it, other.deck, { ...options, ...other.options }, i + 1)),
    ];
    next.seats.forEach((_, n) => draw(it, others[n - 1]?.options?.hand ?? options.hand, n));
    it.told.length = 0;
    it.say("deal", { n: next.seats[0].zones.hand.length });
  }
  function battle(it, ids) {
    return ids.filter((id) => whereIs(it.next, id)?.zone === "battlefield");
  }

  const ACTIONS = {
    restart(it, { deck, options, others, seed, reads }) {
      if (seed != null) it.next.luck = seed >>> 0;
      if (reads) it.next.reads = reads;
      const now = deck || { defs: {}, list: it.next.list, tokens: it.next.tokens };
      it.next.list = now.list;
      deal(it, now, { ...(deck ? optionsFor(deck) : it.next.options), ...options }, others);
    },
    // Another game with some cards changed for others of the sideboard. The list of the
    // deck stays as it was.
    swap(it, { swaps }) {
      it.next.swaps = Object.fromEntries(Object.entries(swaps).filter(([, n]) => n));
      deal(it, { defs: {}, list: it.next.list, tokens: it.next.tokens }, it.next.options);
    },
    options(it, { set }) {
      const old = it.next.options;
      it.next.options = { ...old, ...set };
      const seat = it.next.seats[0];
      if (it.next.step === "opening") {
        // The hand on the table follows the size that was chosen.
        if (set.life != null) seat.life = set.life;
        if (set.hand != null && set.hand !== old.hand) {
          seat.zones.library = [...seat.zones.hand, ...seat.zones.library];
          seat.zones.hand = [];
          draw(it, set.hand, 0);
          it.told.length = 0;
        }
      }
    },
    mulligan(it) {
      const seat = it.next.seats[it.next.active];
      seat.zones.library = it.shuffled([...seat.zones.hand, ...seat.zones.library]);
      seat.zones.hand = [];
      seat.mulligans++;
      draw(it, it.next.options.hand, it.next.active);
      it.told.length = 0;
      it.say("mulligan", { n: seat.mulligans });
    },
    keep(it, { bottom = [] }) {
      const seat = it.next.seats[it.next.active],
        chosen = bottom.filter((id) => seat.zones.hand.includes(id));
      seat.zones.hand = seat.zones.hand.filter((id) => !chosen.includes(id));
      seat.zones.library = [...seat.zones.library, ...chosen];
      Object.assign(it.next, { step: "play", turn: 1, phase: "main" });
      it.say("keep", { n: seat.zones.hand.length });
      if (it.next.options.firstDraw) draw(it, 1, it.next.active);
    },
    // The next seat plays; the turns are counted by the first one.
    /* With `hold` the card of the turn is not drawn yet: something has to come before it, and the
     * action "draw" with `step` ends the upkeep. */
    turn(it, { hold, usual } = {}) {
      const { next } = it,
        old = next.turn,
        active = (next.active + 1) % next.seats.length,
        // One more of the person, before anybody else has theirs. `usual` is the one that would have
        // come anyway, after the turn of the other side.
        isExtra = !active && !usual && next.extra > 0;
      if (isExtra && !--next.extra) delete next.extra;
      // What lasts for a turn goes with it, whoever had it.
      delete next.ahead;
      Object.assign(next, { active, turn: next.turn + (active ? 0 : 1) });
      const fog = (next.fog || []).filter(({ till }) => till && !isOver(till, old, next.turn));
      fog.length ? (next.fog = fog) : delete next.fog;
      Object.assign(next, { phase: "main", lands: 0, played: 0, spells: 0, mana: {}, past: null });
      // What waited for a moment of the turn that is over is not waiting any more.
      if (next.later) next.later = next.later.filter(({ at, turn, brief }) => !brief && !/^(?:end|myEnd|combatEnd)$/.test(at) && !(/pkeep$/.test(at) && turn + 1 < next.turn));
      for (const { id, until, was, gains, as, used, real, lasts, regen, plays } of Object.values(next.cards)) {
        if (plays && isOver(plays.till, old, next.turn)) it.card(id).plays = undefined;
        if (regen) it.card(id).regen = undefined;
        if (lasts) {
          const left = lasts.filter(({ till }) => !isOver(till, old, next.turn));
          it.card(id).lasts = left.length ? left : undefined;
        }
        if (as?.brief) it.card(id).as = as.under || undefined;
        if (used) it.card(id).used = kept(used, (brief) => !brief);
        if (until) it.card(id).until = null;
        if (real) Object.assign(it.card(id), { ...real, real: undefined });
        if (was) Object.assign(it.card(id), { pt: was[0], was: null });
        if (Object.values(gains || {}).some((brief) => isOver(brief, old, next.turn))) it.card(id).gains = kept(gains, (brief) => !isOver(brief, old, next.turn));
      }
      it.say("turn", { n: next.turn, ...(isExtra && { extra: true }) });
      if (next.options.untap) {
        untap(it, next.active);
        for (const seat of next.seats.keys()) if (seat !== next.active) wakeWith(it, seat);
      }
      delete next.holding;
      if (next.options.draw && hold) next.holding = true;
      else if (next.options.draw) draw(it, 1, next.active);
    },
    phase(it, { to }) {
      if (!PHASES.includes(to)) return;
      if (it.next.ahead) {
        // Whoever goes to one further on leaves the ones before it behind, and the end all of them.
        const at = to === "end" || to !== nextStop(it.next) || to === it.next.ahead[0] ? it.next.ahead.indexOf(to) : -1,
          left = to === "end" ? [] : it.next.ahead.slice(at + 1);
        if (at >= 0 && to === "combat" && (it.next.phase === "combat" || it.next.phase === "second")) more(it, "again", 1);
        left.length ? (it.next.ahead = left) : delete it.next.ahead;
      }
      it.next.phase = to;
      it.next.mana = {};
    },

    /* What a card adds to the turns: `turns` of the person after this one, or combats in this one. Each
     * of them may be followed by another main phase (`main`). `over` is when the combat it speaks of
     * has dealt its blows, and the table is in the main phase after it. */
    extra(it, { turns = 0, combats = 0, main = false, over = false }) {
      const { next } = it;
      if (turns > 0) {
        next.extra = Math.min(MOST, (next.extra || 0) + turns);
        it.say("extraTurn", { n: turns });
      }
      if (combats > 0) {
        const left = next.ahead || stopsAfter(next.phase),
          isLast = next.phase === "second" || next.phase === "end",
          added = Array.from({ length: Math.min(combats, 20) }, () => (main ? ["combat", "second"] : ["combat"])).flat();
        // With no main phase after it, the one in the last main phase is followed by the end.
        next.ahead = [...added, ...(isLast && !main && (over || !left.length) ? [over ? "second" : "end"] : []), ...left];
        it.say("extraCombat", { n: combats });
      }
    },
    /* The next time that one of these would be destroyed in this turn, it is not. With `used` that
     * time came: it is tapped, and leaves the combat (horde.js). */
    regenerate(it, { ids, used = false }) {
      const here = battle(it, ids).filter((id) => !used || it.next.cards[id].regen);
      for (const id of here) {
        const card = it.card(id);
        card.regen = (card.regen || 0) + (used ? -1 : 1) || undefined;
        if (used) card.tapped = true;
      }
      if (here.length) it.say(used ? "regenerated" : "regenerate", { ids: here });
    },
    /* Damage that is prevented for the turn: { combat, to, by, without, hue, except }. `combat` is for
     * only the damage of one. `to` has ids, or "you", "mine" and "walkers" for the person, their creatures
     * and their planeswalkers. `by` has the ids of who would deal it, or is "theirs" for whatever is not
     * of the person; `without`, `hue` and `except` are the types, the color and the ids that still deal it.
     * With no `to` or no `by` it is anybody. `till` is for one that lasts longer than the turn (LASTS).
     * With `left` only so much of it is prevented, with `once` only what is dealt the next time, and with `gain`
     * the person gains as much life. `spent` takes from those what they already stopped. */
    fog(it, { rule, spent }) {
      if (spent) {
        const now = it.next.fog.flatMap((one) => {
          const n = spent[one.key] || 0;
          return !n ? [one] : one.left > n ? [{ ...one, left: one.left - n }] : [];
        });
        now.length ? (it.next.fog = now) : delete it.next.fog;
        return it.say("spared", { n: Object.values(spent).reduce((sum, n) => sum + n, 0) });
      }
      const key = (rule.left != null || rule.once) && (it.next.fogs = (it.next.fogs || 0) + 1);
      it.next.fog = [...(it.next.fog || []), { ...rule, ...(key && { key }), ...(rule.till && { till: lasting(it.next, rule.till) }) }];
      it.say("fog", {});
    },

    // They do not untap in the next `n` untap steps of who has them, or while the card `by` is there.
    freeze(it, { ids, n = 1, by, tapped }) {
      const here = ids.filter((id) => whereIs(it.next, id)?.zone === "battlefield");
      for (const id of here) it.card(id).frozen = by ? { by, ...(tapped && { tapped }) } : { n: Math.max(n, it.next.cards[id].frozen?.n || 0) };
      if (here.length) it.say("freeze", { ids: here });
    },

    /* What the person may play from the exile or from the graveyard from now on (`plays` in put). With `n`
     * only so many of them, and with `by` for as long as that card is on the battlefield. */
    allow(it, { ids, till = false, n, by, cast, free, cost, ends }) {
      const isLand = (id) => Cards.has(faceOf(it.next, it.next.cards[id]).type, "Land"),
        here = ids.filter((id) => /^(?:exile|graveyard)$/.test(whereIs(it.next, id)?.zone) && !(cast && isLand(id)));
      if (by && whereIs(it.next, by)?.zone !== "battlefield") return;
      const many = n && n < here.length && { lot: (it.next.lots = (it.next.lots || 0) + 1), left: n };
      for (const id of here) it.card(id).plays = { ...(cast && { cast }), ...(free && { free }), ...(cost && { cost }), ...(ends && { ends }), till: by ? { while: by } : lasting(it.next, till), ...many };
      if (here.length) it.say("allow", { ids: here });
    },

    draw(it, { n = 1, seat, from, step }) {
      if (step && !it.next.holding) return;
      if (step) delete it.next.holding;
      draw(it, n, seat, from);
    },
    shuffle(it, { seat }) {
      const { zones } = it.seatOf(seat);
      zones.library = it.shuffled(zones.library);
      it.say("shuffle");
    },
    // To any zone. `tuck` shuffles the library afterwards.
    // `attacking` is who brought them to an attack, as in `create`.
    move(it, { ids, zone, seat, place, tuck, attacking, ...how }) {
      const moved = [],
        // Each card goes into the library of its owner, and that is the one to shuffle.
        owners = new Set(ids.map((id) => seat ?? it.next.cards[id]?.seat ?? it.next.active));
      // On top of the library, the first of the list ends on top.
      const order = zone === "library" && (place ?? "top") !== "bottom" ? [...ids].reverse() : ids;
      let at = place;
      for (const id of order) {
        const from = put(it, id, { zone, seat, place: at, ...how });
        if (from) moved.push({ id, from: from.zone, went: from.went || zone });
        if (typeof at === "number" && zone !== "library") at++;
      }
      if (tuck) {
        for (const owner of owners) {
          const { zones } = it.seatOf(owner);
          zones.library = it.shuffled(zones.library);
        }
      }
      // Each place that they really went to is told by itself.
      for (const went of new Set(moved.map(({ went }) => went))) {
        const there = moved.filter((each) => each.went === went);
        const joins = attacking && went === "battlefield";
        if (joins) for (const { id } of there) also(it, "joined", id);
        it.say("move", { ids: there.map(({ id }) => id), from: there[0].from, zone: went, seat, place, tuck, ...how, ...(joins && { attacking }) });
      }
    },
    // From the top of the library to another zone.
    mill(it, { n = 1, zone = "graveyard", seat, down }) {
      const ids = it.seatOf(seat).zones.library.slice(0, n);
      for (const id of ids) put(it, id, { zone, down });
      if (ids.length) it.say("mill", { ids, n: ids.length, zone });
    },
    // The cards that were looked at, each to where it was sent. What is not named stays.
    arrange(it, { top = [], bottom = [], mixed = false, seat, ...others }) {
      const { zones } = it.seatOf(seat),
        there = (list) => list.filter((id) => zones.library.includes(id)),
        under = mixed ? it.shuffled(there(bottom)) : there(bottom),
        over = there(top);
      zones.library = [...over, ...zones.library.filter((id) => !over.includes(id) && !under.includes(id)), ...under];
      for (const zone of ZONES) for (const id of (zone !== "library" && others[zone]) || []) put(it, id, { zone });
      it.say("arrange", { top: over.length, bottom: under.length, graveyard: others.graveyard?.length || 0 });
    },
    // The order of a zone, as the person left it.
    order(it, { zone, ids, seat }) {
      const { zones } = it.seatOf(seat);
      if (ids.length === zones[zone].length && ids.every((id) => zones[zone].includes(id))) zones[zone] = [...ids];
    },
    topOpen(it, { on, seat }) {
      it.seatOf(seat).topOpen = !!on;
    },

    tap(it, { ids, on }) {
      const here = battle(it, ids),
        to = on ?? here.some((id) => !it.next.cards[id].tapped);
      for (const id of here) it.card(id).tapped = to;
      if (here.length) it.say(to ? "tap" : "untap", { ids: here });
    },
    // Tapped for what they make, each of them: one thing to undo.
    tapFor(it, { ids, mana }) {
      const up = battle(it, ids).filter((id) => !it.next.cards[id].tapped);
      if (!up.length) return;
      for (const id of up) {
        it.card(id).tapped = true;
        for (const color of mana) addMana(it, color, 1);
      }
      it.say("tap", { ids: up });
    },
    untap(it, { seat }) {
      const ids = untap(it, seat, { all: true });
      if (ids.length) it.say("untapAll", { n: ids.length });
    },
    flip(it, { ids }) {
      for (const id of ids) {
        const { faces } = defOf(it.next, it.next.cards[id]),
          card = it.card(id);
        if (card.down) card.down = false;
        else if (faces.length > 1) {
          card.side = (card.side + 1) % faces.length;
          // A card that turns into a planeswalker comes with its loyalty.
          if (whereIs(it.next, id)?.zone === "battlefield")
            card.counters = { ...Cards.startsWith(faceOf(it.next, card)), ...card.counters };
        }
      }
      it.say("flip", { ids });
    },
    down(it, { ids, on }) {
      const to = on ?? ids.some((id) => !it.next.cards[id].down);
      for (const id of ids) it.card(id).down = to;
      it.say(to ? "down" : "up", { ids });
    },
    set(it, { ids, turned, stay, out, note, row }) {
      // What is attached to a card goes out of phase with it.
      const all = out == null ? ids : [...new Set(ids.flatMap((id) => [id, ...attachedTo(it.next, id).map((on) => on.id)]))];
      for (const id of all)
        for (const [key, value] of Object.entries({ turned, stay, out, note, row }))
          if (value !== undefined) it.card(id)[key] = value;
      if (stay === false) for (const id of all) if (it.next.cards[id].frozen) it.card(id).frozen = undefined;
      it.say("set", { ids, stay, out, note });
    },
    // `wrote` is what the person wrote of each number: { to }, { by } or nothing to leave it.
    resize(it, { ids, wrote, brief = false }) {
      const sized = ids.filter((id) => strengthOf(it.next, it.next.cards[id]) || wrote.some((one) => one?.to != null));
      for (const id of sized) wrote.forEach((one, i) => one && resize(it, it.card(id), i, { ...one, brief }));
      if (sized.length) it.say("resize", { ids: sized, size: strengthOf(it.next, it.next.cards[sized[0]]) });
    },
    // What was chosen as it entered: `what` is "type" (its name), "color" (its letter) or what
    // else `enters.choose` says. It is forgotten when the card leaves.
    choose(it, { ids, what, value }) {
      for (const id of battle(it, ids)) {
        const card = it.card(id),
          { after } = faceOf(it.next, card).enters || {};
        if (after && what === "type" && !card.chosen?.type && it.next.reads >= 6) {
          const own = it.next.seats[card.seat].zones.battlefield.filter((each) => isOne(it.next, each, value));
          if (own.length) count(it, id, after, Instead.counted(it.next, id, after, own.length));
        }
        card.chosen = { ...card.chosen, [what]: value };
      }
      it.say("choose", { ids, what, value });
    },
    /* It turns into something else, for good or for the turn: { types, colors, set } as the face
     * will have them (turnedInto) and `pt` for its size before counters and all the rest. */
    become(it, { ids, types = [], colors, set, pt, brief = false }) {
      const here = battle(it, ids);
      for (const id of here) {
        const card = it.card(id);
        if (types.length || colors) {
          const old = card.as;
          card.as = {
            types: set ? types : [...(old?.types || []), ...types],
            ...((colors || old?.colors) && { colors: colors || old.colors }),
            ...((set || old?.set) && { set: true }),
            // What it was made for good is there again when the turn is over.
            ...(brief && { brief, under: old?.brief ? old.under : old }),
          };
        }
        if (!pt) continue;
        if (brief) card.was ||= [card.pt];
        card.pt = pt.map(String);
      }
      if (here.length) it.say("become", { ids: here });
    },
    /* What an effect left for another moment (offers.js). `add` is what is to be done and when,
     * and `done` the number of one that was. */
    later(it, { add, done }) {
      const { next } = it,
        n = (next.laterN || 0) + (add ? 1 : 0),
        rest = (next.later || []).filter((each) => each.key !== done);
      Object.assign(next, { laterN: n, later: add ? [...rest, { ...add, key: n, turn: next.turn }] : rest });
    },
    // An ability that says "do this only once each turn" was done.
    once: (it, { key }) => also(it, "once", key),
    // An ability that it was given, or not any more.
    gain(it, { ids, word, on = true, brief = false }) {
      for (const id of ids) {
        const card = it.card(id);
        card.gains = on ? { ...card.gains, [word]: lasting(it.next, brief) } : kept(card.gains, (_, own) => own !== word);
      }
      it.say("gain", { ids, word, on });
    },
    // An ability that can only be used once, in this turn (`brief`) or at all.
    use(it, { ids, what, brief = false }) {
      for (const id of ids) if (it.next.cards[id]) it.card(id).used = { ...it.next.cards[id].used, [what]: brief };
    },
    // Where it was dropped, in parts of the battlefield, and over which others.
    place(it, { ids, at, row, before }) {
      const { zones } = it.seatOf();
      const here = battle(it, ids);
      for (const id of here) {
        const card = it.card(id);
        if (at) card.at = at[id] || null;
        if (row !== undefined) card.row = row;
        card.on = null;
      }
      const rest = zones.battlefield.filter((id) => !here.includes(id)),
        to = before && rest.includes(before) ? rest.indexOf(before) : rest.length;
      zones.battlefield = [...rest.slice(0, to), ...here, ...rest.slice(to)];
    },
    attach(it, { ids, to }) {
      // Not to itself, nor to something that hangs from it.
      const hangs = (id, from) => id === from || (it.next.cards[id]?.on ? hangs(it.next.cards[id].on, from) : false);
      const host = to && whereIs(it.next, to)?.zone === "battlefield" ? to : null;
      const here = battle(it, ids).filter((id) => !host || !hangs(host, id));
      for (const id of here) it.card(id).on = host;
      if (here.length) it.say(host ? "attach" : "detach", { ids: here, to: host });
    },
    count(it, { ids, kind, by = 1, to = null }) {
      for (const id of ids) if (it.next.cards[id]) count(it, id, kind, by, to);
      it.say("count", { ids, kind, by, to });
    },
    // One more of each kind that is already there, on cards and on the player, but for those
    // of `not`.
    proliferate(it, { ids = [], player = false, rivals = false, not = [] }) {
      const taken = (kind) => !not.includes(kind),
        mine = [];
      for (const id of battle(it, ids))
        for (const kind of Object.keys(it.next.cards[id].counters).filter(taken)) count(it, id, kind, 1);
      const seat = it.seatOf();
      if (player) {
        const { poison } = seat.counters;
        if (poison && taken("poison")) reach(it, "poison", poison, poison + 1, Formats.POISON);
        seat.counters = Object.fromEntries(
          Object.entries(seat.counters).map(([kind, n]) => {
            if (!n || !taken(kind)) return [kind, n];
            mine.push([kind, n + 1]);
            return [kind, n + 1];
          }),
        );
      }
      // What hurts the other side is what it gets more of.
      if (rivals)
        for (const other of it.next.seats)
          if (other !== seat)
            other.counters = Object.fromEntries(
              Object.entries(other.counters).map(([kind, n]) => [kind, n && HARMFUL.includes(kind) ? n + 1 : n]),
            );
      it.say("proliferate", { ids, mine });
    },
    double(it, { ids, kind }) {
      for (const id of battle(it, ids))
        for (const [each, n] of Object.entries(it.next.cards[id].counters))
          if (!kind || kind === each) count(it, id, each, n);
      it.say("double", { ids });
    },
    // `pt` is what it would have printed, and `size` what is to be seen on the table.
    // The person says it is not sick any more: something that is not here gave it haste.
    settle(it, { ids }) {
      for (const id of ids) if (it.next.cards[id]) it.card(id).came = null;
      it.say("settle", { ids });
    },
    // `till` is for one that lasts longer than the turn ("next" and "nextEnd" of LASTS).
    strength(it, { ids, pt, size, until, till }) {
      for (const id of ids) {
        const card = it.card(id);
        if (size) card.pt = size.map((n, i) => String(n - given(it.next, card, i)));
        if (pt !== undefined) card.pt = pt && pt.map(String);
        if (till) card.lasts = [...(card.lasts || []), { size: until, till: lasting(it.next, till) }];
        else if (until !== undefined)
          card.until = until && [(card.until?.[0] || 0) + until[0], (card.until?.[1] || 0) + until[1]];
      }
      it.say("strength", { ids });
    },
    /* A card becomes a copy of another, or goes back to being itself with no `of`. `def` is what
     * the other is with what the text changes in it (varied of cards.js). When it is only for the
     * turn (`brief`), `real` keeps what there is to go back to. */
    copy(it, { ids, of, def, side, brief = false }) {
      const from = of && it.next.cards[of],
        key = def ? def.key : from ? from.copy || from.def : null;
      if (def) it.next.defs = { ...it.next.defs, [def.key]: def };
      for (const id of ids) {
        const card = it.card(id),
          real = brief ? card.real || { copy: card.copy, side: card.side } : undefined;
        Object.assign(card, { copy: key, side: side ?? (from?.side || 0) });
        if (real || card.real) card.real = real;
      }
      it.say("copy", { ids, of });
    },
    // Tokens, and copies of what is on the table. `def` comes along when the deck has none.
    // `of` is one card, or a list of them. They are of who plays, unless a seat is told.
    create(it, { def, key = def?.key, of, n = 1, zone = "battlefield", tapped = false, row = null, counters, attacking, seat = it.next.active }) {
      if (def) it.next.defs = { ...it.next.defs, [def.key]: def };
      const { zones } = it.seatOf(seat),
        each = of ? [of].flat().map((id) => it.next.cards[id]) : [null],
        ids = [];
      for (let i = 0; i < Math.min(n * each.length, 500); i++) {
        const from = each[i % each.length],
          kind = from ? from.copy || from.def : key;
        if (!it.next.defs[kind]) continue;
        const id = "t" + ++it.next.last,
          card = (it.next.cards[id] = Object.assign(blank(id, kind, seat), { token: true, tapped, row, came: it.next.turn }));
        if (from) card.side = from.side;
        enter(it, card, seat);
        if (counters) card.counters = { ...card.counters, ...counters };
        ids.push(id);
      }
      if (!ids.length) return;
      if (remembers(it) && !seat && zone === "battlefield") {
        more(it, "made", ids.length);
        for (const id of ids) came(it, id);
      }
      zones[zone] = [...zones[zone], ...ids];
      if (attacking) for (const id of ids) also(it, "joined", id);
      it.say("create", { ids, n: ids.length, of, ...(attacking && { attacking }) });
    },

    life(it, { by = 0, to = null, seat }) {
      const own = it.seatOf(seat),
        old = own.life;
      own.life = Math.max(-MOST, Math.min(MOST, to ?? old + by));
      if (own.life > old && !seat) {
        happened(it, "gained");
        more(it, "gainedLife", own.life - old);
      }
      if (own.life < old && !seat) more(it, "lostLife", old - own.life);
      if (own.life !== old) it.say("life", { from: old, to: own.life, ...(seat && { seat }) });
    },
    player(it, { kind, by = 0, to = null, seat }) {
      const own = it.seatOf(seat),
        n = Math.max(0, Math.min(MOST, to ?? countOf(own.counters, kind) + by));
      if (kind === "poison" && !seat) reach(it, "poison", own.counters.poison, n, Formats.POISON);
      own.counters = { ...own.counters, [kind]: n };
      it.say("player", { kind, to: n, ...(seat && { seat }) });
    },
    damage(it, { from, by = 1, seat }) {
      const own = it.seatOf(seat),
        old = own.damage[from] || 0,
        n = Math.max(0, Math.min(MOST, old + by));
      own.damage = { ...own.damage, [from]: n };
      own.life -= n - old;
      if (n > old && !seat) more(it, "lostLife", n - old);
      it.say("damage", { from, by: n - old, ...(seat && { seat }) });
      reach(it, "damage", old, n, it.next.options.limit, { from });
    },
    tax(it, { id, by }) {
      const own = it.seatOf();
      own.tax = { ...own.tax, [id]: Math.max(0, (own.tax[id] || 0) + by) };
    },
    mana(it, { color, by = 1 }) {
      addMana(it, color, by);
    },
    roll(it, { sides = 20, n = 1 }) {
      const results = Array.from({ length: n }, () => 1 + it.below(Math.max(2, sides)));
      it.next.rolled = { sides, results };
      it.say("roll", { sides, results });
    },
    // A yes to what the table offered (offers.js). It does nothing by itself: what was offered
    // are the actions in `then`, and this is whose text it was.
    answer(it, { by }) {
      it.say("answers", { by });
    },
    // From the hand, or from the cards that are told.
    pick(it, { seat, ids = it.seatOf(seat).zones.hand }) {
      if (ids.length) it.say("pick", { ids: [ids[it.below(ids.length)]] });
    },
  };

  // What other files add to the game: actions of their own and what they do after any action,
  // each one from a game to the next. It all goes into the same step to undo. One marked
  // `last` answers to what the others did, whenever its file came.
  const modes = [];
  const extend = (mode) => void modes.splice(mode.last ? modes.length : 0, 0, mode);
  function apply(game, record) {
    const own = modes.find((mode) => mode.actions[record.type])?.actions[record.type],
      step = theirs(game, attacked(game, modes.reduce((step, mode) => mode.after(step, record, game), (own || act)(game, record))));
    // What comes along with it is the same step to undo: another game, and who it is against.
    return (record.then || []).reduce((step, next) => {
      const { game, told } = apply(step.game, next);
      return { game, told: [...step.told, ...told] };
    }, step);
  }
  // Who of the person was sent to attack in this turn, whoever it is that they play against.
  function attacked(before, step) {
    const field = before.seats[0]?.zones.battlefield || [],
      ids = step.told.flatMap(({ what, ids }) => ((what === "attack" || what === "hit") && ids) || []).filter((id) => field.includes(id));
    if (!ids.length) return step;
    const { past } = step.game;
    return { ...step, game: { ...step.game, past: { ...past, ...(past?.joined && { joined: [] }), attacked: [...new Set([...(past?.attacked || []), ...ids])] } } };
  }
  /* What the others did in this turn, each by the name that aims.js gives them: the life they lost,
   * the cards that a text made them draw and the spells they cast. With the turn of the person
   * the ones of the others are over, and nothing of them is left. */
  function theirs(before, step) {
    const { game, told } = step;
    if (!(game.reads >= 6) || game.step !== "play" || told.some(({ what }) => what === "turn" || what === "wake")) return step;
    const found = structuredClone(game.past?.theirs || {}),
      add = (what, who, n) => ((found[what] ||= {}), (found[what][who] = (found[what][who] || 0) + n));
    let some = false;
    for (const { what, foe, life, drew, id, kind, ok } of told) {
      if ((what === "hit" || what === "attack") && foe != null && life > 0) add("lost", "foe:" + foe, life);
      else if (what === "hit" && foe != null && drew > 0) add("drew", "foe:" + foe, drew);
      else if (what === "cast" && id && game.cards[id]?.seat) add("cast", "horde", 1);
      else if (what === "answer" && ok && kind && kind !== "attack") add("cast", "rival:" + before.ghost?.asks.find((each) => each.id === id)?.rival, 1);
      else continue;
      some = true;
    }
    return some ? { ...step, game: { ...game, past: { ...game.past, theirs: found } } } : step;
  }
  function act(game, record) {
    const run = ACTIONS[record.type];
    if (!run) throw Error("Unknown action: " + record.type);
    const it = draft(game);
    run(it, record);
    return { game: it.next, told: it.told };
  }
  // The first game of a deck. The same seed deals the same cards.
  function start(deck, { seed = Random.seed(), options } = {}) {
    const empty = { cards: {}, seats: [], defs: {}, tokens: [], list: deck.list, luck: seed >>> 0, options: {} };
    return apply(empty, { type: "restart", deck, options, reads: READS }).game;
  }

  // The same game with a sideboard that was not there when it was dealt. Its cards have
  // numbers of their own, so whatever was done before is still the same.
  function withSide(game, { defs, list }) {
    const cards = { ...game.cards },
      ids = [];
    for (const { def, n, companion } of list)
      for (let i = 0; i < n; i++) {
        const id = "s" + (ids.length + 1);
        cards[id] = Object.assign(blank(id, def, 0), companion && { companion });
        ids.push(id);
      }
    const [seat, ...others] = game.seats;
    return {
      ...game,
      cards,
      defs: { ...game.defs, ...defs },
      list: [...game.list, ...list],
      seats: [{ ...seat, zones: { ...seat.zones, sideboard: [...seat.zones.sideboard, ...ids] } }, ...others],
    };
  }

  // What must hold whatever is done; used by the tests.
  function problems(game) {
    const wrong = [],
      seen = new Map();
    for (const seat of game.seats)
      for (const zone of ZONES)
        for (const id of seat.zones[zone]) {
          if (seen.has(id)) wrong.push(`${id} is in two places`);
          seen.set(id, zone);
          const card = game.cards[id];
          if (!card) wrong.push(`${id} is in ${zone} and not among the cards`);
          else if (card.token && zone !== "battlefield") wrong.push(`the token ${id} is in ${zone}`);
          else if (card.on && !game.cards[card.on]) wrong.push(`${id} hangs from nothing`);
        }
    for (const id of Object.keys(game.cards)) if (!seen.has(id)) wrong.push(`${id} is nowhere`);
    return wrong;
  }

  return {
    ZONES,
    PHASES,
    STOPS,
    COLORS,
    ACTIONS: Object.keys(ACTIONS),
    optionsFor,
    swapped,
    start,
    act,
    apply,
    extend,
    withSide,
    problems,
    whereIs,
    defOf,
    faceOf,
    strengthOf,
    given,
    READS,
    stopAfter,
    nextStop,
    afterBlows,
    prevented,
    through,
    spend,
    isCreature,
    sick,
    attachedTo,
    owedOf,
    untilFound,
  };
});
