/* The horde sits down: its cards are a small file of the site (data/horde-zombies.json,
 * written by scripts/update-horde.mjs), kept in this browser so that the next game does not
 * need the network. How hard it is was chosen before the game (play/lobby.js). */
window.PlayHordeSetup = (() => {
  const KEPT = "proxy-mat-horde-cards";
  let coming = null;

  async function cards() {
    try {
      const answer = await fetch("/data/horde-zombies.json");
      if (!answer.ok) throw Error(answer.status);
      const list = await answer.json();
      try {
        localStorage.setItem(KEPT, JSON.stringify(list));
      } catch {}
      return list;
    } catch (error) {
      const kept = localStorage.getItem(KEPT);
      if (!kept) throw Object.assign(error, { key: "horde.noCards" });
      return JSON.parse(kept);
    }
  }
  const ready = () =>
    (coming ||= cards().then(
      (list) => PlayHorde.deckOf("zombies", list),
      (error) => ((coming = null), Promise.reject(error)),
    ));
  // What puts it at the table, against a deck with these lines.
  async function sit({ level }, lines) {
    const deck = await ready();
    PlayImages.ahead(Object.values(deck.defs));
    return { type: "horde", do: "sit", deck, set: PlayPlan.levelsFor(lines)[level] };
  }
  return { sit };
})();
