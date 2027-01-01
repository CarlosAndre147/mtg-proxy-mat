/* The cards of a list in four views: names, rules, whole cards and piles. It draws the groups
 * it is given (DeckMath.arrange) inside any element, and knows nothing of the page around it.
 * Its styles are in card-views.css. Names and texts come from strangers and are only ever
 * written as text.
 *
 *   const views = CardViews.create({ tag, words, image, onCard, drawn });
 *   views.draw(container, groups, { view, zoom, width, main });
 *
 * tag     the language, as "pt-BR"
 * words   the texts of the headings and of the rules: rest, commander, commanders, creatures,
 *         others, costN, list.multi, type.*, precons.{w,u,b,r,g,c} and the rarities
 * image   (entry, size) -> the address of the card's picture; Scryfall's by default
 * onCard  (entry, button), on a click on a card. A page may instead listen for [data-card]
 *         and ask entryOf(button)
 * drawn   false where the symbols of mana of the site's styles are not loaded
 *
 * An entry is what src/core/deck-math.js takes, with an `id` when its card is known and a
 * `fact` (card-facts.js) for the rules to be written. */
window.CardViews = (() => {
  const M = DeckMath;
  // The width a card wants at each step of `zoom`, and how many cards a phone has across.
  const WIDTHS = [96, 132, 176, 232, 300],
    ON_PHONE = [5, 4, 3, 2, 1],
    GAP = 12,
    PHONE = 560;
  const imageUrl = (id, size, side = "front") => `https://cards.scryfall.io/${size}/${side}/${id[0]}/${id[1]}/${id}.jpg`;
  const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
  const el = (name, className, ...inside) => {
    const node = document.createElement(name);
    if (className) node.className = className;
    node.append(...inside.filter((one) => one != null && one !== "" && one !== false));
    return node;
  };
  const button = (className, ...inside) => Object.assign(el("button", className, ...inside), { type: "button" });
  // How many cards fit side by side.
  const columns = (width, zoom) =>
    width < PHONE ? ON_PHONE[zoom] : Math.max(2, Math.floor((width + GAP) / (WIDTHS[zoom] + GAP)));

  function create({ tag, words, image: imageOf = (one, size) => imageUrl(one.id, size), onCard, drawn = true }) {
    const say = (key, values = {}) => (words[key] ?? key).replace(/\{(\w+)\}/g, (all, name) => values[name] ?? all);
    const number = new Intl.NumberFormat(tag, { maximumFractionDigits: 1 });
    let shown = "text"; // the view drawn last

  /* ---- Symbols and rules ---- */

  const DRAWN = new Set("w u b r g c 2b 2g 2r 2w bg bp br gp gu gw rg rp rw ub up ur wb wp wu".split(" "));
  function symbol(code) {
    const node = el("i"),
      key = code.toLowerCase().replaceAll("/", "");
    if (drawn && DRAWN.has(key)) node.dataset.c = key;
    else if (/^(\d+|x|y|z)$/.test(key)) node.textContent = code.toUpperCase();
    else node.style.backgroundImage = `url(${CardSymbols.pictureOf(code)})`;
    return node;
  }
  function cost(text) {
    const node = el("span", "cost");
    node.setAttribute("aria-hidden", "true");
    for (const [, code] of (text || "").matchAll(/\{([^}]+)\}/g)) node.append(symbol(code));
    return node;
  }
  // The rules as printed: a line for each ability, symbols drawn, reminders leaning.
  function rules(text) {
    return text.split("\n").map((line) => {
      const p = el("p");
      for (const piece of line.split(/(\([^)]*\))/)) {
        if (!piece) continue;
        const into = piece.startsWith("(") ? p.appendChild(el("em")) : p;
        for (const part of CardSymbols.split(piece)) {
          if (part.text) {
            into.append(part.text);
            continue;
          }
          const sign = symbol(part.symbol);
          sign.setAttribute("role", "img");
          sign.setAttribute("aria-label", `{${part.symbol}}`);
          into.append(sign);
        }
      }
      return p;
    });
  }
  const strength = (face) =>
    face.power !== undefined ? `${face.power}/${face.toughness}` : (face.loyalty ?? face.defense ?? "");
  const faceNode = (face, named) =>
    el(
      "div",
      "face",
      ...(named ? [el("h4", "", el("span", "", face.name), cost(face.cost))] : []),
      el("div", "face-type", el("span", "", face.type), strength(face) && el("b", "", strength(face))),
      ...rules(face.text),
    );
  /* ---- Cards ---- */

  const copiesText = (one) => (one.qty > 1 ? el("b", "copies", String(one.qty)) : null);
  const entryOf = new WeakMap(); // the button of a card -> its entry
  const cardButton = (one, className, ...inside) => {
    const node = button(className, ...inside);
    node.dataset.card = one.id;
    entryOf.set(node, one);
    if (onCard) node.addEventListener("click", () => onCard(one, node));
    return node;
  };
  function picture(one, size = "normal") {
    const slot = el("span", "slot"),
      image = new Image(488, 680);
    image.loading = "lazy";
    image.decoding = "async";
    image.alt = "";
    image.src = imageOf(one, size);
    // Without its picture the card keeps the name written under it.
    Reconnect.hideMissing(image);
    Slots.tint(slot, one.colors, one.type);
    slot.append(image);
    return slot;
  }
  // How each view shows a card. A node is made once, so its picture stays loaded.
  const MAKE = {
    text(one) {
      const label = [copiesText(one), el("span", "card-name", one.name), cost(one.cost)],
        node = el("li");
      node.append(one.id ? cardButton(one, "", ...label.filter(Boolean)) : el("span", "", ...label));
      return node;
    },
    rules(one) {
      const face = el(
        "div",
        "rule-say",
        el("h4", "", copiesText(one), el("span", "card-name", one.name), cost(one.cost)),
        ...(one.fact
          ? one.fact.faces.map((side, i) => faceNode(i ? side : { ...side, name: "" }, i > 0))
          : []),
      );
      return el("li", "rule", one.id ? cardButton(one, "", el("span", "sr-only", one.name), picture(one, "small")) : el("span", "slot"), face);
    },
    card(one) {
      const node = el("li", "spot");
      if (one.qty > 1) node.style.setProperty("--more", Math.min(3, one.qty - 1));
      node.append(
        one.id
          ? cardButton(one, "", picture(one), el("span", "card-name", one.name), copiesText(one))
          : el("span", "", el("span", "card-name", one.name)),
      );
      return node;
    },
  };
  let made = { text: new Map(), rules: new Map(), card: new Map() };
  const kindOf = (view) => (view === "text" || view === "rules" ? view : "card");
  function nodeOf(one, view = shown) {
    const kind = kindOf(view),
      kept = made[kind];
    if (!kept.has(one)) kept.set(one, MAKE[kind](one));
    return kept.get(one);
  }

  /* ---- Titles ---- */

  function titleOf(key, by) {
    if (!key) return say("rest");
    if (by === "commander") return say(key);
    if (by === "tag") return key;
    if (key === "Land") return say("type.Land");
    if (by === "type") return say(`type.${key}`);
    if (by === "color") return key === "multi" ? say("list.multi") : say(`precons.${key}`);
    if (by === "rarity") return say(key);
    return key === "7" ? "7+" : key;
  }
  function heading(key, by, entries, name = "h3") {
    const title = titleOf(key, by),
      head = el(name);
    // A mana value alone is a number: it is drawn as the symbol of the game.
    if (by === "cost" && key && key !== "Land") {
      const sign = el("i", "", title);
      sign.setAttribute("role", "img");
      sign.setAttribute("aria-label", say("costN", { n: title }));
      head.append(sign);
    } else head.append(el("span", "", title));
    head.append(" ", el("small", "", number.format(M.copies(entries))));
    return head;
  }

  /* ---- The four views ---- */

  const listOf = (className, entries) => el("ul", className, ...entries.map((one) => nodeOf(one)));

  // Names in columns, or the rules in a grid.
  const written = (groups, className) =>
    el(
      "div",
      className,
      ...groups.map(({ key, by, entries }) => {
        const node = el("div", "", key !== null && heading(key, by, entries), listOf("cards", entries));
        node.dataset.type = key;
        return node;
      }),
    );
  // Whole cards. Small groups share a row, so a row is not left with one card in it.
  function spread(groups, { width: room, zoom }) {
    const most = columns(room, zoom),
      width = (room - (most - 1) * GAP) / most,
      rows = [];
    let left = 0;
    const part = ({ key, by, entries }, n, large = 1) => {
      const node = el("div", "", key !== null && heading(key, by, entries), listOf("spread", entries));
      node.style.setProperty("--n", n);
      if (large > 1) node.className = "is-large";
      return node;
    };
    /* The commander is as large as four cards, or two of them take a row, and the first
     * group begins beside them. On a phone it is one card, or it would be all there is to see. */
    if (groups[0]?.by === "commander" && groups[1] && most > 1) {
      const [leaders, first, ...others] = groups,
        wide = most < 4 ? Math.min(most, leaders.entries.length) : 2,
        large = most < 4 || leaders.entries.length > 1 ? 1 : 2,
        beside = most - wide,
        begins = first.entries.slice(0, beside * large),
        rest = first.entries.slice(beside * large),
        row = el("div", "spread-row", part(leaders, wide, large));
      if (begins.length) {
        const node = part({ ...first, entries: begins }, Math.min(beside, begins.length));
        // The heading counts them all.
        node.querySelector("small").textContent = number.format(M.copies(first.entries));
        node.style.setProperty("--n", beside);
        row.append(node);
      }
      rows.push(row);
      if (rest.length && begins.length) {
        const more = el("div", "spread-row is-rest", part({ key: null, entries: rest }, most));
        rows.push(more);
        groups = others;
      } else groups = begins.length ? others : [first, ...others];
    }
    for (const group of groups) {
      const n = Math.min(most, group.entries.length);
      if (n > left) {
        rows.push(el("div", "spread-row"));
        left = most;
      }
      left -= n;
      rows.at(-1).append(part(group, n));
    }
    const node = el("div", "deck-spread", ...rows);
    node.style.setProperty("--w", Math.floor(width * 100) / 100 + "px");
    return node;
  }

  const TRAY = 10, // around the piles of a group, as in deck-view.css
    BETWEEN = 10, // two piles of the same group
    APART = 14, // two groups
    SMALLEST = 88; // a card in a pile whose name can still be read
  const pile = (entries) => listOf("pile", entries);
  // Beside a pile with more than one copy of a card there is room for how many.
  const COUNT = 14,
    countIn = (entries) => (entries.some((one) => one.qty > 1) ? COUNT : 0);
  /* On a phone the only card of its pile has what it says beside it, not an empty column. */
  function leadTray({ key, by, entries }, size) {
    const [one] = entries,
      tray = el("div", "tray lead-tray", heading(key, by, entries), el("div", "tray-piles", pile(entries), el("div", "lead-say", ...(one.fact ? one.fact.faces.map((face) => faceNode({ ...face, name: "" }, false)) : []))));
    tray.style.setProperty("--w", Math.max(130, Math.floor(size)) + "px");
    return el("div", "pile-row is-full", tray);
  }
  // Every part of the deck has its cards of the size the main one has.
  let mainSize = Infinity;
  function sized(node, size) {
    mainSize = Math.min(mainSize, size);
    node.style.setProperty("--w", Math.floor(size * 100) / 100 + "px");
    return node;
  }
  function piles(groups, { width, zoom, main }) {
    if (main) mainSize = Infinity;
    const most = columns(width, zoom);
    if (groups.some((one) => one.by === "cost") && groups.length > 1) {
      const table = byCost(groups, width, zoom);
      if (table) return table;
    }
    const lead = width < 560 && groups.length > 1 && groups[0].by === "commander" && groups[0].entries.length === 1 ? groups[0] : null;
    if (lead) groups = groups.slice(1);
    const rows = M.piles(groups.map((one) => one.entries.length), most),
      // Every card has the same size, the one that fits the row with the most groups.
      size = Math.min(
        ...rows.map((row) => {
          const columns = row.reduce((n, one) => n + one.columns.length, 0),
            counts = row.reduce((n, one) => n + one.columns.length * countIn(groups[one.index].entries), 0);
          return (width - row.length * 2 * TRAY - (row.length - 1) * APART - (columns - row.length) * BETWEEN - counts) / Math.max(columns, Math.min(most, columns + 1));
        }),
        WIDTHS[zoom] * 1.45 + 60,
        mainSize,
      );
    const node = el(
      "div",
      "deck-piles",
      lead && leadTray(lead, size),
      ...rows.map((row) => {
        const columns = row.reduce((n, one) => n + one.columns.length, 0),
          line = el(
            "div",
            columns >= most ? "pile-row is-full" : "pile-row",
            ...row.map(({ index, columns: cuts }) => {
              const { key, by, entries } = groups[index];
              let from = 0;
              const tray = el(
                "div",
                countIn(entries) ? "tray has-copies" : "tray",
                key !== null && heading(key, by, entries),
                el("div", "tray-piles", ...cuts.map((n) => pile(entries.slice(from, (from += n))))),
              );
              tray.style.setProperty("--n", cuts.length);
              return tray;
            }),
          );
        return line;
      }),
    );
    return sized(node, size);
  }
  /* By cost, as a deck is laid on a table: a pile for each mana value from the left to the
   * right, the creatures in the row above and the other spells under them. The commander
   * and the lands stay at the side. Null when there is no room for it. */
  function byCost(groups, width, zoom) {
    const costs = groups.filter((one) => one.by === "cost" && /^\d$/.test(one.key)),
      aside = groups.filter((one) => !costs.includes(one)),
      rows = [
        ["creatures", (one) => one.type === "Creature"],
        ["others", (one) => one.type !== "Creature"],
      ]
        .map(([key, is]) => ({ key, columns: costs.map((group) => group.entries.filter(is)) }))
        .filter((row) => row.columns.some((column) => column.length));
    if (costs.length < 2 || zoom > 2) return null;
    const most = Math.max(0, ...aside.map((one) => one.entries.length)),
      // Heights in strips of a card, of which a whole one has nine.
      tall = rows.reduce((n, row) => n + Math.max(...row.columns.map((column) => column.length)) + 10, 0),
      sideWith = (n) => aside.reduce((sum, one) => sum + Math.ceil(one.entries.length / n) + 10, 0),
      inTable = countIn(costs.flatMap((one) => one.entries)),
      inSide = countIn(aside.flatMap((one) => one.entries)),
      sizeWith = (n) => {
        const total = costs.length + n,
          trays = n ? 2 : 1;
        return (width - trays * 2 * TRAY - (trays - 1) * APART - (total - trays) * BETWEEN - costs.length * inTable - n * inSide) / total;
      };
    // The side has as many piles as it takes to be no taller than the table, and more on
    // a wide window, before the cards get too large.
    let n = aside.length ? 1 : 0;
    while (n && n < most && (sideWith(n) > tall || sizeWith(n) > 225) && sizeWith(n + 1) >= SMALLEST) n++;
    const size = Math.min(sizeWith(n), zoom < 2 ? WIDTHS[zoom] : 260, mainSize);
    if (size < SMALLEST) return null;
    const table = el("div", inTable ? "tray cost-table has-copies" : "tray cost-table");
    table.style.setProperty("--n", costs.length);
    table.append(...costs.map(({ key, by, entries }) => heading(key, by, entries)));
    for (const { key, columns: cells } of rows) {
      const title = el("h4", "", say(key), " ", el("small", "", String(M.copies(cells.flat()))));
      table.append(title, ...cells.map((cell) => pile(cell)));
    }
    const side = ({ key, by, entries }) =>
      el("div", inSide ? "tray has-copies" : "tray", heading(key, by, entries), el("div", "tray-piles", ...chunks(entries, Math.ceil(entries.length / n)).map(pile)));
    const node = el("div", "deck-piles is-table", table, ...(n ? [el("div", "cost-side", ...aside.map(side))] : []));
    return sized(node, size);
  }
  const DRAW = {
    text: (groups) => written(groups, "deck-types"),
    rules: (groups) => written(groups, "deck-rules"),
    images: spread,
    piles,
  };

  // What each card says takes whole lines, so the titles of two columns are on the same ones.
  const LINE = 21;
  function settle(container) {
    const all = [...container.querySelectorAll(".rule")];
    for (const node of all) node.style.minHeight = "";
    const heights = all.map((node) => node.getBoundingClientRect().height);
    all.forEach((node, i) => (node.style.minHeight = Math.ceil((heights[i] - 0.5) / LINE) * LINE + "px"));
  }
  function draw(container, groups, { view = "text", zoom = 2, width = container.clientWidth, main = true } = {}) {
    shown = view;
    container.classList.add("card-views");
    container.dataset.view = view;
    // Marked before it is drawn: its height depends on the view.
    const node = DRAW[view](groups, { width, zoom: Number(zoom), main });
    container.append(node);
    return node;
  }

    return {
      draw,
      settle,
      heading,
      symbol,
      cost,
      rules,
      face: faceNode,
      strength,
      picture,
      cardButton,
      entryOf: (node) => entryOf.get(node),
      nodeOf,
      // Forgets the cards it made, for another deck.
      reset: () => (made = { text: new Map(), rules: new Map(), card: new Map() }),
    };
  }

  return { create, columns, imageUrl, el, button, WIDTHS };
})();
