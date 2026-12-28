/* What is on the other side of the table: each way of playing is a place of its own. The
 * person's mat is never touched, so it may be any cloth or picture; the scene is the mat
 * laid beyond it, and it changes with the game.
 *
 * The textures are files made by `node scripts/mode-scenes.mjs`. What changes with the game
 * is the colour of the cloth, which the page mixes from two numbers:
 *   --dawn     0 to 1, the night of the horde ending as its library runs out
 *   --threat   0 to 1, how close its next attack is to what the person has left
 * A mat may have more than one look while one is being chosen: PlayScene.look(2). */
window.PlayScene = (() => {
  const root = document.getElementById("play-mat"),
    far = document.createElement("div");
  far.className = "mz-far";
  far.setAttribute("aria-hidden", "true");
  far.innerHTML =
    '<div class="mz-ground"></div><div class="mz-print"></div><div class="mz-weave"></div><div class="mz-edge"></div>';
  root.querySelector(".play-cloth").after(far);
  far.hidden = true;

  function set(kind) {
    far.hidden = !kind;
    if (kind) root.dataset.scene = kind;
    else {
      delete root.dataset.scene;
      delete root.dataset.end;
    }
  }
  // `card` is the width of a card of the person: a picture of a material keeps its size beside it.
  function place(box, whole, card = 0) {
    Object.assign(far.style, { left: box.x + "px", top: box.y + "px", width: box.w + "px", height: box.h + "px" });
    far.style.setProperty("--slab", Math.ceil(Math.max(box.w, box.h * 6, (card / 63) * 576)) + "px");
  }
  const LOOK = "proxy-mat-horde-look";
  function look(n) {
    try {
      if (n) localStorage.setItem(LOOK, n);
      n ||= localStorage.getItem(LOOK);
    } catch {}
    if (n) root.dataset.look = n;
  }
  look();
  const round = (n) => String(Math.round(Math.max(0, Math.min(1, n)) * 100) / 100);
  function react({ dawn, threat, end } = {}) {
    if (dawn != null) root.style.setProperty("--dawn", round(dawn));
    if (threat != null) root.style.setProperty("--threat", round(threat));
    if (end) root.dataset.end = end;
    else delete root.dataset.end;
  }
  return { set, place, react, look, el: far };
})();
