"use strict";

/* What failed for want of a connection tries again by itself. The button that tries it
 * stays there for who cannot wait, and is the one pressed here: once the server answers,
 * and only while it is still on the screen. */
const Reconnect = (() => {
  const RESTS = [2, 5, 15, 30, 60], // seconds, longer each time in a row it fails
    LOOKS = [2, 3, 5, 8, 10, 15], // seconds between looks at a server that is out
    CALM = 120000; // ms with no failure for the rests to start over
  const waiting = new Set();
  let timer = 0,
    failures = 0,
    looks = 0,
    last = 0;
  const isThere = (button) => button.isConnected && !button.disabled && button.checkVisibility();
  const step = (list, n) => list[Math.min(n, list.length - 1)] * 1000;
  const rest = (n) => step(RESTS, n);

  // Lost, too slow, refused for now or answered by a server in trouble. What was not
  // found, or is wrong, does not get better by asking again.
  function isLost(error) {
    if (["offline", "down", "many", "source_unavailable", "rate_limited"].includes(error?.code)) return true;
    return (
      error?.name === "TimeoutError" ||
      /failed to fetch|networkerror|load failed|timed? ?out|^HTTP (429|5\d\d)$/i.test(String(error?.message || error))
    );
  }
  async function answers() {
    if (navigator.onLine === false) return false;
    try {
      return (await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(8000) })).ok;
    } catch {
      return false;
    }
  }
  async function look() {
    timer = 0;
    for (const button of waiting) if (!isThere(button)) waiting.delete(button);
    if (!waiting.size) return;
    if (!(await answers())) return plan(step(LOOKS, looks++));
    looks = 0;
    const ready = [...waiting].filter(isThere);
    waiting.clear();
    for (const button of ready) button.click();
  }
  function plan(ms) {
    clearTimeout(timer);
    timer = setTimeout(look, ms);
  }
  function waits(button) {
    const now = Date.now();
    // Several that fail together are one failure.
    if (now - last > CALM) failures = 0;
    else if (now - last > 500) failures++;
    last = now;
    waiting.add(button);
    if (!timer) plan(rest(failures));
  }
  const forget = (button) => waiting.delete(button);
  addEventListener("online", () => waiting.size && plan(300));
  document.addEventListener("visibilitychange", () => !document.hidden && waiting.size && plan(300));
  return { waits, forget, isLost, rest };
})();
