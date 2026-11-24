window.CollectionPicker = (() => {
  const input = document.getElementById("collection-search"),
    list = document.getElementById("collection-options"),
    select = document.getElementById("preferred-set"),
    apply = document.getElementById("apply-set");
  let choices = [],
    shown = [],
    active = -1;
  const pt = () => document.documentElement.lang.startsWith("pt");
  const normalized = (s) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const close = () => {
    if (list.matches(":popover-open")) list.hidePopover();
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  };
  function choose(item) {
    select.value = item.code;
    input.value = `${item.code.toUpperCase()} · ${item.name}`;
    apply.disabled = false;
    close();
    input.focus();
  }
  function draw() {
    const selected = choices.find((c) => c.code === select.value),
      text = input.value;
    const query =
      selected && text === `${selected.code.toUpperCase()} · ${selected.name}`
        ? ""
        : normalized(text);
    shown = choices.filter((c) =>
      normalized(c.code + " " + c.name).includes(query),
    );
    active = -1;
    list.replaceChildren();
    for (const [i, c] of shown.entries()) {
      const option = document.createElement("div");
      option.id = "collection-option-" + i;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(c.code === select.value));
      option.className =
        "collection-option" +
        (c.precon ? " is-precon" : c.used ? " is-used" : "");
      const title = document.createElement("span");
      title.textContent = `${c.code.toUpperCase()} · ${c.name}`;
      const info = document.createElement("small");
      info.textContent = [
        c.precon ? (pt() ? "Referência do precon" : "Precon reference") : "",
        c.used ? (pt() ? `${c.used} na lista` : `${c.used} in deck`) : "",
        pt() ? `${c.available} compatíveis` : `${c.available} available`,
      ]
        .filter(Boolean)
        .join(" · ");
      option.append(title, info);
      option.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        choose(c);
      });
      list.append(option);
    }
    if (!shown.length) {
      const empty = document.createElement("p");
      empty.textContent = pt()
        ? "Nenhuma coleção encontrada."
        : "No matching set.";
      list.append(empty);
    }
    const r = input.getBoundingClientRect();
    list.style.width = r.width + "px";
    list.style.left = r.left + "px";
    list.style.top =
      (innerHeight - r.bottom > 260 ? r.bottom + 4 : Math.max(8, r.top - 320)) +
      "px";
    if (!list.matches(":popover-open")) list.showPopover();
    input.setAttribute("aria-expanded", "true");
  }
  input.addEventListener("focus", draw);
  input.addEventListener("click", draw);
  input.addEventListener("input", () => {
    select.value = "";
    apply.disabled = true;
    draw();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || e.key === "Tab") {
      close();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!list.matches(":popover-open")) draw();
      if (!shown.length) return;
      active =
        (active + (e.key === "ArrowDown" ? 1 : -1) + shown.length) %
        shown.length;
      for (const [i, o] of [...list.children].entries())
        o.classList.toggle("is-active", i === active);
      input.setAttribute(
        "aria-activedescendant",
        "collection-option-" + active,
      );
      list.children[active]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (shown.length && list.matches(":popover-open"))
        choose(shown[active < 0 ? 0 : active]);
    }
  });
  document.addEventListener("pointerdown", (e) => {
    if (e.target !== input && !list.contains(e.target)) close();
  });
  window.addEventListener("resize", close);
  document.addEventListener(
    "scroll",
    (e) => {
      if (!list.contains(e.target)) close();
    },
    true,
  );
  return {
    update(items) {
      choices = items;
      const selected = choices.find((c) => c.code === select.value);
      if (document.activeElement !== input)
        input.value = selected
          ? `${selected.code.toUpperCase()} · ${selected.name}`
          : "";
      input.placeholder = pt()
        ? "Buscar coleção por nome ou código"
        : "Search set name or code";
      apply.disabled = !selected;
      if (list.matches(":popover-open")) draw();
    },
  };
})();

queueMicrotask(() => SessionUI.refresh());
