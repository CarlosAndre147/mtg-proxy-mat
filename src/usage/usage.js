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
  const tool = (f) => addOnce("ferramenta", { f });
  function flush() {
    clearTimeout(timer);
    timer = 0;
    if (!queue.length || Privacy.choice() === "no") return void (queue = []);
    const who = Privacy.identity(),
      now = performance.now();
    if (who?.fresh) queue.unshift(["ambiente", surroundings(who.days), now]);
    send({
      ...(who ? { id: who.id, visita: who.visit } : {}),
      eventos: queue.map(([name, data, at]) => [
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
      send({ cartas: rows.slice(i, i + 600) });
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
      largura:
        [360, 480, 768, 1024, 1440, 1920, 2560].find((w) => innerWidth <= w) ||
        9999,
      tema:
        (document.documentElement.dataset.theme ||
          (matchMedia("(prefers-color-scheme: dark)").matches
            ? "dark"
            : "light")) === "dark"
          ? "escuro"
          : "claro",
      tocavel: matchMedia("(pointer: coarse)").matches,
      dias: days,
      de: from,
      origem: tag("source"),
      meio: tag("medium"),
      campanha: tag("campaign"),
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
    const onde = document.getElementById("import-field") ? "app" : "pagina",
      { lcp, cls, slow } = vitals;
    if (lcp) add("vital", { m: "lcp", v: Math.round(lcp), onde });
    add("vital", { m: "cls", v: Math.round(cls * 1000) / 1000, onde });
    if (slow.size) {
      // One of the worst in fifty is left out.
      const worst = [...slow.values()].sort((a, b) => b - a),
        count = performance.interactionCount || slow.size;
      add("vital", {
        m: "inp",
        v: Math.round(worst[Math.min(worst.length - 1, Math.floor(count / 50))]),
        onde,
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
      send({ eventos: queue.map(([name, data]) => [name, data, 0]) });
    queue = [];
    // The visit starts at the page it was accepted on.
    add("aceitou", { p: location.pathname });
    watchSpeed();
  });

  /* ---- What every page tells ---- */

  const page = () => add("pagina", { p: location.pathname });
  // A page that only sends people to their language does not count.
  setTimeout(page, 1000);
  addEventListener("pageshow", (e) => {
    if (e.persisted) page();
  });
  const rest = () => {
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
    addOnce("erro", { t: ERRORS.test(error?.name) ? error.name : "outro" });
  addEventListener("error", (e) => {
    if (e.message) failed(e.error);
  });
  addEventListener("unhandledrejection", (e) => failed(e.reason));

  document.addEventListener("click", (e) => {
    if (e.target.closest?.("[data-theme-toggle]")) tool("tema");
  });
  document.addEventListener("change", (e) => {
    if (e.target.matches?.("#ui-language, [data-languages]")) tool("idioma");
  });
  document.addEventListener("input", (e) => {
    if (e.target.closest?.("[data-math]")) tool("a4_ou_a3");
  });
  // The list of precons. What was typed stays on the page.
  const finder = document.getElementById("precon-form");
  if (finder) {
    let wait = 0;
    finder.addEventListener("input", () => {
      tool("filtro_precons");
      clearTimeout(wait);
      wait = setTimeout(() => {
        if (!document.getElementById("precon-none")?.hidden)
          addOnce("busca", { onde: "precons" });
      }, 1500);
    });
  }
  return { add, addOnce, tool, cards };
})();
