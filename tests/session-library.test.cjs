// session-ui.js running for real over a fake page and a storage in memory.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ProxyCore = require("../src/core/core.js");
const Storage = require("../src/core/persistence.js");
const { createUndo } = require("../src/core/undo.js");

const source = ["core/loads", "app/answers", "ui/session-ui"]
  .map((name) => fs.readFileSync(require.resolve(`../src/${name}.js`), "utf8"))
  .join("\n;\n");

class El {
  constructor(tag = "div", text = "") {
    Object.assign(this, {
      tag,
      textContent: text ?? "",
      children: [],
      listeners: {},
      dataset: {},
      style: {},
      options: [],
      value: "",
      hidden: false,
      classList: {
        add() {},
        remove() {},
        toggle() {},
        contains: () => false,
      },
    });
  }
  get parentElement() {
    return (this.parent ||= new El());
  }
  addEventListener(type, handler) {
    (this.listeners[type] ||= []).push(handler);
  }
  append(...nodes) {
    this.children.push(...nodes.filter((n) => n instanceof El));
  }
  prepend(...nodes) {
    this.children.unshift(...nodes.filter((n) => n instanceof El));
  }
  replaceChildren(...nodes) {
    this.children = nodes.filter((n) => n instanceof El);
  }
  querySelectorAll() {
    return [];
  }
  querySelector() {
    return null;
  }
  matches() {
    return false;
  }
  click() {
    for (const handler of this.listeners.click || []) handler({ target: this });
  }
  add() {}
  remove() {}
  setAttribute() {}
  hidePopover() {}
  showModal() {}
  close() {}
  focus() {}
  scrollIntoView() {}
}

const print = (id) => ({
  id,
  set: "tst",
  collector_number: "1",
  lang: "en",
});
const card = (name) => ({
  name,
  qty: 1,
  section: "mainboard",
  lang: "en",
  english: { name, type_line: "Creature" },
  prints: [print(name)],
  printIndex: 0,
  faces: ["face"],
});
const deck = (id, title, names = ["A"]) => ({
  id,
  title,
  selected: true,
  lang: "en",
  cards: names.map(card),
  deferredEntries: [],
  failedEntries: [],
  originalEntries: [],
  printOptions: {
    lands: "all",
    tokens: false,
    sideboard: false,
    maybeboard: false,
  },
  loadedSections: { sideboard: true, maybeboard: true, tokens: true },
});

function database() {
  const stores = {
    decks: new Map(),
    history: new Map(),
    state: new Map(),
  };
  const fail = new Set();
  const clone = (v) => (v === undefined ? v : structuredClone(v));
  const put = async (store, row) => {
    if (fail.has(store)) throw new DOMException("full", "QuotaExceededError");
    stores[store].set(row.id, clone(row));
  };
  return {
    stores,
    fail,
    api: {
      ...Storage,
      put,
      get: async (store, id) => clone(stores[store].get(id)),
      update: async (store, id, decide) => {
        const next = decide(clone(stores[store].get(id)));
        if (next) await put(store, next);
        return next || null;
      },
      list: async (store) =>
        [...stores[store].values()].map((r) => ({
          id: r.id,
          title: r.title,
          updated: r.updated,
          sig: r.sig,
          base: r.base,
          hist: r.hist,
        })),
      remove: async (store, id) => stores[store].delete(id),
      removeIf: async (store, id, test) =>
        stores[store].has(id) && test(clone(stores[store].get(id)))
          ? stores[store].delete(id)
          : false,
      restoreCatalogs: async (value) => value,
      loadSession: async () => clone(stores.state.get("current")),
      saveSession: async ({ value }) =>
        put("state", { id: "current", value }),
    },
  };
}

async function open(db, hash = "") {
  const nodes = {},
    timers = new Set();
  const $ = (id) => (nodes[id] ||= new El());
  const context = {
    console: { error: (...a) => process.env.TRACE && console.log(...a), log() {} },
    ProxyCore,
    ProxyStorage: db.api,
    DeckHistory: require("../src/core/deck-history.js"),
    DeckLeaders: require("../src/core/deck-leaders.js"),
    DeckFace: require("../src/core/deck-face.js"),
    ...require("./helpers/no-pictures.cjs"),
    CustomEvent: class {},
    $,
    t: (key) => key,
    plural: (key) => key,
    uiLang: "en",
    uiLangEntry: () => ({ tag: "en" }),
    cards: [],
    failedEntries: [],
    deckTitle: "",
    currentLang: "en",
    emptyDeck: false,
    cardLangPinned: false,
    deckCache: null,
    statuses: [],
    setStatus: (text, frac, isError = false) => {
      context.statuses.push(text);
      context.wentWrong = isError;
    },
    hideStatus() {},
    endStatus: () => context.wentWrong || context.statuses.push(null),
    renderGrid() {},
    clearCardGrid() {},
    updateImportButton() {},
    uprightAftermath() {},
    ImportUI: {
      value: () => "",
      detectImport: () => ({ kind: "empty" }),
      setField() {},
      applyPreferences() {},
      refresh() {},
    },
    Undo: createUndo({ show() {}, hide() {} }, { setTimeout() {}, clearTimeout() {} }),
    Option: class {},
    crypto,
    structuredClone,
    queueMicrotask,
    URL,
    URLSearchParams,
    AbortSignal,
    TextEncoder,
    DOMException,
    setTimeout: (fn) => {
      const timer = { fn };
      timers.add(timer);
      return timer;
    },
    clearTimeout: (timer) => timers.delete(timer),
    location: {
      hash,
      href: "http://site/",
      pathname: "/",
      search: "",
    },
    history: { replaceState: (...a) => context.addresses.push(a[2]) },
    addresses: [],
    navigator: {},
    listeners: {},
    pageListeners: {},
    addEventListener(type, handler) {
      (context.listeners[type] ||= []).push(handler);
    },
    document: {
      createElement: (tag) => new El(tag),
      addEventListener(type, handler) {
        (context.pageListeners[type] ||= []).push(handler);
      },
      dispatchEvent() {},
      querySelectorAll: () => [],
      querySelector: () => null,
      body: new El(),
      documentElement: Object.assign(new El("html"), { dataset: { view: "table" } }),
    },
  };
  context.window = context;
  context.Screens = { pane: () => null };
  vm.createContext(context);
  vm.runInContext(source, context);
  const settle = async () => {
    for (let i = 0; i < 20; i++) {
      await new Promise(setImmediate);
      const due = [...timers];
      timers.clear();
      for (const timer of due) timer.fn();
    }
  };
  await settle();
  const ui = context.SessionUI;
  return {
    ui,
    $,
    context,
    settle,
    // The first button of the first row of a library list.
    openFirst: async (list) => {
      $(list)
        .children[0].children.find((n) => n.tag === "button")
        .click();
      await settle();
    },
    leave: async () => {
      for (const handler of context.listeners.pagehide) handler({});
      await settle();
    },
    undo: async () => {
      await context.Undo.run();
      await settle();
    },
    edit: async (index, qty) => {
      ui.decks()[index].cards[0].qty = qty;
      ui.changed();
      await settle();
    },
  };
}

async function sessionWith(...decks) {
  const db = database();
  db.stores.state.set("current", {
    id: "current",
    value: { version: 1, decks, activeId: decks[0].id },
  });
  return { db, page: await open(db) };
}
const saved = (db) =>
  [...db.stores.decks.values()].map((r) => [r.title, r.deck.cards[0].qty]);

test("opening the page on an old copy of the session leaves the library alone", async () => {
  const { db, page } = await sessionWith(deck("d1", "Alfa"));
  const old = structuredClone(db.stores.state.get("current"));
  await page.edit(0, 4);
  assert.deepEqual(saved(db), [["Alfa", 4]]);
  db.stores.state.set("current", old);
  const again = await open(db);
  await again.settle();
  assert.deepEqual(saved(db), [["Alfa", 4]]);
});

test("Open replaces an untouched old copy with what the library holds", async () => {
  const { db, page } = await sessionWith(deck("d1", "Alfa"));
  const old = structuredClone(db.stores.state.get("current"));
  await page.edit(0, 4);
  db.stores.state.set("current", old);
  const again = await open(db);
  await again.openFirst("saved-decks");
  assert.equal(again.ui.decks().length, 1);
  assert.equal(again.ui.decks()[0].cards[0].qty, 4);
});

test("undoing a removal does not double a deck reopened from the library", async () => {
  const { page } = await sessionWith(deck("d1", "Alfa"));
  await page.ui.removeDeck(page.ui.decks()[0]);
  await page.settle();
  await page.openFirst("saved-decks");
  await page.undo();
  assert.equal(page.ui.decks().length, 1);
});

test("undoing a removal does not double a deck brought back by a recent session", async () => {
  const { page } = await sessionWith(
    deck("d1", "Alfa"),
    deck("d2", "Beta"),
  );
  await page.ui.removeDeck(page.ui.decks()[0]);
  await page.settle();
  await page.openFirst("recent-sessions");
  await page.undo();
  assert.deepEqual(
    Array.from(page.ui.decks(), (d) => d.id),
    ["d1", "d2"],
  );
});

test("clear, open a recent session and undo leaves one of each deck", async () => {
  const { page } = await sessionWith(deck("d1", "Alfa"));
  page.$("reset-session").click();
  await page.settle();
  await page.openFirst("recent-sessions");
  await page.undo();
  assert.equal(page.ui.decks().length, 1);
});

test("a deck nothing else would keep is not removed, and nothing says saved", async () => {
  const { db, page } = await sessionWith(deck("d1", "Alfa"));
  db.fail.add("decks");
  db.fail.add("history");
  await page.edit(0, 4);
  assert.notEqual(page.$("save-state").textContent, "session.saved");
  await page.ui.removeDeck(page.ui.decks()[0]);
  await page.settle();
  assert.equal(page.ui.decks().length, 1);
  assert.equal(page.context.statuses.at(-1), "imp.keptDeckNoCopy");
  page.$("reset-session").click();
  await page.settle();
  assert.equal(page.ui.decks().length, 1);
  assert.equal(page.context.statuses.at(-1), "imp.keptSessionNoCopy");
});

test("a full library keeps the deck it could not take in the session", async () => {
  const db = database();
  for (let i = 0; i < Storage.LIBRARY_MAX; i++)
    db.stores.decks.set("r" + i, { id: "r" + i, title: "R" + i, sig: "s" });
  db.stores.state.set("current", {
    id: "current",
    value: { version: 1, decks: [deck("d1", "Alfa")], activeId: "d1" },
  });
  const page = await open(db);
  await page.ui.removeDeck(page.ui.decks()[0]);
  await page.settle();
  assert.equal(page.ui.decks().length, 1);
  assert.equal(page.context.statuses.at(-1), "imp.keptDeckFull");
});

test("leaving an idle tab does not undo what another tab did", async () => {
  const { db, page: idle } = await sessionWith(deck("d1", "Alfa"));
  await idle.leave();
  const working = await open(db);
  await working.edit(0, 5);
  await working.leave();
  await idle.leave();
  const { decks } = db.stores.state.get("current").value;
  assert.equal(decks[0].cards[0].qty, 5);
  for (let qty = 6; qty < 9; qty++) {
    const again = await open(db);
    await again.edit(0, qty);
    await again.leave();
    await idle.leave();
  }
  assert.deepEqual(saved(db), [["Alfa", 8]]);
});

test("a deck whose record was deleted is not removed without another copy", async () => {
  const { db, page } = await sessionWith(deck("d1", "Alfa"));
  assert.equal(db.stores.decks.size, 1);
  db.stores.decks.clear();
  await page.edit(0, 4);
  db.fail.add("history");
  await page.ui.removeDeck(page.ui.decks()[0]);
  await page.settle();
  assert.equal(page.ui.decks().length, 1);
});

// What another device did reaches the library through account-sync.js.
const { createAccountSync } = require("../src/account/account-sync.js");
function fromOutside(db, id, change) {
  const row = structuredClone(db.stores.decks.get(id));
  change(row);
  row.sig = Storage.deckSignature(row.deck);
  return row;
}

test("a deck open here follows what another device did to it", async () => {
  const { db, page } = await sessionWith(deck("d1", "Alfa"), deck("d2", "Beta"));
  const row = fromOutside(db, "d1", (r) => {
    r.deck.cards[0].qty = 7;
    r.title = r.deck.title = "Alfa nova";
  });
  db.stores.decks.set("d1", row);
  await page.ui.followLibrary();
  await page.settle();
  assert.deepEqual(
    Array.from(page.ui.decks(), (d) => [d.id, d.title, d.cards[0].qty]),
    [
      ["d1", "Alfa nova", 7],
      ["d2", "Beta", 1],
    ],
  );
  assert.equal(page.ui.activeDeck().id, "d1");
  assert.deepEqual(saved(db), [
    ["Alfa nova", 7],
    ["Beta", 1],
  ]);
});

test("a deck being edited here does not follow; both versions stay", async () => {
  const { db, page } = await sessionWith(deck("d1", "Alfa"));
  db.stores.decks.set(
    "d1",
    fromOutside(db, "d1", (r) => (r.deck.cards[0].qty = 7)),
  );
  page.ui.decks()[0].cards[0].qty = 3;
  await page.ui.followLibrary();
  page.ui.changed();
  await page.settle();
  assert.deepEqual(saved(db), [
    ["Alfa", 7],
    ["Alfa (1)", 3],
  ]);
});

test("changed on both sides: the open deck goes on as the copy", async () => {
  for (const pending of [false, true]) {
    const { db, page } = await sessionWith(deck("d1", "Alfa"));
    const remote = fromOutside(db, "d1", (r) => (r.deck.cards[0].qty = 7));
    await page.edit(0, 3);
    const engine = createAccountSync({
      storage: db.api,
      newId: () => "copia",
      onMoved: (move) => page.ui.deckMoved(move),
      api: {
        changes: async () => ({
          rev: 5,
          decks: [{ id: "d1", rev: 5, sig: remote.sig }],
        }),
        read: async () => ({ rev: 5, record: structuredClone(remote) }),
        write: async () => ({ rev: 6 }),
        remove: async () => ({ rev: 6 }),
      },
    });
    // An edit the library has not seen yet when the copy is made.
    if (pending) page.ui.decks()[0].cards[0].qty = 4;
    await engine.sync("ana");
    await page.settle();
    assert.equal(page.ui.decks()[0].title, "Alfa (1)");
    page.ui.changed();
    await page.settle();
    assert.deepEqual(saved(db), [
      ["Alfa", 7],
      ["Alfa (1)", pending ? 4 : 3],
    ]);
  }
});

test("an older version brought back from a recent session stays as it was", async () => {
  const { db, page } = await sessionWith(deck("d1", "Alfa"));
  const old = structuredClone(db.stores.state.get("current").value);
  await page.edit(0, 7);
  db.stores.history.clear();
  db.stores.history.set("h", { id: "h", title: "Alfa", updated: 1, value: old });
  await page.ui.followLibrary();
  await page.settle();
  const again = await open(db);
  await again.openFirst("recent-sessions");
  assert.equal(again.ui.decks()[0].cards[0].qty, 1);
  await again.ui.followLibrary();
  await again.settle();
  assert.equal(again.ui.decks()[0].cards[0].qty, 1);
  await again.edit(0, 2);
  assert.deepEqual(saved(db), [
    ["Alfa", 7],
    ["Alfa (1)", 2],
  ]);
});

test("editing a deck another device deleted brings it back", async () => {
  const { db, page } = await sessionWith(deck("d1", "Alfa"));
  db.stores.decks.clear();
  page.ui.deckRemoved("d1");
  await page.settle();
  assert.deepEqual(saved(db), []);
  await page.edit(0, 4);
  assert.deepEqual(saved(db), [["Alfa", 4]]);
});

test("undoing a deletion does not cover what another device did since", async () => {
  const { db, page } = await sessionWith(deck("d1", "Alfa"));
  const newer = fromOutside(db, "d1", (r) => (r.deck.cards[0].qty = 7));
  page
    .$("saved-decks")
    .children[0].children.at(-1)
    .children.at(-1)
    .click();
  await page.settle();
  assert.equal(db.stores.decks.size, 0);
  db.stores.decks.set("d1", newer);
  await page.undo();
  assert.deepEqual(saved(db), [["Alfa", 7]]);
});

// The source of a deck and the loader, answering from memory.
function sourceOf(page, list) {
  const c = page.context;
  c.fetchDecklist = async (link) => {
    c.asked = link;
    if (list.error) throw list.error;
    return { title: "x", entries: list.entries };
  };
  c.collectTokenEntries = async () => [];
  c.loadEntries = async (entries, lang, sort, target) => {
    c.loads = [...(c.loads || []), entries.map((e) => e.name)];
    if (list.offline) throw Error("offline");
    for (const e of entries) {
      const made = card(e.name);
      made.qty = e.qty;
      made.section = e.section;
      if (e.print?.id) made.prints = [print(e.print.id)];
      target.push(made);
    }
    return [];
  };
}
const line = (name, qty = 1) => ({ name, qty, section: "mainboard" });
const inDeck = (page) =>
  Array.from(page.ui.decks()[0].cards, (c) => c.qty + " " + c.name);
const linked = () => ({
  ...deck("d1", "Alfa", ["Sol Ring", "Opt", "Island"]),
  source: "https://archidekt.com/decks/1",
  originalEntries: [line("Sol Ring"), line("Opt"), line("Island")],
});

test("updating from the link brings what changed there and keeps what changed here", async () => {
  const { db, page } = await sessionWith(linked());
  page.ui.decks()[0].cards[2].qty = 7; // Islands, by hand
  page.ui.changed();
  await page.settle();
  sourceOf(page, {
    entries: [line("Sol Ring", 2), line("Ponder"), line("Island")],
  });
  const result = await page.ui.updateDeck("d1");
  await page.settle();
  assert.equal(page.context.asked, "https://archidekt.com/decks/1");
  assert.deepEqual(inDeck(page), ["2 Sol Ring", "7 Island", "1 Ponder"]);
  assert.deepEqual(
    Array.from(result.changes, (c) => c.kind + " " + c.name),
    ["added Ponder", "removed Opt", "qty Sol Ring"],
  );
  const { events, canUpdate } = page.ui.history("d1");
  assert.equal(canUpdate, true);
  assert.equal(events[0].type, "update");
  assert.equal(events[1].type, "edit");
  // The library has the same past.
  const [row] = db.stores.decks.values();
  assert.equal(row.deck.history.events.at(-1).type, "update");
  // Asked again, nothing is new.
  assert.equal((await page.ui.updateDeck("d1")).changes.length, 0);
  await page.undo();
  assert.deepEqual(inDeck(page), ["1 Sol Ring", "1 Opt", "7 Island"]);
});

test("an update that cannot load leaves the deck as it was", async () => {
  const { page } = await sessionWith(linked());
  sourceOf(page, { offline: true, entries: [line("Ponder")] });
  await assert.rejects(page.ui.updateDeck("d1"), /offline/);
  await page.settle();
  assert.deepEqual(inDeck(page), ["1 Sol Ring", "1 Opt", "1 Island"]);
  // The next try still knows what the list was.
  sourceOf(page, { entries: [line("Ponder")] });
  await page.ui.updateDeck("d1");
  assert.deepEqual(inDeck(page), ["1 Ponder"]);
});

test("an empty answer from the link never empties the deck", async () => {
  const { page } = await sessionWith(linked());
  sourceOf(page, { entries: [] });
  await assert.rejects(page.ui.updateDeck("d1"));
  assert.equal(inDeck(page).length, 3);
});

test("going back to a point gives the list it had, and that is one more event", async () => {
  const { page } = await sessionWith(linked());
  await page.settle();
  const [start] = page.ui.history("d1").events;
  page.ui.decks()[0].cards.splice(1, 1);
  page.ui.decks()[0].cards[0].qty = 4;
  page.ui.changed();
  await page.settle();
  sourceOf(page, {});
  const [edit] = page.ui.history("d1").events,
    isBack = (kind) => edit.changes.find((c) => c.kind !== "removed" === (kind !== "removed")).key;
  // Without a connection only what is already here can go back.
  assert.equal(page.ui.goingBackLoads("d1", start.id), true);
  assert.equal(page.ui.goingBackLoads("d1", edit.id, isBack("removed")), true);
  assert.equal(page.ui.goingBackLoads("d1", edit.id, isBack("qty")), false);
  await page.ui.restoreVersion("d1", start.id);
  await page.settle();
  assert.deepEqual(inDeck(page).sort(), ["1 Island", "1 Opt", "1 Sol Ring"]);
  assert.deepEqual(page.context.loads.map((l) => [...l]), [["Opt"]]);
  assert.equal(page.ui.history("d1").events[0].type, "restore");
});

test("a print option asks for cards only when the ones it adds are not here", async () => {
  const mine = deck("d1", "Alfa", ["A", "B"]);
  mine.originalEntries = [{ name: "C", qty: 1, section: "sideboard" }];
  const { page } = await sessionWith(mine);
  const [here] = page.ui.decks();
  here.loadedSections = { mainboard: true };
  assert.equal(page.ui.wouldLoad(here, { sideboard: true }), true);
  assert.equal(page.ui.wouldLoad(here, { sideboard: false }), false);
  assert.equal(page.ui.wouldLoad(here, { maybeboard: true }), false);
  assert.equal(page.ui.wouldLoad(here, { tokens: true }), true);
  here.loadedSections.sideboard = here.loadedSections.tokens = true;
  assert.equal(page.ui.wouldLoad(here, { sideboard: true, tokens: true }), false);
});

test("what is edited right after a deck arrives is already in its history", async () => {
  const { page } = await sessionWith(deck("d1", "Alfa", ["A", "B"]));
  await page.settle();
  const [arrived] = page.ui.decks();
  delete arrived.history;
  page.ui.changed();
  // Before anything had the time to be saved.
  arrived.cards[0].qty = 3;
  page.ui.changed();
  await page.settle();
  const [edit, start] = page.ui.history("d1").events;
  assert.equal(start.cards, 2);
  assert.deepEqual([edit.type, edit.changes.length], ["edit", 1]);
});

test("undoing one change leaves the others, keeps the order and is one more event", async () => {
  const { page } = await sessionWith(linked());
  await page.settle();
  const names = () => Array.from(page.ui.decks()[0].cards, (c) => c.qty + " " + c.name),
    before = names();
  const cards = page.ui.decks()[0].cards;
  cards.splice(1, 1);
  cards[0].qty = 4;
  page.ui.changed();
  await page.settle();
  const [edit] = page.ui.history("d1").events,
    gone = edit.changes.find((c) => c.kind === "removed");
  sourceOf(page, {});
  await page.ui.undoChange("d1", edit.id, gone.key);
  await page.settle();
  assert.equal(names()[0], "4 " + before[0].slice(2));
  assert.ok(names().includes(before[1]));
  const [undone, first] = page.ui.history("d1").events;
  assert.deepEqual([undone.type, first.type], ["undo", "edit"]);
  assert.equal(first.changes.find((c) => c.key === gone.key).canUndo, false);
  await page.undo();
  assert.equal(names().includes(before[1]), false);
  await assert.rejects(page.ui.undoChange("d1", edit.id, "mainboard|Nothing"));
});

test("what is left to print since the last PDF, across the chosen decks", async () => {
  const { page } = await sessionWith(deck("d1", "Alfa", ["A", "B"]));
  await page.settle();
  assert.equal(page.ui.changedSincePdf(), null);
  const H = page.context.DeckHistory,
    decks = page.ui.decks();
  page.ui.pdfMade(
    H.missing(decks, page.ui.options()),
    ProxyCore.printingSummary(decks, page.ui.options()),
    false,
  );
  assert.equal(page.ui.changedSincePdf().cards, 0);
  await page.edit(0, 3);
  const left = page.ui.changedSincePdf();
  assert.deepEqual([left.cards, left.sheets, left.all.cards], [2, 1, 4]);
  // Closing the offer holds until a later PDF than this one.
  assert.equal(left.since, page.ui.history("d1").events[1].to);
  // It survives closing the page.
  assert.equal(page.ui.history("d1").events[1].type, "pdf");
});

test("clearing the session clears the address, and Undo brings the decks back", async () => {
  const { page } = await sessionWith(deck("d1", "Alfa"));
  page.$("reset-session").click();
  await page.settle();
  assert.equal(page.ui.decks().length, 0);
  assert.ok(page.context.addresses.length);
  await page.undo();
  assert.equal(page.ui.decks().length, 1);
});

test("a precon on its way is drawn only when the scripts that draw it have run", async () => {
  const page = await open(database(), "#precon=Some_Deck"),
    shown = [];
  assert.equal(page.ui.isReady(), false);
  // Bringing the deck itself fails here, without a server.
  Object.assign(page.context, { friendlyError: String, setStatus() {} });
  page.context.DeckGhost = { show: (...a) => shown.push(a), end() {}, row: () => null, isOpen: () => false };
  for (const run of page.context.pageListeners.DOMContentLoaded) run();
  await page.settle();
  assert.equal(shown[0][1].length, 61);
  assert.equal(page.ui.isReady(), true);
});

test("what tells how far some work went is gone once it ends, well or not", async () => {
  const { page } = await sessionWith(deck("d1", "Alfa"));
  const loads = async () => page.context.setStatus("status.images");
  await page.ui.run(loads);
  assert.equal(page.context.statuses.at(-1), null);
  await assert.rejects(
    page.ui.run(async () => {
      await loads();
      throw new Error("offline");
    }),
  );
  assert.equal(page.context.statuses.at(-1), null);
});

// A load that another page of the site brought to the end, or halfway (core/loads.js).
async function arriving(db, load = {}) {
  const page = await open(db);
  page.$("version-tools").hidden = true;
  Object.assign(page.context, {
    loadAsked: async () => ({ title: "Elves", source: "", entries: [{ name: "Elf", qty: 4, section: "mainboard" }] }),
    loadSource: async () => {
      page.context.cards.push(card("Elf"));
      return [];
    },
    faceImageUrls: () => [],
    fetch: async () => Response.json({ sets: [], decks: [] }),
    reportLoadResult() {},
    Reconnect: { isLost: () => false, waits() {} },
    friendlyError: String,
    // It is no precon.
    PreconIndex: { decode: () => [], candidates: () => [] },
    loadTrack: null,
  });
  const { id } = page.context.Loads.add({
    kind: "deck",
    state: "ready",
    ask: { type: "list", text: "4 Elf" },
    options: { language: "en", lands: "all", tokens: false, sideboard: true, maybeboard: false, name: "" },
    ...load,
  });
  for (let i = 0; i < 5; i++) await page.settle();
  return { page, id };
}

test("a deck that another page loaded is put on the table once, and is over", async () => {
  const db = database(),
    { page, id } = await arriving(db);
  assert.equal(page.ui.decks().map((d) => `${d.id} ${d.title}`).join(), `${id} Elves`);
  assert.equal(page.context.Loads.list().length, 0);
  assert.equal(saved(db).length, 1);
});

test("one that reached the session before the page was closed is not brought again", async () => {
  const db = database(),
    { page, id } = await arriving(db);
  await page.leave();
  const { page: again } = await arriving(db, { id });
  assert.equal(again.ui.decks().length, 1);
  assert.equal(again.context.Loads.list().length, 0);
});

test("with no connection it stays written down, to be asked again", async () => {
  const db = database(),
    page = await open(db);
  Object.assign(page.context, {
    loadAsked: async () => Promise.reject(new TypeError("Failed to fetch")),
    Reconnect: { isLost: () => true, waits() {} },
    sleep: async () => {},
    friendlyError: () => "offline",
    loadTrack: null,
  });
  page.context.Loads.add({ kind: "deck", ask: { type: "list", text: "4 Elf" }, options: {} });
  await page.settle();
  const [load] = page.context.Loads.list();
  assert.equal(load.state, "failed");
  assert.equal(page.ui.decks().length, 0);
});
