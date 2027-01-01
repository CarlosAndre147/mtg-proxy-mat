/* The pictures of the cards of a game. A card shows what it shows on the table, with the
 * edition, the translation and the picture the person gave it; without it, the printed
 * one. A picture that did not come is asked for again by itself. */
window.PlayImages = (() => {
  const AGAIN = [1000, 4000, 15000],
    NORMAL = 488; // px of the picture a card has on the table
  const cards = new Map(), // key of the kind of card -> the card of the deck
    blobs = new Map(), // painted pictures, once each
    kept = new Map(), // pictures asked for ahead of time
    missing = new Set();
  let tell = () => {};

  function use(deck) {
    cards.clear();
    kept.clear();
    for (const card of deck.cards || []) if (card.english) cards.set(PlayCards.keyOf(card, CustomArt.mark(card)), card);
  }
  // A painted picture is a very long text. As a file in memory it is read only once.
  function short(url) {
    if (!url?.startsWith("data:")) return url;
    if (!blobs.has(url)) {
      const [head, body] = url.split(","),
        bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
      blobs.set(url, URL.createObjectURL(new Blob([bytes], { type: head.slice(5, head.indexOf(";")) })));
    }
    return blobs.get(url);
  }
  function urlOf(def, side = 0, large = false) {
    const card = cards.get(def.look || def.key),
      art = def.faces[side]?.art || def.faces[0].art;
    const url = (card && short(cardPreviewUrl(card, side))) || art?.normal;
    return large && url ? url.replace("cards.scryfall.io/normal/", "cards.scryfall.io/large/") : url;
  }
  // Puts a card in its place: the name first, and the picture over it once it is whole.
  function fill(place, def, side, large = false) {
    const face = def.faces[side] || def.faces[0],
      url = urlOf(def, side, large);
    const name = document.createElement("span");
    name.className = "play-name";
    name.textContent = face.name;
    Slots.end(place);
    Slots.tint(place, face.tint || (def.token ? def.colors : new Set((face.cost || "").match(/[WUBRG]/g))), face.type);
    place.classList.remove("is-missing");
    place.replaceChildren(name);
    if (url) show(place, url, large && urlOf(def, side));
  }
  // A card that is read larger than its picture gets the large one, over the one it has.
  function sharpen(place, def, side, width) {
    const url = urlOf(def, side, true);
    if (!place || place.matches(".is-back") || width * devicePixelRatio <= NORMAL || url === urlOf(def, side)) return;
    if ([...place.querySelectorAll("img")].some((img) => img.src === url)) return;
    show(place, url, null, true);
  }
  function show(place, url, first, isOver = false) {
    // The size already here holds the place of the large one.
    if (first && first !== url) show(place, first);
    const img = new Image();
    img.alt = "";
    img.draggable = false;
    img.decoding = "sync";
    let tries = 0,
      timer = 0;
    const load = () => {
      clearTimeout(timer);
      img.src = url;
    };
    img.onload = () => {
      img.classList.toggle("is-lying", img.naturalWidth > img.naturalHeight);
      if (!Slots.end(place)) img.classList.add("is-instant");
      img.classList.add("is-loaded");
      place.classList.remove("is-missing");
      if (missing.delete(load)) tell(missing.size);
    };
    img.onerror = () => {
      if (!img.isConnected) return void (missing.delete(load) && tell(missing.size));
      if (tries < AGAIN.length) {
        timer = setTimeout(load, AGAIN[tries++]);
        return;
      }
      Slots.end(place);
      place.classList.add("is-missing");
      missing.add(load);
      tell(missing.size);
    };
    img.src = url;
    place.append(img);
    if (img.complete && img.naturalWidth) img.onload();
    else if (!first && !isOver) Slots.wait(place);
  }
  function retry() {
    const waiting = [...missing];
    missing.clear();
    tell(0);
    for (const load of waiting) load();
  }
  addEventListener("online", retry);

  // Asks for pictures before there is a place for them.
  function keep(defs, priority) {
    for (const def of defs) {
      const url = urlOf(def);
      if (!url || kept.has(url)) continue;
      const img = new Image();
      img.fetchPriority = priority;
      img.src = url;
      kept.set(url, img);
      if (kept.size > 60) kept.delete(kept.keys().next().value);
    }
  }
  // The hand comes before any other picture.
  const first = (defs) => keep(defs, "high"),
    // The next cards of the library come before they are drawn.
    ahead = (defs) => keep(defs, "low");
  return {
    use,
    fill,
    sharpen,
    urlOf,
    first,
    ahead,
    retry,
    onMissing(listener) {
      tell = listener;
    },
  };
})();
