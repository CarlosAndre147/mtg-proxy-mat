"use strict";

/* ------------------------------------------------------------
 * Small utilities
 * ---------------------------------------------------------- */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Let input and progress run between chunks of work. Unlike setTimeout(0),
// a message is not held back to one per second when the tab is hidden.
const yieldToUI = () =>
  globalThis.scheduler?.yield
    ? globalThis.scheduler.yield()
    : typeof MessageChannel === "function"
      ? new Promise((resolve) => {
          const channel = new MessageChannel();
          channel.port1.onmessage = () => {
            channel.port1.close();
            resolve();
          };
          channel.port2.postMessage(0);
        })
      : sleep(0);

// Scryfall's published limits (scryfall.com/docs/api/rate-limits): two requests
// per second to the routes below, ten to the others, and whoever goes over is
// refused for 30 seconds. Starts are spaced here with some slack; searches stay
// one second apart. Callers need no pause of their own (a hidden tab would
// stretch it to a full second).
const SCRYFALL_SLOW = /\/cards\/(search|named|collection|random)\b/;
const SCRYFALL_PAUSE = 31000;
let scryfallNextStart = 0,
  scryfallNextSlow = 0,
  scryfallPausedUntil = 0;
async function scryfallTurn(url) {
  const slow = SCRYFALL_SLOW.exec(String(url))?.[1];
  do {
    const now = performance.now();
    const start = Math.max(
      now,
      scryfallNextStart,
      scryfallPausedUntil,
      slow ? scryfallNextSlow : 0,
    );
    scryfallNextStart = start + 100;
    if (slow) scryfallNextSlow = start + (slow === "search" ? 1000 : 600);
    if (start > now) await sleep(start - now);
    // Refused while this one waited: it lines up again after the pause.
  } while (performance.now() < scryfallPausedUntil);
}

// While a deck loads, the answers it already had are at hand (answers.js).
const answerTo = (url, opts) =>
  globalThis.Answers ? Answers.ask(url, opts) : fetch(url, opts);

// Card data comes from our own server first: every day it takes the files
// Scryfall publishes for bulk use (server/cards.cjs). api.scryfall.com is
// asked only for what they lack, or for everything while the route is out.
let ownCardsOutUntil = 0;
async function ownCards(path, body = null) {
  if (Date.now() < ownCardsOutUntil) return null;
  try {
    const resp = await answerTo(`/api/cards/${path}`, {
      signal: AbortSignal.timeout(15000),
      ...(body && {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
    if (!body && resp.status === 404) return null; // a name it does not know
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return ProxyCore.slimScryfall(await resp.json());
  } catch {
    Reconnect.doubt();
    // Without a connection it is not the route that is out.
    if (navigator.onLine !== false && !Reconnect.out) ownCardsOutUntil = Date.now() + 60000;
    return null;
  }
}

// Exact editions fetched ahead of a deck: path -> card, or null if there is none.
const exactEditions = new Map();
const editionPath = (set, number, lang) =>
  `/cards/${encodeURIComponent(set)}/${encodeURIComponent(number)}/${lang}`;
async function fetchExactEditions(identifiers) {
  for (let i = 0; i < identifiers.length; i += 75) {
    const own = await ownCards("collection", {
      identifiers: identifiers.slice(i, i + 75),
    });
    if (!own) return;
    for (const c of own.data)
      rememberLookup(
        exactEditions,
        editionPath(c.set, c.collector_number, c.lang),
        c,
        2000,
      );
    for (const p of own.nonexistent)
      rememberLookup(
        exactEditions,
        editionPath(p.set, p.collector_number, p.lang),
        null,
        2000,
      );
  }
}

// The answer to a Scryfall request, in Scryfall's own format, without asking
// Scryfall. Null when only Scryfall can tell.
async function ownAnswer(url, opts) {
  const { pathname, search } = new URL(url);
  const answer = (data) => ({
    ok: !!data,
    status: data ? 200 : 404,
    json: async () => data,
  });
  if (pathname === "/cards/named") {
    const card = await ownCards(`named${search}`);
    return card && answer(card);
  }
  if (pathname === "/cards/collection") {
    const { identifiers } = JSON.parse(opts.body);
    const own = await ownCards("collection", { identifiers });
    if (!own?.data.length) return null;
    if (!own.not_found.length) return answer(own);
    try {
      const resp = await fetchDirect(url, {
        ...opts,
        body: JSON.stringify({ identifiers: own.not_found }),
      });
      if (!resp.ok) return answer(own);
      const rest = await resp.json();
      return answer({ ...rest, data: [...own.data, ...(rest.data || [])] });
    } catch {
      return answer(own); // the cards it does know still load
    }
  }
  if (exactEditions.has(pathname)) return answer(exactEditions.get(pathname));
  const [, , first, number, lang] = pathname.split("/").map(decodeURIComponent);
  const byId = /^[0-9a-f-]{36}$/i.test(first) && !number;
  if (!byId && !(number && lang)) return null;
  const own = await ownCards("collection", {
    identifiers: [
      byId ? { id: first } : { set: first, collector_number: number, lang },
    ],
  });
  if (own?.data.length) return answer(own.data[0]);
  return own?.nonexistent.length ? answer(null) : null;
}

async function fetchRetry(url, opts = undefined, tries = 6) {
  if (!String(url).startsWith("https://api.scryfall.com/"))
    return fetchDirect(url, opts, tries);
  return (
    (await ownAnswer(url, opts)) || fetchDirect(url, opts, Math.min(tries, 4))
  );
}

// Fetch with retry + exponential backoff. Scryfall throttling can surface
// either as HTTP 429 or as a CORS/network failure (Cloudflare error responses
// carry no CORS headers, so fetch throws). It lasts 30 s, and asking again
// meanwhile makes it worse: every request to Scryfall waits it out together.
async function fetchDirect(url, opts = undefined, tries = 4) {
  const scryfall = String(url).startsWith("https://api.scryfall.com/");
  let lastError = null;
  const known = scryfall && (await globalThis.Answers?.find(url, opts));
  for (let i = 0; i < tries; i++) {
    let refused = false;
    try {
      if (scryfall && !known) await scryfallTurn(url);
      const resp = known || (await answerTo(url, opts));
      if (resp.status === 429 || resp.status >= 500) {
        lastError = new Error(`HTTP ${resp.status}`);
        refused = resp.status === 429;
      } else {
        if (scryfall) {
          const json = resp.json.bind(resp);
          resp.json = async () => ProxyCore.slimScryfall(await json());
        }
        return resp; // includes 404 etc. — the caller decides
      }
    } catch (e) {
      lastError = e;
      refused = i >= 1; // failing twice in a row is no longer a blip
      if (scryfall) Reconnect.doubtScans();
      else Reconnect.doubt();
    }
    // Without a connection there is nothing to wait for; the page asks again
    // by itself when it comes back.
    if (i >= 1 && (navigator.onLine === false || Reconnect.out === "net")) break;
    if (scryfall && Reconnect.out === "scans") break;
    if (i === tries - 1) break;
    const pause = scryfall && refused;
    const wait = pause ? SCRYFALL_PAUSE : Math.min(30000, 1000 * 2 ** i);
    if (pause) scryfallPausedUntil = performance.now() + wait;
    // A refused burst can last a while; say so instead of looking stuck. Only
    // where progress is already showing: a lookup behind the open card has its
    // own note, and a line here would push the grid down and stay.
    const status = $("status");
    if (
      scryfall &&
      (pause || i >= 1) &&
      !status.classList.contains("hidden") &&
      !status.querySelector(".error")
    )
      setStatus(t("status.scryfallWait", { s: Math.round(wait / 1000) }));
    await sleep(wait);
  }
  throw lastError || new Error("Request failed");
}

// A lookup behind what somebody is typing. Only the last one matters: the ones
// given up while waiting for their turn never take a place in the line, and a
// refusal is told at once instead of being waited out.
let typingTurn = Promise.resolve();
async function fetchWhileTyping(url, signal, opts = undefined) {
  const turn = typingTurn.then(() => {
    signal.throwIfAborted();
    if (performance.now() < scryfallPausedUntil) throw new Error("HTTP 429");
    return scryfallTurn(url);
  });
  typingTurn = turn.catch(() => {});
  await turn;
  signal.throwIfAborted();
  const resp = await fetch(url, { ...opts, signal }).catch((error) => {
    if (!signal.aborted) Reconnect.doubtScans();
    throw error;
  });
  if (resp.status === 429) scryfallPausedUntil = performance.now() + SCRYFALL_PAUSE;
  if (!resp.ok && resp.status !== 404) throw new Error(`HTTP ${resp.status}`);
  return resp;
}

// While several decks import, every status line names which one it is, and
// the bar covers the whole batch rather than restarting for each deck.
let importBatchLabel = "",
  importBatchStep = null; // { i, n }, 1-based

// The load whose progress the status line tells. Each stretch of it takes a part of
// the bar, which never goes back. `base` is what another page did of it.
let loadTrack = null; // { from, to, done, step(done), base }
// A line of the load that was running when `track` was taken, which ends here if that
// one was given up.
function tellOf(track, ...line) {
  if (track !== loadTrack) throw Object.assign(new Error("Cancelled"), { code: "cancelled" });
  setStatus(...line);
}
function trackLoad(frac) {
  if (!loadTrack) return frac;
  if (frac === null) return null;
  const { from, to, done, base = 0 } = loadTrack,
    now = from + (to - from) * Math.min(1, frac);
  loadTrack.done = Math.max(done, base + (1 - base) * now);
  loadTrack.step(loadTrack.done);
  return loadTrack.done;
}
// `again` is what solves an error: a button beside it runs it.
function setStatus(text, frac = null, isError = false, again = null) {
  if (!isError) frac = trackLoad(frac);
  $("status").classList.remove("hidden");
  $("status-again").hidden = !again;
  $("status-again").onclick = again && (() => {
    hideStatus();
    again();
  });
  const needs = again ? needsOf(text) : "";
  $("status-again").dataset.needs = needs;
  if (needs) Reconnect.waits($("status-again"));
  text = whileOut(text);
  const st = $("status-text");
  const line = importBatchLabel ? `${importBatchLabel} · ${text}` : text;
  st.textContent = line;
  st.classList.toggle("error", isError);
  const overall =
    frac !== null && importBatchStep
      ? (importBatchStep.i - 1 + frac) / importBatchStep.n
      : frac;
  if (overall !== null) {
    $("progress-bar").style.width = `${Math.round(overall * 100)}%`;
  }
  // The import dialog covers the page; it shows the same progress inside.
  if ($("session-import-dialog")?.open && !isError) {
    $("import-progress").hidden = false;
    $("import-progress-text").textContent = line;
    if (overall !== null)
      $("import-progress-bar").style.width = `${Math.round(overall * 100)}%`;
  }
}

// Text followed by the buttons that solve what it tells.
function tellWith(node, text, actions = []) {
  const needs = needsOf(text);
  node.replaceChildren(whileOut(text));
  if (!text || !actions.length) return;
  const box = document.createElement("span");
  box.className = "error-actions";
  for (const [key, run, params] of actions) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "keycap";
    b.textContent = t(key, params);
    b.addEventListener("click", run);
    box.append(b);
    if (key !== "main.tryAgain" || !needs) continue;
    b.dataset.needs = needs;
    Reconnect.waits(b);
  }
  node.append(box);
}
// The messages that say the connection or a server failed, and which one (offline/limits.js).
const LOST = {
  "err.net": "net",
  "workbench.scryfallBusy": "scans",
  "src.offline": "site",
  "src.unavailable": "site",
  "imp.linkDown": "site",
  "main.playFailed": "site",
};
const needsOf = (text) => LOST[Object.keys(LOST).find((key) => text === t(key))] || "";
// Once the header says what is out, a message about it says the same and no more.
const whileOut = (text) =>
  typeof Limits !== "undefined" && needsOf(text) && Limits.isOut(needsOf(text)) ? Limits.words() : text;
// What went wrong, in words of the page: the browser's own messages are in
// English and say nothing about what to do.
function friendlyError(error) {
  const text = String(error?.message || error);
  if (error?.name === "QuotaExceededError") return t("imp.quota");
  if (Reconnect.NO_ANSWER.test(text) || /timed? ?out/i.test(text))
    return t("err.net");
  if (/^HTTP (429|5\d\d)$/.test(text)) return t("workbench.scryfallBusy");
  if (/invalid share link|missing share data/i.test(text)) return t("err.badLink");
  if (
    error?.name === "SyntaxError" ||
    /oversized deck file|file too large|unsupported saved/i.test(text)
  )
    return t("err.badFile");
  if (/no longer available/i.test(text)) return t("err.gone");
  if (error && error.constructor !== Error) {
    console.error(error);
    return t("err.unknown");
  }
  return text;
}

function hideStatus() {
  $("status").classList.add("hidden");
  $("progress-bar").style.width = "0%";
  if ($("import-progress")) $("import-progress").hidden = true;
}

// How far some work went is of no use once it is over. What went wrong stays.
function endStatus() {
  if (!$("status-text").classList.contains("error")) hideStatus();
}

// An error the screen can handle: code to decide on, message to show.
function sourceError(code, key) {
  return Object.assign(new Error(t(key)), { code });
}

const SOURCE_ERRORS = {
  400: ["url", "err.url"],
  404: ["not_found", "src.notFound"],
  429: ["rate_limited", "src.rate"],
  502: ["source_unavailable", "src.unavailable"],
};

async function fetchSource(url) {
  let response;
  try {
    response = await answerTo(url, { signal: AbortSignal.timeout(30000) });
  } catch {
    Reconnect.doubt();
    throw sourceError("offline", "src.offline");
  }
  if (response.ok) return response;
  const [code, key] = SOURCE_ERRORS[response.status] || SOURCE_ERRORS[502];
  throw sourceError(code, key);
}

// Archidekt, MTGTop8 and the CubeCobra deck export send no CORS headers, so
// our own server reads them (server/deck.cjs).
const viaServer = (url) =>
  fetchSource(`/api/deck?url=${encodeURIComponent(url)}`);

// An error page with status 200 (or a server without the API, which returns the
// site itself) is not a deck.
async function sourceJson(response) {
  try {
    return await response.json();
  } catch {
    throw sourceError("source_unavailable", "src.unavailable");
  }
}

// MTGTop8 answers in Latin-1; Response.text() would mangle the accents.
async function sourceText(response) {
  const charset = response.headers
    ?.get("content-type")
    ?.match(/charset=([\w-]+)/i)?.[1];
  if (!charset || /^utf-?8$/i.test(charset)) return response.text();
  return new TextDecoder(charset).decode(await response.arrayBuffer());
}
