/* Goes in the place of worker.js to take it off the browsers of people: OFFLINE=0 on the
 * server (docs/architecture.md). It answers nothing, erases the copies of the site and
 * takes itself away. The decks live elsewhere and stay. */
"use strict";
addEventListener("install", () => skipWaiting());
addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith("proxy-mat-offline-")) await caches.delete(name);
      for (const page of await clients.matchAll({ type: "window", includeUncontrolled: true }))
        page.postMessage({ type: "removed" });
      await registration.unregister();
    })(),
  );
});
