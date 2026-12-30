/* Whether this browser may be recognized when it comes back, and the small
 * notice that asks. Without an answer, or with a no, nothing is kept here for
 * measuring; only the answer itself is. A browser that asks not to be tracked
 * (Global Privacy Control, Do Not Track) has already answered.
 * The app and the other pages of the site share this file. */
window.Privacy = (() => {
  const KEY = "proxy-mat-privacy",
    DAY = 864e5,
    LIFE = 180 * DAY, // then the number is thrown away and another one starts
    VISIT = 30 * 60000, // without anything for this long, a visit is over
    notice = document.getElementById("privacy-notice"),
    signal =
      navigator.globalPrivacyControl === true || navigator.doNotTrack === "1";
  const random = (bytes) =>
    btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes))))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=/g, "");
  function read() {
    try {
      const kept = JSON.parse(localStorage.getItem(KEY));
      return ["yes", "no"].includes(kept?.choice) ? kept : {};
    } catch {
      return {};
    }
  }
  function write(next) {
    kept = next;
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* private mode: the answer lasts while the page does */
    }
  }
  let kept = read();

  // "yes", "no" or "" while nobody answered.
  const choice = () => (signal ? "no" : kept.choice || "");
  // A no also erases what the server had under the number, which only leaves
  // this browser once the server says it is done.
  function refuse() {
    const { id } = kept;
    write({ choice: "no", id });
    if (!id) return;
    fetch("/api/usage", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
      keepalive: true,
    })
      .then((r) => {
        if (r.ok && kept.choice === "no") write({ choice: "no" });
      })
      .catch(() => {});
  }
  function choose(value) {
    const before = choice();
    close();
    if (value === before) return;
    if (value === "yes") write({ choice: "yes", id: random(16), born: Date.now() });
    else refuse();
    document.dispatchEvent(new CustomEvent("privacychoice", { detail: value }));
  }
  // Who is sending, for usage.js. `fresh` marks the first thing of a visit.
  function identity() {
    if (choice() !== "yes") return null;
    const now = Date.now(),
      next = { ...kept };
    if (!next.id || !(now - next.born < LIFE)) {
      next.id = random(16);
      next.born = now;
      next.visit = "";
    }
    const fresh = !next.visit || !(now - next.seen < VISIT);
    if (fresh) next.visit = random(8);
    next.seen = now;
    write(next);
    return {
      id: next.id,
      visit: next.visit,
      days: Math.floor((now - next.born) / DAY),
      fresh,
    };
  }
  // The signal came later, or the last time the server did not answer.
  if (kept.id && choice() === "no") refuse();
  addEventListener("storage", (e) => {
    if (e.key !== KEY && e.key !== null) return;
    kept = read();
    if (choice()) close();
  });

  /* ---- The notice ---- */

  // It steps aside while it would lie over what the page is for.
  const MAIN = "#import-field, #load-btn, .page-main .action";
  let watcher = null;
  // On the table of a phone it sits on the bar with the download, which has only the
  // footer under it.
  const bar = notice && document.querySelector(".print-bar");
  function sitOnBar() {
    const at = bar?.getBoundingClientRect(),
      foot = document.querySelector(".site-footer")?.offsetHeight || 0,
      last = at?.height > 0 && at.bottom > innerHeight - foot - 2;
    notice.style.setProperty("--on-bar", (last ? Math.round(innerHeight - at.top) : 0) + "px");
  }
  function keepClear() {
    watcher?.disconnect();
    sitOnBar();
    const at = notice.getBoundingClientRect(),
      asked = notice.classList.contains("is-asked");
    // The page grows by as much, so its end can always be read above the notice.
    document.documentElement.style.setProperty(
      "--notice-room",
      (at.width ? Math.ceil(innerHeight - at.top) : 0) + "px",
    );
    if (!at.width || asked) return notice.classList.toggle("is-waiting", !asked);
    const { clientWidth, clientHeight } = document.documentElement,
      covered = new Set(),
      gap = 2;
    // The part of the window the notice takes is all this one looks at.
    watcher = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          covered[e.isIntersecting ? "add" : "delete"](e.target);
        notice.classList.toggle("is-waiting", covered.size > 0);
      },
      {
        rootMargin: [
          gap - at.top,
          at.right + gap - clientWidth,
          at.bottom + gap - clientHeight,
          gap - at.left,
        ]
          .map((n) => Math.min(0, Math.round(n)) + "px")
          .join(" "),
      },
    );
    for (const el of document.querySelectorAll(MAIN)) {
      const r = el.getBoundingClientRect();
      if (r.width && r.right > at.left && r.left < at.right && r.bottom > at.top - gap && r.top < at.bottom)
        covered.add(el);
      watcher.observe(el);
    }
    notice.classList.toggle("is-waiting", covered.size > 0);
  }
  if (notice) {
    new ResizeObserver(keepClear).observe(notice);
    addEventListener("resize", keepClear);
    if (bar)
      addEventListener("scroll", () => notice.hidden || keepClear(), { passive: true });
  }

  let opener = null;
  const buttons = notice ? [...notice.querySelectorAll("[data-choose]")] : [];
  function open(from) {
    if (!notice) return;
    opener = from || null;
    // Asked for by hand it also shows over the table.
    notice.classList.toggle("is-asked", !!from);
    notice.classList.toggle("is-answered", signal);
    for (const b of buttons)
      b.setAttribute("aria-pressed", String(b.dataset.choose === choice()));
    notice.classList.toggle("is-waiting", !from);
    notice.hidden = false;
    keepClear();
    if (from) notice.focus({ preventScroll: true });
  }
  function close() {
    if (!notice || notice.hidden) return;
    const inside = notice.contains(document.activeElement);
    notice.hidden = true;
    keepClear();
    if (inside) opener?.focus({ preventScroll: true });
    opener = null;
  }
  for (const b of buttons)
    b.addEventListener("click", () => choose(b.dataset.choose));
  notice
    ?.querySelector("[data-privacy-close]")
    .addEventListener("click", close);
  notice?.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && notice.classList.contains("is-asked")) close();
  });
  document.addEventListener("click", (e) => {
    const link = e.target.closest?.("[data-privacy-choice]");
    if (link) open(link);
  });
  // The pages carry this script, so the notice is part of the first paint, or comes with
  // the rest of a page that was drawn before it was all read.
  if (!choice() && document.readyState === "loading") {
    const painted = performance.getEntriesByName?.("first-contentful-paint").length > 0;
    notice?.classList.toggle("is-first", !painted);
    open();
  } else if (!choice()) {
    const show = () =>
      (window.requestIdleCallback || setTimeout)(() => {
        if (!choice()) open();
      });
    if (document.readyState === "complete") show();
    else addEventListener("load", show, { once: true });
  }
  return { choice, choose, identity };
})();
