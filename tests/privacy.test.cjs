const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const project = path.resolve(__dirname, "..");
const read = (name) => fs.readFileSync(path.join(project, name), "utf8");

// A browser with only what privacy.js and usage.js touch.
function browser({ stored = {}, signal = false, answer = true } = {}) {
  const heard = {},
    sent = [];
  const clock = { now: 1e12, at: 0 };
  const on = (type, fn) => (heard[type] ||= []).push(fn);
  const kept = new Map(Object.entries(stored));
  const context = {
    navigator: {
      ...(signal && { globalPrivacyControl: true }),
      sendBeacon: (url, blob) => (sent.push(["POST", blob.text]), true),
    },
    document: {
      getElementById: () => null,
      addEventListener: on,
      dispatchEvent: (e) => heard[e.type]?.forEach((fn) => fn(e)),
      documentElement: { dataset: {} },
      referrer: "https://www.edhrec.com/top",
      readyState: "loading",
    },
    localStorage: {
      getItem: (k) => kept.get(k) ?? null,
      setItem: (k, v) => kept.set(k, v),
    },
    location: { pathname: "/pt/guide", search: "?utm_source=News&utm_campaign=a b", hostname: "x" },
    addEventListener: on,
    fetch: async (url, { method, body }) => {
      sent.push([method, body]);
      if (!answer) throw Error("offline");
      return { ok: true };
    },
    Blob: class { constructor([text]) { this.text = text; } },
    CustomEvent: class { constructor(type, more) { this.type = type; this.detail = more?.detail; } },
    Date: { now: () => clock.now },
    performance: { now: () => clock.at },
    matchMedia: () => ({ matches: false }),
    setTimeout: (fn) => (on("tick", fn), 1),
    clearTimeout() {},
    innerWidth: 1300,
    crypto, btoa, URL, URLSearchParams,
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(read("src/usage/privacy.js"), context);
  vm.runInContext(read("src/usage/usage.js"), context);
  return {
    clock, kept, context, sent,
    bodies: () => sent.filter(([m]) => m === "POST").map(([, b]) => JSON.parse(b)),
    // Every timer runs out: the page tells it was seen and the batch leaves.
    wait() {
      for (let i = 0; i < 2; i++) (heard.tick || []).splice(0).forEach((fn) => fn());
    },
    state: () => JSON.parse(kept.get("proxy-mat-privacy") || "null"),
  };
}

test("without an answer nothing is kept in the browser and no number is sent", () => {
  const b = browser();
  b.wait();
  b.context.Usage.cards([["Sol Ring", "c21", 1, 1, 0]]);
  assert.equal(b.kept.size, 0);
  assert.deepEqual(b.bodies(), [
    { v: 1, events: [["page", { p: "/pt/guide" }, 0]] },
    { v: 1, cards: [["Sol Ring", "c21", 1, 1, 0]] },
  ]);
});

test("a no, or a browser that asks not to be tracked, sends nothing", () => {
  const b = browser();
  b.context.Privacy.choose("no");
  b.wait();
  b.context.Usage.cards([["Sol Ring", "c21", 1, 1, 0]]);
  assert.deepEqual(b.sent, []);
  assert.deepEqual(b.state(), { choice: "no" });
  const g = browser({ signal: true });
  g.wait();
  assert.deepEqual(g.sent, []);
  assert.equal(g.kept.size, 0);
});

test("a yes starts a number that lasts 180 days, and a no erases it", async () => {
  const b = browser();
  b.context.Usage.add("table");
  b.context.Privacy.choose("yes");
  b.wait();
  const [before, after] = b.bodies();
  assert.equal(before.id, undefined, "what happened before the yes goes without a number");
  assert.match(after.id, /^[\w-]{22}$/);
  assert.match(after.visit, /^[\w-]{11}$/);
  const [name, place] = after.events[0];
  assert.equal(name, "environment");
  assert.deepEqual(place, { width: 1440, theme: "light", touch: false, days: 0, from: "edhrec.com", source: "news" });
  const { Privacy } = b.context,
    first = Privacy.identity();
  assert.equal(first.id, after.id);
  b.clock.now += 31 * 60000;
  const later = Privacy.identity();
  assert.equal(later.id, first.id);
  assert.notEqual(later.visit, first.visit);
  b.clock.now += 180 * 864e5;
  const renewed = Privacy.identity();
  assert.notEqual(renewed.id, first.id);
  b.context.Usage.cards([["Sol Ring", "c21", 1, 1, 0]]);
  assert.equal(b.bodies().at(-1).id, undefined, "cards never go with a number");
  Privacy.choose("no");
  assert.deepEqual(b.sent.at(-1), ["DELETE", JSON.stringify({ id: renewed.id })]);
  await new Promise((ok) => setImmediate(ok));
  assert.deepEqual(b.state(), { choice: "no" });
});

test("a refusal the server did not hear is told again on the next page", async () => {
  const id = "A".repeat(22),
    stored = { "proxy-mat-privacy": JSON.stringify({ choice: "yes", id, born: 1e12 }) };
  const b = browser({ stored, answer: false });
  b.context.Privacy.choose("no");
  await new Promise((ok) => setImmediate(ok));
  assert.equal(b.state().id, id);
  const next = browser({ stored: Object.fromEntries(b.kept) });
  assert.equal(next.sent[0][0], "DELETE");
  await new Promise((ok) => setImmediate(ok));
  assert.deepEqual(next.state(), { choice: "no" });
});
