/* Everything we ask of Archidekt goes through here, one line for the whole site. Their
 * API is open to read and refuses whoever asks too often, so there is a ceiling per
 * minute, and somebody waiting at a screen always goes ahead of what can wait. A
 * refusal stops the line for as long as they say. */
"use strict";
const { ApiError, readCapped } = require("./http.cjs");

const HOST = "https://archidekt.com";
// Lower goes first.
const TURN = { screen: 0, more: 1, renew: 2, warm: 3 };
const MINUTE = 60000;

function createArchidekt({
  fetch: fetcher = fetch,
  now = Date.now,
  perMinute = 8,
  gapMs = 1000, // between two requests, so a full minute is not spent in one instant
  timeoutMs = 20000,
  maxBytes = 8 * 1024 * 1024,
  maxWaiting = 60,
  graceMs = 12000, // how long a request nobody waits for any more keeps its place
} = {}) {
  let sent = [], // when each request of the last minute left
    pausedUntil = 0,
    line = [], // jobs that have not left yet
    order = 0,
    timer = null,
    stopped = false;
  const jobs = new Map(); // path -> job, also while it is on its way

  async function read(path) {
    const response = await fetcher(HOST + path, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": "proxy-mat/2.0", Accept: "application/json" },
    });
    if (response.ok) {
      const body = await readCapped(response, maxBytes);
      try {
        return JSON.parse(body);
      } catch {
        throw new ApiError(502, "source_unavailable");
      }
    }
    await response.body?.cancel();
    if (response.status === 429) {
      const seconds = Number(response.headers.get("retry-after"));
      pausedUntil = now() + (seconds > 0 ? Math.min(seconds, 3600) : 60) * 1000;
    }
    throw [400, 401, 403, 404, 410].includes(response.status)
      ? new ApiError(404, "not_found")
      : new ApiError(502, "source_unavailable");
  }

  // When the next `count` requests can leave, if nothing else comes up.
  function openings(count) {
    const time = now(),
      times = [...sent];
    for (let i = 0; i < count; i++) {
      const last = times.at(-1) ?? -Infinity,
        room = times.length < perMinute ? time : times.at(-perMinute) + MINUTE;
      times.push(Math.max(time, pausedUntil, room, last + gapMs));
    }
    return times.slice(times.length - count);
  }
  const nextJob = () =>
    line.reduce(
      (best, job) => (!best || job.turn < best.turn || (job.turn === best.turn && job.order < best.order) ? job : best),
      null,
    );

  function move() {
    clearTimeout(timer);
    timer = null;
    if (stopped) return;
    const time = now();
    sent = sent.filter((at) => at > time - MINUTE);
    for (const job of line)
      if (!job.waiting && job.leftAt + graceMs <= time) drop(job, new ApiError(503, "source_unavailable"));
    const job = nextJob();
    if (!job) return;
    const [at] = openings(1);
    if (at > time) {
      timer = setTimeout(move, Math.min(at - time, 5000));
      timer.unref?.();
      return;
    }
    sent.push(time);
    line = line.filter((other) => other !== job);
    read(job.path)
      .then(job.resolve, (error) =>
        job.reject(error instanceof ApiError ? error : new ApiError(502, "source_unavailable")),
      )
      .finally(() => {
        jobs.delete(job.path);
        move();
      });
    move();
  }
  function drop(job, error) {
    line = line.filter((other) => other !== job);
    jobs.delete(job.path);
    job.reject(error);
  }

  /* One request for however many people want the same thing. The answer is the promise
   * of the JSON and `leave`, to be called by who stops waiting for it. */
  function ask(path, turn = "screen") {
    let job = jobs.get(path);
    if (!job) {
      // Nobody at a screen is refused because of what the server wants for itself.
      if (line.length >= maxWaiting) {
        const last = line.reduce((a, b) => (b.turn > a.turn || (b.turn === a.turn && b.order > a.order) ? b : a));
        if (last.turn <= Math.max(TURN[turn], TURN.more)) throw new ApiError(429, "rate_limited");
        drop(last, new ApiError(503, "source_unavailable"));
      }
      job = { path, turn: TURN[turn], order: order++, waiting: 0, leftAt: 0 };
      job.promise = new Promise((resolve, reject) => Object.assign(job, { resolve, reject }));
      job.promise.catch(() => {}); // it may fail with nobody waiting
      jobs.set(path, job);
      line.push(job);
    }
    job.turn = Math.min(job.turn, TURN[turn]);
    job.waiting++;
    move();
    let here = true;
    return {
      promise: job.promise,
      leave() {
        if (!here) return;
        here = false;
        if (--job.waiting === 0) job.leftAt = now();
      },
    };
  }
  // In how many seconds this request should leave.
  function wait(path) {
    const job = line.find((one) => one.path === path);
    if (!job) return 0;
    const ahead = line.filter((one) => one.turn < job.turn || (one.turn === job.turn && one.order < job.order)).length;
    return Math.max(0, Math.ceil((openings(ahead + 1)[ahead] - now()) / 1000));
  }
  // How many requests could leave now, with nobody waiting.
  function room() {
    const time = now();
    if (line.length || time < pausedUntil) return 0;
    return perMinute - sent.filter((at) => at > time - MINUTE).length;
  }
  function stop() {
    stopped = true;
    clearTimeout(timer);
    for (const job of [...line]) drop(job, new ApiError(503, "source_unavailable"));
  }
  return { ask, wait, room, stop };
}

module.exports = { createArchidekt };
