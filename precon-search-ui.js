window.PreconSearchUI = (() => {
  const $ = (id) => document.getElementById(id),
    input = $("precon-search"),
    state = $("precon-search-state"),
    results = $("precon-search-results");
  let source = "url",
    selected = null,
    timer,
    sequence = 0;
  function choose(item) {
    selected = item;
    for (const button of results.querySelectorAll("button"))
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.key === item.fileName),
      );
    state.textContent = t("workbench.preconSelected", {
      name: item.name,
      count: item.count,
    });
    $("load-btn").disabled = false;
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
      $("load-btn").disabled = source === "precon" && !selected;
      if (source === "precon") {
        state.textContent = selected
          ? t("workbench.preconSelected", {
              name: selected.name,
              count: selected.count,
            })
          : t("workbench.preconSearchHelp");
        input.focus();
      } else $(source === "list" ? "deck-text" : "deck-url").focus();
    });
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const seq = ++sequence,
      q = input.value.trim();
    selected = null;
    results.replaceChildren();
    $("load-btn").disabled = true;
    if (q.length < 2) {
      state.textContent = t("workbench.preconSearchHelp");
      return;
    }
    state.textContent = t("workbench.preconSearching");
    timer = setTimeout(async () => {
      try {
        const items = await SessionUI.searchPrecons(q);
        if (seq !== sequence) return;
        results.replaceChildren();
        state.textContent = items.length
          ? ""
          : t("workbench.preconSearchEmpty");
        for (const item of items) {
          const b = document.createElement("button");
          b.type = "button";
          b.dataset.key = item.fileName;
          b.setAttribute("aria-pressed", "false");
          const title = document.createElement("strong"),
            meta = document.createElement("span");
          title.textContent = item.name;
          meta.textContent = `${item.code} · ${item.type} · ${item.count} ${t("workspace.cards").toLowerCase()}`;
          b.append(title, meta);
          b.addEventListener("click", () => choose(item));
          results.append(b);
        }
      } catch (error) {
        state.textContent = t("session.importError", { msg: error.message });
      }
    }, 180);
  });
  return { source: () => source, selected: () => selected };
})();
