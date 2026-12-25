window.CustomCardsUI = (() => {
  const $ = (id) => document.getElementById(id),
    cache = new Map(),
    bindings = new Set();
  let nextId = 0;
  async function namesFor(q, forToken, signal, language) {
    const key =
      (forToken ? "token:" : "card:") + language + ":" + q.toLowerCase();
    if (cache.has(key)) return cache.get(key);
    let names;
    if (forToken) names = await tokenNameSuggestions(q, { signal });
    else {
      const r = await fetch(
        `${SCRYFALL}/cards/autocomplete?q=${encodeURIComponent(q)}`,
        { signal },
      );
      if (!r.ok) throw Error("Search unavailable");
      names = (await r.json()).data || [];
      if (!names.length && q.length >= 3) {
        const fuzzy = await fetch(
          `${SCRYFALL}/cards/named?fuzzy=${encodeURIComponent(q)}`,
          { signal },
        );
        if (fuzzy.ok) names = [(await fuzzy.json()).name];
        else if (fuzzy.status !== 404) throw Error("Search unavailable");
      }
      if (!names.length && /^[a-z]{4,24}$/i.test(q)) {
        const pattern = q.toLowerCase().split("").join(".*");
        const loose = await fetch(
          `${SCRYFALL}/cards/search?q=${encodeURIComponent("name:/" + pattern + "/")}&unique=cards`,
          { signal },
        );
        if (loose.ok)
          names = ((await loose.json()).data || [])
            .map((c) => c.name)
            .slice(0, 12);
        else if (loose.status !== 404) throw Error("Search unavailable");
      }
    }
    if (language !== "en") {
      const localized = await localizedSuggestions(q, language, forToken).catch(
        () => [],
      );
      names = [...localized.map((x) => x.name), ...names];
    }
    names = [
      ...new Set(
        names.map((name) => {
          const faces = name.split(" // ");
          return faces.length === 2 && faces[0] === faces[1] ? faces[0] : name;
        }),
      ),
    ];
    signal.throwIfAborted();
    const normalized = q.toLowerCase();
    const rank = (name) =>
      name.toLowerCase() === normalized
        ? 0
        : name.toLowerCase().startsWith(normalized)
          ? 1
          : 2;
    names = names.sort((a, b) => rank(a) - rank(b)).slice(0, 12);
    if (names.length) {
      if (cache.size > 100) cache.delete(cache.keys().next().value);
      cache.set(key, names);
    }
    return names;
  }
  function bindSearch(input, { state, forToken = false, list: existing } = {}) {
    const list = existing || document.createElement("div");
    if (!existing) {
      list.className = "custom-card-options";
      list.id = "card-search-options-" + ++nextId;
      list.setAttribute("popover", "manual");
      list.setAttribute("role", "listbox");
      document.body.append(list);
    }
    input.removeAttribute("list");
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-controls", list.id);
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false");
    let timer,
      controller,
      sequence = 0,
      items = [],
      active = -1,
      lastQuery = "",
      lastLanguage = "",
      pendingKey = null;
    const status = (text) => {
      if (state) state.textContent = text;
    };
    function close() {
      if (list.matches(":popover-open")) list.hidePopover();
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
    }
    function choose(name) {
      input.value = name;
      lastQuery = name;
      lastLanguage = currentLang;
      items = [name];
      close();
      status("");
      input.dispatchEvent(new CustomEvent("cardchosen", { detail: name }));
    }
    function show(names) {
      items = names;
      active = -1;
      list.replaceChildren();
      for (const [i, name] of names.entries()) {
        const option = document.createElement("div");
        option.id = list.id + "-" + i;
        option.className = "custom-option";
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", "false");
        option.textContent = name;
        option.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          choose(name);
        });
        list.append(option);
      }
      status(names.length ? "" : t("workbench.noSuggestions"));
      if (!names.length) {
        close();
        return;
      }
      place();
      if (!list.matches(":popover-open")) list.showPopover();
      input.setAttribute("aria-expanded", "true");
    }
    function place() {
      const r = input.getBoundingClientRect(),
        height = Math.min(260, items.length * 42 + 10),
        up = innerHeight - r.bottom < height + 12 && r.top > height + 12;
      list.style.width =
        Math.min(Math.max(r.width, 280), innerWidth - 24) + "px";
      list.style.left =
        Math.max(
          12,
          Math.min(r.left, innerWidth - parseFloat(list.style.width) - 12),
        ) + "px";
      list.style.top = (up ? r.top - height - 5 : r.bottom + 5) + "px";
      list.style.maxHeight =
        (up
          ? Math.min(260, r.top - 16)
          : Math.min(260, innerHeight - r.bottom - 16)) + "px";
    }
    function search() {
      const q = input.value.trim(),
        language = currentLang,
        key = language + ":" + q;
      if (pendingKey === key) return;
      clearTimeout(timer);
      controller?.abort();
      const seq = ++sequence;
      close();
      items = [];
      lastQuery = q;
      lastLanguage = language;
      pendingKey = q.length >= 2 ? key : null;
      input.setAttribute("aria-busy", String(!!pendingKey));
      if (q.length < 2) {
        status("");
        return;
      }
      status(t("workbench.searchingCards"));
      timer = setTimeout(async () => {
        const request = new AbortController();
        controller = request;
        try {
          const names = await namesFor(q, forToken, request.signal, language);
          if (
            seq !== sequence ||
            !input.isConnected ||
            input.value.trim() !== q ||
            currentLang !== language
          )
            return;
          items = names;
          lastQuery = q;
          lastLanguage = language;
          if (document.activeElement === input) show(names);
          else status("");
        } catch (e) {
          if (e.name !== "AbortError" && seq === sequence)
            status(t("workbench.searchUnavailable"));
        } finally {
          if (seq === sequence) {
            pendingKey = null;
            input.setAttribute("aria-busy", "false");
          }
        }
      }, 300);
    }
    function reopen() {
      const q = input.value.trim();
      if (q.length < 2) return;
      if (lastQuery === q && lastLanguage === currentLang && items.length) {
        show(items);
        return;
      }
      const cached = cache.get(
        (forToken ? "token:" : "card:") + currentLang + ":" + q.toLowerCase(),
      );
      if (cached?.length) {
        lastQuery = q;
        lastLanguage = currentLang;
        show(cached);
        return;
      }
      search();
    }
    input.addEventListener("input", search);
    input.addEventListener("focus", reopen);
    input.addEventListener("click", reopen);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape" || e.key === "Tab") {
        close();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!list.matches(":popover-open")) reopen();
        if (!items.length) return;
        e.preventDefault();
        active =
          (active + (e.key === "ArrowDown" ? 1 : -1) + items.length) %
          items.length;
        [...list.children].forEach((n, i) => {
          n.classList.toggle("is-active", i === active);
          n.setAttribute("aria-selected", String(i === active));
        });
        input.setAttribute("aria-activedescendant", list.id + "-" + active);
        list.children[active]?.scrollIntoView({ block: "nearest" });
      } else if (
        e.key === "Enter" &&
        active >= 0 &&
        list.matches(":popover-open")
      ) {
        e.preventDefault();
        choose(items[active]);
      }
    });
    const outside = (e) => {
        if (e.target !== input && !list.contains(e.target)) close();
      },
      scroll = (e) => {
        if (list.contains(e.target) || !list.matches(":popover-open")) return;
        if (document.activeElement === input) place();
        else close();
      };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", close);
    const binding = {
      input,
      close,
      destroy() {
        clearTimeout(timer);
        controller?.abort();
        close();
        document.removeEventListener("pointerdown", outside);
        document.removeEventListener("scroll", scroll, true);
        window.removeEventListener("resize", close);
        if (!existing) list.remove();
        bindings.delete(binding);
      },
    };
    bindings.add(binding);
    return binding;
  }
  const input = $("custom-card-search"),
    state = $("custom-search-state"),
    search = bindSearch(input, { state, list: $("custom-card-options") });
  input.addEventListener("cardchosen", () => $("custom-card-qty").focus());
  for (const id of ["new-custom-deck", "imp-custom"])
    $(id).addEventListener("click", async () => {
      try {
        await SessionUI.createCustomDeck();
        // From the import panel, the next step is the card name.
        if (id === "imp-custom" && !$("controls").hidden)
          $("close-import").click();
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
      state.textContent = error.message;
    } finally {
      $("custom-card-add").disabled = false;
    }
  });
  return {
    bindSearch,
    close: () => {
      for (const b of bindings) b.close();
    },
    clearDetached: () => {
      for (const b of [...bindings]) if (!b.input.isConnected) b.destroy();
    },
  };
})();
