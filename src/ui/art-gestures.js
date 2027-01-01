"use strict";

/* The gestures that place a picture behind its frame, on a card (custom-art-ui.js) and on
 * the playmat (play/mat.js): one finger or the mouse moves it, two bring it closer, and so
 * do the wheel and the keys. Each one ends in `move` with { dx, dy, zoom, at }, in the
 * measures of the window. `letGo` forgets the fingers still down, for a picture put away. */
function artGestures(el, { ready, view, zoom, move, takes = () => true, over = () => {}, held = () => {} }) {
  const pointers = new Map();
  el.addEventListener("pointerdown", (e) => {
    if (!ready(e) || e.button || !takes(e, !pointers.size)) return;
    el.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    held(true);
  });
  el.addEventListener("pointermove", (e) => {
    const from = pointers.get(e.pointerId);
    if (!from) return over(e);
    const to = { x: e.clientX, y: e.clientY },
      other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
    pointers.set(e.pointerId, to);
    if (!other) return move({ dx: to.x - from.x, dy: to.y - from.y });
    // Two fingers: closer by how much they part, around the middle of them.
    const apart = (p) => Math.hypot(p.x - other.x, p.y - other.y) || 1,
      v = view();
    move({
      dx: (to.x - from.x) / 2,
      dy: (to.y - from.y) / 2,
      zoom: (zoom() * apart(to)) / apart(from),
      at: { x: (from.x + other.x) / 2 - v.left, y: (from.y + other.y) / 2 - v.top },
    });
  });
  const release = (e) => {
    if (pointers.delete(e.pointerId) && !pointers.size) held(false);
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) el.addEventListener(type, release);
  el.addEventListener(
    "wheel",
    (e) => {
      if (!ready(e)) return;
      e.preventDefault();
      const v = view();
      move({
        zoom: zoom() * Math.exp(-e.deltaY / (e.deltaMode ? 20 : 600)),
        at: { x: e.clientX - v.left, y: e.clientY - v.top },
      });
    },
    { passive: false },
  );
  el.addEventListener("keydown", (e) => {
    if (!ready(e)) return;
    const by = e.shiftKey ? 24 : 6,
      step = {
        ArrowLeft: { dx: -by },
        ArrowRight: { dx: by },
        ArrowUp: { dy: -by },
        ArrowDown: { dy: by },
        "+": { zoom: zoom() * 1.1 },
        "=": { zoom: zoom() * 1.1 },
        "-": { zoom: zoom() / 1.1 },
      }[e.key];
    if (!step || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    move(step);
  });
  return { letGo: () => pointers.clear() };
}
