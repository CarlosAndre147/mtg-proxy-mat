/* A question mark beside a name, and the slip of paper it opens with what that name is. It opens
 * for the mouse that stops on it, for the focus of the keys and for a touch, and closes with
 * Escape, with another touch or with one anywhere else. There is one slip for all of them, over
 * everything there is (a popover), so that nothing cuts it.
 *
 *   PlayHint.mark(name, text)    the button; both are functions, read when they are needed,
 *                                and `el.rename()` writes its label in the language of now
 *   PlayHint.close() */
window.PlayHint = (() => {
  const root = document.getElementById("play-mat"),
    slip = document.createElement("div"),
    EDGE = 8, // px left at each side of the window
    AWAY = 9, // between the slip and what it is about
    WAIT = 120; // ms the mouse stays before it opens
  slip.className = "play-hint paper";
  slip.id = "play-hint";
  slip.popover = "manual";
  slip.setAttribute("role", "tooltip");
  slip.append(document.createElement("p"));
  root.append(slip);
  let of = null, // the button it is open for
    kept = false, // it was pressed, and the mouse may go
    timer = 0;

  // The mark is drawn, and its ink has the middle of the ring for its own.
  const MARK =
    '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.25" /><path d="M7.9 8.1a2.1 2.1 0 1 1 3.15 1.82c-.65.38-1.05.8-1.05 1.35" /><circle class="is-dot" cx="10" cy="13.8" r="0.95" /></svg>';

  function place() {
    const { left, top, bottom, width } = of.getBoundingClientRect(),
      middle = left + width / 2,
      { offsetWidth: w, offsetHeight: h } = slip,
      x = Math.max(EDGE, Math.min(middle - w / 2, innerWidth - w - EDGE)),
      over = top - AWAY - h >= EDGE,
      // Over it there is what it is about, and under it the hand.
      y = over ? top - AWAY - h : Math.min(bottom + AWAY, innerHeight - h - EDGE);
    slip.dataset.side = over ? "over" : "under";
    slip.style.left = x + "px";
    slip.style.top = y + "px";
    slip.style.setProperty("--tail", Math.max(14, Math.min(middle - x, w - 14)) + "px");
  }
  function open(button, text) {
    clearTimeout(timer);
    if (of === button) return;
    close();
    of = button;
    slip.firstChild.textContent = text();
    button.setAttribute("aria-expanded", "true");
    button.setAttribute("aria-describedby", slip.id);
    slip.style.cssText = "";
    slip.showPopover();
    place();
  }
  function close() {
    clearTimeout(timer);
    if (!of) return false;
    of.setAttribute("aria-expanded", "false");
    of.removeAttribute("aria-describedby");
    of = null;
    kept = false;
    slip.hidePopover();
    return true;
  }
  function mark(name, text) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "play-hint-mark";
    button.innerHTML = MARK;
    button.setAttribute("aria-expanded", "false");
    button.rename = () => button.setAttribute("aria-label", t("lobby.what", { name: name() }));
    button.rename();
    // The mouse has to come to it: a mark that appears under one that is still opens nothing.
    let near = false;
    button.addEventListener("pointermove", (e) => {
      if (near || e.pointerType !== "mouse" || !(e.movementX || e.movementY)) return;
      near = true;
      timer = setTimeout(() => button.isConnected && open(button, text), WAIT);
    });
    button.addEventListener("pointerleave", (e) => {
      clearTimeout(timer);
      near = false;
      if (e.pointerType === "mouse" && of === button && !kept) close();
    });
    button.addEventListener("focus", () => button.matches(":focus-visible") && open(button, text));
    button.addEventListener("blur", () => of === button && close());
    button.addEventListener("click", (e) => {
      e.stopPropagation();
      // Pressed once it stays, and once more it goes.
      if (of === button && (kept || !e.detail)) return void close();
      open(button, text);
      kept = true;
    });
    return button;
  }
  addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && close()) (e.preventDefault(), e.stopImmediatePropagation());
    },
    true,
  );
  addEventListener("pointerdown", (e) => of && !of.contains(e.target) && !slip.contains(e.target) && close(), true);
  addEventListener("scroll", close, { capture: true, passive: true });
  addEventListener("resize", close);
  return { mark, close };
})();
