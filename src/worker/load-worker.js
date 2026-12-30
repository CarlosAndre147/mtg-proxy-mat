/* Goes on with a load while another page of the site is open (ui/loads-runner.js). A deck
 * is loaded here only as far as the network goes: the answers stay in the browser
 * (app/answers.js) and the table puts the deck in its place, without asking again. A
 * PDF is drawn to the end. It uses the very functions of the table, joined with this
 * file by scripts/build.cjs; the ones below take the place of those that need a page. */
function setStatus(text, frac = null) {
  trackLoad(frac);
}
function hideStatus() {}
function computeStatus() {
  return "";
}
// The words are only read here; the table finds out where they go on the card.
function canOverlayPrint(card, print) {
  return !/^199/.test(print.frame);
}
const pictures = new Set();
async function buildPrintedFaces(entry) {
  const print = entry.prints[entry.printIndex],
    urls = faceImageUrls(print);
  // The table reads the pictures of these before the deck opens: to turn them, to write
  // a translation, or to tell whether the scan is in the language it says.
  if (entry.rotated || entry.lang !== "en")
    for (const each of entry.prints)
      if (each === print || (each.lang === "en" && each.set === print.set && each.collector_number === print.collector_number))
        faceImageUrls(each).forEach((url) => pictures.add(url));
  // And the words: the official ones, or the translator's. Their answers stay too.
  if (printNeedsOverlay(entry))
    await resolveTranslations(entry.english, entry.lang, entry.loc).catch(() => {});
  return urls;
}
const asDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
function canvasJpeg(canvas) {
  const made = canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 }).then(asDataUrl);
  releaseImage(canvas);
  return made;
}
async function loadDisplayImage(url) {
  return createImageBitmap(await (await fetch(url)).blob());
}
self.CustomArtDecks = { settle() {} };

const tell = (type, more) => postMessage({ type, ...more });

async function loadDeck({ ask, options, done }, file) {
  CHOSEN.translator = options.translator || "ai";
  // Writing a language on the cards is left to the table: half of the way.
  const part = options.language === "en" ? 1 : 0.5;
  loadTrack = { from: 0, to: 0.05, done, step: (now) => tell("step", { done: now * part }) };
  if (file) {
    const { decks } = file.data,
      known = await fetchPortablePrints(decks);
    for (const [i, deck] of decks.entries()) {
      Object.assign(loadTrack, { from: 0.1 + (0.8 * i) / decks.length, to: 0.1 + (0.8 * (i + 1)) / decks.length });
      await loadPortable(deck, { lands: options.lands, known });
    }
  } else {
    const source = await loadAsked(ask);
    if (source.title && !isKey(source.title)) tell("about", { title: source.title });
    cards = [];
    const missed = await loadSource(source, options, {
      deferred: [],
      onKnown(entries, cardOf) {
        const first = ProxyCore.frontEntry(entries, cardOf),
          // Without it, any other one: a deck with no picture has no card at all.
          card = (first && cardOf(first)) || entries.map(cardOf).find(Boolean);
        if (card) tell("about", { art: faceImageUrls(card)[0]?.replace("/large/", "/small/") });
      },
    });
    if (missed.some((entry) => entry.lost)) throw Object.assign(Error("err.net"), { isLost: true });
  }
  await Promise.all([...pictures].map((url) => fetchScan(url).catch(() => {})));
}

async function makePdf({ done }, file) {
  tell("step", { done });
  try {
    importScripts("vendor/jspdf.umd.min.js");
  } catch {
    throw Object.assign(Error("pdf.library"), { isLost: true });
  }
  const { faces, options, name } = file,
    pages = file.sheets.map((page) =>
      page.map((slot) => ({ ...slot, url: faces[slot.url], back: slot.back == null ? null : faces[slot.back] })),
    );
  for (const card of new Set(pages.flat().map((slot) => slot.card)))
    card.faces = card.faces.map((i) => faces[i]);
  const doc = await drawPdf(pages, options, {
    signal: new AbortController().signal,
    progress: (sheet) => tell("step", { done: (sheet - 1) / pages.length }),
    onSheet: null,
  });
  doc.setProperties({ title: name.replace(/\.pdf$/, "") });
  tell("pdf", { blob: doc.output("blob"), name });
}

self.onmessage = async ({ data: { load, file } }) => {
  try {
    await Answers.during(() => (load.kind === "pdf" ? makePdf(load, file) : loadDeck(load, file)));
    await Answers.saved();
    tell("ready");
  } catch (error) {
    console.warn("Load:", error);
    const key = error.network ? "pdf.network" : friendlyError(error);
    tell("failed", {
      key: isKey(key) ? key : "err.unknown",
      isLost: !!(error.network || error.isLost || Reconnect.isLost(error)),
    });
  }
};
