/* The places of the pictures of cards (styles/slots.css). A picture that comes at
 * once is just there. A longer wait is lit, and the picture is uncovered when it is
 * whole. Without this script the pictures load as in any page. */
window.Slots = (() => {
  const SOON = 150, // ms: a wait this short is not shown
    SPREAD = 110; // ms between the first and the last corner of the window
  const waiting = new WeakMap(), // place -> since when
    asked = new WeakMap(); // place -> the picture it was last asked to show
  const isReady = (img) => img.complete && img.naturalWidth > 0,
    isBroken = (img) => img.complete && !!img.currentSrc && !img.naturalWidth;

  // Only what is in the window is lit, and every light keeps the same clock.
  const light = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting, boundingClientRect } of entries) {
      target.classList.toggle("is-lit", isIntersecting);
      if (!isIntersecting) continue;
      // The light leans 10 degrees, so further down it is further back.
      const { left, top } = boundingClientRect;
      target.style.setProperty("--x", Math.round(left + top * 0.176) + "px");
      for (const motion of target.getAnimations?.({ subtree: true }) || [])
        if (motion.animationName === "cross") motion.startTime = 0;
    }
  });

  function wait(slot) {
    if (waiting.has(slot)) return;
    waiting.set(slot, performance.now());
    slot.classList.remove("is-arriving");
    slot.classList.add("is-waiting");
    setTimeout(() => waiting.has(slot) && light.observe(slot), SOON);
  }
  function uncover(slot) {
    const since = waiting.get(slot);
    if (since === undefined) return;
    waiting.delete(slot);
    light.unobserve(slot);
    slot.classList.remove("is-waiting", "is-lit");
    if (performance.now() - since < SOON) return;
    if (!isInView(slot)) return;
    const { left, top } = slot.getBoundingClientRect();
    const turn = (Math.max(0, left) / innerWidth) * 0.75 + (Math.max(0, top) / innerHeight) * 0.25;
    slot.style.setProperty("--turn", Math.round(turn * SPREAD) + "ms");
    slot.classList.add("is-arriving");
  }

  const isInView = (el) => {
    const { top, bottom, left, right } = el.getBoundingClientRect();
    return bottom > 0 && top < innerHeight && right > 0 && left < innerWidth;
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
    const slot = target.tagName === "IMG" && target.closest(".slot");
    if (!slot) return;
    await target.decode().catch(() => {});
    target.classList.remove("is-late");
    uncover(slot);
  }
  document.addEventListener("load", arrived, true);
  document.addEventListener("error", arrived, true);
  document.addEventListener("animationend", ({ target, animationName }) => {
    if (animationName === "uncover") target.classList.remove("is-arriving");
  });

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
  return { watch, show, change };
})();
