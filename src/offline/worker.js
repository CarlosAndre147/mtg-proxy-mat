/* The service worker: opens the site when there is no connection, or the server is out.
 *
 * With a connection every page comes from the network, as if this file was not here. A
 * version of the site is the pages in scripts/offline.cjs with every file they name. It
 * is kept whole or not at all, and only a whole one is ever opened. Files carry the hash
 * of their content in the name, so one of them never answers for another.
 *
 * Nothing of /api or of the page of numbers passes through here. To take this off the
 * browsers of people, see "Without a connection" in docs/architecture.md. */
"use strict";

// Filled by scripts/offline.cjs: { id, files, plain, used, langs: { pt: { pages, files } },
// tools: { id, letters, files }, moved: { "old-precon": "new-precon#printing" } }
const BUILD = {};

const NAME = "proxy-mat-offline-",
  VERSION = `${NAME}pages-`, // one for each version: its pages, and files without a hash
  FILES = `${NAME}files`, // those with a hash, shared by the versions
  PICTURES = `${NAME}pictures`, // scans of the saved decks (keep-pictures.js)
  STATE = `${NAME}state`,
  WHOLE = "/whole", // the note that says a version is complete
  LANGUAGES = "/languages",
  VISITED = "/visited", // the precons opened last
  TOOLS = "/tools", // which ones are kept
  PATIENCE = 4000, // ms given to the network when the page is kept
  PICTURE = 2000, // the same for an icon, a scan or a piece of a card
  LOOK = 2000, // ms given to the storage of the browser: stuck, it must not hold a page
  LIMIT = 30000, // ms for any answer, after which the request goes on without this file
  ANSWER = 1500, // ms given to an open page to say which files it uses
  MOST = 20, // precons kept
  HASHED = /\.[0-9a-f]{10}\.\w+$/,
  PRECON = /^(?:\/[a-z]{2})?\/precons\/[\w-]+$/,
  // Kept the first time they are used, and not before.
  WHEN_USED = /^\/(?:(?:covers|fonts|img|data)\/|play-\w+\.)/,
  SCANS = /^https:\/\/(?:cards|backs)\.scryfall\.io\//,
  SYMBOLS = /^https:\/\/svgs\.scryfall\.io\/card-symbols\//;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  // What is kept, or nothing when the storage fails or takes too long.
  look = (search) => Promise.race([search().catch(() => null), wait(LOOK)]),
  alone = (work, what = "work") => navigator.locks.request(NAME + what, work),
  note = (value) => new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" } }),
  read = async (cache, key) => (await cache.match(key))?.json();

/* ---- Keeping a version ---- */

const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

// Only what the page needs to know goes along: without `Vary`, a copy answers whoever asks.
function copyOf(response, body) {
  const headers = new Headers();
  for (const name of ["Content-Type", "Referrer-Policy", "X-Content-Type-Options"])
    if (response.headers.has(name)) headers.set(name, response.headers.get(name));
  return new Response(body, { headers });
}
async function take(path, options) {
  const response = await fetch(path, options);
  if (!response.ok || response.redirected) throw Error(`${path}: ${response.status}`);
  return response;
}
// Puts an answer away after making sure it is what was asked for: the network of a hotel
// answers everything with a page of its own.
async function keepAnswer(cache, key, response) {
  const body = await response.arrayBuffer(),
    hash = HASHED.test(key) && hex(await crypto.subtle.digest("SHA-256", body)).slice(0, 10);
  if (hash ? !key.includes(`.${hash}.`) : /html/.test(response.headers.get("Content-Type")))
    throw Error(`${key}: other content`);
  await cache.put(key, copyOf(response, body));
}
async function keepFile(files, name) {
  const path = `/${name}`;
  if (!(await files.match(path))) await keepAnswer(files, path, await take(path));
}
// Behind an answer that is already on its way to the page.
function keepBehind(event, key, answer) {
  const copy = answer.clone();
  event.waitUntil(
    caches
      .open(FILES)
      .then((files) => keepAnswer(files, key, copy))
      .catch(() => {}),
  );
}
// A new version may be published while this one is being kept. Its pages name other
// files, and then this one is given up: the browser finds the new one right after.
async function keepPage(pages, path, known, answer) {
  const response = answer || (await take(path, { cache: "no-cache" })),
    html = await response.text(),
    named = html.match(/[\w./-]+\.[0-9a-f]{10}\.(?:js|css|woff2)\b/g) || [];
  if (!/<\/html>\s*$/.test(html) || !named.length) throw Error(`${path}: not a page of the site`);
  const other = named.find((name) => !known.has(name.replace(/^\//, "")));
  if (other) throw Error(`${path}: ${other} is of another version`);
  await pages.put(path, copyOf(response, html));
}
async function each(list, work, atATime = 6) {
  const left = [...list];
  await Promise.all(
    Array.from({ length: atATime }, async () => {
      while (left.length) await work(left.shift());
    }),
  );
}
async function chosenLanguages() {
  const chosen = (await read(await caches.open(STATE), LANGUAGES)) || [],
    known = chosen.filter((lang) => BUILD.langs[lang]);
  return known.length ? known : ["en"];
}
async function keepVersion({ isArriving = false } = {}) {
  const langs = await chosenLanguages(),
    pages = await caches.open(VERSION + BUILD.id),
    files = await caches.open(FILES),
    done = (await read(pages, WHOLE)) || { langs: [] },
    parts = langs.filter((lang) => !done.langs.includes(lang)).map((lang) => BUILD.langs[lang]),
    last = Math.max(0, ...(await versions()).map((v) => v.turn)),
    // Counted and not timed, as the clock of the device may be wrong. A version published
    // again after another, when a deploy is undone, comes to the front.
    turn = done.turn && (!isArriving || done.turn === last) ? done.turn : last + 1;
  if (!parts.length && turn === done.turn) return;
  const names = [...BUILD.files, ...parts.flatMap((part) => part.files)],
    known = new Set([...names, ...BUILD.used]);
  await each(names, (name) => keepFile(files, name));
  await each(BUILD.plain, async (name) => keepAnswer(pages, `/${name}`, await take(`/${name}`)));
  await each(new Set(["/", ...parts.flatMap((part) => part.pages)]), (path) => keepPage(pages, path, known), 3);
  // What was used of another version is wanted of this one too.
  const plainName = (path) => path.replace(/\.[0-9a-f]{10}(?=\.\w+$)/, ""),
    usedBefore = new Set((await files.keys()).map(({ url }) => plainName(new URL(url).pathname)));
  await each(
    BUILD.used.filter((name) => usedBefore.has(plainName(`/${name}`))),
    (name) => keepFile(files, name).catch(() => {}),
  );
  await pages.put(
    WHOLE,
    note({
      langs: [...new Set([...done.langs, ...langs])],
      files: [...new Set([...(done.files || []), ...names, ...BUILD.used])],
      turn,
    }),
  );
}

// What the page used before this file could see it asked for: on a first visit somebody may
// be playing by the time the worker is here.
const keepUsed = async (paths) => {
  const files = await caches.open(FILES),
    known = new Set(BUILD.used);
  await each(
    paths.map((path) => path.slice(1)).filter((name) => known.has(name)),
    (name) => keepFile(files, name).catch(() => {}),
  );
};

// The whole versions there are, the newest first.
async function versions() {
  const found = [];
  for (const name of await caches.keys()) {
    if (!name.startsWith(VERSION)) continue;
    const pages = await caches.open(name),
      whole = await read(pages, WHOLE);
    if (whole) found.push({ name, pages, ...whole });
  }
  return found.sort((a, b) => b.turn - a.turn);
}

/* ---- What is kept because the person used it, or may need it ---- */

// A precon that was opened goes along with the version it belongs to.
const keepVisited = (path, answer) =>
  alone(async () => {
    const state = await caches.open(STATE),
      before = (await read(state, VISITED)) || [],
      list = [path, ...before.filter((other) => other !== path)].slice(0, MOST),
      [newest] = await versions();
    await state.put(VISITED, note(list));
    if (!newest) return;
    for (const other of before) if (!list.includes(other)) await newest.pages.delete(other);
    await keepPage(newest.pages, path, new Set(newest.files), answer);
  }, "visited");
// A new version starts without them.
const followVisited = () =>
  alone(async () => {
    const state = await caches.open(STATE),
      list = (await read(state, VISITED)) || [],
      [newest] = await versions(),
      gone = new Set();
    if (!newest) return;
    await each(
      list,
      async (path) => {
        if (await newest.pages.match(path)) return;
        const answer = await fetch(path, { cache: "no-cache" }).catch(() => null);
        if (answer?.ok && !answer.redirected)
          await keepPage(newest.pages, path, new Set(newest.files), answer).catch(() => {});
        else if (answer?.redirected || answer?.status === 404) gone.add(path);
      },
      2,
    );
    if (gone.size) await state.put(VISITED, note(list.filter((path) => !gone.has(path))));
  }, "visited");

// The letters, the pieces of the frames and the symbols: any card can be changed without
// a connection, and one changed before this file was here is drawn whole.
const keepTools = (symbols) =>
  alone(async () => {
    const files = await caches.open(FILES),
      state = await caches.open(STATE),
      isSame = (await read(state, TOOLS)) === BUILD.tools.id;
    await each(BUILD.tools.letters, (name) => keepFile(files, name));
    await each(BUILD.tools.files, async (name) => {
      const path = `/${name}`;
      if (!isSame || !(await files.match(path))) await keepAnswer(files, path, await take(path, { cache: "no-cache" }));
    });
    await each(symbols, async (url) => {
      if (SYMBOLS.test(url) && !(await files.match(url)))
        await keepAnswer(files, url, await take(url, { credentials: "omit" }));
    });
    await state.put(TOOLS, note(BUILD.tools.id));
  }, "tools");

/* ---- Throwing away the old ones ---- */

// The files the open pages are made of. Null when one of them does not say.
async function filesInUse() {
  const open = await clients.matchAll({ type: "window", includeUncontrolled: true }),
    told = await Promise.all(
      open.map(
        (page) =>
          new Promise((resolve) => {
            const { port1, port2 } = new MessageChannel();
            port1.onmessage = ({ data }) => resolve(data);
            page.postMessage({ type: "which-files" }, [port2]);
            setTimeout(resolve, ANSWER, null);
          }),
      ),
    );
  return told.every(Array.isArray) ? told.flat() : null;
}
// An open page may still ask for a file of the version it came from, so that version
// stays until the page is gone.
async function tidy() {
  const names = (await caches.keys()).filter((name) => name.startsWith(VERSION)),
    [newest, ...older] = names.length > 1 ? await versions() : [];
  if (!newest) return;
  const inUse = await filesInUse(),
    ofNewest = new Set(newest.files),
    isOver = !!inUse && inUse.every((name) => ofNewest.has(name)),
    // Pages nobody closes do not hold more than these.
    staying = isOver ? [newest] : [newest, ...older.slice(0, 3)],
    kept = new Set(staying.map((v) => v.name)),
    wanted = new Set(staying.flatMap((v) => v.files));
  for (const name of names) if (!kept.has(name)) await caches.delete(name);
  const files = await caches.open(FILES);
  for (const { url } of await files.keys()) {
    const { pathname } = new URL(url);
    if (HASHED.test(pathname) && !wanted.has(pathname.slice(1))) await files.delete(url);
  }
}

/* ---- Answering ---- */

const cutEnd = (path) => path.replace(/(?!^)\/+$/, "");
const keptPage = (path) =>
  look(async () => {
    const [newest] = await versions();
    return newest?.pages.match(cutEnd(path));
  });
// The page is told that it came from here (app/reconnect.js).
const fromHere = async (page, status = 200) =>
  new Response((await page.text()).replace("<html", "<html data-kept"), { status, headers: page.headers });
// What opens in the place of a page that is not kept, in the language of its address.
const noPage = (path) =>
  look(async () => {
    const [newest] = await versions();
    if (!newest) return null;
    const asked = /^\/([a-z]{2})(?:\/|$)/.exec(path)?.[1] || "en",
      lang = newest.langs.includes(asked) ? asked : newest.langs[0],
      page = await newest.pages.match(lang === "en" ? "/offline" : `/${lang}/offline`);
    return page && fromHere(page, 503);
  });
// Where the server would send who asks for an address in one of its other forms, or for
// a precon that has another one now.
function homeOf(path) {
  const clean = cutEnd(path.replace(/(?:\/index)?(?:\.html)?$/, "")) || "/",
    [, start, name] = /^(.*\/precons\/)([\w-]+)$/.exec(clean) || [],
    now = name && Object.hasOwn(BUILD.moved, name) && BUILD.moved[name];
  return now ? start + now : clean;
}
// What is kept for an address.
const keptFor = (path, search) =>
  look(async () => {
    const home = homeOf(path),
      page = await keptPage(home.split("#")[0]);
    if (!page) return null;
    if (home !== path) {
      const to = new URL(home, location.origin);
      to.search = search;
      return Response.redirect(to.href, 302);
    }
    return fromHere(page);
  });
// One of the pages every version has.
const isOfAll = (path) => Object.values(BUILD.langs).some(({ pages }) => pages.includes(path));
async function openPage(event, path, search) {
  const asked = (async () => (await event.preloadResponse) || fetch(event.request))().catch(() => null);
  let answer = await Promise.race([asked, wait(PATIENCE).then(() => "slow")]);
  if (answer === "slow") {
    const kept = await keptFor(path, search);
    if (kept) return kept;
    answer = await asked;
  }
  if (answer && answer.status < 500) {
    if (PRECON.test(path) && answer.status === 200 && !isOfAll(path))
      event.waitUntil(keepVisited(path, answer.clone()).catch(() => {}));
    return answer;
  }
  return (await keptFor(path, search)) || (await noPage(path)) || answer || Response.error();
}

async function openFile(event, path) {
  const inFiles = async () => (await caches.open(FILES)).match(path),
    kept = HASHED.test(path) && (await look(inFiles));
  if (kept) return kept;
  const last = async () => (await keptPage(path)) || (await look(inFiles)),
    asked = (async () => {
      const answer = await fetch(event.request);
      if (WHEN_USED.test(path) && answer.status === 200) keepBehind(event, path, answer);
      if (answer.status < 500) return answer;
      throw Error(`${path}: ${answer.status}`);
    })();
  // Behind a network that does not answer, an icon would hold the page for as long.
  const soon = await Promise.race([asked.catch(() => null), wait(PICTURE)]);
  return soon || (await last()) || asked;
}

// The large scan of a saved deck also serves where a smaller one was asked for. Where it is
// not kept the one the page showed may still be with the browser: less sharp, and there.
async function openScan(event, url) {
  const find = (key, options) => look(async () => (await caches.open(PICTURES)).match(key, options)),
    kept = await find(url.href);
  if (kept) return kept;
  const asked = fetch(event.request)
      .then((answer) => (answer.type === "opaque" || answer.status < 500 ? answer : null))
      .catch(() => null),
    large = url.origin + url.pathname.replace(/^\/(?:small|normal)\//, "/large/"),
    soon = await Promise.race([asked, wait(PICTURE)]),
    found = soon || (await find(large, { ignoreSearch: true })) || (await asked);
  if (found || !url.pathname.startsWith("/large/")) return found || Response.error();
  const { mode, credentials } = event.request;
  return fetch(url.href.replace("/large/", "/normal/"), { mode, credentials, cache: "force-cache" }).catch(() =>
    Response.error(),
  );
}
async function openSymbol(event, url) {
  const kept = await look(async () => (await caches.open(FILES)).match(url.href));
  if (kept) return kept;
  const answer = await fetch(url.href, { mode: "cors", credentials: "omit" });
  if (answer.ok) keepBehind(event, url.href, answer);
  return answer;
}

addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.headers.has("range")) return;
  const url = new URL(request.url),
    path = url.pathname,
    // Whatever goes wrong here, the request is made as if this was not in the way. Taking
    // long counts: browsers look for a new worker once a page has opened, so one that never
    // answers could not be replaced nor taken off.
    answer = (work) => {
      const without = () => fetch(request);
      event.respondWith(Promise.race([work.catch(without), wait(LIMIT).then(without)]));
    };
  // Asked for only to know whether Scryfall answers (app/reconnect.js).
  if (SCANS.test(url.href)) return request.cache === "no-store" ? undefined : answer(openScan(event, url));
  if (SYMBOLS.test(url.href)) return answer(openSymbol(event, url));
  if (url.origin !== location.origin) return;
  if (request.mode === "navigate") {
    if (!/^\/(api\/|stats$)|\.(?!html$)\w+$/.test(path)) answer(openPage(event, path, url.search));
    // The browser has already asked for it, ahead of this. Left alone it would ask again,
    // and a sign-in that arrives twice is refused the second time.
    else if (event.preloadResponse)
      event.respondWith(Promise.resolve(event.preloadResponse).then((asked) => asked || fetch(request)));
  } else if (path.startsWith("/api/")) return;
  else if (HASHED.test(path) || WHEN_USED.test(path) || BUILD.plain.includes(path.slice(1)))
    answer(openFile(event, path));
});

/* ---- Its life ---- */

addEventListener("install", (event) => {
  // It takes over at once: a page opened from an older version finds its files all the same.
  event.waitUntil(alone(() => keepVersion({ isArriving: true })).then(() => skipWaiting()));
});
addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await registration.navigationPreload?.enable();
      await clients.claim();
    })(),
  );
});
addEventListener("message", (event) => {
  if (event.data?.type === "settle")
    event.waitUntil(
      alone(() => keepVersion())
        .then(() => keepUsed(event.data.used || []))
        .then(() => alone(tidy))
        .then(followVisited)
        .catch(() => {}),
    );
  if (event.data?.type === "tools") event.waitUntil(keepTools(event.data.symbols).catch(() => {}));
});
