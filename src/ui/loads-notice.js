/* The slip that tells what is loading, the same on every page. It is drawn with the
 * header, from what the page before wrote down, so going from one page to the next it
 * is not seen to leave. On the table a deck that opens has its own place, and here come
 * only the others. */
(() => {
  "use strict";
  const box = document.getElementById("loads");
  if (!box) return;
  const list = box.querySelector("ul"),
    said = box.querySelector("[role=status]"),
    root = document.documentElement,
    STAY = 9000, // ms a finished one stays in sight
    ALONE = { going: 2, ready: 1 }, // more decks than these share one line
    rows = new Map(),
    landed = new Map(), // those the table already has
    isTable = () => root.dataset.view === "table",
    word = (key) => box.querySelector(`[data-i18n="${key}"]`)?.textContent || "",
    // On the pages of the site the address of the table is written here.
    table = () => (box.dataset.home || location.pathname) + "#table";

  // Who comes from "Print this deck" may leave before anything else of this page runs.
  const [, type, what] = /[#&](precon|archidekt)=([^&]+)/.exec(location.hash) || [];
  if (type && !history.state?.load) {
    let name = what;
    try {
      name = decodeURIComponent(what);
    } catch {}
    const isPrecon = type === "precon";
    if (isPrecon || /^\d{1,10}$/.test(name)) {
      const ask = isPrecon ? { type, fileName: name } : { type, number: name },
        [play, mode] = /[#&]play\b(?:=(\w+))?/.exec(location.hash) || [];
      // From a "Play" it goes to its game (play-ui.js), and the table does not hear of it.
      if (play) history.replaceState(null, "", location.pathname + location.search + Loads.addressOf(Loads.toPlay(ask, mode)));
      else history.replaceState({ load: Loads.add({ kind: "deck", ask }).id }, "", location.href);
    }
  }

  const node = (tag, name, text) => {
    const el = document.createElement(tag);
    if (name) el.className = name;
    if (text) el.textContent = text;
    return el;
  };
  const button = (name, text, act) => {
    const el = node("button", name, text);
    el.type = "button";
    el.addEventListener("click", act);
    return el;
  };
  const CROSS =
    '<svg viewBox="0 0 24 24" class="line" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  function isShown({ id, kind, state, isSeen }) {
    if (state === "saved" || isSeen) return false;
    if (!isTable()) return true;
    // The table shows by itself what it is working on and what failed there. A deck it
    // has not taken is one that another tab is bringing.
    if (Loads.told.has(id)) return false;
    if (kind === "pdf") return !window.PdfJob?.makes(id);
    return state === "failed" || Loads.isElsewhere(id);
  }
  // What each line is about: the decks on their way, one that failed, a PDF.
  function lines() {
    const shown = Loads.list().filter(isShown),
      result = [];
    if (isTable()) landed.clear();
    const all = [...shown, ...landed.values()];
    for (const [state, most] of Object.entries(ALONE)) {
      const some = all.filter((l) => l.kind === "deck" && l.state === state);
      if (some.length <= most) continue;
      result.push({
        ...some[0],
        key: state,
        loads: some,
        title: `${some[0].title} +${some.length - 1}`,
        done: some.reduce((n, l) => n + l.done, 0) / some.length,
      });
    }
    const together = new Set(result.flatMap((line) => line.loads));
    for (const l of all) if (!together.has(l)) result.push({ ...l, key: l.id, loads: [l] });
    return result;
  }

  function build(line) {
    const el = node("li", "load"),
      art = node("span", "load-art"),
      name = node("b", "load-name"),
      note = node("span", "load-note"),
      track = node("span", "load-track"),
      bar = node("i"),
      act = node("span", "load-act"),
      close = button("load-close", "", () => {
        const { loads, state } = rows.get(line.key).line;
        const isInside = el.contains(document.activeElement);
        for (const { id, kind } of loads)
          if (landed.has(id)) hide(id);
          else if (state === "ready" && kind === "pdf") Loads.change(id, { state: "saved" });
          else if (state === "ready") Loads.change(id, { isSeen: true });
          else Loads.end(id);
        if (isInside) (list.querySelector("button, a") || document.body).focus?.();
      });
    close.innerHTML = CROSS;
    track.setAttribute("role", "progressbar");
    track.append(bar);
    art.setAttribute("aria-hidden", "true");
    el.append(art, name, note, track, act, close);
    return { el, art, name, note, track, bar, act, close, line: {} };
  }
  function fill(row, line) {
    const was = row.line,
      { state, title, art, done, kind, loads, error } = line;
    row.line = line;
    row.el.dataset.state = state;
    row.el.dataset.kind = kind;
    row.el.classList.toggle("is-many", loads.length > 1);
    if (title !== was.title) row.name.textContent = row.name.title = title;
    if (art !== was.art || (!was.key && !art)) {
      row.art.replaceChildren();
      if (art) {
        const img = new Image();
        img.alt = "";
        img.src = art;
        row.art.append(img);
      }
    }
    const percent = Math.round(done * 100);
    row.bar.style.scale = `${state === "going" ? Math.max(0.02, done) : 1} 1`;
    row.track.hidden = state !== "going";
    row.track.setAttribute("aria-valuenow", percent);
    row.track.setAttribute("aria-label", title);
    row.note.textContent = state === "failed" ? word(error?.key) || error?.text || word("err.unknown") : state === "ready" ? word("loads.ready") : "";
    if (state !== was.state) {
      row.act.replaceChildren();
      if (state === "failed") {
        const again = button("load-again", word("main.tryAgain"), () => {
          for (const { id } of row.line.loads) {
            Loads.told.delete(id);
            Loads.change(id, { state: "going", error: null });
          }
        });
        row.act.append(again);
        if (error?.isLost || error?.text) {
          again.dataset.needs = "net";
          lost.add(again);
        }
      } else if (state === "ready" && kind === "pdf")
        row.act.append(button("load-open", word("loads.download"), () => window.LoadsRunner?.download(loads[0].id)));
      else if (state === "ready") {
        const open = node("a", "load-open", word("imp.open"));
        // One that was asked for to be played opens its game.
        if (loads[0].play) open.href = table().replace("#table", Loads.addressOf(loads[0]));
        else {
          open.href = table();
          // On the table itself the deck is there already, and opens.
          open.dataset.deck = loads[0].id;
        }
        row.act.append(open);
      }
    }
    row.close.setAttribute("aria-label", `${word(state === "going" ? "main.cancel" : "dlg.close")}: ${title}`);
    row.close.title = word(state === "going" ? "main.cancel" : "dlg.close");
  }
  // Those that failed for want of a connection are asked again when it is back.
  const lost = new Set();
  function waitForConnection() {
    if (!lost.size || typeof Reconnect === "undefined") return;
    for (const again of lost) Reconnect.waits(again);
    lost.clear();
  }

  function render() {
    const now = lines(),
      keys = new Set(now.map((line) => line.key));
    for (const [key, row] of rows)
      if (!keys.has(key)) {
        row.el.remove();
        rows.delete(key);
      }
    now.forEach((line, i) => {
      let row = rows.get(line.key);
      if (!row) rows.set(line.key, (row = build(line)));
      fill(row, line);
      if (list.children[i] !== row.el) list.insertBefore(row.el, list.children[i] || null);
    });
    box.hidden = !now.length;
    root.classList.toggle("has-loads", now.length > 0);
    place();
    waitForConnection();
    countDown();
    count();
  }
  // Above the bar with the download, on the table of a small screen; and the slip with
  // the way back of a deck (undo) goes above this one.
  function place() {
    if (box.hidden) return;
    const bar = isTable() && document.querySelector(".print-bar")?.getBoundingClientRect(),
      foot = document.querySelector(".site-footer")?.offsetHeight || 0,
      isLast = bar?.height > 0 && bar.bottom > innerHeight - foot - 2 && bar.width > innerWidth / 2;
    box.style.setProperty("--over-bar", (isLast ? Math.round(innerHeight - bar.top) : 0) + "px");
    root.style.setProperty("--loads-room", box.offsetHeight + "px");
  }
  // The number beside Table counts the decks that are on their way. The table itself
  // writes its own (workspace-ui.js).
  function count() {
    if (!box.dataset.home) return;
    let decks = 0;
    try {
      decks = Number(localStorage.getItem("proxy-mat-has-decks")) || 0;
    } catch {}
    for (const el of document.querySelectorAll("[data-table-count]")) el.textContent = decks + Loads.waiting() || "";
  }

  /* ---- A finished one leaves by itself ---- */

  const ends = new Map();
  let clock = 0;
  function hide(id) {
    if (landed.delete(id)) return render();
    const load = Loads.get(id);
    if (load?.kind === "pdf") Loads.change(id, { state: "saved" });
    else if (load) Loads.change(id, { isSeen: true });
  }
  // Only while somebody can see it, and not from under the pointer or the focus.
  function countDown() {
    const over = [...rows.values()].filter(({ line }) => line.state === "ready" && (line.kind !== "pdf" || line.isGiven)); // a PDF, once downloaded
    for (const { line } of over) if (!ends.has(line.key)) ends.set(line.key, line.kind === "pdf" ? STAY * 2 : STAY);
    if (over.length && !clock) clock = setInterval(tick, 500);
    else if (!over.length) clock = clearInterval(clock) || 0;
  }
  function tick() {
    if (document.hidden || box.matches(":hover, :focus-within")) return;
    for (const [id, left] of ends)
      if (left > 500) ends.set(id, left - 500);
      else {
        ends.delete(id);
        rows.get(id)?.line.loads.forEach((load) => hide(load.id));
      }
  }

  // Told once when it starts, when it is there and when it fails.
  let telling = 0;
  function say(text) {
    clearTimeout(telling);
    telling = setTimeout(() => (said.textContent = text), 100);
  }
  Loads.watch((load, before) => {
    const row = load && rows.get(load.id);
    if (row && before && load.done !== before.done && load.state === before.state)
      return fill(row, { ...row.line, done: load.done }); // only one step further
    if (!load && before?.state === "landed" && !isTable() && !before.isSeen)
      landed.set(before.id, { ...before, state: "ready", done: 1 });
    render();
    if (box.hidden || load?.state === before?.state) return;
    const title = (load || before)?.title;
    if (load?.state === "failed") say(`${title}. ${rows.get(load.id)?.note.textContent || ""}`);
    else if (load?.state === "ready" || before?.state === "landed") say(`${title}. ${word("loads.ready")}`);
    else if (load) say(`${title}. ${word("loads.going")}`);
  });
  addEventListener("storage", (e) => e.key === "proxy-mat-has-decks" && count());
  addEventListener("resize", place);
  document.querySelector(".print-bar")?.addEventListener("transitionend", place);
  addEventListener("scroll", () => isTable() && place(), { passive: true });
  for (const type of ["viewchange", "loadfree"]) document.addEventListener(type, render);
  document.addEventListener("uilangchange", () => {
    for (const row of rows.values()) row.line = {};
    render();
  });
  document.addEventListener("DOMContentLoaded", render);
  render();
})();
