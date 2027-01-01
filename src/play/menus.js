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

  // Where a card may go, and the other page of a menu. Drawn on the 24 by 24 of the other icons.
  const ICONS = {
    battlefield: "M4 4.5h6.5v10H4zM13.5 4.5H20v10h-6.5zM3 19.5h18",
    hand: "M8.5 4.5h7v12h-7zM8.5 6.2 3.8 7.9l3.9 10.7 4.3-1.6M15.5 6.2l4.7 1.7-3.9 10.7-4.3-1.6",
    graveyard: "M6.5 19.5v-9a5.5 5.5 0 0 1 11 0v9M4 19.5h16M12 8.5v6.5M9.5 11h5",
    exile: "M12 4a8 8 0 1 0 0 16 8 8 0 1 0 0-16M6.35 6.35l11.3 11.3",
    top: "M12 3.5v8M8.5 8l3.5 3.5L15.5 8M4.5 15.5h15M4.5 19.5h15",
    bottom: "M12 20.5v-8M8.5 16l3.5-3.5 3.5 3.5M4.5 8.5h15M4.5 4.5h15",
    nth: "M4.5 4.5h15M4.5 19.5h15M20 12H8.5M12 8.5 8.5 12l3.5 3.5",
    shuffle: "M3.5 7H7l9 10h4.5M3.5 17H7L16 7h4.5M18 4.5 20.5 7 18 9.5M18 14.5l2.5 2.5-2.5 2.5",
    command: "M4 18.5V7.5l4 4 4-6 4 6 4-4v11z",
    on: "M9.5 6l6 6-6 6",
    back: "M14.5 6l-6 6 6 6",
  };
  const drawn = (name) => {
    const el = make("i", "play-menu-icon");
    el.ariaHidden = "true";
    el.innerHTML = icon(ICONS[name]);
    return el;
  };

  // A number between its two buttons.
  function steps({ text, sign, art, pip, key, value, change, less = -1, more = 1, full = false }) {
    const row = make("div", "play-steps");
    const name = named(text);
    if (sign) name.className = "has-sign";
    // After it, so that the names begin at the same place whether they have one or not.
    if (sign) name.append(PlaySigns.make(sign));
    if (art) (name.prepend(art()), name.classList.add("has-art"));
    if (pip) (name.prepend(PlayWords.pip(pip)), name.classList.add("has-sign"));
    if (key) name.append(make("kbd", "", key));
    const tally = make("span", "play-tally");
    row.append(name, tally);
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
      tally.append(button);
      if (by < 0) tally.append(make("b", full ? "is-full" : "", value));
    }
    if (changed === text) PlayTable.beat(row.querySelector("b"));
    return row;
  }
  // Its sign goes before the words, where there is one.
  function named(text, sign) {
    const el = make("span", sign ? "has-sign" : "");
    // The words of a card have its signs of mana.
    el.append(...(/\{/.test(text) ? PlayWords.withPips(text) : [text]));
    if (sign) el.prepend(PlaySigns.make(sign));
    return el;
  }
  function check({ text, sign, on, off, change }) {
    const row = make("label", "menu-row"),
      box = make("input");
    box.type = "checkbox";
    box.checked = on;
    box.disabled = !!off;
    box.addEventListener("change", () => {
      change(box.checked);
      render();
    });
    row.append(named(text, sign), box);
    return row;
  }
  // `to` is the zone it sends the card to, `main` the one thing most of them are opened for,
  // and `page` says that it leads to another page of the menu, or back from it. `first` is the
  // one the focus starts on: what asks before losing something starts on keeping it. `now` is
  // the one of them that is chosen, and `about` is told under its name.
  function item({ text, sign, key, act, stay, same, off, danger, to, main, page, first, now, about }) {
    const button = make("button", danger ? "danger-text" : main ? "is-main" : "");
    button.type = "button";
    button.disabled = !!off;
    if (first) button.dataset.first = "";
    if (now) button.setAttribute("aria-current", "true");
    const name = named(text, sign);
    if (about) name.append(make("small", "", about));
    button.append(name);
    if (to || page === "back") button.prepend(drawn(to || page));
    if (key) button.append(make("kbd", "", key));
    if (page === "on") button.append(drawn(page));
    button.addEventListener("click", () => {
      if (!stay) close();
      act();
      // Choosing one of a list is not going to another page.
      if (stay) render(now == null && !same);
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
    if (Screens.phone.matches) spread(list);
    else if (menu.classList.contains("has-card")) lay(list);
    menu.querySelector(".play-menu-rows")?.remove();
    menu.append(list);
    list.append(rest);
    // Another page starts on a button: a field would bring the keyboard up over it.
    const next = turned ? buttons().find((el) => el.localName === "button") : buttons()[Math.min(at, buttons().length - 1)];
    if (at >= 0) next?.focus({ preventScroll: turned });
    if (turned) menu.scrollTop = 0;
    place();
    tellRest();
  }
  /* On a phone the rows are keys, two or three in a line. Four go beside the card, and none is
   * left alone in half of a line. */
  const BESIDE = 4;
  function spread(list) {
    const keysOf = (part) => [...part.children].filter((el) => el.localName === "button"),
      [first, second] = list.children,
      card = menu.classList.contains("has-card");
    // With few things to do to it, where it can go comes beside it too.
    if (card && keysOf(first).length < BESIDE && !first.matches(".is-pairs") && second?.matches(".is-pairs")) {
      second.querySelector("h3")?.classList.add("sr-only");
      first.append(...second.children);
      second.remove();
    }
    // The way back does not take the whole height of the card: what follows it comes up too.
    else if (card && !isLow() && first.children.length < 3 && second) {
      first.append(...second.children);
      second.remove();
    }
    if (card) first.classList.remove("is-pairs");
    for (const part of list.children) {
      let keys = keysOf(part);
      if (part.matches(".is-pairs")) {
        const over = { 0: 0, 1: 4, 2: 2 }[keys.length % 3];
        for (const key of keys.slice(keys.length - over)) key.classList.add("is-wider");
        continue;
      }
      if (card && part === first) {
        part.classList.add("is-first");
        // The words of an ability take the height of two.
        let tall = 0;
        const near = [...part.children].filter((el) => el.matches("button, .menu-row, .play-steps, .play-until")).filter((el) => tall < BESIDE && (tall += isPress(el) ? 2 : 1));
        for (const el of near) el.classList.add("is-near");
        part.style.setProperty("--beside", Math.max(1, near.length));
        if (!isLow()) keys = keys.filter((key) => !near.includes(key));
      }
      pairUp(part, keys);
    }
  }
  const isPress = (el) => !!el?.matches(".play-press");
  // Two in a line of the same kind, and one that would be left alone takes all of it.
  function pairUp(part, keys) {
    let run = [];
    const end = () => {
      if (run.length % 2) run.at(-1).classList.add("is-whole");
      run = [];
    };
    for (const el of part.children) {
      if (!keys.includes(el) || (run.length && isPress(run[0]) !== isPress(el))) end();
      if (keys.includes(el)) run.push(el);
    }
    end();
  }
  /* On a large screen they are keys too: what is done to the card and where it can go beside its
   * picture, and what it carries under it: its counters, and the page of the abilities given. */
  function lay(list) {
    const parts = [...list.children],
      ways = parts.findIndex((part) => part.matches(".is-pairs")),
      [carried, size] = ways < 0 ? [] : parts.slice(ways + 1);
    if (size?.lastChild.localName === "button") carried.append(size.lastChild);
    for (const part of parts) {
      part.classList.add(part === carried ? "is-carried" : "is-beside");
      const rows = [...part.children].filter((el) => el.matches(".menu-row"));
      // A long list of things to tick.
      if (rows.length > 4) part.classList.add("is-long");
      pairUp(part, [...part.children].filter((el) => el.localName === "button"));
    }
    list.style.setProperty("--beside", parts.length - !!carried);
  }
  // Lying down, the sheet comes from the side with the card in a column of its own.
  const isLow = () => matchMedia("(max-height: 500px)").matches;
  // Over the last row in sight while there are others under it. It takes them up when pressed.
  const rest = make("div", "play-menu-rest");
  rest.ariaHidden = "true";
  rest.innerHTML = `<span>${icon("M6 9l6 6 6-6")}</span>`;
  // The rows scroll by themselves, or the whole sheet does when it has a card.
  const scroller = () => {
    const rows = menu.querySelector(".play-menu-rows");
    return rows && getComputedStyle(rows).overflowY === "visible" ? menu : rows;
  };
  function tellRest() {
    const el = scroller();
    if (el) rest.classList.toggle("is-there", el.scrollHeight - el.scrollTop - el.clientHeight > 12);
  }
  rest.firstChild.addEventListener("click", () => {
    const el = scroller();
    el.scrollBy({ top: el.clientHeight * 0.7, behavior: PlayTable.isCalm() ? "auto" : "smooth" });
  });
  menu.addEventListener("scroll", tellRest, { capture: true, passive: true });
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
  // One that grows while it is open, with what was found in a search, goes up only as much as
  // it has to.
  new ResizeObserver(() => {
    if (!shown || menu.matches(".is-sheet") || !menu.style.top) return;
    const most = Math.max(8, PlayTable.boxes().H - menu.offsetHeight - 8);
    if (parseFloat(menu.style.top) > most) menu.style.top = most + "px";
  }).observe(menu);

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
      // It stands for all the chosen ones.
      if (card.many) face.append(make("b", "play-menu-many", card.many));
      menu.append(face);
    }
    if (!again) menu.showPopover();
    render();
    menu.scrollTop = 0;
    tellRest();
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

/* A strip of paper with what the person has to know. It is always possible to close it: with its
 * cross, that also does `shut` when there is one, or with its only button when `shut` is false. */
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
  function show(text, { button, act, needs = "", stay = false, kind = "", count = "", more = [], main = false, fine = "", shut: onShut } = {}) {
    if (strip && strip.dataset.kind === kind && strip.firstChild.textContent === text + fine && !count && stay) return;
    close();
    strip = make("div", "play-note paper");
    strip.dataset.kind = kind;
    strip.classList.toggle("has-more", more.length > 0);
    strip.setAttribute("role", "status");
    strip.append(make("span", "", text));
    if (fine) strip.firstChild.append(make("small", "", fine));
    if (count) strip.append(make("b", "", count));
    for (const { text, act } of more) {
      const one = make("button", "", text);
      one.type = "button";
      one.addEventListener("click", act);
      strip.append(one);
    }
    if (button) {
      const go = make("button", main ? "is-main" : "", button);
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
    if (onShut !== false) {
      const shut = make("button", "icon-button");
      shut.type = "button";
      shut.setAttribute("aria-label", t(onShut ? "dlg.cancel" : "dlg.close"));
      shut.innerHTML = icon("M6 6l12 12M18 6L6 18");
      shut.addEventListener("click", () => {
        close();
        onShut?.();
      });
      strip.append(shut);
    }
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
