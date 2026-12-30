const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = require("./helpers/app-source.cjs");
const turn = () => new Promise((resolve) => setImmediate(resolve));
function setup() {
  const start = source.indexOf("function createPickerImageLoader(");
  assert.ok(start >= 0, "explicit picker image loader exists");
  const requests = [],
    revoked = [];
  const connection = {
    out: "",
    listeners: new Set(),
    isLost: (error) => /Failed to fetch/.test(error.message),
    doubtScans() {},
    tell(out) {
      this.out = out;
      for (const then of this.listeners) then();
    },
  };
  let notify,
    nextURL = 0;
  const root = { addEventListener() {}, removeEventListener() {} };
  const context = vm.createContext({
    AbortController,
    window: { addEventListener() {}, removeEventListener() {} },
    document: {
      addEventListener: (_type, then) => connection.listeners.add(then),
      removeEventListener: (_type, then) => connection.listeners.delete(then),
    },
    Reconnect: connection,
    IntersectionObserver: class {
      constructor(fn, options) {
        notify = fn;
        assert.equal(options.root, root);
      }
      observe() {}
      disconnect() {}
    },
    URL: {
      createObjectURL: () => `blob:preview-${++nextURL}`,
      revokeObjectURL: (url) => revoked.push(url),
    },
    fetch: (url, { signal }) =>
      new Promise((resolve, reject) => {
        const request = { url, signal, resolve, reject };
        requests.push(request);
        signal.addEventListener(
          "abort",
          () =>
            reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
          { once: true },
        );
      }),
  });
  vm.runInContext(
    source.slice(start, source.indexOf("function printingStyleText", start)),
    context,
  );
  const loader = context.createPickerImageLoader(root);
  const image = () => ({
    decode: async () => {},
    removeAttribute(name) {
      delete this[name];
    },
  });
  const visible = (img, value) =>
    notify([{ target: img, isIntersecting: value }]);
  const finish = (i) =>
    requests[i].resolve({ ok: true, blob: async () => ({}) });
  return { loader, requests, revoked, image, visible, finish, connection };
}
test("picker only fetches near-visible images with at most four pending requests", async () => {
  const s = setup(),
    images = Array.from({ length: 9 }, () => s.image());
  images.forEach((img, i) => s.loader.watch(img, "scan-" + i));
  assert.equal(s.requests.length, 0);
  images.forEach((img) => s.visible(img, true));
  assert.equal(s.requests.length, 4);
  s.visible(images[8], false);
  s.finish(0);
  await turn();
  assert.equal(s.requests.length, 5);
  assert.ok(images[0].src.startsWith("blob:"));
  s.visible(images[0], false);
  assert.equal(images[0].src, undefined);
  assert.equal(s.revoked.length, 1);
  s.loader.destroy();
  await turn();
  assert.ok(s.requests.slice(1).every((r) => r.signal.aborted));
  assert.ok(!s.requests.some((r) => r.url === "scan-8"));
});
test("search reset cancels old work and closing prevents stale image assignments", async () => {
  const s = setup(),
    old = s.image(),
    fresh = s.image();
  s.loader.watch(old, "old");
  s.visible(old, true);
  s.loader.reset();
  s.loader.watch(fresh, "fresh");
  s.visible(fresh, true);
  await turn();
  assert.ok(s.requests[0].signal.aborted);
  const next = s.requests.find((r) => r.url === "fresh");
  assert.ok(next);
  next.resolve({ ok: true, blob: async () => ({}) });
  await turn();
  assert.equal(old.src, undefined);
  assert.ok(fresh.src);
  s.loader.destroy();
  await turn();
  assert.equal(fresh.src, undefined);
  assert.equal(s.revoked.length, 1);
});
test("failed previews do not retry forever and can retry after reentering view", async () => {
  const s = setup(),
    img = s.image();
  s.loader.watch(img, "missing");
  s.visible(img, true);
  s.requests[0].resolve({ ok: false, status: 503 });
  await turn();
  await turn();
  assert.equal(s.requests.length, 1);
  s.visible(img, false);
  s.visible(img, true);
  assert.equal(s.requests.length, 2);
  s.loader.destroy();
  await turn();
});
test("a picture that did not come for want of a connection holds its edition until it is back", async () => {
  const s = setup(),
    img = s.image(),
    choice = { dataset: {} };
  img.closest = () => choice;
  s.loader.watch(img, "scan");
  s.visible(img, true);
  s.requests[0].reject(new TypeError("Failed to fetch"));
  await turn();
  assert.equal(choice.dataset.needs, "scans");
  s.connection.tell("net");
  assert.equal(s.requests.length, 1);
  s.connection.tell("");
  assert.equal(s.requests.length, 2);
  s.finish(1);
  await turn();
  assert.equal(choice.dataset.needs, "");
  s.loader.destroy();
  assert.equal(s.connection.listeners.size, 0);
});
test("a list drawn again keeps the pictures it already had", async () => {
  const s = setup(),
    kept = s.image(),
    gone = s.image();
  for (const [img, url] of [[kept, "kept"], [gone, "gone"]]) {
    s.loader.watch(img, url);
    s.visible(img, true);
  }
  s.finish(0);
  s.finish(1);
  await turn();
  const shown = kept.src;
  s.loader.reset();
  assert.equal(s.loader.picture("kept"), kept, "the very same element");
  assert.equal(kept.src, shown);
  s.loader.letGo();
  assert.equal(gone.src, undefined);
  assert.equal(s.requests.length, 2, "nothing is downloaded again");
  // A sharper edition of the same art takes the place without emptying it.
  s.loader.reset();
  assert.equal(s.loader.picture("sharper", ["kept"]), kept);
  s.visible(kept, true);
  assert.equal(kept.src, shown);
  s.finish(2);
  await turn();
  assert.notEqual(kept.src, shown);
  assert.equal(s.revoked.length, 2);
  s.loader.destroy();
  assert.equal(kept.src, undefined);
  assert.equal(s.revoked.length, 3);
});
