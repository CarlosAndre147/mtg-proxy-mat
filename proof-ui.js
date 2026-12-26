/* The PDF before it is saved. While it is made, each sheet falls on the pile
 * with its cards; then the file itself opens in the same place. */
(() => {
  const dialog = $("proof-dialog"),
    stage = $("proof-stage"),
    pile = $("proof-pile"),
    frame = $("proof-frame"),
    save = $("proof-save"),
    visit = $("proof-open"),
    KEPT = 4, // sheets left in sight under the last one
    REST = 170, // ms between two falls; faster than this only the last falls
    LEAN = [-1.1, 0.8, -0.4, 1.3, -0.8, 0.5];
  // Phones show only the first page of a PDF inside a page, or none.
  const inside =
    navigator.pdfViewerEnabled &&
    !/iPhone|iPad|Android/.test(navigator.userAgent) &&
    !(/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  let file = null, // { name, url, taken, … } once it is made
    pages = [],
    images = new Map(), // sheet -> the images the PDF got for it
    fell = 0,
    waiting = 0,
    timer = 0,
    top = 0, // number of the sheet on top
    round = 0; // a sheet of a preview already closed has no place

  async function drop(number) {
    waiting = 0;
    fell = performance.now();
    if (!pages[number - 1]) return;
    const mine = round,
      sheet = await SheetsUI.picture(
        pages[number - 1],
        SessionUI.options(),
        number,
        pages.length,
        images.get(number),
      );
    for (const n of images.keys()) if (n > 1 && n <= number) images.delete(n);
    if (mine !== round || number < top) return SheetsUI.discard(sheet);
    top = number;
    sheet.style.setProperty("--lean", LEAN[number % LEAN.length] + "deg");
    pile.append(sheet);
    while (pile.childElementCount > KEPT)
      SheetsUI.discard(pile.firstElementChild);
  }
  function next(number) {
    if (number < 1) return;
    const wait = REST - (performance.now() - fell);
    if (waiting || wait > 0) {
      waiting = number;
      timer ||= setTimeout(
        () => {
          timer = 0;
          if (waiting) drop(waiting);
        },
        Math.max(0, wait),
      );
    } else drop(number);
  }
  function clear() {
    clearTimeout(timer);
    timer = waiting = fell = top = 0;
    round++;
    for (const sheet of [...pile.children]) SheetsUI.discard(sheet);
    frame.removeAttribute("src");
    if (file) URL.revokeObjectURL(file.url);
    file = null;
    pages = [];
    images.clear();
  }
  function open() {
    clear();
    const options = SessionUI.options(),
      decks = SessionUI.decks(),
      g = ProxyCore.layout(options.paper, options.size);
    pages = ProxyCore.buildPages(decks, options);
    for (const [name, value] of [
      ["--w", g.w],
      ["--h", g.h],
      ["--cw", g.cw],
      ["--ch", g.ch],
    ])
      stage.style.setProperty(name, value);
    $("proof-name").textContent = SessionUI.pdfName(
      decks.filter((d) => pages.some((p) => p.some((s) => s.deckId === d.id))),
    ).replace(/\.pdf$/, "");
    // The first sheet waits blank until its cards are on it.
    const blank = document.createElement("div");
    blank.className = "pdf-page";
    pile.append(blank);
    dialog.dataset.state = "making";
    save.disabled = true;
    frame.hidden = visit.hidden = true;
    dialog.showModal();
  }
  document.addEventListener("pdfprogress", ({ detail }) => {
    if (!detail?.preview) return;
    if (!dialog.open) open();
    const { sheet, total, phase } = detail,
      done = phase === "save" ? 1 : total ? Math.max(0, sheet - 1) / total : 0;
    $("proof-text").textContent = t("main.pdf." + phase, { n: sheet, total });
    $("proof-bar").style.transform = `scaleX(${done})`;
    // A sheet falls when it is done: when the next begins, or at the end.
    if (phase === "sheets") next(sheet - 1);
    else if (phase === "save") next(sheet);
  });
  document.addEventListener("pdfsheet", ({ detail }) => {
    if (dialog.open) images.set(detail.sheet, detail.images);
  });
  document.addEventListener("pdfdone", ({ detail }) => {
    if (!detail?.preview || !dialog.open) return;
    file = { ...detail, url: URL.createObjectURL(detail.blob) };
    dialog.dataset.state = "ready";
    $("proof-text").textContent = plural("main.sheets", file.sheets, {
      n: file.sheets,
    });
    save.disabled = false;
    save.focus();
    visit.href = file.url;
    visit.hidden = inside;
    // The first sheet stays on top: the last one may hold a single card.
    if (!inside) {
      round++;
      SheetsUI.picture(
        pages[0],
        SessionUI.options(),
        1,
        pages.length,
        images.get(1),
      ).then(
        (sheet) => (file ? pile.append(sheet) : SheetsUI.discard(sheet)),
      );
      return;
    }
    frame.title = file.name;
    frame.addEventListener("load", () => (frame.hidden = false), {
      once: true,
    });
    frame.hidden = false;
    frame.src = file.url + "#view=FitH";
  });
  for (const type of ["pdferror", "pdfcancel"])
    document.addEventListener(type, () => dialog.open && dialog.close());
  save.addEventListener("click", () => {
    if (!file) return;
    const { sheets, summary, only, name, url, taken } = file,
      link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    taken();
    // The address has to outlive the click that saves it.
    file = null;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    dialog.close();
    document.dispatchEvent(
      new CustomEvent("pdfdone", {
        detail: { sheets, summary, only, preview: false },
      }),
    );
  });
  $("proof-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    // Closing it while the PDF is made is giving up on it.
    if (dialog.dataset.state === "making") window.PdfJob?.cancel();
    dialog.dataset.state = "";
    clear();
    // After what the page does with the focus when a PDF is given up.
    setTimeout(() => $("preview-pdf").focus({ preventScroll: true }));
  });
})();
