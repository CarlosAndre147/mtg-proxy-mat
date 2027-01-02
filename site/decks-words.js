/* The page of community decks uses the search of cards of the table, which counts on
 * these: the words, and how to ask our copy of the cards and Scryfall. The app has its
 * own in src/app. */
const DECK_WORDS = JSON.parse(document.getElementById("deck-words").textContent);
const currentLang = DECK_WORDS.lang;
const uiLang = currentLang; // here the cards are in the language of the page
const t = (key, values = {}) => (DECK_WORDS.text[key] || key).replace(/\{(\w+)\}/g, (all, name) => values[name] ?? all);
const pluralRules = new Intl.PluralRules(DECK_WORDS.tag);
const plural = (base, n, values) => {
  const form = `${base}.${pluralRules.select(n)}`;
  return t(DECK_WORDS.text[form] ? form : `${base}.other`, values);
};
// The list of cards says how many there are with a key of the import panel.
DECK_WORDS.text["imp.cards.other"] ??= DECK_WORDS.text["main.cards.other"];
// A mistake of ours is not told as a lost connection.
function friendlyError(error) {
  if (Reconnect.isLost(error)) return t("err.net");
  console.error(error);
  return t("err.unknown");
}

const SCRYFALL = "https://api.scryfall.com";
let scryfallNext = 0;
// They take two searches a second. Only the last thing typed is worth asking.
async function fetchWhileTyping(url, signal, options) {
  const wait = scryfallNext - performance.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  signal.throwIfAborted();
  scryfallNext = performance.now() + 500;
  const response = await fetch(url, { ...options, signal });
  if (!response.ok && response.status !== 404) throw new Error(`HTTP ${response.status}`);
  return response;
}
async function ownCards(path, body) {
  try {
    const response = await fetch("/api/cards/" + path, {
      signal: AbortSignal.timeout(15000),
      ...(body && {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}
const ProxyCore = { slimScryfall: (card) => card };
const resolvedNames = new Map();
const hasGoodImage = (card) =>
  /^(highres_scan|lowres)$/.test(card.image_status) && (card.image_uris || card.card_faces?.[0].image_uris);
function rememberLookup(map, key, value, max) {
  map.set(key, value);
  if (map.size > max) map.delete(map.keys().next().value);
}
const translateTypeLine = async (text) => ({ text });
const translateKeywordText = () => null;
function showImageSource(image, url) {
  image.src = url;
  if (image.complete && image.naturalWidth) return image.classList.add("is-loaded", "is-instant");
  Slots.hold(image);
  image.addEventListener("load", () => image.classList.add("is-loaded"), { once: true });
}
