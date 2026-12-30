/* The cards of a deck in four views, its numbers and a hand to try, for a precon and for a
 * deck of the community alike. Names and texts come from strangers and are only ever
 * written as text. What each card says comes in one answer from our copy of the cards
 * (server/cards.cjs), or from Scryfall while that copy is out. */
window.DeckView = (() => {
  const { tag, coin, text: WORDS } = window.DECK_VIEW,
    M = DeckMath,
    $ = (id) => document.getElementById(id);
  const say = (key, values = {}) => (WORDS[key] ?? key).replace(/\{(\w+)\}/g, (all, name) => values[name] ?? all);
  const el = (name, className, ...inside) => {
    const node = document.createElement(name);
    if (className) node.className = className;
    node.append(...inside.filter((one) => one != null && one !== "" && one !== false));
    return node;
  };
  const button = (className, ...inside) => Object.assign(el("button", className, ...inside), { type: "button" });
  const number = new Intl.NumberFormat(tag, { maximumFractionDigits: 1 }),
    percent = new Intl.NumberFormat(tag, { style: "percent", maximumFractionDigits: 0 }),
    money = new Intl.NumberFormat(tag, { style: "currency", currency: coin.toUpperCase() }),
    day = new Intl.DateTimeFormat(tag, { dateStyle: "long", timeZone: "UTC" });
  const plurals = new Intl.PluralRules(tag),
    together = new Intl.ListFormat(tag),
    many = (key, n) => say(WORDS[`${key}.${plurals.select(n)}`] ? `${key}.${plurals.select(n)}` : `${key}.other`, { n: number.format(n) });
  // In the middle of a sentence; the nouns of German keep their capital.
  const within = (text) => (tag.startsWith("de") ? text : text.toLocaleLowerCase(tag));
  const calm = matchMedia("(prefers-reduced-motion: reduce)"),
    roomy = matchMedia("(min-width: 1101px)");
  const imageUrl = (id, size, side = "front") => `https://cards.scryfall.io/${size}/${side}/${id[0]}/${id[1]}/${id}.jpg`;

  /* ---- Symbols and rules ---- */

  const DRAWN = new Set("w u b r g c 2b 2g 2r 2w bg bp br gp gu gw rg rp rw ub up ur wb wp wu".split(" "));
  function symbol(code) {
    const node = el("i"),
      key = code.toLowerCase().replaceAll("/", "");
    if (DRAWN.has(key)) node.dataset.c = key;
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
  const priceText = (fact) => (fact?.[coin] > 0 ? money.format(fact[coin] / 100) : "");
  const faceNode = (face, named) =>
    el(
      "div",
      "face",
      ...(named ? [el("h4", "", el("span", "", face.name), cost(face.cost))] : []),
      el("div", "face-type", el("span", "", face.type), strength(face) && el("b", "", strength(face))),
      ...rules(face.text),
    );
  // Everything there is to read about a card.
  function about(one) {
    const { fact } = one;
    if (!fact) return [];
    const two = fact.faces.length > 1;
    return [
      ...(two || !fact.cost ? [] : [el("div", "face-cost", cost(fact.cost))]),
      ...fact.faces.map((face) => faceNode(face, two)),
      el(
        "p",
        "face-from",
        el("span", "", `${fact.setName} ${fact.number}`),
        fact.rarity && el("span", "", say(fact.rarity)),
        priceText(fact) && el("span", "", priceText(fact)),
      ),
    ];
  }

  /* ---- What the cards say ---- */

  const known = new Map(); // id or set/number -> fact
  let pricedOn = "";
  const keyOf = (one) => one.id || (one.print ? `${one.print.set}/${one.print.cn}` : one.name);
  const wanted = (one) =>
    one.id ? { id: one.id } : one.print ? { set: one.print.set, collector_number: one.print.cn } : { name: one.name };
  const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
  const post = (url, body, signal) =>
    fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });

  // Puts in each entry what is known of its card. False when some could not be asked for.
  async function learn(entries, signal) {
    const missing = [...new Map(entries.filter((one) => !known.has(keyOf(one))).map((one) => [keyOf(one), one])).values()];
    const left = [];
    await Promise.all(
      chunks(missing, 100).map(async (some) => {
        try {
          const response = await post("/api/cards/facts", { cards: some.map(wanted) }, signal);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const { date, cards } = await response.json();
          pricedOn = date || pricedOn;
          cards.forEach((fact, i) => (fact ? known.set(keyOf(some[i]), fact) : left.push(some[i])));
        } catch (error) {
          if (signal?.aborted) throw error;
          left.push(...some);
        }
      }),
    );
    // Scryfall takes two of these a second.
    for (const [i, some] of chunks(left, 75).entries()) {
      try {
        if (i) await new Promise((r) => setTimeout(r, 600));
        const response = await post("https://api.scryfall.com/cards/collection", { identifiers: some.map(wanted) }, signal);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        for (const card of (await response.json()).data) {
          const fact = CardFacts.of(card),
            asked = some.find((one) => one.id === card.id || (one.print?.set === card.set && one.print?.cn === card.collector_number) || one.name === card.name);
          if (asked) known.set(keyOf(asked), fact);
          pricedOn ||= new Date().toISOString().slice(0, 10);
        }
      } catch (error) {
        if (signal?.aborted) throw error;
        break;
      }
    }
    for (const one of entries) {
      const fact = known.get(keyOf(one));
      if (!fact) continue;
      one.fact = fact;
      one.id ||= fact.id;
      one.type ||= M.typeOf(fact.type);
      one.cost ||= fact.cost;
      one.value ??= fact.value;
      one.colors ??= fact.colors;
      one.back ??= fact.back;
      known.set(one.id, fact);
    }
  }

  /* ---- The deck on the page ---- */

  const KEPT = "proxy-mat-list-view",
    KEPT_ZOOM = "proxy-mat-deck-zoom";
  const room = $("room"),
    form = room.querySelector(".list-controls"),
    parts = room.querySelector(".deck-parts"),
    pane = room.querySelector(".card-pane"),
    zoomer = form.zoom;
  const state = { view: "text", group: "type", sort: "cost" };
  let deck = null, // { entries, tokens, leaders, about, onFilter }
    filters = {},
    ready = false, // whether what the cards say is here
    lost = null, // tries again, once it did not come
    openMaybe = false,
    reading = null;
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT) || "{}");
    if (form.querySelector(`[data-view="${kept.view}"]`)) state.view = kept.view;
    if (M.GROUPS[kept.group]) state.group = kept.group;
    if (M.ORDERS[kept.sort]) state.sort = kept.sort;
  } catch {}

  const part = (section) => deck.entries.filter((one) => one.section === section);
  const played = () => deck.entries.filter((one) => one.section === "commander" || one.section === "mainboard");
  // What is chosen, or what can be shown of this deck instead.
  const grouping = () => (state.group === "tag" && deck && !deck.entries.some((one) => one.tags?.length) ? "type" : state.group);
  const needsFacts = () =>
    state.view === "rules" || state.group === "rarity" || ["rarity", "price"].includes(state.sort) || !!(filters.text || filters.makes || filters.rarity);

  const copiesText = (one) => (one.qty > 1 ? el("b", "copies", String(one.qty)) : null);
  const entryOf = new WeakMap(); // the button of a card -> its entry
  const cardButton = (one, className, ...inside) => {
    const node = button(className, ...inside);
    node.dataset.card = one.id;
    entryOf.set(node, one);
    return node;
  };
  function picture(one, size = "normal") {
    const slot = el("span", "slot"),
      image = new Image(488, 680);
    image.loading = "lazy";
    image.decoding = "async";
    image.alt = "";
    image.src = imageUrl(one.id, size);
    // Without its picture the card keeps the name written under it.
    image.addEventListener("error", () => image.remove());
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
  function nodeOf(one) {
    const kind = kindOf(state.view),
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

  /* ---- How large the cards are ---- */

  // The width a card wants at each step, and how many cards a phone has across.
  const WIDTHS = [96, 132, 176, 232, 300],
    ON_PHONE = [5, 4, 3, 2, 1],
    GAP = 12;
  let kept = null;
  try {
    kept = localStorage.getItem(KEPT_ZOOM);
  } catch {}
  zoomer.value = kept in WIDTHS ? kept : parts.clientWidth < 560 ? 3 : 2;
  const widthOf = () => parts.clientWidth || parts.parentElement.clientWidth;
  function across() {
    const width = widthOf();
    return width < 560 ? ON_PHONE[zoomer.value] : Math.max(2, Math.floor((width + GAP) / (WIDTHS[zoomer.value] + GAP)));
  }

  /* ---- The four views ---- */

  function groupsOf(entries, isMain) {
    const by = grouping(),
      leaders = isMain ? entries.filter((one) => one.section === "commander") : [],
      groups = M.group(entries.filter((one) => one.section !== "commander"), by, state.sort, tag).map((one) => ({ ...one, by }));
    if (leaders.length) groups.unshift({ key: leaders.length > 1 ? "commanders" : "commander", by: "commander", entries: leaders });
    return groups;
  }
  const listOf = (className, entries) => el("ul", className, ...entries.map(nodeOf));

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
  function spread(groups) {
    const most = across(),
      width = (widthOf() - (most - 1) * GAP) / most,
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
  function piles(groups, isMain) {
    if (isMain) mainSize = Infinity;
    const most = across(),
      width = widthOf();
    if (grouping() === "cost" && groups.length > 1) {
      const table = byCost(groups, width);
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
        WIDTHS[zoomer.value] * 1.45 + 60,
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
  function byCost(groups, width) {
    const costs = groups.filter((one) => one.by === "cost" && /^\d$/.test(one.key)),
      aside = groups.filter((one) => !costs.includes(one)),
      rows = [
        ["creatures", (one) => one.type === "Creature"],
        ["others", (one) => one.type !== "Creature"],
      ]
        .map(([key, is]) => ({ key, columns: costs.map((group) => group.entries.filter(is)) }))
        .filter((row) => row.columns.some((column) => column.length));
    if (costs.length < 2 || zoomer.value > 2) return null;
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
    const size = Math.min(sizeWith(n), zoomer.value < 2 ? WIDTHS[zoomer.value] : 260, mainSize);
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

  /* ---- Drawing the list ---- */

  function partOf(key, entries, title, folds = false) {
    if (!entries.length) return null;
    const isMain = key === "main",
      node = el("section", "deck-part");
    node.dataset.part = key;
    const n = el("small", "", number.format(M.copies(entries)));
    if (folds) {
      const fold = button("", title, " ", n);
      fold.setAttribute("aria-expanded", String(openMaybe));
      fold.onclick = () => {
        openMaybe = !openMaybe;
        draw();
        parts.querySelector("[aria-expanded]")?.focus({ preventScroll: true });
      };
      node.append(el("h2", "folds", fold));
      if (!openMaybe) return node;
    } else if (!isMain) node.append(el("h2", "", title, " ", n));
    // Tokens have no cost or color to be apart by.
    const groups = key === "tokens" ? [{ key: null, by: "", entries }] : groupsOf(entries, isMain);
    // Marked before it is drawn: its height depends on the view.
    node.append(DRAW[state.view](groups, isMain));
    return node;
  }
  function markView() {
    room.dataset.view = state.view;
    for (const one of form.querySelectorAll("[data-view]")) one.setAttribute("aria-pressed", String(one.dataset.view === state.view));
    form.group.value = grouping();
    form.sort.value = state.sort;
  }
  markView();
  function draw({ fade = false } = {}) {
    if (!deck) return;
    markView();
    document.documentElement.classList.remove("has-own-list");
    // What it is ordered by has not come yet: the places wait.
    if (needsFacts() && !ready) {
      if (lost) parts.replaceChildren(trouble());
      else if (!parts.querySelector(".deck-lines")) parts.replaceChildren(lines());
      return;
    }
    const all = deck.entries.length,
      shown = M.pick(deck.entries, filters),
      inPart = (section) => shown.filter((one) => one.section === section);
    parts.replaceChildren(
      ...[
        partOf("main", [...inPart("commander"), ...inPart("mainboard")]),
        partOf("sideboard", inPart("sideboard"), say("sideboard")),
        shown === deck.entries && partOf("tokens", deck.tokens, say("tokens")),
        partOf("maybeboard", inPart("maybeboard"), say("maybeboard"), shown === deck.entries),
      ].filter(Boolean),
    );
    room.querySelector(".room-none").hidden = !!shown.length || !all;
    alignRules();
    Slots.watch(parts);
    drawFilters(shown);
    if (fade) arrive(parts);
  }
  // What each card says takes whole lines, so the titles of two columns are on the same ones.
  const LINE = 21;
  function alignRules() {
    if (state.view !== "rules") return;
    const all = [...parts.querySelectorAll(".rule")];
    for (const node of all) node.style.minHeight = "";
    const heights = all.map((node) => node.getBoundingClientRect().height);
    all.forEach((node, i) => (node.style.minHeight = Math.ceil((heights[i] - 0.5) / LINE) * LINE + "px"));
  }
  // What the cards say did not come. It is asked for again by itself, or by the button.
  function trouble() {
    const again = button("", say("retry"));
    again.addEventListener("click", () => {
      again.disabled = true;
      lost();
    });
    Reconnect.waits(again);
    return el("div", "room-lost", el("p", "", say("lost")), again);
  }
  const lines = () => {
    const node = el("div", "deck-lines", ...Array.from({ length: 3 }, () => el("div", "", ...Array.from({ length: 12 }, () => el("i")))));
    node.setAttribute("aria-hidden", "true");
    return node;
  };
  const arrive = (node) =>
    node.animate?.([{ opacity: 0.35 }, { opacity: 1 }], { duration: calm.matches ? 100 : 160, easing: "ease-out" });

  /* Changes how the list is drawn without losing the card that was being looked at: the one
   * nearest to the middle of the window stays at its height. */
  function keepPlace(change) {
    const middle = innerHeight / 2,
      top = form.getBoundingClientRect().bottom;
    let seen = null,
      away = Infinity;
    if (parts.getBoundingClientRect().top < top - 4)
      for (const node of parts.querySelectorAll("[data-card]")) {
        const r = node.getBoundingClientRect(),
          far = Math.abs(r.top + r.height / 2 - middle);
        if (r.bottom > top && r.top < innerHeight && far < away) [seen, away] = [{ one: entryOf.get(node), at: r.top }, far];
      }
    change();
    const node = seen?.one && made[kindOf(state.view)].get(seen.one)?.querySelector("[data-card]");
    if (node?.isConnected) scrollBy({ top: node.getBoundingClientRect().top - Math.max(seen.at, form.getBoundingClientRect().bottom + 34), behavior: "instant" });
  }
  function choose(change) {
    keepPlace(() => {
      Object.assign(state, change);
      draw({ fade: true });
    });
    try {
      localStorage.setItem(KEPT, JSON.stringify(state));
    } catch {}
  }
  form.addEventListener("click", (e) => {
    const view = e.target.closest("[data-view]")?.dataset.view;
    if (view && view !== state.view) choose({ view });
  });
  form.addEventListener("change", (e) => {
    if (e.target === form.group || e.target === form.sort) choose({ [e.target.name]: e.target.value });
  });
  zoomer.addEventListener("input", () => {
    keepPlace(() => draw());
    try {
      localStorage.setItem(KEPT_ZOOM, zoomer.value);
    } catch {}
  });
  let drawnAt = 0;
  new ResizeObserver(([{ contentRect }]) => {
    const width = Math.round(contentRect.width);
    if (!width || width === drawnAt) return;
    const first = !drawnAt;
    drawnAt = width;
    if (first || !deck) return;
    if (kindOf(state.view) === "card") requestAnimationFrame(() => keepPlace(() => draw()));
    else if (state.view === "rules") requestAnimationFrame(alignRules);
  }).observe(parts);

  /* ---- Which cards ---- */

  const colorName = (color) => within(say(`precons.${color}`));
  const LABEL = {
    text: (v) => `“${v}”`,
    cost: (v) => say("costN", { n: v === "7" ? "7+" : v }),
    type: (v) => say(`type.${v}`),
    asks: (v) => say("asksFor", { color: colorName(v) }),
    makes: (v) => say("makes", { color: colorName(v) }),
    rarity: (v) => say(v),
    names: () => filters.why,
  };
  const on = () => Object.keys(filters).filter((name) => LABEL[name] && filters[name]);
  function drawFilters(shown) {
    const bar = room.querySelector(".list-on"),
      names = on(),
      played = (list) => M.copies(list.filter((one) => one.section !== "maybeboard"));
    bar.hidden = !names.length;
    bar.querySelector("b").textContent = names.length ? say("some", { n: played(shown), all: played(deck.entries) }) : "";
    const tags = names.map((name) => {
      const node = button("", LABEL[name](filters[name]), cross());
      node.addEventListener("click", () => filter({ [name]: "" }));
      return node;
    });
    if (names.length > 1) {
      const all = button("quiet", say("clear"));
      all.addEventListener("click", () => filter(Object.fromEntries(names.map((name) => [name, ""]))));
      tags.push(all);
    }
    bar.querySelector("span").replaceChildren(...tags);
    for (const node of document.querySelectorAll("[data-cost]")) if (node.closest("[data-curve]")) node.setAttribute("aria-pressed", String(filters.cost === node.dataset.cost));
    if (form.find.value !== (filters.text || "")) form.find.value = filters.text || "";
  }
  function cross() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"),
      line = document.createElementNS("http://www.w3.org/2000/svg", "path");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    line.setAttribute("d", "M6 6l12 12M18 6L6 18");
    svg.append(line);
    return svg;
  }
  function filter(change, { show = false } = {}) {
    filters = { ...filters, ...change };
    draw();
    if (!show) return;
    open("cards");
    // The list may be out of sight, under or over the chart.
    const { top } = room.getBoundingClientRect();
    if (top < 0 || top > innerHeight * 0.55) room.scrollIntoView({ behavior: calm.matches ? "instant" : "smooth" });
  }
  // One at a time: another bar of the same chart takes the place of this one.
  const toggle = (name, value) => filter({ [name]: filters[name] === value ? "" : value }, { show: true });
  let typing;
  form.find.addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(() => filter({ text: form.find.value.trim() }), 90);
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    form.find.blur();
  });
  document.addEventListener("click", (e) => {
    const bar = e.target.closest("[data-curve] [data-cost]");
    if (bar) toggle("cost", bar.dataset.cost);
  });

  /* ---- The parts of the page ---- */

  const tabs = [...room.querySelectorAll("[role=tab]")],
    nameOf = (node) => node.id.replace("room-tab-", "");
  let current = "cards";
  function open(name) {
    if (name === current) return;
    current = name;
    for (const node of tabs) {
      const here = nameOf(node) === name;
      node.setAttribute("aria-selected", String(here));
      node.tabIndex = here ? 0 : -1;
      $(`room-${nameOf(node)}`).hidden = !here;
    }
    if (name === "stats") drawStats();
    if (name === "hand" && !hand) deal();
    // The parts are not as long as each other: this one shows from its beginning.
    if (room.getBoundingClientRect().top < 0) room.scrollIntoView({ behavior: "instant" });
    arrive($(`room-${name}`));
  }
  for (const node of tabs) {
    node.addEventListener("click", () => open(nameOf(node)));
    node.addEventListener("keydown", (e) => {
      const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!by) return;
      const next = tabs.at((tabs.indexOf(node) + by) % tabs.length);
      open(nameOf(next));
      next.focus();
    });
  }

  /* ---- Curve ---- */

  function drawCurve(list, entries) {
    const steps = M.curve(entries),
      peak = Math.max(1, ...steps.map((one) => one.creatures + one.others));
    [...list.children].forEach((li, i) => {
      const { creatures, others } = steps[i],
        n = creatures + others;
      li.style.setProperty("--a", (creatures / peak).toFixed(3));
      li.style.setProperty("--b", (others / peak).toFixed(3));
      li.querySelector("b").textContent = n || "";
      li.firstElementChild.disabled = !n;
      li.firstElementChild.title = n ? `${say("creatures")} ${creatures}, ${within(say("others"))} ${others}` : "";
    });
  }
  function drawHead() {
    // On the widest windows there is room at the top for more than the curve.
    const beside = document.querySelector("[data-more-facts]");
    if (beside) beside.replaceChildren(...(ready && played().length ? [manaFigure(), typesFigure()] : []));
    const list = document.querySelector("[data-curve]"),
      line = document.querySelector("[data-average]");
    if (!list) return;
    drawCurve(list, played());
    const { spells, all } = M.averages(played());
    if (line) line.textContent = played().length ? say("average", { a: number.format(spells), b: number.format(all) }) : "";
  }

  /* ---- Numbers ---- */

  const figure = (title, ...inside) => el("section", "figure-box", el("h3", "", title), ...inside);
  const named = (name, node) => (node && node.classList.add(name), node);
  const places = (n) => {
    const node = el("div", "figure-wait", ...Array.from({ length: n }, () => el("i")));
    node.setAttribute("aria-hidden", "true");
    return node;
  };
  // Rows of a name, a bar and a number. A row is a button that leaves its cards in the list.
  function bars(rows, name) {
    const peak = Math.max(1, ...rows.map((row) => row.n));
    return el(
      "ul",
      "bars",
      ...rows.map(({ key, title, n }) => {
        const bar = el("i"),
          node = button("", el("span", "", title), bar, el("b", "", number.format(n)));
        bar.style.setProperty("--n", (n / peak).toFixed(3));
        node.setAttribute("aria-pressed", String(filters[name] === key));
        node.addEventListener("click", () => toggle(name, key));
        return el("li", "", node);
      }),
    );
  }
  const typesFigure = () => figure(say("types"), bars(M.types(played()).map((one) => ({ ...one, title: say(`type.${one.key}`) })), "type"));
  function manaFigure() {
    const rows = M.manaOf(played()),
      peak = Math.max(0.01, ...rows.flatMap((row) => [row.asked, row.made]));
    const bar = (row, kind, share, n) => {
      const line = el("i"),
        node = button(`is-${kind}`, line, el("b", "", n ? percent.format(share) : "0"), n > 0 && el("small", "", number.format(n)));
      line.style.setProperty("--n", (share / peak).toFixed(3));
      node.disabled = !n;
      node.title = say(kind);
      node.setAttribute("aria-label", `${say(`precons.${row.color}`)}, ${say(kind)}: ${number.format(n)}, ${percent.format(share)}`);
      const by = kind === "asked" ? "asks" : "makes";
      node.setAttribute("aria-pressed", String(filters[by] === row.color));
      node.addEventListener("click", () => toggle(by, row.color));
      return node;
    };
    const signs = rows.map((row) => {
      const sign = el("i", "mana-sign");
      sign.dataset.c = row.color;
      return el("li", "", sign, el("div", "", bar(row, "asked", row.asked, row.symbols), bar(row, "made", row.made, row.sources)));
    });
    return figure(say("colors"), el("ul", "mana-rows", ...signs), el("p", "key", el("span", "", say("asked")), el("span", "", say("made"))));
  }

  const chance = { wanted: 3, what: "Land", turn: 3, starts: false };
  function chanceFigure() {
    // The commander is never drawn.
    const library = part("mainboard"),
      size = M.copies(library),
      tags = grouping() === "tag" ? M.group(library, "tag", "name", tag).filter((one) => one.key) : [];
    const listed = on().length ? M.pick(library, filters) : [];
    const sets = new Map([
      ...M.types(library).map(({ key }) => [key, [say(`type.${key}`), library.filter((one) => one.type === key)]]),
      ...tags.map((one) => [`tag ${one.key}`, [one.key, one.entries]]),
      ...(listed.length ? [["listed", [say("filtered", { n: M.copies(listed) }), listed]]] : []),
    ]);
    if (!sets.size) return "";
    if (!sets.has(chance.what)) chance.what = sets.has("Land") ? "Land" : sets.keys().next().value;
    const what = el("select", "", ...[...sets].map(([key, [title]]) => Object.assign(el("option", "", title), { value: key })));
    what.value = chance.what;
    what.setAttribute("aria-label", say("of"));
    const stepper = (name, max) => {
      const value = el("output", "", String(chance[name])),
        by = (d, label, sign) => {
          const node = button("", sign);
          node.setAttribute("aria-label", say(label));
          node.addEventListener("click", () => {
            chance[name] = Math.min(max, Math.max(1, chance[name] + d));
            value.textContent = chance[name];
            update();
          });
          return node;
        };
      return el("span", "stepper", by(-1, "less", "−"), value, by(1, "more", "+"));
    };
    const TURNS = 10,
      turns = Array.from({ length: TURNS }, (_, i) => {
        const node = button("", el("b"), el("i"), el("span", "", String(i + 1)));
        node.addEventListener("click", () => {
          chance.turn = i + 1;
          turn.querySelector("output").textContent = i + 1;
          update();
        });
        return node;
      }),
      turn = stepper("turn", TURNS),
      result = el("output", "chance-now"),
      order = el(
        "div",
        "segmented",
        ...["follows", "starts"].map((key) => {
          const node = button("", say(key));
          node.dataset.order = key;
          node.addEventListener("click", () => {
            chance.starts = key === "starts";
            update();
          });
          return node;
        }),
      );
    function update() {
      const hits = M.copies(sets.get(chance.what)[1]),
        of = (turn) => M.atLeast(chance.wanted, { size, hits, seen: M.seenBy(turn, chance.starts) });
      result.textContent = percent.format(of(chance.turn));
      turns.forEach((node, i) => {
        const p = of(i + 1);
        node.firstElementChild.textContent = percent.format(p);
        node.style.setProperty("--n", p.toFixed(3));
        node.setAttribute("aria-pressed", String(i + 1 === chance.turn));
        node.setAttribute("aria-label", `${say("turn", { n: i + 1 })}, ${percent.format(p)}`);
      });
      for (const node of order.children) node.setAttribute("aria-pressed", String((node.dataset.order === "starts") === chance.starts));
    }
    what.addEventListener("change", () => {
      chance.what = what.value;
      update();
    });
    update();
    const field = (title, node) => el("div", "field", el("span", "", title), node);
    const box = figure(
      say("chance"),
      el("div", "chance-ask", field(say("atLeast"), stepper("wanted", 7)), field(say("of"), what), field(say("byTurn"), turn), order),
      el("div", "chance-says", result, el("div", "turns", ...turns)),
    );
    box.classList.add("is-wide");
    return box;
  }
  const NAMES = {
    standard: "Standard", pioneer: "Pioneer", modern: "Modern", legacy: "Legacy", vintage: "Vintage", pauper: "Pauper",
    premodern: "Premodern", commander: "Commander", duel: "Duel Commander", predh: "PreDH", paupercommander: "Pauper Commander",
  };
  function formatsFigure() {
    const found = M.formats(deck.entries);
    if (!found.length) return "";
    return figure(
      say("formats"),
      el(
        "ul",
        "formats",
        ...found.map(({ format, out, sized }) => {
          const name = el("span", "", NAMES[format]);
          if (!out.length) {
            const row = el("li", sized ? "is-in" : "", name, el("span", "", sized ? "✓" : say("size")));
            if (sized) row.lastChild.setAttribute("aria-label", say("legal"));
            return row;
          }
          const open = button("", many("out", out.length));
          open.addEventListener("click", () => filter({ names: out, why: say("notIn", { format: NAMES[format] }) }, { show: true }));
          return el("li", "", name, open);
        }),
      ),
    );
  }
  function priceFigure() {
    const { sum, missing } = M.price(played(), coin);
    if (!sum || !pricedOn) return "";
    const dear = [...played()].filter((one) => one.fact?.[coin]).sort((a, b) => b.fact[coin] - a.fact[coin]).slice(0, 6);
    return figure(
      say("prices"),
      el("p", "price-sum", money.format(sum / 100)),
      el(
        "ol",
        "dear",
        ...dear.map((one) => el("li", "", cardButton(one, "", el("span", "card-name", one.name), el("b", "", priceText(one.fact))))),
      ),
      el("p", "deck-from", say("priceFrom", { shop: coin === "eur" ? "Cardmarket" : "TCGplayer", date: day.format(new Date(`${pricedOn}T12:00:00Z`)) })),
      missing > 0 && el("p", "deck-from", many("noPrice", missing)),
    );
  }
  function drawStats() {
    const box = $("room-stats"),
      cards = played(),
      list = document.querySelector("[data-curve]").cloneNode(true),
      { spells, all } = M.averages(cards);
    drawCurve(list, cards);
    for (const node of list.querySelectorAll("button")) node.setAttribute("aria-pressed", String(filters.cost === node.dataset.cost));
    const legend = el("p", "key", el("span", "", say("creatures")), el("span", "", say("others"))),
      waits = (title, n, make) => (ready ? make() : !lost && figure(title, places(n)));
    box.replaceChildren(
      ...[
        figure(say("precons.curve"), list, legend, el("p", "deck-from", say("average", { a: number.format(spells), b: number.format(all) }))),
        waits(say("colors"), 6, manaFigure),
        typesFigure(),
        waits(say("rarities"), 4, () => figure(say("rarities"), bars(M.rarities(cards).map((one) => ({ ...one, title: say(one.key) })), "rarity"))),
        chanceFigure(),
        waits(say("formats"), 5, formatsFigure),
        named("is-prices", waits(say("prices"), 7, priceFigure)),
        lost && trouble(),
      ].filter(Boolean),
    );
  }

  /* ---- A hand ---- */

  let hand = null; // { cards: the deck shuffled, drawn }
  function deal() {
    const box = $("room-hand"),
      again = button("", say("newHand")),
      more = button("", say("draw")),
      line = el("p", "hand-line"),
      list = el("ul", "hand-cards");
    line.setAttribute("role", "status");
    box.replaceChildren(el("div", "hand-ways", again, more, line), list);
    const card = (one, i) => {
      const node = el("li", "", one.id ? cardButton(one, "", picture(one), el("span", "card-name", one.name)) : el("span", "", one.name));
      node.style.setProperty("--i", i);
      return node;
    };
    const tell = () => {
      const cards = hand.cards.slice(0, hand.drawn),
        lands = cards.filter(M.isLand).length;
      line.replaceChildren(el("span", "", together.format([many("lands", lands), many("spells", cards.length - lands)])), el("span", "", say("deckLeft", { n: hand.cards.length - hand.drawn })));
      more.disabled = hand.drawn >= hand.cards.length;
    };
    const start = () => {
      hand = { cards: M.shuffled(part("mainboard")), drawn: 0 };
      hand.drawn = Math.min(7, hand.cards.length);
      list.replaceChildren(...hand.cards.slice(0, hand.drawn).map(card));
      Slots.watch(list);
      tell();
    };
    again.addEventListener("click", start);
    more.addEventListener("click", () => {
      const one = card(hand.cards[hand.drawn++], 0);
      list.append(one);
      Slots.watch(one);
      tell();
      one.scrollIntoView({ block: "nearest", behavior: calm.matches ? "instant" : "smooth" });
    });
    start();
  }

  /* ---- The card beside the list ---- */

  const paneSlot = el("div", "slot"),
    paneSay = el("div", "pane-say");
  pane.append(paneSlot, paneSay);
  let inPane = null;
  function look(one) {
    if (!one?.id || one === inPane) return;
    inPane = one;
    Slots.show(paneSlot, imageUrl(one.id, "normal"));
    paneSay.replaceChildren(el("h3", "", one.name), ...about(one));
  }
  /* The first card there is one that is not at the top of the page already: of the others,
   * the one that costs the most to buy. */
  function firstToLook() {
    const above = new Set([...document.querySelectorAll(".deck-top [data-card], .deck-moves [data-card]")].map((node) => node.dataset.card)),
      others = part("mainboard").filter((one) => one.id && !M.isLand(one) && !above.has(one.id) && one.id !== deck.cover);
    return others.sort((a, b) => (b.fact?.[coin] || 0) - (a.fact?.[coin] || 0) || b.value - a.value)[0] || deck.entries.find((one) => one.id);
  }
  const usesPane = () => state.view === "text" && roomy.matches;

  /* Without room for it, the card shows beside its name while the mouse is there, or in the
   * middle of the screen while a finger holds the name. */
  const peek = el("div", "card-peek", el("div", "slot"));
  peek.popover = "manual";
  document.body.append(peek);
  let hovered = null,
    holding = 0,
    held = false;
  const hidePeek = () => {
    hovered = null;
    clearTimeout(holding);
    if (peek.matches(":popover-open")) peek.hidePopover();
  };
  function showPeek(node, inMiddle) {
    // Beside another name it is another card, so the last one does not wait there.
    peek.firstElementChild.replaceChildren();
    Slots.show(peek.firstElementChild, imageUrl(node.dataset.card, "normal"));
    peek.classList.toggle("is-held", inMiddle);
    peek.showPopover();
    if (inMiddle) return void (peek.style.left = peek.style.top = "");
    const r = node.getBoundingClientRect(),
      { offsetWidth: w, offsetHeight: h } = peek,
      right = r.right + 14;
    peek.style.left = (right + w + 8 <= document.documentElement.clientWidth ? right : Math.max(8, r.left - w - 20)) + "px";
    peek.style.top = Math.max(8, Math.min(innerHeight - h - 8, r.top + r.height / 2 - h / 2)) + "px";
  }
  const NAMES_ONLY = ".room[data-view=text] .cards [data-card], .dear [data-card]";
  let looking;
  document.addEventListener("pointerover", (e) => {
    const node = e.pointerType === "mouse" && e.target.closest?.(NAMES_ONLY);
    if (node && usesPane() && parts.contains(node)) {
      clearTimeout(looking);
      looking = setTimeout(() => look(entryOf.get(node)), 40);
      return;
    }
    if (node === hovered) return;
    if (!node) return hidePeek();
    hovered = node;
    showPeek(node, false);
  });
  parts.addEventListener("focusin", (e) => usesPane() && look(entryOf.get(e.target.closest("[data-card]"))));
  document.addEventListener("pointerdown", (e) => {
    held = false;
    const node = e.pointerType !== "mouse" && e.target.closest?.(NAMES_ONLY);
    if (!node) return;
    clearTimeout(holding);
    holding = setTimeout(() => {
      held = true;
      showPeek(node, true);
    }, 320);
  });
  for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, hidePeek);
  document.addEventListener("contextmenu", (e) => e.target.closest?.(NAMES_ONLY) && (held || holding) && matchMedia("(pointer: coarse)").matches && e.preventDefault());
  document.addEventListener("scroll", hidePeek, { passive: true });
  document.documentElement.addEventListener("pointerleave", hidePeek);

  /* ---- One card, large ---- */

  const viewer = $("card-view"),
    slot = viewer.querySelector(".card-view-slot"),
    words = viewer.querySelector(".card-view-say"),
    flip = viewer.querySelector("[data-turn]");
  let queue = [],
    place = 0,
    flipped = false;
  const cardOf = (node) => {
    const one = entryOf.get(node);
    if (one) return one;
    // A card outside the list, as those at the top of the page.
    const named = node.querySelector(".card-name") || node.querySelector("img:last-of-type");
    return { id: node.dataset.card, name: node.dataset.name || named?.alt || named?.textContent || "", back: "back" in node.dataset, fact: known.get(node.dataset.card) };
  };
  const steps = [...viewer.querySelectorAll("[data-step]")];
  function show() {
    const node = queue[place],
      one = cardOf(node);
    Slots.show(slot, imageUrl(one.id, "large", flipped ? "back" : "front"), {
      alt: one.name,
      first: flipped ? null : node.querySelector(".slot img:last-child"),
    });
    $("card-view-name").textContent = one.name;
    words.replaceChildren(...about(one));
    words.scrollTop = 0;
    flip.hidden = !one.back;
    for (const b of steps) b.style.visibility = queue.length > 1 ? "" : "hidden";
    for (const d of [1, -1]) new Image().src = imageUrl(queue.at((place + d) % queue.length).dataset.card, "large");
  }
  const step = (d) => {
    place = (place + d + queue.length) % queue.length;
    flipped = false;
    show();
  };
  document.addEventListener("click", (e) => {
    const node = e.target.closest("[data-card]");
    if (!node) return;
    // The finger was only looking.
    if (held) return void (held = false);
    // In a pile the first touch lifts the card and the next one opens it.
    const spot = node.closest(".pile > li");
    if (spot && e.pointerType === "touch" && spot.nextElementSibling && !spot.classList.contains("is-up")) {
      for (const other of parts.querySelectorAll(".is-up")) other.classList.remove("is-up");
      spot.classList.add("is-up");
      return;
    }
    hidePeek();
    queue = [...node.closest(".deck-parts, .dear, .hand-cards, .deck-art, section").querySelectorAll("[data-card]")];
    place = queue.indexOf(node);
    flipped = false;
    slot.replaceChildren();
    show();
    viewer.showModal();
  });
  // Touching anything else puts the lifted card back.
  document.addEventListener("pointerdown", (e) => {
    const up = parts.querySelector(".is-up");
    if (up && !up.contains(e.target) && !viewer.open) up.classList.remove("is-up");
  });
  for (const b of steps) b.addEventListener("click", () => step(Number(b.dataset.step)));
  flip.addEventListener("click", () => {
    flipped = !flipped;
    show();
  });
  viewer.addEventListener("keydown", (e) => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (d) step(d);
  });
  // A click outside closes it, also in browsers without closedby.
  viewer.addEventListener("click", (e) => {
    const r = viewer.getBoundingClientRect();
    if (e.target === viewer && (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right)) viewer.close();
  });
  let touchX = null;
  slot.addEventListener("pointerdown", (e) => (touchX = e.pointerType === "mouse" ? null : e.clientX));
  slot.addEventListener("pointerup", (e) => {
    const d = touchX === null ? 0 : e.clientX - touchX;
    touchX = null;
    if (Math.abs(d) > 40) step(d < 0 ? 1 : -1);
  });
  // On close, the page stays on the card where the visitor stopped.
  viewer.addEventListener("close", () => queue[place]?.focus());

  /* ---- The list, to paste somewhere else ---- */

  const line = (one) => {
    const { set = one.fact?.set, cn = one.fact?.number } = one.print || {};
    return `${one.qty} ${one.name}${set && cn ? ` (${set.toUpperCase()}) ${cn}` : ""}`;
  };
  function listText() {
    const side = part("sideboard");
    return [
      ...[...part("commander"), ...part("mainboard")].map(line),
      ...(side.length ? ["", "Sideboard", ...side.map(line)] : []),
    ].join("\n");
  }
  for (const node of document.querySelectorAll("[data-copy]"))
    node.addEventListener("click", async () => {
      if (!deck) return;
      await navigator.clipboard.writeText(listText()).catch(() => {});
      const label = node.firstElementChild,
        before = label.textContent;
      if (before === node.dataset.done) return;
      // The button keeps its size, so nothing beside it moves.
      node.style.minWidth = node.offsetWidth + "px";
      label.textContent = node.dataset.done;
      node.setAttribute("aria-live", "polite");
      setTimeout(() => (label.textContent = before), 2000);
    });

  /* ---- From outside ---- */

  /* Shows a deck: { entries, tokens, cover }. An entry is what deck-math.js says; one with
   * only a name and a printing gets the rest from the cards. */
  async function showDeck(next) {
    reading?.abort();
    const mine = (reading = new AbortController());
    deck = { tokens: [], cover: "", ...next };
    filters = {};
    ready = false;
    lost = null;
    openMaybe = false;
    hand = null;
    inPane = null;
    made = { text: new Map(), rules: new Map(), card: new Map() };
    form.find.value = "";
    open("cards");
    const tags = deck.entries.some((one) => one.tags?.length),
      option = form.group.querySelector("[value=tag]");
    option.hidden = option.disabled = !tags;
    const typed = deck.entries.every((one) => one.type);
    if (typed) {
      draw();
      drawHead();
    }
    return complete(mine, typed);
  }
  // What the cards say, and the tokens they make.
  async function complete(mine, typed) {
    try {
      await learn(deck.entries, mine.signal);
      if (reading !== mine) return;
      // The tokens the cards make, unless the deck came with its own.
      if (!deck.tokens.length) {
        const ids = [...new Set(played().flatMap((one) => one.fact?.tokens || []))].slice(0, 100);
        deck.tokens = ids.map((id) => ({ id, name: "", qty: 1, section: "token", type: "Token", cost: "", value: 0, colors: "" }));
      }
      if (deck.tokens.length) await learn(deck.tokens, mine.signal);
      if (reading !== mine) return;
      // Many cards make the same token, each one of its own set.
      deck.tokens = [...new Map(deck.tokens.filter((one) => one.fact).map((one) => [one.fact.oracle || one.fact.name, { ...one, name: one.fact.name }])).values()].sort((a, b) => a.name.localeCompare(b.name, tag));
    } catch (error) {
      if (reading !== mine || error.name === "AbortError") return;
    }
    ready = deck.entries.some((one) => one.fact);
    lost = ready ? null : () => complete(mine, typed);
    if (!typed) {
      for (const one of deck.entries) Object.assign(one, { type: one.type || "", cost: one.cost || "", value: one.value ?? 0, colors: one.colors ?? "" });
    }
    if (ready) drawHead();
    if (!typed && !ready) Object.assign(state, { view: "text", group: "type", sort: "cost" });
    // What is on the screen does not move: only the tokens come in at the end.
    if (!typed || needsFacts()) draw({ fade: !typed });
    if (!typed && !ready) parts.prepend(trouble());
    if (typed && !needsFacts() && ((deck.tokens.length && !on().length) || parts.querySelector(".lead-say:empty"))) keepPlace(() => draw());
    pane.classList.toggle("is-lost", !typed && !ready);
    if (usesPane() && (typed || ready) && !inPane) look(firstToLook());
    if (current === "stats") drawStats();
    others?.classList.remove("is-coming");
    return deck;
  }

  // Colors as symbols, for the top of the page.
  function symbols(colors) {
    const all = [...(colors || "c")],
      node = el("span", "pips");
    for (const color of all) {
      const sign = el("i");
      sign.dataset.c = color;
      node.append(sign);
    }
    node.setAttribute("role", "img");
    node.setAttribute("aria-label", new Intl.ListFormat(tag).format(all.map((color) => say(`precons.${color}`))));
    return node;
  }
  // The cards at the top. The one that is already there stays, so it does not blink.
  function art(box, cards) {
    const ids = cards.map((one) => one.id);
    if (box.dataset.ids === ids.join()) return;
    const had = box.dataset.ids?.split(",")[0];
    box.dataset.ids = ids.join();
    box.replaceChildren(
      ...cards.map((one, i) => {
        if (i === 0 && had === one.id && box.firstElementChild) {
          const same = box.firstElementChild;
          same.querySelector("img:last-child").alt = one.name || "";
          if (one.back) same.dataset.back = "";
          return same;
        }
        const small = new Image(146, 204),
          sharp = new Image(488, 680);
        small.className = "slot-first";
        small.alt = "";
        small.src = imageUrl(one.id, "small");
        sharp.alt = one.name || "";
        sharp.src = imageUrl(one.id, "normal");
        const open = button("", el("span", "slot", small, sharp));
        open.dataset.card = one.id;
        if (one.back) open.dataset.back = "";
        return open;
      }),
    );
    Slots.watch(box);
  }
  // The list waits for its deck.
  function wait() {
    reading?.abort();
    deck = null;
    // They come after the cards, whose number is not known yet.
    others?.classList.add("is-coming");
    open("cards");
    pane.classList.add("is-empty");
    room.querySelector(".list-on").hidden = room.querySelector(".room-none").hidden = true;
    parts.replaceChildren(lines());
  }
  // A precon in a list of decks.
  function tile({ name, cover, colors, by, set, href }) {
    const image = new Image(146, 204);
    image.loading = "lazy";
    image.decoding = "async";
    image.alt = "";
    image.src = imageUrl(cover, "small");
    return el(
      "li",
      "deck-tile",
      el("span", "slot", image),
      el("div", "precon-say", el("b", "", Object.assign(el("a", "", name), { href })), by && el("span", "precon-cmd", by), symbols(colors), el("small", "", set)),
    );
  }
  // Some of the cards two decks have in common, seen small.
  function shared(names) {
    const node = el("span", "tile-shared");
    for (const name of names) {
      const id = deck?.entries.find((one) => one.name === name)?.id;
      if (!id || node.children.length === 4) continue;
      const image = new Image(146, 204);
      image.loading = "lazy";
      image.decoding = "async";
      image.alt = image.title = name;
      image.src = imageUrl(id, "small");
      node.append(el("span", "slot", image));
    }
    node.title = say("shared");
    return node;
  }

  /* The decks under this one. Their rows are whole: the ones that would be left alone in
   * the last row are not shown. */
  const others = $("more-decks");
  function fitMore() {
    const list = others.querySelector("ul"),
      tiles = [...list.children],
      columns = getComputedStyle(list).gridTemplateColumns.split(" ").length,
      most = columns === 1 ? 6 : columns < 5 && tiles.length > 8 ? (columns === 3 ? 9 : 8) : 12,
      shown = Math.min(most, tiles.length < columns ? tiles.length : Math.floor(tiles.length / columns) * columns);
    tiles.forEach((node, i) => (node.hidden = i >= shown));
  }
  function more(tiles) {
    const list = others.querySelector("ul"),
      link = others.querySelector("header a");
    if (tiles) list.replaceChildren(...tiles);
    others.hidden = !list.children.length && link.hidden;
    others.classList.toggle("is-bare", !list.children.length);
    if (others.hidden || !list.children.length) return;
    fitMore();
    Slots.watch(list);
  }
  if (others) new ResizeObserver(() => !others.hidden && fitMore()).observe(others);

  return { say, el, button, show: showDeck, wait, symbols, art, more, tile, shared, number, day };
})();
