/* Luck that can be repeated: the same seed gives the same shuffles, so a saved game
 * opens the way it was and undoing a shuffle brings the old order back. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PlayRandom = api;
})(globalThis, function () {
  "use strict";
  const seed = () => crypto.getRandomValues(new Uint32Array(1))[0];
  // One step of mulberry32: the number and the state that follows.
  function next(state) {
    const after = (state + 0x6d2b79f5) >>> 0;
    let n = after;
    n = Math.imul(n ^ (n >>> 15), n | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return [((n ^ (n >>> 14)) >>> 0) / 4294967296, after];
  }
  function below(limit, state) {
    const [part, after] = next(state);
    return [Math.floor(part * limit), after];
  }
  function shuffle(list, state) {
    const mixed = [...list];
    for (let i = mixed.length - 1; i > 0; i--) {
      let at;
      [at, state] = below(i + 1, state);
      [mixed[i], mixed[at]] = [mixed[at], mixed[i]];
    }
    return [mixed, state];
  }
  return { seed, next, below, shuffle };
});
