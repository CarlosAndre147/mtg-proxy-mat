/* Every <details> of the site opens and closes at the pace of a drawer, to the
 * height of what is inside. Without this script, or for who asked for less
 * motion, it is the plain one of the browser. */
window.Fold = (() => {
  const calm = matchMedia("(prefers-reduced-motion: reduce)"),
    going = new WeakMap(); // box -> { motion, open }
  const pace = (distance) => Math.min(320, 170 + Math.abs(distance) * 0.45);
  function run(box, from, to, open, done) {
    going.get(box)?.motion.cancel();
    const motion = box.animate(
      { height: [from + "px", to + "px"], overflow: ["clip", "clip"] },
      { duration: pace(to - from), easing: "cubic-bezier(0.3, 0.7, 0.2, 1)" },
    );
    going.set(box, { motion, open });
    motion.onfinish = () => {
      going.delete(box);
      done?.();
    };
  }
  function close(box) {
    const summary = box.querySelector(":scope > summary"),
      style = getComputedStyle(box),
      from = box.getBoundingClientRect(),
      to =
        summary.getBoundingClientRect().bottom -
        from.top +
        parseFloat(style.paddingBottom) +
        parseFloat(style.borderBottomWidth);
    box.classList.add("is-closing");
    run(box, from.height, to, false, () => {
      box.open = false;
      box.classList.remove("is-closing");
    });
  }
  function open(box) {
    const from = box.getBoundingClientRect().height,
      grow = () => {
        box.style.height = box.style.overflow = "";
        const now = going.get(box);
        now?.motion.cancel();
        run(box, from, box.getBoundingClientRect().height, true);
      };
    box.classList.remove("is-closing");
    if (box.open) return grow();
    // What some of them show is only made when they open (the toggle event).
    box.style.height = from + "px";
    box.style.overflow = "clip";
    box.addEventListener("toggle", () => setTimeout(grow), { once: true });
    box.open = true;
  }
  document.addEventListener("click", (event) => {
    const summary = event.target.closest?.("summary"),
      box = summary?.parentElement;
    if (event.defaultPrevented || calm.matches || !box?.matches("details"))
      return;
    if (event.target.closest("a, button, input, select, label")) return;
    event.preventDefault();
    if (going.get(box)?.open ?? box.open) close(box);
    else open(box);
  });
  // The same for a block that a button shows and hides.
  function show(box, shown) {
    if (box.hidden !== shown) return;
    if (calm.matches) return void (box.hidden = !shown);
    if (shown) {
      box.hidden = false;
      run(box, 0, box.getBoundingClientRect().height, true);
    } else
      run(box, box.getBoundingClientRect().height, 0, false, () => {
        box.hidden = true;
      });
  }
  return { show };
})();
