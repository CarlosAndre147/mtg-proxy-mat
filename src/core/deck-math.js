/* The numbers of a deck and the order its cards are shown in, for the page of any deck.
 * An entry is { name, qty, section, type, cost, value, colors, tags, fact }, where `fact`
 * is what card-facts.js says of the card and may still be on its way. To be grouped and put
 * in order an entry may instead be plain: `typeLine` for `type`, and `rarity` and `price`
 * (in cents) of its own. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./card-facts.js"));
  else root.DeckMath = factory(root.CardFacts);
})(globalThis, function (CardFacts) {
  "use strict";
  const TYPES = ["Creature", "Planeswalker", "Battle", "Artifact", "Enchantment", "Instant", "Sorcery", "Land"],
    COLORS = ["w", "u", "b", "r", "g", "c"],
    RARITIES = ["mythic", "rare", "uncommon", "common", "special", "bonus"],
    TOP_COST = 7; // the last group of costs is this one and above

  const copies = (entries) => entries.reduce((n, one) => n + one.qty, 0);
  const kindOf = (one) => one.type || typeOf(one.typeLine);
  const rarityOf = (one) => one.rarity ?? one.fact?.rarity ?? "";
  const priceOf = (one, coin) => one.price ?? one.fact?.[coin] ?? 0;
  const isLand = (one) => kindOf(one) === "Land";
  const stepOf = (one) => Math.min(TOP_COST, Math.floor(one.value || 0));
  // What a card is first of all: an artifact creature is a creature, a creature land a land.
  function typeOf(line = "") {
    const front = line.split("//")[0];
    return ["Land", ...TYPES].find((type) => new RegExp(`\\b${type}\\b`).test(front)) || "";
  }

  /* ---- Mana ---- */

  // The colored symbols of a cost. Half of one color and half of another asks for both.
  function symbolsOf(cost = "") {
    const found = {};
    for (const [, symbol] of cost.toLowerCase().matchAll(/\{([^}]+)\}/g))
      for (const color of COLORS) if (symbol.split("/").includes(color)) found[color] = (found[color] || 0) + 1;
    return found;
  }
  // How many are at each mana value, creatures apart from the rest.
  function curve(entries) {
    const steps = Array.from({ length: TOP_COST + 1 }, () => ({ creatures: 0, others: 0 }));
    for (const one of entries)
      if (!isLand(one)) steps[stepOf(one)][one.type === "Creature" ? "creatures" : "others"] += one.qty;
    return steps;
  }
  function averages(entries) {
    const mean = (list) => (list.length ? list.reduce((n, one) => n + one.value * one.qty, 0) / copies(list) : 0);
    return { spells: mean(entries.filter((one) => !isLand(one))), all: mean(entries) };
  }
  /* For each color the costs ask for: how many symbols, on how many cards, and how many
   * cards make mana of it. A land of any color also makes others, which say nothing. */
  function manaOf(entries) {
    const rows = COLORS.map((color) => ({ color, symbols: 0, cards: 0, sources: 0 }));
    for (const one of entries) {
      const asks = symbolsOf(one.cost);
      for (const row of rows) {
        if (asks[row.color]) {
          row.symbols += asks[row.color] * one.qty;
          row.cards += one.qty;
        }
        if (one.fact?.makes.includes(row.color)) row.sources += one.qty;
      }
    }
    const kept = rows.filter((row) => row.symbols);
    const sum = (key) => kept.reduce((n, row) => n + row[key], 0) || 1,
      symbols = sum("symbols"),
      sources = sum("sources");
    return kept.map((row) => ({ ...row, asked: row.symbols / symbols, made: row.sources / sources }));
  }
  function count(entries, keyOf, order) {
    const found = new Map();
    for (const one of entries) {
      const key = keyOf(one);
      if (key) found.set(key, (found.get(key) || 0) + one.qty);
    }
    return order.filter((key) => found.has(key)).map((key) => ({ key, n: found.get(key) }));
  }
  const types = (entries) => count(entries, (one) => one.type, TYPES);
  const rarities = (entries) => count(entries, (one) => one.fact?.rarity, RARITIES);

  /* ---- Chance ---- */

  /* The chance of at least `wanted` of the `hits` among `seen` cards of a deck of `size`,
   * without putting any back (the hypergeometric distribution). */
  function atLeast(wanted, { size, hits, seen }) {
    seen = Math.min(seen, size);
    if (wanted <= 0) return 1;
    if (wanted > Math.min(hits, seen)) return 0;
    // Each term comes from the one before it, so no factorial gets too large.
    const least = Math.max(0, seen - (size - hits));
    let term = 1,
      below = 0,
      total = 0;
    for (let k = least; k <= Math.min(hits, seen); k++) {
      total += term;
      if (k < wanted) below += term;
      term *= ((hits - k) * (seen - k)) / ((k + 1) * (size - hits - seen + k + 1));
    }
    return Math.min(1, Math.max(0, 1 - below / total));
  }
  // The cards seen by a turn. Whoever starts does not draw in the first one.
  const seenBy = (turn, starts) => 7 + turn - (starts ? 1 : 0);
  // One card for each copy, in the order of a shuffled deck.
  function shuffled(entries, random = Math.random) {
    const deck = entries.flatMap((one) => Array(one.qty).fill(one));
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
  }

  /* ---- Where it can be played ---- */

  const ANY_NUMBER = /A deck can have any number of cards named/i,
    UP_TO = /A deck can have up to (\w+) cards named/i,
    WORDS = { seven: 7, nine: 9 };
  const mostCopies = (one, single) => {
    const text = one.fact?.faces[0]?.text || "";
    if (/^Basic\b/.test(one.fact?.type || "") || ANY_NUMBER.test(text)) return Infinity;
    const named = UP_TO.exec(text)?.[1].toLowerCase();
    return named ? WORDS[named] || Number(named) || Infinity : single ? 1 : 4;
  };
  const LED = ["commander", "duel", "predh", "paupercommander"];
  /* Each format and the cards that keep the deck out of it. Nothing is said of a deck too
   * small to be one, nor before every card is known. */
  function formats(entries) {
    const main = entries.filter((one) => one.section === "mainboard" || one.section === "commander"),
      side = entries.filter((one) => one.section === "sideboard"),
      leaders = main.filter((one) => one.section === "commander"),
      size = copies(main);
    if (size < 60 || !main.every((one) => one.fact?.legal)) return [];
    const identity = new Set(leaders.flatMap((one) => [...one.fact.identity]));
    return CardFacts.FORMATS.filter((format) => LED.includes(format) === leaders.length > 0).map((format) => {
      const single = LED.includes(format),
        checked = single ? main : [...main, ...side],
        total = new Map();
      for (const one of checked) total.set(one.name, (total.get(one.name) || 0) + one.qty);
      const out = checked.filter((one) => {
        const state = CardFacts.isIn(one.fact, format);
        // The one that leads a Pauper Commander deck is an uncommon, which is not in the format otherwise.
        if (!state) return true;
        if (state === "n" || state === "b") return !(format === "paupercommander" && one.section === "commander" && one.fact.rarity === "uncommon");
        if (total.get(one.name) > (state === "r" ? 1 : mostCopies(one, single))) return true;
        return single && [...one.fact.identity].some((color) => !identity.has(color));
      });
      return { format, out: [...new Set(out.map((one) => one.name))], sized: single ? size === 100 : copies(side) <= 15 };
    });
  }

  // What the cards cost, and how many of them have no price.
  function price(entries, coin) {
    let sum = 0,
      missing = 0;
    for (const one of entries)
      if (one.fact?.[coin] > 0) sum += one.fact[coin] * one.qty;
      else if (!/^Basic\b/.test(one.fact?.type || "")) missing += one.qty;
    return { sum, missing };
  }

  /* ---- Which cards, in which groups, in which order ---- */

  const plain = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "").toLowerCase();
  const wordsOf = (one) =>
    plain(
      [one.name, ...(one.tags || []), ...(one.fact ? [one.fact.type, ...one.fact.faces.map((face) => face.text)] : [])].join(" "),
    );
  const TESTS = {
    text: (value) => {
      const terms = plain(value).split(/\s+/).filter(Boolean);
      return (one) => terms.every((term) => wordsOf(one).includes(term));
    },
    cost: (value) => (one) => !isLand(one) && stepOf(one) === Number(value),
    type: (value) => (one) => one.type === value,
    asks: (value) => (one) => !!symbolsOf(one.cost)[value],
    makes: (value) => (one) => !!one.fact?.makes.includes(value),
    rarity: (value) => (one) => one.fact?.rarity === value,
    names: (value) => (one) => value.includes(one.name),
  };
  // Those that pass every filter that is on: { text, cost, type, asks, makes, rarity, names }.
  function pick(entries, filters) {
    const tests = Object.entries(filters)
      .filter(([name, value]) => TESTS[name] && value !== "" && value != null)
      .map(([name, value]) => TESTS[name](value));
    return tests.length ? entries.filter((one) => tests.every((test) => test(one))) : entries;
  }

  const colorOf = (one) => (one.colors?.length > 1 ? "multi" : one.colors || "c");
  const GROUPS = {
    type: { of: (one) => kindOf(one), keys: TYPES },
    cost: { of: (one) => (isLand(one) ? "Land" : String(stepOf(one))), keys: [..."01234567", "Land"] },
    color: { of: (one) => (isLand(one) ? "Land" : colorOf(one)), keys: ["w", "u", "b", "r", "g", "multi", "c", "Land"] },
    rarity: { of: rarityOf, keys: RARITIES },
    tag: { of: (one) => one.tags?.[0] || "" },
  };
  // Where a key stands, with what has none at the end.
  const place = (keys, key) => (keys.indexOf(key) + 1 || keys.length + 1) - 1;
  const byValue = (a, b) => (a.value || 0) - (b.value || 0);
  // Cards that tie go by name.
  const ORDERS = {
    name: () => 0,
    cost: byValue,
    type: (a, b) => place(TYPES, kindOf(a)) - place(TYPES, kindOf(b)) || byValue(a, b),
    color: (a, b) => place(GROUPS.color.keys, colorOf(a)) - place(GROUPS.color.keys, colorOf(b)) || byValue(a, b),
    rarity: (a, b) => place(RARITIES, rarityOf(a)) - place(RARITIES, rarityOf(b)) || byValue(a, b),
    price: (a, b, coin) => priceOf(b, coin) - priceOf(a, coin),
    quantity: (a, b) => b.qty - a.qty || byValue(a, b),
  };
  // The same cards in an order, or as they came when it is none of these.
  const inOrder = (entries, order, tag = "en", coin = "usd") =>
    ORDERS[order]
      ? [...entries].sort((a, b) => ORDERS[order](a, b, coin) || a.name.localeCompare(b.name, tag))
      : [...entries];
  // [{ key, entries }], without the empty ones. The key is "" for what fits in none.
  function group(entries, by, order, tag = "en", coin = "usd") {
    const { of, keys } = GROUPS[by],
      sorted = inOrder(entries, order, tag, coin),
      found = new Map();
    for (const one of sorted) {
      const key = of(one);
      if (!found.has(key)) found.set(key, []);
      found.get(key).push(one);
    }
    const known = keys || [...found.keys()].filter(Boolean).sort((a, b) => a.localeCompare(b, tag));
    return [...known, ""].filter((key) => found.has(key)).map((key) => ({ key, entries: found.get(key) }));
  }
  /* The groups as a view draws them, [{ key, by, entries }]. With `leaders` the commanders
   * come first, in a group of their own and in the order they came. Without it they are left
   * out, which is for a part of a deck that has none. */
  function arrange(entries, { by = "type", sort = "cost", tag = "en", coin = "usd", leaders = true } = {}) {
    const first = leaders ? entries.filter((one) => one.section === "commander") : [],
      rest = entries.filter((one) => one.section !== "commander"),
      groups = group(rest, by, sort, tag, coin).map((one) => ({ ...one, by }));
    if (first.length) groups.unshift({ key: first.length > 1 ? "commanders" : "commander", by: "commander", entries: first });
    return groups;
  }

  /* ---- Piles ---- */

  /* Puts groups of cards in columns side by side, as piles on a table. `sizes` is how many
   * cards each group has and `across` how many columns fit. A group never shares a column
   * with another, and is cut in even ones. The rows are cut where the whole is the shortest
   * and, in each row, the columns left over go to the tallest group, so the row is filled.
   * `card` is the height of a card in strips, a strip being what is seen of a covered one.
   * Returns [[{ index, columns: [cards in each] }]]. */
  function piles(sizes, across, card = 8) {
    const cut = (n, columns) =>
      Array.from({ length: columns }, (_, i) => Math.floor(n / columns) + (i < n % columns ? 1 : 0));
    const row = (from, to) => {
      const columns = sizes.slice(from, to).map(() => 1);
      if (columns.length > across) return null;
      for (let left = across - columns.length; left > 0; left--) {
        let tallest = -1;
        columns.forEach((n, i) => {
          const height = Math.ceil(sizes[from + i] / n);
          if (height > 1 && (tallest < 0 || height > Math.ceil(sizes[from + tallest] / columns[tallest]))) tallest = i;
        });
        if (tallest < 0) break;
        columns[tallest]++;
      }
      return {
        groups: columns.map((n, i) => ({ index: from + i, columns: cut(sizes[from + i], n) })),
        height: Math.max(...columns.map((n, i) => Math.ceil(sizes[from + i] / n))) - 1 + card,
      };
    };
    const best = [{ height: 0, rows: [] }];
    for (let to = 1; to <= sizes.length; to++)
      for (let from = to - 1; from >= 0; from--) {
        const one = row(from, to);
        if (!one) break;
        // A row more has its heading and its space.
        const height = best[from].height + one.height + 2;
        if (!best[to] || height < best[to].height) best[to] = { height, rows: [...best[from].rows, one.groups] };
      }
    return best[sizes.length].rows;
  }

  return {
    TYPES, COLORS, RARITIES, TOP_COST, GROUPS, ORDERS,
    typeOf, copies, isLand, symbolsOf, curve, averages, manaOf, types, rarities,
    atLeast, seenBy, shuffled, formats, price, plain, pick, inOrder, group, arrange, piles,
  };
});
