/* What is inside a zone: the library being searched, the graveyard, the exile, or the
 * first cards of the library being looked at. On a large screen the battlefield gives
 * it room at the right; on a phone it is a sheet over the table. */
window.PlayPiles = (() => {
  const root = document.getElementById("play-mat"),
    { make, icon } = PlayMenu;
  const now = () => PlayUI.game,
    seat = () => now().seats[0];
  let panel = null,
    zone = null,
    seen = null, // the cards that are being looked at, when they are not the whole zone
    sought = null, // the one of them that was being looked for, shown first
    query = "",
    mix = true,
    before = null;
  const plain = (text) =>
    text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

  function idsNow() {
    const all = seat().zones[zone];
    // Those sent to the bottom are no longer among the first.
    if (seen)
      return all
        .slice(0, seen.length)
        .filter((id) => seen.includes(id))
        .sort((a, b) => (b === sought) - (a === sought));
    // The ones that may be played from there come first.
    if (zone !== "library") return [...all].reverse().sort((a, b) => !!now().cards[b].plays - !!now().cards[a].plays);
    // Its order is not to be learned by searching: by type, then by name.
    const sort = (id) => {
      const face = PlayGame.faceOf(now(), now().cards[id]);
      return `${PlayCards.rowOf(face.type) + (PlayCards.isSpell(face.type) ? 0.5 : 0)} ${face.name}`;
    };
    return [...all]
      .map((id) => [sort(id), id])
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([, id]) => id);
  }
  function fits(id) {
    if (!query) return true;
    const def = PlayGame.defOf(now(), now().cards[id]);
    return query
      .split(/\s+/)
      .every((word) =>
        plain([def.name, def.plain, ...def.faces.map((face) => `${face.name} ${face.type}`)].join(" ")).includes(word),
      );
  }

  function open(which, { ids = null, first = null } = {}) {
    if (panel) close({ quiet: true });
    PlayLog.close({ quiet: true });
    zone = which;
    seen = ids;
    sought = first;
    query = "";
    mix = true;
    before = document.activeElement;
    PlayMenu.close();
    PlayTable.unfold(false);
    panel = PlayMenu.ownClicks(make("section", `play-panel paper${seen ? " is-look" : ""}`));
    panel.setAttribute("role", "dialog");
    const title = seen ? t("play.topCards") : PlayWords.zone(zone);
    panel.setAttribute("aria-label", title);
    const head = make("header", "play-panel-head"),
      shut = make("button", "icon-button");
    shut.type = "button";
    shut.setAttribute("aria-label", t("dlg.close"));
    shut.innerHTML = icon("M6 6l12 12M18 6L6 18");
    shut.addEventListener("click", () => close());
    head.append(make("h3", "", title), make("b", "play-panel-count"), shut);
    panel.append(head);
    if (!seen) {
      const filter = make("input");
      filter.type = "search";
      filter.autocomplete = "off";
      filter.placeholder = filter.ariaLabel = t("play.filter");
      filter.addEventListener("input", () => {
        query = plain(filter.value.trim());
        render();
      });
      panel.append(filter);
    }
    panel.append(make("div", "play-list"));
    if (zone === "library" && !seen) {
      const row = make("label", "play-panel-foot"),
        box = make("input");
      box.type = "checkbox";
      box.checked = true;
      box.addEventListener("change", () => (mix = box.checked));
      row.append(box, make("span", "", t("play.mixAfter")));
      panel.append(row);
    }
    if (seen) {
      const row = make("div", "play-panel-foot is-rest");
      for (const [text, to] of [
        [t("play.restBottom"), "bottom"],
        [t("play.restGraveyard"), "graveyard"],
      ]) {
        const button = make("button", "keycap", text);
        button.type = "button";
        // What is left of them, in an order nobody knows.
        button.addEventListener("click", () => PlayUI.act({ type: "arrange", [to]: idsNow(), mixed: true }));
        row.append(button);
      }
      panel.append(row);
    }
    root.append(panel);
    root.classList.add("has-panel");
    render();
    if (PlayTable.boxes().how === "wide") {
      const mine = panel;
      requestAnimationFrame(() => {
        if (panel !== mine) return;
        PlayTable.setInset(panel.getBoundingClientRect().width);
        PlayTable.draw(now());
      });
    }
    // A keyboard on a phone would cover what was just opened.
    if (matchMedia("(pointer: fine)").matches) panel.querySelector("input[type=search]")?.focus();
    BackStep.opened(layer);
  }
  const look = (n, first) => open("library", { ids: seat().zones.library.slice(0, n), first });

  const tiles = new Map();
  function tile(id) {
    const button = make("button", "play-pick"),
      face = make("span", "play-face"),
      card = now().cards[id],
      def = PlayGame.defOf(now(), card);
    button.type = "button";
    button.dataset.pick = id;
    button.append(face);
    button.setAttribute("aria-label", card.down ? t("play.faceDown") : def.faces[card.side].name);
    if (card.down) face.classList.add("is-back");
    // Far down the list the pictures wait to be near.
    else near.observe(button);
    const allowed = PlayWords.plays(now(), id);
    if (!seen && !allowed.length) return button;
    const both = make("div", "play-looked"),
      send = (text, act) => {
        const el = make("button", "keycap", text);
        el.type = "button";
        el.addEventListener("click", act);
        return el;
      };
    if (!seen) {
      const text = t(PlayCards.isSpell(def.faces[card.side].type) ? "play.cast" : "play.play"),
        play = send(text, () => {
          // On a phone the list would cover where it goes.
          if (PlayTable.boxes().how !== "wide") close({ quiet: true });
          PlayMoves.play(id);
        });
      play.setAttribute("aria-label", `${text} ${def.faces[card.side].name}`);
      both.append(button, play, make("small", "play-until", allowed));
      return both;
    }
    // The cards from the top usually go to one of two places.
    both.append(
      button,
      send(t("play.bottom"), () => PlayMoves.send(id, "library", "bottom")),
      send(PlayWords.zone("graveyard"), () => PlayMoves.send(id, "graveyard")),
    );
    return both;
  }
  const near = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        near.unobserve(target);
        const card = now().cards[target.dataset.pick];
        if (card) PlayImages.fill(target.firstChild, PlayGame.defOf(now(), card), card.side);
      }
    },
    { rootMargin: "300px" },
  );
  function render() {
    if (!panel) return;
    const ids = idsNow(),
      shown = ids.filter(fits),
      list = panel.querySelector(".play-list");
    if (seen && !ids.length) return close();
    panel.querySelector(".play-panel-count").textContent = shown.length;
    const held = document.activeElement?.dataset?.pick,
      at = held ? [...list.children].findIndex((el) => el.contains(document.activeElement)) : -1;
    for (const id of tiles.keys()) if (!ids.includes(id)) tiles.delete(id);
    const wanted = shown.map((id) => {
      // Until when it may be played changes while the list is open.
      const until = PlayWords.plays(now(), id);
      if (!tiles.has(id) || (tiles.get(id).dataset.until || "") !== until) {
        tiles.set(id, tile(id));
        if (until) tiles.get(id).dataset.until = until;
      }
      return tiles.get(id);
    });
    if (wanted.length !== list.children.length || wanted.some((el, i) => el !== list.children[i]))
      list.replaceChildren(...wanted);
    if (!wanted.length) list.append(make("p", "", query ? t("play.nothingFound") : t("play.zoneEmpty")));
    if (at >= 0 && !document.activeElement?.dataset?.pick)
      (list.children[Math.min(at, list.children.length - 1)] || panel).focus?.();
  }
  function close({ quiet = false } = {}) {
    if (!panel) return false;
    const shuffles = zone === "library" && !seen && mix,
      inside = panel.contains(document.activeElement);
    panel.remove();
    panel = null;
    tiles.clear();
    near.disconnect();
    root.classList.remove("has-panel");
    PlayMenu.close();
    PlayTable.setInset(0);
    if (inside && before?.isConnected) before.focus({ preventScroll: true });
    BackStep.closed(layer);
    if (quiet) return true;
    if (shuffles) PlayMoves.shuffle();
    else PlayTable.draw(now());
    // What waited for the cards to be looked at.
    PlaySuggest.render();
    return true;
  }
  const layer = { close: () => void close(), isOpen: () => !!panel };
  root.addEventListener("click", (e) => {
    const pick = e.target.closest("[data-pick]");
    if (!pick || PlayPointer.justDragged()) return;
    const { left: x, top: y, width: w, height: h } = pick.getBoundingClientRect();
    PlayCardMenu.open(pick.dataset.pick, { x, y, w, h }, e.detail === 0);
  });
  // Where a card is seen in the list, so that it leaves from there.
  function placeOf(id) {
    const el = tiles.get(id)?.isConnected && tiles.get(id).getBoundingClientRect();
    return el && el.width ? { x: el.left + el.width / 2, y: el.top + el.height / 2, w: el.width, r: 0, z: 6500 } : null;
  }
  return {
    open,
    look,
    close,
    render,
    placeOf,
    isOpen: () => !!panel,
    isLooking: () => !!(panel && seen),
    has: (x, y) => {
      if (!panel) return false;
      const { left, right, top, bottom } = panel.getBoundingClientRect();
      return x >= left && x <= right && y >= top && y <= bottom;
    },
  };
})();
