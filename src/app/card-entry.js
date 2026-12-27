"use strict";

/* ------------------------------------------------------------
 * Card pipeline: english card + language -> entry with images
 * ---------------------------------------------------------- */

const TOKEN_LAYOUTS = new Set(["token", "double_faced_token", "emblem"]);

// Aftermath cards share the "split" layout, but their first half is upright:
// they are shown and printed as they are.
const isAftermath = (card) =>
  card?.layout === "split" &&
  (!!card.keywords?.includes("Aftermath") ||
    /^aftermath\b/im.test(card.card_faces?.[1]?.oracle_text || ""));

// Whether other words can be written on this edition of a card, as far as its data
// tells. The scan has the last word (see `unpainted`).
function canOverlayPrint(card, print) {
  const faces = card.card_faces?.length ? card.card_faces : [card],
    texts = faces.map((face) => face.oracle_text || "");
  return faces.some(
    (face, side) =>
      !!HELPER_CARDS[face.name] ||
      /\bPlaneswalker\b/.test(face.type_line || "") ||
      (/^199/.test(print.frame)
        ? !!CustomArt.frameOf(print, side)
        : !!CardPlaces.viewsOf(card, print, side, texts)),
  );
}

// Decks saved before this kept them lying down, with the turned image.
function uprightAftermath(card) {
  if (!card?.rotated || !isAftermath(card.english)) return;
  const print = card.prints?.[card.printIndex],
    urls = print ? faceImageUrls(print) : [];
  if (!urls.length) return;
  Object.assign(card, {
    rotated: false,
    faces: urls,
    nativeFaces: true,
    overlayTexts: null,
    usedMT: false,
  });
  card.status = computeStatus(card);
}

async function buildCardEntry(
  englishCard,
  lang,
  loc,
  eng,
  prefPrint,
  versionMode = "language",
  custom = {},
) {
  const available = [
    ...(lang === "en" ? [] : loc?.prints || []),
    ...(eng?.prints?.length ? eng.prints : [englishCard]),
  ];
  // Explicit saved/source editions are the exception to the normal-first
  // catalog. Resolve only a missing exact choice, never all foil variants.
  if (prefPrint) {
    const hasPreferred = prefPrint.id
      ? available.some((p) => p.id === prefPrint.id)
      : available.some(
          (p) =>
            p.set === prefPrint.set &&
            (!prefPrint.cn || p.collector_number === String(prefPrint.cn)) &&
            p.lang === lang,
        );
    if (!hasPreferred && (prefPrint.id || (prefPrint.set && prefPrint.cn))) {
      const paths = prefPrint.id
        ? [encodeURIComponent(prefPrint.id)]
        : [...new Set([lang, "en"])].map(
            (l) =>
              `${encodeURIComponent(prefPrint.set)}/${encodeURIComponent(prefPrint.cn)}/${l}`,
          );
      for (const path of paths) {
        const response = await fetchRetry(`${SCRYFALL}/cards/${path}`);
        if (response.status === 404) continue;
        if (!response.ok)
          throw new Error(`Scryfall error (HTTP ${response.status})`);
        const exact = await response.json();
        if (exact.oracle_id !== englishCard.oracle_id || !hasGoodImage(exact))
          continue;
        if (!available.some((p) => p.id === exact.id)) available.push(exact);
        break;
      }
    }
  }
  const preserved = available
    .filter((p) =>
      prefPrint?.id
        ? p.id === prefPrint.id
        : prefPrint?.set &&
          p.set === prefPrint.set &&
          (!prefPrint.cn || p.collector_number === String(prefPrint.cn)),
    )
    .map((p) => p.id);
  if (custom.backPrint) {
    preserved.push(custom.backPrint.id);
    if (!available.some((p) => p.id === custom.backPrint.id))
      available.push(custom.backPrint);
  }
  const eligible = ProxyCore.preferNonfoilPrints(available, preserved);
  const langPrints =
    lang === "en" ? [] : eligible.filter((p) => p.lang === lang);
  const engPrints = eligible.filter((p) => p.lang === "en");

  // The version picker offers the chosen language's printings AND the English
  // ones (translated on the fly), oldest release first.
  const prints = eligible.sort((a, b) =>
    (a.released_at || "").localeCompare(b.released_at || ""),
  );

  // Default print selection. With a deck-page printing (Moxfield):
  // - "language" mode: that printing in the chosen language, else any print
  //   in the chosen language, else that printing in English (overlay).
  // - "source" mode: that printing in the chosen language (same artwork),
  //   else that printing in English (overlay).
  // Without a preferred printing: best print in the language, else English.
  const bestOf = (pool) =>
    pool.slice().sort((a, b) => printScore(a) - printScore(b))[0];
  let best = prefPrint?.id ? prints.find((p) => p.id === prefPrint.id) : null;
  if (prefPrint?.id && !best)
    throw new Error("Selected printing is unavailable");
  if (prefPrint && !best) {
    const match = (p, l) =>
      p.set === prefPrint.set &&
      (!prefPrint.cn || p.collector_number === String(prefPrint.cn)) &&
      p.lang === l;
    best = prints.find((p) => match(p, lang));
    if (!best && versionMode === "language" && langPrints.length) {
      best = bestOf(langPrints);
    }
    if (!best) best = prints.find((p) => match(p, "en"));
  }
  if (!best) {
    let pool = langPrints.length ? langPrints : engPrints;
    if (TOKEN_LAYOUTS.has(englishCard.layout)) {
      // The token overlay geometry is calibrated on the M15 token frame
      const modern = pool.filter((p) => p.frame === "2015");
      if (modern.length) pool = modern;
    }
    best = bestOf(pool);
  }

  const entry = {
    lang,
    english: englishCard,
    loc,
    prints,
    printIndex: Math.max(0, prints.indexOf(best)),
    overlayTexts: null,
    usedMT: false,
    ...custom,
    rotated: englishCard.layout === "split" && !isAftermath(englishCard),
  };
  // The person's own picture and texts go on later (CustomArtDecks.settle): they
  // need the printed name, and must not keep a whole deck from opening.
  entry.faces = await buildPrintedFaces(entry);
  entry.status = computeStatus(entry);
  const faceName = (i) =>
    custom.overlayTexts?.[i]?.name ||
    loc?.fields?.[i]?.name ||
    entry.overlayTexts?.[i]?.name ||
    langPrints[0]?.card_faces?.[i]?.printed_name ||
    null;
  if (englishCard.card_faces?.length === 2 && faceName(0) && faceName(1)) {
    entry.printedName = `${faceName(0)} // ${faceName(1)}`;
  } else {
    entry.printedName =
      faceName(0) || langPrints[0]?.printed_name || englishCard.name;
  }
  return entry;
}

// Whether the selected print could take a translation overlay (regardless
// of the user's "keep English" choice). Dungeons are maps with no frame to
// paint on; game-aid helpers (type "Card") are freeform panels, translated
// only when their layout is known (HELPER_CARDS), like The Monarch or
// City's Blessing — others (Storm Counter…) keep their English scan.
function overlayableFace(face) {
  const t = face.type_line || "";
  if (/\bDungeon\b/.test(t)) return false;
  if (/^Card\b/.test(t)) return !!HELPER_CARDS[face.name];
  return true;
}

function printTranslatable(entry, print = null) {
  if (!print)
    return editionsOn(entry).some((each) => printTranslatable(entry, each));
  const faces = entry.english.card_faces?.length
    ? entry.english.card_faces
    : [entry.english];
  return (
    entry.lang !== "en" &&
    (print.lang !== entry.lang || print._badScan) &&
    canOverlayPrint(entry.english, print) &&
    faces.some(overlayableFace)
  );
}

function printNeedsOverlay(entry) {
  return printTranslatable(entry) && !entry.forceEnglish;
}

function computeStatus(entry, print = null) {
  // A back of its own may need a translation that the front does not.
  if (!print) {
    const [front, back] = editionsOn(entry).map((each) =>
      computeStatus(entry, each),
    );
    return front === "localized" && back ? back : front;
  }
  if (entry.lang === "en" || (print.lang === entry.lang && !print._badScan))
    return "localized";
  if (entry.forceEnglish) return "english";
  if (entry.mtFailed || entry.unpainted) return "english";
  if (entry.overlayTexts) return entry.usedMT ? "mt" : "overlay";
  return "english";
}

// T or MT: whether translating this card would need machine translation,
// found by a dry run of resolveTranslations (nothing machine-translated).
async function dryRunStatus(englishCard, lang, loc) {
  const { usedMT } = await resolveTranslations(englishCard, lang, loc, {
    dryRun: true,
  });
  return usedMT ? "mt" : "overlay";
}

// Badge `print` would get if picked in the version picker: a status, or a
// promise of one. The translation is per card, shared by all its English
// prints — until it has been resolved, a dry run tells T from MT.
function predictStatus(entry, print) {
  if (
    !printTranslatable(entry, print) ||
    entry.forceEnglish ||
    entry.overlayTexts
  ) {
    return computeStatus(entry, print);
  }
  entry._overlayStatus ||= dryRunStatus(entry.english, entry.lang, entry.loc);
  return entry._overlayStatus;
}

// Same for a token in the token picker: ✓ when it has a printing in the
// chosen language (`loc`, from findLocalizedBatch), else T / MT / EN.
async function predictTokenStatus(card, lang, loc) {
  if (lang === "en" || loc?.prints?.length) return "localized";
  const faces = card.card_faces?.length ? card.card_faces : [card];
  if (!canOverlayPrint(card, card) || !faces.some(overlayableFace))
    return "english";
  return dryRunStatus(card, lang, loc);
}

// Render the faces of the currently selected printing (also used when the
// user picks another printing in the version picker). Translations are resolved
// lazily, the first time an English print needs the overlay.
// Scryfall sometimes attaches the English scan to a localized print (e.g.
// several ECL French cards). Detect it by comparing the localized scan with
// the English scan of the SAME printing (same artwork): a wrongly-attached
// image is pixel-identical, so both the name bar AND the text box match. We
// require BOTH to match so a genuine localized scan whose text box happens
// to look similar (e.g. a basic land, all art and no rules text) is not
// flagged — its name bar still differs ("Île" vs "Island").
function regionDiff(bmpA, bmpB, [rx, ry, rw, rh]) {
  const W = 64,
    H = 32;
  const sample = (bmp) => {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d");
    ctx.drawImage(
      bmp,
      rx * bmp.width,
      ry * bmp.height,
      rw * bmp.width,
      rh * bmp.height,
      0,
      0,
      W,
      H,
    );
    try {
      return ctx.getImageData(0, 0, W, H).data;
    } finally {
      releaseImage(c);
    }
  };
  const da = sample(bmpA),
    db = sample(bmpB);
  let sum = 0;
  for (let i = 0; i < da.length; i += 4) {
    const la = 0.299 * da[i] + 0.587 * da[i + 1] + 0.114 * da[i + 2];
    const lb = 0.299 * db[i] + 0.587 * db[i + 1] + 0.114 * db[i + 2];
    sum += Math.abs(la - lb);
  }
  return sum / (W * H);
}

async function isEnglishScan(entry, print) {
  try {
    const eng = entry.prints.find(
      (p) =>
        p.lang === "en" &&
        p.set === print.set &&
        p.collector_number === print.collector_number,
    );
    if (!eng) return false;
    const urlA = faceImageUrls(print)[0],
      urlB = faceImageUrls(eng)[0];
    if (!urlA || !urlB) return false;
    const [a, b] = await Promise.all([loadImage(urlA), loadImage(urlB)]);
    const nameDiff = regionDiff(a, b, [0.08, 0.045, 0.62, 0.055]); // title bar (left of mana)
    const textDiff = regionDiff(a, b, [0.1, 0.62, 0.8, 0.28]); // text box
    a.close?.();
    b.close?.();
    return nameDiff < 6 && textDiff < 8;
  } catch {
    return false; // if in doubt, trust the scan
  }
}

// The faces as printed, with the person's own picture and name over them.
async function buildFaces(entry) {
  const faces = await buildPrintedFaces(entry);
  return entry.customArt ? applyCustomArt(entry, faces) : faces;
}

async function buildPrintedFaces(entry) {
  const print = printOn(entry);
  const urls = cardImageUrls(entry);
  if (urls.length === 0)
    throw new Error(`No image available for ${print.name}`);
  // Only a low-resolution scan exists for one of the sides, and the card says so.
  entry.lowResScan = editionsOn(entry).some(isLowRes);
  // The marks left by the scan comparison (scan-quality.js) belong to one
  // edition. Set to undefined, not deleted: callers copy the entry over the
  // card, and undefined fields are not saved.
  if (entry.scanSwap && entry.scanSwap.to !== print.id)
    entry.scanSwap = undefined;
  if (entry.scanSoft) {
    entry.scanSoftId ||= print.id;
    if (entry.scanSoftId !== print.id)
      entry.scanSoft = entry.scanSoftId = undefined;
  }

  // Verify (once per print) that a localized scan really is localized
  for (const each of editionsOn(entry))
    if (
      entry.lang !== "en" &&
      each.lang === entry.lang &&
      each._badScan === undefined &&
      canOverlayPrint(entry.english, each)
    ) {
      each._badScan = await isEnglishScan(entry, each);
    }

  const needsOverlay = printNeedsOverlay(entry),
    overlayOn = urls.map((_, side) => printNeedsOverlay(asSide(entry, side)));
  entry.nativeFaces = false;
  if (canUseNativeFaces(entry)) {
    entry.nativeFaces = true;
    return urls;
  }
  if (needsOverlay && (!entry.overlayTexts || entry.mtFailed)) {
    const { texts, usedMT, failed } = await resolveTranslations(
      entry.english,
      entry.lang,
      entry.loc,
    );
    entry.overlayTexts = texts;
    entry.usedMT = usedMT;
    entry.mtFailed = failed || undefined;
  }
  if (needsOverlay) {
    await preloadSymbols(entry.overlayTexts);
    const rules = entry.overlayTexts.map((side) => side?.text || "").join("\n");
    await readyText({ rules, flavor: "" }, { lang: entry.lang });
    await readyFont(entry.overlayTexts.map((side) => side?.name + side?.type).join(""));
  }
  // Set when the scan turns out to be drawn in a way that is not known.
  entry.unpainted = undefined;
  const translate = (bitmap, side, lying) =>
    needsOverlay && entry.overlayTexts
      ? drawTranslated(bitmap, {
          card: entry.english,
          print: printOn(entry, side),
          side,
          texts: entry.overlayTexts,
          lang: entry.lang,
          lying,
        })
      : null;

  // Split cards: rotate the scan 90° clockwise so both halves read
  // horizontally (displayed landscape; rotated back at PDF time).
  if (entry.rotated) {
    const bitmap = await loadFaceImage(urls[0]);
    const canvas = document.createElement("canvas");
    try {
      const translated = translate(bitmap, 0, true);
      if (translated) return [translated];
      canvas.width = bitmap.height;
      canvas.height = bitmap.width;
      const ctx = canvas.getContext("2d");
      ctx.save();
      ctx.translate(canvas.width, 0);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(bitmap, 0, 0);
      ctx.restore();
      if (needsOverlay) entry.unpainted = true;
      return [canvasJpeg(canvas)];
    } finally {
      releaseImage(bitmap);
      releaseImage(canvas);
    }
  }

  const engFaces = entry.english.card_faces?.length
    ? entry.english.card_faces
    : [entry.english];
  const paint = (bitmap, i) => {
    const english = engFaces[i] || entry.english,
      edition = printOn(entry, i),
      words = overlayOn[i] && entry.overlayTexts?.[i];
    if (!words || !overlayableFace(english)) return null;
    if (HELPER_CARDS[english.name] && TOKEN_LAYOUTS.has(entry.english.layout))
      return drawHelper(bitmap, english, words, entry.lang);
    if (/\bPlaneswalker\b/.test(english.type_line))
      return drawWalkerOverlay(
        bitmap,
        words,
        ((edition.card_faces?.[i] || edition).mana_cost || "").match(/{[^}]+}/g)?.length || 0,
        english,
        { print: edition, side: i, lang: entry.lang },
      );
    return translate(bitmap, i);
  };
  const faces = [];
  let painted = false;
  for (const [i, url] of urls.entries()) {
    const bitmap = await loadFaceImage(url);
    try {
      const face = paint(bitmap, i);
      painted ||= !!face;
      faces.push(face || bitmapToDataUrl(bitmap));
    } finally {
      releaseImage(bitmap);
    }
  }
  if (needsOverlay && !painted) entry.unpainted = true;
  return faces;
}
