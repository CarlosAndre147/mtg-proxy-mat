/* What the table can check about a game: whether a card is of a kind, as answers.js reads it,
 * and whether a condition holds ("if you control three or more artifacts"). Nothing here changes
 * the game.
 *
 * A kind is { types?, token?, without?, color?, tapped?, attacking?, power?, toughness?, mv? },
 * the numbers as { least?, most? }. A color is a letter, "C" for none and "M" for more than one,
 * and `without` may have letters of colors among its words.
 *
 * A condition is one of the three words the game keeps for the turn ("left", "died", "gained"),
 * or one object. `least` is one when there is no `most`.
 *   { control: KIND, other?, total?: "power", least?, most? }   permanents of the person
 *   { life: "you" | "opponent", least?, most? }   { ahead: true }  more life than an opponent
 *   { zone: "hand" | "graveyard" | "library", kind?, types?: true, least?, most? }
 *   { of: "power" | "toughness", least?, most? }   { counters: kind or null, least?, most? }
 *   { self: "tapped" | "untapped" | "attacking" | "equipped" | "enchanted" | "modified" | "cast", from? }
 *   { turn: "cast" | "attacked" | "drew" | "gained" | "lost" | "landed" | "left" | "died" |
 *           "diedMine" | "sacrificed" | "discarded", kind?, least?, most? }
 *   { yourTurn: true | false }   { commander: "yours" | "any" }
 *   { has: "monarch" | "initiative" | "blessing" }   { poison: "opponent", least?, most? }
 * The ones about the card itself are of the one that says them. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(node ? require("./game.js") : root.PlayGame, node ? require("./cards.js") : root.PlayCards, node ? require("./boosts.js") : root.PlayBoosts);
  if (node) module.exports = api;
  else root.PlayConditions = api;
})(globalThis, function (Game, Cards, Boosts) {
  "use strict";
  const PERSON = 0;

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
    const has = (word) => (word === "Creature" ? one.creature() : !down && (one.isOf || ((_, own) => own))(word, Cards.has(type, word))),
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
    return !types || types.some((words) => words.every(has));
  }
  // Whether the card with this number, as it is now, is of a kind.
  function is(game, id, kind) {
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
        down: card.down,
        token: !!(card.token || def.token),
        tapped: card.tapped,
        attacking: !!game.horde?.combat?.attackers.includes(id),
        creature: () => Game.isCreature(game, card),
        isOf: (word, own) => Boosts.isOf(game, id, word, own),
        colors: () => (card.down ? [] : colorsOf(def, face)),
        size: (i) => Number(Game.strengthOf(game, card)?.[i] ?? NaN),
      },
      kind,
    );
  }
  // The same of a card as it was written down: one that was cast or sacrificed may be gone.
  function was(game, { def: key, side = 0, token }, kind) {
    const def = game.defs[key],
      face = def && Cards.faceOf(def, side);
    if (!face) return false;
    return matches(
      {
        def,
        type: face.type,
        down: false,
        token: !!(token || def.token),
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

  // How many of it there were in this turn.
  function counted(game, { turn, kind }) {
    const past = game.past || {},
      of = (list = [], fits) => (kind ? list.filter(fits).length : list.length);
    if (turn === "cast" || turn === "sacrificed") return of(past[turn], (each) => was(game, each, kind));
    if (turn === "attacked") return of(past.attacked, (id) => is(game, id, kind));
    if (turn === "discarded") return of(past.discarded, (id) => is(game, id, kind));
    if (turn === "drew" || turn === "landed") return past[turn] || 0;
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
    enchanted: (game, id) => Game.attachedTo(game, id).some((on) => Cards.has(Game.faceOf(game, on).type, "Aura")),
    modified: (game, id) =>
      Object.values(game.cards[id].counters).some((n) => n > 0) ||
      SELF.equipped(game, id) ||
      Game.attachedTo(game, id).some((on) => on.seat === PERSON && Cards.has(Game.faceOf(game, on).type, "Aura")),
    cast: (game, id, { from }) => !!game.past?.cast?.some((each) => each.id === id && (!from || each.from === from)),
  };

  function holds(game, id, condition) {
    if (typeof condition === "string") return !!game.past?.[condition];
    const person = game.seats[PERSON],
      card = game.cards[id];
    if (condition.control) {
      const found = fieldOf(game).filter((other) => !(condition.other && other === id) && is(game, other, condition.control));
      if (!condition.total) return within(found.length, condition);
      return within(found.reduce((sum, each) => sum + (Number(Game.strengthOf(game, game.cards[each])?.[0]) || 0), 0), condition);
    }
    if (condition.life === "you") return within(person.life, condition);
    if (condition.life) return opponents(game).some(({ life }) => inRange(life, condition));
    if (condition.ahead) return opponents(game).some(({ life }) => person.life > life);
    if (condition.poison) return opponents(game).some(({ poison }) => within(poison, condition));
    if (condition.zone) {
      const list = person.zones[condition.zone],
        fits = condition.kind ? list.filter((other) => is(game, other, condition.kind)) : list;
      if (!condition.types) return within(fits.length, condition);
      const TYPES = ["Artifact", "Battle", "Creature", "Enchantment", "Instant", "Kindred", "Land", "Planeswalker", "Sorcery"],
        found = TYPES.filter((type) => fits.some((other) => Cards.has(Game.defOf(game, game.cards[other]).faces[0].type, type)));
      return within(found.length, condition);
    }
    if (condition.turn) return within(counted(game, condition), condition);
    if (condition.yourTurn != null) return condition.yourTurn === !(game.horde?.on || game.active !== PERSON);
    if (condition.commander)
      return fieldOf(game).some((other) => game.cards[other].commander && (condition.commander === "any" || game.cards[other].seat === PERSON));
    if (condition.has) return named(game, HELPERS[condition.has]);
    // What is left is about the card itself.
    if (!card) return false;
    if (condition.self) return SELF[condition.self](game, id, condition);
    if (condition.of) {
      const n = Number(Game.strengthOf(game, card)?.[condition.of === "power" ? 0 : 1] ?? NaN);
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
  /* A sacrifice is only known when somebody says it was one. With a card of the person in the
   * graveyard that may have been one, a "no" here is not to be trusted. */
  const unsure = (game, condition) => condition.turn === "sacrificed" && !!game.past?.buried && !holds(game, "", condition);

  return { is, was, holds, unsure, colorsOf };
});
