/* A precon whose list is already in the page (site/precons.cjs). */
(() => {
  const page = document.querySelector("[data-deck=precon]");
  if (!page) return;
  const versions = [...page.querySelectorAll(".versions input")];
  const cards = [...page.querySelectorAll("[data-part=main] .cards > li")].map((li) => {
    const button = li.querySelector("[data-card]"),
      key = li.closest("[data-type]").dataset.type;
    return {
      ids: (button?.dataset.cards || button?.dataset.card || "").split(" "),
      name: li.querySelector(".card-name").textContent,
      qty: Number(li.querySelector("b")?.textContent) || 1,
      section: key === "commander" ? "commander" : "mainboard",
      type: key === "commander" ? "Creature" : key,
      cost: li.dataset.cost || "",
      value: Number(li.dataset.v),
      colors: li.dataset.colors || "",
      back: !!button && "back" in button.dataset,
    };
  });
  const showList = (n) => DeckView.show({ entries: cards.map(({ ids, ...one }) => ({ ...one, id: ids[n] || ids[0] })) });

  // A deck released more than once swaps its cards, what goes to the table and the date.
  // The chosen printing stays in the address.
  const chosen = () => Math.max(0, versions.findIndex((v) => "#" + v.value === location.hash));
  const showVersion = (n) => {
    const { href, line } = versions[n].dataset;
    versions[n].checked = true;
    // The small copy is of the first printing.
    if (n) page.querySelector(".deck-art .slot-first")?.remove();
    for (const el of page.querySelectorAll(":is(.deck-art, .deck-moves) [data-cards]")) {
      const id = el.dataset.cards.split(" ")[n];
      el.dataset.card = id;
      for (const img of el.querySelectorAll('img[src*="/front/"]')) {
        const src = img.src.replace(/\/.\/.\/[0-9a-f-]{36}/, `/${id[0]}/${id[1]}/${id}`);
        if (src !== img.src) Slots.change(img, src);
      }
    }
    page.querySelector(".deck-say .action").href = href;
    page.querySelector("[data-play]").href = `${href}&play`;
    page.querySelector(".deck-say .deck-from").textContent = line;
    showList(n);
  };
  for (const [n, v] of versions.entries())
    v.addEventListener("change", () => {
      history.replaceState(history.state, "", n ? "#" + v.value : location.pathname + location.search);
      showVersion(n);
    });
  if (!versions.length) return void showList(0);
  addEventListener("hashchange", () => showVersion(chosen()));
  if (chosen() || !versions[0].checked) showVersion(chosen());
  else showList(0);
})();

/* A precon without a page of its own: /precons/deck?id=<file> (site/precon-lists.cjs). */
(() => {
  const page = document.querySelector("[data-deck=file]");
  if (!page) return;
  const $ = (id) => document.getElementById(id),
    { el, say } = DeckView,
    words = JSON.parse($("precon-words").textContent);
  const linkTo = (id) => `${words.deck}?id=${encodeURIComponent(id)}`,
    idHere = () => new URLSearchParams(location.search).get("id") || "";
  const tile = ([id, name, cover, colors, set]) => DeckView.tile({ name, cover, colors, set, href: linkTo(id) });
  function versions({ versions = [], version }) {
    const box = $("deck-versions");
    box.hidden = !versions.length;
    if (box.hidden) return;
    box.firstElementChild.textContent = versions[0].n ? words.variation : words.version;
    box.lastElementChild.replaceChildren(
      ...versions.map((one, i) => {
        const input = Object.assign(el("input"), { type: "radio", name: "version", checked: i === version });
        input.addEventListener("change", () => {
          history.replaceState(history.state, "", linkTo(one.id));
          open(one.id);
        });
        const year = one.set?.includes(one.year) ? "" : one.year;
        const label = el("label", "", input, one.n || [one.set, year].filter(Boolean).join(", "));
        if (i !== version) label.dataset.needs = "site";
        return label;
      }),
    );
  }
  function trouble(text, ...ways) {
    page.classList.add("is-out");
    $("room").hidden = true;
    $("deck-open-word").hidden = false;
    $("deck-open-word").replaceChildren(el("p", "", text), ...ways);
  }
  let asked = 0;
  async function open(id) {
    const mine = ++asked;
    let file;
    try {
      const response = await fetch(`/data/precons/${encodeURIComponent(id)}.json`);
      if (response.status === 404) return trouble(words.gone, Object.assign(el("a", "", say("toPrecons")), { href: $("deck-back").href }));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      file = await response.json();
    } catch {
      if (mine !== asked) return;
      Reconnect.doubt();
      const again = DeckView.button("keycap", words.retry);
      again.dataset.needs = "site";
      again.addEventListener("click", () => {
        page.classList.remove("is-out");
        $("deck-open-word").hidden = true;
        $("room").hidden = false;
        open(id);
      });
      trouble(Limits.isOut("site") ? Limits.words() : words.down, again);
      return Reconnect.waits(again);
    }
    if (mine !== asked) return;
    // A Commander deck has a page of its own.
    if (file.page?.slug) return void location.replace(words.deck.replace(/deck$/, file.page.slug));
    const about = file.page || { name: file.name },
      [modeName, modePath] = words.modes[about.mode] || [],
      n = file.cards.reduce((sum, one) => sum + (one.section === "sideboard" ? 0 : one.qty), 0);
    document.title = about.name + " | Proxy Mat";
    $("deck-title").textContent = about.name;
    if (modeName) Object.assign($("deck-back"), { href: modePath, textContent: modeName });
    if (modeName) $("deck-mode").href = modePath;
    $("deck-leads").replaceChildren(...(about.colors !== undefined ? [DeckView.symbols(about.colors), el("span", "", about.set)] : []));
    $("deck-facts").replaceChildren(...(about.kind && !about.set.startsWith(about.kind) && about.kind !== modeName ? [Object.assign(el("span", "", about.kind), { lang: "en" })] : []));
    $("deck-from").replaceChildren(
      el("span", "", words.cards.replace("{n}", n)),
      ...(about.date ? [el("span", "", DeckView.day.format(new Date(about.date + "T12:00:00Z")))] : []),
    );
    $("deck-to-table").href = `${words.home}#precon=${encodeURIComponent(id)}`;
    page.querySelector("[data-play]").href = `${$("deck-to-table").href}&play`;
    versions(about);
    if (about.cover) DeckView.art(page.querySelector(".deck-art"), [{ id: about.cover }]);
    DeckView.more((about.others || []).map(tile));
    const read = (cards, section) =>
      (cards || []).map(({ name, qty, set, cn, ...one }) => ({ name, qty, section: section || one.section, print: { set, cn } }));
    await DeckView.show({ entries: read(file.cards), tokens: read(file.tokens, "token"), cover: about.cover });
  }
  open(idHere());
})();
