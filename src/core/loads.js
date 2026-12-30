/* The decks being loaded and the PDFs being made. Each one is written down in this
 * browser before it starts and stays until its deck is saved on the table, or its file
 * is downloaded, so leaving the page does not end it: the next one goes on from there.
 * Whoever works on one holds a lock with its name, which the browser frees when that
 * tab dies. Two tabs never work on the same one.
 *
 *   { id, at, kind: "deck" | "pdf", ask, options, title, art, n, done, state, error }
 *   state: going, ready (all of it is here), failed, saved
 *
 * What is big (a deck file, the sheets of a PDF) waits in IndexedDB (keep, file). */
window.Loads = (() => {
  "use strict";
  const KEY = "proxy-mat-load:",
    DONE = "proxy-mat-load-done:",
    BASE = "proxy-mat-loads",
    ANSWERS = "proxy-mat-answers",
    DAY = 864e5,
    LIFE = { deck: 7 * DAY, pdf: DAY },
    loads = new Map(),
    watchers = new Set(),
    held = new Map(),
    elsewhere = new Set(); // asked for in another tab, while this page was open
  let last = 0;

  const parse = (text) => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  };
  // Without storage (private mode, no room) a load lasts while its page does.
  function write(key, value) {
    try {
      if (value == null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {}
  }
  function readAll() {
    loads.clear();
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(KEY)) continue;
        const load = parse(localStorage.getItem(key));
        if (!load || !(Date.now() - load.at < LIFE[load.kind])) {
          write(key, null);
          write(DONE + key.slice(KEY.length), null);
        } else
          loads.set(load.id, {
            ...load,
            done: Number(localStorage.getItem(DONE + load.id)) || 0,
          });
      }
    } catch {}
  }
  const list = () => [...loads.values()].sort((a, b) => a.at - b.at);
  const tell = (load, before) => watchers.forEach((watch) => watch(load, before));
  function store({ done, ...load }) {
    write(KEY + load.id, JSON.stringify(load));
  }

  // What it is called until its own name is known.
  function nameOf({ type, fileName = "", number } = {}) {
    if (type === "precon")
      return fileName.replace(/_[^_]*$/, "").replace(/([a-z0-9])(?=[A-Z])/g, "$1 ");
    return number ? "Archidekt" : "";
  }
  function add(load) {
    // Asked again, one that failed starts over in its own place.
    const same = JSON.stringify(load.ask || null);
    for (const old of list())
      if (load.ask && old.state === "failed" && JSON.stringify(old.ask) === same) end(old.id);
    last = Math.max(Date.now(), last + 1);
    const made = { id: crypto.randomUUID(), at: last, state: "going", done: 0, ...load };
    made.title ||= nameOf(load.ask);
    loads.set(made.id, made);
    store(made);
    tell(made, null);
    return made;
  }
  function change(id, news) {
    const before = loads.get(id);
    if (!before) return null;
    const load = { ...before, ...news };
    loads.set(id, load);
    store(load);
    tell(load, before);
    return load;
  }
  // Asked for to be played, and not for the table (play-decks.js). Its name is made from
  // what was asked: the same precon or list is the same game, now and next week.
  function nameToPlay(ask) {
    let a = 0x811c9dc5,
      b = 0x9747b28c;
    for (const c of JSON.stringify([ask.type, ask.fileName, ask.number, ask.url, ask.text].map((part) => part || ""))) {
      a = Math.imul(a ^ c.codePointAt(), 0x01000193);
      b = Math.imul(b ^ c.codePointAt(), 0x5bd1e995);
      b ^= b >>> 15;
    }
    return "play-" + [a, b].map((n) => (n >>> 0).toString(36)).join("");
  }
  function toPlay(ask, mode, news = {}) {
    const id = nameToPlay(ask),
      play = mode || true; // with nothing said of who to play against
    if (loads.has(id)) return change(id, { state: "going", error: null, ...news, play });
    return add({ id, kind: "deck", ask, ...news, play });
  }
  // Where it is played. On the page of the table, the game with this deck.
  const addressOf = ({ id, play }) => `#play${typeof play === "string" ? "=" + play : ""}&deck=${id}`;
  // A game has the whole deck, whatever is left out of the paper.
  const forGame = (options) => ({ ...options, name: "", lands: "all", tokens: false, sideboard: true, maybeboard: false });

  // How far one has come, from 0 to 1. It never goes back.
  const unsaved = new Set();
  let saving = 0;
  function saveSteps() {
    clearTimeout(saving);
    saving = 0;
    for (const id of unsaved) if (loads.has(id)) write(DONE + id, loads.get(id).done);
    unsaved.clear();
  }
  function step(id, done) {
    const before = loads.get(id);
    if (!before || !(done > before.done)) return;
    const load = { ...before, done: Math.min(1, done) };
    loads.set(id, load);
    unsaved.add(id);
    saving ||= setTimeout(saveSteps, 300);
    tell(load, before);
  }
  // Its deck is on the table ("landed"), or nobody wants it any more.
  function end(id, state = "gone") {
    const before = loads.get(id);
    if (!before) return;
    loads.delete(id);
    // The other tabs see how it ended before it goes.
    write(KEY + id, JSON.stringify({ ...before, ask: undefined, state }));
    write(KEY + id, null);
    write(DONE + id, null);
    drop(id);
    if (!loads.size) globalThis.caches?.delete(ANSWERS).catch(() => {});
    tell(null, { ...before, state });
  }

  /* ---- Who works on it ---- */

  // Runs `work` as the only one on this load. False when it is taken, or gone. With
  // `isTied`, what the work left half done lives in the page: coming back to it with
  // the button of the browser opens the page again.
  const asking = new Set(); // whose lock was asked for a moment ago
  let isBroken = false;
  async function hold(id, work, { isTied = false } = {}) {
    if (held.has(id) || asking.has(id)) return false;
    asking.add(id);
    const run = async (lock) => {
      asking.delete(id);
      if (!lock || !loads.has(id)) return false;
      let leave;
      const left = new Promise((resolve) => (leave = resolve));
      held.set(id, { leave, isTied });
      try {
        await Promise.race([work(loads.get(id)), left]);
      } finally {
        held.delete(id);
        setTimeout(() => document.dispatchEvent(new CustomEvent("loadfree")));
      }
      return true;
    };
    if (!navigator.locks) return run(true);
    return navigator.locks.request(KEY + id, { ifAvailable: true }, run);
  }
  // Calls back once the tab that has it lets it go.
  const waits = new Map();
  function whenFree(id, then) {
    if (!navigator.locks || waits.has(id)) return;
    const stop = new AbortController();
    waits.set(id, stop);
    tell(loads.get(id) || null, loads.get(id) || null);
    navigator.locks
      .request(KEY + id, { signal: stop.signal }, () => {})
      // What that tab wrote last takes a moment to be seen here.
      .then(() => setTimeout(then, 150))
      .catch(() => {})
      .finally(() => waits.delete(id));
  }
  const waitNoMore = () => waits.forEach((stop) => stop.abort());

  addEventListener("pagehide", () => {
    saveSteps();
    waitNoMore();
    for (const { leave, isTied } of held.values()) {
      isBroken ||= isTied;
      leave();
    }
  });
  addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    if (isBroken) return location.reload();
    readAll();
    tell(null, null);
  });
  addEventListener("storage", ({ key, newValue }) => {
    if (key === null) {
      readAll();
      tell(null, null);
    } else if (key.startsWith(KEY)) {
      const load = parse(newValue),
        id = key.slice(KEY.length),
        before = loads.get(id);
      if (load && !["landed", "gone"].includes(load.state)) {
        const next = { ...load, done: before?.done || 0 };
        if (!before) elsewhere.add(id);
        loads.set(id, next);
        tell(next, before || null);
      } else if (loads.delete(id)) tell(null, { ...before, state: load?.state || "gone" });
    } else if (key.startsWith(DONE)) {
      const id = key.slice(DONE.length),
        before = loads.get(id);
      if (!before || !(Number(newValue) > before.done)) return;
      loads.set(id, { ...before, done: Number(newValue) });
      tell(loads.get(id), before);
    }
  });

  /* ---- What does not fit in a line ---- */

  const base = () =>
    new Promise((resolve, reject) => {
      const open = indexedDB.open(BASE, 1);
      open.onupgradeneeded = () => open.result.createObjectStore("files");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
  async function inBase(mode, act) {
    const db = await base();
    try {
      return await new Promise((resolve, reject) => {
        const turn = db.transaction("files", mode),
          asked = act(turn.objectStore("files"));
        turn.oncomplete = () => resolve(asked.result);
        turn.onerror = turn.onabort = () => reject(turn.error);
      });
    } finally {
      db.close();
    }
  }
  const keep = (id, value) => inBase("readwrite", (files) => files.put(value, id));
  const file = (id) => inBase("readonly", (files) => files.get(id));
  function drop(id) {
    if (globalThis.indexedDB) inBase("readwrite", (files) => files.delete(id)).catch(() => {});
  }

  readAll();
  last = Math.max(0, ...[...loads.values()].map((load) => load.at));
  return {
    ANSWERS,
    add,
    change,
    step,
    end,
    toPlay,
    addressOf,
    forGame,
    list,
    get: (id) => loads.get(id),
    // The decks on their way to the table, without those in `here`, which already count.
    waiting: (here = []) =>
      list()
        .filter((l) => l.kind === "deck" && !l.play && l.state !== "failed" && !here.includes(l.id))
        .reduce((n, l) => n + (l.n || 1), 0),
    // Asked for in another tab or window, it goes to the table the person is using.
    isForHere: (id) => !elsewhere.has(id) || document.hasFocus(),
    hold,
    isHeld: (id) => held.has(id) || asking.has(id),
    whenFree,
    isElsewhere: (id) => waits.has(id),
    waitNoMore,
    // The ones that failed in front of the person, on this very page.
    told: new Set(),
    watch(then) {
      watchers.add(then);
      return () => watchers.delete(then);
    },
    keep,
    file,
  };
})();
