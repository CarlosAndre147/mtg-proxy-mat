const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "src/ui/back-step.js"), "utf8");

// The history of a browser: a step taken by go() arrives later, as it does there.
function browser(entries = [null], at = entries.length - 1) {
  const listeners = [],
    waiting = [];
  const history = {
    get state() {
      return entries[at];
    },
    get length() {
      return entries.length;
    },
    pushState(state) {
      entries.splice(at + 1, Infinity, state);
      at++;
    },
    go(by) {
      waiting.push(by);
    },
  };
  // Lets every step that was asked for arrive.
  const arrive = () => {
    while (waiting.length) {
      at = Math.max(0, Math.min(entries.length - 1, at + waiting.shift()));
      for (const listener of [...listeners]) listener();
    }
  };
  const context = {
    history,
    addEventListener: (type, listener) => type === "popstate" && listeners.push(listener),
    setTimeout: () => 0,
    clearTimeout() {},
  };
  context.window = context;
  vm.runInNewContext(source, context);
  return {
    steps: context.BackStep,
    arrive,
    back() {
      history.go(-1);
      arrive();
    },
    forward() {
      history.go(1);
      arrive();
    },
    where: () => at,
    entries,
  };
}
const layer = () => {
  const self = {
    open: true,
    closes: 0,
    close() {
      self.open = false;
      self.closes++;
    },
  };
  return self;
};

test("going back closes what is open and stays on the page", () => {
  const b = browser([null, null]),
    card = layer();
  b.steps.opened(card);
  assert.equal(b.where(), 2);
  b.back();
  assert.equal(card.closes, 1);
  assert.equal(b.where(), 1);
  // What it tells afterwards takes no second step back.
  b.steps.closed(card);
  b.arrive();
  assert.equal(b.where(), 1);
});

test("closed by its own button, it takes its step back and steps do not pile up", () => {
  const b = browser([null, null]);
  for (let i = 0; i < 20; i++) {
    const card = layer();
    b.steps.opened(card);
    b.steps.closed(card);
    b.arrive();
  }
  assert.equal(b.where(), 1);
  assert.equal(b.entries.length, 3);
});

test("going forward to the step of a closed card opens nothing and comes back", () => {
  const b = browser([null, null]),
    card = layer();
  b.steps.opened(card);
  b.back();
  b.forward();
  assert.equal(b.where(), 1);
  assert.equal(card.closes, 1);
});

test("one that closes and another that opens at once keep one step", () => {
  const b = browser([null, null]),
    first = layer(),
    second = layer();
  b.steps.opened(first);
  b.steps.closed(first);
  b.steps.opened(second);
  b.arrive();
  assert.equal(b.where(), 2);
  assert.equal(second.closes, 0);
  b.back();
  assert.equal(second.closes, 1);
  assert.equal(b.where(), 1);
});

test("a layer with something of its own to close first stays open for the next step back", () => {
  const b = browser([null, null]);
  let editor = true,
    open = true;
  const card = {
    close() {
      if (!editor) return void (open = false);
      editor = false;
      return false;
    },
  };
  b.steps.opened(card);
  b.back();
  assert.deepEqual([editor, open, b.where()], [false, true, 2]);
  b.back();
  assert.deepEqual([open, b.where()], [false, 1]);
});

test("a page loaded again on the step of a card goes to the step under it", () => {
  const b = browser([null, null, { layer: 1 }]);
  b.arrive();
  assert.equal(b.where(), 1);
});
