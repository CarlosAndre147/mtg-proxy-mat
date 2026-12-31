/* The table as it was left, drawn before the decks are read: the same boxes, groups
 * and places the decks will fill. It keeps numbers only, never the name of a deck or
 * of a card, and it comes inside the page, with the words in its language. */
window.TableSketch = (() => {
  const KEY = "proxy-mat-table",
    VIEW = "proxy-mat-deck-view",
    MOST = { decks: 30, cards: 120, sheets: 6 }, // no window shows more at once
    // How close the cards are seen: millimetres of the mat from one card to the next,
    // and from one row to the next (workspace-ui.js).
    ZOOM = [
      [50, 70],
      [70, 100],
      [90, 120],
      [120, 160],
      [160, 210],
    ];
  const $ = (id) => document.getElementById(id),
    root = document.documentElement;
  let shown = false;

  function make(tag, className, ...inside) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    el.append(...inside);
    return el;
  }
  // The box of a deck, as in the list of decks. Without a title its place is drawn.
  function deckRow({ title = "", count = "", lines = 1, active, off, check }) {
    const name = make("span", "deck-title", title);
    if (!title) {
      const blank = make("i", "deck-blank");
      blank.style.setProperty("--lines", lines);
      name.append(blank);
    }
    const menu = make("button", "deck-menu-trigger icon-button"),
      box = make("input"),
      row = make(
        "div",
        `session-deck is-sketch${active ? " active" : ""}${off ? " is-excluded" : ""}`,
        make("span", "deck-stack"),
        make("label", "deck-check", box, make("span", "", check || "")),
        make("button", "deck-select", name, make("span", "deck-count", count || "\u00a0")),
        menu,
      );
    box.type = "checkbox";
    box.checked = !off;
    menu.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>';
    row.inert = true;
    return row;
  }
  // A group of cards under its name. Those that read sideways take two places and
  // come after the first (card-grid.js).
  function group(key, count, cards, wide = 0) {
    const places = Array.from({ length: cards }, (_, i) => {
      const from = cards > 2 ? 1 : 0;
      return make(
        "div",
        "card-tile" + (i >= from && i < from + wide ? " wide" : ""),
        make("div", "tile-open"),
      );
    });
    const section = make(
      "section",
      "card-section",
      make("h3", "section-label", make("span", "", say("main.section." + key)), make("small", "", count)),
      make("div", "card-grid", ...places),
    );
    section.dataset.group = key;
    return section;
  }
  function sheet(filled, [w, h, cw, ch, cols, left, top], caption) {
    const paper = make("div", "pdf-page");
    for (let i = 0; i < filled; i++) {
      const place = make("div", "pdf-slot");
      place.style.left = ((left + (i % cols) * cw) / w) * 100 + "%";
      place.style.top = ((top + Math.floor(i / cols) * ch) / h) * 100 + "%";
      paper.append(place);
    }
    return make("figure", "pdf-sheet", make("figcaption", "", make("b", "", caption)), paper);
  }

  /* ---- Drawing it, before any other script ---- */

  function read() {
    try {
      const kept = JSON.parse(localStorage.getItem(KEY));
      if (kept?.v === 1 && kept.decks.length) return kept;
    } catch {}
    return null;
  }
  function setZoom() {
    try {
      const step = localStorage.getItem("proxy-mat-zoom"),
        [across, down] = ZOOM[step] || [];
      if (!across) return;
      root.style.setProperty("--across", across);
      root.style.setProperty("--down", down);
      root.classList.toggle("is-scaled", +step !== 1);
      $("card-zoom").value = step;
    } catch {}
  }
  // What was kept, and whether a precon is on its way from another page.
  let kept = null,
    coming = false,
    words = {},
    rules;
  const say = (key, params = {}) =>
    (words[key] || "").replace(/\{(\w+)\}/g, (_, name) => params[name] ?? "");
  function many(base, n, as = n) {
    const key = `${base}.${rules.select(as)}`;
    return say(words[key] ? key : `${base}.other`, { n });
  }
  // "0 folhas", though Portuguese groups 0 with 1.
  const sheetsText = (n = 0) => many("main.sheets", n, n || 2);
  // Each part is drawn right after it was read, so none is seen in another place.
  function open(given) {
    words = given;
    rules = new Intl.PluralRules(root.lang || "en");
    if (root.dataset.view !== "table" || !root.classList.contains("has-decks")) return;
    coming = /[#&](precon|archidekt)=/.test(location.hash);
    kept = read();
    shown = !!kept || coming;
    if (shown) document.body.classList.add(coming ? "is-opening" : "is-sketched");
    if (shown && !kept) document.body.classList.add("first-deck");
  }
  function drawDecks() {
    if (!shown) return;
    const check = say("workspace.inPdf"),
      rows = (kept?.decks || []).map(({ n: [total, printed], lines, active, off }) =>
        deckRow({
          count: printed === total ? many("main.cards", total) : `${printed}/${total}`,
          active: active && !coming,
          lines,
          off,
          check,
        }),
      );
    if (coming) rows.push(deckRow({ active: true, check }));
    $("session-decks").replaceChildren(...rows);
    light($("session-decks"));
  }
  const light = (part) =>
    part.querySelectorAll(".deck-stack, .tile-open, .pdf-slot").forEach(Slots.wait);
  function drawBar(section, view) {
    // A precon of Commander has one hundred cards.
    const kinds = coming ? [["all", 100, 100]] : kept.kinds,
      texts = kinds.map(([key, n, total]) =>
        `${say("workbench.filter." + key)} ${n === total ? n : `${n}/${total}`}`,
      ),
      wrap = $("card-filters"),
      select = $("card-filter-select");
    wrap.replaceChildren(...texts.map((text) => make("button", "", text)));
    wrap.firstChild?.setAttribute("aria-pressed", "true");
    wrap.dataset.kinds = kinds.length;
    select.replaceChildren(...texts.map((text) => new Option(text)));
    wrap.hidden = select.hidden = !coming && kinds.length < 2;
    for (const button of section.querySelectorAll("[data-deck-view]"))
      button.setAttribute("aria-pressed", String(button.dataset.deckView === view));
  }
  function drawSheets({ layout, filled, total }) {
    const view = $("sheet-view");
    ["w", "h", "cw", "ch"].forEach((name, i) => view.style.setProperty("--" + name, layout[i]));
    view.replaceChildren(
      ...filled.map((n, i) => sheet(n, layout, say("sheets.caption", { n: i + 1, total }))),
    );
    view.hidden = false;
  }
  function drawCards() {
    if (!shown) return;
    let view = "cards";
    try {
      view = (!coming && sessionStorage.getItem(VIEW)) || view;
    } catch {}
    const section = $("deck-section");
    section.classList.remove("hidden");
    section.classList.toggle("off-cards", view !== "cards");
    section.inert = true;
    drawBar(section, view);
    setZoom();
    if (coming)
      $("ghost-grid").replaceChildren(group("commander", "", 1), group("main", "", 60));
    else if (view === "cards")
      $("card-grid").replaceChildren(
        ...kept.groups.map(([key, n, places, wide]) => group(key, n, places, wide)),
      );
    else if (view === "sheets" && kept.sheets) drawSheets(kept.sheets);
    else if (view === "history") $("deck-history").hidden = false;
    light(section);
  }
  function drawPaper() {
    if (!shown) return;
    const paper = kept?.paper || "a4";
    for (const choice of document.querySelectorAll(".paper-choice")) {
      choice.querySelector("input").checked = choice.dataset.paper === paper;
      choice.querySelector(".paper-sheets").textContent = sheetsText(kept?.[choice.dataset.paper]);
    }
    $("bar-paper").textContent = paper.toUpperCase();
    $("bar-sheets").textContent = sheetsText(kept?.[paper]);
    document.querySelector(".dfc-print-option").hidden = !kept?.twoFaced;
  }

  /* ---- Afterwards ---- */

  // The decks are here and take their places.
  function end() {
    if (!shown) return;
    shown = false;
    document.body.classList.remove("is-sketched");
    $("deck-section").inert = false;
  }
  function keep(table) {
    try {
      if (!table?.decks.length) return localStorage.removeItem(KEY);
      let room = MOST.cards;
      const { groups, sheets } = table,
        before = read()?.decks || [];
      localStorage.setItem(
        KEY,
        JSON.stringify({
          ...table,
          v: 1,
          // On the start page the names are out of sight and have no lines to count.
          decks: table.decks
            .slice(0, MOST.decks)
            .map((deck, i) => ({ ...deck, lines: deck.lines || before[i]?.lines || 1 })),
          groups: groups.map(([key, n, cards, wide]) => {
            const places = Math.min(cards, room);
            room -= places;
            return [key, n, places, Math.min(wide, places)];
          }).filter(([, , places]) => places),
          sheets: sheets && { ...sheets, filled: sheets.filled.slice(0, MOST.sheets) },
        }),
      );
    } catch {
      /* private mode: the table is drawn once it is read */
    }
  }
  return {
    ZOOM,
    open,
    drawDecks,
    drawCards,
    drawPaper,
    end,
    keep,
    deckRow,
    isShown: () => shown,
  };
})();
