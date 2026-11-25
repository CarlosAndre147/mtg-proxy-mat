window.PreconSearchUI = (() => {
  const $ = (id) => document.getElementById(id),
    input = $("precon-search"),
    state = $("precon-search-state"),
    results = $("precon-search-results"),
    chosenList = $("precon-selected");
  let source = "url",
    timer,
    sequence = 0;
  // Precons picked across searches: search one name, pick it, search the
  // next, pick that too, then import them all.
  const selected = new Map();
  function summary() {
    const items = [...selected.values()];
    if (!items.length) return "";
    return items.length === 1
      ? t("workbench.preconSelected", {
          name: items[0].name,
          count: items[0].count,
        })
      : t("workbench.preconSelectedMany", {
          n: items.length,
          count: items.reduce((n, item) => n + item.count, 0),
        });
  }
  function sync() {
    for (const button of results.querySelectorAll("button"))
      button.setAttribute(
        "aria-pressed",
        String(selected.has(button.dataset.key)),
      );
    chosenList.replaceChildren(
      ...[...selected.values()].map((item) => {
        const chip = document.createElement("li");
        const name = document.createElement("span");
        name.textContent = item.name;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "×";
        remove.setAttribute(
          "aria-label",
          t("workbench.preconUnselect", { name: item.name }),
        );
        remove.addEventListener("click", () => {
          selected.delete(item.fileName);
          sync();
        });
        chip.append(name, remove);
        return chip;
      }),
    );
    chosenList.hidden = !selected.size;
    if (source === "precon") {
      state.textContent =
        summary() || (input.value.trim().length < 2 ? t("workbench.preconSearchHelp") : "");
      window.updateImportButton?.();
    }
  }
  function toggle(item) {
    if (selected.has(item.fileName)) selected.delete(item.fileName);
    else selected.set(item.fileName, item);
    sync();
  }
  for (const button of document.querySelectorAll("[data-source]"))
    button.addEventListener("click", () => {
      source = button.dataset.source;
      for (const tab of document.querySelectorAll("[data-source]"))
        tab.setAttribute("aria-selected", String(tab === button));
      for (const [key, id] of [
        ["url", "import-url-pane"],
        ["list", "paste-fallback"],
        ["precon", "import-precon-pane"],
      ])
        $(id).hidden = key !== source;
      window.updateImportButton?.();
      if (source === "precon") {
        state.textContent = summary() || t("workbench.preconSearchHelp");
        input.focus();
      } else $(source === "list" ? "deck-text" : "deck-url").focus();
    });
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const seq = ++sequence,
      q = input.value.trim();
    results.replaceChildren();
    if (q.length < 2) {
      state.textContent = summary() || t("workbench.preconSearchHelp");
      return;
    }
    state.textContent = t("workbench.preconSearching");
    timer = setTimeout(async () => {
      try {
        const items = await SessionUI.searchPrecons(q);
        if (seq !== sequence) return;
        results.replaceChildren();
        state.textContent = items.length
          ? summary()
          : t("workbench.preconSearchEmpty");
        for (const item of items) {
          const b = document.createElement("button");
          b.type = "button";
          b.dataset.key = item.fileName;
          b.setAttribute("aria-pressed", String(selected.has(item.fileName)));
          const title = document.createElement("strong"),
            meta = document.createElement("span");
          title.textContent = item.name;
          meta.textContent = `${item.code} · ${item.type} · ${item.count} ${t("workspace.cards").toLowerCase()}`;
          b.append(title, meta);
          b.addEventListener("click", () => toggle(item));
          results.append(b);
        }
      } catch (error) {
        state.textContent = t("session.importError", { msg: error.message });
      }
    }, 180);
  });
  return {
    source: () => source,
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
