/* The first seven cards, before the game starts: another hand, or this one, with the
 * cards that go to the bottom when a mulligan has to be paid. */
window.PlayOpening = (() => {
  const box = document.querySelector(".play .play-opening"),
    keep = document.getElementById("play-keep"),
    chosen = document.getElementById("play-format"),
    formats = document.querySelectorAll(".play-formats [data-format]"),
    { marked } = PlayTable;
  const now = () => PlayUI.game,
    owed = () => PlayGame.owedOf(now().seats[0], now().options);

  function render() {
    const on = now().step === "opening";
    box.hidden = !on;
    document.getElementById("play-mat").classList.toggle("is-opening", on);
    if (!on) return marked.clear();
    const { hand } = now().seats[0].zones;
    for (const id of marked) if (!hand.includes(id)) marked.delete(id);
    const n = owed(),
      left = n - marked.size;
    keep.disabled = left !== 0;
    keep.textContent = left
      ? plural("play.toBottomN", left, { n: left })
      : n
        ? plural("play.keepN", hand.length - n, { n: hand.length - n })
        : t("play.keep");
    document.getElementById("play-mulligan").disabled = !hand.length;
    const { format } = now().options;
    for (const button of formats) button.setAttribute("aria-pressed", String(button.dataset.format === format));
    chosen.lastElementChild.textContent = t("play.format." + format);
    chosen.setAttribute("aria-label", `${t("play.format")}, ${chosen.textContent.trim()}`);
  }
  // Set apart for the bottom, or brought back.
  function choose(id) {
    if (!marked.delete(id)) {
      if (marked.size >= owed()) return false;
      marked.add(id);
    }
    PlayTable.item(id)?.el.classList.toggle("is-set-aside", marked.has(id));
    render();
    return true;
  }
  function mulligan() {
    marked.clear();
    PlayUI.act({ type: "mulligan" });
  }
  function take() {
    if (keep.disabled) return;
    const bottom = [...marked];
    marked.clear();
    PlayUI.act({ type: "keep", bottom });
  }
  document.getElementById("play-mulligan").addEventListener("click", mulligan);
  keep.addEventListener("click", take);
  for (const button of [chosen, document.getElementById("play-options")])
    button.addEventListener("click", () => PlaySideMenus.opening(button));
  for (const button of formats) button.addEventListener("click", () => PlaySideMenus.choose(button.dataset.format));
  return { render, choose, mulligan, take, owes: () => owed() > 0 };
})();
