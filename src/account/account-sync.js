/* Keeps the library of this browser and the decks of the account the same.
   Every rule here ends with no edit lost: a deck changed on both sides becomes
   two decks, and an edit wins over a deletion. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(
    node ? require("../core/core.js") : root.ProxyCore,
    node ? require("../core/deck-history.js") : root.DeckHistory,
  );
  if (node) module.exports = api;
  else root.AccountSync = api;
})(globalThis, function (core, History) {
  "use strict";
  const STATE = "account";
  // `api` talks to the server: changes(since), read(id), write(id, base, record)
  // and remove(id, base). A refused request throws an error with its `status`.
  function createAccountSync({
    storage,
    api,
    newId,
    onMoved = () => {},
    onSplit = () => {},
    onRemoved = () => {},
  }) {
    const refused = new Set();
    // What this browser last agreed on with the account, deck by deck. A deck
    // that belongs to another account is left alone.
    async function load(account) {
      const saved = await storage.get("state", STATE);
      const state = { id: STATE, since: {}, eras: {}, decks: {}, ...saved };
      const mine = (id) => state.decks[id]?.account === account;
      return {
        since: () => state.since[account] || 0,
        newest: () =>
          Object.values(state.decks).reduce(
            (max, d) => (d.account === account ? Math.max(max, d.rev) : max),
            state.since[account] || 0,
          ),
        advance: (rev) => (state.since[account] = rev),
        era: () => state.eras[account],
        setEra: (era) => (state.eras[account] = era),
        base: (id) => (mine(id) ? state.decks[id] : null),
        foreign: (id) => !!state.decks[id] && !mine(id),
        ids: () => Object.keys(state.decks).filter(mine),
        agree(id, rev, sig, hist) {
          state.decks[id] = { account, rev, sig, ...(hist ? { hist } : {}) };
          return storage.put("state", state);
        },
        forget(id) {
          delete state.decks[id];
          return storage.put("state", state);
        },
        reset() {
          for (const id of Object.keys(state.decks).filter(mine))
            delete state.decks[id];
          delete state.since[account];
          return storage.put("state", state);
        },
        save: () => storage.put("state", state),
      };
    }
    async function library() {
      const rows = new Map();
      for (const row of await storage.list("decks")) {
        const sig =
          row.sig || storage.rowSignature(await storage.get("decks", row.id));
        rows.set(row.id, { ...row, sig });
      }
      return rows;
    }
    // Stores what came from the account, unless the deck changed meanwhile.
    async function accept(state, id, { rev, record }, expected) {
      let kept = false;
      await storage.update("decks", id, (row) => {
        if (row && storage.rowSignature(row) !== expected) {
          kept = true;
          return null;
        }
        return withHistory(record, row?.deck?.history);
      });
      if (!kept) await state.agree(id, rev, record.sig, record.hist);
      return !kept;
    }
    // Histories never compete: what each side saw is joined.
    function withHistory(record, other) {
      const history = History.merge(other, record.deck?.history);
      if (!history) return record;
      return {
        ...record,
        hist: History.mark(history),
        deck: { ...record.deck, history },
      };
    }
    // Both sides changed: the account keeps the deck and this browser's version
    // goes on beside it, under a name of its own.
    async function separate(state, id, remote, rows) {
      const mine = await storage.get("decks", id);
      const was = storage.rowSignature(mine);
      const key = newId();
      const title = core.uniqueDeckTitle(mine.title, [...rows.values()]);
      const deck = { ...mine.deck, title, libraryId: key };
      delete deck.libraryTitle;
      delete deck.sessionTitle;
      const sig = storage.deckSignature(deck);
      await storage.put("decks", {
        ...mine,
        id: key,
        title,
        deck,
        sig,
        base: storage.deckSignature(deck, true),
      });
      if (!(await accept(state, id, remote, was))) {
        await storage.remove("decks", key);
        return false;
      }
      rows.set(key, { id: key, title, sig });
      onMoved({ from: id, to: key, title, sig, was });
      onSplit({ title: mine.title, copy: title });
      return true;
    }
    async function receive(state, change, rows, result) {
      const { id, rev } = change,
        base = state.base(id),
        row = rows.get(id);
      if (base?.rev === rev || state.foreign(id)) return;
      const edited = !!row && row.sig !== base?.sig;
      if (change.deleted) {
        // Edited here after being deleted there: it goes back up.
        if (edited) return base && state.agree(id, rev, "");
        if (row && !(await storage.removeIf("decks", id, (r) => storage.rowSignature(r) === row.sig)))
          return;
        if (row) {
          result.received++;
          onRemoved(id);
        }
        rows.delete(id);
        return base && state.forget(id);
      }
      if (
        row &&
        row.sig === change.sig &&
        (!change.hist || change.hist === row.hist)
      )
        return state.agree(id, rev, row.sig, change.hist);
      let remote;
      try {
        remote = await api.read(id);
      } catch (error) {
        // Deleted since the list was made; the next pass sees it.
        if (error.status === 404) return;
        throw error;
      }
      if (row && row.sig === remote.record.sig) {
        await storage.update("decks", id, (here) => {
          if (!here) return null;
          const joined = withHistory(here, remote.record.deck?.history);
          return joined.hist === here.hist ? null : joined;
        });
        if (remote.record.hist !== row.hist) result.received++;
        return state.agree(id, remote.rev, row.sig, remote.record.hist);
      }
      if (edited) {
        if (await separate(state, id, remote, rows)) result.received++;
        return;
      }
      // The same deck imported on each side is one deck.
      const twin =
        !row &&
        [...rows.values()].find(
          (r) =>
            r.sig === remote.record.sig && !state.base(r.id) && !state.foreign(r.id),
        );
      if (!(await accept(state, id, remote, row?.sig))) return;
      rows.set(id, { ...remote.record, deck: undefined });
      result.received++;
      if (
        twin &&
        (await storage.removeIf("decks", twin.id, (r) => storage.rowSignature(r) === twin.sig))
      ) {
        rows.delete(twin.id);
        onMoved({
          from: twin.id,
          to: id,
          title: remote.record.title,
          sig: twin.sig,
          was: twin.sig,
        });
      }
    }
    async function send(state, result) {
      const rows = await library();
      let again = false;
      for (const row of rows.values()) {
        const base = state.base(row.id);
        const was = row.sig + (row.hist || "");
        if (state.foreign(row.id) || (base && base.sig + (base.hist || "") === was))
          continue;
        if (refused.has(row.id + was)) {
          result.problem ||= "refused";
          result.refusedName ||= row.title;
          continue;
        }
        const record = await storage.get("decks", row.id);
        if (!record) continue;
        record.sig = storage.rowSignature(record);
        try {
          const { rev } = await api.write(row.id, base?.rev || 0, record);
          await state.agree(row.id, rev, record.sig, record.hist);
          result.sent++;
        } catch (error) {
          if (error.status === 409) again = true;
          else if (error.status === 507) result.problem = "full";
          else if (error.status === 400 || error.status === 413) {
            refused.add(row.id + was);
            result.problem ||= "refused";
            result.refusedName ||= record.title;
          } else throw error;
        }
      }
      for (const id of state.ids()) {
        if (rows.has(id)) continue;
        try {
          await api.remove(id, state.base(id).rev);
          await state.forget(id);
          result.sent++;
        } catch (error) {
          if (error.status !== 409) throw error;
          again = true;
        }
      }
      return again;
    }
    return {
      async sync(account) {
        const result = { received: 0, sent: 0, problem: "" };
        const state = await load(account);
        let since = state.since();
        for (let round = 0; round < 4; round++) {
          let list = await api.changes(since);
          // The account was made again or came back from a copy: compare
          // everything from the start.
          const known = state.era();
          if (
            list.rev < state.newest() ||
            (known !== undefined && known !== list.era)
          ) {
            await state.reset();
            list = await api.changes(0);
          }
          state.setEra(list.era);
          const rows = await library();
          for (const change of list.decks)
            await receive(state, change, rows, result);
          state.advance(list.rev);
          await state.save();
          if (!(await send(state, result))) break;
          // Something refused had changed there: compare everything again.
          since = 0;
        }
        return result;
      },
      // Right after signing in: a deck missing here was not deleted from the
      // account, it was cleared from this browser while nobody was signed in.
      async arrive(account) {
        const state = await load(account);
        const rows = await library();
        for (const id of state.ids()) if (!rows.has(id)) await state.forget(id);
        state.advance(0);
        await state.save();
      },
      // Whether the account holds these decks exactly as they are here.
      async holds(account, decks) {
        const state = await load(account);
        return decks.every(
          (d) => d.sig && state.base(d.id)?.sig === d.sig,
        );
      },
      forgetAccount: async (account) => (await load(account)).reset(),
    };
  }
  return { createAccountSync };
});
