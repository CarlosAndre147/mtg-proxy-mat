"use strict";

/* ============================================================
 * PDF generation: 3 x 3 cards per sheet (4 x 4 on A3), 62 x 87 or
 * 63 x 88 mm each.
 *
 * PdfJob.start({ preview, only }) works on a copy of the session taken at the
 * click, so the page stays usable; PdfJob.cancel() stops the downloads and
 * the workers. The promise never rejects: it resolves to "done", "cancel"
 * or "error", and the page follows the job through document events:
 *   pdfprogress { sheet, total, phase }  phase: "prepare", "sheets", "save"
 *   pdfdone     { sheets, preview, only, summary }
 * With only: "changed", the file holds just what the last one did not.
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
          reject(
            Object.assign(new Error(`Could not load ${url}`), {
              network: true,
              script: true,
            }),
          );
        };
        document.head.append(script);
      }),
    );
  return loadedScripts.get(url);
}
const loadPdfLibrary = () => loadScriptOnce("/vendor/jspdf.umd.min.js");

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

// The JPEG for one face and its corner colors. Native scans go through the
// workers; faces painted on the page (translations, split cards) are already
// JPEGs and only need their corners read.
async function prepareFace({ url, card, mode }, signal) {
  if (mode === "native") return prepareScan(url, { signal });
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
  if (card?.nativeFaces) return "native";
  return rotated ? "rotated" : "raster";
}

// Draws every sheet and resolves to the jsPDF document.
async function drawPdf(pages, options, { signal, progress, onSheet }) {
  const withBacks = options.dfc === "duplex";
  const geometry = ProxyCore.layout(options.paper, options.size);
  const { cw: CARD_W, ch: CARD_H, cols: COLS, rows: ROWS } = geometry;
  const { marginX: MARGIN_X, marginY: MARGIN_Y } = geometry;
  const CORNER = 3.2; // mm — matches the ~3 mm card corner radius
  const doc = new window.jspdf.jsPDF({
    unit: "mm",
    format: options.paper || "a4",
    orientation: geometry.w > geometry.h ? "landscape" : "portrait",
  });
  // Asks the print dialog to open at actual size instead of fit to page.
  doc.viewerPreferences({ PrintScaling: "None" });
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
    (face) =>
      prepareFace(face, signal).catch((error) => {
        if (!signal.aborted) error.card = face.card;
        throw error;
      }),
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
  // The preview shows the images that went into the file. Those of the last
  // sheets are enough; a card repeated far later is asked for by address.
  const VIEWS = 60,
    views = new Map();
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
      if (onSheet && data?.length && typeof data !== "string") {
        views.set(key, new Blob([data], { type: "image/jpeg" }));
        if (views.size > VIEWS) views.delete(views.keys().next().value);
      }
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
    else PrintRuler.onSheet(doc, geometry);
    for (const slot of sheet.fronts) await place(slot);
    onSheet?.(
      index + 1,
      // A turned card is stored upright; on screen its own image is turned.
      sheet.fronts.map(({ key }) =>
        key.startsWith("rotated|") ? null : views.get(key),
      ),
    );
    drawPageLegend(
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
      if (copy.backPrint?.id !== card.backPrint?.id) continue;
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

  async function run(job, preview, only) {
    const { signal } = job.controller;
    // Decks just opened may still be getting the person's pictures, and a card
    // whose scan did not come before gets another chance. Otherwise
    // the decks are copied right away, before anybody can change them.
    CustomArtDecks.settle(SessionUI.decks());
    const painting = CustomArtDecks.settled();
    if (painting) {
      await painting;
      signal.throwIfAborted();
    }
    const originals = (job.originals = new Map());
    const options = SessionUI.options();
    const left = DeckHistory.missing(SessionUI.decks(), options);
    const decks = copyDecks(
      only === "changed" ? left.decks : SessionUI.decks(),
      originals,
    );
    let pages = ProxyCore.buildPages(decks, options),
      sheetCount = pages.length;
    if (!sheetCount) throw Error(t("session.printNoCards"));
    const nameOf = () =>
      SessionUI.pdfName(
        decks.filter((deck) =>
          pages.some((page) => page.some((slot) => slot.deckId === deck.id)),
        ),
        only === "changed",
      );
    if (!preview) keep(job, { pages, decks, options, left, only, name: nameOf() });
    const report = (phase, sheet) => {
      emit("pdfprogress", { sheet, total: sheetCount, phase, preview });
      if (job.load) Loads.step(job.load.id, phase === "save" ? 1 : Math.max(0, sheet - 1) / sheetCount);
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
    pages = ProxyCore.buildPages(decks, options);
    sheetCount = pages.length;
    const doc = await drawPdf(pages, options, {
      signal,
      progress: (sheet) => report("sheets", sheet),
      onSheet: preview
        ? (sheet, images) => emit("pdfsheet", { sheet, images })
        : null,
    });
    report("save", sheetCount);
    // Assembling the file holds the page for a moment; show it first.
    await new Promise((resolve) => setTimeout(resolve, 30));
    signal.throwIfAborted();
    const name = nameOf();
    // The program that opens it shows this instead of an address.
    doc.setProperties?.({ title: name.replace(/\.pdf$/, "") });
    const summary = ProxyCore.printingSummary(decks, options);
    const taken = () => SessionUI.pdfMade?.(left, summary, only === "changed");
    // Looking at a PDF is not having it on paper: it counts when it is saved.
    if (preview) return { summary, name, blob: doc.output("blob"), taken };
    doc.save(name);
    taken();
    return { summary };
  }

  // Written down (core/loads.js), a PDF goes on in the next page of the site when the
  // person leaves this one (worker/load-worker.js). Not in a browser without workers
  // that draw: there the person is asked before leaving.
  const canGoOn = () =>
    !!window.Loads &&
    !!navigator.locks &&
    typeof OffscreenCanvas === "function" &&
    typeof indexedDB !== "undefined";
  let lost = null; // the load of the last one, when the connection failed
  function keep(job, { pages, decks, options, left, only, name }) {
    if (!canGoOn()) return;
    if (lost) Loads.end(lost);
    lost = null;
    job.id = crypto.randomUUID();
    const summary = ProxyCore.printingSummary(decks, options),
      load = Loads.add({ id: job.id, kind: "pdf", title: name.replace(/\.pdf$/, ""), n: summary.sheets, only });
    job.load = load;
    job.summary = summary;
    Loads.hold(load.id, () => job.promise, { isTied: true });
    // Each picture once, whatever the number of copies.
    const faces = new Map(),
      cards = new Map(),
      face = (url) => {
        if (url && !faces.has(url)) faces.set(url, faces.size);
        return url ? faces.get(url) : null;
      },
      cardOf = (card) => {
        if (!cards.has(card))
          cards.set(card, { name: card.name, nativeFaces: !!card.nativeFaces, faces: card.faces.map(face) });
        return cards.get(card);
      };
    const sheets = pages.map((page) =>
      page.map((slot) => ({ ...slot, card: cardOf(slot.card), url: face(slot.url), back: face(slot.back) })),
    );
    Loads.keep(load.id, {
      sheets,
      faces: [...faces.keys()],
      options,
      name,
      made: { left: DeckHistory.leftAsPaper(left), summary, only: only === "changed" },
    }).then(
      () => (job.isKept = true),
      (error) => console.warn("PDF:", error),
    );
  }
  addEventListener("beforeunload", (e) => {
    if (!current || current.preview || current.isKept) return;
    e.preventDefault();
    e.returnValue = "";
  });
  window.Loads?.watch((load, before) => {
    if (!load && before && before.id === current?.id) cancel();
  });

  function start({ preview = false, only = "" } = {}) {
    if (current) return current.promise;
    if (SessionUI.hasMissingSelected()) {
      emit("pdferror", { message: t("workbench.resolvePending") });
      return Promise.resolve("error");
    }
    const job = { controller: new AbortController(), preview };
    current = job;
    job.promise = run(job, preview, only).then(
      ({ summary, ...file }) => {
        current = null;
        if (job.load) Loads.end(job.load.id);
        emit("pdfdone", {
          sheets: summary.sheets,
          preview,
          only,
          summary,
          ...file,
        });
        return "done";
      },
      async (error) => {
        // Leaving the page breaks its downloads, and is not a failure of the PDF.
        if (error.network && !job.controller.signal.aborted) await sleep(400);
        current = null;
        const cancelled = job.controller.signal.aborted;
        // Whatever was still being prepared stops with the job.
        job.controller.abort();
        if (job.load && error.network && !cancelled) {
          lost = job.load.id;
          Loads.told.add(lost);
          Loads.change(lost, { state: "failed", error: { key: error.script ? "pdf.library" : "pdf.network" } });
        } else if (job.load) Loads.end(job.load.id);
        if (cancelled) {
          emit("pdfcancel");
          return "cancel";
        }
        console.error(error);
        // The card on screen the image belongs to, to change it or go without.
        const card = job.originals?.get(error.card) || null;
        emit("pdferror", {
          message: error.script
            ? t("pdf.library")
            : card
              ? t("pdf.card", { name: CustomArt.nameOf(card) })
              : error.network
                ? t("pdf.network")
                : friendlyError(error),
          card,
          preview,
          only,
        });
        return "error";
      },
    );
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
    // Whether the PDF of this load is the one being made here.
    makes: (id) => !!current && current.id === id,
    // The one that goes on without this page.
    kept: () => (current?.isKept ? current : null),
  };
})();

// The buttons, the progress and Cancel live in workspace-ui.js. The PDF
// library is only needed here: fetch it when a PDF looks likely.
for (const type of ["pointerover", "focusin"])
  document.addEventListener(type, (event) => {
    if (!event.target.closest?.("#generate-btn, #preview-pdf, #bar-download"))
      return;
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
    idle(() => loadPdfLibrary().catch(() => {}));
  });
