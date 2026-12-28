/* From one page to the next the same card keeps its place in sight: the cover that
 * leads to a deck becomes the card at the top of its page, and goes back to the
 * cover (styles/passage.css). Browsers without transitions between pages just open
 * the next one. */
(() => {
  const KEY = "proxy-mat-passage",
    calm = matchMedia("(prefers-reduced-motion: reduce)");
  let named = null;
  const name = (slot) => {
    if (named) named.style.viewTransitionName = "";
    named = slot;
    if (slot) slot.style.viewTransitionName = "card";
  };
  const isInView = (el) => {
    const { top, bottom, left, right, width } = el.getBoundingClientRect();
    return width > 0 && bottom > 0 && top < innerHeight && right > 0 && left < innerWidth;
  };
  // The card of a deck on this page: its own, or the cover that leads to it.
  function cardOf(path) {
    if (path === location.pathname) return document.querySelector(".deck-art .slot");
    return [...document.querySelectorAll("a[href] > .slot")].find(
      (slot) => slot.parentElement.pathname === path && isInView(slot),
    );
  }
  addEventListener("pageswap", (e) => {
    if (!e.viewTransition || calm.matches) return;
    // Going back the address is not told: then it is the card of this deck that goes.
    const to = e.activation?.entry?.url,
      path = to ? new URL(to).pathname : location.pathname,
      ahead = path !== location.pathname && cardOf(path),
      card = ahead || cardOf(location.pathname);
    if (!card || !isInView(card)) return;
    name(card);
    try {
      sessionStorage.setItem(KEY, JSON.stringify([Date.now(), ahead ? path : location.pathname]));
    } catch {}
  });
  // A page may be drawn before it was all read. The one before it stays on the screen
  // until the first screen of the next is there, so nobody sees half of it.
  const LONGEST = 800, // ms
    root = document.documentElement;
  function hold(since) {
    const isRead =
      document.readyState !== "loading" ||
      !!document.querySelector(
        root.dataset.view === "table" ? "[data-table-screen]" : "[data-first-screen]",
      ) ||
      performance.now() - since > LONGEST;
    root.classList.toggle("is-held", !isRead);
    if (!isRead) requestAnimationFrame(() => hold(since));
  }
  addEventListener("pagereveal", (e) => {
    if (e.viewTransition) hold(performance.now());
    // Left by the page before this one, a moment ago.
    let at, path;
    try {
      [at, path] = JSON.parse(sessionStorage.getItem(KEY)) || [];
      sessionStorage.removeItem(KEY);
    } catch {}
    if (!e.viewTransition || calm.matches || !path || Date.now() - at > 15000) return;
    const card = cardOf(path);
    if (!card || !isInView(card)) return;
    name(card);
    const free = () => name(null);
    e.viewTransition.finished.then(free, free);
  });
  // A page kept by the browser comes back without the name.
  addEventListener("pagehide", () => name(null));
})();
