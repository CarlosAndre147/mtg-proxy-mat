/* A server with its accounts, and devices that sign in to it. */
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { gzipSync } = require("node:zlib");
const { createApp } = require("../../server/app.cjs");
const { createAccountSync } = require("../../src/account/account-sync.js");
const Storage = require("../../src/core/persistence.js");

let sqlite = true;
try {
  require("node:sqlite");
} catch {
  sqlite = false;
}
const options = { skip: !sqlite && "node:sqlite is not available" };
const ORIGIN = "https://site.test";

// A Google that answers any code "name" with that person's identity.
function google(change = (claims) => claims) {
  const calls = [];
  const nonces = new Map();
  return {
    calls,
    nonces,
    fetch: async (url, { body }) => {
      const sent = Object.fromEntries(new URLSearchParams(body));
      calls.push({ url, sent });
      const claims = change({
        iss: "https://accounts.google.com",
        aud: "client",
        exp: Date.now() / 1000 + 3600,
        sub: "g-" + sent.code,
        given_name: sent.code,
        email: `${sent.code.toLowerCase()}@example.com`,
        email_verified: true,
        nonce: nonces.get(sent.code),
      });
      const part = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
      return Response.json({ id_token: `${part({})}.${part(claims)}.x` });
    },
  };
}

async function start(t, extra = {}, fake = google()) {
  const dataDir =
    extra.dataDir || fs.mkdtempSync(path.join(os.tmpdir(), "proxy-account-"));
  const app = createApp({
    root: dataDir,
    dataDir,
    fetch: fake.fetch,
    account: {
      origin: ORIGIN,
      clientId: "client",
      clientSecret: "secret",
      ...extra.account,
    },
  });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  let closed = false;
  const close = async () => {
    if (!closed) ((closed = true), await app.close());
  };
  t.after(close);
  const jar = () => {
    const cookies = new Map();
    const call = async (target, init = {}) => {
      const response = await fetch(base + target, {
        redirect: "manual",
        ...init,
        headers: {
          cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; "),
          ...init.headers,
        },
      });
      for (const line of response.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
        if (/Max-Age=0\b/.test(line)) cookies.delete(name);
        else cookies.set(name, value);
      }
      return response;
    };
    const login = async (who, { state } = {}) => {
      const to = new URL(
        (await call("/api/account/sign-in")).headers.get("location"),
      );
      fake.nonces.set(who, to.searchParams.get("nonce"));
      return call(
        `/api/account/callback?code=${who}&state=${state ?? to.searchParams.get("state")}`,
      );
    };
    return { call, cookies, login };
  };
  return { app, base, jar, fake, dataDir, close };
}

const card = (name, qty = 1) => ({
  name,
  qty,
  section: "mainboard",
  lang: "en",
  prints: [{ id: name, set: "tst", collector_number: "1", lang: "en" }],
  printIndex: 0,
});
function record(id, title, qty = 1) {
  const deck = {
    id,
    title,
    libraryId: id,
    selected: true,
    cards: [card("A", qty)],
    deferredEntries: [],
    failedEntries: [],
    originalEntries: [],
  };
  return {
    id,
    title,
    updated: 1,
    sig: Storage.deckSignature(deck),
    base: Storage.deckSignature(deck, true),
    deck,
    settings: {},
  };
}

// The storage of a browser.
function memory() {
  const stores = { decks: new Map(), state: new Map(), history: new Map() };
  const clone = (v) => (v === undefined ? v : structuredClone(v));
  return {
    ...Storage,
    stores,
    put: async (s, row) => void stores[s].set(row.id, clone(row)),
    get: async (s, id) => clone(stores[s].get(id)),
    list: async (s) =>
      [...stores[s].values()].map(({ id, title, sig, base, hist }) => ({
        id,
        title,
        sig,
        base,
        hist,
      })),
    remove: async (s, id) => void stores[s].delete(id),
    removeIf: async (s, id, ok) =>
      stores[s].has(id) && ok(clone(stores[s].get(id)))
        ? stores[s].delete(id)
        : false,
    update: async (s, id, decide) => {
      const next = decide(clone(stores[s].get(id)));
      if (next) stores[s].set(id, clone(next));
      return next || null;
    },
  };
}
let serial = 0;
async function device(server, who) {
  const browser = server.jar();
  await browser.login(who);
  // "out" reaches nobody; with "lost" the server does it and the answer never comes.
  const net = { is: "", asked: [] };
  const ask = async (target, init) => {
    if (net.is === "out") throw TypeError("Failed to fetch");
    net.asked.push((init?.method || "GET") + " " + target.replace(/\?.*/, ""));
    const response = await browser.call("/api/account" + target, init);
    if (net.is === "lost" && init?.method) throw TypeError("Failed to fetch");
    if (!response.ok) {
      const error = Error("HTTP " + response.status);
      error.status = response.status;
      throw error;
    }
    return response;
  };
  const account = (await (await ask("")).json()).account.id;
  const storage = memory(),
    moves = [],
    splits = [];
  const api = {
    changes: async (since) => (await ask("/decks?since=" + since)).json(),
    read: async (id) => {
      const r = await ask("/decks/" + id);
      return { rev: Number(r.headers.get("x-rev")), record: await r.json() };
    },
    write: async (id, base, value) =>
      (
        await ask(`/decks/${id}?base=${base}`, {
          method: "PUT",
          body: gzipSync(JSON.stringify(value)),
        })
      ).json(),
    remove: async (id, base) =>
      (await ask(`/decks/${id}?base=${base}`, { method: "DELETE" })).json(),
  };
  const engine = createAccountSync({
    storage,
    api,
    newId: () => "new-" + ++serial,
    onMoved: (m) => moves.push(m),
    onSplit: (deck) => splits.push(deck),
  });
  return {
    ...browser,
    ask,
    net,
    api,
    account,
    storage,
    engine,
    moves,
    splits,
    sync: () => engine.sync(account),
    save: (row) => storage.put("decks", row),
    // Changes a saved deck, as the table does once the edit reaches the library.
    edit: (id, change) =>
      storage.update("decks", id, (row) => {
        change(row.deck);
        row.title = row.deck.title;
        return {
          ...row,
          sig: Storage.deckSignature(row.deck),
          base: Storage.deckSignature(row.deck, true),
        };
      }),
    drop: (id) => storage.remove("decks", id),
    // Every deck as "title: 1 A, 2 B", which is what a person sees of it.
    lists: () =>
      [...storage.stores.decks.values()]
        .map(({ deck }) => deck.title + ": " + deck.cards.map((c) => c.qty + " " + c.name).join(", "))
        .sort(),
    decks: () =>
      [...storage.stores.decks.values()]
        .map((r) => [r.title, r.deck.cards[0].qty])
        .sort((a, b) => (a[0] < b[0] ? -1 : 1)),
  };
}

module.exports = { ORIGIN, options, google, start, card, record, memory, device };
