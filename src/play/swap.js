/* Between one game and the next: cards of the deck change places with the ones of the
 * sideboard. Each touch takes one copy to the other side. The deck that is kept does not
 * change, only what is dealt from it (the action "swap" of game.js). */
window.PlaySwap = (() => {
  const root = document.getElementById("play-mat"),
    { make } = PlayMenu,
    S = "cubic-bezier(0.3, 0.7, 0.2, 1)";
  const now = () => PlayUI.game;
  let panel = null,
    swaps = {},
    before = null;
  const columns = {}, // "library" and "sideboard": their list, count and tiles
    WAYS = { library: -1, sideboard: 1 };

  // The kinds of card of one side, as they would be laid on a table: by type and cost.
  function kindsOf(zone) {
    const n = new Map();
    for (const line of PlayGame.swapped(now().list, swaps))
      if (line.zone === zone && !line.companion) n.set(line.def, (n.get(line.def) || 0) + line.n);
    const order = (key) => {
      const def = now().defs[key];
      return [PlayCards.rowOf(def.faces[0].type) === 2 ? 1 : 0, def.cmc, def.name];
    };
    return [...n]
      .map(([key, many]) => ({ key, many, order: order(key) }))
      .sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1] || a.order[2].localeCompare(b.order[2]));
  }
  const total = (kinds) => kinds.reduce((n, { many }) => n + many, 0);
  const label = (zone) => (zone === "library" ? t("play.mainDeck") : PlayWords.zone("sideboard"));

  function column(zone) {
    const box = make("section", "play-swap-side"),
      list = make("div", "play-list"),
      name = make("h3", "", label(zone)),
      count = make("b");
    name.append(count);
    box.dataset.side = zone;
    list.addEventListener("click", (e) => {
      const tile = e.target.closest("[data-kind]");
      if (tile) cross(tile, zone);
    });
    box.append(name, list);
    columns[zone] = { box, list, count, tiles: new Map() };
    return box;
  }
  const near = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting || !panel) continue;
        near.unobserve(target);
        PlayImages.fill(target.firstChild, now().defs[target.dataset.kind], 0);
      }
    },
    { rootMargin: "300px" },
  );
  function tile(key) {
    const button = make("button", "play-pick");
    button.type = "button";
    button.dataset.kind = key;
    button.append(make("span", "play-face"), make("b", "play-many"));
    near.observe(button);
    return button;
  }
  function render() {
    const least = PlayFormats.FORMATS[now().options.format]?.least || 0;
    for (const [zone, { list, count, tiles }] of Object.entries(columns)) {
      const kinds = kindsOf(zone),
        n = total(kinds);
      for (const el of [count, panel.querySelector(`[data-show="${zone}"] b`)]) {
        el.textContent = n;
        el.classList.toggle("is-short", zone === "library" && n < least);
      }
      for (const key of tiles.keys()) if (!kinds.some((kind) => kind.key === key)) tiles.delete(key);
      const wanted = kinds.map(({ key, many }) => {
        if (!tiles.has(key)) tiles.set(key, tile(key));
        const el = tiles.get(key);
        el.lastChild.textContent = many > 1 ? "\u00d7" + many : "";
        el.setAttribute("aria-label", `${many} ${now().defs[key].name}`);
        return el;
      });
      if (wanted.length !== list.children.length || wanted.some((el, i) => el !== list.children[i]))
        list.replaceChildren(...(wanted.length ? wanted : [make("p", "", t("play.zoneEmpty"))]));
    }
    panel.querySelector(".play-swap-back").disabled = !Object.values(swaps).some(Boolean);
  }
  /* The cards of both sides have one size, the largest at which all of them are seen, and
   * the screen is shared by how many kinds each side has. Below the least they are read at,
   * the lists scroll. */
  const GAP = 10,
    PAD = 16, // at the sides of each list
    MOST = 290,
    // What the name of each side takes with the button beside it.
    HEADS = [400, 236];
  const rowsOf = (n, across) => Math.max(1, Math.ceil(n / across)),
    spanOf = (across, w) => across * (w + GAP) - GAP + PAD * 2;
  function share(W, H, [a, b]) {
    const least = H < 360 ? 84 : 104,
      both = b !== undefined,
      all = [];
    const add = (one, two) => {
      const across = one + two,
        rows = Math.max(rowsOf(a, one), two && rowsOf(b, two)),
        wide = (W - PAD * (two ? 4 : 2) - GAP * (across - (two ? 2 : 1))) / across,
        high = (H - GAP * (rows - 1)) / rows / PlayLayout.TALL,
        w = Math.min(MOST, wide, high);
      if (wide < least || (two && spanOf(two, wide) < HEADS[1])) return;
      // Of two that are as large, the one that leaves both sides equally full.
      all.push({ w, wide: Math.min(MOST, wide), one, two, rows, uneven: two ? Math.abs(a / one - b / two) : 0 });
    };
    for (let one = 1; one <= Math.max(a, 3); one++)
      if (!both) add(one, 0);
      else for (let two = 1; two <= Math.max(b, 3); two++) add(one, two);
    const best = (list, by) => list.reduce((x, y) => (by(y) > by(x) ? y : x));
    const whole = all.filter(({ w }) => w >= least);
    if (whole.length) {
      const { w } = best(whole, (each) => each.w);
      return best(
        whole.filter((each) => each.w > w - 0.5),
        (each) => -each.uneven,
      );
    }
    // Not all of them are seen: small enough, and the longest list as short as it can be.
    const long = best(all, ({ rows, uneven }) => -rows - uneven / 1000);
    return { ...long, w: long.wide, long: true };
  }
  let scrolls = false;
  function fit() {
    if (!panel) return;
    const lists = Object.values(columns).filter(({ box }) => box.offsetWidth),
      H = lists[0].list.clientHeight - 28,
      { w, one, two, rows, long } = share(
        panel.querySelector(".play-swap-sides").clientWidth,
        H,
        lists.map(({ tiles }) => tiles.size),
      ),
      { style } = panel;
    scrolls = !!long;
    style.setProperty("--tile", Math.floor(w * 10) / 10 + "px");
    style.setProperty("--sides", two ? `${spanOf(one, w)}fr ${spanOf(two, w)}fr` : "1fr");
    // What is left of the height goes over and under them.
    const rest = long ? 0 : (H - rows * w * PlayLayout.TALL - (rows - 1) * GAP) / 2;
    style.setProperty("--top", Math.max(0, Math.floor(rest)) + "px");
    lists.forEach(({ list }, i) => list.style.setProperty("--across", i ? two : one));
    style.setProperty("--second", (lists[1]?.box.offsetWidth || 0) + "px");
  }
  addEventListener("resize", fit);

  // One copy goes to the other side, seen on its way there.
  function cross(from, zone) {
    const { kind: key } = from.dataset,
      to = zone === "library" ? "sideboard" : "library",
      start = from.getBoundingClientRect(),
      at = [...columns[zone].list.children].indexOf(from),
      picture = from.firstChild.cloneNode(true);
    swaps = { ...swaps, [key]: (swaps[key] || 0) + WAYS[zone] };
    render();
    // They keep their size while they fit.
    const { list } = columns[to];
    if (list.offsetWidth && (scrolls || list.scrollHeight > list.clientHeight + 1)) fit();
    if (!from.isConnected) (columns[zone].list.children[at] || columns[zone].list.lastChild).focus?.();
    // On a phone the other side is behind its name.
    const there = columns[to].tiles.get(key).getBoundingClientRect(),
      end = there.width ? there : panel.querySelector(`[data-show="${to}"]`).getBoundingClientRect();
    if (PlayTable.isCalm()) return;
    picture.classList.add("play-crossing");
    picture.style.cssText = `left:${start.left}px;top:${start.top}px;width:${start.width}px`;
    root.append(picture);
    const x = end.left + end.width / 2 - start.left - start.width / 2,
      y = end.top + end.height / 2 - start.top - start.height / 2,
      k = there.width ? end.width / start.width : 0.3;
    picture.animate(
      [
        { transform: "none" },
        { opacity: 1, offset: 0.75 },
        { transform: `translate(${x}px, ${y}px) scale(${k})`, opacity: 0 },
      ],
      { duration: 260, easing: S },
    ).onfinish = () => picture.remove();
  }

  const show = (zone) => {
    panel.dataset.shows = zone;
    for (const tab of panel.querySelectorAll("[data-show]"))
      tab.setAttribute("aria-pressed", String(tab.dataset.show === zone));
    fit();
  };
  function open() {
    if (panel || now().step !== "opening") return;
    PlayMenu.close();
    swaps = { ...now().swaps };
    before = document.activeElement;
    panel = PlayMenu.ownClicks(make("section", "play-swap paper"));
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", PlayWords.zone("sideboard"));
    const head = make("header"),
      tabs = make("div", "segmented"),
      back = make("button", "play-swap-back", t("play.swapBack")),
      done = make("button", "primary", t("play.swapDone"));
    for (const zone of ["library", "sideboard"]) {
      const tab = make("button", "", label(zone));
      tab.type = "button";
      tab.dataset.show = zone;
      tab.append(make("b"));
      tab.addEventListener("click", () => show(zone));
      tabs.append(tab);
    }
    back.type = done.type = "button";
    back.addEventListener("click", () => {
      swaps = {};
      render();
      done.focus();
    });
    done.addEventListener("click", () => close());
    head.append(tabs, back, done);
    const both = make("div", "play-swap-sides");
    both.append(column("library"), column("sideboard"));
    panel.append(head, both);
    root.append(panel);
    panel.dataset.shows = "sideboard";
    render();
    show("sideboard");
    if (matchMedia("(pointer: fine)").matches) columns.sideboard.list.firstChild?.focus?.({ preventScroll: true });
    BackStep.opened(layer);
  }
  function close({ quiet = false } = {}) {
    if (!panel) return false;
    const inside = panel.contains(document.activeElement);
    panel.remove();
    panel = null;
    near.disconnect();
    if (inside && before?.isConnected) before.focus({ preventScroll: true });
    BackStep.closed(layer);
    const kept = now().swaps || {},
      other = [...Object.keys(kept), ...Object.keys(swaps)].some((key) => (kept[key] || 0) !== (swaps[key] || 0));
    if (other && !quiet) PlayUI.act({ type: "swap", swaps });
    return true;
  }
  const layer = { close: () => void close(), isOpen: () => !!panel };
  return { open, close, isOpen: () => !!panel };
})();
