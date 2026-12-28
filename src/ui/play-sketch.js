/* A game opened again by its address: until the decks are read, the places have the
 * numbers they had and the cards their outline, exactly where they will be. Only places
 * and numbers are kept, never a name (play-ui.js). */
(() => {
  if (!("play" in document.documentElement.dataset)) return;
  const play = document.getElementById("play");
  let kept = null;
  try {
    kept = JSON.parse(localStorage.getItem("proxy-mat-play"));
  } catch {}
  if (!kept) return;
  play.dataset.command = kept.command;
  play.querySelector(".play-opening").hidden = !kept.opening;
  play.classList.toggle("is-opening", !!kept.opening);
  play.querySelector("#play-life-now b").textContent = kept.life;
  play.querySelector("#play-turn-now").textContent = kept.turn;
  play.querySelector("#play-hand-open b").textContent = kept.hand;
  for (const [zone, n] of Object.entries(kept.counts))
    play.querySelector(`[data-zone="${zone}"] .play-count`).textContent = n || "";
  if (kept.size !== innerWidth + "x" + innerHeight) return;
  for (const [x, y, w, r, z] of kept.cards) {
    const place = document.createElement("i");
    place.className = "play-outline";
    place.style.cssText = `left:${x - w / 2}px;top:${y - w * 0.6984}px;width:${w}px;rotate:${r}deg;z-index:${z}`;
    play.querySelector(".play-stage").append(place);
  }
})();
