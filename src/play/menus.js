/* The one menu of the game. Beside what was pressed on a large screen, a sheet from the
 * edge on a phone. Its rows are made again after each choice that keeps it open. */
window.PlayMenu = (() => {
  const root = document.getElementById("play-mat"),
    menu = document.createElement("div");
  menu.className = "workspace-menu play-menu";
  menu.popover = "manual";
  menu.tabIndex = -1;
  menu.setAttribute("role", "dialog");
  root.append(menu);
  let shown = null,
    before = null,
    changed = null; // the row whose number was just changed

  const make = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    return el;
  };
  // What opened under a finger does not take the click that ends the same touch.
  function ownClicks(el) {
    let pressed = false;
    el.addEventListener("pointerdown", () => (pressed = true), true);
    el.addEventListener(
      "click",
      (e) => !pressed && e.detail && (e.stopImmediatePropagation(), e.preventDefault()),
      true,
    );
    return el;
  }
  const icon = (path) => `<svg viewBox="0 0 24 24" class="line" aria-hidden="true"><path d="${path}" /></svg>`;

  // A number between its two buttons.
  function steps({ text, sign, value, change, less = -1, more = 1, full = false }) {
    const row = make("div", "play-steps");
    const name = make("span", sign ? "has-sign" : "", text);
    // After it, so that the names begin at the same place whether they have one or not.
    if (sign) name.append(PlaySigns.make(sign));
    row.append(name);
    for (const by of [less, more]) {
      const button = make("button", "icon-button");
      button.type = "button";
      button.innerHTML = icon(by < 0 ? "M5 12h14" : "M5 12h14M12 5v14");
      button.setAttribute("aria-label", t(by < 0 ? "play.oneLess" : "play.oneMore", { name: text }));
      button.addEventListener("click", () => {
        change(by);
        changed = text;
        render();
        changed = null;
      });
      row.append(button);
      if (by < 0) row.append(make("b", full ? "is-full" : "", value));
    }
    if (changed === text) PlayTable.beat(row.querySelector("b"));
    return row;
  }
  // Its sign goes before the words, where there is one.
  function named(text, sign) {
    const el = make("span", sign ? "has-sign" : "", text);
    if (sign) el.prepend(PlaySigns.make(sign));
    return el;
  }
  function check({ text, sign, on, change }) {
    const row = make("label", "menu-row"),
      box = make("input");
    box.type = "checkbox";
    box.checked = on;
    box.addEventListener("change", () => {
      change(box.checked);
      render();
    });
    row.append(named(text, sign), box);
    return row;
  }
  // `first` is the one the focus starts on: what asks before losing something starts on
  // keeping it. `now` is the one of them that is chosen.
  function item({ text, sign, key, act, stay, off, danger, first, now }) {
    const button = make("button", danger ? "danger-text" : "");
    button.type = "button";
    button.disabled = !!off;
    if (first) button.dataset.first = "";
    if (now) button.setAttribute("aria-current", "true");
    button.append(named(text, sign));
    if (key) button.append(make("kbd", "", key));
    button.addEventListener("click", () => {
      if (!stay) close();
      act();
      if (stay) render(true);
    });
    return button;
  }
  // One of a few, side by side. `change` takes the one that was chosen.
  function choice({ name, label, options, value, change }) {
    const box = make("div", "play-choice");
    box.setAttribute("role", "radiogroup");
    box.setAttribute("aria-label", label);
    for (const each of options) {
      const line = make("label"),
        input = make("input");
      Object.assign(input, { type: "radio", name, value: each.value, checked: each.value === value });
      input.addEventListener("change", () => change(each.value));
      line.append(input, make("span", "", each.text));
      box.append(line);
    }
    return box;
  }
  const rowOf = (row) =>
    row.node ||
    (row.title ? make("h3", "", row.title) : row.steps ? steps(row.steps) : "on" in row ? check(row) : item(row));

  // `turned` is for another page, which starts from its top.
  function render(turned = false) {
    if (!shown) return;
    const rows = shown.rows();
    if (!rows) return close();
    const buttons = () => [...menu.querySelectorAll("button, input")],
      at = buttons().indexOf(document.activeElement);
    const list = make("div", "play-menu-rows");
    // A rule starts another part. The ways to other zones go side by side.
    let part = make("div");
    list.append(part);
    for (const row of rows.filter(Boolean)) {
      if (row.rule) list.append((part = make("div")));
      else part.append(rowOf(row));
      if (row.pairs) part.classList.add("is-pairs");
    }
    for (const each of [...list.children]) if (!each.children.length) each.remove();
    menu.querySelector(".play-menu-rows")?.remove();
    menu.append(list);
    if (at >= 0) buttons()[turned ? 0 : Math.min(at, buttons().length - 1)]?.focus({ preventScroll: turned });
    if (turned) menu.scrollTop = 0;
    place();
  }
  function place() {
    const sheet = Screens.phone.matches;
    menu.classList.toggle("is-sheet", sheet);
    menu.style.cssText = "";
    if (sheet || !shown.at) return PlayNote.place();
    const { width: w, height: h } = menu.getBoundingClientRect(),
      { x, y, w: aw = 0, h: ah = 0 } = shown.at,
      { W, H } = PlayTable.boxes(),
      edge = 8;
    // To the side of what was pressed, or under it, and inside the window.
    let left = shown.under ? (aw ? x + aw - w : x) : x + aw + 6,
      top = shown.under ? y + ah + 6 : y;
    if (left + w > W - edge) left = shown.under ? W - w - edge : x - w - 6;
    if (shown.under && top + h > H - edge) top = y - h - 6;
    menu.style.left = Math.max(edge, Math.min(left, W - w - edge)) + "px";
    menu.style.top = Math.max(edge, Math.min(top, H - h - edge)) + "px";
    PlayNote.place();
  }

  /* `rows` is a function; `card` shows that card beside them; `at` is a point or a box. */
  function open({ name, rows, card = null, at = null, under = false, focus = false, kind = "", onClose }) {
    const again = !!shown;
    if (again) shown.onClose?.();
    else before = document.activeElement;
    shown = { rows, at, under, onClose };
    menu.setAttribute("aria-label", name);
    menu.dataset.kind = kind;
    menu.replaceChildren();
    menu.classList.toggle("has-card", !!card);
    if (card) {
      const face = make("div", "play-menu-card");
      PlayImages.fill(face, card.def, card.side, true);
      menu.append(face);
    }
    if (!again) menu.showPopover();
    render();
    menu.scrollTop = 0;
    if (focus)
      (
        menu.querySelector(".play-menu-rows :is([aria-current], [data-first], input[type=radio]:checked)") ||
        menu.querySelector(".play-menu-rows button:not(:disabled), input")
      )?.focus();
    BackStep.opened(layer);
  }
  function close() {
    if (!shown) return false;
    const { onClose } = shown,
      inside = menu.contains(document.activeElement);
    shown = null;
    if (menu.matches(":popover-open")) menu.hidePopover();
    menu.replaceChildren();
    if (inside && before?.isConnected) before.focus({ preventScroll: true });
    onClose?.();
    PlayNote.place();
    BackStep.closed(layer);
    return true;
  }
  const layer = { close: () => void close(), isOpen: () => !!shown };
  menu.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || e.target.matches("textarea, input:not([type=checkbox])")) return;
    e.preventDefault();
    const all = [...menu.querySelectorAll("button:not(:disabled), input")];
    all[(all.indexOf(document.activeElement) + step + all.length) % all.length]?.focus();
  });
  // The keyboard of a phone may take a part of the window, and what is written stays.
  addEventListener("resize", () => shown && (menu.querySelector("textarea:focus, input:not([type=checkbox], [type=radio]):focus") ? place() : close()));
  return { open, close, render, make, ownClicks, icon, steps, choice, isOpen: () => !!shown, el: menu };
})();

/* A strip of paper with what the person has to know. It is always possible to close it. */
window.PlayNote = (() => {
  const root = document.getElementById("play-mat"),
    { make, icon } = PlayMenu;
  let strip = null,
    timer = 0;
  addEventListener("resize", () => place());
  function close() {
    clearTimeout(timer);
    strip?.remove();
    strip = null;
  }
  function show(text, { button, act, needs = "", stay = false, kind = "" } = {}) {
    if (strip && strip.dataset.kind === kind && strip.firstChild.textContent === text && stay) return;
    close();
    strip = make("div", "play-note paper");
    strip.dataset.kind = kind;
    strip.setAttribute("role", "status");
    strip.append(make("span", "", text));
    if (button) {
      const go = make("button", "", button);
      go.type = "button";
      go.addEventListener("click", () => {
        close();
        act();
      });
      strip.append(go);
      // What waits for a server is tried again by itself while the strip is there.
      go.dataset.needs = needs;
      if (needs) Reconnect.waits(go);
    }
    const shut = make("button", "icon-button");
    shut.type = "button";
    shut.setAttribute("aria-label", t("dlg.close"));
    shut.innerHTML = icon("M6 6l12 12M18 6L6 18");
    shut.addEventListener("click", close);
    strip.append(shut);
    strip.popover = "manual";
    root.append(strip);
    place();
    if (!stay) timer = setTimeout(close, 4000);
  }
  // At the top, or beside the menu that is open: neither hides the other.
  function place() {
    if (!strip) return;
    const { el } = PlayMenu,
      open = PlayMenu.isOpen();
    strip.style.cssText = "";
    if (strip.matches(":popover-open")) strip.hidePopover();
    strip.showPopover();
    if (!open) return;
    const { offsetWidth: w, offsetHeight: h } = strip,
      at = strip.getBoundingClientRect(),
      { offsetLeft: left, offsetTop: top, offsetWidth, offsetHeight } = el,
      menu = { left, top, right: left + offsetWidth, bottom: top + offsetHeight },
      GAP = 12;
    if (at.left > menu.right + GAP || at.right < menu.left - GAP || at.bottom < menu.top - GAP || at.top > menu.bottom)
      return;
    const right = innerWidth - menu.right - GAP * 2,
      beside = Math.max(right, menu.left - GAP * 2);
    strip.style.translate = "none";
    if (beside >= Math.min(w, 230)) {
      const wide = Math.min(w, beside);
      strip.style.width = wide + "px";
      strip.style.left = (beside === right ? menu.right + GAP : menu.left - GAP - wide) + "px";
    } else {
      strip.style.left = Math.max(12, (innerWidth - w) / 2) + "px";
      strip.style.top =
        (innerHeight - menu.bottom > h + GAP * 2 ? menu.bottom + GAP : Math.max(6, menu.top - h - GAP)) + "px";
    }
  }
  return { show, close, place, kind: () => strip?.dataset.kind };
})();
