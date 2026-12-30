// What says it is out of reach while there is no connection, and what does not.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "../src/offline/limits.js"), "utf8"),
  ORIGIN = "https://site.example",
  WORDS = { net: "No connection", site: "Site is out", scans: "Scryfall is out" },
  later = () => new Promise((resolve) => setTimeout(resolve, 5));

function element({ needs, href } = {}) {
  const attributes = {},
    it = { dataset: needs === undefined ? {} : { needs }, checkVisibility: () => true };
  if (href) {
    const { protocol, origin, pathname, search, hash } = new URL(href, ORIGIN);
    Object.assign(it, { protocol, origin, pathname, search, hash });
  }
  it.getAttribute = (name) => attributes[name] ?? null;
  it.setAttribute = (name, value) => (attributes[name] = value);
  it.removeAttribute = (name) => delete attributes[name];
  it.closest = (selector) =>
    (selector === "[data-needs]" ? "needs" in it.dataset : "limited" in it.dataset) ? it : null;
  it.getBoundingClientRect = () => ({ left: 0, top: 50, width: 40, height: 20, bottom: 70 });
  return Object.assign(it, { attributes, limited: () => "limited" in it.dataset });
}
// A page with these controls, where the versions given here are kept.
function page(controls, { out = "", soon = "", versions = [], files = [], controller = {} } = {}) {
  const listeners = {},
    said = { textContent: "" },
    slip = Object.assign(element(), {
      isOpen: false,
      matches: () => slip.isOpen,
      showPopover: () => (slip.isOpen = true),
      hidePopover: () => (slip.isOpen = false),
      style: {},
    }),
    sign = {
      id: "connection",
      querySelector: (selector) => {
        const [, what] = /data-out="(\w*)"/.exec(selector) || [];
        return what === undefined ? { textContent: "Back" } : WORDS[what] && { textContent: WORDS[what] };
      },
    },
    Reconnect = {
      out,
      isNews: false,
      tellNow: () => {
        if (soon) change(soon);
        return Reconnect.out;
      },
    };
  const change = (now) => {
    Reconnect.out = now;
    listeners.connectionchange({ detail: { out: now } });
  };
  const Limits = vm.runInNewContext(`${SOURCE};Limits`, {
    Reconnect,
    URL,
    URLSearchParams,
    clearTimeout,
    setTimeout: () => 0,
    requestAnimationFrame() {},
    innerHeight: 800,
    location: new URL(`${ORIGIN}/guide`),
    navigator: { serviceWorker: { controller } },
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    caches: {
      keys: async () => ["proxy-mat-offline-files", ...versions.map((_, i) => `proxy-mat-offline-pages-${i}`)],
      open: async (name) => {
        if (name.endsWith("-files")) return { keys: async () => files.map((one) => ({ url: ORIGIN + one })) };
        const { turn, pages } = versions[name.split("-").at(-1)];
        return {
          match: async () => turn && { json: async () => ({ turn }) },
          keys: async () => pages.map((one) => ({ url: ORIGIN + one })),
        };
      },
    },
    document: {
      documentElement: { clientWidth: 1000 },
      body: { append() {} },
      getElementById: (id) => (id === "connection" ? sign : said),
      createElement: () => slip,
      querySelectorAll: (selector) => (selector.startsWith(".lang") ? [] : controls),
      addEventListener: (type, then) => (listeners[type] = then),
    },
    addEventListener: (type, then) => (listeners[type] = then),
  });
  const press = (target) => {
    let isHeld = false;
    listeners.click({ target, preventDefault: () => (isHeld = true), stopImmediatePropagation() {} });
    return isHeld;
  };
  return { Limits, change, press, said, slip };
}

test("each control waits only for what it needs, and comes back by itself", async () => {
  const net = element({ needs: "net" }),
    site = element({ needs: "site" }),
    scans = element({ needs: "scans" }),
    free = element({ needs: "" }),
    all = [net, site, scans, free],
    { change, said } = page(all);
  const limited = () => all.map((el) => el.limited());
  assert.deepEqual(limited(), [false, false, false, false]);
  for (const [out, marks] of [
    ["net", [true, true, true, false]],
    ["site", [false, true, false, false]],
    ["scans", [false, false, true, false]],
    ["", [false, false, false, false]],
  ]) {
    change(out);
    await later();
    assert.deepEqual(limited(), marks, out);
    assert.equal(said.textContent, WORDS[out] || "Back");
  }
  assert.deepEqual(net.attributes, {});
});

test("what is out of reach keeps what already described it", async () => {
  const it = element({ needs: "net" }),
    { change } = page([it]);
  it.setAttribute("aria-describedby", "hint");
  change("net");
  await later();
  assert.deepEqual(it.attributes, { "aria-describedby": "hint connection", "aria-disabled": "true" });
  change("");
  await later();
  assert.deepEqual(it.attributes, { "aria-describedby": "hint" });
});

test("only the links to pages that are not in the newest version are out of reach", async () => {
  const links = {
      "/guide": false, // the page itself
      "/precons": false,
      "/precons/": false,
      "/precons/seen": false,
      "/precons/other": true,
      "/precons/deck?id=Seen_ONE": false,
      "/precons/deck?id=Other_ONE": true,
      "/old": true,
      "/#precon=seen": true, // puts it on the table, which asks the server
      "/#lists": false,
      "https://elsewhere.example/": true,
      "mailto:a@site.example": false,
    },
    all = Object.keys(links).map((href) => element({ href })),
    versions = [
      { turn: 2, pages: ["/", "/precons", "/precons/seen", "/precons/deck"] },
      { turn: 1, pages: ["/old"] },
      { pages: ["/precons/other"] }, // still being kept
    ],
    { change } = page(all, { versions, files: ["/data/precons/Seen_ONE.json", "/fonts/a.woff2"] });
  change("net");
  // Nothing of the site fades before it is known what is here.
  assert.equal(all[4].limited(), false);
  await later();
  assert.deepEqual(Object.fromEntries(Object.keys(links).map((href, i) => [href, all[i].limited()])), links);
  change("scans");
  await later();
  assert.ok(all.every((el) => !el.limited()));
});

test("without the worker no other page of the site opens", async () => {
  const link = element({ href: "/precons" }),
    { change } = page([link], { controller: null, versions: [{ turn: 1, pages: ["/precons"] }] });
  change("site");
  await later();
  assert.equal(link.limited(), true);
});

test("a control out of reach does nothing and says why beside it", async () => {
  const it = element({ needs: "net" }),
    { change, press, slip } = page([it]);
  assert.equal(press(it), false);
  change("net");
  await later();
  assert.equal(press(it), true);
  assert.deepEqual([slip.isOpen, slip.textContent], [true, "No connection"]);
  change("");
  await later();
  assert.deepEqual([press(it), slip.isOpen], [false, false]);
});

test("touched in the first seconds, before it is told, it is held all the same", async () => {
  const it = element({ needs: "net" }),
    free = element();
  assert.equal(page([it, free], { soon: "net" }).press(free), false);
  assert.equal(page([it], { soon: "net" }).press(it), true);
  assert.equal(page([element({ needs: "site" })], { soon: "scans" }).press(element({ needs: "site" })), false);
});
