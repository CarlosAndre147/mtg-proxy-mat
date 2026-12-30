/* Who leads a deck. A list copied from another site often has the commander on its last
 * lines, apart from the rest and without saying so: here it is recognized by where it is
 * and by what its rules allow. The person can choose another one in the open card. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports,
    api = factory(node ? require("./core.js") : root.ProxyCore);
  if (node) module.exports = api;
  else root.DeckLeaders = api;
})(globalThis, function (Core) {
  "use strict";
  const dataOf = (card) => card.english || card.card || card,
    typeOf = (card) => {
      const data = dataOf(card);
      return (data.card_faces?.[0]?.type_line || data.type_line || "").split(" // ")[0];
    },
    rulesOf = (card) => {
      const data = dataOf(card);
      return [data.oracle_text, ...(data.card_faces || []).map((face) => face.oracle_text)].filter(Boolean).join("\n");
    },
    nameOf = (card) => Core.baseName(dataOf(card).name || card.name);

  const isBackground = (card) => /\bBackground\b/.test(typeOf(card));
  // A Background leads too, but only beside a creature that asks for one.
  function canLead(card) {
    const type = typeOf(card),
      { power, card_faces: faces } = dataOf(card);
    return (
      /can be your commander/i.test(rulesOf(card)) ||
      (/\bLegendary\b/.test(type) &&
        (/\bCreature\b/.test(type) ||
          (/\b(Vehicle|Spacecraft)\b/.test(type) && (faces?.[0]?.power ?? power) != null)))
    );
  }
  // "Partner", "Friends forever" and the likes of "Partner—Survivors" go with their own kind.
  const kindOf = (card) => {
    const said = rulesOf(card).match(/^(Friends forever|Partner(?:\s*[—–-]\s*[^(\n]+)?)\s*(?:\(|$)/im);
    return said ? said[1].toLowerCase().replace(/^partner\s*[—–-]\s*/, "").trim() : "";
  };
  const asksFor = (card, other) => {
    const named = rulesOf(card).match(/^Partner with ([^(\n]+)/im);
    return (
      (!!named && Core.baseName(named[1]) === nameOf(other)) ||
      (/^Choose a Background/im.test(rulesOf(card)) && isBackground(other)) ||
      (/^Doctor's companion/im.test(rulesOf(card)) && /\bTime Lord Doctor\b/.test(typeOf(other)))
    );
  };
  const goTogether = (a, b) =>
    nameOf(a) !== nameOf(b) &&
    (canLead(a) || canLead(b)) &&
    (asksFor(a, b) || asksFor(b, a) || (!!kindOf(a) && kindOf(a) === kindOf(b)));
  const canBe = (cards) =>
    cards.length === 1 ? canLead(cards[0]) : cards.length === 2 && goTogether(cards[0], cards[1]);

  // The creature goes before its Background, on the cover too.
  const inOrder = (cards) => [...cards].sort((a, b) => isBackground(a) - isBackground(b));
  const isPlayed = (card) => !["sideboard", "maybeboard", "tokens"].includes(card.section);
  const count = (cards) => cards.reduce((all, card) => all + (card.qty || 1), 0);
  const isSingle = (card) =>
    (card.qty || 1) === 1 ||
    /\bBasic\b/.test(typeOf(card)) ||
    /A deck can have (any number|up to)/i.test(rulesOf(card));
  // Every color of the deck is one of theirs.
  function cover(leaders, cards) {
    const theirs = new Set(leaders.flatMap((card) => dataOf(card).color_identity || []));
    return cards.every((card) => (dataOf(card).color_identity || []).every((color) => theirs.has(color)));
  }

  const plain = (name) => Core.baseName(name).replace(/[^\p{L}\p{N} ]/gu, "");
  const inAlphabet = (a, b) => plain(a.name).localeCompare(plain(b.name), "en") <= 0;
  // Which lines of a list stand apart from the others: by their blank line, by breaking the
  // alphabetical order, or by being the ones of a sideboard that the deck needs to have its
  // hundred cards.
  function apartIn(entries) {
    const main = entries.filter((e) => isPlayed(e)),
      side = entries.filter((e) => e.section === "sideboard"),
      places = [entries.filter((e) => e.apart)];
    for (const n of [2, 1]) if (count(main) + n === 100) places.push(side.slice(-n));
    for (const n of [2, 1]) {
      if (main.length < 20) break;
      const sorted = (list) => list.every((e, i) => !i || inAlphabet(list[i - 1], e)),
        end = main.slice(0, -n),
        start = main.slice(n);
      if (sorted(end) && !inAlphabet(end.at(-1), main.at(-n))) places.push(main.slice(-n));
      if (sorted(start) && !inAlphabet(main[n - 1], start[0])) places.push(main.slice(0, n));
    }
    return places.filter((place) => place.length === 1 || place.length === 2);
  }

  // The cards that lead a deck: the ones said to, or the ones it can be told by.
  function find(deck) {
    const cards = deck.cards || [],
      said = cards.filter((card) => card.section === "commander");
    if (said.length || deck.leadAsked) return inOrder(said);
    const cardOf = (entry) =>
        cards.find(
          (card) => (isPlayed(card) || card.section === "sideboard") && Core.normalize(card.name) === Core.normalize(entry.name),
        ),
      restOf = (leaders) => cards.filter((card) => isPlayed(card) && !leaders.includes(card));
    const suits = (leaders) => {
      const rest = restOf(leaders);
      return (
        leaders.every((card) => card && (card.qty || 1) === 1) &&
        canBe(leaders) &&
        count(rest) >= 40 &&
        rest.every(isSingle) &&
        cover(leaders, rest)
      );
    };
    for (const place of [...apartIn(deck.originalEntries || []), ...apartIn(cards.filter((c) => c.section !== "tokens"))]) {
      const leaders = place.map(cardOf);
      if (leaders.every(Boolean) && suits(leaders)) return inOrder(leaders);
    }
    // No place tells: only when a single card of a whole deck could do it.
    const could = cards.filter((card) => isPlayed(card) && canLead(card));
    return could.length === 1 && count(restOf([])) === 100 && suits(could) ? could : [];
  }

  // Puts these cards, and no other, at the head of the deck. A card that only changes of
  // section neither left nor came: its history follows it.
  function lead(deck, leaders) {
    const moved = new Map();
    for (const card of deck.cards) {
      const is = leaders.includes(card),
        from = card.section || "mainboard";
      if (is === (from === "commander")) continue;
      card.section = is ? "commander" : "mainboard";
      moved.set(`${from}|${card.name}`, `${card.section}|${card.name}`);
    }
    if (!moved.size) return false;
    const first = inOrder(leaders);
    deck.cards.sort((a, b) => {
      const [x, y] = [first.indexOf(a), first.indexOf(b)];
      return (x < 0 ? first.length : x) - (y < 0 ? first.length : y);
    });
    const { history } = deck;
    if (history) {
      const follow = (map) =>
        map && Object.fromEntries(Object.entries(map).map(([key, value]) => [moved.get(key) || key, value]));
      deck.history = {
        ...history,
        now: follow(history.now),
        ...(history.out && { out: follow(history.out) }),
        events: (history.events || []).map((event) => ({
          ...event,
          ...(event.changes && { changes: follow(event.changes) }),
          ...(event.out && { out: follow(event.out) }),
        })),
      };
    }
    return true;
  }
  // Writes down who leads a deck that did not say it.
  function settle(deck) {
    const found = find(deck);
    return !!found.length && lead(deck, found);
  }

  const leads = (card) => card.section === "commander";
  // Whether the person can ask for it: a Background only beside who takes one.
  const canAsk = (deck, card) =>
    leads(card) ||
    (card.section !== "tokens" &&
      (canLead(card) || (isBackground(card) && deck.cards.some((other) => leads(other) && goTogether(other, card)))));
  // The person takes this card out of the lead, or puts it there: beside the one it goes
  // with, or in the place of the others.
  function choose(deck, card) {
    const now = deck.cards.filter(leads),
      partner = now.find((other) => goTogether(other, card));
    deck.leadAsked = true;
    return lead(deck, leads(card) ? now.filter((other) => other !== card) : partner ? [partner, card] : [card]);
  }

  return { canLead, goTogether, find, settle, leads, canAsk, choose };
});
