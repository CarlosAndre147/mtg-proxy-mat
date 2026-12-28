/* How often an opponent answers, and with what. The ghost does not roll "one chance in
 * five": each rival has a deck with so many answers, draws a card a turn, plays its lands
 * and uses what it drew when it can pay for it. The frequency comes out of that.
 *
 * Where each number comes from (read on 28 December 2026):
 *
 * COMMANDER   playgroup.gg/commander/deck-template: 355,898 decks of recorded games, the
 *             25th, 50th and 75th percentile for each colour identity. Easy is the first, hard
 *             the last, and normal the mean that the three give. Discard is not there: it was
 *             counted in 190 Commander precons (0.33 a deck with black, 0.1 without), and its two
 *             ends are a choice. Lands and mana rocks: medians of
 *             scrollvault.net/guides/commander-deck-ratios.html (6,532 decks).
 * CONSTRUCTED 4,111 main decks of tournaments of October and November 2026 (Standard,
 *             Pioneer, Modern, Legacy, Pauper) in github.com/fbettega/MTG_decklistcache.
 *             Each group of colours was split in three by how many answers a deck has, and
 *             each number is the mean of a third.
 * LIMITED     34,580 decks of the public data of 17Lands (17lands.com/public_datasets,
 *             CC BY 4.0), HOB and FRA traditional drafts, split in the same way.
 * What a card does was taken from the tagger of Scryfall, one kind for each card.
 *
 * USED, EXTRA and PRESSURE were measured in the 92,124 games of those drafts. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PlayGhostOdds = api;
})(globalThis, function () {
  "use strict";
  const KINDS = ["spot", "wipe", "counter", "hand", "hate"],
    LEVELS = ["easy", "normal", "hard"];

  // Colours: [weight, lands in a hundred cards, then for each kind the copies in a deck of
  // the easy, the normal and the hard level].
  // prettier-ignore
  const COMMANDER = {
    C: [4240, 36, [9, 12.7, 16], [2, 3, 4], [1, 2, 3], [0, 0.1, 0.3], [1, 1.3, 2]],
    W: [11522, 36, [6, 8, 10], [2, 3, 4], [0, 0.3, 1], [0, 0.1, 0.3], [0, 0.7, 1]],
    U: [9237, 36, [4, 6, 8], [1, 2, 3], [4, 6.3, 9], [0, 0.1, 0.3], [0, 0.3, 1]],
    B: [15580, 36, [8, 10.7, 14], [2, 3, 4], [0, 0, 0], [0, 0.3, 1], [1, 2, 3]],
    R: [13519, 36, [8, 11.3, 14], [2, 3.3, 5], [0, 0.3, 1], [0, 0.1, 0.3], [0, 0, 0]],
    G: [12967, 36, [5, 7, 9], [0, 0.3, 1], [0, 0, 0], [0, 0.1, 0.3], [0, 0.7, 1]],
    WU: [8671, 36, [5, 7, 9], [1, 2, 3], [2, 4, 6], [0, 0.1, 0.3], [0, 0.3, 1]],
    WB: [11188, 36, [8, 10, 12], [2, 3, 4], [0, 0, 0], [0, 0.3, 1], [1, 1.3, 2]],
    WR: [11827, 36, [7, 9, 11], [1, 2.7, 4], [0, 0, 0], [0, 0.1, 0.3], [0, 0.3, 1]],
    WG: [10646, 36, [6, 7.7, 10], [1, 2, 3], [0, 0, 0], [0, 0.1, 0.3], [0, 0.3, 1]],
    UB: [12225, 36, [6, 8, 10], [1, 2.7, 4], [2, 4, 6], [0, 0.3, 1], [1, 2, 3]],
    UR: [12826, 36, [7, 9.3, 12], [1, 2.3, 4], [2, 4, 6], [0, 0.1, 0.3], [0, 0, 0]],
    UG: [12262, 36, [5, 7, 9], [1, 2, 3], [2, 3.3, 5], [0, 0.1, 0.3], [0, 0.3, 1]],
    BR: [13773, 36, [10, 13, 16], [2, 3, 4], [0, 0, 0], [0, 0.3, 1], [1, 1.3, 2]],
    BG: [15149, 36, [7, 10, 13], [1, 2, 3], [0, 0, 0], [0, 0.3, 1], [1, 1.3, 2]],
    RG: [11705, 36, [7, 9.3, 12], [1, 2, 3], [0, 0, 0], [0, 0.1, 0.3], [0, 0.3, 1]],
    WUB: [18226, 36, [7, 8.7, 11], [2, 3, 4], [1, 2.7, 5], [0, 0.3, 1], [0, 1, 2]],
    WUG: [11981, 36, [5, 7, 9], [1, 2, 3], [1, 2, 3], [0, 0.1, 0.3], [0, 0.3, 1]],
    WUR: [15940, 36, [7, 8.3, 10], [2, 3, 4], [1, 2, 3], [0, 0.1, 0.3], [0, 0.3, 1]],
    WBR: [14095, 36, [8, 10, 12], [2, 3, 4], [0, 0, 0], [0, 0.3, 1], [1, 1.3, 2]],
    UBR: [16966, 36, [7, 9, 11], [2, 3, 4], [1, 2.7, 4], [0, 0.3, 1], [0, 1, 2]],
    UBG: [11746, 36, [5, 7, 9], [1, 2, 3], [1, 2.3, 4], [0, 0.3, 1], [0, 1, 2]],
    WBG: [7738, 36, [6, 8, 10], [2, 3, 4], [0, 0, 0], [0, 0.3, 1], [0, 1, 2]],
    BRG: [9494, 36, [9, 12, 15], [2, 3.3, 5], [0, 0, 0], [0, 0.3, 1], [0, 1, 2]],
    WRG: [15083, 36, [6, 8.3, 11], [1, 2.3, 4], [0, 0, 0], [0, 0.1, 0.3], [0, 0.7, 1]],
    URG: [10511, 36, [6, 8.7, 11], [1, 2, 3], [0, 2, 4], [0, 0.1, 0.3], [0, 0.3, 1]],
    UBRG: [415, 36, [5, 7, 9], [1, 2, 3], [0, 2, 4], [0, 0.3, 1], [0, 0.7, 1]],
    WBRG: [367, 36, [7, 9, 11], [1, 2, 3], [0, 0, 0], [0, 0.3, 1], [0, 1, 2]],
    WURG: [3284, 36, [6, 7.7, 9], [1, 2.7, 5], [0, 1.3, 3], [0, 0.1, 0.3], [0, 0.3, 1]],
    WUBG: [2442, 36, [6, 8.3, 11], [2, 3, 4], [1, 2.3, 4], [0, 0.3, 1], [0, 0.7, 1]],
    WUBR: [3672, 36, [8, 8.7, 10], [2, 4.7, 6], [0, 1.3, 3], [0, 0.3, 1], [0, 0.3, 1]],
    WUBRG: [26601, 36, [6, 9, 12], [1, 2.3, 4], [0, 1, 2], [0, 0.3, 1], [0, 0.7, 1]],
  };
  // prettier-ignore
  const CONSTRUCTED = {
    G: [527, 39, [0.6, 6.2, 13.7], [0, 0.4, 0.2], [0, 0.3, 1], [0, 0, 0.1], [0.1, 0.7, 1]],
    UR: [415, 31, [7.7, 7.3, 11.4], [0.2, 2.3, 3.4], [0.5, 2.3, 4.8], [0, 0, 0], [0.7, 2.2, 0.5]],
    UB: [411, 37, [9.3, 9.6, 13.1], [0, 0.9, 1.6], [4.2, 6.5, 4.2], [0.5, 1.2, 2.6], [0.2, 1, 3.1]],
    WU: [350, 37, [5.7, 11.9, 13.3], [1.4, 2.7, 3.5], [1.4, 4, 8.3], [0.1, 0.1, 0], [0.2, 0.1, 0.1]],
    WR: [243, 38, [7, 11.4, 20.2], [0.2, 3.9, 2.9], [0, 0, 0.1], [0, 0, 0], [0, 0.1, 0.5]],
    UBR: [181, 32, [8.1, 13.2, 11], [1, 0.7, 1.4], [0.6, 0, 2.8], [1.4, 0.9, 2], [0.8, 0.6, 2]],
    BR: [167, 32, [6.9, 7.1, 10.5], [0, 0.1, 1.2], [0, 0, 0], [2.3, 3.9, 3.3], [0.1, 0.6, 1.9]],
    BG: [165, 27, [1.3, 4.2, 12.4], [0, 0.2, 1.1], [0.1, 0, 0], [0.3, 2.5, 4], [0.5, 0.3, 2.5]],
    WUB: [153, 32, [7.5, 11.9, 13.7], [0.2, 0.4, 0.2], [1, 2.1, 3.3], [3.4, 3.6, 3.5], [0.7, 2.8, 3.6]],
    RG: [136, 31, [3.3, 6.4, 10.6], [0, 0.2, 0.6], [0, 0.1, 0], [0, 0, 0], [0, 0.1, 0.2]],
    WB: [116, 37, [2.8, 4.3, 12.7], [3.9, 4, 1.1], [0, 0, 0], [0, 0, 3.3], [0, 0, 1.7]],
    BRG: [116, 36, [5.6, 6.7, 9.3], [0, 0, 0.4], [0, 0, 0.1], [0, 0, 1.4], [0.2, 0.6, 0.6]],
    U: [108, 30, [2.7, 3.2, 9.8], [0, 0, 0.5], [5.3, 8.4, 7.8], [0, 0, 0], [0.1, 0.1, 0]],
    WUBRG: [106, 35, [5, 10.6, 12.1], [0.2, 0, 0.4], [3.2, 3.7, 3.7], [0.4, 0.6, 0.5], [0.4, 4, 3.9]],
    C: [85, 42, [6.1, 14.8, 17.4], [0, 0.6, 0.9], [0.9, 2, 1.9], [0.8, 2.3, 2.7], [0.1, 0.1, 0]],
    WUR: [85, 38, [8.1, 12.5, 14.8], [1.7, 2.6, 2.3], [2.2, 3.4, 5.8], [0, 0.1, 0], [0.2, 0.2, 0.5]],
    WUBR: [83, 39, [9.3, 13.7, 15], [0, 1.9, 2.8], [0.3, 2.5, 2.1], [0.1, 0.4, 0.6], [0.6, 0.3, 0.1]],
    WUBG: [81, 34, [3.6, 6.8, 7.1], [0, 0.4, 0.7], [3.1, 3, 4.2], [0.9, 3.1, 3], [0.2, 0.4, 0.6]],
    B: [78, 34, [9.2, 11.5, 12.8], [0.1, 1, 3.5], [0, 0.1, 0], [0.6, 0.5, 2.3], [0.2, 1.1, 3.1]],
    URG: [70, 30, [5.1, 7.9, 8.5], [0.1, 0.1, 0.9], [0.3, 0.3, 1.8], [0, 0, 0], [0, 0.1, 1]],
    UG: [64, 30, [1.5, 3.4, 4.6], [0, 0, 0], [0.2, 3.6, 7.4], [0, 0, 0], [0, 0.3, 1.1]],
    WUG: [58, 33, [0.1, 6.3, 8.4], [0, 0.2, 0.9], [0, 2.4, 6.5], [0, 0, 0], [0, 0.3, 0.2]],
    UBG: [56, 35, [4.4, 6.9, 14.6], [0, 2.2, 2.8], [5.7, 3.6, 2.8], [0.9, 1.1, 1.9], [0.1, 3.2, 2.2]],
    WG: [54, 40, [2.2, 4.9, 9.1], [0, 0, 0.7], [0, 0, 0.2], [0, 0, 0], [0, 0.1, 0.8]],
    W: [48, 31, [3, 4.6, 7.7], [0, 0, 0.1], [0.2, 0.2, 0.5], [0, 0, 0], [0, 0, 0.4]],
    UBRG: [40, 26, [2.5, 5.1, 7.9], [0, 1.1, 3.3], [0.2, 1.4, 3.1], [1.4, 2.5, 0], [0, 1.6, 3.9]],
  };
  // prettier-ignore
  const LIMITED = {
    WU: [5206, 42, [3.4, 4.6, 6.2], [0.1, 0.2, 0.2], [0.5, 0.9, 1.4], [0, 0, 0.1], [0, 0, 0.1]],
    BR: [4077, 42, [5.2, 7, 8.7], [0.5, 0.6, 0.8], [0, 0, 0], [0.7, 1.1, 1.7], [0.3, 0.4, 0.5]],
    BG: [3769, 42, [4.1, 5.8, 7.8], [0.3, 0.4, 0.4], [0, 0, 0], [0.5, 0.9, 1.4], [0.2, 0.3, 0.3]],
    UB: [3697, 42, [4.4, 5.8, 7.3], [0.2, 0.2, 0.3], [1, 1.6, 2], [0.7, 1, 1.6], [0.1, 0.1, 0.1]],
    WR: [2731, 42, [3.5, 5.5, 7.4], [0.3, 0.5, 0.8], [0, 0, 0], [0, 0, 0], [0, 0, 0]],
    UR: [2022, 42, [4.6, 6.3, 7.9], [0.3, 0.5, 0.6], [0.7, 1.1, 1.5], [0, 0, 0.1], [0, 0.1, 0.1]],
    RG: [1864, 42, [4.9, 7, 9.1], [0.4, 0.6, 0.7], [0, 0, 0], [0, 0, 0], [0, 0.1, 0.1]],
    UG: [1790, 42, [3.2, 4.7, 6.3], [0, 0.1, 0.1], [0.4, 0.9, 1.5], [0, 0, 0.1], [0, 0, 0]],
    WG: [1664, 42, [3.3, 5.2, 7.1], [0.1, 0.2, 0.3], [0, 0, 0], [0, 0, 0], [0, 0.1, 0.1]],
    UBG: [1200, 42, [4.6, 6.3, 7.8], [0.1, 0.2, 0.3], [0.7, 0.9, 1.6], [0.3, 0.5, 0.9], [0.1, 0.1, 0.1]],
    WB: [1001, 42, [4.8, 6.4, 8.3], [0.3, 0.4, 0.4], [0, 0, 0], [0.6, 1.1, 2], [0.2, 0.3, 0.2]],
    WUB: [784, 42, [4.9, 6.2, 8], [0.3, 0.3, 0.4], [0.6, 0.9, 1.5], [0.3, 0.6, 1], [0, 0.1, 0.1]],
    BRG: [737, 42, [6, 8.2, 10.2], [0.4, 0.5, 0.7], [0, 0, 0], [0.3, 0.4, 0.8], [0.1, 0.1, 0.1]],
    UBR: [588, 42, [5.6, 7.4, 9.3], [0.4, 0.4, 0.8], [0.9, 1, 1.3], [0.5, 0.7, 1.1], [0, 0, 0.1]],
    WUR: [571, 42, [4.7, 6.5, 8.4], [0.4, 0.5, 0.7], [0.3, 0.6, 1], [0, 0, 0.1], [0.1, 0, 0.1]],
    URG: [561, 42, [5.3, 6.6, 8.7], [0.3, 0.5, 0.5], [0.3, 0.8, 1], [0, 0, 0], [0, 0, 0.2]],
    WBG: [418, 42, [4.9, 7.2, 9], [0.3, 0.3, 0.5], [0, 0, 0], [0.2, 0.4, 0.8], [0, 0, 0.1]],
    WUG: [402, 42, [3.7, 5.4, 7.4], [0.1, 0.1, 0.2], [0.3, 0.6, 0.8], [0, 0, 0.1], [0, 0, 0.1]],
    WRG: [347, 42, [4.8, 7.3, 9.3], [0.4, 0.5, 0.7], [0, 0, 0], [0, 0, 0], [0.1, 0, 0.1]],
  };

  // `size` is the deck the copies were counted in, `rivals` who sits at the table and `rocks`
  // the other sources of mana. `creature` is the part of the removals and of the
  // counterspells that can deal with a creature, counted in the same decks (in the precons, for Commander). `cheap` is how much
  // the dear sweepers of ghost-cards.js are left out, so that they cost on average what the
  // ones that are played cost: 3.2 in tournaments, 4 in drafts. The last three rows are choices: there was nothing to measure
  // them with, so they borrow the proportions of Commander. `early` is how many turns sooner
  // the damage comes, another choice: only the drafts were measured.
  const FORMATS = {
    commander: {
      decks: COMMANDER,
      size: 99,
      rivals: 3,
      rocks: 12,
      creature: { spot: 0.91, counter: 0.75 },
      cheap: 0,
      life: 40,
      early: 0,
    },
    constructed: {
      decks: CONSTRUCTED,
      size: 60,
      rivals: 1,
      rocks: 0,
      creature: { spot: 0.94, counter: 0.75 },
      cheap: 4,
      life: 20,
      early: 1,
    },
    limited: {
      decks: LIMITED,
      size: 40,
      rivals: 1,
      rocks: 0,
      creature: { spot: 0.99, counter: 0.86 },
      cheap: 2,
      life: 20,
      early: 0,
    },
    pauper: {
      decks: COMMANDER,
      size: 99,
      rivals: 3,
      rocks: 12,
      creature: { spot: 0.91, counter: 0.75 },
      cheap: 0,
      life: 30,
      early: 0,
    },
    oathbreaker: {
      decks: COMMANDER,
      size: 99,
      rivals: 3,
      rocks: 12,
      creature: { spot: 0.91, counter: 0.75 },
      cheap: 0,
      life: 20,
      early: 1,
    },
    brawl: {
      decks: COMMANDER,
      size: 99,
      rivals: 1,
      rocks: 8,
      creature: { spot: 0.91, counter: 0.75 },
      cheap: 0,
      life: 25,
      early: 0,
    },
  };

  // How often an answer that could be used in a turn was used in it: 0.43 of 377,004 turns
  // with a removal in hand, enough lands and a creature to point it at; 0.30 of 23,176 with a
  // sweeper and two creatures; 0.22 of 54,363 turns in which the other cast something and a
  // counterspell was ready; 0.48 of 34,789 with a discard. Exiling a graveyard was not
  // measured and takes the number of the discard. The sweeper is here with 0.55: with 0.30
  // the ghost swept half as often as the players of the drafts did in a whole game (0.12).
  const USED = { spot: 0.43, wipe: 0.55, counter: 0.22, hand: 0.48, hate: 0.48 },
    // Cards seen beyond the one of each turn, for each turn.
    EXTRA = 0.2;

  // The damage that got past the blockers in each turn of the other player: how often there
  // was some, and the 10th, 30th, 50th, 70th and 90th percentile of how much. Easy is what
  // was taken in the games that were won, hard in the ones that were lost. In the data it
  // falls after the sixth turn, because the games that go on are the slow ones; here it
  // stays, which is a choice.
  const PRESSURE = {
    easy: {
      chance: [0, 0.1, 0.3, 0.34, 0.35],
      much: [
        [0],
        [1, 1, 1, 2, 2],
        [1, 2, 2, 2, 3],
        [1, 2, 2, 3, 5],
        [1, 2, 3, 4, 5],
        [1, 2, 3, 4, 6],
        [1, 2, 3, 4, 6],
        [1, 2, 3, 4, 7],
      ],
    },
    normal: {
      chance: [0, 0.11, 0.34, 0.39, 0.42],
      much: [
        [0],
        [1, 1, 1, 2, 2],
        [1, 2, 2, 2, 3],
        [1, 2, 3, 3, 5],
        [1, 2, 3, 4, 6],
        [1, 3, 4, 5, 7],
        [1, 3, 4, 5, 7],
        [1, 3, 4, 5, 8],
        [1, 3, 4, 5, 8],
        [1, 3, 4, 5, 8],
        [1, 3, 4, 6, 9],
      ],
    },
    hard: {
      chance: [0, 0.11, 0.39, 0.47, 0.54, 0.55],
      much: [
        [0],
        [1, 1, 1, 2, 2],
        [1, 2, 2, 2, 4],
        [1, 2, 3, 4, 5],
        [2, 3, 4, 5, 7],
        [2, 3, 4, 5, 7],
        [2, 3, 4, 5, 8],
        [2, 3, 4, 6, 8],
        [2, 3, 4, 6, 9],
        [2, 3, 4, 6, 9],
      ],
    },
  };
  const at = (list, turn) => list[Math.max(0, Math.min(list.length, turn) - 1)];
  const pressure = (level, turn) => ({
    chance: at(PRESSURE[level].chance, turn),
    much: at(PRESSURE[level].much, turn),
  });

  // How many of each hundred cards of a deck are lands, rocks and each kind of answer.
  function deckOf(format, colors, level) {
    const { decks, size, rocks } = FORMATS[format],
      [, land, ...kinds] = decks[colors];
    return {
      land: land / 100,
      rock: rocks / size,
      ...Object.fromEntries(KINDS.map((kind, i) => [kind, kinds[i][LEVELS.indexOf(level)] / size])),
    };
  }
  return { KINDS, LEVELS, FORMATS, USED, EXTRA, pressure, deckOf };
});
