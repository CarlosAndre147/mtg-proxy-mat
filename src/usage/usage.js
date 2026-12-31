/* Counts how the site is used and tells our own server, in batches, when the
 * browser has nothing else to do or the page is going away. What each thing is
 * for is in docs/usage-statistics.md; server/usage.cjs has the closed list of what is
 * accepted.
 * Until somebody accepts, what goes is only the action: no number, nothing
 * read from the device. After a no, nothing goes. */
window.Usage = (() => {
  const ADDRESS = "/api/usage",
    MAX = 300, // things told by one page
    MORE = 60000; // bytes a beacon takes
  let queue = [],
    told = 0,
    timer = 0;
  const once = new Set();

  function send(body) {
    const text = JSON.stringify({ v: 1, ...body });
    try {
      if (
        navigator.sendBeacon?.(
          ADDRESS,
          new Blob([text], { type: "application/json" }),
        )
      )
        return;
    } catch {
      /* turned off in this browser */
    }
    fetch(ADDRESS, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: text,
      keepalive: text.length < MORE,
    }).catch(() => {});
  }
  function add(name, data = {}) {
    if (Privacy.choice() === "no" || told >= MAX) return;
    told++;
    queue.push([name, data, performance.now()]);
    timer ||= setTimeout(flush, 10000);
  }
  function addOnce(name, data = {}) {
    const key = name + JSON.stringify(data);
    if (once.has(key)) return;
    once.add(key);
    add(name, data);
  }
  const tool = (name) => addOnce("tool", { name });
  function flush() {
    clearTimeout(timer);
    timer = 0;
    if (!queue.length || Privacy.choice() === "no") return void (queue = []);
    const who = Privacy.identity(),
      now = performance.now();
    if (who?.fresh) queue.unshift(["environment", surroundings(who.days), now]);
    send({
      ...(who ? { id: who.id, visit: who.visit } : {}),
      events: queue.map(([name, data, at]) => [
        name,
        data,
        Math.round((now - at) / 1000),
      ]),
    });
    queue = [];
  }
  // The cards of a PDF go on their own, never beside the number.
  function cards(rows) {
    if (Privacy.choice() === "no") return;
    for (let i = 0; i < rows.length; i += 600)
      send({ cards: rows.slice(i, i + 600) });
  }

  // So do the cards that the table of a game worked on: name, what, games and times.
  function plays(rows) {
    if (Privacy.choice() !== "no" && rows.length) send({ plays: rows.slice(0, 600) });
  }

  /* ---- Only after a yes ---- */

  function surroundings(days) {
    const query = new URLSearchParams(location.search),
      tag = (name) => {
        const value = (query.get("utm_" + name) || "").toLowerCase();
        return /^[a-z0-9_-]{1,40}$/.test(value) ? value : undefined;
      };
    let from;
    try {
      const { hostname } = new URL(document.referrer);
      if (hostname !== location.hostname) from = hostname.replace(/^www\./, "");
    } catch {
      /* typed, or hidden by the other site */
    }
    return {
      width:
        [360, 480, 768, 1024, 1440, 1920, 2560].find((w) => innerWidth <= w) ||
        9999,
      theme:
        (document.documentElement.dataset.theme ||
          (matchMedia("(prefers-color-scheme: dark)").matches
            ? "dark"
            : "light")) === "dark"
          ? "dark"
          : "light",
      touch: matchMedia("(pointer: coarse)").matches,
      days,
      from,
      source: tag("source"),
      medium: tag("medium"),
      campaign: tag("campaign"),
    };
  }
  // The three Core Web Vitals, as web.dev defines them.
  let vitals = null;
  function watchSpeed() {
    if (vitals || !window.PerformanceObserver || document.hidden) return;
    vitals = { lcp: 0, cls: 0, slow: new Map() };
    const watch = (type, each, more = {}) => {
      try {
        const seen = new PerformanceObserver((list) =>
          list.getEntries().forEach(each),
        );
        seen.observe({ type, buffered: true, ...more });
      } catch {
        /* this browser does not measure it */
      }
    };
    watch("largest-contentful-paint", (e) => {
      if (vitals) vitals.lcp = e.startTime;
    });
    let start = 0,
      last = 0,
      sum = 0;
    watch("layout-shift", (e) => {
      if (e.hadRecentInput || !vitals) return;
      if (e.startTime - last > 1000 || e.startTime - start > 5000) {
        sum = 0;
        start = e.startTime;
      }
      last = e.startTime;
      sum += e.value;
      vitals.cls = Math.max(vitals.cls, sum);
    });
    watch(
      "event",
      (e) => {
        if (!e.interactionId || !vitals) return;
        const { slow } = vitals;
        slow.set(
          e.interactionId,
          Math.max(slow.get(e.interactionId) || 0, e.duration),
        );
      },
      { durationThreshold: 40 },
    );
  }
  function tellSpeed() {
    if (!vitals || vitals.told) return;
    vitals.told = true;
    const where = document.getElementById("import-field") ? "app" : "page",
      { lcp, cls, slow } = vitals;
    if (lcp) add("vital", { m: "lcp", v: Math.round(lcp), where });
    add("vital", { m: "cls", v: Math.round(cls * 1000) / 1000, where });
    if (slow.size) {
      // One of the worst in fifty is left out.
      const worst = [...slow.values()].sort((a, b) => b - a),
        count = performance.interactionCount || slow.size;
      add("vital", {
        m: "inp",
        v: Math.round(worst[Math.min(worst.length - 1, Math.floor(count / 50))]),
        where,
      });
    }
  }
  if (Privacy.choice() === "yes") watchSpeed();

  document.addEventListener("privacychoice", (e) => {
    if (e.detail !== "yes") {
      queue = [];
      vitals = null;
      return;
    }
    // What was already waiting is told without the number.
    if (queue.length)
      send({ events: queue.map(([name, data]) => [name, data, 0]) });
    queue = [];
    // The visit starts at the page it was accepted on.
    add("accepted", { p: location.pathname });
    watchSpeed();
  });

  /* ---- What every page tells ---- */

  const page = () => add("page", { p: location.pathname });
  // A page that only sends people to their language does not count.
  setTimeout(page, 1000);
  addEventListener("pageshow", (e) => {
    if (e.persisted) page();
  });
  const rest = () => {
    // What is still being added up is told now.
    document.dispatchEvent(new CustomEvent("usagerest"));
    tellSpeed();
    flush();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) rest();
  });
  addEventListener("pagehide", () => {
    document.dispatchEvent(new CustomEvent("usageleave"));
    rest();
  });

  const ERRORS =
    /^(Error|TypeError|ReferenceError|RangeError|SyntaxError|URIError|AbortError|TimeoutError|NetworkError|QuotaExceededError|NotAllowedError|InvalidStateError|SecurityError|DataCloneError|EncodingError)$/;
  const failed = (error) =>
    addOnce("error", { type: ERRORS.test(error?.name) ? error.name : "other" });
  addEventListener("error", (e) => {
    if (e.message) failed(e.error);
  });
  addEventListener("unhandledrejection", (e) => failed(e.reason));

  document.addEventListener("click", (e) => {
    if (e.target.closest?.("[data-theme-toggle]")) tool("theme");
  });
  document.addEventListener("change", (e) => {
    if (e.target.matches?.("#ui-language, [data-languages]")) tool("language");
  });
  document.addEventListener("input", (e) => {
    if (e.target.closest?.("[data-math]")) tool("a4_or_a3");
  });
  // The list of precons. What was typed stays on the page.
  const finder = document.getElementById("precon-form");
  if (finder) {
    let wait = 0;
    finder.addEventListener("input", () => {
      tool("precon_filter");
      clearTimeout(wait);
      wait = setTimeout(() => {
        if (!document.getElementById("precon-none")?.hidden)
          addOnce("search", { where: "precons" });
      }, 1500);
    });
  }
  return { add, addOnce, tool, cards, plays };
})();
