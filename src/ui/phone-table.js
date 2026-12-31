/* The table on a phone held upright (styles/phone-table.css). The page scrolls as a whole, and
 * the bar with the PDF goes away while the person goes down through the cards and comes back
 * on the way up. The search and the size of the cards wait behind their buttons. */
(() => {
  const root = document.documentElement,
    section = $("deck-section"),
    bar = document.querySelector(".print-bar"),
    key = $("open-card-search"),
    field = $("card-search"),
    filter = $("card-filter-select"),
    size = section.querySelector(".card-zoom"),
    { page } = Screens;

  /* ---- The bar with the PDF ---- */

  const DOWN = 24, // px in one direction before it means anything
    UP = 12,
    ENDS = 90; // near the top and the end of the page it is there
  let last = 0,
    turned = 0; // where the scroll last changed its direction
  function follow() {
    const at = Math.max(0, scrollY),
      left = root.scrollHeight - innerHeight - at,
      down = at > last;
    if (at === last) return;
    if (down !== last > turned) turned = last;
    last = at;
    if (!page.matches || root.dataset.view !== "table" || at < ENDS || left < ENDS) return show(true);
    if (down && at - turned > DOWN) show(bar.contains(document.activeElement) && bar.matches(":focus-within:has(:focus-visible)"));
    else if (!down && turned - at > UP) show(true);
  }
  const show = (on) => root.classList.toggle("is-reading", !on);
  addEventListener("scroll", follow, { passive: true });
  bar.addEventListener("focusin", () => show(true));
  document.addEventListener("viewchange", () => show(true));

  /* ---- The search ---- */

  let asked = false;
  const cuts = () => !!field.value || filter.selectedIndex > 0;
  function search() {
    const on = asked || cuts();
    section.classList.toggle("is-searching", on);
    key.setAttribute("aria-expanded", String(on));
  }
  key.addEventListener("click", () => {
    asked = !section.classList.contains("is-searching");
    // Closed, it leaves no card out.
    if (!asked && field.value) {
      field.value = "";
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (!asked && filter.selectedIndex > 0) {
      filter.selectedIndex = 0;
      filter.dispatchEvent(new Event("change", { bubbles: true }));
    }
    search();
    if (asked) field.focus({ preventScroll: true });
  });
  // The filters are written again with each deck.
  new MutationObserver(search).observe(filter, { childList: true });

  /* ---- The size of the cards ---- */

  const home = document.createComment("");
  size.before(home);
  function place() {
    const inMenu = page.matches;
    size.classList.toggle("menu-row", inMenu);
    if (inMenu) $("table-view-menu").append(size);
    else home.after(size);
    show(true);
  }
  page.addEventListener("change", place);
  place();
  search();
})();
