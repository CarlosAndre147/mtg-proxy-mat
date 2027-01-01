// What only the person knows: a condition that the table has no way to check is asked with the words
// of the card, and the moments that nobody tells it of are offered as something that may have come.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Answers = require("../src/play/answers.js"),
  Cards = require("../src/play/cards.js"),
  Conditions = require("../src/play/conditions.js"),
  Effects = require("../src/play/effects.js"),
  Game = require("../src/play/game.js"),
  Offers = require("../src/play/offers.js");
require("../src/play/race.js");
const Tables = require("./helpers/horde-table.cjs");

const spell = (text, name = "Tester") => Effects.spellOf(text, name, "Instant"),
  does = (text) => Answers.read("When this creature enters, " + text, "Tester", "Creature — Human")[0]?.does;

function table(list) {
  const defs = {},
    lines = [["Filler", "Artifact", ""], ...list].map(([name, type_line, oracle_text = "", size]) => {
      const def = Cards.define({
        card: {
          id: name,
          name,
          layout: "normal",
          type_line,
          oracle_text,
          cmc: 1,
          ...(size && { power: size[0], toughness: size[1] }),
        },
      });
      defs[def.key] = def;
      return { def: def.key, n: 6, zone: "library" };
    }),
    t = {
      game: Game.apply(Game.start({ defs, list: lines, tokens: [] }, { seed: 5, options: { hand: 0, draw: false } }), { type: "keep" }).game,
      at: 0,
    },
    watch = Offers.watch({ unsure: true }),
    nameOf = (id) => Game.defOf(t.game, t.game.cards[id]).name;
  return Object.assign(t, {
    act(action) {
      const before = t.game,
        { game, told } = Game.apply(before, action);
      t.game = game;
      return (t.offers = watch.acted(before, game, told, action, ++t.at));
    },
    coming(sent) {
      return (t.offers = watch.attacking(sent, t.game, t.at));
    },
    put(name, zone = "battlefield") {
      const id = t.game.seats[0].zones.library.find((each) => nameOf(each) === name);
      t.act({ type: "move", ids: [id], zone });
      return id;
    },
    size: (id) => Game.strengthOf(t.game, t.game.cards[id]).join("/"),
    // Each question gets the answer of its place, and what was asked is told.
    run(answers = [], offers = t.offers) {
      const said = [];
      let left = [offers].flat();
      for (let i = 0; left.length && i < 20; i++) {
        const [first, ...others] = left,
          [ask] = Offers.asks(t.game, first);
        if (ask) said.push(ask.says);
        const did = Offers.answer(
          t.game,
          [
            ask
              ? {
                  ...first,
                  chosen: {
                    ...first.chosen,
                    [ask.i]: ask.ask === "may" ? (answers.shift() ? ["yes"] : []) : ask.ids.slice(0, ask.n),
                  },
                }
              : first,
            ...others,
          ],
          (each) => Offers.tokenFor(Offers.tokenOf(each)),
        );
        t.act(did.action);
        left = did.rest;
      }
      return said;
    },
  });
}

test("a condition that nobody can check here is asked with the words of the card", () => {
  assert.deepEqual(spell("Destroy target creature. If it was attacking, draw a card.").does.slice(1), [
    { do: "ask", may: true, says: "If it was attacking, draw a card." },
    { do: "draw", n: 1, hang: 1 },
  ]);
  // To cast it is not to say yes to that, even when all of it hangs from there.
  assert.deepEqual(
    [spell("Draw a card if the moon is full.").may, spell("Draw a card if the moon is full.").does],
    [undefined, [{ do: "ask", may: true, says: "Draw a card if the moon is full." }, { do: "draw", n: 1, hang: 0 }]],
  );
  assert.deepEqual(does("draw a card. If the moon is full, you may sacrifice a creature. If you do, draw a card.").slice(1), [
    {
      do: "ask",
      may: true,
      says: "If the moon is full, you may sacrifice a creature.",
    },
    {
      do: "sacrifice",
      on: { choose: { types: [["Creature"]] }, side: "mine", n: 1 },
      may: true,
      says: "Sacrifice a creature.",
      hang: 1,
    },
    { do: "draw", n: 1, hang: 2 },
  ]);
  // The name of the card is said as it is.
  assert.equal(spell("Draw a card. If Bolt was cast from exile, draw a card.", "Bolt").does[1].says, "If Bolt was cast from exile, draw a card.");
});

test("the other way of it is done when the answer is no", () => {
  const t = table([["Seer", "Creature — Human", "When this creature enters, draw a card. If the moon is full, draw three cards instead.", ["1", "1"]]]),
    hand = () => t.game.seats[0].zones.hand.length;
  t.put("Seer");
  assert.deepEqual(t.run([false]), ["If the moon is full, draw three cards instead."]);
  assert.equal(hand(), 1);
  t.put("Seer");
  t.run([true]);
  assert.equal(hand(), 4);
});

test("a yes or a no counts for all that hangs from it, and for nothing else", () => {
  const t = table([
      [
        "Gambler",
        "Creature — Human",
        "When this creature enters, you gain 1 life. If you won the race, you gain 5 life. Otherwise, you lose 2 life.",
        ["1", "1"],
      ],
    ]),
    life = () => t.game.seats[0].life,
    old = life();
  t.put("Gambler");
  t.run([true]);
  assert.equal(life(), old + 6);
  t.put("Gambler");
  t.run([false]);
  assert.equal(life(), old + 5);
});

test("what takes the place of another thing, and what may be of two cards, is never asked", () => {
  for (const text of [
    "Draw a card. If that player would draw a card, you gain 1 life.",
    "Destroy target creature. If an opponent sacrificed a creature, exile it.",
    "Exile target creature. Return it to the battlefield under its owner's control at the beginning of the next end step. If it entered under your control, draw a card.",
    "Draw a card if the moon is full and gain 1 life if it is not.",
    "Target player discards two cards unless that player has Tester deal 4 damage to them.",
  ])
    assert.equal(spell(text), null, text);
});

test("a condition after two things is only of the last one", () => {
  assert.deepEqual(does("draw two cards, then discard a card unless you attacked this turn."), [
    { do: "draw", n: 2 },
    { do: "discard", n: 1, how: "choose", if: { not: { turn: "attacked" } } },
  ]);
  const [upkeep] = Answers.read("Cumulative upkeep {1}", "Tester", "Creature — Human");
  assert.deepEqual(
    upkeep.does.map(({ do: what, hang }) => [what, hang]),
    [
      ["count", undefined],
      ["ask", undefined],
      ["sacrifice", 1],
    ],
  );
});

test("what another player may do is told whole, and the rest goes by it", () => {
  assert.deepEqual(does("target opponent may pay {2}. If they don't, draw a card."), [{ do: "ask" }, { do: "draw", n: 1, hang: 0 }]);
  // What they do to the cards of the person is not left out.
  assert.equal(does("target opponent may have you discard a card. If they don't, draw a card."), undefined);
  assert.deepEqual(
    does("clash with an opponent. If you win, draw a card.").map(({ do: what }) => what),
    ["hand", "ask", "draw"],
  );
});

test("how much X is does not have to be asked", () => {
  const { does: list } = spell("You gain X life. If X is 5 or more, draw a card.");
  assert.deepEqual(list[1], {
    do: "draw",
    n: 1,
    if: { much: { x: true }, least: 5 },
  });
  const t = table([["Font", "Sorcery", "You gain X life. If X is 5 or more, draw a card."]]),
    id = t.put("Font", "hand"),
    offer = { id, def: t.game.cards[id].def, n: 1, does: list };
  Offers.answer(t.game, [{ ...offer, x: 4 }]).action.then.forEach(({ type }) => assert.notEqual(type, "draw"));
  assert.ok(Offers.answer(t.game, [{ ...offer, x: 5 }]).action.then.some(({ type }) => type === "draw"));
});

test("a creature evolves by the size of the one that comes, and trains with a stronger one", () => {
  const t = table([
      ["Slug", "Creature — Ooze", "Evolve", ["1", "3"]],
      ["Pup", "Creature — Dog", "Training", ["1", "1"]],
      ["Rat", "Creature — Rat", "", ["1", "1"]],
      ["Ox", "Creature — Ox", "", ["2", "1"]],
    ]),
    slug = t.put("Slug");
  t.put("Rat");
  assert.deepEqual(t.offers, []);
  const ox = t.put("Ox");
  t.run();
  assert.equal(t.size(slug), "2/4");
  const pup = t.put("Pup");
  t.act({ type: "race", foes: 1, life: 20, at: 1 });
  assert.deepEqual(t.coming({ 0: [pup, slug].slice(0, 1) }), []);
  t.coming({ 0: [pup, ox] });
  t.run();
  assert.equal(t.size(pup), "2/2");
});

test("a creature is renowned only once", () => {
  const t = table([["Squire", "Creature — Human", "Renown 1", ["2", "2"]]]),
    squire = t.put("Squire");
  t.act({ type: "race", foes: 1, life: 20, at: 1 });
  t.act({ type: "attack", ids: [squire], foe: 0, life: 2 });
  t.run();
  assert.equal(t.size(squire), "3/3");
  t.act({ type: "turn" });
  assert.deepEqual(t.act({ type: "attack", ids: [squire], foe: 0, life: 3 }), []);
});

test("the last counter that goes, or one that cannot be taken, is the end of the card", () => {
  const t = table([
      ["Ghost", "Creature — Spirit", "Vanishing 2", ["2", "2"]],
      ["Blast", "Creature — Beast", "Fading 1", ["2", "2"]],
    ]),
    ghost = t.put("Ghost"),
    here = (id) => t.game.seats[0].zones.battlefield.includes(id);
  t.act({ type: "count", ids: [ghost], kind: "time", by: 1 });
  t.act({ type: "turn" });
  t.run();
  t.run();
  assert.equal(here(ghost), false);
  const blast = t.put("Blast");
  t.act({ type: "count", ids: [blast], kind: "fade", by: 1 });
  t.act({ type: "turn" });
  t.run();
  assert.equal(here(blast), true);
  t.act({ type: "turn" });
  t.run();
  assert.equal(here(blast), false);
});

test("who is blocked and what a spell is pointed at are offered as what may have come", () => {
  const t = table([
      ["Ronin", "Creature — Samurai", "Bushido 1", ["2", "2"]],
      ["Satyr", "Creature — Satyr", "Heroic — Whenever you cast a spell that targets this creature, put a +1/+1 counter on this creature.", ["1", "1"]],
      ["Growth", "Instant", "Target creature gets +3/+3 until end of turn."],
      ["Study", "Sorcery", "Draw two cards."],
    ]),
    ronin = t.put("Ronin");
  t.put("Satyr");
  const cast = (name) => t.act({ type: "move", ids: [t.put(name, "hand")], zone: "stack" });
  // One that is pointed at nothing is not asked about.
  assert.deepEqual(cast("Study"), []);
  cast("Growth");
  assert.deepEqual(
    t.offers.map(({ unsure, may }) => [unsure, may]),
    [[true, true]],
  );
  t.act({ type: "race", foes: 1, life: 20, at: 1 });
  const [offer] = t.coming({ 0: [ronin] });
  assert.equal(offer.unsure, true);
  t.run([], [offer]);
  assert.equal(t.size(ronin), "3/3");
});

test("a card is told when the last land of its kind is gone", () => {
  const t = table([
      ["Shark", "Creature — Shark", "When you control no Islands, sacrifice this creature.", ["5", "5"]],
      ["Reef", "Land — Island", ""],
    ]),
    one = t.put("Reef"),
    two = t.put("Reef");
  t.put("Shark");
  assert.deepEqual(t.offers, []);
  t.act({ type: "move", ids: [one], zone: "graveyard" });
  assert.deepEqual(t.offers, []);
  t.act({ type: "move", ids: [two], zone: "graveyard" });
  assert.equal(t.offers.length, 1);
  // It is not told again while there is none.
  t.put("Filler");
  assert.deepEqual(t.offers, []);
});

test("what a class says after a level waits for it", () => {
  const t = table([
      ["Ranger Class", "Enchantment — Class", "When this Class enters, draw a card.\n{1}{G}: Level 2\nWhenever a creature you control enters, draw a card.\n{3}{G}: Level 3\nWhen this Class becomes level 3, draw two cards."],
      ["Bear", "Creature — Bear", "", ["2", "2"]],
    ]),
    level = t.put("Ranger Class");
  assert.equal(t.offers.length, 1);
  t.put("Bear");
  assert.deepEqual(t.offers, []);
  t.act({ type: "count", ids: [level], kind: "level", by: 2 });
  assert.deepEqual(t.offers, []);
  t.put("Bear");
  assert.equal(t.offers.length, 1);
  t.act({ type: "count", ids: [level], kind: "level", by: 1 });
  assert.equal(t.offers[0].does[0].n, 2);
});

test("exploiting and what comes of it are one question", () => {
  const { answers } = Answers.split("Exploit (When this creature enters, you may sacrifice a creature.)\nWhen this creature exploits a creature, draw two cards.", "Tester", "Creature — Zombie");
  assert.equal(answers.length, 1);
  assert.deepEqual([answers[0].may, ...answers[0].does.map((each) => each.do)], [true, "sacrifice", "draw"]);
  // When what comes of it is not understood, the sacrifice is still there.
  const rest = Answers.split("Exploit (When this creature enters, you may sacrifice a creature.)\nWhen this creature exploits a creature, juggle.", "Tester", "Creature — Zombie");
  assert.deepEqual(rest.answers.map(({ does }) => does.map((each) => each.do)), [["sacrifice"]]);
});

test("the card on top goes where it is said when it was not taken", () => {
  const t = table([
      ["Reef Elemental", "Creature — Elemental", "Whenever this creature enters, look at the top card of your library. If it's a land card, you may put it onto the battlefield tapped. If you don't put the card onto the battlefield, put it into your hand.", ["1", "1"]],
      ["Isle", "Land — Island", ""],
    ]),
    top = (name) => {
      const id = t.game.seats[0].zones.library.find((one) => Game.defOf(t.game, t.game.cards[one]).name === name);
      t.act({ type: "move", ids: [id], zone: "library", place: "top" });
      return id;
    },
    where = (id) => Object.entries(t.game.seats[0].zones).find(([, ids]) => ids.includes(id))[0];
  for (const [name, zone] of [["Isle", "battlefield"], ["Filler", "hand"]]) {
    const id = top(name);
    t.put("Reef Elemental");
    t.run();
    assert.equal(where(id), zone);
  }
  // Leaving it there or not is what one does when looking at one card.
  assert.deepEqual(
    does("look at the top card of your library. If it's a land card, you may reveal it and put it into your hand. If you don't put the card into your hand, you may put it into your graveyard.").at(-1),
    { do: "look", how: "surveil", n: 1, hang: 0, not: true },
  );
});

test("a kicked spell may do the same thing with another number, or to another place", () => {
  const kicked = (text) => spell("Kicker {2}\n" + text).kicker.does;
  assert.equal(kicked("Create two 1/1 green Saproling creature tokens. If this spell was kicked, create four of those tokens instead.")[0].n, 4);
  assert.deepEqual(
    kicked("Tester deals 1 damage to each creature. If it was kicked, it deals 2 damage to each creature instead.").map(({ n }) => n),
    [2],
  );
  assert.equal(kicked("Return target creature card from your graveyard to your hand. If this spell was kicked, instead put that card onto the battlefield tapped.")[0].do, "raise");
  // To somebody else it is not the same thing.
  assert.equal(spell("Kicker {2}\nTester deals 1 damage to each creature. If it was kicked, it deals 2 damage to each player instead."), null);
});

test("who blocks one of the horde hits it and is hit by it", () => {
  const it = Tables.table({
      mine: [
        Tables.entry("Raptor", "Creature — Dinosaur", "1/9", "Enrage — Whenever this creature is dealt damage, you gain that much life."),
        Tables.entry("Basilisk", "Creature — Basilisk", "1/9", "Whenever this creature deals combat damage to a creature, destroy that creature at end of combat."),
        Tables.entry("Wall", "Creature — Wall", "0/9", "Whenever this creature deals combat damage to a creature, draw a card."),
        Tables.entry("Blade", "Artifact — Equipment", null, "Whenever equipped creature deals damage to a creature, exile that creature."),
      ],
      field: ["Zombie", "Zombie", "Zombie"],
    }),
    watch = Offers.watch({ unsure: true });
  let offers = [];
  it.do({ type: "attach", ids: [it.ids.mine[3]], to: it.ids.mine[0] });
  it.do({ type: "horde", do: "wake" });
  Tables.run(it, true, ({ ask }) => ask?.kind === "block");
  const { ask } = Tables.Horde.next(it.game),
    foes = ask.attackers.map((one) => one.id || one),
    power = Tables.Horde.strengthOf(it.game, it.game.cards[foes[0]])[0];
  it.do({ type: "horde", do: "block", blocks: Object.fromEntries(foes.slice(0, 3).map((id, i) => [id, [it.ids.mine[i]]])) });
  for (let i = 0; i < 9 && it.game.horde.combat && !offers.length; i++) {
    const { action, ask: asked } = Tables.Horde.next(it.game),
      act = asked ? { type: "horde", do: asked.kind } : action,
      { game, told } = Game.apply(it.game, act);
    offers = watch.acted(it.game, game, told, act, it.at);
    it.do(act);
  }
  const by = (name) => offers.filter(({ id }) => Game.defOf(it.game, it.game.cards[id]).name === name);
  assert.deepEqual(by("Raptor").map(({ news }) => news.n), [Number(power)]);
  assert.deepEqual(by("Basilisk").map(({ news }) => news.ids), [[foes[1]]]);
  assert.deepEqual(by("Wall"), []);
  assert.deepEqual(by("Blade").map(({ news }) => news.ids), [[foes[0]]]);
});

test("one that falls in the fight is told to who hit it, and whose it was is known", () => {
  const it = Tables.table({
      mine: [
        Tables.entry("Vampire", "Creature — Vampire", "9/9", "Whenever a creature dealt damage by this creature this turn dies, put a +1/+1 counter on this creature."),
        Tables.entry("Wurm", "Creature — Wurm", "0/9", "Whenever a creature an opponent controls dies, this creature deals 2 damage to that player."),
      ],
      field: ["Zombie", "Zombie"],
    }),
    watch = Offers.watch({ unsure: true });
  let offers = [];
  it.do({ type: "horde", do: "wake" });
  Tables.run(it, true, ({ ask }) => ask?.kind === "block");
  const foes = Tables.Horde.next(it.game).ask.attackers.map((one) => one.id || one);
  it.do({ type: "horde", do: "block", blocks: { [foes[0]]: [it.ids.mine[0]] } });
  for (let i = 0; i < 9 && it.game.horde.combat && !offers.length; i++) {
    const { action, ask } = Tables.Horde.next(it.game),
      act = ask ? { type: "horde", do: ask.kind } : action,
      { game, told } = Game.apply(it.game, act);
    offers = watch.acted(it.game, game, told, act, it.at);
    it.do(act);
  }
  assert.deepEqual(
    offers.map(({ id, n, does }) => [Game.defOf(it.game, it.game.cards[id]).name, n, does[0].do, does[0].who]),
    [
      ["Vampire", 1, "count", undefined],
      ["Wurm", 1, "damage", "opponents"],
    ],
  );
  // "That creature" is the one that wears it here, or the one that died.
  assert.deepEqual(Answers.read("Whenever a creature dealt damage by enchanted creature this turn dies, put a +1/+1 counter on that creature.", "Tester", "Enchantment — Aura"), []);
  assert.deepEqual(Answers.read("Whenever a creature dealt damage by this creature this turn dies, create a Treasure token and exile that card.", "Tester", "Creature — Human"), []);
});

test("what a no leaves out was still pointed at, for what comes after it", () => {
  for (const [text, yes, no] of [
    ["target creature gets +2/+0 until end of turn if it's night. Then that creature gets +1/+1 until end of turn.", "5/3", "3/3"],
    ["you may sacrifice an artifact. If you do, target creature gets +5/+5 until end of turn. Otherwise, that creature gets +3/+3 until end of turn.", "7/7", "5/5"],
  ])
    for (const [answers, size] of [
      [[true], yes],
      [[], no],
    ]) {
      const t = table([
          ["Bear", "Creature — Bear", "", ["2", "2"]],
          ["Sage", "Creature — Human", "When this creature enters, " + text, ["1", "1"]],
        ]),
        bear = t.put("Bear");
      t.put("Filler");
      t.put("Sage");
      t.offers[0].does.forEach((each) => each.on?.target && assert.equal(each.do, "point"));
      let left = t.offers;
      for (let i = 0; left.length && i < 20; i++) {
        const [first, ...others] = left,
          [ask] = Offers.asks(t.game, first),
          isYes = ask && (ask.ask === "may" || (ask.upTo && ask.ids.every((id) => id !== bear))),
          chosen = ask && (ask.ids.includes(bear) ? [bear] : isYes ? (answers.length ? (ask.ids.length ? ask.ids.slice(0, 1) : ["yes"]) : []) : ask.ids.slice(0, ask.n)),
          did = Offers.answer(t.game, [ask ? { ...first, chosen: { ...first.chosen, [ask.i]: chosen } } : first, ...others], () => null);
        t.act(did.action);
        left = did.rest;
      }
      assert.equal(t.size(bear), size, text);
    }
});

test("a condition ends where something else begins", () => {
  // Each of these says more after its first comma than what is asked.
  for (const text of [
    "if that player can't, they discard a card, you draw a card.",
    "create a 1/1 white Soldier creature token. If you're the monarch, for each creature token you control, juggle it.",
  ])
    assert.equal(does(text), undefined, text);
  // What waits for the turn is told whole, with what it asks for.
  assert.deepEqual(does("draw a card. If a rival was humbled, whenever a creature dies this turn, you gain 1 life.")[1], { do: "hand", says: "If a rival was humbled, whenever a creature dies this turn, you gain 1 life." });
  // The commas of a list are part of it.
  assert.equal(does("draw a card. If a Bird, Frog, Otter, or Rat was fed this turn, you gain 1 life.").length, 3);
});

test("what comes when it was not paid for is only of the spell that was not", () => {
  const { does: plain, gift } = spell("Gift a Food\nDestroy target creature. If the gift wasn't promised, you lose 2 life.");
  assert.deepEqual([plain.map((each) => each.do), gift.does.map((each) => each.do)], [["destroy", "lose"], ["destroy"]]);
});

test("'that much' of the other way is as much as the first one says", () => {
  const all = does("draw a card. You lose life equal to this creature's power if it's night. Otherwise, each opponent loses that much life.");
  assert.deepEqual(all.at(-1).n, all.at(-2).n);
  assert.equal(all.at(-1).not, true);
});

test("one that dies as a creature comes back as something else, and does not come back again", () => {
  const t = table([["Courage", "Enchantment Creature — Dog", "When Courage dies, if it was a creature, return it to the battlefield under its owner's control. It's an enchantment. (It's not a creature.)", ["3", "3"]]]),
    id = t.put("Courage");
  t.act({ type: "move", ids: [id], zone: "graveyard" });
  assert.equal(t.offers.length, 1);
  t.run();
  assert.equal(Game.whereIs(t.game, id).zone, "battlefield");
  assert.equal(Game.isCreature(t.game, t.game.cards[id]), false);
  t.act({ type: "move", ids: [id], zone: "graveyard" });
  assert.equal(t.offers.length, 0);
});

test("counters that reach a number are taken away and the card turns over", () => {
  const t = table([["Drill", "Artifact", "Whenever you gain life, put a bore counter on this artifact. Then if there are two or more bore counters on it, remove those counters and draw a card."]]),
    id = t.put("Drill"),
    gain = () => (t.act({ type: "life", by: 1 }), t.act({ type: "tap", ids: [id] })),
    hand = () => t.game.seats[0].zones.hand.length;
  t.act({ type: "life", by: 1 });
  t.run();
  assert.deepEqual([t.game.cards[id].counters.bore, hand()], [1, 0]);
  gain();
  t.act({ type: "life", by: 1 });
  t.run();
  assert.deepEqual([t.game.cards[id].counters.bore || 0, hand()], [0, 1]);
});

test("moments of two that have all of their own words", () => {
  const heard = (text) => Answers.split(text, "Tester", "Creature — Human").answers[0]?.when;
  assert.deepEqual(heard("Whenever you cast a spell from exile or a land you control enters from exile, draw a card."), [
    { what: "cast", from: "exile" },
    { what: "enters", from: "exile", types: [["Land"]], side: "mine" },
  ]);
  assert.deepEqual(heard("Whenever another creature dies, or a creature card is put into a graveyard from anywhere other than the battlefield, or a creature card leaves your graveyard, you gain 1 life."), [
    { what: "dies", types: [["Creature"]], other: true },
    { what: "buried", types: [["Creature"]], from: "elsewhere" },
    { what: "dug", types: [["Creature"]] },
  ]);
  assert.deepEqual(heard("Whenever this creature attacks, blocks, or becomes the target of a spell, you gain 1 life."), [
    { what: "attacks", self: true },
    { what: "blocks", self: true },
    { what: "cast", aims: "self", whose: "each" },
  ]);
  assert.deepEqual(heard("Whenever a player draws their second card during their turn, you gain 1 life."), [
    { what: "drawn", nth: 2, during: "mine" },
    { what: "drawn", nth: 2, whose: "theirs", during: "theirs" },
  ]);
  // Half of it is not all of it.
  assert.equal(heard("Whenever you cast a spell from exile or a rival sings, draw a card."), undefined);
});

test("a card that is discarded or milled is put into the graveyard, and one that dies is not told twice", () => {
  const t = table([
      ["Konrad", "Creature — Human Knight", "Whenever another creature dies, or a creature card is put into a graveyard from anywhere other than the battlefield, or a creature card leaves your graveyard, draw a card.", ["5", "4"]],
      ["Bear", "Creature — Bear", "", ["2", "2"]],
    ]),
    times = () => t.offers.reduce((sum, { n }) => sum + n, 0);
  t.put("Konrad");
  const [one, two] = [t.put("Bear"), t.put("Bear", "hand")];
  assert.equal(times(), 0);
  t.act({ type: "move", ids: [one], zone: "graveyard" });
  assert.equal(times(), 1);
  t.act({ type: "move", ids: [two], zone: "graveyard" });
  assert.equal(times(), 1);
  t.act({ type: "move", ids: [two], zone: "hand" });
  assert.equal(times(), 1);
});

test("a look at the top cards and the cards that go to exile are heard", () => {
  const t = table([
    ["Matoya", "Creature — Human", "Whenever you scry or surveil, draw a card.", ["1", "1"]],
    ["Laelia", "Creature — Human", "Whenever one or more cards are put into exile from your library and/or your graveyard, put a +1/+1 counter on Laelia.", ["2", "2"]],
  ]);
  t.put("Matoya");
  const id = t.put("Laelia"),
    top = t.game.seats[0].zones.library.slice(0, 2);
  // It may have been for something else than a scry.
  t.act({ type: "arrange", bottom: [top[0]] });
  assert.deepEqual(t.offers.map(({ unsure }) => unsure), [true]);
  t.act({ type: "move", ids: top, zone: "exile" });
  t.run();
  assert.equal(t.size(id), "3/3");
});

test("if you do, after one that comes second, is about what one may do", () => {
  const got = does("draw a card, then you may discard a card. If you do, you gain 3 life.");
  assert.deepEqual(got.map(({ do: what, may, hang }) => [what, !!may, hang]), [["draw", false, undefined], ["discard", true, undefined], ["gain", false, 1]]);
  assert.deepEqual(does("mill two cards. Then you may pay {1} and 3 life. If you don't, draw a card.").slice(1).map(({ do: what, life, not }) => [what, life, not]), [["pay", 3, undefined], ["draw", undefined, true]]);
});

test("a hand is filled up to a number, and stays as it is when it has more", () => {
  const text = "At the beginning of your end step, if you have fewer than three cards in hand, draw cards equal to the difference.",
    t = table([["Rings", "Artifact", text]]),
    [answer] = Answers.read(text, "Rings", "Artifact"),
    count = () => Offers.amount(t.game, answer.does[0].n, {});
  assert.deepEqual(answer.if, { zone: "hand", most: 2 });
  assert.equal(count(), 3);
  t.put("Filler", "hand");
  assert.equal(count(), 2);
  for (let i = 0; i < 4; i++) t.put("Filler", "hand");
  assert.equal(count(), 0);
});

test("the card that was discarded goes from the graveyard to exile", () => {
  const t = table([["Necro", "Enchantment", "Whenever you discard a card, exile that card from your graveyard."]]);
  t.put("Necro");
  const id = t.put("Filler", "hand");
  t.act({ type: "move", ids: [id], zone: "graveyard", discard: true });
  t.run();
  assert.equal(Game.whereIs(t.game, id).zone, "exile");
});

test("those counters are the ones the card was asked for", () => {
  const [answer] = Answers.read("At the beginning of your upkeep, if this artifact has three or more charge counters on it, you may remove those counters and transform it.", "Amulet", "Artifact");
  assert.deepEqual([answer.may, answer.does], [true, [{ do: "clear", on: "self", kind: "charge" }, { do: "flip", on: "self" }]]);
});

test("what is done to a card with enough counters is all done, though the first thing takes them away", () => {
  const t = table([["Pig", "Artifact Creature — Boar", "Whenever you gain life, put that many ribbon counters on this creature. Then if there are three or more ribbon counters on this creature, remove those counters and untap it.", ["2", "2"]]]),
    id = t.put("Pig");
  t.act({ type: "tap", ids: [id], on: true });
  t.act({ type: "life", by: 2 });
  t.run();
  assert.deepEqual([t.game.cards[id].counters.ribbon, !!t.game.cards[id].tapped], [2, true]);
  t.act({ type: "life", by: 2 });
  t.run();
  assert.deepEqual([t.game.cards[id].counters.ribbon || 0, !!t.game.cards[id].tapped], [0, false]);
});

test("a hand is counted after what was drawn before", () => {
  const t = table([["Doom", "Artifact", "Whenever you gain life, draw a card. Then if you have fewer than three cards in hand, draw cards equal to the difference."]]);
  t.put("Doom");
  t.act({ type: "life", by: 1 });
  t.run();
  assert.equal(t.game.seats[0].zones.hand.length, 3);
  t.act({ type: "life", by: 1 });
  t.run();
  assert.equal(t.game.seats[0].zones.hand.length, 4);
});

test("with lesser mana value is less than the one that came, or than the card itself", () => {
  const read = (text) => Answers.read(text, "Tester", "Creature — Human")[0].does[0].on.target;
  assert.deepEqual(read("Whenever another creature you control dies, return target creature card with lesser mana value from your graveyard to your hand.").mv, { most: { of: "mv", on: { came: "card" }, plus: -1 } });
  assert.deepEqual(read("When this creature dies, return another target creature card with equal or lesser power from your graveyard to your hand.").power, { most: { of: "power", on: "self" } });
  assert.deepEqual(read("When this creature enters, exile target creature an opponent controls with greater power.").power, { least: { of: "power", on: "self", plus: 1 } });
  // After something else was named nobody knows here which of them it is, and the person is told.
  const [{ does }] = Answers.read("When this creature enters, tap target creature. Exile target creature with lesser power.", "Tester", "Creature — Human");
  assert.deepEqual(does[1].on.target, { types: [["Creature"]], loose: ["with lesser power"] });

  const t = table([
    ["Havi", "Creature — God", "Whenever Havi or another creature you control dies, return target creature card with lesser power from your graveyard to the battlefield.", ["4", "4"]],
    ["Bear", "Creature — Bear", "", ["2", "2"]],
    ["Mouse", "Creature — Mouse", "", ["1", "1"]],
  ]);
  t.put("Havi");
  const bear = t.put("Bear"),
    mouse = t.put("Mouse", "graveyard");
  t.put("Bear", "graveyard");
  t.act({ type: "move", ids: [bear], zone: "graveyard" });
  assert.deepEqual(Offers.asks(t.game, t.offers[0])[0].ids, [mouse]);
  t.run();
  assert.equal(Game.whereIs(t.game, mouse).zone, "battlefield");
});

test("a god that dies or is exiled goes third from the top", () => {
  for (const zone of ["graveyard", "exile"]) {
    const t = table([["Oketra", "Creature — God", "When Oketra dies or is put into exile from the battlefield, you may put it into its owner's library third from the top.", ["3", "6"]]]),
      id = t.put("Oketra");
    t.act({ type: "move", ids: [id], zone });
    t.run([true]);
    assert.equal(t.game.seats[0].zones.library.indexOf(id), 2);
  }
});

test("a token may come attacking and not tapped", () => {
  const [, made] = Answers.read("Whenever this creature attacks, create a 1/1 white Cat creature token with vigilance that's attacking.", "Tester", "Creature — Human")[0].does;
  assert.deepEqual([made.do, made.tapped, made.attacking], ["create", undefined, true]);
});

test("instant and/or sorcery cards in the graveyard are counted together", () => {
  assert.deepEqual(spell("Draw a card. If there are two or more instant and/or sorcery cards in your graveyard, you gain 3 life.").does[1].if, { zone: "graveyard", kind: { types: [["Instant"], ["Sorcery"]] }, least: 2 });
});

test("that damage is a limit of its own", () => {
  const t = table([["Thief", "Artifact", "Whenever you gain life, you may put an artifact card with mana value less than or equal to that damage from your hand onto the battlefield."]]);
  t.put("Thief");
  const id = t.put("Filler", "hand");
  t.act({ type: "life", by: 1 });
  t.run([true]);
  assert.equal(Game.whereIs(t.game, id).zone, "battlefield");
});

test("what is counted after something that the person has to do first is not counted too soon", () => {
  const read = (text) => Effects.spellOf(text, "Tester", "Sorcery");
  assert.equal(read("Each player chooses up to two creatures they control, then sacrifices the rest. Then you create a tapped Treasure token for each creature your opponents control."), null);
});

test("a scry and a surveil are told apart where the cards went, and the person says the rest", () => {
  const t = table([
    ["Seer", "Artifact", "Whenever you scry, you gain 1 life."],
    ["Spy", "Artifact", "Whenever you surveil, you gain 2 life."],
  ]);
  t.put("Seer");
  t.put("Spy");
  const [one, two] = t.game.seats[0].zones.library;
  t.act({ type: "arrange", top: [one], bottom: [two] });
  assert.deepEqual(t.offers.map(({ does, unsure }) => [does[0].n, unsure]), [[1, true], [2, true]]);
  t.act({ type: "arrange", top: [one], graveyard: [two] });
  assert.deepEqual(t.offers.map(({ does }) => does[0].n), [2]);
});

test("of the spells that can be kicked the person says whether they were", () => {
  const t = table([
    ["Gecko", "Creature — Lizard", "Whenever you cast a kicked spell, you gain 2 life.", ["1", "1"]],
    ["Drake", "Creature — Drake", "Kicker {4}\nFlying", ["2", "2"]],
  ]);
  t.put("Gecko");
  t.put("Filler");
  assert.equal(t.offers.length, 0);
  const filler = t.put("Filler", "hand"),
    drake = t.put("Drake", "hand");
  t.act({ type: "move", ids: [filler], zone: "battlefield" });
  assert.equal(t.offers.length, 0);
  t.act({ type: "move", ids: [drake], zone: "battlefield" });
  assert.deepEqual(t.offers.map(({ unsure }) => unsure), [true]);
});

test("a spell of two colors is both of them, and one of a list is any of them", () => {
  const def = (cost) => Cards.define({ card: { id: cost, name: cost, layout: "normal", type_line: "Creature — Elf", oracle_text: "", mana_cost: cost, cmc: 2, power: "1", toughness: "1" } }),
    kind = (said) => Answers.read(`Whenever you cast a spell that's ${said}, you gain 1 life.`, "Tester", "Creature — Human")[0].when[0],
    is = (cost, said) => Conditions.was({ cards: {}, defs: { a: def(cost) } }, { def: "a" }, kind(said));
  assert.deepEqual([is("{R}{W}", "both red and white"), is("{R}{R}", "both red and white"), is("{R/W}", "both red and white")], [true, false, true]);
  assert.deepEqual([is("{G}{W}", "white, blue, black, or red"), is("{G}", "white, blue, black, or red")], [true, false]);
});

test("the energy that one gets is told with how much of it there was", () => {
  const t = table([["Revolt", "Enchantment", "Whenever you get one or more {E}, you gain that much life."]]);
  t.put("Revolt");
  t.act({ type: "player", kind: "energy", by: 3 });
  t.run();
  assert.equal(t.game.seats[0].life, 23);
  t.act({ type: "player", kind: "energy", by: -1 });
  assert.equal(t.offers.length, 0);
});

test("an equipment that is taken from a creature, or leaves, has that creature sacrificed", () => {
  for (const act of [(t, axe, bears) => ({ type: "attach", ids: [axe], to: bears[1] }), (t, axe) => ({ type: "move", ids: [axe], zone: "graveyard" })]) {
    const t = table([
        ["Wargear", "Artifact — Equipment", "Whenever this Equipment becomes unattached from a permanent, sacrifice that permanent.\nEquip {0}"],
        ["Bear", "Creature — Bear", "", ["2", "2"]],
      ]),
      axe = t.put("Wargear"),
      bears = [t.put("Bear"), t.put("Bear")];
    t.act({ type: "attach", ids: [axe], to: bears[0] });
    assert.equal(t.offers.length, 0);
    t.act(act(t, axe, bears));
    t.run();
    assert.deepEqual(bears.map((id) => Game.whereIs(t.game, id).zone), ["graveyard", "battlefield"]);
  }
  // With the creature gone there is nothing to sacrifice.
  const t = table([
      ["Wargear", "Artifact — Equipment", "Whenever this Equipment becomes unattached from a permanent, sacrifice that permanent."],
      ["Bear", "Creature — Bear", "", ["2", "2"]],
    ]),
    axe = t.put("Wargear"),
    bear = t.put("Bear");
  t.act({ type: "attach", ids: [axe], to: bear });
  t.act({ type: "move", ids: [bear], zone: "graveyard" });
  assert.equal(t.offers.length, 0);
});

test("an aura that comes to a creature, and a blade that taps the one that gets it", () => {
  const t = table([
      ["Bramble", "Creature — Elemental", "Whenever an Aura becomes attached to this creature, you gain 2 life.", ["4", "4"]],
      ["Blade", "Artifact — Equipment", "Whenever this Equipment becomes attached to a creature, tap that creature."],
      ["Rancor", "Enchantment — Aura", "Enchant creature"],
    ]),
    bramble = t.put("Bramble"),
    blade = t.put("Blade"),
    aura = t.put("Rancor");
  t.act({ type: "attach", ids: [aura], to: bramble });
  t.run();
  assert.equal(t.game.seats[0].life, 22);
  t.act({ type: "attach", ids: [blade], to: bramble });
  t.run();
  assert.deepEqual([t.game.seats[0].life, t.game.cards[bramble].tapped], [22, true]);
});

test("a land and a spell are both cards that are played", () => {
  const t = table([
    ["Cycle", "Enchantment", "Whenever you play a card, you gain 1 life."],
    ["Wood", "Land", ""],
  ]);
  t.put("Cycle");
  for (const name of ["Wood", "Filler"]) {
    const id = t.put(name, "hand");
    t.act({ type: "move", ids: [id], zone: "battlefield" });
    t.run();
  }
  assert.equal(t.game.seats[0].life, 22);
});

test("an ability does something else the second time in a turn, and begins again in the next one", () => {
  const t = table([
      ["Gatherer", "Artifact", "Whenever another artifact you control enters, you gain 1 life. If this is the second time this ability has resolved this turn, you gain 10 life instead."],
      ["Omnath", "Artifact", "Whenever a land you control enters, you gain 4 life if this is the first time this ability has resolved this turn. If it's the second time, draw a card. If it's the third time, you gain 100 life."],
      ["Wood", "Land", ""],
    ]),
    lives = (name) => (t.put(name), t.run(), t.game.seats[0].life);
  t.put("Gatherer");
  assert.deepEqual([lives("Filler"), lives("Filler"), lives("Filler")], [21, 31, 32]);
  t.act({ type: "turn" });
  assert.equal(lives("Filler"), 33);
  t.put("Omnath");
  t.run();
  const before = t.game.seats[0].life,
    hand = t.game.seats[0].zones.hand.length,
    woods = t.game.seats[0].zones.library.filter((id) => Game.defOf(t.game, t.game.cards[id]).name === "Wood").slice(0, 3);
  // Three at once are the first, the second and the third.
  t.act({ type: "move", ids: woods, zone: "battlefield" });
  t.run();
  assert.deepEqual([t.game.seats[0].life - before, t.game.seats[0].zones.hand.length - hand], [104, 1]);
});

test("which time it is is left to the person when the turn had begun before the table looked", () => {
  const t = table([["Gatherer", "Artifact", "Whenever another artifact you control enters, you gain 1 life. If this is the second time this ability has resolved this turn, you gain 10 life instead."]]);
  t.put("Gatherer");
  t.put("Filler");
  const late = Offers.watch({ unsure: true }),
    id = t.game.seats[0].zones.library.find((each) => Game.defOf(t.game, t.game.cards[each]).name === "Filler"),
    action = { type: "move", ids: [id], zone: "battlefield" },
    { game, told } = Game.apply(t.game, action),
    [offer] = late.acted(t.game, game, told, action, 1);
  assert.deepEqual(Offers.answer(game, [offer]).undone.length, 1);
});

test("the counters that a card just got are the ones that are counted, also after a spell", () => {
  const [{ does }] = Answers.read("Whenever you cast a noncreature spell, put a +1/+1 counter on Tester. Then if it has three or more +1/+1 counters on it, transform it.", "Tester", "Creature — Human");
  assert.deepEqual(does[1], { do: "flip", on: "self", if: { counters: "+1/+1", least: 3 } });
});

test("a full party has one of each of the four", () => {
  const t = table([
    ["Inn", "Artifact", "Whenever you gain life, if you have a full party, draw a card."],
    ...["Cleric", "Rogue", "Warrior", "Wizard"].map((role) => [role, "Creature — " + role, "", ["1", "1"]]),
  ]);
  t.put("Inn");
  for (const role of ["Cleric", "Rogue", "Warrior"]) t.put(role);
  t.act({ type: "life", by: 1 });
  assert.equal(t.offers.length, 0);
  t.put("Wizard");
  t.act({ type: "life", by: 1 });
  assert.equal(t.offers.length, 1);
});

test("when what an ability asks for at its start was not so, nothing of it is done", () => {
  const [{ does }] = Answers.read("Whenever you gain life, if the moon is full, draw a card. You gain 1 life.", "Tester", "Creature — Human");
  assert.deepEqual(does.map(({ do: what, hang }) => [what, hang]), [["ask", undefined], ["draw", 0], ["gain", 0]]);
  // In the middle of the text it is only about its own sentence.
  const [other] = Answers.read("Whenever you gain life, draw a card. If the moon is full, draw a card. You gain 1 life.", "Tester", "Creature — Human");
  assert.equal(other.does[3].hang, undefined);
});

test("lists of kinds and of colors are read whole", () => {
  const when = (text) => Answers.read(text + ", draw a card.", "Tester", "Creature — Human")[0]?.when;
  assert.deepEqual(when("Whenever one or more Mutants, Ninjas, and/or Turtles you control enter"), [{ what: "enters", types: [["Mutant"], ["Ninja"], ["Turtle"]], once: true, side: "mine" }]);
  assert.deepEqual(when("Whenever you cast a blue, black, or red spell"), [{ what: "cast", hues: ["U", "B", "R"] }]);
  assert.deepEqual(when("Whenever an opponent casts a white or blue instant or sorcery spell")[0].hues, ["W", "U"]);
  assert.deepEqual(when("Whenever another outlaw you control enters")[0].types.length, 5);
  assert.deepEqual(when("Whenever a legendary permanent other than Tester dies"), [{ what: "dies", types: [["Legendary"]], other: true }]);
  // Of the names of other cards nothing is known.
  assert.equal(when("Whenever a permanent other than a basic land enters"), undefined);
  // Only the first half of a haunt is heard, and "it" may be of the other.
  assert.deepEqual(when("When this creature enters or the creature it haunts dies"), [{ what: "enters", self: true }]);
});

test("the last other creature that goes takes with it the one that cannot be alone", () => {
  const t = table([
      ["Crocodile", "Creature — Crocodile", "When you control no other creatures, sacrifice this creature.", ["5", "5"]],
      ["Nodes", "Enchantment", "When there are no creatures on the battlefield, sacrifice this enchantment."],
      ["Bear", "Creature — Bear", "", ["2", "2"]],
    ]),
    bear = t.put("Bear"),
    nodes = t.put("Nodes"),
    crocodile = t.put("Crocodile");
  assert.equal(t.offers.length, 0);
  t.act({ type: "move", ids: [bear], zone: "graveyard" });
  assert.deepEqual(t.offers.map(({ id }) => id), [crocodile]);
  t.act({ type: "move", ids: [crocodile], zone: "graveyard" });
  t.run();
  assert.equal(Game.whereIs(t.game, nodes).zone, "graveyard");
});

test("an attack with others of a kind asks for enough of that kind", () => {
  const t = table([
      ["Tactician", "Creature — Human Warrior", "Whenever this creature and at least one other Warrior attack, put a +1/+1 counter on this creature.", ["1", "1"]],
      ["Bear", "Creature — Bear", "", ["2", "2"]],
      ["Orc", "Creature — Orc Warrior", "", ["2", "2"]],
    ]),
    [me, bear, orc] = ["Tactician", "Bear", "Orc"].map((name) => t.put(name));
  assert.equal(t.coming({ 0: [me, bear] }).length, 0);
  assert.equal(t.coming({ 0: [me, bear, orc] }).length, 1);
});

test("a copy of what was sacrificed comes later, and it is of that one", () => {
  const t = table([
      ["Duplicator", "Artifact", "Whenever you sacrifice this artifact or another artifact, create a token that's a copy of that artifact."],
      ["Relic", "Artifact", ""],
    ]),
    id = t.put("Duplicator"),
    relic = t.put("Relic");
  t.act({ type: "move", ids: [relic], zone: "graveyard", sacrifice: true });
  t.run();
  t.act({ type: "move", ids: [id], zone: "graveyard", sacrifice: true });
  t.run();
  const tokens = t.game.seats[0].zones.battlefield.filter((one) => t.game.cards[one].token).map((one) => Game.defOf(t.game, t.game.cards[one]).name);
  assert.deepEqual(tokens, ["Relic", "Duplicator"]);
});

test("the power of all that attack is counted", () => {
  const t = table([
      ["Gnoll", "Creature — Gnoll", "Whenever this creature attacks, if you attacked with creatures with total power 6 or greater this combat, put a +1/+1 counter on this creature.", ["2", "2"]],
      ["Mastery", "Enchantment", "Whenever you attack with creatures with total power 6 or greater, draw a card."],
      ["Bear", "Creature — Bear", "", ["2", "2"]],
    ]),
    [gnoll, mastery, one, two] = ["Gnoll", "Mastery", "Bear", "Bear"].map((name) => t.put(name));
  t.act({ type: "race", foes: 1, life: 20, at: 1 });
  assert.equal(t.coming({ 0: [gnoll, one] }).length, 0);
  t.act({ type: "attack", foe: 0, ids: [gnoll, one] });
  assert.equal(t.offers.length, 0);
  assert.deepEqual(t.coming({ 0: [gnoll, one, two] }).map(({ id }) => id), [gnoll]);
  t.act({ type: "attack", ids: [gnoll, one, two], foe: 0 });
  assert.deepEqual(t.offers.map(({ id }) => id), [mastery]);
});

test("a creature that comes with more counters gets them as it comes", () => {
  const t = table([
      ["Brewing", "Enchantment", "Whenever you cast a creature spell, that creature enters with an additional +1/+1 counter on it."],
      ["Bear", "Creature — Bear", "", ["2", "2"]],
    ]),
    id = (t.put("Brewing"), t.put("Bear", "hand"));
  t.act({ type: "move", ids: [id], zone: "battlefield" });
  t.run();
  assert.equal(t.game.cards[id].counters["+1/+1"], 1);
  // One that is only put there was not cast.
  t.put("Bear");
  assert.equal(t.offers.length, 0);
});

test("that spell is the one that was cast, whatever it points at", () => {
  const read = (text) => Answers.read(text, "Tester", "Creature — Human")[0]?.does;
  assert.deepEqual(read("Whenever you cast an instant or sorcery spell that targets only this creature, copy that spell. You may choose new targets for the copy."), [{ do: "again", on: { came: "card" }, n: 1 }]);
  assert.equal(read("Whenever you cast an instant or sorcery spell that targets a creature you control, put a +1/+1 counter on that creature."), undefined);
  assert.equal(read("Whenever this creature becomes the target of a spell, return that spell to its owner's hand."), undefined);
});

test("a captain is called by the last name", () => {
  assert.deepEqual(Answers.read("Whenever Captain Archer attacks, draw a card.", "Captain Jonathan Archer", "Creature — Human")[0].when, [{ what: "attacks", self: true }]);
});

test("a spell with convoke or cascade is known by its text", () => {
  const def = (text) => Cards.define({ card: { id: text, name: "Thing", layout: "normal", type_line: "Creature — Elf", oracle_text: text, mana_cost: "{G}", cmc: 1, power: "1", toughness: "1" } }),
    is = (text, said) => Conditions.was({ cards: {}, defs: { a: def(text) } }, { def: "a" }, Answers.read(`Whenever you cast a spell ${said}, you gain 1 life.`, "Tester", "Creature — Human")[0].when[0]);
  assert.deepEqual(["Convoke (Your creatures can help.)\nFlying", "Flying, convoke", "Creature spells you cast have convoke.", "Flying"].map((text) => is(text, "that has convoke")), [true, true, false, false]);
  assert.deepEqual([is("Cascade", "with cascade"), is("Convoke", "with cascade")], [true, false]);
});

test("blocked by one or more of a kind is once, however many they are", () => {
  assert.deepEqual(Answers.read("Whenever this creature blocks or becomes blocked by one or more black creatures, this creature gets +2/+0 until end of turn.", "Tester", "Creature — Human")[0].when, [
    { what: "blocks", self: true, against: { types: [["Creature"]], color: "B" }, once: true },
    { what: "attacks", self: true, blocked: true, soon: true },
  ]);
});

test("what is enchanted, equipped or modified is looked up on the table", () => {
  const t = table([
      ["Forge", "Artifact", "At the beginning of your upkeep, put a +1/+1 counter on each modified creature you control.\nAt the beginning of your end step, you gain X life, where X is the number of equipped creatures you control."],
      ["Blade", "Artifact — Equipment", "Equip {1}"],
      ["Rancor", "Enchantment — Aura", "Enchant creature"],
      ["Bear", "Creature — Bear", "", ["2", "2"]],
    ]),
    bears = ["Bear", "Bear", "Bear", "Bear"].map((name) => t.put(name)),
    counters = () => bears.map((id) => t.game.cards[id].counters["+1/+1"] || 0);
  t.put("Forge");
  t.act({ type: "attach", ids: [t.put("Blade")], to: bears[0] });
  t.act({ type: "attach", ids: [t.put("Rancor")], to: bears[1] });
  t.act({ type: "count", ids: [bears[2]], kind: "+1/+1", by: 1 });
  t.act({ type: "turn" });
  t.run();
  assert.deepEqual(counters(), [1, 1, 2, 0]);
  t.act({ type: "phase", to: "end" });
  t.run();
  assert.equal(t.game.seats[0].life, 21);
});

test("a target that is enchanted, or is an enchantment itself, is left to who points at it", () => {
  const [{ on }] = spell("Destroy target enchanted creature or enchantment creature.").does;
  assert.deepEqual(on.target, { types: [["Creature"], ["Enchantment", "Creature"]], loose: ["enchanted"] });
});

test("how few cards a player holds is asked, and what the exiled cards turn over is not guessed", () => {
  const [{ when, does: list }] = Answers.read("At the beginning of each opponent's upkeep, if that player has two or fewer cards in hand, this creature deals 2 damage to that player.", "Tester", "Creature — Human");
  assert.deepEqual(when, [{ what: "upkeep", whose: "theirs" }]);
  assert.deepEqual(list.map((item) => item.do), ["ask", "damage"]);
  assert.equal(list[1].hang, 0);
  // "It" is the card that says so, and not the creature that it just exiled.
  const turned = spell("Exile target creature. Then if there are three or more cards exiled with Tester, transform it.");
  assert.ok(!turned?.does.some((item) => item.do === "flip"));
});

test("how a spell was paid for and what its creature devoured are asked for as a number", () => {
  const read = (text) => Answers.read(text, "Tester", "Creature — Human")[0].does[0].n;
  assert.deepEqual(read("When this creature enters, you gain 2 life for each time it was kicked."), { x: true, says: "time it was kicked", times: 2 });
  assert.deepEqual(read("When this creature enters, draw a card for each creature it devoured."), { x: true, says: "creature it devoured" });
  assert.deepEqual(read("Whenever you cast a spell, you get an amount of {E} equal to the amount of mana spent to cast that spell."), { x: true, says: "the amount of mana spent to cast that spell" });
});

test("a card that was shown and a meal that was foraged are for the person to say", () => {
  for (const text of ["you may reveal a Dinosaur card from your hand. If you do, you gain 2 life.", "you may forage. If you do, you gain 2 life."]) {
    const [asked, gain] = does(text);
    assert.deepEqual([asked.do, gain.do, gain.hang], ["ask", "gain", 0], text);
  }
});
