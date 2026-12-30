/* The history of the open deck: what came in, what left and when, the PDFs
 * made of it, and the way back to any of those points or from a single change.
 * Every change shows its cards: small on the line, larger beside it on mouse
 * over, and large in a dialog on a click or tap. The record itself is kept by
 * deck-history.js; this only shows it and asks for the changes. */
window.HistoryUI = (() => {
  const box = $("deck-history"),
    list = $("history-events"),
    result = $("history-result"),
    form = $("history-paste"),
    field = $("history-text"),
    byLink = $("history-update"),
    byList = $("history-paste-open"),
    source = $("history-source"),
    dialog = $("history-dialog"),
    tab = document.querySelector('[data-deck-view="history"]');
  // Without the record there is nothing to show, and no way to it either.
  if (!window.SessionUI?.history) {
    tab.hidden = true;
    return { render() {}, available: false };
  }
  const FIRST = 8; // lines of a list shown before "and n more"
  // The sites a list can be read from again.
  const LISTS = /\/\/(www\.)?(moxfield|archidekt|mtgtop8|cubecobra)\.com\//i;
  let deckId = null,
    drawn = "",
    working = false,
    changes = new Map(), // the change each line of the page shows
    opened = null;
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const locale = () => uiLangEntry(uiLang).tag;
  const midnight = (date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  // "Today", "yesterday", then the date; the year only when it is another.
  function day(at) {
    const now = new Date(),
      then = new Date(at),
      ago = Math.round((midnight(now) - midnight(then)) / 864e5);
    if (ago === 0 || ago === 1)
      return new Intl.RelativeTimeFormat(locale(), { numeric: "auto" }).format(
        -ago,
        "day",
      );
    return then.toLocaleDateString(locale(), {
      day: "numeric",
      month: "long",
      ...(then.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
    });
  }
  const hour = (at) =>
    new Date(at).toLocaleTimeString(locale(), {
      hour: "2-digit",
      minute: "2-digit",
    });
  function sentence(event) {
    if (event.type === "import" || event.type === "start")
      return t("hist." + event.type, {
        cards: plural("main.cards", event.cards, { n: event.cards }),
      });
    if (event.type === "pdf")
      return t(event.only ? "hist.pdfOnly" : "hist.pdf", {
        sheets: plural("main.sheets", event.sheets, { n: event.sheets }),
      });
    return ["update", "restore", "undo"].includes(event.type)
      ? t("hist." + event.type)
      : "";
  }
  // What the person asks of a change: did it come in or go out, and how many.
  function sides({ changes, out }) {
    const came = [],
      left = [],
      editions = [];
    for (const change of changes)
      if (change.kind === "printing") editions.push(change);
      else if (change.after > change.before)
        came.push({ ...change, n: change.after - change.before });
      else left.push({ ...change, n: change.before - change.after });
    // These stayed in the deck and only left the PDF, or came back to it.
    const paper = (kind) =>
      out
        .filter((change) => change.kind === kind)
        .map((change) => ({ ...change, n: Math.abs(change.after - change.before) }));
    return [
      ["in", came],
      ["out", left],
      ["printing", editions],
      ["unprinted", paper("unprinted")],
      ["printed", paper("printed")],
    ].filter(([, items]) => items.length);
  }
  const number = (print) =>
    [String(print?.set || "").toUpperCase(), print?.cn]
      .filter(Boolean)
      .join(" ");
  const edition = (print) =>
    print?.back
      ? t("hist.withBack", { front: number(print), back: number(print.back) })
      : number(print);
  // The images to look at: the old and the new one, or the only one. A change of
  // the back alone shows the backs.
  const printsOf = ({ was, now }) => {
    if (!was || !now) return [now || was];
    if (was.id !== now.id) return [was, now];
    return onlyBack({ was, now }) || [now];
  };
  const onlyBack = ({ was, now }) =>
    was?.id === now?.id &&
    was?.back?.id !== now?.back?.id &&
    [was, now].map((print) => ({ ...(print.back || print), side: "back" }));
  // Without its image a card keeps the place it would take.
  function picture(print, size, alt = "") {
    const slot = el("span", "history-face");
    if (!/^[0-9a-f-]{36}$/.test(print?.id || "")) return slot;
    const img = new Image(),
      { id, side = "front" } = print;
    img.alt = alt;
    img.decoding = "async";
    img.loading = size === "small" ? "lazy" : "eager";
    img.addEventListener("error", () => img.remove());
    slot.append(img);
    showImageSource(
      img,
      `https://cards.scryfall.io/${size}/${side}/${id[0]}/${id[1]}/${id}.jpg`,
    );
    return slot;
  }
  function arrow() {
    const box = el("span", "history-arrow");
    box.setAttribute("aria-hidden", "true");
    box.innerHTML =
      '<svg viewBox="0 0 16 16"><path d="M2 8h11M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
    return box;
  }
  const between = (nodes) =>
    nodes.length > 1 ? [nodes[0], arrow(), nodes[1]] : nodes;
  // The name of a set comes with the cards already in the deck.
  function setName(print) {
    for (const card of SessionUI.activeDeck()?.cards || [])
      for (const p of card.prints || [])
        if (p.set === print?.set && p.set_name) return p.set_name;
    return "";
  }
  const large = (change, size) =>
    between(
      printsOf(change).map((print) => {
        const figure = el("figure"),
          caption = el("figcaption");
        caption.append(
          el("b", "", edition(print)),
          el("span", "", setName(print)),
        );
        figure.append(
          picture(print, size, [change.name, edition(print)].join(" ").trim()),
          caption,
        );
        return figure;
      }),
    );
  const fromTo = (before, after) =>
    before && after ? t("hist.fromTo", { before, after }) : "";
  const editions = (change) => {
    const backs = onlyBack(change);
    if (!backs) return fromTo(edition(change.was), edition(change.now));
    const [before, after] = backs.map(number);
    return t("hist.backFromTo", { before, after });
  };
  // What the pictures do not say: which editions, or how many there were.
  const detail = (change) =>
    change.kind === "printing"
      ? editions(change)
      : change.kind === "qty"
        ? fromTo(change.before, change.after)
        : edition(change.now || change.was);
  function line(event, change) {
    const item = el("li", "history-change"),
      card = el("button", "history-card"),
      faces = el("span", "history-faces"),
      words = el("span", "history-words"),
      name = el("span", "history-name");
    const id = [event.id, change.kind, change.key].join(" ");
    changes.set(id, { event: event.id, change });
    card.type = "button";
    card.dataset.change = id;
    card.setAttribute("aria-haspopup", "dialog");
    faces.append(...between(printsOf(change).map((p) => picture(p, "small"))));
    if (change.n) name.append(el("b", "", change.n), " ");
    name.append(change.name);
    if (["commander", "sideboard", "maybeboard"].includes(change.section))
      name.append(" ", el("small", "", t("main.section." + change.section)));
    words.append(name, el("small", "", detail(change)));
    card.append(faces, words);
    item.append(card);
    if (change.canUndo) {
      const undo = el("button", "quiet", t("undo.action"));
      undo.type = "button";
      undo.dataset.undoChange = id;
      undo.setAttribute("aria-label", t("undo.action") + ", " + change.name);
      item.append(undo);
    }
    return item;
  }
  function changesOf(event) {
    const all = el("div", "history-changes");
    const show = (change) => line(event, change);
    for (const [kind, items] of sides(event)) {
      const group = el("div", "history-side"),
        lines = el("ul");
      group.dataset.kind = kind;
      lines.append(...items.slice(0, FIRST).map(show));
      group.append(el("h4", "", t("hist." + kind)), lines);
      if (items.length > FIRST) {
        const rest = el("details"),
          more = el("ul");
        more.append(...items.slice(FIRST).map(show));
        rest.append(
          el("summary", "", t("hist.more", { n: items.length - FIRST })),
          more,
        );
        group.append(rest);
      }
      all.append(group);
    }
    return all;
  }
  function row(event, index, events) {
    const item = el("li", "history-event"),
      when = el("time", "", hour(event.to)),
      what = el("div", "history-what"),
      text = sentence(event);
    item.dataset.type = event.type;
    when.dateTime = new Date(event.to).toISOString();
    if (text) what.append(el("p", "", text));
    if (event.changes.length || event.out.length) what.append(changesOf(event));
    item.append(when, what);
    // The deck is already as it was after the newest change.
    if (events.slice(0, index).some((newer) => newer.changes.length)) {
      const back = el("button", "quiet", t("hist.restoreAction"));
      back.type = "button";
      back.dataset.restore = event.id;
      item.append(back);
    }
    return item;
  }

  /* ---- The cards of a change, larger ---- */

  const peek = el("div", "history-peek");
  peek.popover = "manual";
  peek.setAttribute("aria-hidden", "true");
  document.body.append(peek);
  let hovered = null;
  function hidePeek() {
    hovered = null;
    if (peek.matches(":popover-open")) peek.hidePopover();
  }
  list.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse") return;
    const card = e.target.closest(".history-card");
    if (card === hovered) return;
    if (!card) return hidePeek();
    hovered = card;
    peek.replaceChildren(...large(changes.get(card.dataset.change).change, "normal"));
    if (!peek.matches(":popover-open")) peek.showPopover();
    // Beside the line; over or under it when the window is too narrow.
    const r = card.getBoundingClientRect(),
      { offsetWidth: w, offsetHeight: h } = peek,
      width = document.documentElement.clientWidth,
      fits = r.right + 14 + w + 8 <= width,
      below = r.bottom + 8 + h + 8 <= innerHeight;
    peek.style.left =
      (fits ? r.right + 14 : Math.max(8, Math.min(r.left, width - w - 8))) + "px";
    peek.style.top =
      Math.max(
        8,
        fits
          ? Math.min(innerHeight - h - 8, r.top + r.height / 2 - h / 2)
          : below
            ? r.bottom + 8
            : r.top - h - 8,
      ) + "px";
  });
  list.addEventListener("pointerleave", hidePeek);
  document.addEventListener("scroll", hidePeek, { passive: true, capture: true });
  function openChange(id) {
    const { change } = changes.get(id);
    hidePeek();
    opened = id;
    $("history-dialog-name").textContent = change.name;
    $("history-dialog-what").textContent = detail(change);
    $("history-dialog-cards").replaceChildren(...large(change, "large"));
    $("history-dialog-undo").hidden = !change.canUndo;
    $("history-dialog-undo").dataset.needs =
      list.querySelector(`[data-undo-change="${CSS.escape(id)}"]`)?.dataset.needs || "";
    dialog.showModal();
  }
  function undoChange(id) {
    const { event, change: { key, kind } } = changes.get(id),
      ofPaper = kind === "unprinted" || kind === "printed";
    hidePeek();
    change(() => SessionUI.undoChange(deckId, event, key, ofPaper));
  }
  $("history-dialog-undo").addEventListener("click", () => {
    dialog.close();
    undoChange(opened);
  });

  function say(text, isError = false) {
    result.textContent = text;
    result.hidden = !text;
    result.classList.toggle("error-text", isError);
  }
  function pasteOpen(open) {
    Fold.show(form, open);
    byList.setAttribute("aria-expanded", String(open));
    if (open) field.focus();
  }
  function render(deck) {
    box.hidden = !deck;
    if (!deck) {
      drawn = "";
      return;
    }
    if (deck.id !== deckId) {
      deckId = deck.id;
      say("");
      form.hidden = true;
      pasteOpen(false);
      field.value = "";
    }
    const history = SessionUI.history(deck.id),
      busy = working || document.body.classList.contains("session-busy");
    if (!history) return;
    for (const button of box.querySelectorAll("button:not(.history-card)"))
      button.disabled = busy;
    const key = JSON.stringify([deck.id, uiLang, history, new Date().toDateString()]);
    if (key === drawn) return;
    drawn = key;
    hidePeek();
    changes.clear();
    const link = /^https?:\/\//i.test(history.source) ? history.source : "";
    source.hidden = !link;
    source.href = link || "#";
    source.textContent = link.replace(/^https?:\/\/(www\.)?/i, "");
    // The address of a precon is the announcement of its set, not a list.
    const fresh = history.canUpdate && LISTS.test(link);
    byLink.hidden = !fresh;
    byList.classList.toggle("quiet", fresh);
    const rows = [];
    let last = "";
    history.events.forEach((event, index, events) => {
      const name = day(event.to);
      if (name !== last) rows.push(el("li", "history-day", name));
      last = name;
      rows.push(row(event, index, events));
    });
    list.replaceChildren(...rows);
    for (const button of list.querySelectorAll("button:not(.history-card)"))
      button.disabled = busy;
    markNeeds();
  }
  // What goes back only with cards that are not here waits for them.
  function markNeeds() {
    if (!Limits.isOut("net") || box.hidden) return;
    for (const button of list.querySelectorAll("[data-restore], [data-undo-change]")) {
      const { event, change } = changes.get(button.dataset.undoChange) || { event: button.dataset.restore },
        isOfPaper = ["unprinted", "printed"].includes(change?.kind);
      button.dataset.needs =
        !isOfPaper && SessionUI.goingBackLoads(deckId, event, change?.key) ? "net" : "";
    }
  }
  document.addEventListener("connectionchange", markNeeds);
  const redraw = () => {
    const deck = SessionUI.activeDeck();
    if (!box.hidden && deck) render(deck);
  };
  // One change at a time; the Undo notice comes from the session itself.
  async function change(run, after = () => {}) {
    if (working) return;
    working = true;
    say("");
    redraw();
    try {
      const done = await run();
      after();
      if (done.failed.length)
        say(
          plural("hist.failed", done.failed.length, {
            n: done.failed.length,
            list: new Intl.ListFormat(locale()).format(done.failed.slice(0, 2)),
          }),
          true,
        );
      else if (!done.changes.length) say(t("hist.same"));
    } catch (error) {
      say(Reconnect.isLost(error) ? friendlyError(error) : error.message, true);
      // Moxfield keeps its decks to itself: the list exported there does it.
      if (error.code === "moxfield") pasteOpen(true);
    } finally {
      working = false;
      drawn = "";
      redraw();
    }
  }
  byLink.addEventListener("click", () =>
    change(() => SessionUI.updateDeck(deckId)),
  );
  byList.addEventListener("click", () => pasteOpen(form.hidden));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = field.value.trim();
    if (!text) return field.focus();
    change(
      () => SessionUI.updateDeck(deckId, text),
      () => {
        field.value = "";
        pasteOpen(false);
      },
    );
  });
  list.addEventListener("click", (e) => {
    const { restore, undoChange: undo, change: card } =
      e.target.closest("button")?.dataset || {};
    if (restore) change(() => SessionUI.restoreVersion(deckId, restore));
    else if (undo) undoChange(undo);
    else if (card) openChange(card);
  });
  document.addEventListener("deckhistorychange", redraw);
  document.addEventListener("uilangchange", redraw);
  return { render, available: true, picture, edition: number };
})();
