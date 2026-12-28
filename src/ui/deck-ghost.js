/* The place of a deck while it opens: the sections and tiles the grid will have, all
   alike, with one light that crosses them. The bar over them is already the one the
   deck will use, which answers once it is open. */
window.DeckGhost = (() => {
  "use strict";
  const PULSE = 2200, // same as in src/styles/cards.css
    BASIC = /^(Snow-Covered )?(Plains|Island|Swamp|Mountain|Forest|Wastes)$/;
  const $ = (id) => document.getElementById(id),
    bar = document.querySelector("#deck-section .deck-bar");
  let open = false,
    title = "",
    total = 0,
    tiles = new Map();

  // How many cards fit in a row of the grid now.
  function columns() {
    const grid = document.querySelector(".is-opening #ghost-grid, #card-grid"),
      row = grid?.querySelector(".card-grid"),
      tracks = row && getComputedStyle(row).gridTemplateColumns;
    return tracks ? Math.max(1, tracks.split(" ").length) : 8;
  }
  // One light crosses the whole table from the left: each place answers a bit
  // after the one before it. All follow the same clock, so it goes on
  // unbroken when the real tiles take the place of these.
  let cols = 8;
  const beat = (place, across = cols, now = performance.now()) =>
    `${Math.round((place % across) * 110 + (Math.floor(place / across) % 8) * 70 - (now % PULSE) - PULSE)}ms`;

  function tileFor(entry) {
    const known = tiles.get(entry);
    if (known) return known;
    const tile = document.createElement("div"),
      box = document.createElement("div");
    tile.className = "card-tile";
    box.className = "tile-open";
    tile.append(box);
    tiles.set(entry, tile);
    return tile;
  }
  // `cardOf` gives the card of an entry once they are known.
  function draw(entries, cardOf = () => null) {
    const items = entries.map((entry) => ({
        entry,
        section: entry.section,
        qty: entry.qty,
        card: cardOf(entry) || {
          type_line: BASIC.test(entry.name) ? "Basic Land" : "Card",
        },
      })),
      now = performance.now();
    cols = columns();
    total = items.reduce((n, item) => n + item.qty, 0);
    if (total) WorkbenchUI.expect(items);
    $("ghost-grid").replaceChildren(
      ...WorkbenchUI.groups(items).map((group) => {
        const section = document.createElement("section"),
          label = document.createElement("h3"),
          name = document.createElement("span"),
          count = document.createElement("small"),
          row = document.createElement("div");
        section.className = "card-section";
        label.className = "section-label";
        row.className = "card-grid";
        count.textContent = group.cards.reduce((n, c) => n + c.qty, 0) || "";
        name.textContent = t("main.section." + group.key);
        label.append(name, count);
        row.append(
          ...group.cards.map(({ entry }, place) => {
            const tile = tileFor(entry);
            tile.style.setProperty("--beat", beat(place, cols, now));
            return tile;
          }),
        );
        section.append(label, row);
        return section;
      }),
    );
  }

  function show(name, entries) {
    open = true;
    listed = false;
    title = name;
    tiles = new Map();
    $("deck-name").textContent = name;
    draw(entries);
    document.body.classList.add("is-opening");
    bar.inert = true;
    // The progress runs along its lower edge.
    document.body.style.setProperty("--deck-bar", bar.offsetHeight + "px");
    document.querySelector(".review-workspace").scrollTop = 0;
  }
  function known(entries, cardOf) {
    if (!open) return;
    draw(entries, cardOf);
  }
  function end() {
    if (!open) return;
    open = false;
    document.body.classList.remove("is-opening");
    bar.inert = false;
    $("ghost-grid").replaceChildren();
    tiles = new Map();
  }
  // Its line in the list of decks, until the deck has its own.
  let listed = false;
  function row() {
    if (!open || listed) return null;
    return TableSketch.deckRow({
      title,
      count: total ? plural("main.cards", total, { n: total }) : "",
      active: true,
      check: t("workspace.inPdf"),
    });
  }
  return {
    show,
    known,
    end,
    row,
    beat,
    isOpen: () => open,
    listed: () => (listed = true),
  };
})();
