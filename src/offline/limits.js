/* What needs the network says so before it is touched, and comes back by itself.
 *
 * A control says what it needs in `data-needs`: "net" for what comes from anywhere
 * outside, "site" for our server and "scans" for Scryfall. Links are found here, by
 * whether the page they lead to is kept (offline/worker.js). While that is out they keep
 * the focus and do nothing, and a slip beside them says the same words as the sign in the
 * header. What `Reconnect` knows of the connection is all this knows. */
const Limits = (() => {
  "use strict";
  const NAME = "proxy-mat-offline-pages-",
    FILES = "proxy-mat-offline-files",
    REACH = 6, // px between a control and its slip
    BRINGS = /[#&](?:precon|archidekt|d)=/, // an address that puts a deck of the site on the table
    LISTED = /\/precons\/deck$/; // one page for many decks, each with a file of its own
  const root = document.documentElement,
    sign = document.getElementById("connection"),
    said = document.getElementById("connection-said");
  const isOut = (needs) => !!Reconnect.out && !!needs && (Reconnect.out === "net" || Reconnect.out === needs);
  const words = () => sign?.querySelector(`[data-out="${Reconnect.out}"]`)?.textContent || "";

  /* ---- What is out of reach ---- */

  // The pages that open all the same, or null while nobody looked.
  let kept = null;
  async function readKept() {
    const found = [];
    let files = [];
    for (const name of (await globalThis.caches?.keys()) || []) {
      if (name === FILES) files = await (await caches.open(name)).keys();
      if (!name.startsWith(NAME)) continue;
      const pages = await caches.open(name),
        { turn } = (await (await pages.match("/whole"))?.json()) || {};
      if (turn) found.push({ turn, pages });
    }
    const [newest] = found.sort((a, b) => b.turn - a.turn);
    kept = new Set([...((await newest?.pages.keys()) || []), ...files].map(({ url }) => new URL(url).pathname));
  }
  const isKept = (path) => !!navigator.serviceWorker?.controller && kept.has(path.replace(/(?!^)\/+$/, ""));
  // Nothing fades before it is known.
  const isHere = (path) => !kept || isKept(path);
  function needsOf(el) {
    if (el.dataset.needs) return el.dataset.needs;
    if (!/^https?:$/.test(el.protocol)) return "";
    if (el.origin !== location.origin) return "net";
    if (BRINGS.test(el.hash)) return "site";
    const file = LISTED.test(el.pathname) && new URLSearchParams(el.search).get("id");
    if (file && !(isHere(el.pathname) && isHere(`/data/precons/${encodeURIComponent(file)}.json`))) return "site";
    return el.pathname === location.pathname || isHere(el.pathname) ? "" : "site";
  }
  function limit(el, isLimited) {
    if ("limited" in el.dataset === isLimited) return;
    const told = (el.getAttribute("aria-describedby") || "").split(" ").filter((id) => id && id !== sign.id);
    if (isLimited) {
      el.dataset.limited = "";
      el.setAttribute("aria-disabled", "true");
      told.push(sign.id);
    } else {
      delete el.dataset.limited;
      el.removeAttribute("aria-disabled");
    }
    if (told.length) el.setAttribute("aria-describedby", told.join(" "));
    else el.removeAttribute("aria-describedby");
  }
  function mark() {
    for (const el of document.querySelectorAll("[data-needs], a[href], [data-limited]")) limit(el, isOut(needsOf(el)));
    // A language whose page is not here cannot be changed to.
    for (const option of document.querySelectorAll(".lang-pick option")) {
      const { href } = option.dataset,
        path = href || (option.value === "en" ? "/" : `/${option.value}`);
      option.disabled = isOut("site") && !option.selected && !!kept && !isKept(path);
    }
  }
  // Only while something is out: what the page draws meanwhile is marked too.
  let planned = 0;
  const watch = new MutationObserver(() => {
    planned ||= requestAnimationFrame(() => {
      planned = 0;
      mark();
    });
  });
  async function follow() {
    watch.disconnect();
    if (Reconnect.out) {
      mark();
      await readKept().catch(() => (kept = new Set()));
      if (Reconnect.out)
        watch.observe(document.body, { subtree: true, childList: true, attributeFilter: ["data-needs", "href"] });
    }
    mark();
  }

  /* ---- The slip ---- */

  const slip = document.createElement("p");
  slip.className = "connection-slip";
  slip.setAttribute("aria-hidden", "true");
  slip.popover = "manual";
  let timer = 0;
  function say(el, ms = 2200) {
    clearTimeout(timer);
    if (!words() || !el.checkVisibility()) return;
    if (!slip.isConnected) document.body.append(slip);
    slip.textContent = words();
    // Shown again, it goes over a dialog opened after it.
    if (slip.matches(":popover-open")) slip.hidePopover();
    slip.showPopover();
    const at = el.getBoundingClientRect(),
      { width, height } = slip.getBoundingClientRect(),
      left = Math.min(Math.max(8, at.left + (at.width - width) / 2), root.clientWidth - width - 8),
      above = at.top - height - REACH;
    slip.style.left = `${left}px`;
    slip.style.top = `${above < 4 ? Math.min(at.bottom + REACH, innerHeight - height - 4) : above}px`;
    timer = setTimeout(hush, ms);
  }
  function hush() {
    clearTimeout(timer);
    if (slip.matches(":popover-open")) slip.hidePopover();
  }

  /* ---- Holding what is touched ---- */

  const held = (event) => (Reconnect.out ? event.target.closest?.("[data-limited]") : null);
  // Touched in the first seconds, before it is told, or already without an answer.
  function heldNow(event) {
    const el = event.target.closest?.("[data-needs]");
    if (!Reconnect.out && el?.dataset.needs && Reconnect.tellNow()) mark();
    return held(event);
  }
  for (const type of ["click", "auxclick", "submit"])
    addEventListener(
      type,
      (event) => {
        const el = heldNow(event);
        if (!el) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        say(el);
      },
      true,
    );
  addEventListener("pointerover", (event) => {
    if (event.pointerType !== "mouse") return;
    const el = held(event);
    if (el) say(el, 60000);
    else hush();
  });
  addEventListener("scroll", hush, { capture: true, passive: true });

  if (sign) {
    document.addEventListener("connectionchange", ({ detail }) => {
      // Told once each time it changes, and not again on the next page.
      said.textContent = detail.out ? words() : sign.querySelector("[data-back]").textContent;
      if (!detail.out) hush();
      follow();
    });
    if (Reconnect.out) follow();
    // The first page that opens without a connection tells it too.
    if (Reconnect.out && Reconnect.isNews) setTimeout(() => (said.textContent = words()), 600);
  }
  // Whether a control does nothing for now, saying it beside it.
  function holds(el) {
    if ("limited" in el.dataset) say(el);
    return "limited" in el.dataset;
  }
  return { isOut, holds, words };
})();
