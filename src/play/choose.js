/* The person points at what an ability is about: cards on the table, with the same thread that
 * attaches one card to another, or cards of a list when they are in the library, in a graveyard or
 * in the hand.
 *
 *   PlayChoose.ask({ ids, n, upTo, from, name, then, back })
 *
 * `ids` are the ones it may be, `n` how many are asked for and `upTo` that fewer will do. `from` is
 * the card that asks and `name` how it is called. `then` gets the ones that were chosen, and `back`
 * is for when the person gives up. One that leaves nothing to choose is answered at once. */
window.PlayChoose = (() => {
  const root = document.getElementById("play-mat"),
    { make, icon, ownClicks } = PlayMenu,
    now = () => PlayUI.game;
  let asked = null, // { ids, n, upTo, from, name, then, back, picked }
    panel = null;

  const zoneOf = (id) => PlayGame.whereIs(now(), id)?.zone,
    least = () => (asked.upTo ? 0 : asked.n);
  function ask(what) {
    stop();
    const { ids, upTo, then } = what,
      n = Math.min(what.n, ids.length);
    // All of them, with none to leave out.
    if (!ids.length || (!upTo && n === ids.length)) return then([...ids]);
    asked = { ...what, n, picked: [] };
    PlayMenu.close();
    if (ids.every((id) => zoneOf(id) === "battlefield")) aim();
    else list();
  }
  const count = () => (asked.n > 1 ? `${asked.picked.length}/${asked.n}` : ""),
    title = () => t("play.chooseFor", { name: asked.name }) + (count() && ` (${count()})`);
  function finish() {
    const { then, picked } = asked;
    close();
    then(picked);
  }
  function stop() {
    if (!asked) return false;
    const { back } = asked;
    close();
    back?.();
    return true;
  }
  function close() {
    asked = null;
    const old = panel;
    panel = null;
    PlayPointer.aim(null);
    if (!old) return;
    old.remove();
    root.classList.remove("has-panel");
    PlayTable.setInset(0);
    PlayTable.draw(now());
    BackStep.closed(layer);
  }
  function toggle(id) {
    if (!asked?.ids.includes(id)) return;
    const { picked, n } = asked;
    asked.picked = picked.includes(id) ? picked.filter((each) => each !== id) : [...picked, id];
    if (asked.picked.length > n) asked.picked = asked.picked.slice(1);
    // The last one that was asked for is the answer. In a list of many there is a button to say so.
    if (asked.picked.length === n && (n === 1 || !panel)) return finish();
    panel ? render() : aim();
  }

  /* ---- On the table ---- */

  function aim() {
    const enough = asked.picked.length >= least();
    PlayPointer.aim(asked.from, {
      ids: asked.ids,
      picked: asked.picked,
      note: t("play.chooseFor", { name: asked.name }),
      count: count(),
      button: t(enough ? "play.swapDone" : "dlg.cancel"),
      main: enough,
      act: () => (enough ? finish() : stop()),
      touch: toggle,
      stop,
    });
  }

  /* ---- In a list ---- */

  function list() {
    panel = ownClicks(make("section", "play-panel paper is-choosing"));
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", title());
    const head = make("header", "play-panel-head"),
      shut = make("button", "icon-button"),
      rows = make("div", "play-list"),
      foot = make("div", "play-panel-foot"),
      yes = make("button", "is-main", t("play.swapDone"));
    shut.type = yes.type = "button";
    shut.setAttribute("aria-label", t("dlg.close"));
    shut.innerHTML = icon("M6 6l12 12M18 6L6 18");
    shut.addEventListener("click", stop);
    yes.addEventListener("click", finish);
    head.append(make("h3"), shut);
    foot.append(yes);
    for (const id of inOrder(asked.ids)) rows.append(tile(id));
    panel.append(head, rows);
    if (asked.upTo || asked.n > 1) panel.append(foot);
    root.append(panel);
    root.classList.add("has-panel");
    render();
    if (PlayTable.boxes().how === "wide") {
      PlayTable.setInset(panel.getBoundingClientRect().width);
      PlayTable.draw(now());
    }
    if (matchMedia("(pointer: fine)").matches) rows.querySelector("button")?.focus();
    BackStep.opened(layer);
  }
  // The order of the library is not to be learned here.
  function inOrder(ids) {
    const nameOf = (id) => PlayGame.faceOf(now(), now().cards[id]).name;
    return [...ids].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  }
  function tile(id) {
    const button = make("button", "play-pick"),
      face = make("span", "play-face"),
      card = now().cards[id],
      def = PlayGame.defOf(now(), card);
    button.type = "button";
    button.dataset.choose = id;
    button.setAttribute("aria-label", def.faces[card.side].name);
    button.append(face);
    PlayImages.fill(face, def, card.side);
    button.addEventListener("click", () => toggle(id));
    return button;
  }
  function render() {
    panel.querySelector("h3").textContent = title();
    for (const button of panel.querySelectorAll("[data-choose]"))
      button.setAttribute("aria-pressed", String(asked.picked.includes(button.dataset.choose)));
    const yes = panel.querySelector(".play-panel-foot button");
    if (yes) yes.disabled = asked.picked.length < least();
  }
  const layer = { close: () => void stop(), isOpen: () => !!panel };
  return { ask, stop, isOn: () => !!asked };
})();
