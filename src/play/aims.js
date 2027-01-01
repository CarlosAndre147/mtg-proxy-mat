/* Who an effect is about and how much of it there is, in the game as it is now. effects.js reads
 * the words, and here they become cards of the table, players and numbers.
 *
 * What is pointed at goes by its id. A player has one too: "you", "foe:0" for the first opponent
 * of a race, and "horde".
 *
 * `ctx` is what is known while an ability is being done:
 *   { id, x, news, chosen, about, was, did, sums, had }
 * the card it is from, what X is worth, the number of what happened ("that much"), what the
 * person chose, the cards each thing before was about, and the last game in which each card that
 * left was still on the table, as its power is the one it had there. `did` are the ones that it
 * was really done to, `sums` how much life or damage it was, and `had` what is known of a card
 * that left before any of this: { power, toughness, mv, counters, seat }. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(
    node ? require("./game.js") : root.PlayGame,
    node ? require("./cards.js") : root.PlayCards,
    node ? require("./keywords.js") : root.PlayKeywords,
    node ? require("./boosts.js") : root.PlayBoosts,
    // The horde has its own file, which comes later and only when it is played.
    () => (node ? require("./horde.js") : root.PlayHorde),
  );
  if (node) module.exports = api;
  else root.PlayAims = api;
})(globalThis, function (Game, Cards, Keywords, Boosts, hordeNow) {
  "use strict";
  const PERSON = 0,
    HORDE = 1,
    PLAYER = /^(?:you|horde|foe:\d+)$/,
    ONTO = { Creature: 1, Artifact: 1, Enchantment: 1, Land: 1, Planeswalker: 1, Battle: 1, Instant: 1, Sorcery: 1, Kindred: 1, Legendary: 1, Basic: 1, Snow: 1 },
    // The subtypes that are of no creature, which a changeling does not have.
    THINGS =
      /^(?:Plains|Island|Swamp|Mountain|Forest|Desert|Gate|Cave|Locus|Lair|Mine|Tower|Sphere|Town|Planet|Aura|Curse|Saga|Shrine|Class|Room|Case|Role|Background|Equipment|Vehicle|Treasure|Food|Clue|Blood|Map|Gold|Powerstone|Junk|Fortification|Contraption|Spacecraft|Incubator|Attraction)$/;

  /* ---- A card ---- */

  const strengthOf = (game, id) => (game.horde ? hordeNow().strengthOf : Game.strengthOf)(game, game.cards[id]);
  const wordsOf = (game, id) => new Set(game.horde ? hordeNow().view.words(game, id) : Keywords.on(game, id, Game));
  function colorsOf(game, id) {
    const card = game.cards[id],
      def = Game.defOf(game, card),
      face = Game.faceOf(game, card);
    if (card.down) return [];
    return face.tint || (def.token ? def.colors : [...new Set((face.cost || "").match(/[WUBRG]/g))]);
  }
  // Whether a word is a type of creature, all of which a changeling has.
  const isCreatureType = (word) => !ONTO[word] && !THINGS.test(word);
  const within = (n, { least = 0, most = Infinity }) => n >= least && n <= most;
  const whole = (text) => (/^-?\d+$/.test(text ?? "") ? Number(text) : null);
  // Its power, its toughness or its mana value, or nothing for a star.
  function sizeOf(game, id, what) {
    const card = game.cards[id];
    if (what === "colors") return colorsOf(game, id).length;
    if (what === "gap") {
      const [power, toughness] = ["power", "toughness"].map((each) => sizeOf(game, id, each));
      return power == null || toughness == null ? null : Math.abs(power - toughness);
    }
    if (what === "mv") return card.down ? 0 : Game.defOf(game, card).cmc;
    return whole(strengthOf(game, id)?.[what === "power" ? 0 : 1]);
  }
  // Whether it is equipped or enchanted, or modified: one of them, or a counter, and the Aura has to
  // be of who has the creature.
  function isWorn(game, id, how) {
    const on = Game.attachedTo(game, id).filter((card) => !card.out && !card.down),
      some = (what) => on.some((card) => Cards.has(Game.faceOf(game, card).type, what) && (how !== "modified" || what === "Equipment" || Game.whereIs(game, card.id)?.seat === Game.whereIs(game, id)?.seat));
    if (how === "modified") return Object.values(game.cards[id].counters).some((n) => n > 0) || some("Equipment") || some("Aura");
    return some(how === "equipped" ? "Equipment" : "Aura");
  }
  /* Whether a card is one of those. `ctx` is there for a number that is counted ("mana value X or
   * less"). */
  const wears = (game, id, what, by) => Game.attachedTo(game, id).some((one) => !one.out && (!by || one.seat === by.seat) && Cards.has(Game.faceOf(game, one).type, what)),
    STATES = {
      equipped: (game, id) => wears(game, id, "Equipment"),
      enchanted: (game, id) => wears(game, id, "Aura"),
      // An aura of somebody else does not count.
      modified: (game, id) => Object.values(game.cards[id].counters).some((n) => n > 0) || wears(game, id, "Equipment") || wears(game, id, "Aura", game.cards[id]),
    };
  function suits(game, id, kind, ctx = {}) {
    const card = game.cards[id],
      face = Game.faceOf(game, card),
      onField = Game.whereIs(game, id)?.zone === "battlefield",
      type = card.down ? "" : face.type,
      has = (word) => {
        if (word === "Token") return !!(card.token || Game.defOf(game, card).token);
        // An ability among the types: "artifact, or creature with flying".
        if (/^[a-z]/.test(word)) return wordsOf(game, id).has(word);
        if (word === "Creature" && onField) return Game.isCreature(game, card);
        const own = Cards.has(type, word) || (!!face.every && !card.down && isCreatureType(word));
        return onField && !card.down ? Boosts.isOf(game, id, word, own) : own;
      },
      any = (list, all) => list.some((each) => all.includes(each));
    if (onField && (card.out || (!card.down && !/\b(?:Creature|Artifact|Enchantment|Land|Planeswalker|Battle)\b/.test(type)))) return false;
    if (kind.token != null && kind.token !== !!(card.token || Game.defOf(game, card).token)) return false;
    if (kind.commander && !card.commander) return false;
    if (kind.or && !kind.or.some((each) => suits(game, id, each, ctx))) return false;
    if (kind.worn && !isWorn(game, id, kind.worn)) return false;
    if (kind.types && !kind.types.some((words) => words.every(has))) return false;
    if (kind.without?.some(has)) return false;
    if (kind.color || kind.notColor) {
      const colors = colorsOf(game, id);
      if (kind.color && (kind.color.length ? !any(kind.color, colors) : colors.length)) return false;
      if (kind.notColor && any(kind.notColor, colors)) return false;
    }
    if (kind.tapped != null && kind.tapped !== card.tapped) return false;
    // Who the horde sent is known. The person attacks and blocks in one step, so any creature of
    // theirs may be the one that is about to.
    if ((kind.attacking || kind.blocking) && !(game.seats[PERSON].zones.battlefield.includes(id) || (kind.attacking && game.horde?.combat?.attackers.includes(id)))) return false;
    if (kind.has || kind.lacks) {
      const words = wordsOf(game, id);
      if (kind.has?.some((word) => !words.has(word)) || kind.lacks?.some((word) => words.has(word))) return false;
    }
    // "That aren't of the chosen type", which nobody is before a type is chosen.
    if (kind.not) {
      const { what, pick } = kind.not.chosen || {};
      if (what && !(pick != null ? ctx.about?.[pick]?.[0] : game.cards[ctx.id]?.chosen?.[what])) return false;
      if (suits(game, id, kind.not, ctx)) return false;
    }
    if (kind.counter && !(kind.counter === "any" ? Object.values(card.counters).some((n) => n > 0) : card.counters[kind.counter] > 0)) return false;
    if (kind.state && !kind.state.some((how) => STATES[how](game, id))) return false;
    if (kind.hues && !within(colorsOf(game, id).length, kind.hues)) return false;
    // "A card named ~" is one named as the card that says it.
    const name = kind.name === "~" ? game.cards[ctx.id] && game.defs[game.cards[ctx.id].def].plain : kind.name;
    if (kind.name && !(name && Game.defOf(game, card).plain.split(" // ").includes(name.split(" // ")[0]))) return false;
    // "Exiled with this artifact": the table keeps which card sent each one away.
    if (kind.sentBy && card.by !== ctx.id) return false;
    // "Put into your graveyard this way", which a token never is.
    if (kind.buried && !(Game.whereIs(game, id)?.zone === "graveyard" && (kind.buried !== "mine" || card.seat === PERSON))) return false;
    if (kind.parity && !(Math.abs(sizeOf(game, id, kind.parity.of) % 2) === (kind.parity.odd ? 1 : 0))) return false;
    if (kind.attacked && !game.past?.attacked?.includes(id)) return false;
    if (kind.entered && !game.past?.entered?.some((each) => each.id === id)) return false;
    // "With the same name as that creature": one face down has none.
    if (kind.twin && (card.down || !idsOf(game, kind.twin, ctx).some((each) => game.cards[each] && !game.cards[each].down && Game.defOf(game, game.cards[each]).plain === Game.defOf(game, card).plain))) return false;
    if (kind.kin && !isKin(game, id, kind.kin, ctx)) return false;
    // "Of the chosen type": what was chosen for the card that says it, or by it in this same text.
    if (kind.chosen) {
      const { what, pick, value = pick != null ? ctx.about?.[pick]?.[0] : game.cards[ctx.id]?.chosen?.[what] } = kind.chosen;
      if (!value || !(what === "color" ? colorsOf(game, id).includes(value) : has(value))) return false;
    }
    for (const what of ["power", "toughness", "mv"]) {
      if (!kind[what]) continue;
      const size = sizeOf(game, id, what),
        [least, most] = ["least", "most"].map((end) => (kind[what][end] == null ? null : amount(game, kind[what][end], ctx)));
      if (size == null || (least != null && size < least) || (most != null && size > most)) return false;
    }
    return true;
  }
  // Whether two cards share a type of creature, each with the ones that others give to it. What one
  // of them has from others alone is among what the other has of its own, or both were given it.
  const ownOf = (state, one) => (state.cards[one].down ? [] : Game.faceOf(state, state.cards[one]).type.split(/ — | /).filter((word) => /^[A-Z]/.test(word) && isCreatureType(word)));
  // The ones of a token that is gone, as they were (`kinds`).
  const kindsOf = (state, one) => (!state.cards[one].down && Game.faceOf(state, state.cards[one]).every ? ["every"] : ownOf(state, one));
  function isKin(game, id, { on, other, kinds }, ctx) {
    if (kinds) return [...(kinds.includes("every") ? ownOf(game, id) : kinds)].some((word) => suits(game, id, { types: [[word]] }));
    const mates = idsOf(game, on, ctx);
    if (other && mates.includes(id)) return false;
    return mates.some((mate) => {
      const state = game.cards[mate] ? game : ctx.was?.get(mate),
        is = (at, one, word) => suits(at, one, { types: [[word]] });
      return !!state && [...ownOf(game, id), ...ownOf(state, mate), "Shapeshifter"].some((word) => is(game, id, word) && is(state, mate, word));
    });
  }
  // The cards of a kind, wherever they are looked for.
  function among(game, { kind, side = "any", zone = "battlefield", other, among: from }, ctx = {}) {
    // The cards that another thing milled, exiled or showed.
    if (from) return idsOf(game, from, ctx).filter((id) => game.cards[id] && suits(game, id, kind, ctx));
    const of = typeof side === "object" ? seatsOf(game, side, ctx) : null;
    return game.seats.flatMap(({ zones }, seat) =>
      (of ? of.includes(seat) : side === "any" || (side === "mine") === (seat === PERSON)) ? zones[zone].filter((id) => !(other && id === ctx.id) && suits(game, id, kind, ctx)) : [],
    );
  }

  // The seats of the players that were pointed at, or of who has the planeswalker that was. An
  // opponent of a race has none.
  const seatsOf = (game, { ids, same, target }, ctx) =>
    (ids || (same != null ? ctx.about?.[same] : target ? ctx.sided : null) || []).flatMap((id) => (id === "you" ? [PERSON] : id === "horde" ? [HORDE] : game.cards[id] ? [ctx.had?.[id]?.seat ?? Game.whereIs(game, id)?.seat ?? PERSON] : []));

  const isAway = (side, ctx) => typeof side === "object" && (side.ids || (side.same != null && ctx.about?.[side.same]) || []).some((id) => /^foe:/.test(id));

  /* ---- How much ---- */

  const LANDS = ["Plains", "Island", "Swamp", "Mountain", "Forest"];
  /* A party has one Cleric, one Rogue, one Warrior and one Wizard at most, and a creature that is
   * two of them counts as the one that is missing. */
  function partyOf(game, ids) {
    const roles = ["Cleric", "Rogue", "Warrior", "Wizard"],
      able = roles.map((role) => ids.filter((id) => Game.isCreature(game, game.cards[id]) && suits(game, id, { types: [[role]] }))),
      best = (at, used) => (at === roles.length ? 0 : Math.max(best(at + 1, used), ...able[at].filter((id) => !used.includes(id)).slice(0, roles.length).map((id) => 1 + best(at + 1, [...used, id]))));
    return best(0, []);
  }
  // How many types there are among some cards, and the size of one as it is or as it was.
  const sortsOf = (game, ids) => new Set(ids.flatMap((id) => Game.defOf(game, game.cards[id]).faces[0].type.split(" — ")[0].split(" ").filter((word) => ONTO[word] && !/^(?:Legendary|Basic|Snow)$/.test(word)))).size;
  function sizeThen(game, id, what, ctx) {
    const then = Game.whereIs(game, id)?.zone !== "battlefield" && ctx.was?.get(id);
    return (then || game).cards[id] ? sizeOf(then || game, id, what) : null;
  }
  // What is counted of the person and of nobody's cards in particular.
  function tally(game, n, ctx) {
    const mine = () => game.seats[PERSON].zones.battlefield.filter((id) => !game.cards[id].out && !game.cards[id].down);
    if (n.made != null) {
      // Of two dice, the one that was taken for it.
      if (n.end) return Math[n.end === "high" ? "max" : "min"](...(ctx.rolls?.[n.made] || [0]));
      if (n.sum) return ctx.sums?.[n.made] ?? 0;
      if (n.over) return ctx.over?.[n.made] ?? 0;
      const ids = (ctx.did?.[n.made] || ctx.about?.[n.made] || []).filter((id) => !isPlayer(id) && (!n.mine || Game.whereIs(ctx.was?.get(id) || game, id)?.seat === PERSON) && (!n.kind || ofKind(game, id, n.kind, ctx)));
      if (n.sorts) return sortsOf(game, ids.filter((id) => game.cards[id]));
      if (!n.size) return ids.length;
      const sizes = ids.map((id) => sizeThen(game, id, n.size, ctx) ?? 0);
      return n.most ? Math.max(0, ...sizes) : sizes.reduce((a, b) => a + b, 0);
    }
    if (n.foes) return foesOf(game).length || null;
    if (n.life) return game.seats[PERSON].life;
    // What each of the others lost is of an opponent of a race, and of the person there is the life lost.
    if (n.theirs === "lost" && ctx.player === "you") return game.past?.lostLife || 0;
    if (n.theirs === "lost" || n.past === "theirLost") {
      const lost = game.past?.theirs?.lost || {};
      if (!game.race || !(game.reads >= 6)) return null;
      // Before it is the turn of any of them, it is whether there is something to lose at all.
      return n.theirs && ctx.player ? lost[ctx.player] || 0 : Object.values(lost).reduce((a, b) => a + b, 0);
    }
    if (n.held) return game.seats[PERSON].counters[n.held] || 0;
    if (n.theirs) return ctx.player === "you" ? game.seats[PERSON].life : (game.race?.foes[String(ctx.player).slice(4)]?.life ?? null);
    if (n.domain) return LANDS.filter((kind) => mine().some((id) => Cards.has(Game.faceOf(game, game.cards[id]).type, kind))).length;
    if (n.hues) return new Set(mine().flatMap((id) => colorsOf(game, id))).size;
    if (n.party) return partyOf(game, mine());
    if (n.sorts) return sortsOf(game, game.seats.flatMap(({ zones }, seat) => (n.side === "any" || seat === PERSON ? zones[n.zone] : [])));
    if (n.devotion)
      return mine().reduce((sum, id) => sum + (Game.faceOf(game, game.cards[id]).cost.match(/\{[^}]+\}/g) || []).filter((pip) => n.devotion.some((color) => pip.includes(color))).length, 0);
    // A spell that was cast may be gone by now: what it was is written there.
    if (n.past === "cast" && n.kind)
      return (game.past?.cast || []).filter(({ def, side = 0, spell }) => {
        const type = (spell || Cards.faceOf(game.defs[def], side))?.type;
        return !!type && n.kind.types.some((words) => words.every((word) => Cards.has(type, word)));
      }).length;
    const past = game.past?.[n.past];
    return Array.isArray(past) ? past.length : past || 0;
  }
  // The same of a card that may have left: it is what it was.
  function ofKind(game, id, kind, ctx = {}) {
    const then = ctx.was?.get(id);
    if (!game.cards[id]) return then ? suits(then, id, kind, ctx) : null;
    return suits(game, id, kind, ctx) || !!(then && Game.whereIs(game, id)?.zone !== "battlefield" && suits(then, id, kind, ctx));
  }

  // Without a kind it is all of them together.
  const countersOf = ({ counters = {} }, kind) => (kind ? counters[kind] || 0 : Object.values(counters).reduce((a, b) => a + b, 0));
  /* A number that is counted, now. Nothing comes back for one that nobody can tell from here: X
   * before it is chosen, "that much" of something that was not seen, the power of a star. */
  function amount(game, n, ctx = {}) {
    if (n == null || typeof n === "number") return n ?? null;
    let value = null;
    const sent = (id) => !n.count?.attacking || game.past?.attacked?.includes(id),
      cards = () => among(game, { ...n, kind: n.count }, ctx).filter(sent),
      sizes = (what) => cards().map((id) => sizeOf(game, id, what) ?? 0);
    if (n.x) value = ctx.x ?? null;
    else if (n.hues === "commander") value = new Set(Object.values(game.cards).flatMap((card) => (card.commander && card.seat === PERSON ? game.defs[card.def].colors : []))).size;
    else if (n.start) value = game.options.life;
    else if (n.that) value = typeof ctx.news === "number" ? ctx.news : (ctx.news?.n ?? null);
    else if (n.made != null) value = tally(game, n, ctx);
    else if (n.most) value = Math.max(0, ...sizes(n.most));
    else if (n.sum) value = sizes(n.sum).reduce((a, b) => a + b, 0);
    else if (n.foes || n.life || n.theirs || n.held || n.domain || n.hues || n.devotion || n.party || n.sorts || n.past) value = tally(game, n, ctx);
    // Of an opponent of a race there is nothing here to count.
    else if (n.count) value = (n.side === "theirs" && !game.horde) || isAway(n.side, ctx) ? null : cards().length;
    else if (n.worn) value = Game.attachedTo(game, ctx.id).filter((one) => !one.out && ofKind(game, one.id, n.worn, ctx)).length;
    else if (n.of) {
      const [id] = n.on === "self" ? [ctx.id] : idsOf(game, n.on, ctx),
        here = !!id && Game.whereIs(game, id)?.zone === "battlefield";
      // A thing that was done to nobody here has no size.
      if (!id) value = n.on.same != null || n.on.ids ? 0 : null;
      else if (!here && !ctx.was?.has(id) && ctx.had?.[id]) value = n.of === "counters" ? countersOf(ctx.had[id], n.kind) : ctx.had[id][n.of];
      else {
        const then = here || !ctx.was?.has(id) ? game : ctx.was.get(id);
        if (!then.cards[id]) return null;
        value = n.of === "counters" ? countersOf(then.cards[id], n.kind) : sizeOf(then, id, n.of);
        if (value != null) value = Math.max(0, value);
      }
    }
    if (value == null) return null;
    if (n.also) {
      const more = amount(game, n.also, ctx);
      if (more == null) return null;
      value += more;
    }
    if (n.pow) value = n.pow ** value;
    value *= n.times ?? 1;
    if (n.half) value = Math[n.half === "up" ? "ceil" : "floor"](value / 2);
    // Only what something is taken from stops at none: -X/-X and a price are below it.
    return n.plus < 0 || (n.times < 0 && n.plus != null) ? Math.max(0, value + (n.plus || 0)) : value + (n.plus || 0);
  }

  /* ---- Who it is about ---- */

  const isPlayer = (id) => PLAYER.test(id),
    creaturesOf = (game) => game.seats[PERSON].zones.battlefield.filter((id) => Game.isCreature(game, game.cards[id]) && !game.cards[id].out);
  // The opponents that are still there: nobody when the person plays alone.
  const foesOf = (game) =>
    game.horde ? ["horde"] : game.race && !game.race.over ? game.race.foes.flatMap((foe, n) => (foe.out ? [] : ["foe:" + n])) : [];
  // The cards or players some `on` is about, in the game as it is. What was chosen is in `ctx`.
  function idsOf(game, on, ctx = {}, i) {
    if (on === "self") return game.cards[ctx.id] ? [ctx.id] : [];
    if (on === "host") return game.cards[ctx.id]?.on ? [game.cards[ctx.id].on] : [];
    if (on === "each" || on === "others") return creaturesOf(game).filter((id) => !(on === "others" && id === ctx.id));
    if (!on) return [];
    // And the ones that came attacking since then (`joined` of the game).
    if (on.joining) return [...new Set([...on.ids, ...among(game, { ...on.joining, kind: on.joining.all }, ctx).filter((id) => game.past?.joined?.includes(id))])];
    if (on.ids) return on.ids;
    if (on.linked) return game.seats.flatMap(({ zones }) => zones.exile).filter((id) => game.cards[id].by === ctx.id);
    if (on.same != null) return ctx.about?.[on.same] || [];
    if (on.came) return ctx.news?.ids || [];
    if (on.all) {
      const apart = on.apart != null ? ctx.about?.[on.apart] || [] : [],
        found = among(game, { ...on, kind: on.all }, ctx).filter((id) => !apart.includes(id));
      // All that attack are the ones that were sent, and not any that could be.
      return on.all.attacking ? found.filter((id) => game.past?.attacked?.includes(id) || game.horde?.combat?.attackers.includes(id)) : found;
    }
    return ctx.chosen?.[i] || [];
  }
  /* Whether something on the other side cannot be pointed at by this card: hexproof, shroud, and
   * protection from what it is. On the side of the person, hexproof keeps nobody of theirs away. */
  function isShielded(game, id, from) {
    const words = wordsOf(game, id),
      theirs = !game.seats[PERSON].zones.battlefield.includes(id);
    return words.has("shroud") || (theirs && words.has("hexproof")) || (theirs && isFrom(game, words, from, "hexproof")) || isFrom(game, words, from, "protection");
  }
  const COLORS = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
  function isFrom(game, words, from, what) {
    if (!game.cards[from]) return false;
    const { type } = Game.faceOf(game, game.cards[from]),
      colors = colorsOf(game, from);
    return [...words].some((word) => {
      if (!word.startsWith(what + " from ")) return false;
      return word
        .slice(what.length + 6)
        .split(/(?:, and |, | and )(?:from )?/)
        .some((said) => {
          const each = said.replace(/^from /, "");
          if (each === "everything") return true;
          if (/^(?:colors|each color|all colors)$/.test(each)) return colors.length > 0;
          if (/^(?:multicolored|monocolored)$/.test(each)) return each === "multicolored" ? colors.length > 1 : colors.length === 1;
          // The horde has its colors as letters (abilities.js).
          const color = COLORS[each.toLowerCase()] || (/^[WUBRG]$/.test(each) && each);
          if (color) return colors.includes(color);
          return type.toLowerCase().split(/[^a-z'-]+/).includes(each.toLowerCase().replace(/ies$/, "y").replace(/s$/, ""));
        });
    });
  }
  // What may be pointed at now: cards and players.
  function targetsOf(game, on, ctx, what) {
    const { target } = on,
      onField = (on.zone || "battlefield") === "battlefield",
      // A spell does not point at itself.
      open = (id) =>
        !(onField && isShielded(game, id, ctx.id)) &&
        !((on.other || on.zone === "stack") && id === ctx.id) &&
        !(on.apart != null && (ctx.chosen?.[on.apart] || ctx.about?.[on.apart] || []).includes(id));
    if (typeof target !== "string") return among(game, { ...on, kind: target }, ctx).filter(open);
    // The horde has no life and no hand.
    const foes = game.horde && !/^(?:damage|mill)$/.test(what) ? [] : foesOf(game),
      gone = (on.apart != null && (ctx.chosen?.[on.apart] || ctx.about?.[on.apart])) || [],
      players = (target === "opponent" ? foes : ["you", ...foes]).filter((id) => !gone.includes(id)),
      kinds = target === "any" ? [["Creature"], ["Planeswalker"], ["Battle"]] : on.walkers ? [["Planeswalker"]] : null;
    return [...players, ...(kinds ? among(game, { kind: { types: kinds }, side: "any" }, ctx).filter((id) => open(id) && !(on.not && suits(game, id, on.not, ctx))) : [])];
  }

  return { PERSON, HORDE, isPlayer, isCreatureType, colorsOf, strengthOf, wordsOf, sizeOf, suits, kindsOf, ofKind, among, amount, creaturesOf, foesOf, idsOf, isShielded, isFrom, targetsOf };
});
