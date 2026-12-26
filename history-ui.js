/* The history of the open deck: what came in, what left and when, the PDFs
 * made of it, and the way back to any of those points. The record itself is
 * kept by deck-history.js; this only shows it and asks for the changes. */
window.HistoryUI = (() => {
  const box = $("deck-history"),
    list = $("history-events"),
    result = $("history-result"),
    form = $("history-paste"),
    field = $("history-text"),
    byLink = $("history-update"),
    byList = $("history-paste-open"),
    source = $("history-source"),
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
    working = false;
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
    return event.type === "update" || event.type === "restore"
      ? t("hist." + event.type)
      : "";
  }
  // What the person asks of a change: did it come in or go out, and how many.
  function sides(changes) {
    const came = [],
      left = [],
      editions = [];
    for (const change of changes)
      if (change.kind === "printing") editions.push(change);
      else if (change.after > change.before)
        came.push({ ...change, n: change.after - change.before });
      else left.push({ ...change, n: change.before - change.after });
    return [
      ["in", came],
      ["out", left],
      ["printing", editions],
    ].filter(([, items]) => items.length);
  }
  const edition = (print) =>
    [String(print?.set || "").toUpperCase(), print?.cn]
      .filter(Boolean)
      .join(" ");
  function line(change) {
    const item = el("li");
    if (change.kind === "printing") {
      const before = edition(change.before),
        after = edition(change.after);
      item.textContent =
        before && after
          ? t("hist.printingLine", { name: change.name, before, after })
          : change.name;
    } else item.append(el("b", "", change.n), " ", change.name);
    if (["commander", "sideboard", "maybeboard"].includes(change.section))
      item.append(" ", el("small", "", t("main.section." + change.section)));
    return item;
  }
  function changesOf(event) {
    const all = el("div", "history-changes");
    for (const [kind, items] of sides(event.changes)) {
      const group = el("div", "history-side"),
        lines = el("ul");
      group.dataset.kind = kind;
      lines.append(...items.slice(0, FIRST).map(line));
      group.append(el("h4", "", t("hist." + kind)), lines);
      if (items.length > FIRST) {
        const rest = el("details"),
          more = el("ul");
        more.append(...items.slice(FIRST).map(line));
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
    if (event.changes.length) what.append(changesOf(event));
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
    for (const button of box.querySelectorAll("button"))
      button.disabled = busy;
    const key = JSON.stringify([deck.id, uiLang, history, new Date().toDateString()]);
    if (key === drawn) return;
    drawn = key;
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
    for (const button of list.querySelectorAll("button"))
      button.disabled = busy;
  }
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
      say(error.message, true);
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
    const id = e.target.closest("[data-restore]")?.dataset.restore;
    if (id) change(() => SessionUI.restoreVersion(deckId, id));
  });
  document.addEventListener("deckhistorychange", redraw);
  document.addEventListener("uilangchange", redraw);
  return { render, available: true };
})();
