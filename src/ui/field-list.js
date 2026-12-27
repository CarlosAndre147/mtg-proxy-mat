"use strict";

/* A list that opens under a field and goes along with it: over the phone keyboard,
 * while the page scrolls and when it changes size. The keyboard closing resizes the
 * page and may take the focus away, and neither closes the list. */

// What the phone keyboard leaves of the page. With the page enlarged by two
// fingers the list would have no room in it, and the whole page is used.
function visibleArea() {
  const view = window.visualViewport;
  return !view || view.scale > 1.01
    ? { top: 0, bottom: innerHeight }
    : { top: view.offsetTop, bottom: view.offsetTop + view.height };
}

// `panel` is a popover. `width` gets where the field is and says how wide the list
// goes; `close` is called when the person goes somewhere else.
function followField(input, panel, { width, close }) {
  const GAP = 5,
    MAX_HEIGHT = 487, // seven cards and the top of the next
    ROOM = 230; // under this it is worth moving the field up
  let listening = null,
    pressed = null;
  document.addEventListener("pointerdown", (e) => (pressed = e.target), {
    capture: true,
    passive: true,
  });

  function place() {
    if (!panel.matches(":popover-open")) return;
    const field = input.getBoundingClientRect(),
      area = visibleArea();
    panel.style.width = `${width(field)}px`;
    const below = area.bottom - field.bottom - 2 * GAP,
      above = field.top - area.top - 2 * GAP,
      frame = panel.offsetHeight - panel.clientHeight,
      style = getComputedStyle(panel),
      padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom),
      content = [...panel.children].reduce((sum, part) => sum + part.offsetHeight, 0),
      whole = Math.min(content + padding + frame, MAX_HEIGHT),
      up = below < Math.min(whole, ROOM) && above > below,
      height = Math.max(0, Math.min(whole, up ? above : below));
    panel.style.left = `${field.left}px`;
    panel.style.top = `${up ? field.top - GAP - height : field.bottom + GAP}px`;
    panel.style.maxHeight = `${height}px`;
    // Scrolled away with its field, it comes back with it.
    const away = field.bottom < area.top || field.top > area.bottom;
    panel.style.visibility = away ? "hidden" : "";
  }
  // With the keyboard open little is left under the field: it goes to the top, and on a
  // phone lying down not even its label stays.
  function makeRoom() {
    const field = input.getBoundingClientRect();
    if (!matchMedia("(pointer: coarse)").matches) return;
    if (visibleArea().bottom - field.bottom >= ROOM) return;
    (Screens.lying.matches ? input : input.labels[0]).scrollIntoView({
      block: "start",
      behavior: "instant",
    });
  }
  function start() {
    listening?.abort();
    listening = new AbortController();
    const { signal } = listening,
      ours = (node) => node === input || panel.contains(node);
    let height = visibleArea().bottom;
    // A tap, not the start of a touch: that may be the page being scrolled. When the
    // page moves during the tap that opened the list, the click falls on something else.
    document.addEventListener(
      "click",
      (e) => {
        if (!ours(e.target) && !(e.detail && ours(pressed))) close();
      },
      { signal, capture: true },
    );
    document.addEventListener("focusin", (e) => ours(e.target) || close(), { signal });
    document.addEventListener(
      "scroll",
      (e) => {
        if (e.target !== panel) place();
      },
      { signal, capture: true, passive: true },
    );
    window.addEventListener("resize", place, { signal });
    window.visualViewport?.addEventListener("scroll", place, { signal });
    window.visualViewport?.addEventListener(
      "resize",
      () => {
        const keyboard = height - visibleArea().bottom > 100;
        height = visibleArea().bottom;
        if (keyboard && document.activeElement === input) makeRoom();
        place();
      },
      { signal },
    );
    // Not under the finger that is still on the field.
    setTimeout(() => {
      if (signal.aborted) return;
      makeRoom();
      place();
    });
  }
  return { place, start, stop: () => listening?.abort() };
}
