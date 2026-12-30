/* Decks changed without a connection, on one device or on several, and what is left of
   them when it comes back. No order of events may lose what somebody did. */
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { options, start, card, record, device } = require("./helpers/accounts.cjs");
const Storage = require("../src/core/persistence.js");
const { createVersions } = require("../src/account/deck-versions.js");

const list = (...cards) => cards.map(([name, qty = 1]) => card(name, qty));
function deck(id, title, ...cards) {
  const row = record(id, title);
  row.deck.cards = list(...cards);
  return row;
}
const qty = (name, n) => (d) => (d.cards.find((c) => c.name === name).qty = n);
const add = (name, n = 1) => (d) => d.cards.push(card(name, n));
const drop = (name) => (d) => (d.cards = d.cards.filter((c) => c.name !== name));
const rename = (title) => (d) => (d.title = title);
const printing = (name, id) => (d) => {
  d.cards.find((c) => c.name === name).prints = [{ id, set: "new", collector_number: "9", lang: "en" }];
};

// Two devices with the same deck, and nothing left to send.
async function pair(t, ...cards) {
  const server = await start(t);
  const pc = await device(server, "Ana"),
    phone = await device(server, "Ana");
  await pc.save(deck("d1", "Alfa", ...cards));
  await pc.edit("d1", () => {});
  await pc.sync();
  await phone.sync();
  return { server, pc, phone };
}
// Each one syncs until nothing moves, and both end the same.
async function settle(...devices) {
  for (let turn = 0; turn < 4; turn++) for (const one of devices) await one.sync();
  for (const one of devices) {
    assert.deepEqual(await one.sync(), { received: 0, sent: 0, problem: "" });
    assert.deepEqual(one.lists(), devices[0].lists());
  }
  return devices[0].lists();
}

test("everything done to the library without a connection goes up once, by itself", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"], ["B"]);
  await pc.save(deck("d2", "Beta", ["C"]));
  await pc.edit("d2", () => {});
  await pc.sync();
  pc.net.is = "out";
  await pc.edit("d1", qty("A", 3));
  await assert.rejects(pc.sync());
  await pc.edit("d1", rename("Gama"));
  await pc.edit("d1", printing("B", "other"));
  await pc.save(deck("d3", "Nova", ["D"]));
  await pc.edit("d3", () => {});
  await pc.drop("d2");
  await assert.rejects(pc.sync());
  pc.net.is = "";
  pc.net.asked.length = 0;
  await pc.sync();
  await pc.sync();
  assert.deepEqual(
    pc.net.asked.filter((line) => !line.startsWith("GET")).sort(),
    ["DELETE /decks/d2", "PUT /decks/d1", "PUT /decks/d3"],
  );
  assert.deepEqual(await settle(pc, phone), ["Gama: 3 A, 1 B", "Nova: 1 D"]);
});

test("changes that do not touch the same card become one deck", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"], ["B"], ["C"], ["D"]);
  await pc.edit("d1", qty("A", 4));
  await pc.edit("d1", drop("B"));
  await pc.edit("d1", add("From the PC"));
  await phone.edit("d1", printing("C", "other"));
  await phone.edit("d1", add("From the phone", 2));
  await phone.edit("d1", rename("Omega"));
  await phone.sync();
  assert.deepEqual(await settle(pc, phone), [
    "Omega: 4 A, 1 C, 1 D, 2 From the phone, 1 From the PC",
  ]);
  for (const one of [pc, phone])
    assert.equal(
      (await one.storage.get("decks", "d1")).deck.cards.find((c) => c.name === "C").prints[0].id,
      "other",
    );
  assert.deepEqual([...pc.splits, ...phone.splits], []);
});

test("the same change on both sides is one change", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"], ["B"]);
  await pc.edit("d1", qty("A", 2));
  await phone.edit("d1", qty("A", 2));
  await phone.edit("d1", add("C"));
  await pc.sync();
  assert.deepEqual(await settle(phone, pc), ["Alfa: 2 A, 1 B, 1 C"]);
});

test("the same card changed two ways leaves both, and each has what the other added", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"], ["B"]);
  await pc.edit("d1", qty("A", 2));
  await pc.edit("d1", add("From the PC"));
  await phone.edit("d1", qty("A", 3));
  await phone.edit("d1", add("From the phone"));
  await pc.sync();
  assert.deepEqual(await settle(phone, pc), [
    "Alfa (1): 3 A, 1 B, 1 From the PC, 1 From the phone",
    "Alfa: 2 A, 1 B, 1 From the PC, 1 From the phone",
  ]);
});

test("a card taken out on one side and changed on the other is asked about", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"], ["B"]);
  await pc.edit("d1", drop("A"));
  await phone.edit("d1", qty("A", 3));
  await pc.sync();
  assert.deepEqual(await settle(phone, pc), ["Alfa (1): 3 A, 1 B", "Alfa: 1 B"]);
});

test("a card moved on one side and changed on the other is in one place in each deck", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"], ["B"]);
  await pc.edit("d1", (d) => (d.cards[0].section = "sideboard"));
  await phone.edit("d1", qty("A", 3));
  await pc.sync();
  assert.deepEqual(await settle(phone, pc), ["Alfa (1): 3 A, 1 B", "Alfa: 1 A, 1 B"]);
});

test("two names for the same deck leave two decks", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"]);
  await pc.edit("d1", rename("Beta"));
  await phone.edit("d1", rename("Gama"));
  await pc.sync();
  assert.deepEqual(await settle(phone, pc), ["Beta: 1 A", "Gama: 1 A"]);
});

test("three devices, each one with its own change, end in one deck", options, async (t) => {
  const { server, pc, phone } = await pair(t, ["A"], ["B"], ["C"]);
  const tablet = await device(server, "Ana");
  await tablet.sync();
  await pc.edit("d1", qty("A", 2));
  await phone.edit("d1", qty("B", 3));
  await tablet.edit("d1", qty("C", 4));
  await pc.sync();
  assert.deepEqual(await settle(phone, tablet, pc), ["Alfa: 2 A, 3 B, 4 C"]);
});

test("an edit after an answer that was lost is not taken for one of another device", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"]);
  pc.net.is = "lost";
  for (const n of [2, 3]) {
    await pc.edit("d1", qty("A", n));
    await assert.rejects(pc.sync());
  }
  pc.net.is = "";
  await pc.edit("d1", qty("A", 4));
  assert.deepEqual(await settle(pc, phone), ["Alfa: 4 A"]);
});

test("a new deck whose first answer was lost, changed since, is still one deck", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"]);
  await pc.save(deck("d2", "Nova", ["B"]));
  await pc.edit("d2", () => {});
  pc.net.is = "lost";
  await assert.rejects(pc.sync());
  await pc.edit("d2", qty("B", 2));
  pc.net.is = "";
  assert.deepEqual(await settle(pc, phone), ["Alfa: 1 A", "Nova: 2 B"]);
});

test("an edit taken back after its answer was lost stays taken back", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"]);
  await pc.edit("d1", qty("A", 2));
  pc.net.is = "lost";
  await assert.rejects(pc.sync());
  await pc.edit("d1", qty("A", 1));
  pc.net.is = "";
  assert.deepEqual(await settle(pc, phone), ["Alfa: 1 A"]);
});

test("a deck deleted after an answer that was lost stays deleted", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"]);
  await pc.edit("d1", qty("A", 2));
  pc.net.is = "lost";
  await assert.rejects(pc.sync());
  await pc.drop("d1");
  pc.net.is = "";
  assert.deepEqual(await settle(pc, phone), []);
});

test("undoing a deletion whose answer was lost brings the deck back", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"]);
  const kept = await pc.storage.get("decks", "d1");
  await pc.drop("d1");
  pc.net.is = "lost";
  await assert.rejects(pc.sync());
  await pc.save(kept);
  pc.net.is = "";
  assert.deepEqual(await settle(pc, phone), ["Alfa: 1 A"]);
});

test("deleted here, changed there: the change wins on both sides", options, async (t) => {
  for (const first of ["pc", "phone"]) {
    const both = await pair(t, ["A"]);
    await both.pc.drop("d1");
    await both.phone.edit("d1", qty("A", 5));
    await both[first].sync();
    assert.deepEqual(await settle(both.pc, both.phone), ["Alfa: 5 A"]);
  }
});

test("deleted without a connection while the sign-in ended: it stays deleted", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"]);
  await pc.save(deck("d2", "Beta", ["B"]));
  await pc.edit("d2", () => {});
  await pc.sync();
  await phone.sync();
  pc.net.is = "out";
  await pc.engine.dropped?.("d2", true);
  await pc.drop("d2");
  await pc.edit("d1", qty("A", 2));
  pc.net.is = "";
  await pc.call("/api/account/sign-out", { method: "POST" });
  await assert.rejects(pc.sync(), { status: 401 });
  await pc.login("Ana");
  await pc.engine.arrive(pc.account);
  assert.deepEqual(await settle(pc, phone), ["Alfa: 2 A"]);
});

test("a page closed in the middle of a pass finishes it in the next one", options, async (t) => {
  // Each write to the storage of the browser is, in turn, the last one before it closes.
  for (let last = 0; ; last++) {
    const { pc, phone } = await pair(t, ["A"], ["B"]);
    await pc.edit("d1", qty("A", 2));
    await pc.edit("d1", add("From the PC"));
    await pc.sync();
    await phone.edit("d1", qty("A", 3));
    await phone.save(deck("d2", "Nova", ["C"]));
    await phone.edit("d2", () => {});
    const { put, update, remove, removeIf } = phone.storage;
    let left = last,
      isClosed = false;
    const closing = (work) => async (...args) => {
      if (!left--) isClosed = true;
      if (isClosed) throw Error("closed");
      return work(...args);
    };
    Object.assign(phone.storage, {
      put: closing(put),
      update: closing(update),
      remove: closing(remove),
      removeIf: closing(removeIf),
    });
    await phone.sync().catch(() => {});
    Object.assign(phone.storage, { put, update, remove, removeIf });
    const ended = await settle(phone, pc);
    assert.equal(ended.length, 3, `closed at write ${last}: ${ended.join(" / ")}`);
    if (!isClosed) return assert.ok(last > 5);
  }
});

test("a sharper scan put by the site is not a change of the person", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"], ["B"]);
  await pc.edit("d1", (d) => {
    Object.assign(d.cards[0], {
      scanSwap: { from: "A", to: "sharp" },
      prints: [{ id: "sharp", set: "new", collector_number: "2", lang: "en" }],
    });
  });
  await phone.edit("d1", qty("A", 2));
  await pc.sync();
  assert.deepEqual(await settle(phone, pc), ["Alfa: 2 A, 1 B"]);
});

test("the account of somebody else in the middle changes nothing", options, async (t) => {
  const { server, pc, phone } = await pair(t, ["A"], ["B"]);
  const bia = await device(server, "Bia");
  await pc.edit("d1", qty("A", 2));
  bia.engine = require("../src/account/account-sync.js").createAccountSync({
    storage: pc.storage,
    api: bia.api,
    newId: () => "x",
  });
  await bia.engine.arrive(bia.account);
  await bia.engine.sync(bia.account);
  assert.deepEqual((await bia.api.changes(0)).decks, []);
  await phone.edit("d1", qty("B", 3));
  await phone.sync();
  await pc.engine.arrive(pc.account);
  assert.deepEqual(await settle(pc, phone), ["Alfa: 2 A, 3 B"]);
});

test("decks in step since before the versions were kept are put together too", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"], ["B"]);
  // What an older page leaves behind.
  await phone.storage.remove("state", "versions:d1");
  await phone.storage.update("state", "account", (row) => {
    delete row.decks.d1.isKept;
    return row;
  });
  await phone.sync();
  await pc.edit("d1", qty("A", 2));
  await phone.edit("d1", qty("B", 3));
  await pc.sync();
  assert.deepEqual(await settle(phone, pc), ["Alfa: 2 A, 3 B"]);
});

test("without the version they came from, two changes leave two decks", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"], ["B"]);
  await phone.storage.remove("state", "versions:d1");
  await pc.edit("d1", qty("A", 2));
  await phone.edit("d1", qty("B", 3));
  await pc.sync();
  assert.deepEqual(await settle(phone, pc), ["Alfa (1): 1 A, 3 B", "Alfa: 2 A, 1 B"]);
});

// A connection that comes and goes, pages that close, two or three devices: whatever
// the order, each card somebody put in a deck is in a deck at the end.
test("no order of events loses a card", options, async (t) => {
  t.mock.method(console, "error", () => {});
  for (let seed = 1; seed <= 60; seed++) {
    let state = seed * 7919;
    const random = (n) => {
      state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
      return (state >> 8) % n;
    };
    const { server, pc, phone } = await pair(t, ["A"], ["B"], ["C"]);
    const devices = [pc, phone, await device(server, "Ana")];
    await devices[2].sync();
    const added = [];
    for (let step = 0; step < 24; step++) {
      const one = devices[random(3)],
        ids = [...one.storage.stores.decks.keys()],
        id = ids[random(ids.length)];
      one.net.is = ["", "", "out", "lost"][random(4)];
      const what = random(6);
      if (what < 2) {
        added.push(`X${seed}-${step}`);
        await one.edit(id, add(added.at(-1)));
      } else if (what === 2)
        await one.edit(id, (d) => (d.cards[0].qty = 1 + random(9)));
      else if (what === 3) {
        // The page closes in the middle.
        const { put, update } = one.storage;
        let left = random(12);
        const closing = (work) => async (...args) => {
          if (left-- <= 0) throw Error("closed");
          return work(...args);
        };
        Object.assign(one.storage, { put: closing(put), update: closing(update) });
        await one.sync().catch(() => {});
        Object.assign(one.storage, { put, update });
      } else await one.sync().catch(() => {});
    }
    for (const one of devices) one.net.is = "";
    const ended = (await settle(...devices)).join();
    for (const name of added) assert.ok(ended.includes(name), `seed ${seed}: ${name} is gone`);
    await server.close();
  }
});

// The deck as it is open on the table of a device, over its library.
async function table(one, id) {
  const library = Storage.createLibrary(one.storage),
    row = await one.storage.get("decks", id),
    open = { ...structuredClone(row.deck), id: "open" };
  library.opened(open, row.sig);
  const save = () => library.sync([open], {});
  const isStale = async () => library.isStale(open, await one.storage.get("decks", open.libraryId));
  return { open, library, save, isStale };
}

test("a deck open on the table takes its edits to the version that came meanwhile", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"], ["B"]);
  const { open, save, isStale } = await table(pc, "d1");
  await phone.edit("d1", qty("B", 3));
  await phone.sync();
  await pc.sync();
  qty("A", 2)(open);
  const result = await save();
  assert.deepEqual([result.linked, result.renamed.length], [0, 0]);
  assert.ok(await isStale());
  // With a dialog open the table cannot follow yet, and the person goes on.
  add("C")(open);
  await save();
  assert.ok(await isStale());
  assert.deepEqual(await settle(pc, phone), ["Alfa: 2 A, 3 B, 1 C"]);
});

test("the table asks too when it changed the card that came changed", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"], ["B"]);
  const { open, save, isStale } = await table(pc, "d1");
  await phone.edit("d1", qty("A", 3));
  await phone.edit("d1", qty("B", 3));
  await phone.sync();
  await pc.sync();
  qty("A", 2)(open);
  await save();
  assert.ok(await isStale());
  assert.deepEqual(await settle(pc, phone), ["Alfa (1): 2 A, 3 B", "Alfa: 3 A, 3 B"]);
  const [found] = await versionsOf(pc).list();
  assert.deepEqual([found.copy, found.original], [open.libraryId, "d1"]);
});

test("a deck of the table follows the version that kept its edits", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"], ["B"]);
  const { open, library, save, isStale } = await table(phone, "d1");
  qty("A", 3)(open);
  await save();
  await pc.edit("d1", qty("A", 2));
  await pc.edit("d1", add("C"));
  await pc.sync();
  await phone.sync();
  for (const move of phone.moves) library.moved(open, move);
  assert.equal(open.title, "Alfa (1)");
  assert.ok(await isStale());
  assert.deepEqual(await settle(pc, phone), ["Alfa (1): 3 A, 1 B, 1 C", "Alfa: 2 A, 1 B, 1 C"]);
});

/* ---- Choosing ---- */

let named = 0;
const versionsOf = (one) => createVersions({ storage: one.storage, newId: () => "left-" + ++named });
async function clash(t) {
  const both = await pair(t, ["A"], ["B"], ["C"]);
  await both.pc.edit("d1", qty("A", 2));
  await both.pc.edit("d1", add("From the PC"));
  await both.phone.edit("d1", qty("A", 3));
  await both.phone.edit("d1", printing("B", "other"));
  await both.pc.sync();
  await settle(both.phone, both.pc);
  const versions = versionsOf(both.phone);
  return { ...both, versions, found: await versions.list() };
}

test("the two versions show only the card they disagree about", options, async (t) => {
  const { found } = await clash(t);
  assert.equal(found.length, 1);
  assert.deepEqual(
    found[0].cards.map(({ name, mine, theirs }) => [name, mine[0].qty, theirs[0].qty]),
    [["A", 3, 2]],
  );
  assert.equal(found[0].isRenamed, false);
});

for (const [which, ended] of [
  ["mine", ["Alfa: 3 A, 1 B, 1 C, 1 From the PC"]],
  ["theirs", ["Alfa: 2 A, 1 B, 1 C, 1 From the PC"]],
])
  test(`choosing "${which}" leaves one deck everywhere, and can be undone`, options, async (t) => {
    const { pc, phone, versions, found } = await clash(t);
    const undo = await versions.choose(found[0], which);
    assert.deepEqual(await settle(phone, pc), ended);
    assert.deepEqual(await versions.list(), []);
    // The other one is among the recent sessions.
    const [left] = [...phone.storage.stores.history.values()];
    assert.equal(left.value.decks[0].cards[0].qty, which === "mine" ? 2 : 3);
    await undo();
    assert.deepEqual(await settle(phone, pc), [
      "Alfa (1): 3 A, 1 B, 1 C, 1 From the PC",
      "Alfa: 2 A, 1 B, 1 C, 1 From the PC",
    ]);
    assert.equal((await versions.list()).length, 1);
  });

test("keeping both stops asking, and so does deleting one of them", options, async (t) => {
  const { versions, found, phone } = await clash(t);
  const undo = await versions.choose(found[0], "both");
  assert.deepEqual(await versions.list(), []);
  assert.equal(phone.lists().length, 2);
  await undo();
  assert.equal((await versions.list()).length, 1);
  await phone.drop(found[0].copy);
  assert.deepEqual(await versions.list(), []);
});

test("a version that changed after it was shown is not thrown away", options, async (t) => {
  const { versions, found, phone } = await clash(t);
  await phone.edit(found[0].copy, add("Later"));
  assert.equal(await versions.choose(found[0], "theirs"), null);
  assert.equal(phone.lists().length, 2);
  assert.equal((await versions.list()).length, 1);
});

test("a name of its own goes with the version chosen", options, async (t) => {
  const { pc, phone } = await pair(t, ["A"]);
  await pc.edit("d1", rename("Beta"));
  await phone.edit("d1", rename("Gama"));
  await pc.sync();
  await settle(phone, pc);
  const versions = versionsOf(phone),
    [found] = await versions.list();
  assert.equal(found.isRenamed, true);
  await versions.choose(found, "mine");
  assert.deepEqual(await settle(phone, pc), ["Gama: 1 A"]);
});
