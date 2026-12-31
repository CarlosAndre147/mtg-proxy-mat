/* What the table may offer to do after an action: a card of the person answers to something that
 * just happened (answers.js), and here is told which card it was, how many times and with what
 * ordinary actions it is done. Nothing here changes the game, and nothing goes in its record
 * until the person says yes: what is offered is only forgotten when nobody wants it.
 *
 * An offer is { id, def, side, n, does, may, gone }: the card, its kind, how many times it
 * answered, what it does each time, and whether the card had already left. What the
 * table saw come and does not know how to do is in `byHand`: { id, def, side, gone, says }. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(
    node ? require("./game.js") : root.PlayGame,
    node ? require("./cards.js") : root.PlayCards,
    node ? require("./keywords.js") : root.PlayKeywords,
  );
  if (node) module.exports = api;
  else root.PlayOffers = api;
})(globalThis, function (Game, Cards, Keywords) {
  "use strict";
  const PERSON = 0,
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
  // A card that only reminds of a rule is nothing that enters or leaves.
  const isThing = (type) => /\b(?:Creature|Artifact|Enchantment|Land|Planeswalker|Battle|Kindred|Tribal)\b/.test(type);
  function is(game, id, { types, token, without }) {
    const card = game.cards[id],
      { type } = Game.faceOf(game, card),
      has = (word) => (word === "Creature" ? Game.isCreature(game, card) : !card.down && Cards.has(type, word));
    if (token != null && token !== !!(card.token || Game.defOf(game, card).token)) return false;
    if (!card.down && !isThing(type)) return false;
    if (without?.some(has)) return false;
    return !types || types.some((words) => words.every(has));
  }

  /* ---- What just happened ---- */

  function happened(before, game, told, { gained, step }) {
    const were = new Map(everyone(before).map((one) => [one.id, one])),
      are = new Map(everyone(game).map((one) => [one.id, one])),
      gone = new Map(told.filter((each) => each.what === "gone").map((each) => [each.id, each.zone])),
      left = [...were.values()].filter(({ id }) => !are.has(id)),
      buried = (id) => gone.get(id) === "graveyard" || game.seats.some(({ zones }) => zones.graveyard.includes(id)),
      // The attack of the person, in a race or against the horde.
      sent = new Set(told.flatMap(({ what, ids }) => ((what === "attack" || what === "hit") && ids) || []));
    return {
      enters: { state: game, ones: [...are.values()].filter(({ id }) => !were.has(id)) },
      leaves: { state: before, ones: left },
      dies: { state: before, ones: left.filter(({ id }) => buried(id)) },
      attacks: { state: before, ones: fieldOf(before, PERSON).filter((id) => sent.has(id)).map((id) => ({ id, seat: PERSON })) },
      life: gained,
      step,
    };
  }
  // How many times a card answers to it, for one of its moments.
  function timesOf(id, when, news) {
    if (when.what === "life") return news.life;
    const now = news[when.what];
    if (!now) return news.step.includes(when.what) ? 1 : 0;
    const { state, ones } = now;
    if (when.self) return ones.some((one) => one.id === id && one.seat === PERSON) ? 1 : 0;
    if (when.you) return ones.length ? 1 : 0;
    if (when.host) return ones.some((one) => one.id === state.cards[id]?.on) ? 1 : 0;
    const n = ones.filter(
      (one) =>
        !(when.other && one.id === id) &&
        (!when.side || (when.side === "mine") === (one.seat === PERSON)) &&
        is(state, one.id, when),
    ).length;
    return when.once ? Math.min(1, n) : n;
  }

  // What changes each thing it does, when it is not told by its own name.
  const BENT = {
    drain: ["lose"],
    burn: ["lose", "burn"],
    hurt: ["lose", "burn"],
    treat: ["gain"],
    ...Object.fromEntries(["player", "bolster", "explore", "proliferate"].map((what) => [what, ["count"]])),
    ...Object.fromEntries(["amass", "incubate"].map((what) => [what, ["create", "count"]])),
  };
  const bentBy = ({ do: what }, bent) => (BENT[what] || [what]).some((each) => bent.has(each));
  const alive = (game) => (game.race && !game.race.over ? game.race.foes.flatMap((foe, n) => (foe.out ? [] : [n])) : []);
  // What of it there is to do in this game, or nothing when a part of it is not for the table.
  function partOf(game, id, does) {
    const FOES = ["drain", "burn", "treat"],
      kept = does.filter((each) => !FOES.includes(each.do) || game.race || game.horde);
    for (const each of kept) {
      if (FOES.includes(each.do)) {
        // The horde has no life to lose: only damage takes cards from it.
        if (game.horde && each.do !== "burn") return null;
        if (game.race && !alive(game).length) return null;
        const words = game.cards[id] ? Keywords.on(game, id, Game) : new Set();
        if (each.do === "burn" && (words.has("lifelink") || words.has("infect"))) return null;
      }
    }
    return kept.length ? kept : null;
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
    function gainsOf(before, game, told, action) {
      if (action.type !== "life" || action.then) {
        run = null;
        return told.filter(({ what, from, to }) => what === "life" && to > from).length;
      }
      run ||= { from: before.seats[PERSON].life, said: false };
      if (run.said || game.seats[PERSON].life <= run.from) return 0;
      run.said = true;
      return 1;
    }
    function stepsOf(before, game, at) {
      const steps = [];
      if (game.turn > before.turn) steps.push("upkeep", "draw", "main");
      else if (game.phase !== before.phase && !game.horde?.on && ["combat", "second", "end"].includes(game.phase)) steps.push(game.phase);
      return steps.filter((step) => first(step, game, at));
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
          [...known, ...(face.hand || [])].forEach(({ when, does, may, turn, if: asked, ...more }, i) => {
            const says = more.says || face.says?.[i];
            if (asked && !game.past?.[asked]) return;
            let n = when
              .filter(({ what }) => /^(dies|leaves|attacks)$/.test(what) === looksBack)
              // What came with it is seen by a card that just entered, and nothing else is.
              .filter(({ what }) => looksBack || what === "enters" || old.includes(id))
              .filter(({ what }) => !(what === "dies" && bent.has("dies")))
              .reduce((sum, each) => sum + timesOf(id, each, news), 0);
            if (!n || n > MOST) return;
            const part = does && partOf(state, id, does),
              gone = !mine.includes(id);
            // Nobody here to do it to.
            if (does ? !part : !concerns(game, says)) return;
            if (gone && part?.some((each) => each.do === "count" && each.on === "self")) return;
            // Once each turn, and the turn of the horde is another one.
            if (turn && !first([id, i, !!game.horde?.on].join(), game, at)) return;
            if (turn) n = 1;
            const byHand = !part || bent.has("all") || part.some((each) => bentBy(each, bent));
            const one = { id, def: card.copy || card.def, side: card.side };
            if (byHand) return void hand.push({ ...one, says, ...(gone && { gone }) });
            const offer = { ...one, n, does: part, ...(may && { may }), ...(gone && { gone }) };
            offers.push(offer);
            WORDS.set(offer, says);
          });
        }
      }
      return offers;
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
        return find(before, game, told, happened(before, game, told, { gained: gainsOf(before, game, told, action), step: stepsOf(before, game, at) }), at);
      },
      // A step of the turn that comes with no action, as the combat while the attack is chosen.
      came(step, game, at = 0) {
        hand = [];
        if (!playing(game) || !first(step, game, at)) return [];
        return find(game, game, [], happened(game, game, [], { gained: 0, step: [step] }), at);
      },
      byHand: () => hand,
      // The game went back, or on again, to another point of its record.
      went(at) {
        run = null;
        seen = seen.filter(([, , then]) => then <= at);
      },
    };
  }

  // The same answer of the same kind of card is one line, however many times it came.
  function grouped(offers) {
    const groups = new Map();
    for (const offer of offers) {
      const about = offer.does.some(({ on }) => on === "host") && offer.id,
        key = JSON.stringify([offer.def, offer.side, offer.may, offer.does, about]);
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
    creaturesOf = (game) => fieldOf(game, PERSON).filter((id) => Game.isCreature(game, game.cards[id]) && !game.cards[id].out),
    armiesOf = (game) => creaturesOf(game).filter((id) => !game.cards[id].down && Cards.has(Game.faceOf(game, game.cards[id]).type, "Army"));
  // The one that bolster is for. With two that are as weak, the person chooses.
  function weakest(game) {
    const all = creaturesOf(game).map((id) => [id, Number(Game.strengthOf(game, game.cards[id])?.[1])]);
    if (all.some(([, n]) => Number.isNaN(n))) return null;
    const least = Math.min(...all.map(([, n]) => n)),
      found = all.filter(([, n]) => n === least);
    return found.length === 1 ? found[0][0] : null;
  }
  // The cards it is about, where that is told by the table.
  function onOf(game, offer, { do: what, on, to }) {
    const card = game.cards[offer.id];
    if (what === "bolster") return [weakest(game)].filter(Boolean);
    if (what === "amass") return armiesOf(game);
    if (to) return Game.whereIs(game, offer.id)?.zone === (offer.gone ? "graveyard" : "battlefield") ? [offer.id] : [];
    if (on === "self" || what === "explore") return card && Game.whereIs(game, offer.id)?.zone === "battlefield" ? [offer.id] : [];
    if (on === "host") return card?.on ? [card.on] : [];
    return creaturesOf(game).filter((id) => !(on === "others" && id === offer.id));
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
  function parts(game, offer) {
    const kept = [];
    for (const each of offer.does) {
      const { do: what, on } = each,
        ids = onOf(game, offer, each);
      if (what === "bolster" && !ids.length) {
        if (creaturesOf(game).length) return [];
        continue;
      }
      if (what === "amass" && ids.length > 1) return [];
      if ((on === "host" || on === "self" || what === "explore" || what === "send") && !ids.length) return [];
      if (what === "tap" || what === "untap") {
        if (!ids.some((id) => game.cards[id].tapped === (what === "untap"))) continue;
      } else if (what === "helper") {
        const own = ownOf(game, HELPERS[each.which]);
        if (own && (each.which !== "ring" || game.cards[own].counters[COUNTED] >= LAST)) continue;
      } else if (what === "proliferate" && !growing(game)) continue;
      kept.push(each);
    }
    return kept;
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

  /* The ordinary actions of one thing it does, as if the person did them, in the game as it is by
   * then. `kindOf` gives the kind of card of what comes to the table. */
  function actionsOf(game, offer, each, kindOf) {
    const { do: what, n, kind, which, tapped } = each,
      ids = onOf(game, offer, each),
      count = (kind, ids, by = n) => (ids.length ? [{ type: "count", ids, kind, by }] : []);
    if (what === "draw" || what === "mill") return [{ type: what, n }];
    if (what === "exile") return [{ type: "mill", n, zone: "exile" }];
    if (what === "gain") return [{ type: "life", by: n }];
    if (what === "lose" || what === "hurt") return [{ type: "life", by: -n }];
    if (what === "player") return [{ type: "player", kind, by: n }];
    if (what === "create") return [{ type: "create", def: kindOf(each, offer), n, tapped: !!tapped }];
    if (what === "incubate") return [{ type: "create", def: kindOf(each, offer), counters: { "+1/+1": n } }];
    if (what === "amass" && !ids.length) return [{ type: "create", def: kindOf(each, offer), counters: { "+1/+1": n } }];
    if (what === "amass" || what === "bolster") return count("+1/+1", ids);
    if (what === "helper") {
      const own = ownOf(game, HELPERS[which]);
      if (own) return which === "ring" ? count(COUNTED, [own], 1) : [];
      return [{ type: "create", def: kindOf(each, offer), ...(which === "ring" && { counters: { [COUNTED]: 1 } }) }];
    }
    if (what === "tap" || what === "untap") return [{ type: "tap", ids, on: what === "tap" }];
    if (what === "proliferate") return Array(n).fill(growing(game)).filter(Boolean);
    if (what === "send") return [{ type: "move", ids, ...(each.to === "hand" ? { zone: "hand" } : { zone: "library", place: each.to }) }];
    if (what === "count") return count(kind, ids);
    if (game.horde) return [{ type: "horde", do: "hit", n }];
    return alive(game).map((foe) => ({ type: "hit", foe, life: what === "treat" ? -n : n }));
  }
  /* All of them in one step to undo, and who it was for the log. It stops where the person has
   * to look at a card: `look` is how many, and `rest` what is offered again after that. */
  function answer(game, offers, kindOf) {
    const by = [],
      then = [],
      left = [...offers],
      act = (action) => {
        then.push(action);
        game = Game.apply(game, action).game;
      };
    let look = 0;
    while (left.length && !look) {
      const offer = left.shift(),
        does = parts(game, offer);
      if (offer.n > 1) left.unshift({ ...offer, n: offer.n - 1 });
      if (!does.length) continue;
      by.push({ def: offer.def, side: offer.side });
      for (const [i, each] of does.entries()) {
        if (each.do === "look") look = each.n;
        else if (each.do === "explore") {
          const [top] = game.seats[PERSON].zones.library;
          if (!top) continue;
          if (Cards.has(Game.defOf(game, game.cards[top]).faces[0].type, "Land")) act({ type: "move", ids: [top], zone: "hand" });
          else {
            act({ type: "count", ids: [offer.id], kind: "+1/+1", by: 1 });
            look = 1;
          }
        } else for (const action of actionsOf(game, offer, each, kindOf)) act(action);
        if (!look) continue;
        const after = does.slice(i + 1);
        if (after.length) left.unshift({ ...offer, n: 1, does: after });
        break;
      }
    }
    return { action: { type: "answer", by, then }, look, rest: left };
  }

  return { watch, saysOf, grouped, stands, parts, onOf, tokenOf, tokenFor, helperFor, growing, answer };
});
