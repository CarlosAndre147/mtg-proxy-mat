"use strict";

/* The screens where the open card takes everything, under the same conditions as in
 * the styles: `upright` in one column, `lying` with the card beside the rest. */
window.Screens = {
  phone: matchMedia("(max-width: 760px), (max-height: 500px)"),
  upright: matchMedia("(max-width: 760px) and (min-height: 501px), (max-width: 479px)"),
  lying: matchMedia("(max-height: 500px) and (min-width: 480px)"),
};
