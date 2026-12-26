/* Around the PDF. Before it: all of the decks or only what changed since the
 * last one. After it: what to set in the program that prints, and the ruler
 * that tells whether it worked. */
window.ReadyUI = (() => {
  const dialog = $("pdf-ready-dialog"),
    offer = $("changed-offer"),
    only = $("changed-download"),
    paperName = (paper) => paper.toUpperCase();
  // The names of the options are those of each program, read in its own
  // translation files; where they could not be read, the option is described.
  function program() {
    const ua = navigator.userAgent;
    if (/Android|Mobile|iPhone|iPad/.test(ua)) return "other";
    if (/Edg\//.test(ua)) return "edge";
    if (/Firefox\//.test(ua)) return "firefox";
    return /Chrome\//.test(ua) && !/OPR\//.test(ua) ? "chrome" : "other";
  }
  let made = null; // the PDF the dialog talks about
  function fill() {
    if (!made) return;
    $("ready-title").textContent = plural(
      made.only ? "ready.titleChanged" : "ready.title",
      made.sheets,
      { n: made.sheets, paper: paperName(made.paper) },
    );
    $("ready-program").textContent = t("ready." + program());
    $("ready-guide").href =
      (uiLang === "en" ? "" : "/" + uiLang) + "/guide#print-at-100";
  }
  // The ruler as the PDF prints it, drawn by the function that prints it.
  function drawRuler() {
    const svg = $("ready-scale");
    if (svg.childElementCount || !window.SheetsUI) return;
    const g = ProxyCore.layout("a4", "card"),
      doc = SheetsUI.sketch(svg),
      at = PrintRuler.onSheet(doc, g);
    doc.end();
    svg.setAttribute("viewBox", `${at.x - 6} ${at.y - 4} 118 8`);
  }
  // Whoever closes the offer does not see it again until the next PDF.
  const ignoredKey = "proxy-table-changes-ignored";
  let ignored = 0;
  try {
    ignored = +localStorage.getItem(ignoredKey) || 0;
  } catch {}
  $("changed-ignore").addEventListener("click", () => {
    ignored = SessionUI.changedSincePdf()?.since || 0;
    try {
      localStorage.setItem(ignoredKey, ignored);
    } catch {}
    render();
    $("generate-btn").focus();
  });
  function render() {
    const changed = SessionUI.changedSincePdf?.() ?? null,
      some = !!changed?.cards;
    offer.hidden = !changed || (some && changed.since <= ignored);
    $("changed-ignore").hidden = !some;
    // Something to act on is a slip of paper; nothing to do is one line.
    offer.classList.toggle("notice", some);
    only.hidden = !some;
    only.disabled = $("generate-btn").disabled;
    $("changed-text").textContent = !changed
      ? ""
      : some
        ? plural("ready.changed", changed.cards, {
            n: changed.cards,
            sheets: plural("main.sheets", changed.sheets, {
              n: changed.sheets,
            }),
          })
        : t("ready.unchanged");
    const paper = SessionUI.options().paper || "a4",
      link = $("test-sheet-link");
    link.href = `/files/test-sheet-${paper}.pdf`;
    link.download = ProxyCore.fileName(
      t("file.test", { paper: paperName(paper) }),
      "pdf",
    );
  }
  only.addEventListener("click", () => {
    if (!PdfJob.running) PdfJob.start({ only: "changed" });
  });
  $("ready-again").addEventListener("click", () => {
    const again = made?.only ? "changed" : "";
    dialog.close();
    if (!PdfJob.running) PdfJob.start({ only: again });
  });
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  document.addEventListener("pdfdone", (e) => {
    render();
    // The preview is a window of its own (proof-ui.js).
    if (e.detail?.preview) return;
    made = {
      sheets: e.detail.sheets,
      only: e.detail.only === "changed",
      paper: SessionUI.options().paper,
    };
    fill();
    drawRuler();
    if (!dialog.open) dialog.showModal();
  });
  document.addEventListener("deckhistorychange", render);
  document.addEventListener("uilangchange", () => {
    fill();
    render();
  });
  return { render };
})();
