/* The place of a deck while it opens: the same bar, sections and tiles the
   grid will have, already with the names and later the colors of the cards. */
window.DeckGhost = (() => {
  "use strict";
  const PULSE = 1800, // same as in style.css
    STEP = 45,
    BASIC = /^(Snow-Covered )?(Plains|Island|Swamp|Mountain|Forest|Wastes)$/;
  const $ = (id) => document.getElementById(id);
  let open = false,
    title = "",
    tiles = new Map();

  // Every waiting tile follows one clock, so the wave goes on unbroken when
  // the real tiles take the place of these.
  const beat = (index, now = performance.now()) =>
    `${Math.round((index % 24) * STEP - (now % PULSE) - PULSE)}ms`;

  function tileFor(entry) {
    const known = tiles.get(entry);
    if (known) return known;
    const tile = document.createElement("div"),
      box = document.createElement("div"),
      name = document.createElement("span");
    tile.className = "card-tile";
    box.className = "tile-open";
    name.className = "tile-name";
    name.textContent = entry.name || "";
    box.append(name);
    if (entry.qty > 1) {
      const qty = document.createElement("span");
      qty.className = "tile-qty";
      qty.textContent = entry.qty;
      box.append(qty);
    }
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
    let index = 0;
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
          ...group.cards.map(({ entry }) => {
            const tile = tileFor(entry);
            tile.style.setProperty("--beat", beat(index++, now));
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
    $("ghost-name").textContent = name;
    draw(entries);
    document.body.classList.add("is-opening");
    document.querySelector(".review-workspace").scrollTop = 0;
  }
  function known(entries, cardOf) {
    if (!open) return;
    draw(entries, cardOf);
    // After the tiles are in place, so the color comes in softly.
    requestAnimationFrame(() => {
      for (const entry of entries) {
        const card = cardOf(entry),
          tile = tiles.get(entry);
        if (card && tile) tile.dataset.tint = cardTint({ english: card });
      }
    });
  }
  function end() {
    if (!open) return;
    open = false;
    document.body.classList.remove("is-opening");
    $("ghost-grid").replaceChildren();
    tiles = new Map();
  }
  // Its line in the list of decks, until the deck has its own.
  let listed = false;
  function row() {
    if (!open || listed) return null;
    const line = document.createElement("div"),
      name = document.createElement("span");
    line.className = "session-deck active is-ghost";
    name.className = "deck-title";
    name.textContent = title;
    line.append(name);
    return line;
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
