// The pages work without this. It opens the price calculator, the language picker
// and the precon search. The page of a deck has its own (deck-view.js).
// A game opened from here comes back here when it is left (src/play/play-ui.js).
addEventListener("pagehide", () => {
  try {
    sessionStorage.setItem("proxy-mat-from", location.pathname);
  } catch {}
});
(() => {
  const all = (s) => document.querySelectorAll(s);
  const rememberLanguage = (lang) => {
    try {
      localStorage.setItem("proxy-mat-language", lang);
    } catch {}
  };
  Slots.watch();
  for (const link of all(".site-footer a[hreflang]"))
    link.addEventListener("click", () => {
      rememberLanguage(link.hreflang);
      // What is asked in the address goes along: the same deck, the same filters.
      link.search = location.search;
    });
  for (const select of all("select[data-languages]"))
    select.addEventListener("change", () => {
      rememberLanguage(select.value);
      location.href = select.selectedOptions[0].dataset.href + location.search;
    });

  // In the place of a page that did not open: it opens by itself once the site answers.
  const again = document.querySelector("[data-again]");
  if (again) {
    // A page that is broken while the rest of the site works would open for ever.
    const TRIED = "proxy-mat-opened-again",
      REST = 60000,
      since = Date.now() - Number(sessionStorage.getItem(TRIED));
    again.addEventListener("click", (e) => {
      if (!e.isTrusted) sessionStorage.setItem(TRIED, Date.now());
      location.reload();
    });
    setTimeout(() => Reconnect.waits(again), since < REST ? REST : 0);
  }

  // A4 or A3: sheets and price of each. The prices are the ones saved on the table.
  const calculator = document.querySelector("[data-math]");
  if (calculator) {
    const T = JSON.parse(calculator.dataset.math),
      PRICES_KEY = "proxy-mat-print-prices",
      PER_SHEET = { a4: 9, a3: 18 },
      form = calculator.querySelector("form"),
      plural = new Intl.PluralRules(T.tag),
      decimal = new Intl.NumberFormat(T.tag, { maximumFractionDigits: 2 }),
      money = new Intl.NumberFormat(
        T.tag,
        T.brl
          ? { style: "currency", currency: "BRL" }
          : { minimumFractionDigits: 2, maximumFractionDigits: 2 },
      ),
      withValue = (text, x) => text.replace("{x}", x).replace("{paper}", x),
      // Cents, or nothing while the field holds no price.
      price = (name) => {
        const text = form[name].value.trim(),
          valid = /^\d+(?:[.,]\d{1,2})?$/.test(text);
        form[name].setAttribute("aria-invalid", String(!!text && !valid));
        return valid ? Math.round(+text.replace(",", ".") * 100) : null;
      };
    const update = () => {
      const cards = Math.floor(+form.cards.value) || 0,
        p = { a4: price("a4"), a3: price("a3") },
        n = {},
        total = {};
      form.cards.setAttribute("aria-invalid", String(!(cards > 0)));
      if (!(cards > 0)) return;
      for (const paper of ["a4", "a3"]) {
        n[paper] = Math.ceil(cards / PER_SHEET[paper]);
        total[paper] = p[paper] == null ? null : n[paper] * p[paper];
        const column = calculator.querySelector(`[data-paper="${paper}"]`),
          priced = total[paper] != null;
        column.querySelector("[data-sheets]").textContent = (
          T.sheets[plural.select(n[paper])] || T.sheets.other
        ).replace("{n}", n[paper]);
        column.querySelector("[data-total]").textContent = priced
          ? money.format(total[paper] / 100)
          : "";
        column.querySelector("[data-each]").textContent = priced
          ? withValue(T.each, money.format(total[paper] / cards / 100))
          : "";
      }
      const both = total.a4 != null && total.a3 != null,
        best = !both
          ? null
          : total.a4 === total.a3
            ? "tie"
            : total.a4 < total.a3
              ? "a4"
              : "a3";
      for (const column of calculator.querySelectorAll(".math-paper"))
        column.classList.toggle("is-best", column.dataset.paper === best);
      calculator.querySelector(".math-say p").textContent =
        best === "tie"
          ? T.tie
          : best
            ? T.wins
                .replace("{paper}", best.toUpperCase())
                .replace("{x}", money.format(Math.abs(total.a4 - total.a3) / 100))
            : p.a4 != null
              ? withValue(T.below, money.format(total.a4 / n.a3 / 100))
              : p.a3 != null
                ? withValue(T.above, money.format(total.a3 / n.a4 / 100))
                : withValue(T.times, decimal.format(n.a4 / n.a3));
      const paper = best === "a4" ? "a4" : "a3",
        action = calculator.querySelector(".action");
      action.textContent = T.make.replace("{paper}", paper.toUpperCase());
      action.hash = "table&paper=" + paper;
    };
    try {
      const saved = JSON.parse(localStorage.getItem(PRICES_KEY) || "{}");
      for (const paper of ["a4", "a3"])
        if (saved[paper] >= 0 && saved[paper] <= 1e6)
          form[paper].value = Number(saved[paper])
            .toFixed(2)
            .replace(".", (1.5).toLocaleString(T.tag)[1]);
    } catch {}
    form.addEventListener("submit", (e) => e.preventDefault());
    form.addEventListener("input", () => {
      update();
      const amount = (paper) => {
        const cents = price(paper);
        return cents == null ? null : cents / 100;
      };
      try {
        localStorage.setItem(PRICES_KEY, JSON.stringify({ a4: amount("a4"), a3: amount("a3") }));
      } catch {}
    });
    update();
  }

  // The precon list. The filters stay in the address, to survive going back from a
  // deck, changing theme or mode, or sharing the link.
  // How tall the kinds of precon are, which stay over the list (site/pages.css).
  const kinds = document.querySelector(".modes");
  if (kinds)
    new ResizeObserver(() => document.documentElement.style.setProperty("--modes", kinds.offsetHeight + "px")).observe(kinds);
  const form = document.getElementById("precon-form");
  if (!form) return;
  const BATCH = Number(form.dataset.batch) || 24,
    { list: here, usual } = form.dataset;
  const $ = (id) => document.getElementById(id);
  const plain = (s) =>
    s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "").toLowerCase();
  const items = [...all(".finder-results .precon-list > li")].map((li) => ({
    li,
    text: plain(`${li.textContent} ${li.dataset.v || ""}`),
    ...li.dataset,
  }));
  const more = $("precon-more"),
    count = $("precon-count"),
    results = form.parentElement.querySelector(".finder-results"),
    modes = [...all("[data-mode]")],
    elsewhere = $("precon-elsewhere");
  const number = new Intl.NumberFormat(document.documentElement.lang);
  let limit = BATCH;
  const readFilters = () => {
    const data = new FormData(form);
    return {
      q: (data.get("q") || "").trim(),
      c: data.getAll("c").join(""),
      n: data.getAll("n").join(""),
      k: data.getAll("k"),
      a: data.get("a") || "",
    };
  };
  const wordsOf = (f) => plain(f.q).split(/\s+/).filter(Boolean);

  /* ---- Every precon, for the search that looks at the other modes ---- */

  let catalogue = null, // mode -> its decks
    asking = null;
  function askCatalogue() {
    asking ||= fetch("/data/precon-list.json")
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
      .then((found) => {
        catalogue = Object.fromEntries(
          Object.entries(found).map(([mode, decks]) => [
            mode,
            decks.map(([to, name, cover, colors, by, set, date, text]) => ({ mode, to, name, cover, colors, by, set, date, text })),
          ]),
        );
        applyFilters();
      })
      .catch(() => (asking = null)); // the next letter asks again
  }
  const answers = (deck, f, terms) =>
    [...f.c].every((color) => (deck.colors || "c").includes(color)) &&
    (!f.a || deck.text.includes(f.a)) &&
    terms.every((t) => deck.text.includes(t));
  const el = (name, className, ...inside) => {
    const node = document.createElement(name);
    if (className) node.className = className;
    node.append(...inside);
    return node;
  };
  // The same tile the lists come with (site/precon-lists.cjs).
  function tile(deck) {
    const image = new Image(146, 204),
      pips = el("span", "pips");
    image.loading = "lazy";
    image.decoding = "async";
    image.alt = "";
    image.src = `https://cards.scryfall.io/small/front/${deck.cover[0]}/${deck.cover[1]}/${deck.cover}.jpg`;
    for (const c of deck.colors || "c") {
      const sign = el("i");
      sign.dataset.c = c;
      pips.append(sign);
    }
    const link = el(
      "a",
      "",
      el("picture", "slot", image),
      el("span", "precon-say", el("b", "", deck.name), el("span", "precon-cmd", deck.by), pips, el("small", "", deck.set)),
    );
    link.href = `${modes[0].pathname}/${deck.to}`;
    return el("li", "", link);
  }

  /* ---- What is on the screen ---- */

  function showItems(f, terms) {
    let found = 0;
    for (const { li, text, c, n, k, a } of items) {
      const matches =
        [...f.c].every((color) => c.includes(color)) &&
        (!f.n || (n && f.n.includes(n))) &&
        (!f.k.length || f.k.includes(k)) &&
        (!f.a || a.split(" ").includes(f.a)) &&
        terms.every((t) => text.includes(t));
      li.hidden = !matches || ++found > limit;
    }
    for (const later of all(".finder-results .later")) later.classList.remove("later");
    for (const year of all(".precon-year:not(#precon-elsewhere)")) year.hidden = !year.querySelector("li:not([hidden])");
    return found;
  }
  // With every mode in one list, what is shown is written as it is asked for.
  let drawn = "";
  function showAll(f, terms) {
    if (!catalogue) {
      if (limit > BATCH || f.q || f.c || f.a) askCatalogue();
      return null;
    }
    const found = Object.values(catalogue)
        .flat()
        .filter((deck) => answers(deck, f, terms))
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
      key = [limit, f.q, f.c, f.a].join("|");
    if (key === drawn) return found.length;
    drawn = key;
    for (const year of all(".precon-year:not(#precon-elsewhere)")) year.remove();
    for (const [year, decks] of Map.groupBy(found.slice(0, limit), (deck) => deck.date.slice(0, 4)))
      more.before(el("section", "precon-year", el("h2", "", year), el("ul", "precon-list", ...decks.map(tile))));
    Slots.watch(results);
    return found.length;
  }
  function applyFilters() {
    const f = readFilters(),
      terms = wordsOf(f),
      asked = Object.entries(f).flatMap(([name, v]) => (Array.isArray(v) ? v.map((one) => [name, one]) : v ? [[name, v]] : [])),
      query = new URLSearchParams(asked).toString(),
      search = query ? "?" + query : "",
      found = here === "all" ? showAll(f, terms) : showItems(f, terms);
    form.parentElement.classList.toggle("one-year", !!f.a && form.dataset.by === "year");
    if (found !== null) {
      count.textContent = found === 1 ? count.dataset.one : count.dataset.text.replace("{n}", number.format(found));
      more.hidden = found <= limit;
      more.textContent = more.dataset.text.replace("{n}", Math.min(BATCH, found - limit));
    }
    // Without a filter the tab above already says how many there are.
    count.parentElement.hidden = !query;
    history.replaceState(history.state, "", location.pathname + search);
    for (const link of all("[data-theme-link]")) link.search = search;
    const others = acrossModes(f, terms);
    $("precon-none").hidden = found !== 0 || others.length > 0;
    if (!elsewhere) return;
    elsewhere.hidden = found !== 0 || !others.length;
    if (elsewhere.hidden) return;
    elsewhere.lastElementChild.replaceChildren(...others.slice(0, 12).map(tile));
    Slots.watch(elsewhere);
  }
  /* A search in one mode says how many decks of the others answer it, and goes along to
   * them. What only one mode has, like its kinds of product, stays in it. Returns those
   * the others have. */
  function acrossModes(f, terms) {
    if (!modes.length) return [];
    const { q, c, a } = f,
      search = new URLSearchParams(Object.entries({ q, c, a }).filter(([, v]) => v)).toString(),
      asks = !!search;
    for (const link of modes) link.search = search;
    if (asks && !catalogue) askCatalogue();
    const others = [];
    let sum = 0;
    for (const link of modes) {
      const n = link.querySelector("small");
      n.dataset.all ??= n.textContent;
      if (!asks || !catalogue) {
        n.textContent = n.dataset.all;
        link.classList.remove("is-empty");
        continue;
      }
      const { mode } = link.dataset,
        inMode = mode === "all" ? null : catalogue[mode].filter((deck) => answers(deck, f, terms));
      if (inMode && mode !== here) others.push(...inMode);
      sum += inMode?.length || 0;
      const many = inMode ? inMode.length : sum;
      n.textContent = number.format(many);
      link.classList.toggle("is-empty", !many);
    }
    return here === "all" ? [] : others;
  }
  function fillFromAddress() {
    const params = new URLSearchParams(location.search);
    form.q.value = params.get("q") || "";
    for (const name of ["c", "n"])
      for (const box of form.querySelectorAll(`[name="${name}"]`))
        box.checked = (params.get(name) || "").includes(box.value);
    for (const box of form.querySelectorAll('[name="k"]')) box.checked = params.getAll("k").includes(box.value);
    if (!form.a) return;
    form.a.value = params.get("a") || "";
    if (form.a.selectedIndex < 0) form.a.value = "";
  }
  const changed = () => {
    limit = BATCH;
    applyFilters();
    // The search is at hand from anywhere in the list, and what it finds is at the start.
    // On a phone the results lend their places to the page and have no box of their own.
    const start = [results, ...results.children].find((e) => e.getClientRects().length);
    if (start?.getBoundingClientRect().top < parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop))
      start.scrollIntoView({ behavior: "instant" });
  };
  form.addEventListener("input", changed);
  $("precon-clear").addEventListener("click", () => {
    // What is usual is every Commander deck.
    if (usual) return void (location.href = usual);
    history.replaceState(history.state, "", location.pathname);
    fillFromAddress();
    changed();
    form.q.focus();
  });
  const onScreen = () => [...all(".finder-results .precon-list > li:not([hidden])")];
  more.addEventListener("click", () => {
    const firstNew = onScreen().length;
    limit += BATCH;
    applyFilters();
    onScreen()[firstNew]?.firstElementChild.focus({ preventScroll: true });
  });
  // Going back from a deck keeps as many as were showing.
  try {
    limit = Number(sessionStorage.getItem("precons:" + location.pathname)) || BATCH;
    addEventListener("pagehide", () =>
      sessionStorage.setItem("precons:" + location.pathname, limit),
    );
  } catch {}
  fillFromAddress();
  applyFilters();
  document.documentElement.classList.remove("is-filtering");
})();
