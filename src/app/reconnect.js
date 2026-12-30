"use strict";

/* Knows whether there is a connection, and tries again by itself what failed for want of
 * one. The button that tries it stays there for who cannot wait, and is the one pressed
 * here: once the server answers, and only while it is still on the screen.
 *
 * `Reconnect.out` says what does not answer: "net" when nothing does, "site" when only our
 * server is out and "scans" when only Scryfall is. The page has it in `data-out` on the
 * root, and hears of it by "connectionchange". What the browser says of its own connection
 * is only a reason to look, as a network that leads nowhere counts as one. A picture that
 * did not come is asked for again as well, and "picturesback" tells whoever keeps more of
 * them than the page shows. What takes a few
 * seconds, as a deploy does, is not told unless somebody touches what needs it. */
const Reconnect = (() => {
  const RESTS = [2, 5, 15, 30, 60], // seconds, longer each time in a row it fails
    LOOKS = [2, 3, 5, 8, 10, 15], // seconds between looks at a server that is out
    CALM = 120000, // ms with no failure for the rests to start over
    TELL = 6000, // ms out before the page says so
    GLANCE = 60000, // ms an answer is good for
    // How each browser says that nothing came. Behind the service worker Safari says it in another way.
    NO_ANSWER = /failed to fetch|networkerror|load failed|service worker is an error|respondwith/i,
    KEPT = "proxy-mat-out", // of this tab: the next page opens already knowing
    SCRYFALL = [
      "https://cards.scryfall.io/small/front/b/d/bd8fa327-dd41-4737-8f19-2cf5eb1f7cdd.jpg",
      "https://api.scryfall.com/",
    ];
  const root = document.documentElement || { dataset: {} },
    isKept = "kept" in root.dataset, // opened by the service worker, for want of an answer
    hidden = new WeakSet(), // pictures that are missing, and say nothing
    waiting = new Set();
  let timer = 0,
    isLooking = false,
    failures = 0,
    looks = 0,
    last = 0,
    out = root.dataset.out || "", // from the head of the page
    since = out ? 1 : 0, // when it was first seen out
    found = out, // the same as `out`, before it is told
    isAsked = false, // look even with nothing waiting
    isScanLost = out === "scans",
    seen = Date.now(), // when the server last answered
    scanSeen = 0;
  const isThere = (button) => button.isConnected && !button.disabled && button.checkVisibility();
  // What it needs is still out (offline/limits.js).
  const isHeld = (button) => "limited" in (button.dataset || {});
  const step = (list, n) => list[Math.min(n, list.length - 1)] * 1000;
  const rest = (n) => step(RESTS, n);

  // Lost, too slow, refused for now or answered by a server in trouble. What was not
  // found, or is wrong, does not get better by asking again.
  function isLost(error) {
    if (["offline", "down", "many", "source_unavailable", "rate_limited"].includes(error?.code)) return true;
    const text = String(error?.message || error);
    return (
      error?.name === "TimeoutError" || NO_ANSWER.test(text) || /timed? ?out|^HTTP (429|5\d\d)$/i.test(text)
    );
  }
  const ask = (url, options) =>
    fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000), ...options }).catch(() => null);
  // Whether each part of Scryfall answers.
  const scryfall = () => Promise.all(SCRYFALL.map(async (url) => !!(await ask(url, { mode: "no-cors" }))));
  async function find() {
    const site = await ask("/api/health");
    if (site?.ok) {
      seen = Date.now();
      return isScanLost && (await scryfall()).includes(false) ? "scans" : "";
    }
    return site || (await scryfall()).includes(true) ? "site" : "net";
  }
  function tell(now) {
    if (now === out) return;
    out = now;
    if (now) root.dataset.out = now;
    else delete root.dataset.out;
    try {
      if (now) sessionStorage.setItem(KEPT, now);
      else sessionStorage.removeItem(KEPT);
    } catch {}
    // A worker has no page to tell.
    document.dispatchEvent?.(new CustomEvent("connectionchange", { detail: { out } }));
  }
  // A browser never asks again for a picture that did not come.
  function askPictures(pictures) {
    for (const img of pictures) {
      const src = img.getAttribute("src");
      if (!img.complete || img.naturalWidth || !src || !/^https?:/.test(img.src)) continue;
      img.classList.remove("is-failed");
      // Hidden, one that loads late would never load.
      if (hidden.delete(img)) img.hidden = false;
      img.removeAttribute("src");
      img.src = src;
    }
  }
  function picturesBack() {
    askPictures(document.images || []);
    document.dispatchEvent?.(new Event("picturesback"));
  }
  // A picture that says nothing when it is missing leaves its place to what is under it,
  // and stays there to be asked for again.
  function hideMissing(img) {
    img.addEventListener("error", () => {
      hidden.add(img);
      img.hidden = true;
    });
  }
  async function look() {
    timer = 0;
    for (const button of waiting) if (!isThere(button)) waiting.delete(button);
    if (isLooking || (!waiting.size && !isAsked && (!since || document.hidden))) return;
    isLooking = true;
    isAsked = false;
    const before = found,
      now = (found = await find());
    isLooking = false;
    if (now) {
      since ||= Date.now();
      // A page that did not come has already waited.
      const wait = isKept && now === "net" ? 0 : since + TELL - Date.now();
      if (wait <= 0) tell(now);
      plan(Math.min(step(LOOKS, looks++), wait > 0 ? wait : Infinity));
      // Only our server is still out: the pictures are not of it.
      if (now === "site" && before !== now) picturesBack();
      if (now !== "scans") return;
    } else {
      // What fails from here on is news.
      if (since) scanSeen = 0;
      since = looks = 0;
      isScanLost = false;
      tell("");
      picturesBack();
    }
    const ready = [...waiting].filter((button) => isThere(button) && !isHeld(button));
    for (const button of waiting) if (!isHeld(button)) waiting.delete(button);
    for (const button of ready) button.click();
  }
  // Told already on a page before this one of the same tab.
  let isNews = false;
  try {
    isNews = !!out && !sessionStorage.getItem(KEPT);
    if (isNews) sessionStorage.setItem(KEPT, out);
  } catch {}
  function plan(ms) {
    clearTimeout(timer);
    timer = setTimeout(look, ms);
  }
  // Somebody is touching what needs the network: what is known is told now.
  function tellNow() {
    if (since && found) tell(found);
    return out;
  }
  function lookNow() {
    if (isLooking || since) return;
    isAsked = true;
    plan(0);
  }
  // Something did not come. What waits has its own time to be tried again.
  const doubt = () => (timer && waiting.size) || lookNow();
  // Something of Scryfall did not come. One picture that is missing there says nothing of it.
  function doubtScans() {
    if (isScanLost || Date.now() - scanSeen < GLANCE) return;
    scanSeen = Date.now();
    isScanLost = true;
    doubt();
  }
  // Whoever has the site kept finds out before touching what needs the network.
  function glance() {
    if (!globalThis.navigator.serviceWorker?.controller || Date.now() - seen < GLANCE) return;
    seen = Date.now();
    doubt();
  }
  function waits(button) {
    const now = Date.now();
    // Several that fail together are one failure.
    if (now - last > CALM) failures = 0;
    else if (now - last > 500) failures++;
    last = now;
    waiting.add(button);
    if (!timer && !isLooking) plan(rest(failures));
  }
  const forget = (button) => waiting.delete(button);
  const again = () => (waiting.size || since) && plan(300);
  addEventListener("online", again);
  addEventListener("offline", lookNow);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    again();
    glance();
  });
  document.addEventListener("pointerdown", glance, { capture: true, passive: true });
  document.addEventListener("focusin", glance);
  document.addEventListener(
    "error",
    ({ target }) => /^https:\/\/(cards|backs)\.scryfall\.io\//.test(target?.src) && doubtScans(),
    true,
  );
  if (out || isKept) {
    isAsked = true;
    plan(0);
  }
  return {
    NO_ANSWER,
    waits,
    forget,
    isLost,
    rest,
    tellNow,
    doubt,
    doubtScans,
    isNews,
    askPictures,
    hideMissing,
    get out() {
      return out;
    },
  };
})();
