"use strict";

/* ------------------------------------------------------------
 * The answers a load already had. While one is running they are
 * kept, so the page that goes on with it asks for none again
 * (core/loads.js throws them away with the last load)
 * ---------------------------------------------------------- */

globalThis.Answers = (() => {
  const STORE = "proxy-mat-answers";
  const saving = new Set();
  let running = 0,
    store = null;
  const isOn = () => running > 0 && !!globalThis.caches && !!globalThis.crypto?.subtle;
  // What is asked in the body of a request goes into the name of its answer.
  async function nameOf(url, opts) {
    const text = String(url) + "\n" + (opts?.body || ""),
      bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
    return "/answer/" + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  const open = () => (store ||= caches.open(STORE));
  async function find(url, opts) {
    if (!isOn()) return null;
    try {
      return (await (await open()).match(await nameOf(url, opts))) || null;
    } catch {
      return null;
    }
  }
  // The answer, from here or from where it comes.
  async function ask(url, opts) {
    const known = await find(url, opts);
    if (known) return known;
    const answer = await fetch(url, opts);
    if (isOn() && answer.status === 200) {
      const copy = answer.clone(),
        saved = open()
          .then(async (kept) => kept.put(await nameOf(url, opts), copy))
          .catch(() => {})
          .finally(() => saving.delete(saved));
      saving.add(saved);
    }
    return answer;
  }
  // Keeps the answers while `work` runs.
  async function during(work) {
    running++;
    store = null;
    try {
      return await work();
    } finally {
      running--;
    }
  }
  // Once every answer is written down: a worker ends right after its work.
  const saved = () => Promise.all(saving);
  return { find, ask, during, saved };
})();
