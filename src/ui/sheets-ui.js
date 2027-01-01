/* The table in sheets: the pages the PDF is drawn from, laid on the mat at the
 * scale of everything else, with the cut marks, the legend and the ruler. */
window.SheetsUI = (() => {
  const C = ProxyCore,
    SVG = "http://www.w3.org/2000/svg",
    KEY = "proxy-mat-deck-view",
    section = $("deck-section"),
    view = $("sheet-view"),
    note = $("sheet-note"),
    buttons = [...section.querySelectorAll("[data-deck-view]")],
    review = document.querySelector(".review-workspace");
  let mode = "cards",
    drawn = "", // what the sheets on the screen were made from
    shownDeck = null,
    opened = null; // the card whose dialog was opened from a sheet
  try {
    const kept = sessionStorage.getItem(KEY);
    if (kept === "sheets" || kept === "history") mode = kept;
  } catch {
    /* private mode */
  }

  /* ---- What jsPDF would draw, as SVG ---- */

  let ruler = null;
  const textWidth = (text, size) => {
    ruler ||= document.createElement("canvas").getContext("2d");
    ruler.font = "100px Helvetica, Arial, sans-serif";
    return (ruler.measureText(text).width / 100) * size;
  };
  // Stands in for the jsPDF document, so the legend and the ruler here come
  // from the very functions that put them on the PDF. Sizes are millimetres,
  // as there; type comes in points.
  function sketch(svg) {
    const tone = (r, g, b) => `rgb(${r},${g ?? r},${b ?? r})`,
      lines = new Map();
    let size = 2,
      ink = tone(0),
      stroke = tone(0),
      width = 0.1;
    const add = (tag, attributes, text) => {
      const el = document.createElementNS(SVG, tag);
      for (const [key, value] of Object.entries(attributes))
        el.setAttribute(key, value);
      if (text != null) el.textContent = text;
      svg.append(el);
    };
    const n = (value) => +value.toFixed(3);
    return {
      setFont() {},
      setFillColor() {},
      setFontSize: (points) => (size = points * 0.3528),
      setTextColor: (...rgb) => (ink = tone(...rgb)),
      setDrawColor: (...rgb) => (stroke = tone(...rgb)),
      setLineWidth: (mm) => (width = mm),
      line(x1, y1, x2, y2) {
        const key = `${stroke}|${width}`;
        lines.set(
          key,
          (lines.get(key) || "") + `M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}`,
        );
      },
      rect: (x, y, w, h) =>
        add("rect", {
          x: n(x),
          y: n(y),
          width: n(w),
          height: n(h),
          fill: "none",
          stroke,
          "stroke-width": width,
        }),
      text: (text, x, y, { align } = {}) =>
        add(
          "text",
          {
            x: n(x),
            y: n(y),
            fill: ink,
            "font-size": n(size),
            "text-anchor": { center: "middle", right: "end" }[align] || "start",
          },
          text,
        ),
      splitTextToSize(text, max) {
        const rows = [];
        let row = "";
        for (const word of String(text).split(" ")) {
          const longer = row ? row + " " + word : word;
          if (row && textWidth(longer, size) > max) {
            rows.push(row);
            row = word;
          } else row = longer;
        }
        return row ? [...rows, row] : rows;
      },
      // Lines of one pen go together.
      end() {
        for (const [key, d] of lines) {
          const [color, pen] = key.split("|");
          add("path", { d, fill: "none", stroke: color, "stroke-width": pen });
        }
      },
    };
  }
  // The same marks pdf.js draws: 6 mm outside every line of the grid, kept
  // 4 mm clear of the edge of the paper, and hairlines between the cards.
  function cutMarks(doc, g) {
    doc.setDrawColor(150);
    doc.setLineWidth(0.1);
    const lenX = Math.min(6, g.marginX - 4),
      lenY = Math.min(6, g.marginY - 4),
      right = g.marginX + g.cols * g.cw,
      bottom = g.marginY + g.rows * g.ch;
    for (let c = 0; c <= g.cols; c++) {
      const x = g.marginX + c * g.cw;
      doc.line(x, g.marginY - lenY, x, g.marginY);
      doc.line(x, bottom, x, bottom + lenY);
      if (c && c < g.cols) doc.line(x, g.marginY, x, bottom);
    }
    for (let r = 0; r <= g.rows; r++) {
      const y = g.marginY + r * g.ch;
      doc.line(g.marginX - lenX, y, g.marginX, y);
      doc.line(right, y, right + lenX, y);
      if (r && r < g.rows) doc.line(g.marginX, y, right, y);
    }
  }

  /* ---- The sheets ---- */

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const slots = new WeakMap(); // button of a place -> what is printed there
  const pending = new WeakMap(); // sheet -> its images and their addresses
  const watch = () =>
    new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          for (const [img, url] of pending.get(entry.target) || [])
            if (entry.isIntersecting) showImageSource(img, url);
            else dropImageSource(img);
      },
      { root: Screens.page.matches ? null : review, rootMargin: "700px 0px" },
    );
  let near = watch();
  Screens.page.addEventListener("change", () => {
    near.disconnect();
    near = watch();
    for (const figure of view.querySelectorAll(".pdf-sheet")) near.observe(figure);
  });
  const faceOf = (slot) => Math.max(0, slot.card.faces.indexOf(slot.url));
  const signature = (page, options, number, total, many) =>
    JSON.stringify([
      options.paper,
      options.size,
      options.cutLines,
      number,
      total,
      many,
      uiLang,
      page.map((slot) => [
        slot.position,
        slot.deckNumber,
        slot.deckTitle,
        slot.rotated,
        cardPreviewUrl(slot.card, faceOf(slot)),
      ]),
    ]);
  function sheet(page, g, options, number, total, many) {
    const figure = el("figure", "pdf-sheet"),
      caption = el("figcaption"),
      paper = el("div", "pdf-page"),
      svg = document.createElementNS(SVG, "svg"),
      images = [];
    figure.dataset.sheet = number;
    figure.dataset.decks = [...new Set(page.map((slot) => slot.deckId))].join(
      " ",
    );
    caption.append(el("b", "", t("sheets.caption", { n: number, total })));
    if (many)
      caption.append(
        el(
          "span",
          "",
          new Intl.ListFormat(uiLangEntry(uiLang).tag).format([
            ...new Set(page.map((slot) => slot.deckTitle)),
          ]),
        ),
      );
    for (const [index, slot] of page.entries()) {
      const at = slot.position ?? index,
        place = el("button", "pdf-slot"),
        img = el("img");
      place.type = "button";
      tintFor(place, slot.card);
      place.classList.toggle("turned", !!slot.rotated);
      place.style.left = ((g.marginX + (at % g.cols) * g.cw) / g.w) * 100 + "%";
      place.style.top =
        ((g.marginY + Math.floor(at / g.cols) * g.ch) / g.h) * 100 + "%";
      place.setAttribute("aria-label", CustomArt.nameOf(slot.card));
      img.alt = "";
      img.decoding = "async";
      img.draggable = false;
      // A card of two faces has each one in its own place.
      place.append(
        img,
        fillFindNames(
          el("span"),
          slot.card,
          slot.card.faces.length > 1 ? faceOf(slot) : null,
        ),
      );
      paper.append(place);
      slots.set(place, slot);
      images.push([img, cardPreviewUrl(slot.card, faceOf(slot))]);
    }
    svg.setAttribute("viewBox", `0 0 ${g.w} ${g.h}`);
    svg.setAttribute("aria-hidden", "true");
    const doc = sketch(svg);
    if (number === 1) PrintRuler.onSheet(doc, g);
    drawPageLegend(doc, page, g, number, total);
    if (options.cutLines) cutMarks(doc, g);
    doc.end();
    paper.append(svg);
    figure.append(caption, paper);
    pending.set(figure, images);
    near.observe(figure);
    return figure;
  }
  function render(decks = SessionUI.decks(), activeId) {
    const active =
      decks.find((d) => d.id === activeId) || SessionUI.activeDeck();
    // A deck on its way is looked at card by card.
    if (window.DeckGhost?.isOpen() && mode !== "cards") setMode("cards", false);
    if (mode === "history" && !window.HistoryUI?.available) mode = "cards";
    section.classList.toggle("off-cards", mode !== "cards");
    window.HistoryUI?.render(mode === "history" ? active : null);
    for (const button of buttons)
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.deckView === mode),
      );
    view.hidden = note.hidden = mode !== "sheets";
    if (mode !== "sheets") {
      if (drawn) {
        near.disconnect();
        view.replaceChildren();
        drawn = "";
      }
      shownDeck = active?.id;
      return;
    }
    const options = SessionUI.options(),
      g = C.layout(options.paper, options.size),
      pages = C.buildPages(decks, options),
      many = decks.filter((d) => d.selected !== false).length > 1,
      inPdf =
        active && pages.some((p) => p.some((s) => s.deckId === active.id));
    note.hidden = inPdf || !active;
    note.textContent = inPdf
      ? ""
      : t(active?.selected === false ? "sheets.deckOut" : "sheets.noCards");
    view.style.setProperty("--w", g.w);
    view.style.setProperty("--h", g.h);
    view.style.setProperty("--cw", g.cw);
    view.style.setProperty("--ch", g.ch);
    // Only the sheets that changed are made again.
    const before = new Map(
        [...view.children].map((figure) => [figure.dataset.made, figure]),
      ),
      focused = slots.get(document.activeElement),
      next = pages.map((page, index) => {
        const made = signature(page, options, index + 1, pages.length, many),
          known = before.get(made);
        if (known) {
          before.delete(made);
          return known;
        }
        const figure = sheet(page, g, options, index + 1, pages.length, many);
        figure.dataset.made = made;
        return figure;
      });
    for (const gone of before.values()) near.unobserve(gone);
    const made = next.map((figure) => figure.dataset.made).join("\n");
    if (made !== drawn) {
      view.replaceChildren(...next);
      drawn = made;
      if (focused) slotOf(focused.card)?.focus({ preventScroll: true });
    }
    if (active && shownDeck !== active.id) {
      // Another deck was picked in the list: its first sheet comes up.
      if (shownDeck != null) reach(active.id);
      shownDeck = active.id;
    }
  }
  // The first sheets in numbers, for the next time the table is drawn (table-sketch.js).
  function outline(decks) {
    if (mode !== "sheets") return null;
    const options = SessionUI.options(),
      g = C.layout(options.paper, options.size),
      pages = C.buildPages(decks, options);
    return {
      layout: [g.w, g.h, g.cw, g.ch, g.cols, g.marginX, g.marginY],
      filled: pages.slice(0, 6).map((page) => page.length),
      total: pages.length,
    };
  }
  const slotOf = (card) =>
    [...view.querySelectorAll(".pdf-slot")].find(
      (place) => slots.get(place)?.card === card,
    );
  function reach(deckId) {
    const first = view.querySelector(`.pdf-sheet[data-decks~="${deckId}"]`);
    if (!first) return;
    const bar = section.querySelector(".deck-bar").getBoundingClientRect();
    // The pane scrolls on wide screens, the page on small ones.
    const pane = review.scrollHeight > review.clientHeight + 1,
      top = first.getBoundingClientRect().top - bar.bottom;
    if (pane) review.scrollTop += top;
    else scrollBy(0, top);
  }
  function setMode(next, draw = true) {
    if (next === mode) return;
    mode = next;
    try {
      sessionStorage.setItem(KEY, mode);
    } catch {
      /* private mode */
    }
    if (!draw) return;
    render(SessionUI.decks(), SessionUI.activeDeck()?.id);
    const bar = section.querySelector(".deck-bar").getBoundingClientRect(),
      top = section.getBoundingClientRect().top;
    // Back to the first row, unless it is already in sight.
    if (review.scrollHeight > review.clientHeight + 1) review.scrollTop = 0;
    else if (top < 0 || bar.top <= 0) scrollBy(0, top);
  }
  for (const button of buttons)
    button.addEventListener("click", () => setMode(button.dataset.deckView));
  view.addEventListener("click", (e) => {
    const slot = slots.get(e.target.closest(".pdf-slot"));
    if (!slot) return;
    if (SessionUI.activeDeck()?.id !== slot.deckId) {
      shownDeck = slot.deckId; // stay on this sheet
      SessionUI.switchDeck(slot.deckId);
    }
    opened = slot.card;
    window.CardDetail?.open(slot.card);
  });
  // The dialog gives the focus back to the tile of the grid, hidden here.
  $("card-dialog")?.addEventListener("close", () => {
    const card = opened;
    opened = null;
    if (card && mode === "sheets")
      setTimeout(() => slotOf(card)?.focus({ preventScroll: true }));
  });
  document.addEventListener("uilangchange", () => render());
  // One sheet to look at, with the very images that went into the PDF
  // (proof-ui.js). Resolves once they can be seen, or after a short wait.
  const blobs = new Set(), // addresses made here, given back with the sheet
    own = (blob) => {
      const url = URL.createObjectURL(blob);
      blobs.add(url);
      return url;
    };
  function loose(page, options, number, total) {
    const figure = sheet(
      page,
      C.layout(options.paper, options.size),
      options,
      number,
      total,
      false,
    );
    near.unobserve(figure);
    figure.querySelector(".pdf-page").inert = true;
    return figure;
  }
  // The same sheet while its images are not known.
  function blank(...about) {
    const paper = loose(...about).querySelector(".pdf-page");
    paper.querySelectorAll(".pdf-slot").forEach(Slots.wait);
    return paper;
  }
  // `put` gets the sheet at once, to be seen while its images come.
  async function picture(page, options, number, total, sources = [], put = null) {
    const figure = loose(page, options, number, total),
      paper = figure.querySelector(".pdf-page"),
      images = pending
        .get(figure)
        .map(([img], index) => [
          img,
          sources[index] ? own(sources[index]) : page[index].url,
        ]);
    pending.set(paper, images);
    put?.(paper);
    for (const [img, url] of images) {
      showImageSource(img, url);
      // The page only hears of images that are already in it.
      if (put) continue;
      img.addEventListener("load", () => {
        img.classList.add("is-loaded", "is-instant");
        Slots.end(img.parentElement);
      });
      img.addEventListener("error", () => Slots.end(img.parentElement));
    }
    await Promise.race([
      Promise.all(images.map(([img]) => img.decode().catch(() => {}))),
      new Promise((done) => setTimeout(done, 1500)),
    ]);
    return paper;
  }
  function discard(paper) {
    for (const [img, url] of pending.get(paper) || []) {
      dropImageSource(img);
      if (url.startsWith("blob:") && blobs.delete(url))
        URL.revokeObjectURL(url);
    }
    paper.remove();
  }
  return { render, outline, mode: () => mode, show: setMode, sketch, blank, picture, discard };
})();
