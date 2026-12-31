"use strict";

/* The screens where the open card takes everything, under the same conditions as in
 * the styles: `upright` in one column, `lying` with the card beside the rest. */
window.Screens = {
  phone: matchMedia("(max-width: 760px), (max-height: 500px)"),
  upright: matchMedia("(max-width: 760px) and (min-height: 501px), (max-width: 479px)"),
  lying: matchMedia("(max-height: 500px) and (min-width: 480px)"),
  // Where the page scrolls with the cards, instead of a pane of their own (phone-table.css).
  page: matchMedia("(max-width: 479px), (max-width: 700px) and (min-height: 501px)"),
};
// What scrolls the cards of the table now.
Screens.pane = () =>
  Screens.page.matches ? document.scrollingElement : document.querySelector(".review-workspace");
// Back to the first of them. A page that was not past them stays where it is.
Screens.toFirst = () => {
  if (!Screens.page.matches) return void (Screens.pane().scrollTop = 0);
  const { top } = document.getElementById("deck-section").getBoundingClientRect();
  if (top < 0) scrollBy({ top, behavior: "instant" });
};

/* The keyboard of a phone covers the page without telling the styles. While it is
 * open the page carries `has-keyboard` and what is left of the window, so a dialog
 * can stay whole above it. A page zoomed in with two fingers is not a keyboard. */
Screens.isTyping = () => {
  const seen = window.visualViewport;
  return !!seen && seen.height * (seen.scale || 1) < innerHeight * 0.8;
};
{
  const seen = window.visualViewport,
    root = document.documentElement;
  const measure = () => {
    root.style.setProperty("--seen", seen.height + "px");
    root.style.setProperty("--seen-from", seen.offsetTop + "px");
    const was = root.classList.contains("has-keyboard"),
      now = root.classList.toggle("has-keyboard", Screens.isTyping()),
      field = document.activeElement;
    if (now && !was && field?.closest("dialog:not(.card-dialog)"))
      field.scrollIntoView({ block: "nearest" });
  };
  for (const type of ["resize", "scroll"]) seen?.addEventListener(type, measure);
}
