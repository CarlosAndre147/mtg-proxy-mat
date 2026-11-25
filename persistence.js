(function (root, factory) {
  const api = factory(
    typeof module === "object" && module.exports
      ? require("./core.js")
      : root.ProxyCore,
  );
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ProxyStorage = api;
})(globalThis, function (core) {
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
  function snapshot(value) {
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
        for (const key of Object.keys(input)) {
          if (key.startsWith("_")) continue;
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
    if (!connection)
      connection = new Promise((resolve, reject) => {
        const req = indexedDB.open("proxy-table", 2);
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
          connection = null;
          reject(req.error);
        };
        // A deployed v1 tab may keep its connection open without responding to
        // versionchange. IndexedDB resumes this same upgrade when that tab
        // closes. Keep restoration pending, so boot cannot enable an empty
        // session that would later overwrite the user's saved current state.
        req.onblocked = () => notifyBlocked(true);
      });
    return connection;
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
  return {
    sharePrints,
    snapshot,
    createSaveQueue,
    encode,
    decode,
    put,
    get,
    all,
    list,
    remove,
    MAX_LINK,
    MAX_BYTES,
  };
});
