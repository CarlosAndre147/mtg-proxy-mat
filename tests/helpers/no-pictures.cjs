// What the page offers for the person's own pictures, for the tests of the
// parts around it: decks that have none.
module.exports = {
  CustomArt: require("../../src/core/custom-art.js"),
  CustomArtDecks: {
    settle() {},
    settled: () => null,
    tidySoon() {},
    usedBy: () => [],
  },
};
