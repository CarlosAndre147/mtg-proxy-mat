/* The pages of the ways to play (site/play.cjs). What is written in the field is read as
 * the table reads it and asked for right here, behind the page, so a wrong link or a list
 * with no card in it is told beside the field. Once the deck is known to be there its game
 * opens (src/play/play-ui.js). It does not go to the table, which is what will be printed. */
(() => {
  "use strict";
  const form = document.getElementById("play-start");
  if (!form) return;
  const { tag, text: WORDS } = JSON.parse(document.getElementById("play-words").textContent),
    { detectImport, asCardLines } = ImportDetect,
    part = (name) => form.querySelector(`.play-${name}`),
    field = document.getElementById("play-deck"),
    go = form.querySelector(".action"),
    [error, read, mox, count, found] = ["error", "read", "mox", "count", "found"].map(part),
    { mode, home } = form.dataset,
    plural = new Intl.PluralRules(tag);
  const say = (key, values = {}) => (WORDS[key] || "").replace(/\{(\w+)\}/g, (all, name) => values[name] ?? all),
    many = (key, n) => say(WORDS[`${key}.${plural.select(n)}`] ? `${key}.${plural.select(n)}` : `${key}.other`, { n });

  /* ---- The decks that are already here ---- */

  // Those on the table, as it was last saved (core/persistence.js). They are only read, and
  // the base is not even opened where there was never a table.
  async function onTable() {
    let has = 0;
    try {
      has = Number(localStorage.getItem("proxy-mat-has-decks"));
    } catch {}
    if (!has) return [];
    const saved = await new Promise((resolve, reject) => {
      const open = indexedDB.open("proxy-mat");
      open.onupgradeneeded = () => open.transaction.abort();
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result,
          asked = db.transaction("state").objectStore("state").get("current");
        asked.onsuccess = () => (db.close(), resolve(asked.result?.value));
        asked.onerror = () => (db.close(), reject(asked.error));
      };
    });
    const { decks = [], activeId } = saved || {};
    return decks
      .map(PlayDecks.face)
      .filter(({ count }) => count)
      .sort((a, b) => (b.id === activeId) - (a.id === activeId));
  }
  // Together the two lists fill one row, whatever they have: up to two decks go under the
  // field, beside the picture, and more than that take the whole width (play.css).
  const MOST = 4,
    BESIDE = 2;
  function list(name, decks, most) {
    const box = document.querySelector(`[data-kept="${name}"]`),
      [head, lines] = box.children,
      more = head.lastElementChild;
    box.hidden = !decks.length;
    box.style.setProperty("--decks", Math.min(decks.length, most));
    lines.replaceChildren(
      ...decks.map((deck, i) => {
        const line = document.createElement("li"),
          link = document.createElement("a"),
          art = document.createElement("span"),
          about = document.createElement("span");
        line.hidden = i >= most;
        link.href = home + Loads.addressOf({ id: deck.id, play: mode });
        if (deck.art) {
          const image = Object.assign(new Image(), { alt: "", src: deck.art });
          image.addEventListener("error", () => image.remove());
          art.append(image);
        }
        about.append(
          Object.assign(document.createElement("b"), { textContent: deck.title }),
          Object.assign(document.createElement("small"), { textContent: many("imp.cards", deck.count) }),
        );
        link.append(art, about);
        line.append(link);
        return line;
      }),
    );
    more.hidden = decks.length <= most;
    more.textContent = say("precons.more", { n: decks.length - most });
    more.onclick = () => {
      for (const line of lines.children) line.hidden = false;
      more.hidden = true;
      box.parentElement.classList.add("is-open");
      lines.children[most].firstElementChild.focus();
    };
  }
  async function listKept() {
    const [mine, recent] = await Promise.all([onTable().catch(() => []), PlayDecks.list()]),
      box = document.querySelector(".play-kept"),
      ofMine = Math.min(mine.length, Math.max(MOST / 2, MOST - recent.length));
    list("mine", mine, ofMine);
    list("recent", recent, MOST - ofMine);
    box.hidden = !mine.length && !recent.length;
    box.classList.remove("is-open");
    box.classList.toggle("is-wide", mine.length + recent.length > BESIDE);
    fit();
  }
  listKept();

  /* ---- The precon whose name was typed ---- */

  let catalog = null,
    precons = null, // the ones with that name, or null while nobody knows
    chosen = null,
    asked = 0;
  const plain = (value) =>
    value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, " ");
  const listed = () =>
    (catalog ||= fetch("/data/precons-index.json").then(
      (answer) => (answer.ok ? answer.json() : Promise.reject(Error(`HTTP ${answer.status}`))),
    )).catch((reason) => {
      catalog = null;
      throw reason;
    });
  async function search(name) {
    const turn = ++asked,
      query = plain(name);
    if (chosen && plain(chosen.name) !== query) chosen = null;
    precons = null;
    if (chosen || query.length < 2) return show();
    try {
      const { decks } = await listed();
      if (turn !== asked) return;
      const all = decks.filter((deck) => plain(`${deck.name} ${deck.code}`).includes(query));
      precons = all.slice(0, 8);
      show();
    } catch (reason) {
      if (turn === asked) fail(reason);
    }
  }
  function choose(deck) {
    chosen = deck;
    field.value = deck.name;
    changed();
    go.focus({ preventScroll: true });
  }

  /* ---- What is in the field ---- */

  let moxfield = ""; // a link of theirs, waiting for the exported list
  const now = () => detectImport(field.value);
  function show() {
    const it = now(),
      lines = [];
    if (it.kind === "list" && it.cards)
      lines.push(it.links.length ? say("imp.linksAndCards", { links: many("imp.links", it.links.length), cards: many("imp.cards", it.cards) }) : many("imp.listCards", it.cards));
    if (chosen) lines.push(many("imp.cards", chosen.count));
    if (it.ignored) lines.push(many("imp.ignored", it.ignored));
    if (it.unsupported.length) lines.push(say(it.links.length ? "imp.unsupported" : "imp.unsupportedOnly"));
    if (it.kind === "name" && !chosen && precons && !precons.length) lines.push(say("workbench.preconSearchEmpty"));
    if (load) lines.splice(0, lines.length, say("status.loadingdeck"));
    read.replaceChildren(...lines.map((line) => Object.assign(document.createElement("span"), { textContent: line })));
    const link = it.moxfield[0] || moxfield;
    mox.hidden = !link || !!it.entries.length;
    if (link) mox.lastElementChild.href = link;
    field.placeholder = say(link ? "imp.moxPlaceholder" : "imp.placeholder");
    count.hidden = !!load || !(it.kind === "list" && it.ignored);
    const names = it.kind === "name" && !chosen && !load ? precons || [] : [];
    found.hidden = !names.length;
    found.replaceChildren(
      ...names.map((deck) => {
        const line = document.createElement("li"),
          button = Object.assign(document.createElement("button"), { type: "button" }),
          name = Object.assign(document.createElement("b"), { textContent: deck.name }),
          about = Object.assign(document.createElement("span"), { textContent: `${deck.code}, ${many("imp.cards", deck.count)}` });
        button.append(name, about);
        button.addEventListener("click", () => choose(deck));
        line.append(button);
        return line;
      }),
    );
    go.disabled = !!load;
  }
  function tell(text) {
    error.textContent = text;
    error.hidden = !text;
  }
  // The field is a line shorter when there are decks between it and the end of the picture.
  function fit() {
    const kept = document.querySelector(".play-kept"),
      least = kept.hidden || kept.classList.contains("is-wide") ? 3 : 2;
    field.rows = Math.min(9, Math.max(least, field.value.split("\n").length));
  }
  function changed() {
    stop();
    tell("");
    Reconnect.forget(go);
    fit();
    const { kind, name } = now();
    show();
    search(kind === "name" ? name : "");
  }

  /* ---- Leaving for the table ---- */

  let load = null,
    unwatch = null;
  function stop({ keep = false } = {}) {
    unwatch?.();
    if (load && !keep) Loads.end(load.id);
    unwatch = load = null;
  }
  function leave() {
    const { id } = load;
    stop({ keep: true });
    // From here on it is told in the corner, like any other on its way.
    location.href = home + Loads.addressOf(Loads.change(id, { isSeen: false }));
  }
  // The words for what went wrong are already in the page, in the slip of the loads.
  const wordOf = (key) => document.querySelector(`#loads [data-i18n="${CSS.escape(key || "")}"]`)?.textContent;
  function fail(reason) {
    stop();
    const isLost = reason?.isLost || Reconnect.isLost(reason);
    tell(WORDS[reason?.key] || wordOf(reason?.key) || reason?.text || wordOf(isLost ? "err.net" : "err.unknown") || say("err.unknown"));
    show();
    if (isLost) Reconnect.waits(go);
  }
  function ask(what, title) {
    stop();
    tell("");
    Reconnect.forget(go);
    // Told here and not in the corner, while the person is here.
    load = Loads.toPlay(what, mode, { title, isSeen: true });
    const { id } = load;
    // Nobody works behind the page in this browser: the table brings the whole deck.
    if (!document.getElementById("loads").dataset.worker || !window.Worker || !navigator.locks) return leave();
    unwatch = Loads.watch((state) => {
      if (state?.id !== id || load?.id !== id) return;
      if (state.state === "failed") fail(state.error);
      // A link was read, or the first card of a list was found.
      else if (state.art || (what.type !== "list" && state.title !== title)) leave();
      else if (state.state === "ready") what.type === "list" ? fail({ key: "status.nocard" }) : leave();
    });
    show();
  }
  async function submit() {
    if (load) return;
    const it = now(),
      hasList = it.kind === "list" && it.entries.length > 0;
    if (it.kind === "empty") return field.focus();
    if (it.kind === "share") {
      const at = it.share.indexOf("#");
      return void (location.href = home + it.share.slice(at));
    }
    if (it.kind === "name") {
      if (!chosen && !precons) await search(it.name);
      if (!chosen && precons?.length === 1) [chosen] = precons;
      if (chosen) return ask({ type: "precon", fileName: chosen.fileName }, chosen.name);
      if (precons?.length) found.querySelector("button")?.focus();
      return;
    }
    if (it.links.length > 1) return tell(say("one"));
    if (it.links.length) {
      const [link] = it.links;
      return ask({ type: "link", url: link, text: hasList ? it.text.trim() : "" }, link.replace(/^https?:\/\/(www\.)?/i, ""));
    }
    if (hasList) return ask({ type: "list", url: moxfield, text: it.text.trim(), title: say("workbench.pastedList") }, "");
    if (it.moxfield.length) mox.lastElementChild.focus();
    else field.focus();
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submit();
  });
  field.addEventListener("input", () => {
    // A link of Moxfield leaves the field at once, ready for the exported list.
    const it = now();
    if (it.kind === "links" && it.moxfield.length && !it.links.length && !it.unsupported.length) {
      [moxfield] = it.moxfield;
      field.value = "";
    } else if (!it.moxfield.length && it.links.length) moxfield = "";
    changed();
  });
  field.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    const it = now(),
      isWhole = ["links", "share", "name"].includes(it.kind) && !field.value.includes("\n");
    if (!isWhole && !event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    submit();
  });
  count.addEventListener("click", () => {
    field.value = asCardLines(field.value).trimEnd();
    changed();
    field.focus();
  });
  // Who goes to another page before the deck comes has given up on it.
  addEventListener("pagehide", () => load && stop());
  // Back with the button of the browser, the page is as it was left.
  addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    show();
    listKept();
  });
  // Text the browser kept from another visit.
  if (field.value) changed();
})();
