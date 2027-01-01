/* A combat before it happens: who can block whom, and what a set of blocks leads to. It
 * only answers. What it says is shown to the person, who may change it, and what is left
 * at the end is applied by an action (horde.js).
 *
 * `view` tells how to read a creature: { strength(game, id) -> [power, toughness] as they
 * are shown, words(game, id) -> its abilities }. A number that is not one, such as a star,
 * is asked for and never guessed. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(
    node ? require("./game.js") : root.PlayGame,
    node ? require("./cards.js") : root.PlayCards,
    node ? require("./keywords.js") : root.PlayKeywords,
  );
  if (node) module.exports = api;
  else root.PlayCombat = api;
})(globalThis, function (Game, Cards, Keywords) {
  "use strict";
  const plainView = {
    strength: (game, id) => Game.strengthOf(game, game.cards[id]),
    // Counters may be abilities too: a flying counter. Equipment, auras and the other cards of
    // its side give their keywords as well.
    words(game, id) {
      const card = game.cards[id],
        own = card.down ? [] : Game.faceOf(game, card).abilities || [];
      return [...own, ...Object.keys(card.counters), ...Keywords.on(game, id, Game)];
    },
  };

  // Everything about a creature that a combat needs, read once.
  function reader(game, view) {
    const known = new Map();
    return (id) => {
      if (known.has(id)) return known.get(id);
      const card = game.cards[id],
        words = new Set(view.words(game, id)),
        numbers = view.strength(game, id),
        read = (text) => (/^-?\d+$/.test(text) ? Number(text) : null),
        it = {
          id,
          words,
          power: numbers ? read(numbers[0]) : null,
          toughness: numbers ? read(numbers[1]) : null,
          fights: !!numbers,
          regen: !!card.regen,
          face: card.down ? { type: "Creature" } : Game.faceOf(game, card),
          colors: card.down ? [] : Game.defOf(game, card).colors || [],
        };
      it.hues = card.down ? [] : it.face.tint || (Game.defOf(game, card).token ? it.colors : (it.face.cost || "").match(/[WUBRG]/g) || []);
      // A star, an X and half a point are not numbers to count with.
      if (numbers) it.missing = [it.power == null && "power", it.toughness == null && "toughness"].filter(Boolean);
      it.first = words.has("first strike") || words.has("double strike");
      it.twice = words.has("double strike");
      known.set(id, it);
      return it;
    };
  }
  // Whether damage, blocks and targets from `from` are kept away from `to`.
  function guarded(to, from) {
    for (const word of to.words) {
      if (!word.startsWith("protection from ")) continue;
      const what = word.slice(16);
      if (what === "everything" || (what === "colors" && from.colors.length) || from.colors.includes(what)) return true;
      const type = what.replace(/s$/, "");
      if (/^[a-z]+$/i.test(type) && type.length > 1 && new RegExp(`\\b${type}\\b`, "i").test(from.face.type))
        return true;
    }
    return false;
  }

  // The card that keeps it from attacking, whoever has that card.
  function keeperOf(game, id, view = plainView) {
    const words = view.words(game, id);
    return Keywords.keeper(game, id, Game, (word) => words.includes(word));
  }
  function canAttack(game, id, view = plainView) {
    const card = game.cards[id],
      { fights, face, words } = reader(game, view)(id);
    return (
      fights &&
      Cards.has(face.type, "Creature") &&
      !card.tapped &&
      !card.out &&
      (!words.has("defender") || words.has("ignores defender")) &&
      !words.has("can't attack") &&
      !keeperOf(game, id, view)
    );
  }
  // Fear, intimidate and skulk: who is kept from stopping `other` by what it is.
  function daunted(own, other) {
    const isArtifact = Cards.has(own.face.type, "Artifact");
    return (
      (other.words.has("fear") && !isArtifact && !own.hues.includes("B")) ||
      (other.words.has("intimidate") && !isArtifact && !own.hues.some((hue) => other.hues.includes(hue))) ||
      (other.words.has("skulk") && own.power != null && other.power != null && own.power > other.power)
    );
  }
  // Any permanent with power and toughness can stop another: the person knows whether the
  // vehicle has its crew.
  function canBlock(game, id, attacker, view = plainView, look = reader(game, view)) {
    const card = game.cards[id],
      own = look(id),
      other = look(attacker);
    if (!own.fights || card.tapped || card.out || own.words.has("can't block")) return false;
    if (other.words.has("unblockable") || guarded(other, own) || daunted(own, other)) return false;
    if (other.words.has("shadow") !== own.words.has("shadow")) return false;
    if (own.words.has("blocks flying only") && !other.words.has("flying")) return false;
    return !other.words.has("flying") || own.words.has("flying") || own.words.has("reach");
  }
  // Which of `ids` can stop each attacker. One with menace needs two of them.
  function blockersOf(game, attackers, ids, view = plainView) {
    const look = reader(game, view);
    return Object.fromEntries(
      attackers.map((attacker) => {
        const can = ids.filter((id) => canBlock(game, id, attacker, view, look));
        return [attacker, look(attacker).words.has("menace") && can.length < 2 ? [] : can];
      }),
    );
  }
  // The blocks that do not stand: [{ attacker, why }].
  function wrongBlocks(game, blocks, view = plainView) {
    const look = reader(game, view),
      wrong = [];
    for (const [attacker, ids] of Object.entries(blocks)) {
      if (!ids.length) continue;
      if (look(attacker).words.has("menace") && ids.length < 2) wrong.push({ attacker, why: "menace" });
      for (const id of ids) if (!canBlock(game, id, attacker, view, look)) wrong.push({ attacker, id, why: "cannot" });
    }
    return wrong;
  }

  /* ---- What it leads to ---- */

  /* `blocks` is { attacker: [blockers] }, and an attacker that is there with nobody was blocked
   * by creatures that are gone. The answer:
   *   life, poison   what the defending player loses and gets
   *   gain           what they win from lifelink
   *   hits           { attacker: damage to the player }
   *   dies           the creatures that die, on both sides
   *   saved          the ones that regenerate instead, when there are any
   *   counters       { id: { kind: by } }
   *   unknown        numbers to ask for, and then nothing else is known
   *   doubts         creatures whose text may change this */
  function predict(game, attackers, blocks = {}, view = plainView) {
    const look = reader(game, view),
      all = attackers.map((id) => ({ it: look(id), by: (blocks[id] || []).map(look), stopped: !!blocks[id] })),
      out = { life: 0, poison: 0, gain: 0, hits: {}, dies: [], counters: {}, unknown: [], doubts: [] };
    for (const { it, by } of all) {
      // The toughness of one that nobody stops does not matter.
      for (const { id, missing } of by.length
        ? [it, ...by]
        : [{ id: it.id, missing: it.power == null ? ["power"] : [] }])
        for (const which of missing || [])
          if (!out.unknown.some((other) => other.id === id && other.which === which)) out.unknown.push({ id, which });
      if (by.length)
        for (const { id, words } of [it, ...by]) if (words.has("text") && !out.doubts.includes(id)) out.doubts.push(id);
    }
    if (out.unknown.length) return out;

    const hurt = new Map(), // damage on each one
      dead = new Set(),
      saved = new Set(), // of the dead, the ones that regenerate: they fight no more all the same
      shields = new Set(),
      count = (id, kind, by) => {
        const own = (out.counters[id] ||= {});
        own[kind] = (own[kind] || 0) + by;
      },
      weaker = (it) => out.counters[it.id]?.["-1/-1"] || 0,
      left = (it) => it.toughness - weaker(it) - (hurt.get(it.id) || 0),
      needs = (from, to) => Math.max(0, from.words.has("deathtouch") ? Math.min(1, left(to)) : left(to));

    // What `from` deals to `to`, all at once with the others of the same step.
    const pending = [];
    function deal(from, to, n) {
      if (n <= 0 || guarded(to, from)) return;
      pending.push(() => {
        if (shields.has(to.id) || Game.prevented(game, from.id, to.id)) return;
        // One shield counter stands for all the damage of a step.
        if ((game.cards[to.id].counters.shield || 0) + (out.counters[to.id]?.shield || 0) > 0) {
          shields.add(to.id);
          return count(to.id, "shield", -1);
        }
        if (from.words.has("infect") || from.words.has("wither")) count(to.id, "-1/-1", n);
        else hurt.set(to.id, (hurt.get(to.id) || 0) + n);
        if (from.words.has("lifelink") && !attackers.includes(from.id)) out.gain += n;
        if (left(to) <= 0 || from.words.has("deathtouch")) {
          const gone = to.toughness - weaker(to) <= 0;
          if (gone || !to.words.has("indestructible")) dead.add(to.id);
          // It is no use to one with no toughness left.
          if (gone) saved.delete(to.id);
          else if (to.regen && dead.has(to.id)) saved.add(to.id);
        }
      });
    }
    // Lethal damage to as many as it can, from the easiest one. What is left goes to the
    // last of them, or is given back to run over the player.
    function share(from, to, power) {
      const order = to
        .map((it) => ({ it, need: needs(from, it), safe: it.words.has("indestructible") || guarded(it, from) }))
        .sort((a, b) => a.safe - b.safe || a.need - b.need);
      let rest = power;
      order.forEach(({ it, need }, i) => {
        const over = i === order.length - 1 && !from.words.has("trample"),
          n = over ? rest : Math.min(rest, need);
        deal(from, it, n);
        rest -= n;
      });
      return rest;
    }
    const stopping = new Map();
    for (const { it, by } of all) for (const { id } of by) stopping.set(id, [...(stopping.get(id) || []), it]);

    for (const early of [true, false]) {
      const strikes = (it) => !dead.has(it.id) && it.power > 0 && (early ? it.first : !it.first || it.twice),
        alive = (list) => list.filter((it) => !dead.has(it.id));
      for (const { it, by, stopped } of all) {
        if (!strikes(it)) continue;
        const facing = alive(by),
          rest = facing.length ? share(it, facing, it.power) : it.power,
          through = (stopped && !it.words.has("trample")) || Game.prevented(game, it.id, "you") ? 0 : rest;
        if (through <= 0) continue;
        if (it.words.has("infect")) out.poison += through;
        else out.life += through;
        out.hits[it.id] = (out.hits[it.id] || 0) + through;
      }
      const done = new Set();
      for (const { by } of all)
        for (const it of by) {
          if (done.has(it.id) || !strikes(it)) continue;
          done.add(it.id);
          const facing = alive(stopping.get(it.id));
          if (facing.length)
            share({ ...it, words: new Set([...it.words].filter((w) => w !== "trample")) }, facing, it.power);
        }
      for (const land of pending.splice(0)) land();
      shields.clear();
    }
    out.dies = [...dead].filter((id) => !saved.has(id));
    if (saved.size) out.saved = [...saved];
    return out;
  }

  // The damage of creatures that nobody blocks, as the ones a person sends at the horde.
  function force(game, ids, view = plainView) {
    const look = reader(game, view),
      out = { n: 0, gain: 0, poison: 0, unknown: [] };
    for (const it of ids.map(look)) {
      if (!it.fights || Game.prevented(game, it.id)) continue;
      if (it.power == null) out.unknown.push({ id: it.id, which: "power" });
      const times = it.twice ? 2 : 1,
        n = Math.max(0, it.power || 0) * times,
        toxic = [...it.words].reduce((sum, word) => sum + (/^toxic (\d+)/.exec(word)?.[1] | 0), 0);
      if (it.words.has("infect")) out.poison += n;
      else out.n += n;
      if (n) out.poison += toxic * times;
      if (it.words.has("lifelink")) out.gain += n;
    }
    return out;
  }

  return { plainView, keeperOf, canAttack, canBlock, blockersOf, wrongBlocks, predict, force, guarded, reader };
});
