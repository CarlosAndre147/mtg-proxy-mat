/* A precon as a line of a list: the art of the card that leads it, both names, where it came
 * from, how it is played and its colors. The start page and the field that takes a deck to be
 * played show the same line (precon-search-ui.js, core/deck-field.js; styles in import.css). */
window.PreconFace = (() => {
  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  // The card, the colors, the set and the mode of each precon, by the name of its file. They
  // only come with the first search, and without them the names go on being found.
  let faces = null;
  const all = () =>
    (faces ||= fetch("/data/precons-faces.json")
      .then((answer) => (answer.ok ? answer.json() : Promise.reject(Error(answer.status))))
      .then(
        ({ sets, modes, faces }) =>
          (fileName, lang) => {
            const [cover, by, colors, set, mode] = faces[fileName] || [];
            return cover ? { cover, by, colors, set: sets[set], mode: (modes[lang] || modes.en)[mode] } : {};
          },
        () => {
          faces = null;
          return () => ({});
        },
      ));
  // `cards` says how many it has, in words.
  function row({ name, by, set, code, cover, colors, mode }, cards) {
    const button = el("button"),
      art = el("span", null, "imp-art"),
      who = el("span", null, "imp-who"),
      from = el("span", null, "imp-came"),
      signs = el("span", null, "deck-colors");
    button.type = "button";
    if (cover) {
      const image = new Image(146, 204);
      image.alt = "";
      image.decoding = "async";
      image.src = `https://cards.scryfall.io/small/front/${cover[0]}/${cover[1]}/${cover}.jpg`;
      art.append(image);
    }
    who.append(el("strong", name));
    if (by && by !== name) who.append(el("span", by));
    from.append(el("span", set || code), el("span", cards));
    if (colors != null)
      for (const color of (colors || "c").toUpperCase()) {
        const image = new Image(16, 16);
        image.src = CardSymbols.pictureOf(color);
        image.alt = color;
        signs.append(image);
      }
    button.append(art, who, from, el("span", mode, "imp-mode"), signs);
    return button;
  }
  // The last line in sight fades while there are others under it.
  function follow(list) {
    const tell = () => list.classList.toggle("has-more", list.scrollHeight - list.scrollTop - list.clientHeight > 12);
    list.addEventListener("scroll", tell, { passive: true });
    addEventListener("resize", tell);
    return tell;
  }
  return { all, row, follow };
})();
