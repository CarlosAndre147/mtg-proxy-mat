/* What the table may offer to do after an action: a card of the person answers to something that
 * just happened (answers.js), and here is told which card it was, how many times and with what
 * ordinary actions it is done. Nothing here changes the game, and nothing goes in its record
 * until the person says yes: what is offered is only forgotten when nobody wants it.
 *
 * An offer is { id, def, side, n, does, may, gone }: the card, its kind, how many times it
 * answered, what it does each time, and whether the card had already left. */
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
  function is(game, id, { types, token, without }) {
    const card = game.cards[id],
      { type } = Game.faceOf(game, card),
      has = (word) => (word === "Creature" ? Game.isCreature(game, card) : !card.down && Cards.has(type, word));
    if (token != null && token !== !!(card.token || Game.defOf(game, card).token)) return false;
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
    const n = ones.filter(
      (one) =>
        !(when.other && one.id === id) &&
        (!when.side || (when.side === "mine") === (one.seat === PERSON)) &&
        is(state, one.id, when),
    ).length;
    return when.once ? Math.min(1, n) : n;
  }

  // What changes each thing it does, when it is not told by its own name.
  const BENT = { drain: ["lose"], burn: ["lose", "burn"], player: ["count"] };
  const bentBy = ({ do: what }, bent) => (BENT[what] || [what]).some((each) => bent.has(each));
  const alive = (game) => (game.race && !game.race.over ? game.race.foes.flatMap((foe, n) => (foe.out ? [] : [n])) : []);
  // What of it there is to do in this game, or nothing when a part of it is not for the table.
  function partOf(game, id, does) {
    const kept = does.filter((each) => (each.do !== "drain" && each.do !== "burn") || game.race || game.horde);
    for (const each of kept) {
      if (each.do === "drain" || each.do === "burn") {
        // The horde has no life to lose: only damage takes cards from it.
        if (game.horde && each.do === "drain") return null;
        if (game.race && !alive(game).length) return null;
        const words = game.cards[id] ? Keywords.on(game, id, Game) : new Set();
        if (each.do === "burn" && (words.has("lifelink") || words.has("infect"))) return null;
      }
    }
    return kept.length ? kept : null;
  }

  /* ---- Following a game ---- */

  function watch() {
    let run = null, // the life changed point by point, which is one thing that happened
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
    function find(before, game, told, news) {
      const bent = bentIn(before, game),
        offers = [];
      if (bent.has("all")) return offers;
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
          (face.answers || []).forEach(({ when, does, may }) => {
            const n = when
              .filter(({ what }) => /^(dies|leaves|attacks)$/.test(what) === looksBack)
              // What came with it is seen by a card that just entered, and nothing else is.
              .filter(({ what }) => looksBack || what === "enters" || old.includes(id))
              .filter(({ what }) => !(what === "dies" && bent.has("dies")))
              .reduce((sum, each) => sum + timesOf(id, each, news), 0);
            if (!n || n > MOST) return;
            const part = partOf(state, id, does);
            if (!part || part.some((each) => bentBy(each, bent))) return;
            const gone = !mine.includes(id);
            if (gone && part.some((each) => each.do === "count" && each.on === "self")) return;
            offers.push({ id, def: card.copy || card.def, side: card.side, n, does: part, ...(may && { may }), ...(gone && { gone }) });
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
          if (again) seen = [];
          return [];
        }
        return find(before, game, told, happened(before, game, told, { gained: gainsOf(before, game, told, action), step: stepsOf(before, game, at) }));
      },
      // A step of the turn that comes with no action, as the combat while the attack is chosen.
      came(step, game, at = 0) {
        if (!playing(game) || !first(step, game, at)) return [];
        return find(game, game, [], happened(game, game, [], { gained: 0, step: [step] }));
      },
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
      const key = JSON.stringify([offer.def, offer.side, offer.may, offer.does]);
      if (groups.has(key)) groups.get(key).push(offer);
      else groups.set(key, [offer]);
    }
    return [...groups.values()];
  }
  // Whether it can still be done. A card that left takes with it what it had not done yet.
  const stands = (game, offer) => offer.gone || fieldOf(game, PERSON).includes(offer.id);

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
    if (!token.power && !KNOWN.includes(token.name) && !(part && !/\bCreature\b/.test(part.type_line))) return null;
    return written(token, part);
  }

  // The ordinary actions of one offer, as if the person did each of them. `kindOf` gives the kind
  // of card of a token.
  function actionsOf(game, offer, kindOf) {
    const actions = [];
    for (let i = 0; i < offer.n; i++)
      for (const { do: what, n, kind, on, token, tapped } of offer.does) {
        if (what === "draw" || what === "mill") actions.push({ type: what, n });
        else if (what === "gain" || what === "lose") actions.push({ type: "life", by: what === "gain" ? n : -n });
        else if (what === "player") actions.push({ type: "player", kind, by: n });
        else if (what === "create") actions.push({ type: "create", def: kindOf(token, offer), n, tapped: !!tapped });
        else if (what === "drain" || what === "burn")
          actions.push(...(game.horde ? [{ type: "horde", do: "hit", n }] : alive(game).map((foe) => ({ type: "hit", foe, life: n }))));
        else if (what === "count")
          actions.push(
            on === "self"
              ? { type: "count", ids: [offer.id], kind, by: n }
              : {
                  type: "count",
                  ids: fieldOf(game, PERSON).filter((id) => Game.isCreature(game, game.cards[id]) && !game.cards[id].out && !(on === "others" && id === offer.id)),
                  kind,
                  by: n,
                },
          );
      }
    return actions;
  }
  // All of them in one step to undo, and who it was for the log.
  const answer = (game, offers, kindOf) => ({
    type: "answer",
    by: offers.map(({ def, side }) => ({ def, side })),
    then: offers.flatMap((offer) => actionsOf(game, offer, kindOf)),
  });
  // How many cards are looked at when the rest is done.
  const looksAt = (offers) => offers.reduce((sum, { n, does }) => sum + n * does.reduce((all, each) => all + (each.do === "look" ? each.n : 0), 0), 0);

  return { watch, grouped, stands, tokenFor, answer, looksAt };
});
