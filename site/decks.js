/* The page of community decks. What the address says is what is on the screen: the
 * filters, and the deck that is open over the list. The list stays under an open deck,
 * so going back lands on the same place. Names come from strangers and are only ever
 * written as text. */
(() => {
  const $ = (id) => document.getElementById(id),
    page = $("decks"),
    form = $("deck-form"),
    panel = $("deck-filters"),
    results = form.querySelector(".decks-results"),
    tiles = $("deck-tiles"),
    place = tiles.firstElementChild.cloneNode(true);
  const { formats, themes, companions, tag, home } = DECK_WORDS;
  const PAGE = 24,
    LATE = 4000, // ms until the page says it is taking long
    KEPT = 12; // lists kept at hand to go back to
  const number = new Intl.NumberFormat(tag),
    average = new Intl.NumberFormat(tag, { maximumFractionDigits: 1 }),
    day = new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", year: "numeric" }),
    list = new Intl.ListFormat(tag, { type: "conjunction" });
  const calm = matchMedia("(prefers-reduced-motion: reduce)"),
    beside = matchMedia("(min-width: 1001px) and (min-height: 501px)");
  const el = (name, className, ...inside) => {
    const node = document.createElement(name);
    if (className) node.className = className;
    node.append(...inside);
    return node;
  };
  const button = (className, ...inside) => Object.assign(el("button", className, ...inside), { type: "button" });
  const count = (name) => window.Usage?.tool(name);

  /* ---- Filters and the address ---- */

  const ORDER = [
    "q",
    "commander",
    "partner",
    "colors",
    "format",
    "theme",
    "companion",
    "card",
    "bracket",
    "author",
    "size",
    "sort",
  ];
  // Most of the decks are for Commander, so that is the format until another is chosen.
  const USUAL = "commander",
    ANY = "any";
  const text = (max) => (v) => v.normalize("NFC").replace(/\s+/g, " ").trim().slice(0, max);
  const range = (min, max) => (v) => {
    const [, a, dash, b] = /^(\d{0,4})(-?)(\d{0,4})$/.exec(v) || [];
    const from = a ? +a : min,
      to = dash ? (b ? +b : max) : from;
    if (!(a || b) || from < min || to > max || from > to) return "";
    return from === to
      ? `${from}`
      : `${from === min && min === 1 && max > 5 ? "" : from}-${to === max && max > 5 ? "" : to}`;
  };
  const among = (known) => (v) => (Object.hasOwn(known, v) ? v : "");
  const FIELDS = {
    q: text(80),
    commander: text(150),
    partner: text(150),
    colors: (v) => (/^(c|[wubrg]{1,5})$/.test(v) ? [..."wubrgc"].filter((c) => v.includes(c)).join("") : ""),
    format: (v) => (v === ANY ? v : among(formats)(v)),
    theme: among(themes),
    companion: among(companions),
    card: text(150),
    // Any of the five. A link from when they were a range says "2-4".
    bracket: (v) => [..."12345"].filter((n) => (/^\d-\d$/.test(v) ? n >= v[0] && n <= v[2] : v.includes(n))).join(""),
    author: (v) => (v.includes("@") ? "" : text(60)(v)),
    size: range(1, 1000),
    sort: (v) => (v === "updated" ? v : ""),
  };
  const canLead = (format) => format === ANY || !!formats[format][1];
  // Leaves only what goes together: a commander asks for a format that has one.
  function tidy(filters) {
    const f = {};
    filters = { ...filters, format: filters.format || USUAL };
    for (const name of ORDER) if (filters[name]) f[name] = filters[name];
    if (!canLead(f.format)) for (const name of ["commander", "partner", "bracket"]) delete f[name];
    if (!f.commander) delete f.partner;
    return f;
  }
  function readAddress() {
    const query = new URLSearchParams(location.search),
      f = {};
    for (const name of ORDER) f[name] = FIELDS[name](query.get(name) || "");
    const deck = query.get("deck") || "";
    return { filters: tidy(f), deck: /^[1-9]\d{0,9}$/.test(deck) ? deck : "" };
  }
  const without = (format, filters) => {
    const f = tidy(filters);
    if (f.format === format) delete f.format;
    return new URLSearchParams(f);
  };
  const queryOf = (filters) => without(ANY, filters).toString();
  const addressOf = (filters, deck = "") => {
    const query = without(USUAL, filters);
    if (deck) query.set("deck", deck);
    return location.pathname + (query.size ? "?" + query : "");
  };

  /* ---- Asking the server ---- */

  const failure = (code) => Object.assign(new Error(code), { code });
  // Its turn may not have come: the server says how long it should take, and is asked again.
  async function ask(path, signal, onWait, first) {
    for (;;) {
      let response;
      const since = performance.now();
      try {
        response = await (first || fetch(path, { signal }));
      } catch (error) {
        if (signal.aborted) throw error;
        Reconnect.doubt();
        throw failure("offline");
      }
      first = null;
      if (response.status === 202) {
        onWait?.((await response.json().catch(() => ({}))).wait || 0);
        const rest = 1000 - (performance.now() - since);
        if (rest > 0) await new Promise((r) => setTimeout(r, rest));
        signal.throwIfAborted();
        continue;
      }
      if (response.status === 404) throw failure("gone");
      if (response.status === 429) throw failure("many");
      if (!response.ok) throw failure("down");
      try {
        return await response.json();
      } catch (error) {
        if (signal.aborted) throw error;
        throw failure("down");
      }
    }
  }
  // What the header already says about the connection is not said in another way.
  const why = (code) =>
    Reconnect.isLost({ code }) && Limits.isOut("site") ? Limits.words() : t(WHY[code] || WHY.down);
  const WHY = { offline: "src.offline", many: "decks.many", gone: "decks.gone", down: "decks.down" };

  /* ---- A deck in the list ---- */

  const picture = (id, size = "small") => `https://cards.scryfall.io/${size}/front/${id[0]}/${id[1]}/${id}.jpg`;
  const symbols = (colors) => {
    const all = [...(colors || "c")],
      node = el("span", "pips");
    for (const c of all) {
      const i = el("i");
      i.dataset.c = c;
      node.append(i);
    }
    node.setAttribute("role", "img");
    node.setAttribute("aria-label", list.format(all.map((c) => t(`precons.${c}`))));
    return node;
  };
  const own = (name) => el("bdi", "", name); // a name written the other way stays in its place
  // A sentence with somebody's name in the middle.
  const around = (key, name) => {
    const [before, after] = t(key, { name: "\0" }).split("\0");
    return [before, own(name), after].filter(Boolean);
  };
  const themeOf = new Map(Object.values(themes).map(([name, id]) => [id, name]));
  const formatName = (name) => Object.values(formats).find((f) => f[2] === name)?.[0] || name;
  const cardsText = (n) => plural("main.cards", n, { n: number.format(n) });
  const dateText = (deck) => t("decks.changed", { date: day.format(deck.updated) });
  function author(node, deck) {
    node.replaceChildren(...(deck.by ? [el("span", "", ...around("decks.by", deck.by))] : []));
    // An account named by an email address is not something to search for.
    node.disabled = !deck.author;
    node.dataset.needs = "site";
    node.onclick = deck.author ? () => go({ author: deck.by, format: ANY }) : null;
  }
  const facts = (deck) => [
    ...(deck.format ? [el("span", "", formatName(deck.format))] : []),
    ...(deck.bracket ? [el("span", "", t("decks.bracketN", { n: deck.bracket }))] : []),
  ];
  function tile(deck, sort) {
    const slot = el("span", "slot"),
      link = Object.assign(el("a", "", deck.name), { href: addressOf(shown.filters, deck.id), dir: "auto" }),
      by = button("tile-by");
    if (deck.art) {
      const image = new Image(146, 204);
      image.loading = "lazy";
      image.decoding = "async";
      image.alt = "";
      image.src = picture(deck.art);
      image.addEventListener("error", () => bare(slot, deck), { once: true });
      slot.append(image);
    } else bare(slot, deck);
    author(by, deck);
    const node = el(
      "li",
      "deck-tile",
      slot,
      el(
        "div",
        "precon-say",
        el("b", "", link),
        by,
        symbols(deck.colors),
        el("span", "tags", ...facts(deck)),
        el("span", "tile-themes", list.format(deck.tags.slice(0, 3).map((id) => themeOf.get(id)))),
        el(
          "small",
          "",
          el("span", "", cardsText(deck.size)),
          el(
            "span",
            "",
            sort === "updated"
              ? dateText(deck)
              : deck.views === 1
                ? t("decks.viewed1")
                : t("decks.viewed", { n: number.format(deck.views) }),
          ),
        ),
      ),
    );
    node.dataset.deck = deck.id;
    link.dataset.needs = "site";
    link.addEventListener("click", (e) => {
      if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      openDeck(deck);
    });
    return node;
  }
  // Nobody chose a card for it: its colors take the place.
  function bare(slot, deck) {
    slot.replaceChildren(symbols(deck.colors));
    slot.classList.add("is-bare");
  }

  /* ---- The list ---- */

  let shown = { key: null, filters: {}, decks: [], from: null, total: null }, // what is on the screen
    asking = null; // what was asked and is on its way
  const kept = new Map(); // key -> list
  const keep = (one) => {
    kept.delete(one.key);
    kept.set(one.key, one);
    if (kept.size > KEPT) kept.delete(kept.keys().next().value);
  };

  function countText({ decks, from, total }) {
    const n = decks.length;
    if (!from) return n === 1 ? t("precons.count1") : n ? t("precons.count", { n: number.format(n) }) : "";
    // Their number has decks in it that do not show here, so it is only told about.
    const about = total ? (total < 1000 ? Math.floor((total - 1) / 10) * 10 : 1000) : 0;
    return about > n ? t("decks.over", { n: number.format(about) }) : "";
  }
  // Says something in the place of the list, with what can be done about it.
  function say(node, message, ...ways) {
    node.hidden = !message;
    node.replaceChildren(...(message ? [el("p", "", message), ...ways] : []));
  }
  const again = (run, code) => {
    const node = button("", t("main.tryAgain"));
    node.addEventListener("click", run);
    // Told first and only then on the page, where it can wait.
    if (Reconnect.isLost({ code })) {
      node.dataset.needs = "site";
      queueMicrotask(() => Reconnect.waits(node));
    }
    return node;
  };
  const toPrecons = () => Object.assign(el("a", "", t("decks.toPrecons")), { href: DECK_WORDS.precons });
  const clearAll = () => {
    const node = button("", t("precons.clear"));
    node.dataset.needs = "site";
    node.addEventListener("click", () => go({}));
    return node;
  };

  function draw(one, { fade = false } = {}) {
    shown = one;
    keep(one);
    const { decks, filters } = one;
    tiles.replaceChildren(...decks.map((deck) => tile(deck, filters.sort)));
    tiles.classList.remove("is-old");
    tiles.hidden = $("deck-head").hidden = !decks.length;
    if (fade) arrive(tiles);
    Slots.watch(tiles);
    say($("deck-word"), decks.length ? "" : t("decks.nothing"), clearAll());
    say($("deck-next-word"), "");
    $("deck-count").textContent = countText(one);
    $("deck-next").hidden = !one.from;
  }
  const arrive = (node) =>
    node.animate?.([{ opacity: 0.45 }, { opacity: 1 }], { duration: calm.matches ? 100 : 160, easing: "ease-out" });
  const uniq = (decks) => [...new Map(decks.map((deck) => [deck.id, deck])).values()];

  // One line over the list while it takes long, with a way out.
  function late(wait, cancel) {
    const node = $("deck-late");
    node.hidden = wait === null;
    if (wait === null) return;
    node.firstElementChild.textContent = wait > 3 ? t("decks.late", { n: number.format(wait) }) : t("decks.slow");
    node.lastElementChild.hidden = !cancel;
    node.lastElementChild.onclick = cancel;
  }

  // Reads and shows what these filters find. `upTo` is how many were on the screen before.
  async function present(filters, { upTo = 0, first = null, cancel = null } = {}) {
    const key = queryOf(filters);
    asking?.abort();
    late(null);
    showTags(filters);
    fill(filters);
    if (key === shown.key) {
      asking = null;
      tiles.classList.remove("is-old");
      return;
    }
    if (kept.has(key)) {
      asking = null;
      return draw(kept.get(key));
    }
    const mine = (asking = new AbortController()),
      { signal } = mine,
      since = performance.now(),
      hadDecks = shown.key !== null && shown.decks.length > 0;
    let wait = 0;
    const soon = setTimeout(() => {
      tiles.setAttribute("aria-busy", "true");
      if (hadDecks) tiles.classList.add("is-old");
      else {
        // Nothing here yet: the places wait lit, as those of a picture do.
        say($("deck-word"), "");
        if (!tiles.querySelector(".is-place")) places();
        tiles.hidden = $("deck-head").hidden = false;
        tiles.querySelectorAll(".is-place .slot").forEach(Slots.wait);
      }
      $("deck-next").hidden = true;
    }, Slots.SOON);
    const tell = setInterval(() => {
      const past = performance.now() - since;
      if (past > LATE) late(Math.round(Math.max(0, wait - (performance.now() - toldAt) / 1000)), cancel);
    }, 1000);
    let toldAt = since;
    const onWait = (seconds) => {
      wait = seconds;
      toldAt = performance.now();
    };
    try {
      const one = { key, filters, decks: [], from: "", total: null };
      // Few of a page may be left when the filters are looked for in the answer.
      for (let tries = 0; one.from !== null && tries < 40; tries++) {
        const query = new URLSearchParams(key);
        if (one.from) query.set("from", one.from);
        const answer = await ask("/api/decks" + (query.size ? "?" + query : ""), signal, onWait, first);
        first = null;
        one.decks = uniq([...one.decks, ...answer.decks]);
        one.from = answer.from;
        one.total ??= answer.total;
        if (one.decks.length >= Math.max(upTo, PAGE / 2) || (tries > 4 && !upTo)) break;
      }
      if (asking !== mine) return;
      asking = null;
      draw(one, { fade: hadDecks && performance.now() - since > Slots.SOON });
      if (!one.decks.length) window.Usage?.addOnce("search", { where: "decks" });
    } catch (error) {
      if (asking !== mine) return;
      asking = null;
      shown = { key: null, filters, decks: [], from: null, total: null };
      tiles.hidden = $("deck-head").hidden = true;
      tiles.replaceChildren();
      $("deck-count").textContent = "";
      $("deck-next").hidden = true;
      const code = error.code || "down";
      say(
        $("deck-word"),
        why(code),
        again(() => present(filters, { upTo, cancel }), code),
        toPrecons(),
      );
    } finally {
      clearTimeout(soon);
      clearInterval(tell);
      if (asking === null || asking === mine) {
        late(null);
        tiles.removeAttribute("aria-busy");
      }
    }
  }
  function places() {
    tiles.replaceChildren(...Array.from({ length: PAGE }, () => place.cloneNode(true)));
  }

  $("deck-next").addEventListener("click", async () => {
    const one = shown,
      next = $("deck-next"),
      controller = new AbortController();
    if (!one.from || asking) return;
    next.hidden = true;
    say($("deck-next-word"), "");
    const waiting = Array.from({ length: PAGE }, () => place.cloneNode(true));
    tiles.append(...waiting);
    waiting.forEach((node) => Slots.wait(node.firstElementChild));
    const since = performance.now();
    const tell = setInterval(() => {
      if (performance.now() - since > LATE) say($("deck-next-word"), t("decks.slow"));
    }, 1000);
    const known = new Set(one.decks.map((deck) => deck.id));
    try {
      const query = new URLSearchParams(one.key);
      query.set("from", one.from);
      const answer = await ask("/api/decks?" + query, controller.signal);
      const fresh = answer.decks.filter((deck) => !known.has(deck.id));
      one.decks.push(...fresh);
      one.from = answer.from;
      if (shown !== one) return;
      const nodes = fresh.map((deck) => tile(deck, one.filters.sort));
      waiting[0].before(...nodes);
      Slots.watch(tiles);
      say($("deck-next-word"), "");
      $("deck-count").textContent = countText(one);
      nodes[0]?.querySelector("a").focus({ preventScroll: true });
    } catch (error) {
      if (shown === one) say($("deck-next-word"), why(error.code));
    } finally {
      clearInterval(tell);
      waiting.forEach((node) => node.remove());
      if (shown === one) next.hidden = !one.from;
    }
  });

  /* ---- What is on, each one leaving with a tap ---- */

  const rangeOf = (value) => {
    const [a, b] = value.includes("-") ? value.split("-") : [value, value];
    return [a, b];
  };
  const LABEL = {
    q: (v) => [`“${v}”`],
    commander: (v) => [v],
    partner: (v) => [v],
    colors: (v) => [symbols(v)],
    format: (v) => [formats[v][0]],
    theme: (v) => [themes[v][0]],
    companion: (v) => [t("decks.asCompanion", { name: companions[v].split(",")[0] })],
    card: (v) => around("decks.with", v),
    bracket: (v) => [
      v.length === 1
        ? t("decks.bracketN", { n: v })
        : t("decks.brackets", { list: new Intl.ListFormat(tag).format([...v]) }),
    ],
    author: (v) => around("decks.by", v),
    size(v) {
      const [a, b] = rangeOf(v);
      return [t(a && b ? "decks.sizeRange" : a ? "decks.sizeMin" : "decks.sizeMax", { a, b })];
    },
  };
  function showTags(filters) {
    const on = Object.entries(tidy(filters)).filter(
        ([name, value]) => LABEL[name] && !(name === "format" && [USUAL, ANY].includes(value)),
      ),
      box = $("deck-tags");
    box.hidden = !on.length;
    const nodes = on.map(([name, value]) => {
      const what = el("span", "", ...LABEL[name](value)),
        node = button("", what, cross());
      const said = name === "colors" ? what.firstChild.getAttribute("aria-label") : what.textContent;
      node.setAttribute("aria-label", t("decks.remove", { name: said }));
      node.dataset.off = name;
      node.dataset.needs = "site";
      node.addEventListener("click", () => {
        const rest = { ...filters };
        delete rest[name];
        go(rest);
        ($("deck-tags").querySelector("button") || $("deck-who")).focus({ preventScroll: true });
      });
      return node;
    });
    if (on.length > 1) {
      const all = clearAll();
      all.className = "quiet";
      nodes.push(all);
    }
    box.replaceChildren(...nodes);
    for (const node of form.querySelectorAll("[data-sort]"))
      node.setAttribute("aria-pressed", String((filters.sort || "views") === node.dataset.sort));
    // How many are on inside the panel, on the button that opens it.
    const outside = ["q", ...(filters.q ? [] : ["commander"]), "colors", "format"],
      inside = on.filter(([name]) => !outside.includes(name)).length,
      badge = $("deck-more-filters").querySelector("b");
    badge.hidden = !inside;
    badge.textContent = inside;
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

  /* ---- The form ---- */

  const who = $("deck-who"),
    boss = $("deck-commander"),
    partner = $("deck-partner"),
    card = $("deck-card"),
    format = $("deck-format");
  const oracle = (one) => one.oracle_text || (one.card_faces || []).map((f) => f.oracle_text).join("\n");
  // Which cards can lead a deck beside this one, as a search of Scryfall. Null for most.
  function partnersOf(one) {
    const rules = oracle(one),
      has = (word) => (one.keywords || []).some((k) => k.toLowerCase() === word);
    const named = /^Partner with ([^\n(]+?)\s*(?:\(|$)/m.exec(rules)?.[1];
    if (named) return { only: named };
    const kind = /^Partner\s*[—–-]\s*([^\n(]+?)\s*(?:\(|$)/m.exec(rules)?.[1];
    if (kind) return { query: `is:commander o:"Partner—${kind.replace(/"/g, "")}"` };
    if (has("partner")) return { query: 'is:commander keyword:partner -o:"partner with" -o:"partner—"' };
    if (has("friends forever")) return { query: 'is:commander keyword:"friends forever"' };
    if (has("choose a background")) return { query: "t:background" };
    if (has("doctor's companion")) return { query: 't:"time lord doctor"' };
    if (/Time Lord Doctor/.test(one.type_line || "")) return { query: 'keyword:"doctor\'s companion"' };
    return null;
  }
  const GLASS =
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="112" viewBox="0 0 80 112"><g fill="none" stroke="#7a848b" stroke-width="5" stroke-linecap="round"><circle cx="36" cy="51" r="14"/><path d="M46 62l12 13"/></g></svg>',
    );
  async function leads(query, signal, options = "") {
    const response = await fetchWhileTyping(
      `${SCRYFALL}/cards/search?q=${encodeURIComponent(query)}&unique=cards&order=edhrec${options}`,
      signal,
    );
    return response.ok ? (await response.json()).data || [] : [];
  }
  // A card by its whole name, from our copy or, without one, from Scryfall.
  async function cardCalled(name) {
    const path = "named?exact=" + encodeURIComponent(name),
      one = await ownCards(path);
    if (one) return one;
    const response = await fetch(`${SCRYFALL}/cards/${path}`).catch(() => null);
    return response?.ok ? response.json() : null;
  }
  const leadRow = (one) => ({ ...knownRow(one), partners: partnersOf(one) });
  // Commanders by name, in English and in the language of the page. `only` narrows them.
  const suggestLeads =
    (only, more = () => []) =>
    async (typed, { lang, signal, show }) => {
      const named = `name:${inQuotes(typed)}`,
        rows = (found) => [...found.slice(0, 20), ...more(typed)];
      let english = [];
      try {
        english = CardSuggestions.order((await leads(`${only()} ${named}`, signal)).map(leadRow), typed);
      } catch (error) {
        if (signal.aborted || !more(typed).length) throw error;
      }
      if (english.length || lang === "en") show(rows(english));
      if (lang === "en") return;
      const known = new Set(english.map((row) => row.key)),
        others = await leads(`${only()} ${named} lang:${lang}`, signal, "&include_multilingual=true").catch(() => []);
      signal.throwIfAborted();
      const translated = others.flatMap((one) => {
        const printed = CardSuggestions.printedName(one),
          row = leadRow(one);
        if (!printed || known.has(row.key)) return [];
        return [{ ...row, name: CardSuggestions.displayName(printed), type: one.printed_type_line || row.type }];
      });
      show(rows([...english, ...CardSuggestions.order(translated, typed)]));
    };
  const inTheName = (typed) => [
    { key: "name", name: typed, english: typed, type: t("decks.inName"), image: GLASS, byName: true },
  ];
  const hasLead = () => canLead(format.value);
  const byLead = suggestLeads(() => "is:commander", inTheName);
  const whoList = FoundCards.bindSearch(who, {
    suggest: (typed, options) => (hasLead() ? byLead(typed, options) : options.show([])),
  });
  const bossList = FoundCards.bindSearch(boss, { suggest: suggestLeads(() => "is:commander") });
  let lead = null, // the row of the chosen commander
    inWho = false, // the first field says it too, instead of the name of a deck
    partners = null;
  const partnerList = FoundCards.bindSearch(partner, {
    suggest: async (typed, options) => {
      if (partners?.query) return suggestLeads(() => partners.query)(typed, options);
      const only = partners?.only && (await cardCalled(partners.only));
      options.show(only ? [leadRow(only)] : []);
    },
  });
  const cardList = FoundCards.bindSearch(card);
  const nameIn = (input, search, other) => {
    const typed = input.value.trim();
    return typed ? search.chosen()?.english || (other?.name === typed ? other.english : typed) : "";
  };

  // The chosen commander is seen in the first field, as in the list it came from.
  function setLead(row) {
    lead = row;
    const chosen = form.querySelector(".decks-chosen");
    chosen.hidden = !row || !inWho;
    chosen.replaceChildren();
    if (row?.image) {
      const image = new Image(40, 56);
      image.alt = "";
      image.src = row.image;
      chosen.append(image);
    }
    partners = row?.partners || null;
    showPartner();
  }
  function showPartner() {
    const field = $("deck-partner-field"),
      off = !partners && !partner.value;
    field.hidden = off || !hasLead();
    if (partners?.only && !partner.value && document.activeElement !== partner) partner.placeholder = partners.only;
    else partner.placeholder = "";
  }
  who.addEventListener("cardchosen", () => {
    const row = whoList.chosen();
    if (!row || row.byName) return;
    boss.value = row.name;
    partner.value = "";
    inWho = true;
    setLead(row);
  });
  who.addEventListener("input", () => {
    if (!inWho) return;
    boss.value = partner.value = "";
    inWho = false;
    setLead(null);
  });
  // Of the two fields, the one in the panel always has the commander; the first one has
  // it while it is not looking for a name.
  boss.addEventListener("cardchosen", () => {
    const row = bossList.chosen();
    partner.value = "";
    if (inWho || !who.value.trim()) {
      who.value = row.name;
      inWho = true;
    }
    setLead(row);
  });
  boss.addEventListener("input", () => {
    if (!lead) return;
    partner.value = "";
    if (inWho) who.value = "";
    inWho = false;
    setLead(null);
  });
  function formatChanged() {
    const has = hasLead();
    who.placeholder = who.labels[0].textContent = t(has ? "decks.who" : "decks.name");
    $("deck-commander-field").hidden = $("deck-brackets").hidden = !has;
    if (!has) {
      if (inWho) who.value = "";
      boss.value = "";
      inWho = false;
      setLead(null);
      setBracket("");
    }
    showPartner();
  }
  format.addEventListener("change", formatChanged);

  const brackets = [...$("deck-brackets").querySelectorAll("button")],
    isOn = (node) => node.getAttribute("aria-pressed") === "true";
  const setBracket = (value) =>
    brackets.forEach((node) => node.setAttribute("aria-pressed", String(value.includes(node.value))));
  for (const node of brackets)
    node.addEventListener("click", () => node.setAttribute("aria-pressed", String(!isOn(node))));

  // Themes: the usual ones at hand, the others by name, in this language or in English.
  const themeLabels = [...form.querySelectorAll(".deck-choices label")],
    themeFind = $("deck-theme-find");
  function showThemes() {
    const typed = CardSuggestions.plain(themeFind.value);
    let found = 0;
    for (const label of themeLabels) {
      const input = label.firstElementChild,
        names = [label.textContent, themes[input.value][2]].map(CardSuggestions.plain);
      label.hidden = typed
        ? !names.some((name) => name.includes(typed))
        : !("first" in label.dataset) && !input.checked;
      if (!label.hidden) found++;
    }
    $("deck-theme-none").hidden = found > 0;
  }
  themeFind.addEventListener("input", showThemes);
  themeFind.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    // The only one left is the one meant.
    e.preventDefault();
    const left = themeLabels.filter((label) => !label.hidden);
    if (themeFind.value.trim() && left.length === 1) left[0].firstElementChild.checked = true;
    themeFind.blur();
  });
  // A radio that lets go when tapped again.
  let before = null;
  const choices = form.querySelector(".deck-choices");
  choices.addEventListener("pointerdown", (e) => {
    before = e.target.closest("label")?.firstElementChild;
    if (!before?.checked) before = null;
  });
  choices.addEventListener("click", (e) => {
    if (e.target !== before) return;
    before.checked = false;
    before = null;
  });

  const sizes = [$("deck-size-from"), $("deck-size-to")];
  for (const input of sizes)
    input.addEventListener("input", () => {
      const clean = input.value.replace(/\D/g, "");
      if (clean !== input.value) input.value = clean;
    });

  // The form says what the filters are, also after going back.
  function fill(filters) {
    whoList.close();
    boss.value = (lead?.english === filters.commander && lead?.name) || filters.commander || "";
    who.value = filters.q || boss.value;
    inWho = !filters.q && !!filters.commander;
    partner.value = filters.partner || "";
    card.value = filters.card || "";
    format.value = filters.format || USUAL;
    $("deck-companion").value = filters.companion || "";
    $("deck-author").value = filters.author || "";
    for (const box of form.querySelectorAll('[name="colors"]'))
      box.checked = (filters.colors || "").includes(box.value);
    for (const radio of form.querySelectorAll('[name="theme"]')) radio.checked = radio.value === filters.theme;
    themeFind.value = "";
    showThemes();
    const size = filters.size ? rangeOf(filters.size) : ["", ""];
    sizes.forEach((input, i) => (input.value = size[i]));
    if (!filters.commander) setLead(null);
    else if (lead?.english !== filters.commander) {
      const name = filters.commander;
      setLead({ name, english: name });
      cardCalled(name).then((one) => {
        if (one && lead?.english === name && !lead.image) setLead({ ...leadRow(one), name, english: name });
      });
    }
    formatChanged();
    setBracket(filters.bracket || "");
  }
  function read() {
    const commander = hasLead() ? lead?.english || FIELDS.commander(boss.value) : "";
    const colors = [...form.querySelectorAll('[name="colors"]:checked')].map((box) => box.value);
    let [from, to] = sizes.map((input) => Math.min(1000, +input.value) || "");
    if (from && to && from > to) [from, to] = [to, from];
    return tidy({
      q: inWho ? "" : FIELDS.q(who.value),
      commander,
      partner: commander && !$("deck-partner-field").hidden ? FIELDS.partner(nameIn(partner, partnerList)) : "",
      // Colorless is the lack of the others.
      colors: FIELDS.colors(colors.length > 1 ? colors.filter((c) => c !== "c").join("") : colors.join("")),
      format: format.value,
      theme: form.querySelector('[name="theme"]:checked')?.value || "",
      companion: $("deck-companion").value,
      card: FIELDS.card(nameIn(card, cardList)),
      bracket: brackets
        .filter(isOn)
        .map((node) => node.value)
        .join(""),
      author: FIELDS.author($("deck-author").value),
      size: from || to ? FIELDS.size(`${from}-${to}`) : "",
      sort: shown.filters.sort || "",
    });
  }
  form.querySelector(".finder-colors").addEventListener("change", (e) => {
    if (!e.target.checked) return;
    for (const box of form.querySelectorAll('[name="colors"]'))
      if ((box.value === "c") !== (e.target.value === "c")) box.checked = false;
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    for (const one of [whoList, bossList, partnerList, cardList]) one.close();
    if (document.activeElement?.matches("input")) document.activeElement.blur();
    const filters = read();
    if (panel.matches(":modal")) closePanel();
    count("deck_search");
    go(filters);
  });
  panel.querySelector("[data-clear]").addEventListener("click", () => fill({ sort: shown.filters.sort }));
  for (const node of form.querySelectorAll("[data-sort]"))
    node.addEventListener("click", () => {
      const { filters } = readAddress();
      go({ ...filters, sort: node.dataset.sort === "updated" ? "updated" : "" });
    });

  /* ---- The other filters: beside the decks, or a sheet over them ---- */

  const more = $("deck-more-filters");
  function openPanel(now = true) {
    if (beside.matches) panel.show();
    else panel.showModal();
    form.classList.add("has-panel");
    more.setAttribute("aria-expanded", "true");
    if (now && beside.matches && !calm.matches) panel.animate?.([{ opacity: 0 }, { opacity: 1 }], 140);
    // A field with the focus would bring the keyboard up over the sheet.
    if (panel.matches(":modal")) $("deck-filters-close").focus();
  }
  const closePanel = () => panel.close();
  panel.addEventListener("close", () => {
    form.classList.remove("has-panel");
    more.setAttribute("aria-expanded", "false");
  });
  more.addEventListener("click", () => (panel.open ? closePanel() : openPanel()));
  $("deck-filters-close").addEventListener("click", closePanel);
  panel.addEventListener("click", (e) => {
    if (e.target !== panel || !panel.matches(":modal")) return;
    const r = panel.getBoundingClientRect();
    if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right || e.clientY > r.bottom) closePanel();
  });
  // Turned or resized with it open: the same panel, in the other way.
  beside.addEventListener("change", () => {
    if (!panel.open) return;
    closePanel();
    openPanel(false);
  });

  /* ---- One deck ---- */

  let opened = null, // the id on the screen
    reading = null;
  const known = new Map(); // id -> what its place in the list says
  const COST = new Set("w u b r g c 2b 2g 2r 2w bg bp br gp gu gw rg rp rw ub up ur wb wp wu".split(" "));
  function costOf(cost) {
    const node = el("span", "cost");
    node.setAttribute("aria-hidden", "true");
    for (const [, symbol] of cost.toLowerCase().matchAll(/\{([^}]+)\}/g)) {
      const i = el("i"),
        code = symbol.replace("/", "");
      if (COST.has(code)) i.dataset.c = code;
      else i.textContent = symbol.toUpperCase();
      node.append(i);
    }
    return node;
  }
  function row(one) {
    const label = [
        ...(one.qty > 1 ? [el("b", "", String(one.qty)), " "] : []),
        el("span", "card-name", one.name),
        costOf(one.cost),
      ],
      node = el("li");
    node.dataset.v = one.value;
    if (one.colors) node.dataset.colors = one.colors;
    if (!one.id) node.append(...label);
    else {
      const open = button("", ...label);
      open.dataset.card = one.id;
      if (one.back) open.dataset.back = "";
      node.append(open);
    }
    return node;
  }
  const inOrder = (a, b) => a.value - b.value || a.name.localeCompare(b.name, tag);
  // The same card in two printings is one line.
  function together(entries) {
    const all = new Map();
    for (const one of entries) {
      const same = all.get(one.name);
      if (same) same.qty += one.qty;
      else all.set(one.name, { ...one });
    }
    return [...all.values()].sort(inOrder);
  }
  const copies = (entries) => entries.reduce((n, one) => n + one.qty, 0);

  function artOf(cards) {
    const box = page.querySelector(".deck-art"),
      ids = cards.map((one) => one.id);
    if (box.dataset.ids === ids.join()) return;
    const had = box.dataset.ids?.split(",")[0];
    box.dataset.ids = ids.join();
    const nodes = cards.map((one, i) => {
      if (i === 0 && had === one.id && box.firstElementChild) {
        const same = box.firstElementChild;
        same.querySelector("img:last-child").alt = one.name || "";
        if (one.back) same.dataset.back = "";
        return same;
      }
      const slot = el("span", "slot"),
        open = button("", slot);
      const small = new Image(146, 204),
        sharp = new Image(488, 680);
      small.className = "slot-first";
      small.alt = "";
      small.src = picture(one.id);
      sharp.alt = one.name || "";
      sharp.src = picture(one.id, "normal");
      slot.append(small, sharp);
      open.dataset.card = one.id;
      if (one.back) open.dataset.back = "";
      return open;
    });
    box.replaceChildren(...nodes);
    Slots.watch(box);
  }
  const themeLinks = (deck) =>
    deck.tags.flatMap((id) => {
      const [key, value] = Object.entries(themes).find(([, one]) => one[1] === id) || [];
      if (!key) return [];
      const link = Object.assign(el("a", "", value[0]), { href: addressOf({ theme: key }) });
      link.dataset.needs = "site";
      link.addEventListener("click", (e) => {
        if (e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        go({ theme: key });
      });
      return [link];
    });
  // What is known already is written at once; the rest of the page keeps its places.
  function sketch(id, deck) {
    $("deck-title").textContent = deck?.name || "";
    document.title = (deck?.name ? deck.name + " | " : "") + "Proxy Mat";
    author($("deck-by"), deck || {});
    $("deck-leads").replaceChildren(...(deck ? [symbols(deck.colors)] : []));
    $("deck-facts").replaceChildren(...(deck ? [...facts(deck), ...themeLinks(deck)] : []));
    $("deck-from").textContent = deck?.size ? cardsText(deck.size) : "";
    $("deck-to-table").href = `${home}#archidekt=${id}`;
    $("deck-original").href = `https://archidekt.com/decks/${id}`;
    const box = page.querySelector(".deck-art");
    if (deck?.art) artOf([{ id: deck.art }]);
    else {
      delete box.dataset.ids;
      const slot = el("span", "slot");
      box.replaceChildren(slot);
      if (deck) bare(slot, deck);
    }
    for (const li of $("deck-curve").children) {
      li.style.setProperty("--n", 0);
      li.firstElementChild.textContent = "";
    }
    $("deck-average").textContent = "";
    $("deck-cards").hidden = $("deck-side").hidden = true;
    $("deck-open").classList.toggle("is-known", !!deck);
    waitDeck();
  }
  // The places of the list, waiting for it.
  function waitDeck() {
    $("deck-open").classList.remove("is-out");
    $("deck-lines").hidden = false;
    $("deck-open-late").hidden = true;
    say($("deck-open-word"), "");
  }
  function drawDeck(deck) {
    const entries = ArchidektDeck.read(deck),
      leaders = entries.filter((one) => one.section === "commander"),
      main = entries.filter((one) => one.section === "commander" || one.section === "mainboard"),
      side = entries.filter((one) => one.section === "sideboard"),
      seen = known.get(deck.id);
    $("deck-title").textContent = deck.name;
    document.title = deck.name + " | Proxy Mat";
    author($("deck-by"), deck);
    const colors = seen?.colors ?? [..."wubrg"].filter((c) => main.some((one) => one.colors.includes(c))).join("");
    $("deck-leads").replaceChildren(
      symbols(colors),
      ...(leaders.length ? [el("span", "", list.format(leaders.map((one) => one.name)))] : []),
    );
    $("deck-facts").replaceChildren(...facts(deck), ...themeLinks(deck));
    $("deck-from").replaceChildren(
      el("span", "", cardsText(copies(main))),
      ...(deck.updated ? [el("span", "", dateText(deck))] : []),
    );
    const cards = leaders.filter((one) => one.id).slice(0, 2);
    if (cards.length) artOf(cards);
    else if (deck.art) artOf([{ id: deck.art }]);

    const spells = main.filter((one) => one.type !== "Land"),
      curve = Array(8).fill(0);
    for (const one of spells) curve[Math.min(7, Math.floor(one.value))] += one.qty;
    const peak = Math.max(1, ...curve);
    [...$("deck-curve").children].forEach((li, i) => {
      li.style.setProperty("--n", (curve[i] / peak).toFixed(2));
      li.firstElementChild.textContent = curve[i];
    });
    const n = copies(spells);
    $("deck-average").textContent = n
      ? t("precons.average", { n: average.format(spells.reduce((sum, one) => sum + one.value * one.qty, 0) / n) })
      : "";

    const section = $("deck-cards"),
      types = [...ArchidektDeck.TYPES, ""];
    section.querySelector(".deck-types").replaceChildren(
      ...types.flatMap((type) => {
        const inside = together(main.filter((one) => one.type === type));
        if (!inside.length) return [];
        const group = el(
          "div",
          "",
          el("h3", "", type ? t(`type.${type}`) : "…", " ", el("small", "", String(copies(inside)))),
          el("ul", "cards", ...inside.map(row)),
        );
        group.dataset.type = type;
        return [group];
      }),
    );
    $("deck-lines").hidden = true;
    section.hidden = !main.length;
    if (main.length) DeckPage.startList(section.querySelector(".list-controls"));
    $("deck-side").hidden = !side.length;
    $("deck-side")
      .querySelector("ul")
      .replaceChildren(...together(side).map(row));
    if (!entries.length) say($("deck-open-word"), t("decks.gone"));
  }
  async function readDeck(id, first = null) {
    reading?.abort();
    const mine = (reading = new AbortController()),
      since = performance.now();
    let wait = 0,
      toldAt = since;
    const tell = setInterval(() => {
      if (performance.now() - since < LATE) return;
      const left = Math.round(wait - (performance.now() - toldAt) / 1000);
      $("deck-open-late").textContent = left > 3 ? t("decks.late", { n: number.format(left) }) : t("decks.slow");
      $("deck-open-late").hidden = false;
    }, 1000);
    try {
      const deck = await ask(
        `/api/decks/${id}`,
        mine.signal,
        (seconds) => {
          wait = seconds;
          toldAt = performance.now();
        },
        first,
      );
      await turned;
      if (reading !== mine) return;
      drawDeck(deck);
      if (performance.now() - since > Slots.SOON) arrive($("deck-cards"));
    } catch (error) {
      await turned;
      if (reading !== mine) return;
      $("deck-lines").hidden = true;
      $("deck-open").classList.add("is-out");
      const code = error.code || "down";
      say($("deck-open-word"), why(code), ...(code === "gone" ? [] : [again(() => readAgain(id), code)]));
    } finally {
      clearInterval(tell);
      if (reading === mine) $("deck-open-late").hidden = true;
    }
  }
  function readAgain(id) {
    waitDeck();
    readDeck(id);
  }

  /* ---- From one to the other ---- */

  // Where each place of the visit was scrolled, by the number its address keeps.
  const SCROLL = "proxy-mat-decks",
    left = {};
  let here = history.state?.decks || 0,
    last = here;
  history.scrollRestoration = "manual";
  try {
    Object.assign(left, JSON.parse(sessionStorage.getItem(SCROLL)));
  } catch {}
  function remember() {
    left[here] = [Math.round(scrollY), opened ? 0 : shown.decks.length];
    try {
      sessionStorage.setItem(SCROLL, JSON.stringify(left));
    } catch {}
  }
  addEventListener("pagehide", remember);
  function push(address) {
    remember();
    here = last = Math.max(last, here) + 1;
    history.pushState({ decks: here }, "", address);
  }

  // The cover goes from the list to its place on the deck, and back.
  let turned = null; // the page of the deck is there, for what was read to be written on it
  function swap(id, change) {
    const inList = () => tiles.querySelector(`[data-deck="${id}"] .slot`),
      inDeck = () => page.querySelector(".deck-art .slot"),
      inView = (slot) => {
        const r = slot?.getBoundingClientRect();
        return r?.width && r.bottom > 0 && r.top < innerHeight;
      };
    if (calm.matches || !document.startViewTransition || document.hidden) return change();
    const from = page.classList.contains("is-open") ? inDeck() : inList(),
      named = inView(from) ? from : null;
    if (named) named.style.viewTransitionName = "card";
    const motion = document.startViewTransition(() => {
      if (named) named.style.viewTransitionName = "";
      change();
      const to = page.classList.contains("is-open") ? inDeck() : inList();
      if (named && inView(to)) {
        to.style.viewTransitionName = "card";
        const free = () => (to.style.viewTransitionName = "");
        motion.finished.then(free, free);
      }
    });
    turned = motion.updateCallbackDone.catch(() => {});
    motion.ready.catch(() => {});
    motion.finished.catch(() => {});
  }

  function showDeck(id, deck) {
    opened = id;
    page.classList.add("is-open");
    if (panel.matches(":modal")) closePanel();
    sketch(id, deck);
  }
  function openDeck(deck) {
    count("deck_opened");
    known.set(deck.id, deck);
    push(addressOf(shown.filters, deck.id));
    swap(deck.id, () => {
      showDeck(deck.id, deck);
      scrollTo({ top: 0, behavior: "instant" });
    });
    readDeck(deck.id);
    $("deck-title").focus({ preventScroll: true });
  }
  function closeDeck() {
    reading?.abort();
    reading = null;
    opened = null;
    page.classList.remove("is-open");
    document.title = title;
  }
  const title = document.title;

  // New filters, from the form, a tag or the name of an author.
  function go(filters) {
    const key = queryOf(filters),
      same = !opened && key === queryOf(readAddress().filters);
    if (same && shown.key === key) return present(filters);
    if (!same) push(addressOf(filters));
    if (opened) {
      closeDeck();
      scrollTo({ top: 0, behavior: "instant" });
    }
    // Giving up goes back to what was there before, which is still on the screen.
    const could = shown.key !== null && shown.key !== key;
    // What was asked for shows at the beginning of the list, and so does the wait for it.
    if (results.getBoundingClientRect().top < 0) results.scrollIntoView({ behavior: "instant" });
    return present(filters, { cancel: !could ? null : () => history.back() });
  }
  $("deck-back").addEventListener("click", (e) => {
    if (e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    // Opened from the list, it goes back to it; from a link, the list is a new place.
    if (here > 0 && shown.key !== null) return history.back();
    const { filters } = readAddress();
    push(addressOf(filters));
    route();
  });

  async function route({ back = false, first = null } = {}) {
    const { filters, deck } = readAddress(),
      [top = 0, upTo = 0] = (back && left[here]) || [];
    if (deck) {
      const id = +deck,
        change = () => {
          showDeck(id, known.get(id));
          scrollTo({ top, behavior: "instant" });
        };
      if (opened !== id) {
        if (back && shown.key !== null) swap(id, change);
        else change();
        await readDeck(id, first);
        if (back && top) scrollTo({ top, behavior: "instant" });
      }
      return;
    }
    const was = opened,
      ready = shown.key === queryOf(filters);
    if (was)
      swap(was, () => {
        closeDeck();
        if (ready) scrollTo({ top, behavior: "instant" });
      });
    await present(filters, { upTo, first });
    if (!ready || !was) scrollTo({ top, behavior: "instant" });
    await turned;
    if (was && !opened) tiles.querySelector(`[data-deck="${was}"] a`)?.focus({ preventScroll: true });
  }
  addEventListener("popstate", (e) => {
    remember();
    here = e.state?.decks || 0;
    route({ back: true });
  });

  history.replaceState({ ...history.state, decks: here }, "");
  document.documentElement.classList.remove("is-filtering");
  route({ back: here in left, first: window.firstDecks });
})();
