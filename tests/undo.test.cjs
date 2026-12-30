const test = require("node:test");
const assert = require("node:assert/strict");
const { createUndo, isTextField, DURATION } = require("../src/core/undo.js");

function setup() {
  const log = [];
  let pending = null;
  const undo = createUndo(
    { show: (text) => log.push("show " + text), hide: () => log.push("hide") },
    {
      setTimeout: (fn, ms) => ((pending = { fn, ms }), pending),
      clearTimeout: (handle) => {
        if (pending === handle) pending = null;
      },
    },
  );
  return { undo, log, timer: () => pending };
}

test("only the last action is undone, and only once", async () => {
  const { undo } = setup(),
    done = [];
  undo.push({ text: "a", undo: () => done.push("a") });
  undo.push({ text: "b", undo: () => done.push("b") });
  assert.equal(await undo.run(), true);
  assert.equal(await undo.run(), false);
  assert.deepEqual(done, ["b"]);
});

test("the notice leaves after eight seconds, holds under the pointer and keeps Ctrl+Z", async () => {
  const { undo, log, timer } = setup(),
    done = [];
  undo.push({ text: "a", undo: () => done.push("a") });
  assert.equal(timer().ms, DURATION);
  undo.hold();
  assert.equal(timer(), null);
  undo.resume();
  timer().fn();
  assert.equal(log.at(-1), "hide");
  await undo.run();
  assert.deepEqual(done, ["a"]);
});

test("an undo that fails can be tried again", async () => {
  const { undo } = setup();
  let busy = true;
  undo.push({
    text: "a",
    undo: () => {
      if (busy) throw Error("busy");
    },
  });
  await assert.rejects(undo.run(), /busy/);
  busy = false;
  assert.equal(await undo.run(), true);
});

test("Ctrl+Z is left alone inside text fields", () => {
  assert.equal(isTextField({ tagName: "TEXTAREA" }), true);
  assert.equal(isTextField({ tagName: "INPUT", type: "search" }), true);
  assert.equal(isTextField({ tagName: "INPUT", type: "checkbox" }), false);
  assert.equal(isTextField({ tagName: "BUTTON" }), false);
  assert.equal(isTextField(null), false);
});

test("the notice makes room, and what it offered is still there", async () => {
  const { undo, log, timer } = setup(),
    done = [];
  undo.push({ text: "a", undo: () => done.push("a") });
  undo.hide();
  assert.equal(log.at(-1), "hide");
  assert.equal(timer(), null);
  await undo.run();
  assert.deepEqual(done, ["a"]);
});
