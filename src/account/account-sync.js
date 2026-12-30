/* Keeps the library of this browser and the decks of the account the same.
   Every rule here ends with no edit lost: a deck changed on both sides is put
   together (core/deck-merge.js), or becomes two decks when both changed the same
   card, and an edit wins over a deletion. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(
    node ? require("../core/core.js") : root.ProxyCore,
    node ? require("../core/deck-history.js") : root.DeckHistory,
    node ? require("../core/deck-merge.js") : root.DeckMerge,
  );
  if (node) module.exports = api;
  else root.AccountSync = api;
})(globalThis, function (core, History, Merge) {
  "use strict";
  const STATE = "account",
    DROPS = "account-drops"; // decks deleted here that the account may not know of yet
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
    const refused = new Set(),
      trail = Merge.createTrail(storage);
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
        // `deck` is what the account has now, kept to tell what each side changes from
        // here on. Without it at hand, `complete` finds it later.
        async agree(id, rev, sig, hist, deck) {
          const isKept = !!deck && (await trail.stand(id, sig, deck));
          state.decks[id] = {
            account,
            rev,
            sig,
            ...(hist ? { hist } : {}),
            ...(isKept ? { isKept } : {}),
          };
          return storage.put("state", state);
        },
        async forget(id) {
          delete state.decks[id];
          await storage.put("state", state);
          await trail.clear(id);
          await markDropped(id, null);
        },
        async reset() {
          for (const id of Object.keys(state.decks).filter(mine)) {
            delete state.decks[id];
            await trail.clear(id);
          }
          delete state.since[account];
          return storage.put("state", state);
        },
        save: () => {
          state.who = account;
          return storage.put("state", state);
        },
        // Decks in step since before their versions were kept.
        async complete() {
          let found = 0;
          const rows = await library();
          for (const id of Object.keys(state.decks).filter(mine)) {
            const known = state.decks[id];
            if (known.isKept || !known.sig || rows.get(id)?.sig !== known.sig) continue;
            const row = await storage.get("decks", id);
            if (row?.deck && storage.rowSignature(row) === known.sig)
              known.isKept = await trail.stand(id, known.sig, row.deck);
            if (known.isKept) found++;
          }
          if (found) await storage.put("state", state);
        },
      };
    }
    // Says that a deck was deleted while signed in to that account, or takes it back.
    async function markDropped(id, account) {
      const now = (await storage.get("state", DROPS))?.decks || {};
      if ((now[id] || null) === account) return;
      await storage.update("state", DROPS, (row) => {
        const decks = { ...row?.decks, [id]: account };
        if (!account) delete decks[id];
        return { id: DROPS, decks };
      });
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
      if (!kept) await state.agree(id, rev, record.sig, record.hist, record.deck);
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
    // Both sides changed. What can be put together stays one deck, and goes up from here.
    async function join(state, id, remote, rows) {
      const mine = await storage.get("decks", id);
      if (!mine) return false;
      const base = await trail.find(id, state.base(id)?.sig);
      let joined = null;
      try {
        if (base) joined = Merge.merge(base, mine.deck, remote.record.deck);
      } catch (error) {
        console.error("Account:", error);
      }
      if (!joined?.isOne) return separate(state, id, remote, rows, mine, joined);
      const was = storage.rowSignature(mine);
      // Before it leaves the library: an open deck may still be standing on it.
      await trail.stand(id, was, mine.deck);
      if (!(await replace(id, was, joined.mine))) return false;
      await state.agree(id, remote.rev, remote.record.sig, remote.record.hist, remote.record.deck);
      return true;
    }
    const replace = (id, was, deck) =>
      storage.update("decks", id, (row) =>
        row && storage.rowSignature(row) === was ? storage.recordOf(row, deck) : null,
      );
    // The account keeps the deck and this browser's version goes on beside it, under a
    // name of its own, until somebody chooses (account/deck-versions.js).
    async function separate(state, id, remote, rows, mine, joined) {
      const was = storage.rowSignature(mine);
      let key = storage.versionId(id, was);
      const before = await storage.get("decks", key);
      const others = [...rows.values()].filter((row) => ![id, key].includes(row.id));
      const title = core.uniqueDeckTitle((joined?.mine || mine.deck).title || mine.title, [
        ...others,
        joined?.theirs || remote.record,
      ]);
      const deck = { ...(joined?.mine || mine.deck), title };
      delete deck.libraryTitle;
      delete deck.sessionTitle;
      const sig = storage.deckSignature(deck);
      // The same version was set apart before, and that deck has changed since.
      if (before && storage.rowSignature(before) !== sig) key = newId();
      deck.libraryId = key;
      await trail.stand(key, was, mine.deck);
      await storage.put("decks", { ...storage.recordOf(mine, deck), id: key });
      await Merge.addPair(storage, {
        original: id,
        copy: key,
        name: (joined?.theirs || remote.record).title,
        at: Date.now(),
      });
      const isTaken = joined
        ? await replace(id, was, joined.theirs)
        : await accept(state, id, remote, was);
      if (!isTaken) {
        if (!before) await storage.remove("decks", key);
        return false;
      }
      if (joined)
        await state.agree(id, remote.rev, remote.record.sig, remote.record.hist, remote.record.deck);
      rows.set(key, { id: key, title, sig });
      onMoved({ from: id, to: key, title, sig, was, isJoined: !!joined });
      onSplit({ title: (joined?.theirs || remote.record).title, copy: title });
      return true;
    }
    async function receive(state, change, rows, result) {
      const { id, rev } = change,
        base = state.base(id),
        row = rows.get(id);
      if (base?.rev === rev || state.foreign(id)) return;
      const edited = !!row && row.sig !== base?.sig;
      // What went from here and never had an answer is not a change of another device.
      const own = await trail.tried(id, change.deleted ? "" : change.sig);
      if (change.deleted) {
        // Edited here after being deleted there, or brought back after being deleted
        // here: it goes back up.
        if (edited || (row && own)) return base && state.agree(id, rev, "");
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
      const isOwn = !!own && (!!row || !!base);
      if (isOwn && (!row || (change.hist || "") === (own.hist || "")))
        return state.agree(id, rev, change.sig, change.hist);
      let remote;
      try {
        remote = await api.read(id);
      } catch (error) {
        // Deleted since the list was made; the next pass sees it.
        if (error.status === 404) return;
        throw error;
      }
      // Here too when it is ours and another device made a PDF of it since.
      if (row && (row.sig === remote.record.sig || (isOwn && remote.record.sig === change.sig))) {
        await storage.update("decks", id, (here) => {
          if (!here) return null;
          const joined = withHistory(here, remote.record.deck?.history);
          return joined.hist === here.hist ? null : joined;
        });
        if (remote.record.hist !== row.hist) result.received++;
        return state.agree(id, remote.rev, remote.record.sig, remote.record.hist, remote.record.deck);
      }
      if (edited) {
        if (await join(state, id, remote, rows)) result.received++;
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
          if (record.sig !== base?.sig)
            await trail.tries(row.id, record.sig, record.deck, record.hist);
          const { rev } = await api.write(row.id, base?.rev || 0, record);
          await state.agree(row.id, rev, record.sig, record.hist, record.deck);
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
          await trail.tries(id, "");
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
        await state.complete();
        return result;
      },
      // Right after signing in: a deck missing here was not deleted from the
      // account, it was cleared from this browser while nobody was signed in. One
      // deleted before the sign-in ended was meant for the account too.
      async arrive(account) {
        const state = await load(account);
        const rows = await library();
        const dropped = (await storage.get("state", DROPS))?.decks || {};
        for (const id of state.ids())
          if (!rows.has(id) && dropped[id] !== account) await state.forget(id);
        state.advance(0);
        await state.save();
      },
      // Somebody signed in deleted this deck, or brought it back.
      async dropped(id, isGone) {
        const state = await storage.get("state", STATE),
          account = state?.decks?.[id]?.account;
        await markDropped(id, isGone && account && account === state.who ? account : null);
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
