window.PreconSearchUI = (() => {
  const $ = (id) => document.getElementById(id),
    state = $("precon-search-state"),
    results = $("precon-search-results"),
    chosenList = $("precon-selected");
  let timer,
    sequence = 0,
    query = "",
    // What the search for the name in the field found, and whether the
    // answer is still on its way.
    found = [],
    pending = false;
  const told = () => document.dispatchEvent(new CustomEvent("preconresults"));
  // Precons picked across searches: search one name, pick it, search the
  // next, pick that too, then import them all.
  const selected = new Map();
  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  // The art of who leads it, the names, where it came from, how it is played and its colors.
  function faceOf({ name, by, set, code, cover, colors, count, mode }) {
    const art = el("span", null, "imp-art"),
      who = el("span", null, "imp-who"),
      from = el("span", null, "imp-came"),
      signs = el("span", null, "deck-colors");
    if (cover) {
      const image = new Image(146, 204);
      image.alt = "";
      image.decoding = "async";
      image.src = `https://cards.scryfall.io/small/front/${cover[0]}/${cover[1]}/${cover}.jpg`;
      art.append(image);
    }
    who.append(el("strong", name));
    if (by && by !== name) who.append(el("span", by));
    from.append(el("span", set || code), el("span", plural("imp.cards", count, { n: count })));
    if (colors != null)
      for (const color of (colors || "c").toUpperCase()) {
        const image = new Image(16, 16);
        image.src = CardSymbols.pictureOf(color);
        image.alt = color;
        signs.append(image);
      }
    return [art, who, from, el("span", mode, "imp-mode"), signs];
  }
  const tellMore = () =>
    results.classList.toggle("has-more", results.scrollHeight - results.scrollTop - results.clientHeight > 12);
  results.addEventListener("scroll", tellMore, { passive: true });
  addEventListener("resize", tellMore);
  function sync() {
    for (const button of results.querySelectorAll("button"))
      button.setAttribute(
        "aria-pressed",
        String(selected.has(button.dataset.key)),
      );
    chosenList.replaceChildren(
      ...[...selected.values()].map((item) => {
        const chip = el("li");
        const remove = el("button", "×");
        remove.type = "button";
        remove.setAttribute(
          "aria-label",
          t("workbench.preconUnselect", { name: item.name }),
        );
        remove.addEventListener("click", () => {
          selected.delete(item.fileName);
          sync();
        });
        chip.append(el("span", item.name), remove);
        return chip;
      }),
    );
    chosenList.hidden = !selected.size;
    document.dispatchEvent(new CustomEvent("preconselection"));
  }
  function toggle(item) {
    if (selected.has(item.fileName)) selected.delete(item.fileName);
    else selected.set(item.fileName, item);
    sync();
  }
  function search(text) {
    const next = String(text || "").trim();
    if (next === query) return;
    query = next;
    clearTimeout(timer);
    const seq = ++sequence;
    results.replaceChildren();
    state.textContent = "";
    found = [];
    pending = query.length >= 2;
    told();
    if (!pending) return;
    state.textContent = t("workbench.preconSearching");
    timer = setTimeout(async () => {
      try {
        const items = await SessionUI.searchPrecons(query);
        if (seq !== sequence) return;
        results.replaceChildren();
        state.textContent = items.length
          ? ""
          : t("workbench.preconSearchEmpty");
        found = items;
        pending = false;
        for (const item of items) {
          const b = el("button");
          b.type = "button";
          b.dataset.key = item.fileName;
          b.setAttribute("aria-pressed", String(selected.has(item.fileName)));
          b.append(...faceOf(item));
          b.addEventListener("click", () => toggle(item));
          results.append(b);
        }
        tellMore();
        told();
      } catch (error) {
        if (seq !== sequence) return;
        pending = false;
        const failed = query;
        query = ""; // the same name can be asked again
        tellWith(state, friendlyError(error), [
          ["main.tryAgain", () => search(failed)],
        ]);
        told();
      }
    }, 180);
  }
  return {
    search,
    // The precon meant by the name in the field, when only one matches it:
    // that one needs no picking before it is imported.
    only: () => (found.length === 1 ? found[0] : null),
    pending: () => pending,
    selected: () => [...selected.values()][0] || null,
    selectedList: () => [...selected.values()],
    clear() {
      selected.clear();
      sync();
    },
    keep(fileNames) {
      for (const key of [...selected.keys()])
        if (!fileNames.includes(key)) selected.delete(key);
      sync();
    },
  };
})();
