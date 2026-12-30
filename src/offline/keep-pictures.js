"use strict";

/* Keeps the scans of the saved decks, for them to open and print without a connection, and
 * asks for what draws a card that was changed (offline/worker.js).
 * The decks on the table come first and then the last ones changed, up to a limit: what
 * leaves to make room is always of the deck nobody touched for longest. */
const KeptPictures = (() => {
  const STORE = "proxy-mat-offline-pictures",
    MOST = 800, // about 110 MB, or ten Commander decks
    SIZE = 150e3, // bytes of a large scan, on the safe side
    CALM = 5000, // ms after the last change
    AT_A_TIME = 2;
  let timer = 0,
    isAsked = false,
    hasTools = false, // asked for once in each page
    limit = MOST; // less once the browser said there is no more space

  // How many fit. A browser short of space keeps fewer, and never the last of it.
  async function room(kept) {
    const { quota, usage } = (await navigator.storage?.estimate?.().catch(() => null)) || {};
    if (!quota) return limit;
    return Math.max(0, Math.min(limit, kept + Math.floor((quota * 0.5 - usage) / SIZE)));
  }
  // The cards of the horde, for who has played against it: every game brings others of them.
  function ofHorde() {
    try {
      return JSON.parse(localStorage.getItem("proxy-mat-horde-cards")).map(
        ({ id }) => `https://cards.scryfall.io/normal/front/${id[0]}/${id[1]}/${id}.jpg`,
      );
    } catch {
      return [];
    }
  }
  async function wanted(most) {
    const urls = new Set([CARD_BACK_URL]),
      add = (deck) => {
        for (const card of deck?.cards || [])
          for (const url of card.prints?.length ? cardImageUrls(card) : []) if (url) urls.add(url);
      };
    SessionUI.decks().forEach(add);
    const rows = await ProxyStorage.list("decks");
    rows.sort((a, b) => b.updated - a.updated);
    for (const { id } of rows) {
      if (urls.size >= most) break;
      add((await ProxyStorage.get("decks", id))?.deck);
    }
    for (const url of ofHorde()) urls.add(url);
    return [...urls].slice(0, most);
  }
  // Data that is paid for is not spent on what the person may never need.
  const isPaid = () => navigator.connection?.saveData || navigator.connection?.type === "cellular";

  async function keep() {
    const pictures = await caches.open(STORE),
      kept = new Set((await pictures.keys()).map(({ url }) => url)),
      list = await wanted(await room(kept.size)),
      inUse = new Set(list);
    for (const url of kept) if (!inUse.has(url)) await pictures.delete(url);
    const missing = isPaid() ? [] : list.filter((url) => !kept.has(url));
    let failures = 0;
    async function next() {
      // What the person asked for has the connection to itself.
      while (missing.length && failures < 3 && !isAsked && !PdfJob.running) {
        const url = missing.shift();
        try {
          const response = await fetch(url, { priority: "low" });
          // The worker may have answered with a smaller one.
          if (!response.ok || response.url !== url || !/^image\//.test(response.headers.get("Content-Type")))
            throw Error(url);
          await pictures.put(url, response);
          failures = 0;
        } catch (error) {
          if (error.name === "QuotaExceededError") {
            // The ones of the older decks make room, first of all for the decks themselves.
            limit = Math.floor((list.length - missing.length) * 0.7);
            missing.length = 0;
            for (const old of list.slice(limit)) await pictures.delete(old);
          } else failures++;
        }
      }
    }
    await Promise.all(Array.from({ length: AT_A_TIME }, next));
    if (missing.length && PdfJob.running) soon();
    if (hasTools || isPaid() || failures) return;
    hasTools = true;
    navigator.serviceWorker.controller?.postMessage({
      type: "tools",
      symbols: [...CardSymbols.USUAL, ...CardSymbols.GROUPS.flat()].map((code) => CardSymbols.pictureOf(code)),
    });
  }
  // Whether all of these can be had while Scryfall does not answer.
  async function areHere(urls) {
    const pictures = await caches.open(STORE).catch(() => null),
      left = [...urls].filter((url) => /^https:/.test(url));
    let isAll = true;
    async function next() {
      while (left.length && isAll) {
        const url = left.shift();
        if (await pictures?.match(url)) continue;
        // The browser may have it all the same, in another size too (worker.js).
        const answer = await fetch(url, { signal: AbortSignal.timeout(4000) }).catch(() => null);
        answer?.body?.cancel();
        if (!answer?.ok) isAll = false;
      }
    }
    await Promise.all(Array.from({ length: 6 }, next));
    return isAll;
  }
  function soon() {
    isAsked = true;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (!navigator.serviceWorker?.controller || !navigator.locks) return;
      await SessionUI.ready;
      // One tab at a time. The other one looks again at its next change.
      navigator.locks
        .request(STORE, { ifAvailable: true }, (lock) => {
          if (!lock) return;
          isAsked = false;
          return keep();
        })
        .catch((error) => console.warn("Pictures:", error));
    }, CALM);
  }
  document.addEventListener("deckhistorychange", soon);
  navigator.serviceWorker?.addEventListener("controllerchange", soon);
  addEventListener("load", soon);
  addEventListener("online", soon);
  return { soon, areHere };
})();
