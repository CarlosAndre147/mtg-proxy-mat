/* The places of the pictures of cards (styles/slots.css). A picture that comes at
 * once is just there. A longer wait is lit, and the picture is uncovered when it is
 * whole. Without this script the pictures load as in any page. The places of the
 * table (styles/cards.css) are lit by the same light, which any script turns on with
 * `wait` and off with `end`. */
window.Slots = (() => {
  const SOON = 150, // ms: a wait this short is not shown
    SPREAD = 110; // ms between the first and the last corner of the window
  const waiting = new WeakMap(), // place -> since when
    asked = new WeakMap(), // place -> the picture it was last asked to show
    lit = new Set(); // the places in the light now
  const isReady = (img) => img.complete && img.naturalWidth > 0,
    isBroken = (img) => img.complete && !!img.currentSrc && !img.naturalWidth;

  // Only what is in the window is lit, and every light keeps the same clock.
  const light = new IntersectionObserver((entries) => {
    const fresh = [];
    for (const { target, isIntersecting, boundingClientRect } of entries) {
      target.classList.toggle("is-lit", isIntersecting);
      lit[isIntersecting ? "add" : "delete"](target);
      if (!isIntersecting) continue;
      // The light leans 10 degrees, so further down it is further back.
      const { left, top } = boundingClientRect;
      target.style.setProperty("--x", Math.round(left + top * 0.176) + "px");
      fresh.push(target);
    }
    for (const place of fresh)
      for (const motion of place.getAnimations?.({ subtree: true }) || [])
        if (motion.animationName === "cross") motion.startTime = 0;
  });

  // Where the light is already on, a new place joins it at once.
  function wait(slot) {
    if (!slot || waiting.has(slot)) return;
    waiting.set(slot, performance.now());
    slot.classList.remove("is-arriving");
    slot.classList.add("is-waiting");
    setTimeout(() => waiting.has(slot) && light.observe(slot), lit.size ? 0 : SOON);
  }
  // Returns whether the wait was long enough to be seen.
  function end(slot) {
    const since = waiting.get(slot);
    if (since === undefined) return false;
    waiting.delete(slot);
    light.unobserve(slot);
    lit.delete(slot);
    slot.classList.remove("is-waiting", "is-lit");
    return performance.now() - since >= SOON;
  }
  function uncover(slot) {
    if (!end(slot) || !isInView(slot)) return;
    const { left, top } = slot.getBoundingClientRect();
    const turn = (Math.max(0, left) / innerWidth) * 0.75 + (Math.max(0, top) / innerHeight) * 0.25;
    slot.style.setProperty("--turn", Math.round(turn * SPREAD) + "ms");
    slot.classList.add("is-arriving");
    setTimeout(() => slot.classList.remove("is-arriving"), SPREAD + 300);
  }

  const isInView = (el, edge = 0) => {
    const { top, bottom, left, right } = el.getBoundingClientRect();
    return bottom > edge && top < innerHeight - edge && right > 0 && left < innerWidth;
  };
  // Looks after the places that were just written. What was on the screen before this
  // script is left alone: covering it again would only make it blink.
  function watch(root = document) {
    const seen = root === document && performance.getEntriesByName("first-contentful-paint").length > 0;
    for (const slot of root.querySelectorAll(".slot")) {
      if (seen && isInView(slot)) continue;
      const pictures = [...slot.querySelectorAll("img")],
        sharp = pictures.at(-1);
      if (!sharp || isReady(sharp)) continue;
      if (pictures.length > 1) sharp.classList.add("is-late");
      if (!pictures.some(isReady) && !pictures.every(isBroken)) wait(slot);
    }
  }
  async function arrived({ target }) {
    if (target.tagName !== "IMG") return;
    const slot = target.closest(".slot");
    // On the table the picture itself fades in, or not at all.
    if (!slot) return waiting.has(target.parentElement) && settle(target);
    await target.decode().catch(() => {});
    target.classList.remove("is-late");
    uncover(slot);
  }
  document.addEventListener("load", arrived, true);
  document.addEventListener("error", arrived, true);

  // Safari stops a fade out of the window, or at its very edge, and would finish it
  // in sight later on.
  const settle = (img) =>
    img.classList.toggle("is-instant", !end(img.parentElement) || !isInView(img.parentElement, 8));
  // Waits for a picture that may come before its place is in the page.
  function hold(img) {
    if (isReady(img)) return void end(img.parentElement);
    wait(img.parentElement);
    for (const type of ["load", "error"])
      img.addEventListener(type, () => waiting.has(img.parentElement) && settle(img), {
        once: true,
      });
  }

  // Another picture in a place that already has one, which stays while the wait is
  // short. `first` is a smaller copy that is already here.
  function show(slot, src, { alt = "", first = null } = {}) {
    const img = new Image();
    asked.set(slot, img);
    img.alt = alt;
    img.draggable = false;
    img.src = src;
    const put = () => {
      if (asked.get(slot) !== img) return;
      if (!img.isConnected) slot.replaceChildren(img);
      uncover(slot);
    };
    if (isReady(img)) return put();
    if (first && isReady(first)) {
      const copy = new Image();
      copy.alt = alt;
      copy.draggable = false;
      copy.src = first.currentSrc;
      slot.replaceChildren(copy);
      uncover(slot);
    } else
      setTimeout(
        () => {
          if (asked.get(slot) !== img || img.isConnected || isReady(img)) return;
          slot.replaceChildren(img);
          wait(slot);
        },
        slot.firstElementChild ? SOON : 0,
      );
    img.decode().then(put, put);
  }
  // The same picture element with another card: what it shows stays until then.
  function change(img, src) {
    const next = new Image();
    img.dataset.next = next.src = src;
    const put = () => {
      if (img.dataset.next !== next.src) return;
      delete img.dataset.next;
      img.removeAttribute("srcset");
      img.src = src;
    };
    if (isReady(img)) next.decode().then(put, put);
    else put();
  }
  // The color of the frame of a card, for the place where it will be. A land has the one of
  // the mana of its types.
  const MANA = { Plains: "w", Island: "u", Swamp: "b", Mountain: "r", Forest: "g" };
  function tint(place, colors, type) {
    let all = [...(colors || [])].join("").toLowerCase();
    if (!all) all = (type?.match(/\b(Plains|Island|Swamp|Mountain|Forest)\b/g) || []).map((one) => MANA[one]).join("");
    place.dataset.frame = all.length > 1 ? "m" : all || (/\bLand\b/.test(type) ? "l" : "c");
  }
  return { SOON, tint, watch, show, change, wait, hold, end };
})();
