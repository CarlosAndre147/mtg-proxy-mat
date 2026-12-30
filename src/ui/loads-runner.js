/* Goes on with the loads that nobody is working on, behind the page the person is
 * reading: the decks everywhere but on the table, which puts them in place itself, and
 * the PDFs everywhere. The work is done by a worker (worker/load-worker.js), so the page
 * answers as if there was none. */
(() => {
  "use strict";
  const address = document.getElementById("loads")?.dataset.worker,
    isTable = () => document.documentElement.dataset.view === "table";
  if (!address || !window.Worker || !navigator.locks) return;
  const isMine = (load) => load.state === "going" && (load.kind === "pdf" || !isTable());
  let current = null; // { id, stop }

  async function next() {
    if (current || document.hidden) return;
    const load = Loads.list().find((l) => isMine(l) && !Loads.isHeld(l.id) && !skipped.has(l.id));
    if (!load) return skipped.clear();
    current = { id: load.id, stop() {} };
    const isTaken = !(await Loads.hold(load.id, work));
    current = null;
    // Another tab has it: it comes here if that one goes away.
    if (isTaken) {
      skipped.add(load.id);
      Loads.whenFree(load.id, soon);
    }
    next();
  }
  const skipped = new Set(),
    soon = () => {
      skipped.clear();
      setTimeout(next);
      give();
    };

  // Without what the person chose, an address opened a moment ago (loads-notice.js)
  // takes what was chosen the last time.
  function options() {
    let kept = {};
    try {
      kept = JSON.parse(localStorage.getItem("proxy-mat-import-options")) || {};
    } catch {}
    return {
      language: kept.language || "en",
      version: kept.version || "source",
      translator: kept.translator || "ai",
      lands: kept.lands || "all",
      tokens: kept.tokens === "yes",
      sideboard: (kept.sideboard || "no") !== "no",
      maybeboard: (kept.maybeboard || "no") !== "no",
    };
  }
  async function work(load) {
    const { id } = load,
      needsFile = load.kind === "pdf" || load.ask.type === "portable",
      file = needsFile && (await Loads.file(id).catch(() => null));
    // Its page went away before writing it down.
    if (needsFile && !file) return Loads.end(id);
    if (!isMine(Loads.get(id) || {})) return;
    const worker = new Worker(address);
    let pdf = null,
      hasAnswered = false;
    await new Promise((done) => {
      current.stop = done;
      worker.onerror = (e) => {
        e.preventDefault();
        // One that never said a word did not come from the network.
        Loads.change(id, { state: "failed", error: hasAnswered ? { key: "err.unknown" } : { key: "err.net", isLost: true } });
        done();
      };
      worker.onmessage = async ({ data: { type, ...news } }) => {
        hasAnswered = true;
        if (type === "step") Loads.step(id, news.done);
        else if (type === "about") {
          const { title } = Loads.get(id) || {};
          Loads.change(id, news.title && load.options?.name ? { title } : news);
        } else if (type === "pdf") pdf = news;
        else if (type === "failed") {
          Loads.change(id, { state: "failed", error: news });
          done();
        } else if (type === "ready") {
          if (pdf) await finish(id, { ...pdf, made: file.made }).catch(() => {});
          Loads.change(id, { state: "ready" });
          done();
        }
      };
      worker.postMessage({ load: { ...load, options: load.play ? Loads.forGame(load.options || options()) : load.options || options() }, file });
    });
    worker.terminate();
  }

  /* ---- The file of a PDF ---- */

  const ready = new Map(); // of this page, in case there is no room to keep it
  async function finish(id, file) {
    ready.set(id, file);
    const { usage, at } = Loads.get(id) || {};
    if (usage) {
      for (const [name, data] of usage.events)
        window.Usage?.add(name, name === "pdf" ? { ...data, took: Date.now() - at } : data);
      if (usage.cards.length) window.Usage?.cards(usage.cards);
    }
    await Loads.keep(id, file);
  }
  // Downloads it, as the button that asked for it would. What was printed goes to the
  // history of its decks once the table opens (session-ui.js).
  async function download(id) {
    const file = ready.get(id) || (await Loads.file(id).catch(() => null));
    if (!file) return Loads.end(id);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file.blob);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }
  // The one that is ready goes to the person, once, in the tab they are looking at.
  function give() {
    if (document.hidden) return;
    for (const { id, kind, state, isGiven } of Loads.list())
      if (kind === "pdf" && state === "ready" && !isGiven)
        Loads.hold(id, async () => {
          if (!Loads.get(id) || Loads.get(id).isGiven) return;
          Loads.change(id, { isGiven: true });
          await download(id);
        });
  }

  Loads.watch((load, before) => {
    if (current && (!load ? !Loads.get(current.id) : load.id === current.id && load.state !== "going"))
      current.stop();
    if (!load || load.state !== before?.state) soon();
  });
  document.addEventListener("viewchange", () => {
    const load = current && Loads.get(current.id);
    if (load && !isMine(load)) current.stop();
    soon();
  });
  document.addEventListener("loadfree", soon);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) Loads.waitNoMore();
    else soon();
  });
  // Without a connection the worker would wait for the end of each request. The line
  // says so and is asked again when it is back (reconnect.js).
  addEventListener("offline", () => {
    if (current) Loads.change(current.id, { state: "failed", error: { key: "err.net", isLost: true } });
  });
  // A page the browser keeps is woken with nothing running.
  addEventListener("pagehide", () => current?.stop());
  addEventListener("pageshow", (e) => e.persisted && soon());
  window.LoadsRunner = { download };
  soon();
})();
