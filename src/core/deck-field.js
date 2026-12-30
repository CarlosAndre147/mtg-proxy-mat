/* The field that takes a deck to be played: its link, a list of cards or the name of a precon.
 * It is on the pages of the ways to play (site/play.js) and in the game, where the deck is
 * changed (src/play/lobby.js). What is written is read as the table reads it and asked for
 * right here, so a wrong link or a list with no card in it is told beside the field. The deck
 * is kept with those of the games (play-decks.js) and does not go to the table, which is
 * what will be printed.
 *
 *   say, many   the words of the page, and those that go with a number
 *   word        what went wrong, by its key, or nothing when the page has no word for it
 *   mode, home  who it is played against and the address of the table, when they are asked
 *   least       how many lines the field has with nothing in it
 *   found       takes the id of a deck that is known to be there */
window.DeckField = (form, ways) => {
  "use strict";
  const { say, many, word, mode, home, least, found } = ways,
    { detectImport, asCardLines } = ImportDetect,
    part = (name) => form.querySelector(`.play-${name}`),
    field = form.querySelector("textarea"),
    go = form.querySelector(".action"),
    [error, read, mox, count, names] = ["error", "read", "mox", "count", "found"].map(part);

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
    const some = it.kind === "name" && !chosen && !load ? precons || [] : [];
    names.hidden = !some.length;
    names.replaceChildren(
      ...some.map((deck) => {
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
  function fit() {
    field.rows = Math.min(9, Math.max(least(), field.value.split("\n").length));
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

  /* ---- Asking for it ---- */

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
    found(id);
  }
  function fail(reason) {
    stop();
    const isLost = reason?.isLost || Reconnect.isLost(reason);
    tell(word(reason?.key) || reason?.text || word(isLost ? "err.net" : "err.unknown"));
    show();
    if (isLost) Reconnect.waits(go);
  }
  function ask(what, title) {
    stop();
    tell("");
    Reconnect.forget(go);
    // Told here and not in the corner, while the person is here.
    load = Loads.toPlay(what, mode(), { title, isSeen: true });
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
      return void (location.href = home() + it.share.slice(at));
    }
    if (it.kind === "name") {
      if (!chosen && !precons) await search(it.name);
      if (!chosen && precons?.length === 1) [chosen] = precons;
      if (chosen) return ask({ type: "precon", fileName: chosen.fileName }, chosen.name);
      if (precons?.length) names.querySelector("button")?.focus();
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
  // Text the browser kept from another visit.
  if (field.value) changed();
  return { fit, show, stop, isAsking: () => !!load };
};
