// The pages work without this. It opens the price calculator, the language picker
// and the precon search.
(() => {
  const all = (s) => document.querySelectorAll(s);
  const rememberLanguage = (lang) => {
    try {
      localStorage.setItem("proxy-mat-language", lang);
    } catch {}
  };
  Slots.watch();
  for (const link of all(".site-footer a[hreflang]"))
    link.addEventListener("click", () => rememberLanguage(link.hreflang));
  for (const select of all("select[data-languages]"))
    select.addEventListener("change", () => {
      rememberLanguage(select.value);
      location.href = select.selectedOptions[0].dataset.href;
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

  // The full list as text, images or piles, in groups by type, mana value or color.
  // The choice holds for every deck.
  function startList(controls) {
    const VIEW_KEY = "proxy-mat-list-view",
      PILE = 12,
      section = controls.closest(".deck-list"),
      box = section.querySelector(".deck-types"),
      names = JSON.parse(controls.dataset.names),
      tag = document.documentElement.lang;
    const types = [...box.children].map((group) => ({
      key: group.dataset.type,
      title: group.querySelector("h3").firstChild.data.trim(),
    }));
    const cards = [...box.querySelectorAll("li")].map((li) => {
      const colors = li.dataset.colors || "";
      return {
        li,
        button: li.querySelector("[data-card]"),
        copies: Number(li.querySelector("b")?.textContent) || 1,
        name: li.querySelector(".card-name").textContent,
        type: li.closest("[data-type]").dataset.type,
        value: Number(li.dataset.v),
        color: colors.length > 1 ? "multi" : colors || "c",
      };
    });
    const land = types.find((t) => t.key === "Land");
    const GROUPS = {
      type: { list: types, of: (c) => c.type },
      cost: {
        list: Array.from({ length: 8 }, (_, n) => ({ key: n, title: n === 7 ? "7+" : String(n) })),
        of: (c) => Math.min(7, Math.floor(c.value)),
      },
      color: {
        list: ["w", "u", "b", "r", "g", "multi", "c"].map((key) => ({ key, title: names[key] })),
        of: (c) => c.color,
      },
    };
    const state = { view: "text", group: "type", sort: "cost" };
    try {
      const saved = JSON.parse(localStorage.getItem(VIEW_KEY) || "{}");
      if (controls.querySelector(`[data-view="${saved.view}"]`)) state.view = saved.view;
      if (GROUPS[saved.group]) state.group = saved.group;
      if (saved.sort === "name") state.sort = "name";
    } catch {}
    const byName = (a, b) => a.name.localeCompare(b.name, tag);
    const draw = () => {
      const { list, of } = GROUPS[state.group],
        order = state.sort === "name" ? byName : (a, b) => a.value - b.value || byName(a, b),
        // Lands have no cost, so they stay together whatever the group is.
        groups = state.group === "type" || !land ? list : [...list, land],
        keyOf = (c) => (c.type === "Land" ? "Land" : of(c));
      for (const button of controls.querySelectorAll("[data-view]"))
        button.setAttribute("aria-pressed", String(button.dataset.view === state.view));
      controls.group.value = state.group;
      controls.sort.value = state.sort;
      section.dataset.view = state.view;
      if (state.view !== "text")
        for (const { button } of cards)
          if (button && !button.querySelector("img")) {
            const img = new Image(488, 680),
              slot = document.createElement("span"),
              id = button.dataset.card;
            img.loading = "lazy";
            img.decoding = "async";
            img.alt = "";
            img.src = `https://cards.scryfall.io/normal/front/${id[0]}/${id[1]}/${id}.jpg`;
            // Without its image the card keeps the name written on it.
            img.addEventListener("error", () => img.remove());
            slot.className = "slot";
            slot.append(img);
            button.append(slot);
          }
      box.replaceChildren(
        ...groups.flatMap(({ key, title }) => {
          const inside = cards.filter((c) => keyOf(c) === key).sort(order);
          if (!inside.length) return [];
          const group = document.createElement("div"),
            head = document.createElement("h3"),
            total = document.createElement("small"),
            piles = state.view === "piles" ? Math.ceil(inside.length / PILE) : 1,
            size = Math.ceil(inside.length / piles);
          total.textContent = inside.reduce((n, c) => n + c.copies, 0);
          // A mana value alone is a number: it is drawn as the symbol of the game.
          if (state.group === "cost" && key !== "Land") {
            const value = document.createElement("i");
            value.textContent = title;
            head.append(value);
          } else head.append(title);
          head.append(" ", total);
          group.append(head);
          for (let i = 0; i < piles; i++) {
            const ul = document.createElement("ul");
            ul.className = "cards";
            ul.append(...inside.slice(i * size, (i + 1) * size).map((c) => c.li));
            group.append(ul);
          }
          return group;
        }),
      );
      Slots.watch(box);
      box.style.setProperty("--groups", box.children.length);
      box.style.setProperty("--piles", box.querySelectorAll("ul").length);
    };
    const choose = (change) => {
      Object.assign(state, change);
      draw();
      try {
        localStorage.setItem(VIEW_KEY, JSON.stringify(state));
      } catch {}
    };
    // Set, not added: the same controls serve one deck after the other.
    controls.onclick = (e) => {
      const view = e.target.closest("button")?.dataset.view;
      if (view) choose({ view });
    };
    controls.onchange = (e) => choose({ [e.target.name]: e.target.value });
    controls.onsubmit = (e) => e.preventDefault();
    // The page already comes by type and mana value.
    if (state.view !== "text" || state.group !== "type" || state.sort !== "cost" || section.dataset.view) draw();
  }
  // The page of community decks writes its list after this (site/decks.js).
  window.DeckPage = { startList };
  if (document.querySelector(".deck-types > *")) startList(document.querySelector(".list-controls"));

  // A deck released more than once swaps its cards, what goes to the table and
  // the date. The chosen printing stays in the address.
  const versions = [...all('.versions input')];
  if (versions.length) {
    const showVersion = (n) => {
      const { href, line } = versions[n].dataset;
      versions[n].checked = true;
      // The small copy is of the first printing.
      if (n) document.querySelector(".slot-first")?.remove();
      for (const el of all("[data-cards]")) {
        const id = el.dataset.cards.split(" ")[n];
        el.dataset.card = id;
        for (const img of el.querySelectorAll('img[src*="/front/"]')) {
          const src = img.src.replace(/\/.\/.\/[0-9a-f-]{36}/, `/${id[0]}/${id[1]}/${id}`);
          if (src !== img.src) Slots.change(img, src);
        }
      }
      document.querySelector(".deck-say .action").href = href;
      document.querySelector(".deck-say .deck-from").textContent = line;
    };
    const fromHash = () => Math.max(0, versions.findIndex((v) => "#" + v.value === location.hash));
    for (const [n, v] of versions.entries())
      v.addEventListener("change", () => {
        history.replaceState(history.state, "", n ? "#" + v.value : location.pathname + location.search);
        showVersion(n);
      });
    addEventListener("hashchange", () => showVersion(fromHash()));
    if (fromHash() || !versions[0].checked) showVersion(fromHash());
  }

  // Each card name on the page shows the card: beside it on mouse over, and large
  // on a click or tap.
  const viewer = document.getElementById("card-view");
  if (viewer) {
    const cardName = (el) => {
      // A commander's picture is described along with its deck, so its name is on the button.
      if (el.dataset.name) return el.dataset.name;
      const named = el.querySelector(".card-name") || el.querySelector("img:last-child");
      return named.alt || named.textContent;
    };
    const imageUrl = (id, size, side = "front") =>
      `https://cards.scryfall.io/${size}/${side}/${id[0]}/${id[1]}/${id}.jpg`;

    const peek = document.createElement("div"),
      peekSlot = document.createElement("div");
    peek.className = "card-peek";
    peek.popover = "manual";
    peekSlot.className = "slot";
    peek.append(peekSlot);
    viewer.before(peek);
    let hovered = null;
    const hidePeek = () => {
      hovered = null;
      if (peek.matches(":popover-open")) peek.hidePopover();
    };
    document.addEventListener("pointerover", (e) => {
      const el = e.pointerType === "mouse" && e.target.closest?.(".deck-list:not([data-view=images]) .cards [data-card]");
      if (el === hovered) return;
      if (!el) return hidePeek();
      hovered = el;
      // Beside another name it is another card, so the last one does not wait there.
      peekSlot.replaceChildren();
      Slots.show(peekSlot, imageUrl(el.dataset.card, "normal"));
      peek.showPopover();
      const r = el.getBoundingClientRect(),
        { offsetWidth: w, offsetHeight: h } = peek,
        right = r.right + 14;
      peek.style.left =
        (right + w + 8 <= document.documentElement.clientWidth ? right : Math.max(8, r.left - w - 20)) + "px";
      peek.style.top =
        Math.max(8, Math.min(innerHeight - h - 8, r.top + r.height / 2 - h / 2)) + "px";
    });
    document.addEventListener("scroll", hidePeek, { passive: true });
    document.documentElement.addEventListener("pointerleave", hidePeek);

    const slot = viewer.querySelector(".card-view-slot"),
      flip = viewer.querySelector("[data-turn]");
    let queue = [],
      current = 0,
      flipped = false;
    const show = () => {
      const el = queue[current];
      Slots.show(slot, imageUrl(el.dataset.card, "large", flipped ? "back" : "front"), {
        alt: cardName(el),
        first: flipped ? null : el.querySelector(".slot img:last-child"),
      });
      document.getElementById("card-view-name").textContent = cardName(el);
      flip.hidden = !("back" in el.dataset);
      for (const b of viewer.querySelectorAll("[data-step]"))
        b.style.visibility = queue.length > 1 ? "" : "hidden";
      for (const d of [1, -1])
        new Image().src = imageUrl(queue.at((current + d) % queue.length).dataset.card, "large");
    };
    const step = (d) => {
      current = (current + d + queue.length) % queue.length;
      flipped = false;
      show();
    };
    document.addEventListener("click", (e) => {
      const el = e.target.closest("[data-card]");
      if (!el) return;
      hidePeek();
      queue = [...el.closest("section, .deck-art").querySelectorAll("[data-card]")];
      current = queue.indexOf(el);
      flipped = false;
      slot.replaceChildren();
      show();
      viewer.showModal();
    });
    for (const b of viewer.querySelectorAll("[data-step]"))
      b.addEventListener("click", () => step(Number(b.dataset.step)));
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
      if (e.target === viewer && (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right))
        viewer.close();
    });
    let touchX = null;
    slot.addEventListener("pointerdown", (e) => (touchX = e.pointerType === "mouse" ? null : e.clientX));
    slot.addEventListener("pointerup", (e) => {
      const d = touchX === null ? 0 : e.clientX - touchX;
      touchX = null;
      if (Math.abs(d) > 40) step(d < 0 ? 1 : -1);
    });
    // On close, the page stays on the card where the visitor stopped.
    viewer.addEventListener("close", () => queue[current]?.focus());
  }

  // The precon list. The filters stay in the address, to survive going back from a
  // deck, changing theme or sharing the link.
  const form = document.getElementById("precon-form");
  if (!form) return;
  const BATCH = 24;
  const $ = (id) => document.getElementById(id);
  const plain = (s) =>
    s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "").toLowerCase();
  const items = [...all(".finder-results .precon-list > li")].map((li) => ({
    li,
    text: plain(`${li.textContent} ${li.dataset.v || ""}`),
    ...li.dataset,
  }));
  const more = $("precon-more"),
    count = $("precon-count");
  let limit = BATCH;
  const readFilters = () => {
    const data = new FormData(form);
    return {
      q: (data.get("q") || "").trim(),
      c: data.getAll("c").join(""),
      n: data.getAll("n").join(""),
      a: data.get("a") || "",
    };
  };
  function applyFilters() {
    const f = readFilters(),
      terms = plain(f.q).split(/\s+/).filter(Boolean);
    let found = 0;
    for (const { li, text, c, n, a } of items) {
      const matches =
        [...f.c].every((color) => c.includes(color)) &&
        (!f.n || (n && f.n.includes(n))) &&
        (!f.a || a.split(" ").includes(f.a)) &&
        terms.every((t) => text.includes(t));
      li.classList.remove("later");
      li.hidden = !matches || ++found > limit;
    }
    for (const year of all(".precon-year")) year.hidden = !year.querySelector("li:not([hidden])");
    form.parentElement.classList.toggle("one-year", !!f.a);
    count.textContent =
      found === 1 ? count.dataset.one : count.dataset.text.replace("{n}", found);
    $("precon-none").hidden = found > 0;
    more.hidden = found <= limit;
    more.textContent = more.dataset.text.replace("{n}", Math.min(BATCH, found - limit));
    const query = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString(),
      search = query ? "?" + query : "";
    $("precon-clear").hidden = !query;
    history.replaceState(history.state, "", location.pathname + search);
    for (const link of all("[data-theme-link]")) link.search = search;
  }
  function fillFromAddress() {
    const params = new URLSearchParams(location.search);
    form.q.value = params.get("q") || "";
    for (const name of ["c", "n"])
      for (const box of form.querySelectorAll(`[name="${name}"]`))
        box.checked = (params.get(name) || "").includes(box.value);
    form.a.value = params.get("a") || "";
    if (form.a.selectedIndex < 0) form.a.value = "";
  }
  const changed = () => {
    limit = BATCH;
    applyFilters();
  };
  form.addEventListener("input", changed);
  $("precon-clear").addEventListener("click", () => {
    history.replaceState(history.state, "", location.pathname);
    fillFromAddress();
    changed();
    form.q.focus();
  });
  more.addEventListener("click", () => {
    const firstNew = items.filter(({ li }) => !li.hidden).length;
    limit += BATCH;
    applyFilters();
    items.filter(({ li }) => !li.hidden)[firstNew]?.li.firstElementChild.focus({ preventScroll: true });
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
