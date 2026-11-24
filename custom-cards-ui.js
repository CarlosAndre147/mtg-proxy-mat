window.CustomCardsUI = (() => {
  const $ = (id) => document.getElementById(id),
    input = $("custom-card-search"),
    list = $("custom-card-options"),
    state = $("custom-search-state");
  let timer,
    controller,
    sequence = 0,
    items = [],
    active = -1;
  const cache = new Map();
  function close() {
    if (list.matches(":popover-open")) list.hidePopover();
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }
  function choose(name) {
    input.value = name;
    close();
    $("custom-card-qty").focus();
  }
  function show(names) {
    items = names;
    active = -1;
    list.replaceChildren();
    for (const [i, name] of names.entries()) {
      const option = document.createElement("div");
      option.id = "custom-option-" + i;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", "false");
      option.className = "custom-option";
      option.textContent = name;
      option.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        choose(name);
      });
      list.append(option);
    }
    state.textContent = t(
      names.length ? "workbench.suggestionsFound" : "workbench.noSuggestions",
      { n: names.length },
    );
    if (!names.length) {
      close();
      return;
    }
    const r = input.getBoundingClientRect();
    list.style.width = r.width + "px";
    list.style.left = r.left + "px";
    list.style.top = r.bottom + 5 + "px";
    list.style.maxHeight =
      Math.max(120, Math.min(260, innerHeight - r.bottom - 18)) + "px";
    if (!list.matches(":popover-open")) list.showPopover();
    input.setAttribute("aria-expanded", "true");
  }
  input.addEventListener("input", () => {
    clearTimeout(timer);
    controller?.abort();
    const seq = ++sequence,
      q = input.value.trim();
    close();
    if (q.length < 2) {
      state.textContent = t("workbench.customSearchHelp");
      return;
    }
    state.textContent = t("workbench.searchingCards");
    timer = setTimeout(async () => {
      controller = new AbortController();
      try {
        let names = cache.get(q.toLowerCase());
        if (!names) {
          const response = await fetch(
            "https://api.scryfall.com/cards/autocomplete?q=" +
              encodeURIComponent(q),
            { signal: controller.signal },
          );
          if (!response.ok) throw Error("Search unavailable");
          names = (await response.json()).data || [];
          cache.set(q.toLowerCase(), names);
        }
        if (seq === sequence && document.activeElement === input)
          show(names.slice(0, 12));
      } catch (error) {
        if (error.name !== "AbortError" && seq === sequence) {
          close();
          state.textContent = t("workbench.searchUnavailable");
        }
      }
    }, 300);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || e.key === "Tab") {
      close();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!list.matches(":popover-open") || !items.length) return;
      e.preventDefault();
      active =
        (active + (e.key === "ArrowDown" ? 1 : -1) + items.length) %
        items.length;
      [...list.children].forEach((node, i) => {
        node.classList.toggle("is-active", i === active);
        node.setAttribute("aria-selected", String(i === active));
      });
      input.setAttribute("aria-activedescendant", "custom-option-" + active);
      list.children[active].scrollIntoView({ block: "nearest" });
    } else if (
      e.key === "Enter" &&
      active >= 0 &&
      list.matches(":popover-open")
    ) {
      e.preventDefault();
      choose(items[active]);
    }
  });
  document.addEventListener("pointerdown", (e) => {
    if (e.target !== input && !list.contains(e.target)) close();
  });
  document.addEventListener(
    "scroll",
    (e) => {
      if (!list.contains(e.target)) close();
    },
    true,
  );
  window.addEventListener("resize", close);
  $("new-custom-deck").addEventListener("click", async () => {
    try {
      await SessionUI.createCustomDeck();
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
    close();
    clearTimeout(timer);
    controller?.abort();
    $("custom-card-add").disabled = true;
    state.textContent = t("workbench.addingCard");
    try {
      await SessionUI.run(() => addCustomCard(name, qty));
      input.value = "";
      $("custom-card-qty").value = "1";
      state.textContent = t("workbench.cardAdded", { name });
      input.focus();
    } catch (error) {
      state.textContent = t("session.importError", { msg: error.message });
    } finally {
      $("custom-card-add").disabled = false;
    }
  });
  return { close };
})();
