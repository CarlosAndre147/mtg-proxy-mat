/* A game opened again by its address: until the decks are read, the places have the
 * numbers they had and the cards their outline, exactly where they will be. Only places
 * and numbers are kept, never a name (play-ui.js). Before a game there is nothing to draw:
 * that table is already in the page. */
(() => {
  if (!("play" in document.documentElement.dataset)) return;
  if (!history.state?.game) return;
  const play = document.getElementById("play-mat");
  play.classList.remove("is-lobby");
  play.querySelector(".play-lobby").hidden = true;
  let kept = null;
  try {
    kept = JSON.parse(localStorage.getItem("proxy-mat-play"));
  } catch {}
  // The one of another deck would show places that this one does not have.
  const asked = new URLSearchParams(location.hash.slice(1)).get("deck");
  if (!kept || (asked && asked !== kept.deck)) return;
  play.dataset.command = kept.command;
  play.dataset.first = kept.first;
  play.querySelector(".play-opening").hidden = !kept.opening;
  play.classList.toggle("is-opening", !!kept.opening);
  play.querySelector("#play-life-now b").textContent = String(kept.life).replace("-", "\u2212");
  const [turn, phase] = play.querySelector("#play-turn-now").children,
    mark = play.querySelector(`[data-phase="${kept.phase}"]`);
  turn.textContent = kept.turn;
  phase.textContent = mark?.getAttribute("aria-label") || kept.said || "";
  mark?.setAttribute("aria-current", "step");
  for (const button of play.querySelectorAll("#play-turn-now, [data-phase]")) button.disabled = !mark;
  const [next, className, alone] = kept.next || [];
  if (next) Object.assign(play.querySelector("#play-next"), { textContent: next, className });
  play.querySelector("#play-pass").hidden = !!alone;
  play.querySelector("#play-hand-open b").textContent = kept.hand;
  play.querySelector("#play-tray-open b").textContent = kept.counts.library || "";
  for (const [zone, n] of Object.entries({ ...kept.counts, command: kept.bosses })) {
    const place = play.querySelector(`.play-place[data-zone="${zone}"]`);
    place.classList.toggle("is-empty", !n);
    if (zone !== "command") place.querySelector(".play-count").textContent = n || "";
  }
  play.querySelector("#play-undo").disabled = !kept.back[0];
  play.querySelector("#play-redo").disabled = !kept.back[1];
  if (kept.size !== innerWidth + "x" + innerHeight) return;
  for (const [x, y, w, r, z, back] of kept.cards) {
    const place = document.createElement("i");
    place.className = back ? "play-outline is-back" : "play-outline";
    place.style.cssText = `left:${x - w / 2}px;top:${y - w * 0.6984}px;width:${w}px;rotate:${r}deg;z-index:${z}`;
    play.querySelector(".play-stage").append(place);
  }
})();
