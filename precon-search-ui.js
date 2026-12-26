window.PreconSearchUI = (() => {
  const $ = (id) => document.getElementById(id),
    state = $("precon-search-state"),
    results = $("precon-search-results"),
    chosenList = $("precon-selected");
  let timer,
    sequence = 0,
    query = "";
  // Precons picked across searches: search one name, pick it, search the
  // next, pick that too, then import them all.
  const selected = new Map();
  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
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
    if (query.length < 2) return;
    state.textContent = t("workbench.preconSearching");
    timer = setTimeout(async () => {
      try {
        const items = await SessionUI.searchPrecons(query);
        if (seq !== sequence) return;
        results.replaceChildren();
        state.textContent = items.length
          ? ""
          : t("workbench.preconSearchEmpty");
        for (const item of items) {
          const b = el("button");
          b.type = "button";
          b.dataset.key = item.fileName;
          b.setAttribute("aria-pressed", String(selected.has(item.fileName)));
          const meta = el("span", null, "imp-precon-meta");
          meta.append(
            el("span", item.code),
            el("span", item.type),
            el("span", plural("imp.cards", item.count, { n: item.count })),
          );
          b.append(el("strong", item.name), meta);
          b.addEventListener("click", () => toggle(item));
          results.append(b);
        }
      } catch (error) {
        state.textContent = t("session.importError", { msg: error.message });
      }
    }, 180);
  }
  return {
    search,
    // Enter on a name that matches a single precon picks it. Enter again on
    // the one already picked is told apart, so it can import instead.
    pickOnly() {
      const buttons = results.querySelectorAll("button");
      if (buttons.length !== 1) return "";
      if (buttons[0].getAttribute("aria-pressed") === "true") return "picked";
      buttons[0].click();
      return "new";
    },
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
