/* What is on the other side of the table: each way of playing is a place of its own. The
 * person's mat is never touched, so it may be any cloth or picture; the scene is the mat
 * laid beyond it, and it changes with the game.
 *
 * The textures are files made by `node scripts/mode-scenes.mjs`. What changes with the game
 * is only how much of each layer shows:
 *   --dawn     0 to 1, the night of the horde ending as its library runs out
 *   --threat   0 to 1, the mist rising as its next attack gets close to what the person has left */
window.PlayScene = (() => {
  const root = document.getElementById("play-mat"),
    far = document.createElement("div");
  far.className = "mz-far";
  far.setAttribute("aria-hidden", "true");
  far.innerHTML =
    '<div class="mz-ground"></div><div class="mz-ground is-dawn"></div>' +
    '<div class="mz-mist"><i></i><i></i></div><div class="mz-edge"></div>';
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
  function place(box) {
    Object.assign(far.style, { left: box.x + "px", top: box.y + "px", width: box.w + "px", height: box.h + "px" });
  }
  const round = (n) => String(Math.round(Math.max(0, Math.min(1, n)) * 100) / 100);
  function react({ dawn, threat, end } = {}) {
    if (dawn != null) root.style.setProperty("--dawn", round(dawn));
    if (threat != null) root.style.setProperty("--threat", round(threat));
    if (end) root.dataset.end = end;
    else delete root.dataset.end;
  }
  return { set, place, react, el: far };
})();
