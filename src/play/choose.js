/* The person points at what an ability is about: cards on the table, with the same thread that
 * attaches one card to another, or cards of a list when they are in the library, in a graveyard or
 * in the hand.
 *
 *   PlayChoose.ask({ ids, n, upTo, from, name, then, back })
 *
 * `ids` are the ones it may be, `n` how many are asked for and `upTo` that fewer will do. `from` is
 * the card that asks and `name` how it is called. `then` gets the ones that were chosen, and `back`
 * is for when the person gives up. One that leaves nothing to choose is answered at once. Among
 * them there may be players ("you", "horde", "foe:0"), which are buttons. With `away` it may also
 * be something of an opponent whose cards are not on this table: then nothing is chosen.
 *
 * More of what is asked: with `may` none of them is an answer too, `all` are the cards that are
 * looked at when only some may be taken, `order` numbers them as they are picked, `total` is what
 * they have to add up to ({ of, least }) and `single` keeps them to one owner.
 *
 * What the table cannot check of them (`kind.loose`) is told in the words of the card.
 *
 *   PlayChoose.divide({ ids, n, most, ... })   `n` points among them, each id once for each point
 *   PlayChoose.pick({ title, options, least, most, at, then, back })   some of a few words
 *   PlayChoose.number({ title, says, what, at, then, back })   how much X is, or `what` in `says` */
window.PlayChoose = (() => {
  const root = document.getElementById("play-mat"),
    { make, icon, ownClicks } = PlayMenu,
    now = () => PlayUI.game;
  let asked = null, // { ids, n, upTo, from, name, then, back, picked }
    panel = null;

  const zoneOf = (id) => PlayGame.whereIs(now(), id)?.zone,
    sum = ({ of }) => asked.picked.reduce((all, id) => all + Math.max(0, PlayAims.sizeOf(now(), id, of) || 0), 0);
  // Whether the ones that are picked are an answer already.
  function isEnough() {
    const { picked, n, upTo, may, total } = asked;
    if (may && !picked.length) return true;
    return total ? sum(total) >= total.least : upTo || picked.length === n;
  }
  function ask(what) {
    stop();
    const { ids, upTo, then, all, may, order } = what,
      n = Math.min(what.n, ids.length || 1);
    // All of them, with none to leave out.
    if (!all && (!ids.length || (!what.away && !upTo && !may && !what.total && n === ids.length && !(order && n > 1)))) return then([...ids]);
    const players = ids.filter(isPlayer),
      cards = ids.filter((id) => !isPlayer(id));
    if (!cards.length && !all)
      return pick({
        title: t("play.chooseFor", { name: what.name }),
        says: looseOf(what),
        options: [
          ...players.map((value) => ({ value, text: playerName(value) })),
          ...(what.away ? [{ value: "", text: t("play.chooseAway") }] : []),
        ],
        least: upTo || may ? 0 : n,
        most: n,
        at: PlayTable.item(what.from)?.place && PlayGhostPlace.around(PlayTable.item(what.from).place),
        then: (picked) => then(picked.filter(Boolean)),
        back: what.back,
      });
    asked = { ...what, n, picked: [], ids: cards, players };
    PlayMenu.close();
    if (!all && cards.every((id) => zoneOf(id) === "battlefield")) aim();
    else list();
  }
  const count = () =>
      asked.total ? `${sum(asked.total)}/${asked.total.least}` : (asked.n > 1 ? `${asked.picked.length}/${asked.n}` : ""),
    title = () => t("play.chooseFor", { name: asked.name }) + (count() && ` (${count()})`),
    // The words are the ones of the card, but for the two that the table writes by itself.
    OWN = { "each controlled by another player": "play.loose.apart", "you own": "play.loose.own" },
    looseOf = ({ kind, name }) =>
      (kind?.loose || kind?.kind?.loose || []).map((words) => (OWN[words] ? t(OWN[words]) : words.replaceAll("~", name))).join(", ");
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
  const isPlayer = (id) => id === "you" || id === "horde" || id.startsWith("foe:"),
    playerName = (id) =>
      id === "you" ? t("play.you") : id === "horde" ? t("horde.name") : t("race.foe", { n: Number(id.slice(4)) + 1 });
  function toggle(id) {
    if (!asked?.ids.includes(id) && !asked?.players.includes(id)) return;
    const { picked, n } = asked;
    asked.picked = picked.includes(id) ? picked.filter((each) => each !== id) : [...picked, id];
    if (asked.single) {
      const ownerOf = (each) => PlayGame.whereIs(now(), each)?.seat;
      asked.picked = asked.picked.filter((each) => ownerOf(each) === ownerOf(id));
    }
    if (asked.picked.length > n) asked.picked = asked.picked.slice(1);
    // The last one that was asked for is the answer. In a list of many there is a button to say so.
    if (!asked.total && asked.picked.length === n && (n === 1 || !panel)) return finish();
    panel ? render() : aim();
  }

  /* ---- On the table ---- */

  function aim() {
    const enough = isEnough(),
      none = asked.may && !asked.picked.length;
    PlayPointer.aim(asked.from, {
      ids: asked.ids,
      picked: asked.picked,
      note: t("play.chooseFor", { name: asked.name }),
      count: count(),
      fine: looseOf(asked),
      button: t(none ? "play.skip" : enough ? "play.swapDone" : "dlg.cancel"),
      main: enough && !none,
      act: () => (enough ? finish() : stop()),
      touch: toggle,
      stop,
      // Who is not a card, and what is not on this table.
      more: [
        ...asked.players.map((id) => ({ text: playerName(id), act: () => toggle(id) })),
        ...(asked.away && !asked.picked.length ? [{ text: t("play.chooseAway"), act: () => finish() }] : []),
      ],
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
    // What is on top is looked at as it lies there.
    for (const id of asked.all || inOrder(asked.ids)) rows.append(tile(id));
    const loose = looseOf(asked);
    panel.append(head, ...(loose ? [make("p", "play-says", loose)] : []), rows);
    if (asked.upTo || asked.may || asked.all || asked.n > 1) panel.append(foot);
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
    button.disabled = !asked.ids.includes(id);
    button.append(face);
    PlayImages.fill(face, def, card.side);
    button.addEventListener("click", () => toggle(id));
    return button;
  }
  function render() {
    panel.querySelector("h3").textContent = title();
    const { picked, order, may } = asked;
    for (const button of panel.querySelectorAll("[data-choose]")) {
      const at = picked.indexOf(button.dataset.choose);
      button.setAttribute("aria-pressed", String(at >= 0));
      if (order && at >= 0) button.dataset.order = at + 1;
      else delete button.dataset.order;
    }
    const yes = panel.querySelector(".play-panel-foot button");
    if (!yes) return;
    yes.disabled = !isEnough();
    yes.textContent = t(may && !picked.length ? "play.skip" : "play.swapDone");
  }
  /* Points among a few of them: who gets any first, and then how many each one. */
  function divide({ ids, n, most, name, at, then, back, ...more }) {
    const share = (picked) => {
      if (picked.length < 2) return then(picked.flatMap((id) => Array(n).fill(id)));
      const end = settle(then, back),
        has = picked.map((_, i) => (i ? 1 : n - picked.length + 1)),
        left = () => n - has.reduce((a, b) => a + b, 0);
      PlayMenu.open({
        name,
        kind: "arrive",
        at,
        onClose: end.onClose,
        rows: () => [
          { title: `${t("play.chooseFor", { name })} (${n - left()}/${n})` },
          ...picked.map((id, i) => ({
            steps: {
              text: isPlayer(id) ? playerName(id) : PlayWords.nameOf(now(), id),
              // Two of the same name are told apart by their pictures.
              ...(!isPlayer(id) && { art: () => PlaySuggest.artOf(now().cards[id]) }),
              value: has[i],
              change: (by) => {
                if (by < 0 ? has[i] > 1 : left() > 0) has[i] += by;
              },
            },
          })),
          { main: true, text: t("play.swapDone"), off: left() > 0, act: () => end.then(picked.flatMap((id, i) => Array(has[i]).fill(id))) },
        ],
      });
    };
    ask({ ...more, ids, n: Math.min(most ?? n, n), upTo: true, name, back, then: (picked) => (picked.length ? share(picked) : back?.()) });
  }
  /* ---- A few words, or a number ---- */

  const settle = (then, back) => {
    let is = false;
    return {
      then: (value) => ((is = true), PlayMenu.close(), then(value)),
      // It closes for whatever reason: only after what was pressed is it known that nobody chose.
      onClose: () => queueMicrotask(() => is || back?.()),
    };
  };
  function pick({ title, says, options, least = 1, most = 1, limit, at, then, back }) {
    const end = settle(then, back),
      picked = new Set(),
      // With a limit each of them takes as much of it as it is worth.
      used = () => options.reduce((sum, { value, worth = 1 }) => sum + (picked.has(value) ? worth : 0), 0),
      one = least === 1 && most === 1,
      // What can be chosen more than once is in the list as many times, and shows once with its number.
      alike = Map.groupBy(options, ({ text }) => text);
    function many(text, all) {
      const mine = all.filter(({ value }) => picked.has(value));
      return {
        steps: {
          text,
          value: mine.length,
          change(by) {
            if (by < 0 && mine.length) picked.delete(mine.at(-1).value);
            if (by > 0 && mine.length < all.length && picked.size < most && !(limit < used() + all[0].worth)) picked.add(all.find(({ value }) => !picked.has(value)).value);
          },
        },
      };
    }
    PlayMenu.open({
      name: title,
      kind: "arrive",
      at,
      onClose: end.onClose,
      rows: () => [
        { title: limit ? `${title} ${used()}/${limit}` : title },
        says && { node: make("p", "play-says", says) },
        ...[...alike.values()].flatMap((all) => (one || all.length === 1 ? all : [{ all }])).map(({ all, text, value, off, main, worth = 1 }) =>
          all
            ? many(all[0].text, all)
            : one
            ? { text, off, main, act: () => end.then([value]) }
            : { text, off: off || (!picked.has(value) && limit < used() + worth), on: picked.has(value), change: (on) => (on && picked.size < most ? picked.add(value) : picked.delete(value)) },
        ),
        !one && { main: true, text: t("play.swapDone"), off: picked.size < least, act: () => end.then([...picked]) },
      ],
    });
  }
  function number({ title, says, what, at, then, back }) {
    const end = settle(then, back),
      line = says && make("p", "play-says", says),
      from = what ? line.textContent.indexOf(what) : -1;
    // The part that is asked for stands out of the rest of what the card says.
    if (from >= 0) line.replaceChildren(says.slice(0, from), make("b", "", what), says.slice(from + what.length));
    let value = 1;
    PlayMenu.open({
      name: title,
      kind: "arrive",
      at,
      onClose: end.onClose,
      rows: () => [
        { title },
        line && { node: line },
        { steps: { text: what ? t("play.total") : "X", value, change: (by) => (value = Math.max(0, value + by)) } },
        { main: true, text: t("play.swapDone"), act: () => end.then(value) },
      ],
    });
  }
  const layer = { close: () => void stop(), isOpen: () => !!panel };
  return { ask, divide, pick, number, stop, playerName, isOn: () => !!asked };
})();
