"use strict";

// Machine-translate with the provider chosen in the "Translator" dropdown,
// falling back to the other providers if it fails.
async function machineTranslate(text, lang, opts = {}) {
  const selected = $("translator").value || "google";
  const order = [
    selected,
    ...Object.keys(MT_PROVIDERS).filter((k) => k !== selected),
  ];
  let lastError = null;
  for (const key of order) {
    try {
      const out = await MT_PROVIDERS[key].fn(text, lang, opts);
      // Some providers emit the two characters "\n" instead of a newline
      return out.replace(/\\n/g, "\n");
    } catch (e) {
      console.warn(`${MT_PROVIDERS[key].label} failed:`, e);
      lastError = e;
    }
  }
  throw lastError || new Error("All translators failed");
}

// Translated name of a deck card (or of one of its faces) whose English
// name is `engName` — used to name emblems after their producing card.
function deckFaceName(engName) {
  for (const c of cards) {
    if (!c.english) continue;
    if (c.english.name === engName) return c.printedName || null;
    const idx = (c.english.card_faces || []).findIndex(
      (f) => f.name === engName,
    );
    if (idx >= 0) {
      const parts = (c.printedName || "").split(" // ");
      return parts[idx] || parts[0] || null;
    }
  }
  return null;
}

// Build per-face {name, type, text} in the target language.
// With `dryRun`, machine translation is skipped (the English text is kept)
// but still reported in `usedMT`: it tells cheaply whether the overlay
// would get a T or an MT badge, for the pickers.
async function resolveTranslations(
  englishCard,
  lang,
  loc,
  { dryRun = false } = {},
) {
  const mt = dryRun ? async (text) => text : machineTranslate;
  const faces = englishCard.card_faces?.length
    ? englishCard.card_faces
    : [englishCard];
  const texts = [];
  let usedMT = false,
    failed = false; // a translator that does not answer leaves the English text

  for (let i = 0; i < faces.length; i++) {
    const face = faces[i];
    const official = loc?.fields?.[i] || {};
    const t = {
      name: official.name || null,
      type: official.type || null,
      text: official.text || null,
    };
    if (!t.name || !t.type || (!t.text && face.oracle_text)) {
      const io = await mtgioLookup(face.name, lang);
      if (io) {
        t.name = t.name || io.name;
        t.type = t.type || io.type;
        t.text = t.text || io.text;
      }
    }
    try {
      if (!t.name) {
        // Tokens named after their creature type ("Goblin", "Zombie"…)
        // take the official subtype word, not machine translation.
        const sub =
          /\bToken\b/.test(face.type_line || "") && !face.name.includes(" ")
            ? SUBTYPE_DICT[lang]?.[face.name.toLowerCase()]
            : null;
        // Emblems are named after the card that produces them: reuse that
        // card's translated name from the deck (the producer may be one
        // face of a double-faced planeswalker).
        const producerName = /^Emblem\b/.test(face.type_line || "")
          ? deckFaceName(face.name.replace(/ Emblem$/, ""))
          : null;
        if (HELPER_NAMES[face.name]?.[lang]) {
          t.name = HELPER_NAMES[face.name][lang];
        } else if (producerName) {
          t.name = producerName;
        } else if (sub) {
          t.name = sub.charAt(0).toUpperCase() + sub.slice(1);
        } else if (/\bDungeon\b/.test(face.type_line || "")) {
          t.name = face.name; // dungeon names are proper nouns
        } else {
          t.name = await mt(face.name, lang, { isName: true });
          usedMT = true;
        }
      }
      if (!t.type && face.type_line) {
        const tl = await translateTypeLine(face.type_line, lang, mt);
        t.type = tl.text;
        usedMT = usedMT || tl.mt;
      }
      const engText = face.oracle_text || "";
      if (!t.text && engText) {
        // Keyword-only text ("Flying, deathtouch") → official wording
        t.text = translateKeywordText(engText, lang);
      }
      if (!t.text && engText) {
        // Cards referring to themselves: shield the name behind a token
        // that survives translation, then re-inject the translated name
        // (already resolved above).
        let src = engText;
        let substituted = false;
        if (t.name && t.name !== face.name) {
          const short = face.name.split(",")[0].trim();
          if (
            src.includes(face.name) ||
            (short !== face.name && src.includes(short))
          ) {
            src = src.split(face.name).join("CARDNAME");
            if (short !== face.name) src = src.split(short).join("CARDNAME");
            substituted = true;
          }
        }
        // Dungeon names referenced in the text (e.g. "venture into
        // Undercity" on The Initiative) are proper nouns: shield them too.
        const dungeonNames = faces
          .filter(
            (f) =>
              /\bDungeon\b/.test(f.type_line || "") && src.includes(f.name),
          )
          .map((f) => f.name);
        dungeonNames.forEach((n, j) => {
          src = src.split(n).join(`DUNGEONNAME${j}`);
        });
        t.text = await mt(src, lang);
        if (substituted) {
          t.text = t.text.replace(/cardname/gi, t.name);
        }
        dungeonNames.forEach((n, j) => {
          t.text = t.text.replace(new RegExp(`dungeonname${j}`, "gi"), n);
        });
        usedMT = true;
      }
    } catch (e) {
      console.error(`Machine translation failed for ${face.name}:`, e);
      failed = true;
    }
    texts.push(t);
  }
  return { texts, usedMT, failed };
}
