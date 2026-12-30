/* The back gesture closes what is open over the table before it leaves the
 * table. A phone without a back button has only that gesture, and with a card
 * open it used to take the person to the start page.
 *
 * The open card and the PDF drawer leave one step in the history of the browser
 * while they are open. Closed in any other way, they take their step back: steps
 * do not pile up, and the back button goes where it went before. The address
 * does not change, so a link and a reload are what they were. */
window.BackStep = (() => {
  const layers = []; // what is open, the newest last
  let moving = false, // on the way to the step where the page really is
    late = 0;
  const depth = () => history.state?.layer || 0;
  // Brings the history to as many steps as there are things open.
  function settle() {
    if (moving) return;
    const at = depth();
    if (at > layers.length) {
      moving = true;
      // A browser that never says it arrived must not hold the next steps.
      late = setTimeout(arrived, 2000);
      history.go(layers.length - at);
      return;
    }
    // A step inside a game still says so (play/play-ui.js).
    const { game } = history.state || {};
    for (let n = at; n < layers.length;) history.pushState({ layer: ++n, ...(game && { game }) }, "");
  }
  function arrived() {
    clearTimeout(late);
    moving = false;
    settle();
  }
  function opened(layer) {
    if (layers.includes(layer)) return;
    layers.push(layer);
    settle();
  }
  function closed(layer) {
    const at = layers.indexOf(layer);
    if (at < 0) return; // the back gesture closed it
    if (layer.isOpen?.()) return; // opened again before it told it had closed
    layers.splice(at, 1);
    settle();
  }
  addEventListener("popstate", () => {
    if (moving) return arrived();
    // The person went back, or forward to a step of something long closed.
    // A layer that had something else to close first stays open.
    const kept = layers.splice(depth()).filter((layer) => layer.close() === false);
    layers.push(...kept);
    settle();
  });
  settle(); // loaded again on the step of something that is no longer open
  return { opened, closed };
})();
