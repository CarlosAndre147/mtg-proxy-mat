/* Keeps the site in the browser of whoever has decks, so that it opens without a
 * connection (offline/worker.js). Who only came to read a page downloads nothing. */
(() => {
  "use strict";
  const address = document.getElementById("loads")?.dataset.keeper,
    workers = navigator.serviceWorker,
    REST = "proxy-mat-offline-rest",
    DAY = 864e5,
    CALM = 3000; // ms after the page is ready, or the last change to a deck
  if (!address || !workers || !navigator.locks || !globalThis.caches || !globalThis.crypto?.subtle) return;

  const read = (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const hasDecks = () => Number(read("proxy-mat-has-decks")) > 0 || Number(read("proxy-mat-has-saved")) > 0;

  // The files this page asked for while there was no worker to see them go by.
  const used = new Set();
  new PerformanceObserver((list) => {
    if (workers.controller) return;
    for (const { name } of list.getEntries())
      if (name.startsWith(location.origin)) used.add(new URL(name).pathname);
  }).observe({ type: "resource", buffered: true });

  // The last two languages the person used, the current one first.
  async function chooseLanguage() {
    const lang = /^\/([a-z]{2})(?:\/|$)/.exec(location.pathname)?.[1] || "en",
      state = await caches.open("proxy-mat-offline-state"),
      before = (await (await state.match("/languages"))?.json()) || [];
    if (before[0] !== lang)
      await state.put(
        "/languages",
        new Response(JSON.stringify([lang, ...before.filter((l) => l !== lang)].slice(0, 2))),
      );
  }
  async function keep() {
    const registration = await workers.getRegistration();
    if (!registration) {
      const isResting = Date.now() - Number(read(REST)) < DAY;
      if (!hasDecks() || isResting || navigator.connection?.saveData) return;
    }
    await chooseLanguage();
    if (!registration) await workers.register(address, { updateViaCache: "none" });
    (await workers.ready).active.postMessage({ type: "settle", used: [...used] });
    used.clear();
  }
  let timer = 0;
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => keep().catch((error) => console.warn("Offline:", error)), CALM);
  };

  workers.addEventListener("message", ({ data, ports }) => {
    if (data?.type === "which-files")
      ports[0].postMessage(
        [...document.querySelectorAll("script[src], link[rel=stylesheet]")].map((el) =>
          new URL(el.src || el.href).pathname.slice(1),
        ),
      );
    // Taken off by the server: it is not asked for again right away.
    if (data?.type === "removed")
      try {
        localStorage.setItem(REST, Date.now());
      } catch {}
  });
  workers.startMessages();
  document.addEventListener("deckhistorychange", soon);
  if (document.readyState === "complete") soon();
  else addEventListener("load", soon);
})();
