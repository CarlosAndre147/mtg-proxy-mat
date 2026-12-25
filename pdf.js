"use strict";

/* ============================================================
 * PDF generation: 3 x 3 cards per sheet (4 x 4 on A3), 62 x 87 or
 * 63 x 88 mm each.
 *
 * PdfJob.start({ preview }) works on a copy of the session taken at the
 * click, so the page stays usable; PdfJob.cancel() stops the downloads and
 * the workers. The promise never rejects: it resolves to "done", "cancel"
 * or "error", and the page follows the job through document events:
 *   pdfprogress { sheet, total, phase }  phase: "prepare", "sheets", "save"
 *   pdfdone     { sheets, preview, summary }
 *   pdferror    { message }
 *   pdfcancel
 * ============================================================ */

const loadedScripts = new Map();
function loadScriptOnce(url) {
  if (!loadedScripts.has(url))
    loadedScripts.set(
      url,
      new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = url;
        script.onload = () => resolve();
        script.onerror = () => {
          // The next attempt gets a fresh request.
          script.remove();
          loadedScripts.delete(url);
          reject(new Error(`Could not load ${url}`));
        };
        document.head.append(script);
      }),
    );
  return loadedScripts.get(url);
}
const loadPdfLibrary = () => loadScriptOnce("vendor/jspdf.umd.min.js");

// Rotate a landscape face (split card) back to portrait for printing.
async function rotateToPortrait(dataUrl) {
  const img = await loadDisplayImage(dataUrl);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = img.height;
    canvas.height = img.width;
    const ctx = canvas.getContext("2d");
    ctx.translate(0, canvas.height);
    ctx.rotate(-Math.PI / 2);
    ctx.drawImage(img, 0, 0);
    return canvasJpeg(canvas);
  } finally {
    releaseImage(img);
  }
}

// The regular Magic card back (Scryfall's card_back_id of almost every card)
const CARD_BACK_URL =
  "https://backs.scryfall.io/large/0/a/0aeebaf5-8c7d-4636-9e82-8c27447861f7.jpg";
let cardBackPromise = null;
function cardBackDataUrl() {
  cardBackPromise ||= loadImage(CARD_BACK_URL).then((bmp) => {
    const url = bitmapToDataUrl(bmp);
    bmp.close?.();
    return url;
  });
  cardBackPromise.catch(() => {
    cardBackPromise = null;
  }); // retry next time
  return cardBackPromise;
}

// A preview may stay open while another is generated. Keep its URL valid
// until that window closes, then release the Blob rather than retaining
// every previous PDF for the lifetime of the application.
const pdfPreviewWindows = new Map();
let pdfPreviewSweepTimer = null;
function retainPdfPreview(previewWindow, url) {
  const previous = pdfPreviewWindows.get(previewWindow);
  if (previous) URL.revokeObjectURL(previous);
  pdfPreviewWindows.set(previewWindow, url);
  if (pdfPreviewSweepTimer) return;
  const sweep = () => {
    for (const [tab, blobUrl] of pdfPreviewWindows) {
      if (tab.closed) {
        URL.revokeObjectURL(blobUrl);
        pdfPreviewWindows.delete(tab);
      }
    }
    pdfPreviewSweepTimer = pdfPreviewWindows.size
      ? setTimeout(sweep, 30000)
      : null;
  };
  pdfPreviewSweepTimer = setTimeout(sweep, 30000);
}

// The JPEG for one face and its corner colors. Native scans go through the
// workers; faces painted on the page (translations, split cards) are already
// JPEGs and only need their corners read.
async function prepareFace({ url, card, mode }, signal) {
  if (mode === "native" || mode === "enhanced")
    return prepareScan(url, { enhance: mode === "enhanced", signal });
  return pageScans(async () => {
    const data = mode === "rotated" ? await rotateToPortrait(url) : url;
    const image = await loadDisplayImage(data);
    try {
      return { data, corners: cornerColors(image, pageCanvas) };
    } finally {
      releaseImage(image);
    }
  }, signal);
}

// Prepares `items` in order, keeping at most `ahead` of them started and not
// yet taken: the workers always have something to do and memory holds a few
// compressed files instead of the whole deck.
function createLookahead(items, prepare, ahead) {
  const started = [];
  let next = 0;
  const pump = () => {
    while (next < items.length && started.length < ahead) {
      const pending = prepare(items[next++]);
      pending.catch(() => {}); // reported when it is taken
      started.push(pending);
    }
  };
  pump();
  return async () => {
    const value = await started[0];
    started.shift();
    pump();
    return value;
  };
}

function faceMode(card, rotated) {
  if (card?.nativeFaces) return wantsEnhancement(card) ? "enhanced" : "native";
  return rotated ? "rotated" : "raster";
}

// Draws every sheet and resolves to the jsPDF document.
async function drawPdf(pages, options, { signal, progress }) {
  const withBacks = options.dfc === "duplex";
  const geometry = ProxyCore.layout(options.paper, options.size);
  const { cw: CARD_W, ch: CARD_H, cols: COLS, rows: ROWS } = geometry;
  const { marginX: MARGIN_X, marginY: MARGIN_Y } = geometry;
  const CORNER = 3.2; // mm — matches the ~3 mm card corner radius
  const doc = new window.jspdf.jsPDF({
    unit: "mm",
    format: options.paper || "a4",
  });
  // With card backs, each slot also carries what goes behind it: the card's
  // other face, or the regular Magic card back.
  const cardBack = withBacks ? await cardBackDataUrl() : null;

  // Everything to draw, in drawing order. A face printed several times is
  // prepared and embedded once.
  const faces = new Map();
  const placement = (url, position, card = null, rotated = false) => {
    const mode = faceMode(card, rotated),
      key = `${mode}|${url}`;
    if (!faces.has(key)) faces.set(key, { url, card, mode });
    return {
      key,
      x: MARGIN_X + (position % COLS) * CARD_W,
      y: MARGIN_Y + Math.floor(position / COLS) * CARD_H,
    };
  };
  const sheets = pages.map((page) => ({
    page,
    fronts: page.map((slot, k) =>
      placement(slot.url, slot.position ?? k, slot.card, slot.rotated),
    ),
    // Printed on the other side of the sheet, flipped on the long edge: each
    // column lands mirrored (left ↔ right) behind its card. The grid is
    // centered, so mirrored positions line up exactly.
    backs: withBacks
      ? page.map((slot, k) => {
          const position = slot.position ?? k,
            url = slot.back || cardBack;
          return placement(
            url,
            position - (position % COLS) + COLS - 1 - (position % COLS),
            slot.card.faces[1] === url ? slot.card : null,
          );
        })
      : null,
  }));
  const nextFace = createLookahead(
    [...faces.values()],
    (face) => prepareFace(face, signal),
    2 * (scanWorkers()?.size || 1) + 6,
  );

  const drawCutMarks = () => {
    doc.setDrawColor(150);
    doc.setLineWidth(0.1);
    // 6 mm marks, shortened to stay 4 mm clear of the paper edge (Letter
    // only leaves 9.2 mm above and below the grid, 7.7 mm with 63 x 88 cards)
    const lenX = Math.min(6, MARGIN_X - 4),
      lenY = Math.min(6, MARGIN_Y - 4);
    for (let c = 0; c <= COLS; c++) {
      const x = MARGIN_X + c * CARD_W;
      doc.line(x, MARGIN_Y - lenY, x, MARGIN_Y);
      doc.line(x, MARGIN_Y + ROWS * CARD_H, x, MARGIN_Y + ROWS * CARD_H + lenY);
    }
    for (let r = 0; r <= ROWS; r++) {
      const y = MARGIN_Y + r * CARD_H;
      doc.line(MARGIN_X - lenX, y, MARGIN_X, y);
      doc.line(MARGIN_X + COLS * CARD_W, y, MARGIN_X + COLS * CARD_W + lenX, y);
    }
  };

  // Square off the card's rounded corners so a straight cut looks clean.
  // Every corner takes the sampled border color right next to it, so black
  // borders get black, white borders white, and full-art art blends in.
  const squareCorners = (
    x,
    y,
    cc = {
      tl: [0, 0, 0],
      tr: [0, 0, 0],
      bl: [0, 0, 0],
      br: [0, 0, 0],
    },
  ) => {
    const r = CORNER;
    const fill = (rgb) => doc.setFillColor(rgb[0], rgb[1], rgb[2]);
    fill(cc.tl);
    doc.triangle(x, y, x + r, y, x, y + r, "F");
    fill(cc.tr);
    doc.triangle(x + CARD_W, y, x + CARD_W - r, y, x + CARD_W, y + r, "F");
    fill(cc.bl);
    doc.triangle(x, y + CARD_H, x + r, y + CARD_H, x, y + CARD_H - r, "F");
    fill(cc.br);
    doc.triangle(
      x + CARD_W,
      y + CARD_H,
      x + CARD_W - r,
      y + CARD_H,
      x + CARD_W,
      y + CARD_H - r,
      "F",
    );
  };

  // Thin grey lines between adjacent cards, drawn on top of the images as
  // a cutting guide (the outer edge is covered by the cut marks).
  const drawInnerLines = () => {
    doc.setDrawColor(150);
    doc.setLineWidth(0.1); // ~1px hairline
    for (let c = 1; c < COLS; c++) {
      const x = MARGIN_X + c * CARD_W;
      doc.line(x, MARGIN_Y, x, MARGIN_Y + ROWS * CARD_H);
    }
    for (let r = 1; r < ROWS; r++) {
      const y = MARGIN_Y + r * CARD_H;
      doc.line(MARGIN_X, y, MARGIN_X + COLS * CARD_W, y);
    }
  };

  // jsPDF owns each embedded JPEG after addImage. Retain only its stable
  // alias and four corner colors here, never a second deck of raster data.
  const embedded = new Map();
  const alreadyEmbedded = new Uint8Array(0);
  const place = async ({ key, x, y }) => {
    let face = embedded.get(key),
      data = alreadyEmbedded;
    if (!face) {
      const prepared = await nextFace();
      data = prepared.data;
      face = {
        alias: `proxy-face-${embedded.size}`,
        corners: prepared.corners,
      };
      embedded.set(key, face);
    }
    signal.throwIfAborted();
    // An explicit alias bypasses decoding; the empty typed array also keeps
    // jsPDF from treating a placeholder string as an image URL to fetch.
    doc.addImage(data, "JPEG", x, y, CARD_W, CARD_H, face.alias);
    squareCorners(x, y, face.corners);
    // jsPDF copies each new image synchronously; keep input responsive.
    if (data !== alreadyEmbedded) await yieldToUI();
  };

  for (const [index, sheet] of sheets.entries()) {
    progress(index + 1);
    if (index > 0) doc.addPage();
    for (const slot of sheet.fronts) await place(slot);
    SessionUI.drawPageLegend(
      doc,
      sheet.page,
      geometry,
      index + 1,
      sheets.length,
    );
    if (options.cutLines) {
      drawCutMarks();
      drawInnerLines();
    }
    // No cut lines behind: they could show through a slight misalignment.
    if (sheet.backs) {
      doc.addPage();
      for (const slot of sheet.backs) await place(slot);
    }
    await yieldToUI();
  }
  return doc;
}

window.PdfJob = (() => {
  const QUALITY_WAIT = 8000; // ms given to a scan comparison still running
  let current = null;
  const emit = (name, detail = {}) =>
    document.dispatchEvent(new CustomEvent(name, { detail }));

  // The job works on its own copy of decks and cards; `originals` leads back
  // from each copy to the card on screen.
  function copyDecks(decks, originals) {
    return decks.map((deck) => ({
      ...deck,
      cards: deck.cards.map((card) => {
        const copy = { ...card, faces: [...(card.faces || [])] };
        originals.set(copy, card);
        return copy;
      }),
    }));
  }
  // The comparison of scans may finish after the click. Its result is the
  // same card with a better image, so it still reaches this PDF; any other
  // edit made meanwhile does not.
  function adoptScans(originals) {
    const printId = (card) => card.prints?.[card.printIndex]?.id;
    for (const [copy, card] of originals) {
      const swapped =
        !copy.scanSwap &&
        card.scanSwap?.to === printId(card) &&
        card.scanSwap?.from === printId(copy);
      const soft =
        !copy.scanSoft && card.scanSoft && printId(card) === printId(copy);
      if (swapped || soft)
        for (const key of [
          "prints",
          "printIndex",
          "faces",
          "nativeFaces",
          "lowResScan",
          "scanSwap",
          "scanSoft",
        ])
          copy[key] = card[key];
    }
  }

  async function run(job, preview) {
    const { signal } = job.controller;
    const originals = new Map();
    const options = SessionUI.options();
    const decks = copyDecks(SessionUI.decks(), originals);
    let sheetCount = ProxyCore.buildPages(decks, options).length;
    if (!sheetCount)
      throw Object.assign(Error(t("session.printNoCards")), { plain: true });
    const report = (phase, sheet) => {
      emit("pdfprogress", { sheet, total: sheetCount, phase });
      const tab = job.previewWindow;
      if (!tab) return;
      // Closing the preview tab is giving up on this PDF.
      if (tab.closed) return cancel();
      try {
        tab.document.body.textContent = pdfProgressText({
          sheet,
          total: sheetCount,
          phase,
        });
      } catch {
        // The tab was taken to another page.
      }
    };
    report("prepare", 0);
    const library = loadPdfLibrary();
    library.catch(() => {});
    await Promise.race([
      window.ScanQuality?.settled(QUALITY_WAIT),
      new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(abortError(signal)), {
          once: true,
        }),
      ),
    ]);
    adoptScans(originals);
    await library;
    signal.throwIfAborted();
    const pages = ProxyCore.buildPages(decks, options);
    sheetCount = pages.length;
    const doc = await drawPdf(pages, options, {
      signal,
      progress: (sheet) => report("sheets", sheet),
    });
    report("save", sheetCount);
    // Assembling the file holds the page for a moment; show it first.
    await new Promise((resolve) => setTimeout(resolve, 30));
    signal.throwIfAborted();
    if (preview) {
      const url = URL.createObjectURL(doc.output("blob"));
      retainPdfPreview(job.previewWindow, url);
      job.previewWindow.location.replace(url);
    } else doc.save("proxy_table_session_proxies.pdf");
    return ProxyCore.printingSummary(decks, options);
  }

  function start({ preview = false } = {}) {
    if (current) return current.promise;
    if (SessionUI.hasMissingSelected()) {
      emit("pdferror", { message: t("workbench.resolvePending") });
      return Promise.resolve("error");
    }
    const job = { controller: new AbortController(), previewWindow: null };
    if (preview) {
      // Opened within the click itself, or the browser blocks it.
      const tab = window.open("about:blank", "_blank");
      if (!tab) {
        emit("pdferror", { message: t("workbench.popupBlocked") });
        return Promise.resolve("error");
      }
      tab.opener = null;
      tab.document.title = t("workbench.previewPdf");
      tab.document.body.textContent = t("workbench.preparingPdf");
      job.previewWindow = tab;
    }
    current = job;
    job.promise = run(job, preview).then(
      (summary) => {
        current = null;
        emit("pdfdone", { sheets: summary.sheets, preview, summary });
        return "done";
      },
      (error) => {
        current = null;
        const cancelled = job.controller.signal.aborted;
        // Whatever was still being prepared stops with the job.
        job.controller.abort();
        job.previewWindow?.close();
        if (cancelled) {
          emit("pdfcancel");
          return "cancel";
        }
        console.error(error);
        emit("pdferror", {
          message: error.plain
            ? error.message
            : t("status.pdffail", { msg: error.message }),
        });
        return "error";
      },
    );
    job.promise.then(() => trimScanCache());
    return job.promise;
  }
  function cancel() {
    current?.controller.abort();
  }
  return {
    start,
    cancel,
    get running() {
      return !!current;
    },
  };
})();

function pdfProgressText({ sheet, total, phase }) {
  if (phase === "prepare") return t("pdf.preparing");
  if (phase === "save") return t("pdf.saving");
  return t("status.pdfSheet", { n: sheet, total });
}

/* ------------------------------------------------------------
 * Buttons and progress beside them
 * ---------------------------------------------------------- */

$("generate-btn").addEventListener("click", () => PdfJob.start());
$("preview-pdf").addEventListener("click", () =>
  PdfJob.start({ preview: true }),
);

// The PDF library is only needed here: fetch it when a PDF looks likely.
for (const type of ["pointerover", "focusin"])
  document.addEventListener(type, (event) => {
    if (!event.target.closest?.("#generate-btn, #preview-pdf")) return;
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
    idle(() => loadPdfLibrary().catch(() => {}));
  });

{
  const buttons = () =>
    [$("generate-btn"), $("preview-pdf")].filter((button) => button);
  document.addEventListener("pdfprogress", ({ detail }) => {
    for (const button of buttons()) button.disabled = true;
    if ($("pdf-progress")) $("pdf-progress").hidden = false;
    if ($("pdf-progress-text"))
      $("pdf-progress-text").textContent = pdfProgressText(detail);
    const done = detail.phase === "sheets" ? detail.sheet - 1 : detail.sheet;
    if ($("pdf-progress-bar"))
      $("pdf-progress-bar").style.width =
        Math.round((done / detail.total) * 100) + "%";
  });
  const settle = () => {
    if ($("pdf-progress")) $("pdf-progress").hidden = true;
    window.SessionUI?.updateStats();
  };
  document.addEventListener("pdfcancel", settle);
  document.addEventListener("pdfdone", ({ detail }) => {
    settle();
    window.WorkspaceUI?.pdfGenerated(detail.summary);
  });
  document.addEventListener("pdferror", ({ detail }) => {
    settle();
    setStatus(detail.message, null, true);
  });
}
