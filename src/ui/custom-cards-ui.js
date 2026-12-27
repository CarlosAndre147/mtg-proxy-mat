/* The cards offered under a field while a name is typed in it. The list is a
 * popover that belongs to the field without taking the focus from it, and it
 * goes away when the person is done with it: a phone closing its keyboard
 * resizes the page and may take the focus away, and neither means that. */
window.CustomCardsUI = (() => {
  const $ = (id) => document.getElementById(id);
  const GAP = 5,
    MAX_HEIGHT = 487, // seven cards and the top of the next
    ROOM = 230, // under this it is worth moving the field up
    FULL = 20, // names Scryfall gives at most
    WAIT = 220,
    PATIENCE = 12000;
  const el = (tag, className, ...inside) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...inside);
    return node;
  };

  /* ---- A row ---- */

  function symbol(code) {
    const image = new Image();
    image.className = CardSymbols.BARE.has(code) ? "symbol bare" : "symbol";
    image.alt = code;
    image.src = CardSymbols.pictureOf(code);
    return image;
  }
  const withSymbols = (text) =>
    CardSymbols.split(text).map((piece) =>
      piece.symbol ? symbol(piece.symbol) : piece.text,
    );
  function picture(url) {
    const image = new Image();
    image.alt = "";
    image.decoding = "async";
    image.loading = "lazy";
    image.dataset.url = url;
    image.addEventListener("load", () => image.classList.add("is-loaded"));
    image.addEventListener("error", () => image.classList.add("is-failed"));
    image.src = url;
    return image;
  }
  function makeRow(id) {
    const node = el("div", "found-card", el("span", "found-card-scan"));
    node.id = id;
    node.setAttribute("role", "option");
    node.setAttribute("aria-selected", "false");
    return node;
  }
  // Says again what is known of a card; its picture stays if it is the same.
  function fillRow(node, row, last) {
    const scan = node.firstChild,
      shown = scan.firstChild;
    if (row.image && shown?.dataset.url !== row.image)
      scan.replaceChildren(picture(row.image));
    // Nothing else is coming for this one.
    scan.classList.toggle("is-empty", last && !row.image);
    const aside = el("span", "found-card-aside");
    if (row.stats) aside.append(el("b", "", row.stats));
    if (row.cost) aside.append(...withSymbols(row.cost));
    if (row.colors) aside.append(...row.colors.map(symbol));
    const parts = [
      el("span", "found-card-name", row.name),
      ...(aside.hasChildNodes() ? [aside] : []),
      ...(row.type ? [el("span", "found-card-type", row.type)] : []),
      ...(row.rules
        ? [el("span", "found-card-rules", ...withSymbols(row.rules))]
        : []),
    ];
    // Spaces for whoever hears the row; the layout does not show them.
    node.replaceChildren(scan, ...parts.flatMap((part) => [part, " "]));
  }

  /* ---- The list ---- */

  let nextId = 0;
  // What the phone keyboard leaves of the page. With the page enlarged by two
  // fingers the list would have no room in it, and the whole page is used.
  function visibleArea() {
    const view = window.visualViewport;
    return !view || view.scale > 1.01
      ? { top: 0, bottom: innerHeight }
      : { top: view.offsetTop, bottom: view.offsetTop + view.height };
  }

  // `state` is the line of the form that tells what happened to the last card.
  function bindSearch(input, { state = null, token = false } = {}) {
    const list = el("div"),
      waiting = el("div", "", ...[0, 1, 2].map(() => el("div", "found-card", el("span", "found-card-scan")))),
      note = el("div", "found-cards-note"),
      panel = el("div", "found-cards", list, waiting, note),
      spoken = el("p", "sr-only");
    panel.popover = "manual";
    list.id = `found-cards-${++nextId}`;
    list.setAttribute("role", "listbox");
    waiting.setAttribute("aria-hidden", "true");
    spoken.setAttribute("role", "status");
    // Outside an open dialog it could not be touched.
    (input.closest("dialog") || document.body).append(panel, spoken);

    input.setAttribute("role", "combobox");
    input.setAttribute("aria-controls", list.id);
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false");

    let rows = [],
      nodes = new Map(), // key of the row -> its element
      active = null, // key too
      asked = null, // what the list answers, or is about to
      picked = null,
      timer = 0,
      request = null,
      listening = null;
    const isOpen = () => panel.matches(":popover-open");

    function showPart(part) {
      for (const one of [list, waiting, note]) one.hidden = one !== part;
      input.setAttribute("aria-expanded", String(part === list));
      if (!isOpen()) {
        list.setAttribute("aria-label", input.labels[0].textContent.trim());
        panel.showPopover();
        listen();
        makeRoom();
      }
      place();
    }
    function showRows(next, last) {
      rows = next;
      if (!rows.length) {
        nodes.clear();
        note.replaceChildren(t("workbench.noSuggestions"));
        setActive(null);
        if (last) spoken.textContent = note.textContent;
        return showPart(note);
      }
      const kept = nodes;
      nodes = new Map();
      for (const row of rows) {
        const node = kept.get(row.key) || makeRow(`${list.id}-${++nextId}`);
        fillRow(node, row, last);
        nodes.set(row.key, node);
      }
      // Rows already in their place are not touched, so nothing blinks.
      let at = list.firstChild;
      for (const node of nodes.values())
        if (node === at) at = at.nextSibling;
        else list.insertBefore(node, at);
      while (at) {
        const gone = at;
        at = at.nextSibling;
        gone.remove();
      }
      setActive(nodes.has(active) ? active : null);
      if (last)
        spoken.textContent = plural("imp.cards", rows.length, { n: rows.length });
      showPart(list);
    }
    function showError(error) {
      rows = [];
      const again = el("button", "", t("main.tryAgain"));
      again.type = "button";
      again.addEventListener("click", () => {
        input.focus({ preventScroll: true });
        search(0);
      });
      const text = friendlyError(error);
      note.replaceChildren(el("p", "", text), again);
      spoken.textContent = text;
      asked = null;
      showPart(note);
    }

    /* ---- Its place ---- */

    // Along the field; on a phone the field is narrow, and the list takes the
    // width of the form.
    function place() {
      if (!isOpen()) return;
      const field = input.getBoundingClientRect(),
        form = input.form.getBoundingClientRect(),
        area = visibleArea(),
        width =
          field.width < 340
            ? Math.min(form.right - field.left, innerWidth - field.left - 12)
            : Math.min(field.width, 560);
      panel.style.width = `${width}px`;
      const below = area.bottom - field.bottom - 2 * GAP,
        above = field.top - area.top - 2 * GAP,
        frame = panel.offsetHeight - panel.clientHeight,
        content = [...panel.children].reduce((sum, part) => sum + part.offsetHeight, 0),
        whole = Math.min(content + frame, MAX_HEIGHT),
        up = below < Math.min(whole, ROOM) && above > below,
        height = Math.max(0, Math.min(whole, up ? above : below));
      panel.style.left = `${field.left}px`;
      panel.style.top = `${up ? field.top - GAP - height : field.bottom + GAP}px`;
      panel.style.maxHeight = `${height}px`;
      // Scrolled away with its field, it comes back with it.
      const away = field.bottom < area.top || field.top > area.bottom;
      panel.style.visibility = away ? "hidden" : "";
    }
    // With the keyboard open little is left under the field: it goes to the top.
    function makeRoom() {
      const field = input.getBoundingClientRect(),
        area = visibleArea();
      if (!matchMedia("(pointer: coarse)").matches) return;
      if (area.bottom - field.bottom >= ROOM) return;
      input.labels[0].scrollIntoView({ block: "start", behavior: "instant" });
    }

    /* ---- Opening and closing ---- */

    function listen() {
      listening = new AbortController();
      const { signal } = listening,
        elsewhere = (e) => {
          if (e.target !== input && !panel.contains(e.target)) close();
        };
      // A tap, not the start of a touch: that may be the page being scrolled.
      document.addEventListener("click", elsewhere, { signal, capture: true });
      document.addEventListener("focusin", elsewhere, { signal });
      document.addEventListener(
        "scroll",
        (e) => {
          if (e.target !== panel) place();
        },
        { signal, capture: true, passive: true },
      );
      window.addEventListener("resize", place, { signal });
      for (const type of ["resize", "scroll"])
        window.visualViewport?.addEventListener(type, place, { signal });
    }
    function giveUp() {
      clearTimeout(timer);
      request?.abort();
      request = null;
      input.removeAttribute("aria-busy");
    }
    function close() {
      giveUp();
      asked = null;
      rows = [];
      nodes.clear();
      list.replaceChildren();
      setActive(null);
      spoken.textContent = "";
      listening?.abort();
      if (isOpen()) panel.hidePopover();
      input.setAttribute("aria-expanded", "false");
    }
    function search(wait = WAIT) {
      const typed = input.value.trim(),
        lang = currentLang,
        question = `${lang}|${typed}`;
      if (typed.length < 2) return close();
      if (question === asked) return;
      giveUp();
      asked = question;
      // Until the answer comes the old rows stay, so the list does not blink. A
      // list with every card that had the text can already lose some.
      const fitting = CardSuggestions.matching(rows, typed);
      if (fitting.length && rows.length < FULL) showRows(fitting, false);
      input.setAttribute("aria-busy", "true");
      const mine = (request = new AbortController());
      timer = setTimeout(async () => {
        if (!rows.length) {
          spoken.textContent = t("workbench.searchingCards");
          showPart(waiting);
        }
        const late = setTimeout(
          () => mine.abort(new DOMException("timed out", "TimeoutError")),
          PATIENCE,
        );
        let latest = null;
        try {
          await suggestCards(typed, {
            token,
            lang,
            signal: mine.signal,
            show: (next) => showRows((latest = next), false),
          });
          if (request === mine) showRows(latest, true);
        } catch (error) {
          if (request !== mine) return;
          if (latest?.length) showRows(latest, true);
          else showError(error);
        } finally {
          clearTimeout(late);
          if (request === mine) input.removeAttribute("aria-busy");
        }
      }, wait);
    }
    function choose(key) {
      const row = rows.find((one) => one.key === key);
      if (!row) return;
      picked = row;
      input.value = row.name;
      close();
      input.dispatchEvent(new CustomEvent("cardchosen", { detail: row.name }));
    }
    function setActive(key) {
      nodes.get(active)?.setAttribute("aria-selected", "false");
      active = key;
      const node = nodes.get(key);
      if (!node) return input.removeAttribute("aria-activedescendant");
      node.setAttribute("aria-selected", "true");
      input.setAttribute("aria-activedescendant", node.id);
    }

    input.addEventListener("input", () => {
      picked = null;
      if (state) state.textContent = "";
      search();
    });
    input.addEventListener("click", () => {
      if (!isOpen()) search(0);
    });
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") return close();
      if (e.key === "Tab") {
        // The way out of an error is a button in the list.
        const again = isOpen() && !note.hidden && note.querySelector("button");
        if (!again || e.shiftKey) return close();
        e.preventDefault();
        again.focus();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!isOpen()) search(0);
        if (!rows.length) return;
        e.preventDefault();
        const keys = [...nodes.keys()],
          step = e.key === "ArrowDown" ? 1 : -1,
          from = keys.indexOf(active) + (active === null && step < 0 ? 1 : 0);
        setActive(keys[(from + step + keys.length) % keys.length]);
        nodes.get(active).scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter" && active !== null && isOpen()) {
        e.preventDefault();
        choose(active);
      }
    });
    panel.addEventListener("keydown", (e) => {
      if (e.key !== "Tab" && e.key !== "Escape") return;
      // Back to the field, from where Tab goes on to what comes next.
      if (e.key === "Escape" || e.shiftKey) e.preventDefault();
      input.focus();
      if (!e.shiftKey) close();
    });
    // The cursor stays in the field, and a phone keeps its keyboard open.
    panel.addEventListener("mousedown", (e) => e.preventDefault());
    list.addEventListener("click", (e) => {
      const node = e.target.closest(".found-card");
      for (const [key, one] of nodes) if (one === node) return choose(key);
    });

    return {
      open: () => search(0),
      close,
      // The row the name in the field was picked from.
      chosen: () => (picked?.name === input.value.trim() ? picked : null),
    };
  }

  /* ---- The form of a deck made card by card ---- */

  const input = $("custom-card-search"),
    state = $("custom-search-state"),
    search = bindSearch(input, { state });
  // On a phone the quantity would bring the keyboard back over the button.
  input.addEventListener("cardchosen", () =>
    $(matchMedia("(pointer: coarse)").matches
      ? "custom-card-add"
      : "custom-card-qty"
    ).focus(),
  );
  $("imp-custom").addEventListener("click", async () => {
    try {
      await SessionUI.createCustomDeck();
      // From the import panel, the next step is the card name.
      if (!$("controls").hidden) $("close-import").click();
      input.focus();
    } catch (error) {
      state.textContent = error.message;
    }
  });
  $("custom-card-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = input.value.trim(),
      qty = Number($("custom-card-qty").value);
    if (!name || !Number.isSafeInteger(qty) || qty < 1 || qty > 10000) return;
    search.close();
    $("custom-card-add").disabled = true;
    state.textContent = t("workbench.addingCard");
    try {
      await SessionUI.run(() => addCustomCard(name, qty));
      input.value = "";
      $("custom-card-qty").value = "1";
      state.textContent = t("workbench.cardAdded", { name });
      input.focus();
    } catch (error) {
      hideStatus();
      state.textContent = friendlyError(error);
    } finally {
      $("custom-card-add").disabled = false;
    }
  });
  return { bindSearch };
})();
