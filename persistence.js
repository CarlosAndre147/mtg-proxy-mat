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
  function snapshot(value) {
    return JSON.parse(
      JSON.stringify(value, (key, v) => (key.startsWith("_") ? undefined : v)),
    );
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
  async function db() {
    if (!connection)
      connection = new Promise((resolve, reject) => {
        const req = indexedDB.open("proxy-table", 1);
        req.onupgradeneeded = () => {
          for (const name of ["state", "decks", "history"])
            req.result.createObjectStore(name, { keyPath: "id" });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          connection = null;
          reject(req.error);
        };
        req.onblocked = () => {
          connection = null;
          reject(Error("Browser storage is blocked"));
        };
      });
    return connection;
  }
  async function operation(store, mode, fn) {
    const conn = await db();
    return new Promise((resolve, reject) => {
      const tx = conn.transaction(store, mode);
      let result;
      const req = fn(tx.objectStore(store));
      req.onsuccess = () => {
        result = req.result;
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () =>
        reject(tx.error || Error("Storage transaction aborted"));
    });
  }
  const put = (store, value) =>
    operation(store, "readwrite", (s) => s.put(value));
  const get = (store, id) => operation(store, "readonly", (s) => s.get(id));
  const all = (store) => operation(store, "readonly", (s) => s.getAll());
  const remove = (store, id) =>
    operation(store, "readwrite", (s) => s.delete(id));
  return {
    snapshot,
    encode,
    decode,
    put,
    get,
    all,
    remove,
    MAX_LINK,
    MAX_BYTES,
  };
});
