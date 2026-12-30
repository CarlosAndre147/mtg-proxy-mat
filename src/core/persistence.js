(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(
    node ? require("./core.js") : root.ProxyCore,
    node ? require("./deck-history.js") : root.DeckHistory,
    node ? require("./deck-merge.js") : root.DeckMerge,
  );
  if (node) module.exports = api;
  else root.ProxyStorage = api;
})(globalThis, function (core, History, Merge) {
  "use strict";
  const MAX_BYTES = 4000000,
    MAX_LINK = 24000;
  // Share only equal API metadata for the same printing. Artwork IDs never
  // participate: editions, scan URLs and quality flags remain independent.
  // Weak references let removed decks release their print catalogs.
  const printPool = new Map();
  const printFinalizer =
    typeof FinalizationRegistry === "function"
      ? new FinalizationRegistry(({ id, ref }) => {
          const live = (printPool.get(id) || []).filter(
            (r) => r !== ref && r.deref(),
          );
          if (live.length) printPool.set(id, live);
          else printPool.delete(id);
        })
      : null;
  function samePublicData(a, b) {
    if (Object.is(a, b)) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object")
      return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a) && a.length !== b.length) return false;
    const keys = Object.keys(a).filter((k) => !k.startsWith("_"));
    if (keys.length !== Object.keys(b).filter((k) => !k.startsWith("_")).length)
      return false;
    return keys.every((k) => Object.hasOwn(b, k) && samePublicData(a[k], b[k]));
  }
  function sharePrints(value) {
    const visited = new WeakMap(),
      local = new Map();
    const weak = typeof WeakRef === "function";
    const pool = weak ? printPool : local;
    function visit(input) {
      if (
        !input ||
        typeof input !== "object" ||
        typeof input.then === "function"
      )
        return input;
      if (visited.has(input)) return visited.get(input);
      let result = input;
      if (
        input.object === "card" &&
        input.id &&
        input.oracle_id &&
        input.set &&
        input.lang
      ) {
        const refs = (pool.get(input.id) || []).filter((ref) => ref.deref());
        const matching = refs
          .map((ref) => ref.deref())
          .find(
            (card) =>
              !(
                card._badScan != null &&
                input._badScan != null &&
                card._badScan !== input._badScan
              ) && samePublicData(card, input),
          );
        if (matching) {
          result = matching;
          if (result._badScan == null && input._badScan != null)
            result._badScan = input._badScan;
        } else {
          const ref = weak ? new WeakRef(input) : { deref: () => input };
          refs.push(ref);
          if (weak) printFinalizer?.register(input, { id: input.id, ref });
        }
        pool.set(input.id, refs);
      }
      visited.set(input, result);
      if (visited.has(result) && input !== result) return result;
      visited.set(result, result);
      for (const key of Object.keys(result))
        if (!key.startsWith("_")) result[key] = visit(result[key]);
      return result;
    }
    return visit(value);
  }
  // Version catalogs (every printing of a card) are large and almost never
  // change after import. The autosave writes them once, under a key tied to
  // the array instance, and every later save stores only that key plus the
  // selected printing. Replacing a catalog means assigning a new array.
  const catalogKeys = new WeakMap();
  let catalogSerial = 0;
  const newCatalogKey = () =>
    typeof crypto === "object" && crypto.randomUUID
      ? crypto.randomUUID()
      : `catalog-${Date.now().toString(36)}-${(catalogSerial++).toString(36)}`;
  function catalogKey(prints) {
    let key = catalogKeys.get(prints);
    if (!key) catalogKeys.set(prints, (key = newCatalogKey()));
    return key;
  }
  const hasCatalog = (input) =>
    !Array.isArray(input) &&
    Array.isArray(input.prints) &&
    input.prints.length > 1 &&
    Number.isInteger(input.printIndex) &&
    input.printIndex >= 0 &&
    input.printIndex < input.prints.length;
  function snapshot(value, catalogs = null) {
    // Clone each object once. JSON round-tripping used to duplicate shared
    // Scryfall print graphs (and allocate a second copy of every image string).
    const copies = new WeakMap(),
      visiting = new WeakSet();
    function clone(input, key = "") {
      if (
        input &&
        typeof input === "object" &&
        typeof input.then === "function"
      )
        return undefined;
      if (input && typeof input.toJSON === "function")
        input = input.toJSON(key);
      if (
        input instanceof Number ||
        input instanceof String ||
        input instanceof Boolean
      )
        input = input.valueOf();
      if (typeof input === "bigint")
        throw TypeError("Cannot save BigInt values");
      if (typeof input === "number")
        return Number.isFinite(input) ? input : null;
      if (
        input === null ||
        typeof input === "string" ||
        typeof input === "boolean"
      )
        return input;
      if (typeof input !== "object") return undefined;
      if (visiting.has(input)) throw TypeError("Cannot save circular state");
      if (copies.has(input)) return copies.get(input);
      const output = Array.isArray(input) ? [] : {};
      copies.set(input, output);
      visiting.add(input);
      if (Array.isArray(input)) {
        for (let i = 0; i < input.length; i++)
          output.push(clone(input[i], String(i)) ?? null);
      } else {
        // The saved card keeps a complete one-printing catalog of its own, so
        // a version of the app that knows nothing of separate catalogs (an
        // older deploy, a rollback) still reads every deck.
        const catalog = catalogs && hasCatalog(input);
        if (catalog) {
          const ref = catalogKey(input.prints);
          catalogs.set(ref, input.prints);
          output.printsRef = ref;
          output.printsIndex = input.printIndex;
          output.prints = [clone(input.prints[input.printIndex])];
          output.printIndex = 0;
        }
        for (const key of Object.keys(input)) {
          if (
            key.startsWith("_") ||
            (catalog && (key === "prints" || key === "printIndex"))
          )
            continue;
          const value = clone(input[key], key);
          if (value !== undefined)
            Object.defineProperty(output, key, {
              value,
              enumerable: true,
              writable: true,
              configurable: true,
            });
        }
      }
      visiting.delete(input);
      return output;
    }
    const output = clone(value);
    if (output === undefined) throw TypeError("Cannot save empty state");
    return output;
  }
  function createSaveQueue({
    capture,
    write,
    canWrite = () => true,
    shouldWrite = () => true,
  }) {
    let requested = false,
      running = false,
      completion,
      resolve,
      reject;
    function drain() {
      if (running || !canWrite()) return;
      running = true;
      Promise.resolve()
        .then(async () => {
          while (requested && canWrite()) {
            requested = false;
            if (shouldWrite()) await write(capture());
          }
        })
        .then(
          () => {
            running = false;
            if (requested && canWrite()) drain();
            else if (!requested) {
              const done = resolve;
              completion = resolve = reject = undefined;
              done();
            }
          },
          (error) => {
            running = false;
            requested = false;
            const failed = reject;
            completion = resolve = reject = undefined;
            failed(error);
          },
        );
    }
    return {
      request() {
        requested = true;
      },
      flush() {
        requested = true;
        if (!completion)
          completion = new Promise((ok, fail) => {
            resolve = ok;
            reject = fail;
          });
        const pending = completion;
        drain();
        return pending;
      },
    };
  }
  // The library keeps one record per deck, written again only when the deck
  // itself changes. Version catalogs stay out: each card keeps its chosen
  // printing and loads the others when the picker opens.
  const LIBRARY_MAX = 200;
  function libraryDeck(deck) {
    // The person's own pictures stay out of the record, which may go to an
    // account: it says which photo goes where, and carries the printed faces.
    const unpainted = (card) =>
      card.customArt
        ? {
            ...card,
            faces: card.plainFaces || card.faces,
            nativeFaces: card.plainFaces ? card.plainNative : card.nativeFaces,
            plainFaces: undefined,
            plainNative: undefined,
            customArtState: undefined,
          }
        : card;
    const slim = (card) =>
      card.prints?.length > 1
        ? {
            ...card,
            prints: [card.prints[card.printIndex]],
            printIndex: 0,
            catalogPartial: true,
          }
        : card;
    return snapshot({
      ...deck,
      cards: deck.cards.map(unpainted).map(slim),
      undo: undefined,
      undoDeferred: undefined,
      undoSignature: undefined,
      librarySig: undefined,
      libraryLocal: undefined,
      libraryKept: undefined,
      libraryRemoved: undefined,
      historyMark: undefined,
    });
  }
  // A deck renamed only to tell it apart inside a session ("Name (1)") keeps
  // its own name in the library.
  const libraryName = (deck) =>
    deck.sessionTitle === deck.title && deck.libraryTitle
      ? deck.libraryTitle
      : deck.title;
  function hashText(text) {
    let a = 0x811c9dc5,
      b = 0x01000193;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193);
      b = Math.imul(b ^ c, 0x85ebca6b);
    }
    return `${text.length}-${a >>> 0}-${b >>> 0}`;
  }
  // Which cards have the person's own picture or name, and how.
  const ownArt = (deck) =>
    deck.cards.flatMap((card, i) => (card.customArt ? [[i, card.customArt]] : []));
  // `imported` describes the deck as it came, before any scan was exchanged for
  // a sharper one: importing the same list again has to find the same record.
  function deckSignature(deck, imported = false) {
    const [portable] = core.portableSession([deck]).decks;
    delete portable.selected;
    portable.title = libraryName(deck);
    if (imported)
      for (const card of portable.cards) {
        card.print = { id: card.scanSwap?.from || card.print.id };
        delete card.scanSwap;
        delete card.scanSoft;
      }
    // Said only by decks that have it, so the signatures of the others are
    // still the ones their records were saved with.
    const art = imported ? [] : ownArt(deck);
    return hashText(
      JSON.stringify([portable, deck.reference || "", ...(art.length ? [art] : [])]),
    );
  }
  // A record written by an older version has no signature of its own.
  function rowSignature(row) {
    if (row.sig) return row.sig;
    try {
      return deckSignature(row.deck);
    } catch {
      return "unreadable";
    }
  }
  // The record of a deck that was put together from two (deck-merge.js).
  const recordOf = (row, deck) => ({
    ...row,
    title: deck.title,
    updated: Date.now(),
    sig: deckSignature(deck),
    base: deckSignature(deck, true),
    ...(History.mark(deck.history) ? { hist: History.mark(deck.history) } : {}),
    deck,
  });
  // The key of the deck that keeps the other version. The same version gives the same
  // key, so a page closed in the middle does not make two of them.
  const versionId = (id, sig) =>
    id.slice(0, 36) +
    "-" +
    hashText(id + sig)
      .split("-")
      .slice(1)
      .map((n) => Number(n).toString(36))
      .join("");
  // Same cards, printings and choices, whatever else each version stores.
  function sameContent(stored, deck) {
    try {
      const [a, b] = core.portableSession([stored, deck]).decks;
      const content = (d, title) =>
        JSON.stringify([
          title,
          d.cards.map((c) => [
            c.name,
            c.qty,
            c.section,
            c.lang,
            c.print.id,
            c.back?.id,
            !!c.printExcluded,
            c.overlayTexts,
            c.forceEnglish,
          ]),
          (d.deferredEntries || []).map((e) => [e.name, e.qty, e.section]),
        ]);
      const options =
        !a.printOptions ||
        !b.printOptions ||
        ["lands", "tokens", "sideboard", "maybeboard"].every(
          (k) =>
            a.printOptions[k] === undefined ||
            a.printOptions[k] === b.printOptions[k],
        );
      return (
        options &&
        content(a, a.title) === content(b, libraryName(deck)) &&
        JSON.stringify(ownArt(stored)) === JSON.stringify(ownArt(deck))
      );
    } catch {
      return false;
    }
  }
  const hasContent = (deck) =>
    !!(
      deck.cards?.length ||
      deck.deferredEntries?.length ||
      deck.originalEntries?.length
    );
  // What a session deck was built on: `librarySig` is the record it came from
  // ("" when unknown) and `libraryLocal` how the deck itself looked then, kept
  // only when the two differ. Both travel with the session and its history.
  function setBase(deck, sig, local = sig) {
    deck.librarySig = sig;
    if (local !== sig) deck.libraryLocal = local;
    else delete deck.libraryLocal;
    delete deck.libraryKept;
    delete deck.libraryRemoved;
  }
  const unchanged = (deck, signature = deckSignature(deck)) =>
    signature === (deck.libraryLocal ?? deck.librarySig);
  const sameDeck = (a, b) =>
    a.id === b.id || (!!a.libraryId && a.libraryId === b.libraryId);
  // Undoing "clear session": a deck that already came back another way stays
  // as it is now, in its old place.
  function mergeSessions(previous, present) {
    const used = new Set();
    const decks = previous.map((old) => {
      const now = present.find((d) => !used.has(d) && sameDeck(d, old));
      if (!now) return old;
      used.add(now);
      return now;
    });
    return { decks, added: present.filter((d) => !used.has(d)) };
  }
  // Decks of a restored session never share an id or a list of cards.
  function separateDecks(decks, newId = newCatalogKey) {
    const ids = new Set(),
      lists = new Set();
    for (const deck of decks) {
      if (ids.has(deck.id)) deck.id = newId();
      ids.add(deck.id);
      for (const key of ["cards", "deferredEntries", "failedEntries"]) {
        if (!deck[key]) continue;
        if (lists.has(deck[key]))
          deck[key] = deck[key].map((entry) => ({ ...entry }));
        lists.add(deck[key]);
      }
    }
    return decks;
  }
  // What "Open" in the library does when the session may hold that record.
  function openChoice(open, row) {
    if (!open) return "add";
    if (!row || open.librarySig === rowSignature(row)) return "activate";
    return unchanged(open) ? "refresh" : "separate";
  }
  function createLibrary(storage, max = LIBRARY_MAX, newId = newCatalogKey) {
    const trail = Merge.createTrail(storage);
    const record = (deck, key, signature, settings) => ({
      id: key,
      title: libraryName(deck),
      updated: Date.now(),
      sig: signature,
      ...(History.mark(deck.history)
        ? { hist: History.mark(deck.history) }
        : {}),
      base: deckSignature(deck, true),
      deck: libraryDeck({
        ...deck,
        libraryId: key,
        title: libraryName(deck),
      }),
      settings,
    });
    // What the record knows of the deck's past joins what the session knows.
    // The deck's own list is the one that stays.
    function joinHistory(deck, row) {
      const joined = History.merge(row?.deck?.history, deck.history);
      if (joined) deck.history = joined;
    }
    // A PDF changes the history without touching the deck: only that part of
    // the record is written again.
    async function shareHistory(deck) {
      const mark = History.mark(deck.history);
      if (!mark || mark === deck.historyMark) return false;
      let wrote = false;
      await storage.update("decks", deck.libraryId, (row) => {
        if (!row?.deck) return null;
        const own = deck.history;
        joinHistory(deck, row);
        const joined = History.mark(deck.history);
        if (joined === row.hist) return null;
        wrote = true;
        return {
          ...row,
          hist: joined,
          deck: { ...row.deck, history: History.merge(own, row.deck.history) || own },
        };
      });
      deck.historyMark = History.mark(deck.history);
      return wrote;
    }
    // A new record beside whatever is there, under a name of its own.
    async function add(deck, decks, settings, result) {
      const rows = await storage.list("decks");
      if (rows.length >= max) {
        result.full = true;
        return;
      }
      let key = deck.id;
      if (rows.some((r) => r.id === key) || deck.libraryId) key = newId();
      const taken = [...rows, ...decks.filter((d) => d !== deck)];
      // Only a copy of a record that is still there needs telling apart.
      if (deck.libraryId || rows.some((r) => r.id === deck.id)) {
        const title = core.uniqueDeckTitle(libraryName(deck), taken);
        if (title !== deck.title) {
          deck.title = title;
          delete deck.libraryTitle;
          delete deck.sessionTitle;
          result.renamed.push(deck);
        }
      }
      let signature;
      await storage.update("decks", key, () => {
        signature = deckSignature(deck);
        return record(deck, key, signature, settings);
      });
      deck.libraryId = key;
      setBase(deck, signature);
      result.written++;
      result.linked++;
    }
    // The record went on while this deck was changed from an older state of it, as when
    // the account brings a change with the deck open. What does not touch the same card
    // goes into the record, and the deck then follows it.
    async function join(deck, decks, settings, result) {
      const id = deck.libraryId,
        base = await trail.find(id, deck.librarySig),
        row = base && (await storage.get("decks", id));
      if (!row?.deck) return add(deck, decks, settings, result);
      const mine = libraryDeck({ ...deck, title: libraryName(deck) }),
        signature = deckSignature(deck),
        found = rowSignature(row);
      let joined;
      try {
        joined = Merge.merge(base, mine, row.deck);
      } catch (error) {
        console.error("Library:", error);
        return add(deck, decks, settings, result);
      }
      const put = (key, sig, version) =>
        storage.update("decks", key, (now) =>
          now && rowSignature(now) === sig ? recordOf(now, version) : null,
        );
      if (joined.isOne) {
        await trail.stand(id, signature, mine);
        // Changed again meanwhile: the next pass compares it as it is then.
        if (await put(id, found, joined.mine)) setBase(deck, signature);
        result.written++;
        result.joined = true;
        return;
      }
      await add(deck, decks, settings, result);
      if (deck.libraryId === id) return;
      result.joined = true;
      const copy = deck.libraryId,
        sig = deck.librarySig;
      await trail.stand(copy, sig, mine);
      await Merge.addPair(storage, { original: id, copy, name: row.title, at: Date.now() });
      await put(copy, sig, { ...joined.mine, title: deck.title, libraryId: copy });
      await put(id, found, joined.theirs);
    }
    return {
      // Whether the library already holds what this deck is now.
      isCurrent: (deck, rows) =>
        !hasContent(deck) ||
        (!!deck.libraryId &&
          unchanged(deck) &&
          (!rows || rows.some((r) => r.id === deck.libraryId))),
      // The session holds an older state of this record and nothing of its own.
      isStale: (deck, row) =>
        !!row?.sig &&
        !!deck.librarySig &&
        !deck.libraryKept &&
        row.sig !== deck.librarySig &&
        unchanged(deck),
      // Brought back on purpose as it was: it does not follow a record that has
      // moved on since.
      async keepOld(decks) {
        const rows = await storage.list("decks");
        for (const deck of decks) {
          const row = rows.find((r) => r.id === deck.libraryId);
          if (row && row.sig !== deck.librarySig) deck.libraryKept = true;
        }
      },
      // Deleted on another device: the next edit made here brings it back.
      removed: (deck) => (deck.libraryRemoved = true),
      // The record a deck stands on went on under another key and name.
      moved(deck, { to, title, sig, was, isJoined }) {
        const followed = deck.librarySig === was,
          untouched = unchanged(deck);
        deck.libraryId = to;
        if (!followed) return;
        if (libraryName(deck) !== title) {
          deck.title = title;
          delete deck.libraryTitle;
          delete deck.sessionTitle;
        }
        // An edit not yet in the library still counts as one. A record that holds more
        // than this deck is one to follow.
        const base = isJoined ? was : sig;
        setBase(deck, base, untouched ? deckSignature(deck) : base);
      },
      opened(deck, rowSig) {
        setBase(deck, rowSig, deckSignature(deck));
      },
      // Decks that point to a record without saying which state of it they came
      // from, as saved by an older version of the app.
      async baseline(decks) {
        let found = 0;
        for (const deck of decks) {
          if (!deck.libraryId || deck.librarySig !== undefined) continue;
          const row = await storage.get("decks", deck.libraryId);
          const local = deckSignature(deck);
          const same =
            row &&
            (row.sig ? row.sig === local : sameContent(row.deck, deck));
          setBase(deck, same ? rowSignature(row) : "", local);
          found++;
        }
        return found;
      },
      async sync(decks, settings) {
        const result = { written: 0, linked: 0, full: false, renamed: [] };
        for (const deck of [...decks]) {
          if (!hasContent(deck)) continue;
          let signature = deckSignature(deck);
          // Nothing of its own to write, however old the deck may be.
          if (deck.libraryId && unchanged(deck, signature)) {
            if (await shareHistory(deck)) result.written++;
            continue;
          }
          if (!deck.libraryId) {
            const rows = await storage.list("decks");
            const base = deckSignature(deck, true);
            const same =
              deck.ownCopy !== true &&
              rows.find((r) => r.sig === signature || r.base === base);
            if (same) {
              deck.libraryId = same.id;
              setBase(deck, same.sig, signature);
              if (await shareHistory(deck)) result.written++;
              result.linked++;
            } else await add(deck, decks, settings, result);
            continue;
          }
          let verdict;
          // Compared and written in one transaction, so that another tab
          // cannot get in between.
          await storage.update("decks", deck.libraryId, (row) => {
            signature = deckSignature(deck);
            if (!row) verdict = "deleted";
            else if (rowSignature(row) === signature) verdict = "same";
            else if (rowSignature(row) !== deck.librarySig)
              verdict = "diverged";
            else {
              verdict = "write";
              joinHistory(deck, row);
              return record(deck, deck.libraryId, signature, settings);
            }
            return null;
          });
          // A record that is gone was deleted on purpose.
          if (verdict === "deleted" && deck.libraryRemoved) {
            delete deck.libraryId;
            await add(deck, decks, settings, result);
          } else if (verdict === "deleted") {
            setBase(deck, deck.librarySig ?? "", signature);
            deck.libraryKept = true;
          } else if (verdict === "diverged")
            await join(deck, decks, settings, result);
          else {
            setBase(deck, signature);
            if (verdict === "write") {
              result.written++;
              deck.historyMark = History.mark(deck.history);
            }
          }
        }
        return result;
      },
    };
  }
  async function encode(data) {
    core.validatePortable(data);
    const json = JSON.stringify(data);
    if (new TextEncoder().encode(json).length > MAX_BYTES)
      throw Error("File too large");
    const bytes = new Uint8Array(
      await new Response(
        new Blob([json]).stream().pipeThrough(new CompressionStream("gzip")),
      ).arrayBuffer(),
    );
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return btoa(binary)
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  }
  async function decode(encoded) {
    if (
      typeof encoded !== "string" ||
      !encoded.length ||
      encoded.length > MAX_LINK ||
      !/^[a-zA-Z0-9_-]+$/.test(encoded)
    )
      throw Error("Invalid share link");
    const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const reader = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"))
      .getReader();
    let size = 0;
    const chunks = [];
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_BYTES) throw Error("Share link too large");
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    return core.validatePortable(JSON.parse(await new Blob(chunks).text()));
  }
  let connection;
  const metadataStore = (store) => `${store}-metadata`;
  function recordMetadata(store, row) {
    const result = { id: row.id, title: row.title, updated: row.updated };
    if (row.sig) result.sig = row.sig;
    if (row.base) result.base = row.base;
    if (row.hist) result.hist = row.hist;
    if (store === "decks") {
      result.counts = core.copyCounts([
        { isCustom: row.deck?.isCustom, cards: row.deck?.cards },
        { isCustom: row.deck?.isCustom, cards: row.deck?.deferredEntries },
      ]);
      result.count = result.counts.deckCards + result.counts.individualCards;
    }
    return result;
  }
  async function db() {
    if (!connection) connection = openDatabase(2);
    return connection;
  }
  // A browser may already hold this database at a newer version (a newer
  // deploy, or a development build). Asking for an older version fails with
  // VersionError, so open it at whatever version it has: every version keeps
  // the same stores this code uses.
  function openDatabase(version) {
    return new Promise((resolve, reject) => {
        const req =
          version == null
            ? indexedDB.open("proxy-mat")
            : indexedDB.open("proxy-mat", version);
        let blocked = false;
        const notifyBlocked = (value) => {
          blocked = value;
          if (
            typeof globalThis.dispatchEvent === "function" &&
            typeof CustomEvent === "function"
          )
            globalThis.dispatchEvent(
              new CustomEvent("proxystorageblocked", {
                detail: { blocked: value },
              }),
            );
        };
        req.onupgradeneeded = () => {
          for (const name of ["state", "decks", "history"])
            if (!req.result.objectStoreNames.contains(name))
              req.result.createObjectStore(name, { keyPath: "id" });
          for (const name of ["decks", "history"]) {
            if (req.result.objectStoreNames.contains(metadataStore(name)))
              continue;
            const metadata = req.result.createObjectStore(metadataStore(name), {
              keyPath: "id",
            });
            // Migrate only the small index. Existing user payloads are never
            // rewritten, and the upgrade commits atomically with its backfill.
            const cursor = req.transaction.objectStore(name).openCursor();
            cursor.onsuccess = () => {
              const row = cursor.result;
              if (!row) return;
              metadata.put(recordMetadata(name, row.value));
              row.continue();
            };
          }
        };
        req.onsuccess = () => {
          if (blocked) notifyBlocked(false);
          req.result.onversionchange = () => {
            req.result.close();
            connection = null;
          };
          resolve(req.result);
        };
        req.onerror = () => {
          if (blocked) notifyBlocked(false);
          if (version != null && req.error?.name === "VersionError") {
            resolve(openDatabase(null));
            return;
          }
          connection = null;
          reject(req.error);
        };
        // A deployed v1 tab may keep its connection open without responding to
        // versionchange. IndexedDB resumes this same upgrade when that tab
        // closes. Keep restoration pending, so boot cannot enable an empty
        // session that would later overwrite the user's saved current state.
        req.onblocked = () => notifyBlocked(true);
      });
  }
  async function operation(store, mode, fn, additionalStores = []) {
    const conn = await db();
    return new Promise((resolve, reject) => {
      const tx = conn.transaction([store, ...additionalStores], mode);
      let result;
      let req;
      try {
        req = fn(tx.objectStore(store), tx);
      } catch (error) {
        tx.abort();
        reject(error);
        return;
      }
      req.onsuccess = () => {
        result = req.result;
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () =>
        reject(tx.error || Error("Storage transaction aborted"));
    });
  }
  const indexedStore = (store) => store === "decks" || store === "history";
  const put = (store, value) =>
    operation(
      store,
      "readwrite",
      (s, tx) => {
        if (indexedStore(store))
          tx.objectStore(metadataStore(store)).put(
            recordMetadata(store, value),
          );
        return s.put(value);
      },
      indexedStore(store) ? [metadataStore(store)] : [],
    );
  const get = (store, id) => operation(store, "readonly", (s) => s.get(id));
  const all = (store) => operation(store, "readonly", (s) => s.getAll());
  const remove = (store, id) =>
    operation(
      store,
      "readwrite",
      (s, tx) => {
        if (indexedStore(store))
          tx.objectStore(metadataStore(store)).delete(id);
        return s.delete(id);
      },
      indexedStore(store) ? [metadataStore(store)] : [],
    );
  // Reads a record and writes what `decide` returns, in one transaction.
  async function update(store, id, decide) {
    const conn = await db();
    const stores = indexedStore(store) ? [store, metadataStore(store)] : [store];
    return new Promise((resolve, reject) => {
      const tx = conn.transaction(stores, "readwrite");
      let written = null,
        failure;
      const req = tx.objectStore(store).get(id);
      req.onsuccess = () => {
        try {
          written = decide(req.result) || null;
          if (!written) return;
          tx.objectStore(store).put(written);
          if (indexedStore(store))
            tx.objectStore(metadataStore(store)).put(
              recordMetadata(store, written),
            );
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(written);
      tx.onerror = tx.onabort = () =>
        reject(failure || tx.error || Error("Storage transaction aborted"));
    });
  }
  // Removes a record only if it is still the one `test` accepts.
  async function removeIf(store, id, test) {
    const conn = await db();
    return new Promise((resolve, reject) => {
      const tx = conn.transaction([store, metadataStore(store)], "readwrite");
      let removed = false;
      const req = tx.objectStore(store).get(id);
      req.onsuccess = () => {
        if (!req.result || !test(req.result)) return;
        tx.objectStore(store).delete(id);
        tx.objectStore(metadataStore(store)).delete(id);
        removed = true;
      };
      tx.oncomplete = () => resolve(removed);
      tx.onerror = tx.onabort = () =>
        reject(tx.error || Error("Storage transaction aborted"));
    });
  }
  // Reads the records one at a time, for what needs to see all of them.
  async function each(store, look) {
    const conn = await db();
    return new Promise((resolve, reject) => {
      const tx = conn.transaction(store, "readonly"),
        req = tx.objectStore(store).openCursor();
      req.onsuccess = () => {
        if (!req.result) return;
        look(req.result.value);
        req.result.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () =>
        reject(tx.error || Error("Storage transaction aborted"));
    });
  }
  async function list(store) {
    if (!indexedStore(store)) throw Error("No metadata for this store");
    const conn = await db();
    if (conn.objectStoreNames.contains(metadataStore(store)))
      return all(metadataStore(store));
    // Legacy fallback streams one payload at a time and retains only metadata.
    return new Promise((resolve, reject) => {
      const tx = conn.transaction(store, "readonly"),
        rows = [];
      const req = tx.objectStore(store).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        rows.push(recordMetadata(store, cursor.value));
        cursor.continue();
      };
      tx.oncomplete = () => resolve(rows);
      tx.onerror = tx.onabort = () =>
        reject(tx.error || Error("Storage transaction aborted"));
    });
  }
  // Catalogs live in the existing "state" store under a prefixed id. No
  // database upgrade is needed, so an older deploy still opens the same data.
  const CATALOG_PREFIX = "catalog:";
  const catalogRow = (key) => CATALOG_PREFIX + key;
  // Keys of catalogs known to be stored. Filled when the session is restored
  // and kept in step with each committed save.
  let storedCatalogs = null;
  async function knownCatalogs(conn) {
    if (storedCatalogs) return storedCatalogs;
    const keys = await new Promise((resolve, reject) => {
      const req = conn
        .transaction("state", "readonly")
        .objectStore("state")
        .getAllKeys();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return (storedCatalogs ??= new Set(
      keys
        .filter((key) => String(key).startsWith(CATALOG_PREFIX))
        .map((key) => String(key).slice(CATALOG_PREFIX.length)),
    ));
  }
  // Capture a session for the autosave: the state itself stays small, and
  // version catalogs not yet stored travel beside it.
  function captureSession(state) {
    const catalogs = new Map();
    const value = snapshot(state, catalogs);
    const fresh = [...catalogs].filter(
      ([key]) => !storedCatalogs?.has(key),
    );
    return {
      value,
      keys: new Set(catalogs.keys()),
      fresh: fresh.map(([id, prints]) => ({ id, prints: snapshot(prints) })),
    };
  }
  async function saveSession({ value, keys, fresh }) {
    const conn = await db();
    const stored = await knownCatalogs(conn);
    const stale = [...stored].filter((key) => !keys.has(key));
    await new Promise((resolve, reject) => {
      const tx = conn.transaction("state", "readwrite"),
        store = tx.objectStore("state");
      for (const row of fresh)
        if (!stored.has(row.id))
          store.put({ id: catalogRow(row.id), prints: row.prints });
      store.put({ id: "current", value });
      for (const key of stale) store.delete(catalogRow(key));
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || Error("Storage transaction aborted"));
    });
    for (const row of fresh) stored.add(row.id);
    for (const key of stale) stored.delete(key);
  }
  function catalogRefs(value, found = new Set(), seen = new WeakSet()) {
    if (!value || typeof value !== "object" || seen.has(value)) return found;
    seen.add(value);
    if (typeof value.printsRef === "string") found.add(value.printsRef);
    for (const item of Array.isArray(value) ? value : Object.values(value))
      catalogRefs(item, found, seen);
    return found;
  }
  function attachCatalogs(value, catalogs, seen = new WeakSet()) {
    if (!value || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    if (typeof value.printsRef === "string") {
      const prints = catalogs.get(value.printsRef);
      const chosen = value.prints?.[value.printIndex] || value.printsSelected;
      // Find the saved printing in the catalog by id: another version of the
      // app may have edited this card in the meantime.
      let index = -1;
      if (prints && chosen) {
        index =
          prints[value.printsIndex]?.id === chosen.id
            ? value.printsIndex
            : prints.findIndex((p) => p.id === chosen.id);
      }
      if (index >= 0) {
        catalogKeys.set(prints, value.printsRef);
        value.prints = prints;
        value.printIndex = index;
      } else if (chosen) {
        // A missing catalog keeps the chosen printing; the picker refetches.
        value.prints = [chosen];
        value.printIndex = 0;
        value.catalogPartial = true;
      }
      delete value.printsRef;
      delete value.printsIndex;
      delete value.printsSelected;
    }
    for (const item of Array.isArray(value) ? value : Object.values(value))
      attachCatalogs(item, catalogs, seen);
  }
  // Attach stored catalogs to a saved value; cards whose catalog is gone keep
  // their chosen printing and load the rest when the version picker opens.
  async function restoreCatalogs(value) {
    const conn = await db();
    const refs = [...catalogRefs(value)];
    const catalogs = new Map();
    const read = (storeName, keys, rowId) =>
      keys.length
        ? new Promise((resolve, reject) => {
            const store = conn
              .transaction(storeName, "readonly")
              .objectStore(storeName);
            let pending = keys.length;
            for (const key of keys) {
              const req = store.get(rowId(key));
              req.onsuccess = () => {
                if (req.result) catalogs.set(key, req.result.prints);
                if (!--pending) resolve();
              };
              req.onerror = () => reject(req.error);
            }
          })
        : Promise.resolve();
    await read("state", refs, catalogRow);
    // A development build briefly kept catalogs in a store of their own.
    if (conn.objectStoreNames.contains("catalogs"))
      await read(
        "catalogs",
        refs.filter((key) => !catalogs.has(key)),
        (key) => key,
      );
    attachCatalogs(value, catalogs);
    return value;
  }
  async function loadSession() {
    const conn = await db();
    const saved = await get("state", "current");
    await knownCatalogs(conn);
    if (saved?.value) await restoreCatalogs(saved.value);
    return saved;
  }
  return {
    sharePrints,
    snapshot,
    captureSession,
    saveSession,
    loadSession,
    restoreCatalogs,
    attachCatalogs,
    createSaveQueue,
    createLibrary,
    libraryDeck,
    deckSignature,
    recordOf,
    versionId,
    rowSignature,
    sameDeck,
    mergeSessions,
    separateDecks,
    openChoice,
    update,
    LIBRARY_MAX,
    encode,
    decode,
    put,
    get,
    all,
    each,
    list,
    remove,
    removeIf,
    MAX_LINK,
    MAX_BYTES,
  };
});
