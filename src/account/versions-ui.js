/* The two versions of a deck side by side, only with the cards they disagree about, for
 * one of them to stay. Closing it decides nothing: the button in the account menu stays
 * for as long as there is something to choose. */
window.VersionsUI = (() => {
  "use strict";
  const versions = DeckVersions.createVersions({
      storage: ProxyStorage,
      newId: () => crypto.randomUUID(),
    }),
    dialog = $("versions-dialog"),
    body = $("versions-cards"),
    button = $("account-versions");
  let waiting = [],
    shown = null,
    isChoosing = false,
    onChange = () => {};
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const languageOf = (card) =>
    new Intl.DisplayNames(uiLangEntry(uiLang).tag, { type: "language" }).of(card.lang || "en");
  const sectionOf = (card) => card.section || "mainboard";
  const printOf = ({ prints, printIndex = 0, print }) => prints?.[printIndex] || print || {};
  const editionOf = (card) => {
    const { set, collector_number, cn = collector_number } = printOf(card);
    return HistoryUI.edition({ set, cn });
  };

  // Two pictures of the person for the same card are only told apart by being seen. One
  // that is in another browser leaves the printed card there.
  async function paintOwn(place, card) {
    const side = Math.max(0, card.customArt.findIndex(Boolean)),
      url = (await applyCustomArt({ ...card }, card.faces))[side],
      img = place.querySelector("img");
    if (img && url?.startsWith("data:")) showImageSource(img, url);
  }

  // How one side has the card. What is equal on the other is not said, except how many
  // and which edition, without which the rest means nothing.
  function sideOf(cards, others) {
    const side = el("div", "version-side");
    if (!cards.length) {
      side.append(el("p", "version-none", t("versions.none")));
      return side;
    }
    const same = (read) =>
      others.length && JSON.stringify(cards.map(read)) === JSON.stringify(others.map(read));
    for (const card of cards) {
      const copy = el("div", "version-copy"),
        words = el("div", "version-words");
      words.append(
        el("b", "", plural("main.cards", card.qty, { n: card.qty })),
        el("span", "", editionOf(card)),
      );
      const note = (text) => words.append(el("span", "", text)),
        section = sectionOf(card);
      if (!same(sectionOf) && [...cards, ...others].some((c) => sectionOf(c) !== section))
        note(t("main.section." + (section === "mainboard" ? "main" : section)));
      if (!same((c) => c.lang || "en") && (card.lang || "en") !== "en") note(languageOf(card));
      if (!same((c) => !!c.printExcluded) && card.printExcluded) note(t("main.offPdf"));
      if (!same((c) => c.overlayTexts || 0) && card.overlayTexts) note(t("main.mark.translated"));
      if (!same((c) => !!c.forceEnglish) && card.forceEnglish) note(t("main.mark.english"));
      if (!same((c) => c.customArt || 0) && card.customArt) note(t("main.mark.art"));
      const face = HistoryUI.picture(printOf(card), "small");
      if (card.customArt)
        paintOwn(face, card).catch((error) => console.warn(`No picture on ${card.name}:`, error));
      copy.append(face, words);
      side.append(copy);
    }
    return side;
  }
  function draw() {
    if (!shown) return;
    $("versions-title").textContent = t("versions.title", { name: shown.theirs.title });
    for (const [side, row] of [["mine", shown.mine], ["theirs", shown.theirs]]) {
      const name = $("versions-name-" + side);
      name.hidden = !shown.isRenamed;
      name.textContent = row.title;
    }
    body.replaceChildren(
      ...shown.cards.map(({ name, mine, theirs }) => {
        const row = el("section", "version-card");
        row.append(el("h4", "", name), sideOf(mine, theirs), sideOf(theirs, mine));
        return row;
      }),
    );
  }
  function label() {
    const [first, ...more] = waiting;
    button.hidden = !first;
    if (first)
      button.textContent = more.length
        ? t("account.versionsMany", { n: waiting.length })
        : t("account.versions", { name: first.theirs.title });
  }
  async function refresh() {
    waiting = await versions.list();
    label();
    onChange(false);
  }
  // The next one to choose, or the end of them.
  async function next() {
    await refresh();
    shown = waiting[0] || null;
    if (!shown) return dialog.close();
    draw();
    body.scrollTop = 0;
    if (!dialog.open) dialog.showModal();
    onChange(true);
  }
  async function open() {
    await SessionUI.flushLibrary();
    await next();
  }
  async function choose(which) {
    if (isChoosing || !shown) return;
    isChoosing = true;
    const { original, copy, theirs } = shown;
    try {
      await SessionUI.flushLibrary();
      const undo = await versions.choose(shown, which);
      // The table shows one of the two: it goes on with the one that stayed.
      const isMoved = undo && which !== "both" && SessionUI.deckPassed(copy, original);
      await next();
      if (!undo) return;
      window.AccountUI.changed();
      window.AccountUI.follow();
      if (which === "both") return;
      Undo.push({
        text: t("versions.kept", { name: theirs.title }),
        undo: async () => {
          await SessionUI.flushLibrary();
          await undo();
          if (isMoved) SessionUI.deckPassed(original, copy);
          await refresh();
          window.AccountUI.changed();
          window.AccountUI.follow();
        },
      });
    } finally {
      isChoosing = false;
    }
  }
  dialog.addEventListener("click", ({ target }) => {
    const { version } = target.closest("button")?.dataset || {};
    if (version) choose(version).catch((error) => setStatus(friendlyError(error), null, true));
  });
  dialog.addEventListener("close", () => (shown = null));
  const markMore = () =>
    dialog
      .querySelector(".versions-end")
      .toggleAttribute("data-more", body.scrollTop + body.clientHeight < body.scrollHeight - 2);
  body.addEventListener("scroll", markMore, { passive: true });
  new ResizeObserver(markMore).observe(body);
  button.addEventListener("click", () => {
    $("account-menu").hidePopover();
    open().catch((error) => setStatus(friendlyError(error), null, true));
  });
  document.addEventListener("uilangchange", () => {
    label();
    draw();
  });
  return {
    refresh,
    open,
    get waiting() {
      return waiting.length;
    },
    whenChanged: (listen) => (onChange = listen),
  };
})();
