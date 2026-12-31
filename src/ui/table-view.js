/* How the cards of the open deck are laid out: as they print, in piles, by name or with
 * their rules, in groups and in an order the person chooses. The cards as they print are
 * the tiles of src/app/card-grid.js; the other three are drawn by card-views.js. Each view
 * keeps its own groups and order, in this browser. */
window.TableView = (() => {
  const M = DeckMath,
    KEY = "proxy-mat-arrange",
    VIEWS = ["cards", "piles", "text", "rules"],
    GROUPS = ["", "type", "cost", "color", "rarity"],
    ORDERS = ["", "name", "cost", "type", "color", "rarity", "quantity"],
    // Until someone chooses: the tiles as they always were, the others as in the page of a deck.
    USUAL = {
      cards: { by: "", sort: "" },
      piles: { by: "type", sort: "cost" },
      text: { by: "type", sort: "cost" },
      rules: { by: "type", sort: "cost" },
    },
    // What is not a part of the deck itself has its own place in any order.
    BOARDS = ["sideboard", "maybeboard", "tokens", "unresolved"],
    ASIDE = ["commander", ...BOARDS];
  const grid = $("card-grid"),
    pane = document.querySelector(".review-workspace"),
    zoomer = $("card-zoom"),
    menu = $("table-view-menu");

  let view = "cards";
  const chosen = {};
  try {
    const kept = JSON.parse(localStorage.getItem(KEY)) || {};
    if (VIEWS.includes(kept.view)) view = kept.view;
    for (const name of VIEWS) {
      const { by, sort } = kept[name] || {};
      if (GROUPS.includes(by) && ORDERS.includes(sort)) chosen[name] = { by, sort };
    }
  } catch {}
  const now = () => chosen[view] || USUAL[view];
  // Cards are chosen on the tiles, so choosing brings them back for as long as it lasts.
  const draws = () => view !== "cards" && !window.PickUI?.isOn();
  const tag = () => uiLangEntry(uiLang).tag;

  /* ---- A card as an entry of DeckMath ---- */

  const entries = new WeakMap(), // card -> { sign, one }
    cards_ = new WeakMap(); // entry -> card
  const cardOf = (one) => cards_.get(one);
  const pictureOf = (card) => (card.faces || card.nativeFaces ? cardPreviewUrl(card, 0) : "") || "";
  const signOf = (card) => {
    // A picture made here may be an address of a megabyte: its size and its end tell it.
    const picture = pictureOf(card);
    return [CustomArt.nameOf(card), card.qty, card.section, picture.length, picture.slice(-60)].join("|");
  };
  // The rules in the language the card is printed in.
  function rulesOf(card, fact) {
    const faces = fact.faces.map((face, i) => {
      try {
        const printed = printedTextOf(card, i),
          print = printOn(card, i),
          type =
            card.overlayTexts?.[i]?.type ||
            print.card_faces?.[i]?.printed_type_line ||
            print.printed_type_line;
        return { ...face, name: printed.name || face.name, text: printed.rules, type: type || face.type };
      } catch {
        return face; // a card that did not load has only what the list said
      }
    });
    return { ...fact, faces };
  }
  function entryOf(card) {
    const sign = signOf(card),
      kept = entries.get(card);
    if (kept?.sign === sign) return kept.one;
    const fact = CardFacts.of(card.english || card.card || {});
    let rules;
    const one = {
      id: "card",
      name: CustomArt.nameOf(card),
      qty: card.qty,
      section: card.section,
      type: M.typeOf(fact.type),
      cost: fact.cost,
      value: fact.value,
      colors: fact.colors,
      rarity: card.prints?.[card.printIndex]?.rarity || fact.rarity,
      // Only the view that writes the rules asks for them.
      get fact() {
        return (rules ||= rulesOf(card, fact));
      },
    };
    entries.set(card, { sign, one });
    cards_.set(one, card);
    return one;
  }

  /* ---- Groups and order ---- */

  function titleOf(key, by) {
    if (!key) return t("view.rest");
    if (key === "Land" || by === "type") return t("view.type." + key);
    if (by === "cost") return t("view.costN", { n: key === "7" ? "7+" : key });
    return t((by === "color" ? "view.color." : "view.") + key);
  }
  // [{ key, by, title, cards }], in the order they are on the screen.
  function groups(items) {
    const { by, sort } = now(),
      parts = WorkbenchUI.groups(items).map(({ key, cards: list }) => ({
        key,
        by: "part",
        title: t("main.section." + key),
        cards: sort ? M.inOrder(list.map(entryOf), sort, tag()).map(cardOf) : list,
      }));
    if (!by) return parts;
    const aside = new Set(parts.filter(({ key }) => ASIDE.includes(key)).flatMap((part) => part.cards)),
      own = M.group(items.filter((card) => !aside.has(card)).map(entryOf), by, sort, tag());
    return [
      ...parts.filter(({ key }) => key === "commander"),
      ...own.map(({ key, entries: list }) => ({ key, by, title: titleOf(key, by), cards: list.map(cardOf) })),
      ...parts.filter(({ key }) => BOARDS.includes(key)),
    ];
  }

  /* ---- The three views that are not tiles ---- */

  let views = null,
    viewsLang = "";
  function viewsNow() {
    if (views && viewsLang === uiLang) return views;
    viewsLang = uiLang;
    // card-views.js asks for its words by the names they have in the page of a deck.
    const words = new Proxy(
      {},
      { get: (_, key) => t("view." + String(key).replace(/^list\./, "").replace(/^precons\./, "color.")) },
    );
    views = CardViews.create({
      tag: tag(),
      words,
      image: (one) => pictureOf(cardOf(one)),
      drawn: false,
    });
    return views;
  }
  let drawnAt = 0, // the width the piles were made for
    drawnDeck = null,
    signs = new Map(); // the cards on the screen, as they were drawn
  const widthOf = (box) => {
    if (box.clientWidth) return box.clientWidth;
    const { paddingLeft, paddingRight } = getComputedStyle(pane);
    return pane.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
  };
  function draw(list) {
    const drawer = viewsNow(),
      box = document.createElement("div"),
      deck = window.SessionUI?.activeDeck()?.id;
    if (deck !== drawnDeck) drawer.reset();
    drawnDeck = deck;
    box.className = "table-view";
    grid.append(box);
    drawnAt = widthOf(box);
    signs = new Map();
    const asGroups = (some) =>
      some.map(({ key, by, title, cards: own }) => {
        for (const card of own) signs.set(card, signOf(card));
        const leads = key === "commander";
        return {
          key: leads ? (own.length > 1 ? "commanders" : "commander") : by === "part" ? title : key,
          by: leads ? "commander" : by,
          entries: own.map(entryOf),
        };
      });
    const options = { view, zoom: zoomer.value, width: drawnAt },
      isBoard = ({ key, by }) => by === "part" && BOARDS.includes(key),
      deckOwn = list.filter((one) => !isBoard(one)),
      boards = list.filter(isBoard);
    if (deckOwn.length) drawer.draw(box, asGroups(deckOwn), { ...options, main: true });
    if (boards.length) drawer.draw(box, asGroups(boards), { ...options, main: !deckOwn.length });
    if (view === "rules") drawer.settle(box);
    // The search of the browser marks a covered card by its name (page-find.js).
    if (view === "piles")
      for (const card of signs.keys()) {
        const button = drawer.nodeOf(entryOf(card), view).firstElementChild;
        if (!button.querySelector(".find-names"))
          button.append(fillFindNames(document.createElement("span"), card));
      }
    marks();
  }
  // A card left out of the PDF says so in every view.
  function marks() {
    for (const card of signs.keys()) {
      const node = views.nodeOf(entryOf(card), view),
        off = !WorkbenchUI.isPrinted(card);
      node.classList.toggle("is-off", off);
      if (off) node.firstElementChild.title = t("main.offPdf");
      else node.firstElementChild.removeAttribute("title");
    }
  }
  let waiting = 0;
  function redraw() {
    waiting ||= requestAnimationFrame(() => {
      waiting = 0;
      renderGrid({ notify: false });
    });
  }
  // A quantity, a name or a picture changed: only then are the cards drawn again.
  function follow() {
    if (!draws() || !views) return;
    if ([...signs].some(([card, sign]) => sign !== signOf(card))) redraw();
    else marks();
  }
  const cardAt = (el) => {
    const button = el?.closest?.("[data-card]"),
      one = button && views?.entryOf(button);
    return one && cardOf(one);
  };
  function focus(card) {
    const button = signs.has(card) && views.nodeOf(entryOf(card), view).querySelector("[data-card]");
    if (!button?.isConnected) return false;
    button.scrollIntoView({ block: "nearest" });
    button.focus({ preventScroll: true });
    return true;
  }

  const lower = () => {
    for (const up of grid.querySelectorAll(".pile > .is-up")) up.classList.remove("is-up");
  };
  grid.addEventListener("click", (e) => {
    const card = cardAt(e.target);
    if (!card) return;
    // In a pile the first touch lifts the card and the next one opens it.
    const spot = e.target.closest(".pile > li");
    if (spot?.nextElementSibling && e.pointerType === "touch" && !spot.classList.contains("is-up")) {
      lower();
      spot.classList.add("is-up");
      return;
    }
    if (!window.PickUI?.click(e, card)) window.CardDetail?.open(card);
  });
  document.addEventListener("pointerdown", (e) => {
    if (!e.target.closest?.(".pile > .is-up, dialog")) lower();
  });

  /* A name shows its card beside it while the mouse is there. */
  const peek = document.createElement("div");
  peek.className = "table-peek";
  peek.popover = "manual";
  document.body.append(peek);
  let over = null;
  const hidePeek = () => {
    over = null;
    if (peek.matches(":popover-open")) peek.hidePopover();
  };
  grid.addEventListener("pointerover", (e) => {
    const button = e.pointerType === "mouse" ? e.target.closest(".deck-types [data-card]") : null;
    if (button === over) return;
    if (!button) return hidePeek();
    over = button;
    const image = new Image();
    image.alt = "";
    image.src = pictureOf(cardAt(button));
    peek.replaceChildren(image);
    peek.showPopover();
    const r = button.getBoundingClientRect(),
      { offsetWidth: w, offsetHeight: h } = peek,
      right = r.right + 14,
      fits = right + w + 8 <= document.documentElement.clientWidth;
    peek.style.left = (fits ? right : Math.max(8, r.left - w - 14)) + "px";
    peek.style.top = Math.max(8, Math.min(innerHeight - h - 8, r.top + r.height / 2 - h / 2)) + "px";
  });
  for (const type of ["pointerleave", "pointerdown"]) grid.addEventListener(type, hidePeek);
  // Of the pane or of the page: neither goes up to the document, but both go down through it.
  document.addEventListener("scroll", hidePeek, { passive: true, capture: true });

  // The piles are cut for a width and a size of card.
  zoomer.addEventListener("input", () => draws() && view === "piles" && redraw());
  new ResizeObserver(() => {
    const box = draws() && grid.querySelector(".table-view");
    if (box?.clientWidth && Math.abs(box.clientWidth - drawnAt) > 1) redraw();
  }).observe(grid);

  /* ---- The menu ---- */

  const bys = $("table-view-by"),
    sorts = $("table-view-sort");
  function show() {
    for (const input of menu.querySelectorAll('[name="table-view"]')) input.checked = input.value === view;
    bys.value = now().by;
    sorts.value = now().sort;
    $("deck-section").dataset.arranged = view;
  }
  function choose(next) {
    if (next.view) view = next.view;
    else chosen[view] = { ...now(), ...next };
    try {
      localStorage.setItem(KEY, JSON.stringify({ view, ...chosen }));
    } catch {}
    show();
    window.PickUI?.leave();
    if (cards.length) renderGrid({ notify: false });
    Screens.toFirst();
  }
  menu.addEventListener("change", (e) => {
    if (e.target.name === "table-view") choose({ view: e.target.value });
    else if (e.target === bys) choose({ by: bys.value });
    else if (e.target === sorts) choose({ sort: sorts.value });
  });
  WorkspaceUI.anchorMenu(menu, $("open-table-view"));
  show();

  return { groups, draws, draw, follow, focus, cardAt };
})();
