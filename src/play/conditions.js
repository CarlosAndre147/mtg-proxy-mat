/* What the table can check about a game: whether a card is of a kind, as answers.js reads it,
 * and whether a condition holds ("if you control three or more artifacts"). Nothing here changes
 * the game.
 *
 * A kind is { types?, token?, without?, color?, tapped?, attacking?, power?, toughness?, mv?,
 * has?, lacks?, counter?, state?, commander?, stolen?, chosen?, inCost? }, the numbers as
 * { least?, most? }. A color is a letter, "C" for none and "M" for more than one, and `without`
 * may have letters of colors among its words. `has` and `lacks` are keywords, `counter` one that
 * is on it or "any", `state` a list of which one has to be true ("equipped", "enchanted",
 * "modified"), `stolen` whose card it is not, and `chosen` what the card that asks chose, a
 * "type" or a "color". `inCost` is a sign of what it costs. `hues` are colors of which it has one,
 * or all with `both`, and `adventure` is a card with one of those on its other half.
 * `mark` is a word of how it may be cast ("convoke"). `grown` has more power than its base power,
 * `tall` more toughness than power, and `base` is its [power, toughness] before anything was added,
 * with null for one that was not told.
 *
 * A condition is one of the three words the game keeps for the turn ("left", "died", "gained"),
 * or one object. `least` is one when there is no `most`.
 *   { control: KIND, other?, total?: "power" | "toughness", names?: true, powers?: true, side?, least?, most? }
 *                          permanents of the person, or of the `side` "theirs" or "any"
 *   { more: KIND }         an opponent controls more of them than the person
 *   { life: "you" | "opponent", over?, least?, most? } { ahead: true }  more life than an
 *                          opponent, or { behind: true }. `over` is how much more than the life of the start
 *   { zone: "hand" | "graveyard" | "library", kind?, types?: true, least?, most? }
 *   { of: "power" | "toughness", least?, most? }   { counters: kind or null, least?, most? }
 *   { self: "tapped" | "untapped" | "attacking" | "equipped" | "enchanted" | "modified" | "cast" |
 *           "attacked" | "kicked", from? }     { is: KIND }    "kicked" is any way it was paid for
 *   { turn: "cast" | "attacked" | "drew" | "gained" | "lost" | "landed" | "left" | "died" |
 *           "diedMine" | "sacrificed" | "discarded" | "made" | "descended" |
 *           "entered" | "dug", kind?, other?, from?, whose?, least?, most? }
 *   { kept: true, least?, most? }   cards that are exiled with the one that asks
 *   { yourTurn: true | false }   { commander: "yours" | "any" }
 *   { has: "monarch" | "initiative" | "blessing" }   { poison: "opponent", least?, most? }
 *   { phase: ["main", "second"] }   { phase: "first" } for the first combat of the turn, and "combat" for any
 *   { chosen: a word that was chosen as the card entered }
 *   { came: true, least?, most? }   how many cards came with the moment
 *   { it: CONDITION }      the same, asked of each card that came with the moment
 *   { host: CONDITION }    or of what the card is on      { here: true }  it is on the battlefield
 *   { outgrown: true }     the card that came is greater than this one, in power or in toughness
 *   { led: true }          another creature with more power attacks as well
 *   { party: true, least } how many of a cleric, a rogue, a warrior and a wizard there are
 *   { sent: 6 }            the power of all that attack, which whoever tells of the attack has
 *   { told: true }         only the person knows
 *   { not: CONDITION }     { both: [CONDITION, CONDITION] }     { either: [CONDITION, CONDITION] }
 * The ones about the card itself are of the one that says them.
 *
 * What the opponents of a race or a ghost have on their side is not on this table. `holds` says no
 * to what is asked of it, and `unsure` that the no is only for not knowing. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  // Who counts sizes and keywords comes after this file, and is only asked when there is a game.
  const api = factory(node ? require("./game.js") : root.PlayGame, node ? require("./cards.js") : root.PlayCards, node ? require("./boosts.js") : root.PlayBoosts, () =>
    node ? require("./aims.js") : root.PlayAims,
  );
  if (node) module.exports = api;
  else root.PlayConditions = api;
})(globalThis, function (Game, Cards, Boosts, aims) {
  "use strict";
  const PERSON = 0,
    HORDE = 1;

  /* ---- Kinds ---- */

  // A card that only reminds of a rule is nothing that enters or leaves.
  const isThing = (type) => /\b(?:Creature|Artifact|Enchantment|Land|Planeswalker|Battle|Kindred|Tribal|Instant|Sorcery)\b/.test(type);
  const colorsOf = (def, face) => face.tint || (def.token ? def.colors : [...new Set((face.cost || "").match(/[WUBRG]/g))]);
  const within = (n, { least, most = Infinity }) => n >= (least ?? (most === Infinity ? 1 : 0)) && n <= most;
  const inRange = (n, { least = -Infinity, most = Infinity }) => n >= least && n <= most;

  // `one` is what is known of the card, on the table or not.
  function matches(one, kind) {
    const { types, token, without, color, tapped, attacking, power, toughness, mv } = kind,
      { type, down } = one;
    const own = (word) => Cards.has(type, word) || (!!one.every && aims().isCreatureType(word)),
      has = (word) => (word === "Creature" ? one.creature() : !down && (one.isOf || ((_, is) => is))(word, own(word))),
      colored = (letter) =>
        letter === "C" ? !one.colors().length : letter === "M" ? one.colors().length > 1 : one.colors().includes(letter);
    if (token != null && token !== one.token) return false;
    if (!down && !isThing(type)) return false;
    if (without?.some((word) => (word.length === 1 ? colored(word) : has(word)))) return false;
    if (color && !colored(color)) return false;
    if (tapped != null && tapped !== one.tapped) return false;
    if (attacking && !one.attacking) return false;
    if (power && !inRange(one.size(0), power)) return false;
    if (toughness && !inRange(one.size(1), toughness)) return false;
    if (mv && !inRange(down ? 0 : one.def.cmc, mv)) return false;
    if (kind.grown && !one.grown?.()) return false;
    if (kind.tall && !(one.size(1) > one.size(0))) return false;
    if (kind.base?.some((n, i) => n != null && n !== one.size(i) - (one.given?.(i) || 0))) return false;
    if (kind.has?.some((word) => !one.words().has(word)) || kind.lacks?.some((word) => one.words().has(word))) return false;
    if (kind.counter && !(kind.counter === "any" ? Object.values(one.counters || {}).some((n) => n > 0) : one.counters?.[kind.counter] > 0)) return false;
    if (kind.state && !kind.state.some((how) => one.is?.(how))) return false;
    if (kind.commander && !one.commander) return false;
    if (kind.stolen != null && kind.stolen !== !!one.stolen) return false;
    if (kind.hues && !kind.hues[kind.both ? "every" : "some"](colored)) return false;
    if (kind.adventure && !one.halves?.some(({ way }) => way === "adventure")) return false;
    if (kind.mark && !one.marks?.includes(kind.mark)) return false;
    if (kind.inCost && !(one.cost || "").includes(kind.inCost)) return false;
    // Before anything was chosen there is nothing that is of it.
    if (kind.chosen) {
      const chosen = one.from?.chosen?.[kind.chosen];
      if (!chosen || !(kind.chosen === "color" ? one.colors().includes(chosen) : has(chosen))) return false;
    }
    return !types || types.some((words) => words.every(has));
  }
  // Whether the card with this number, as it is now, is of a kind. `from` is the one that asks.
  function is(game, id, kind, from) {
    const card = game.cards[id];
    if (!card) return false;
    const def = Game.defOf(game, card),
      face = Game.faceOf(game, card);
    // A spell that was dropped on the battlefield is no permanent.
    if (!card.down && Cards.isSpell(face.type) && Game.whereIs(game, id)?.zone === "battlefield") return false;
    return matches(
      {
        def,
        type: face.type,
        halves: face.halves,
        marks: face.marks,
        down: card.down,
        token: !!(card.token || def.token),
        every: face.every,
        cost: face.cost,
        counters: card.counters,
        commander: !!card.commander,
        stolen: card.seat !== PERSON && !card.token,
        from: game.cards[from],
        tapped: card.tapped,
        attacking: !!game.horde?.combat?.attackers.includes(id),
        creature: () => Game.isCreature(game, card),
        isOf: (word, own) => Boosts.isOf(game, id, word, own),
        colors: () => (card.down ? [] : colorsOf(def, face)),
        size: (i) => Number(aims().strengthOf(game, id)?.[i] ?? NaN),
        given: (i) => Game.given(game, card, i),
        grown: () => Game.given(game, card, 0) > 0,
        words: () => aims().wordsOf(game, id),
        is: (how) => SELF[how](game, id, {}),
      },
      kind,
    );
  }
  // The same of a card as it was written down: one that was cast or sacrificed may be gone. A
  // spell that has no card here comes with a face of its own.
  function was(game, { def: key, side = 0, token, spell, id }, kind, from) {
    const def = spell || game.defs[key],
      face = spell || (def && Cards.faceOf(def, side));
    if (!face) return false;
    return matches(
      {
        def,
        type: face.type,
        halves: face.halves,
        marks: face.marks,
        down: false,
        token: !!(token || def.token),
        every: face.every,
        cost: face.cost,
        from: game.cards[from],
        stolen: !!game.cards[id] && game.cards[id].seat !== PERSON && !token && !def.token,
        words: () => new Set(face.words?.own),
        creature: () => Cards.has(face.type, "Creature"),
        colors: () => colorsOf(def, face),
        size: (i) => Number((i ? face.toughness : face.power) ?? NaN),
      },
      kind,
    );
  }

  /* ---- Conditions ---- */

  const fieldOf = (game) => game.seats[PERSON].zones.battlefield.filter((id) => !game.cards[id].out);
  const named = (game, name) => fieldOf(game).some((id) => Game.defOf(game, game.cards[id]).plain.split(" // ").includes(name));
  const HELPERS = { monarch: "The Monarch", initiative: "The Initiative", blessing: "City's Blessing" };
  const opponents = (game) => (game.race && !game.race.over ? game.race.foes.filter((foe) => !foe.out) : []);

  // How many of it there were in this turn. Of a loss of life of the others, the greatest one.
  function counted(game, { turn, kind, whose, from, other }, id) {
    const past = game.past || {},
      of = (list = [], fits) => (kind ? list.filter(fits).length : list.length);
    if (whose) return Math.max(0, ...Object.values(past.theirs?.[turn] || {}), whose === "each" ? counted(game, { turn, kind }) : 0);
    if (turn === "cast" && from) return (past.cast || []).filter((each) => each.from === from && was(game, each, kind || {})).length;
    if (turn === "entered") return (past.entered || []).filter((each) => !(other && each.id === id) && was(game, each, kind || {})).length;
    if (turn === "cast" || turn === "sacrificed") return of(past[turn], (each) => was(game, each, kind));
    if (turn === "attacked") return of(past.attacked, (id) => is(game, id, kind));
    if (turn === "discarded") return of(past.discarded, (id) => is(game, id, kind));
    if (turn === "drew" || turn === "landed" || turn === "made") return past[turn] || 0;
    if (turn === "died") return past.deaths ?? Number(!!past.died);
    if (turn === "gained") return past.gainedLife ?? Number(!!past.gained);
    if (turn === "lost") return past.lostLife || 0;
    return Number(!!past[turn]);
  }
  const SELF = {
    tapped: (game, id) => game.cards[id].tapped,
    untapped: (game, id) => !game.cards[id].tapped,
    attacking: (game, id) => !!(game.horde?.combat?.attackers.includes(id) || game.past?.attacked?.includes(id)),
    attached: (game, id) => !!game.cards[id].on,
    equipped: (game, id) => Game.attachedTo(game, id).some((on) => Cards.has(Game.faceOf(game, on).type, "Equipment")),
    "face-down": (game, id) => !!game.cards[id].down,
    enchanted: (game, id) => Game.attachedTo(game, id).some((on) => Cards.has(Game.faceOf(game, on).type, "Aura")),
    modified: (game, id) =>
      Object.values(game.cards[id].counters).some((n) => n > 0) ||
      SELF.equipped(game, id) ||
      Game.attachedTo(game, id).some((on) => on.seat === PERSON && Cards.has(Game.faceOf(game, on).type, "Aura")),
    cast: (game, id, { from }) => !!game.past?.cast?.some((each) => each.id === id && (!from || each.from === from)),
    attacked: (game, id) => !!game.past?.attacked?.includes(id),
    // What was paid for it is not written anywhere.
    kicked: () => false,
  };

  const theirField = (game) => (game.seats[HORDE]?.zones.battlefield || []).filter((id) => !game.cards[id].out);
  /* `came` are the cards that came with the moment (offers.js), for what is asked of them. */
  function holds(game, id, condition, came = []) {
    if (typeof condition === "string") return !!game.past?.[condition];
    if (condition.not) return !holds(game, id, condition.not, came);
    if (condition.both) return condition.both.every((each) => holds(game, id, each, came));
    if (condition.either) return condition.either.some((each) => holds(game, id, each, came));
    if (condition.host) return !!game.cards[id]?.on && holds(game, game.cards[id].on, condition.host);
    // Known to nobody but the person.
    if (condition.told || condition.sent) return false;
    const size = (one, i) => Number(aims().strengthOf(game, one)?.[i] ?? NaN);
    if (condition.outgrown) return came.some((one) => one !== id && game.cards[one] && [0, 1].some((i) => size(one, i) > size(id, i)));
    if (condition.led) return (game.horde?.combat?.attackers || game.past?.attacked || []).some((one) => one !== id && Game.whereIs(game, one)?.zone === "battlefield" && size(one, 0) > size(id, 0));
    if (condition.here) return Game.whereIs(game, id)?.zone === "battlefield";
    if (condition.it) return came.length > 0 && came.every((one) => holds(game, one, condition.it));
    if (condition.came) return within(came.length, condition);
    if (condition.phase === "first") return !game.horde?.on && !game.away && !game.past?.again;
    // The fight of the horde is a combat too.
    if (condition.phase === "combat") return game.phase === "combat" || !!game.horde?.combat;
    if (condition.phase) return !game.horde?.on && !game.away && condition.phase.includes(game.phase);
    if (condition.chosen) return game.cards[id]?.chosen?.word === condition.chosen;
    const person = game.seats[PERSON],
      card = game.cards[id];
    if (condition.more) {
      const many = (list) => list.filter((other) => is(game, other, condition.more, id)).length;
      return many(theirField(game)) > many(fieldOf(game));
    }
    if (condition.control) {
      const { side, total } = condition,
        all = [...(side === "theirs" ? [] : fieldOf(game)), ...(side ? theirField(game) : [])],
        found = all.filter((other) => !(condition.other && other === id) && is(game, other, condition.control, id));
      if (condition.powers) return within(new Set(found.map((each) => Number(aims().strengthOf(game, each)?.[0]))).size, condition);
      if (condition.names) return within(new Set(found.map((each) => Game.defOf(game, game.cards[each]).plain)).size, condition);
      if (!total) return within(found.length, condition);
      return within(found.reduce((sum, each) => sum + (Number(aims().strengthOf(game, each)?.[total === "power" ? 0 : 1]) || 0), 0), condition);
    }
    if (condition.life === "you" && condition.over != null) return person.life >= game.options.life + condition.over;
    if (condition.life === "you") return within(person.life, condition);
    if (condition.life) return opponents(game).some(({ life }) => inRange(life, condition));
    if (condition.ahead) return opponents(game).some(({ life }) => person.life > life);
    if (condition.behind) return opponents(game).some(({ life }) => person.life < life);
    if (condition.party) return within(aims().amount(game, { party: true }, {}) || 0, condition);
    if (condition.poison) return opponents(game).some(({ poison }) => within(poison, condition));
    if (condition.zone) {
      const list = person.zones[condition.zone],
        fits = condition.kind ? list.filter((other) => is(game, other, condition.kind)) : list;
      if (!condition.types) return within(fits.length, condition);
      const TYPES = ["Artifact", "Battle", "Creature", "Enchantment", "Instant", "Kindred", "Land", "Planeswalker", "Sorcery"],
        found = TYPES.filter((type) => fits.some((other) => Cards.has(Game.defOf(game, game.cards[other]).faces[0].type, type)));
      return within(found.length, condition);
    }
    if (condition.turn) return within(counted(game, condition, id), condition);
    if (condition.yourTurn != null) return condition.yourTurn === !(game.horde?.on || game.away || game.active !== PERSON);
    if (condition.kept) return within(game.seats.reduce((n, { zones }) => n + zones.exile.filter((other) => game.cards[other].by === id).length, 0), condition);
    if (condition.commander)
      return fieldOf(game).some((other) => game.cards[other].commander && (condition.commander === "any" || game.cards[other].seat === PERSON));
    if (condition.has) return named(game, HELPERS[condition.has]);
    // What is left is about the card itself.
    if (!card) return false;
    if (condition.is) return is(game, id, condition.is, id);
    if (condition.self) return SELF[condition.self](game, id, condition);
    if (condition.of) {
      const n = Number(aims().strengthOf(game, id)?.[condition.of === "power" ? 0 : 1] ?? NaN);
      return inRange(n, condition);
    }
    if (condition.counters !== undefined) {
      const n = condition.counters
        ? card.counters[condition.counters] || 0
        : Object.values(card.counters).reduce((sum, each) => sum + each, 0);
      return within(n, condition);
    }
    return false;
  }
  /* Whether a no of `holds` is only for not knowing. A sacrifice is only known when somebody says it
   * was one: with a card of the person in the graveyard that may have been one, a "no" is not to
   * be trusted. Neither is one about cards that the opponents have somewhere else, or about how a
   * spell was paid for. */
  const isElsewhere = (game) => !game.horde && (opponents(game).length > 0 || !!game.ghost);
  function unsure(game, condition, id, came = []) {
    if (typeof condition === "string" || holds(game, id, condition, came)) return false;
    if (condition.both) return condition.both.every((each) => holds(game, id, each, came) || unsure(game, each, id, came));
    if (condition.either) return condition.either.some((each) => unsure(game, each, id, came));
    // A yes that is not known to be one gives a no that is not known either.
    if (condition.not) return false;
    if (condition.it) return came.length > 0 && came.every((one) => holds(game, one, condition.it) || unsure(game, condition.it, one));
    if (condition.told || condition.sent) return true;
    // The blows of an attack bring the table to what comes after them, which may be another combat.
    if (condition.phase === "first") return game.past?.again === 1 && game.phase === "combat" && !!(game.race || game.horde) && !game.horde?.on;
    if (condition.chosen) return !game.cards[id]?.chosen?.word;
    if (condition.self === "kicked") return SELF.cast(game, id, {});
    if (condition.more || condition.side === "theirs") return isElsewhere(game);
    if (condition.whose) return !!game.ghost && !opponents(game).length && !game.horde;
    return condition.turn === "sacrificed" && !!game.past?.buried;
  }
  // And a yes that is one: there is none of them here, and somewhere else there may be.
  function trusted(game, condition, id, came = []) {
    if (condition.both) return condition.both.every((each) => trusted(game, each, id, came));
    if (condition.either) return condition.either.some((each) => holds(game, id, each, came) && trusted(game, each, id, came));
    if (condition.not) return !unsure(game, condition.not, id, came);
    return !(condition.side === "any" && condition.most != null && isElsewhere(game));
  }

  return { is, was, holds, unsure, trusted, colorsOf };
});
