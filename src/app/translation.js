"use strict";

/* ------------------------------------------------------------
 * Translation fallback chain (for cards with no localized scan):
 * Scryfall printed fields -> magicthegathering.io (Gatherer data)
 * -> Google Translate (machine translation, flagged "MT")
 * ---------------------------------------------------------- */

const MTGIO_LANG = {
  fr: "French",
  de: "German",
  it: "Italian",
  es: "Spanish",
  pt: "Portuguese (Brazil)",
  ja: "Japanese",
  ko: "Korean",
  ru: "Russian",
  zhs: "Chinese Simplified",
  zht: "Chinese Traditional",
};
/* Machine-translation providers (all free and CORS-enabled). The one chosen
 * in the "Translator" dropdown is tried first; the others act as fallback. */

const GOOGLE_LANG = {
  fr: "fr",
  de: "de",
  it: "it",
  es: "es",
  pt: "pt",
  ja: "ja",
  ko: "ko",
  ru: "ru",
  zhs: "zh-CN",
  zht: "zh-TW",
};
const BING_LANG = {
  fr: "fr",
  de: "de",
  it: "it",
  es: "es",
  pt: "pt",
  ja: "ja",
  ko: "ko",
  ru: "ru",
  zhs: "zh-Hans",
  zht: "zh-Hant",
};
const MYMEMORY_LANG = {
  fr: "fr",
  de: "de",
  it: "it",
  es: "es",
  pt: "pt-BR",
  ja: "ja",
  ko: "ko",
  ru: "ru",
  zhs: "zh-CN",
  zht: "zh-TW",
};

async function googleTranslateImpl(text, lang) {
  const url =
    "https://translate.googleapis.com/translate_a/single" +
    `?client=gtx&sl=en&tl=${GOOGLE_LANG[lang]}&dt=t&q=${encodeURIComponent(text)}`;
  const resp = await fetchRetry(url, undefined, 3);
  if (!resp.ok) throw new Error(`Google Translate error (HTTP ${resp.status})`);
  const data = await resp.json();
  return (data[0] || []).map((seg) => seg[0]).join("");
}

// Microsoft Translator, via the token endpoint used by the Edge browser
let bingToken = null;
let bingTokenTime = 0;
async function bingTranslateImpl(text, lang) {
  if (!bingToken || Date.now() - bingTokenTime > 8 * 60 * 1000) {
    const auth = await fetchRetry(
      "https://edge.microsoft.com/translate/auth",
      undefined,
      2,
    );
    if (!auth.ok) throw new Error("Microsoft Translator auth failed");
    bingToken = await auth.text();
    bingTokenTime = Date.now();
  }
  const url =
    "https://api-edge.cognitive.microsofttranslator.com/translate" +
    `?api-version=3.0&from=en&to=${BING_LANG[lang]}`;
  const resp = await fetchRetry(
    url,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${bingToken}`,
      },
      body: JSON.stringify([{ Text: text }]),
    },
    2,
  );
  if (!resp.ok)
    throw new Error(`Microsoft Translator error (HTTP ${resp.status})`);
  const data = await resp.json();
  const out = data?.[0]?.translations?.[0]?.text;
  if (!out) throw new Error("Microsoft Translator: empty result");
  return out;
}

function decodeHtmlEntities(s) {
  const el = document.createElement("textarea");
  el.innerHTML = s;
  return el.value;
}

async function myMemoryTranslateImpl(text, lang) {
  // MyMemory rejects long queries: translate in <=450-char line groups
  const chunks = [];
  let current = "";
  for (const line of text.split("\n")) {
    if (current && current.length + line.length + 1 > 450) {
      chunks.push(current);
      current = line;
    } else {
      current = current ? `${current}\n${line}` : line;
    }
  }
  if (current) chunks.push(current);

  const out = [];
  for (const chunk of chunks) {
    const url =
      "https://api.mymemory.translated.net/get" +
      `?q=${encodeURIComponent(chunk)}&langpair=en|${MYMEMORY_LANG[lang]}`;
    const resp = await fetchRetry(url, undefined, 2);
    if (!resp.ok) throw new Error(`MyMemory error (HTTP ${resp.status})`);
    const data = await resp.json();
    const t = data.responseData?.translatedText;
    if (!t || data.responseStatus !== 200)
      throw new Error("MyMemory: no translation");
    out.push(decodeHtmlEntities(t));
    await sleep(150);
  }
  return out.join("\n");
}

// LLM-based translator (Pollinations, free and CORS-open): unlike generic
// MT engines it can be contextualized, so the prompt teaches it the official
// MtG vocabulary of the target language.
const LANG_NAME = {
  fr: "French",
  de: "German",
  it: "Italian",
  es: "Spanish",
  pt: "Brazilian Portuguese",
  ja: "Japanese",
  ko: "Korean",
  ru: "Russian",
  zhs: "Simplified Chinese",
  zht: "Traditional Chinese",
};

const MTG_GLOSSARY = {
  fr:
    "Official French MTG vocabulary (use these exact terms): " +
    'land = terrain (NEVER "terre"), play a land = jouer un terrain, ' +
    "this land = ce terrain, basic land = terrain de base, " +
    'tap = engager ("{T} :"), untap = dégager, tapped = engagé, ' +
    "target = ciblé(e) (after the noun: 'la créature ciblée'), " +
    "any target = n'importe quelle cible, " +
    "deals N damage = inflige N blessures (damage = blessures, NEVER " +
    '"dégâts"), prevent damage = prévenir les blessures, ' +
    "battlefield = champ de bataille, graveyard = cimetière, " +
    "library = bibliothèque, hand = main, exile = exiler, " +
    "cast = lancer, spell = sort, ability = capacité, " +
    "counter target spell = contrecarrez le sort ciblé, " +
    "+1/+1 counter = marqueur +1/+1, age counter = marqueur « âge », " +
    "draw a card = piochez une carte, discard = se défausser de, " +
    "sacrifice = sacrifier, destroy = détruire, return = renvoyer, " +
    "search your library = cherchez dans votre bibliothèque, " +
    "shuffle = mélanger, reveal = révéler, upkeep = entretien, " +
    "cumulative upkeep = entretien cumulatif, end step = étape de fin, " +
    "at the beginning of = au début de, combat = combat, " +
    "attacking creature = créature attaquante, block = bloquer, " +
    "controller = contrôleur, owner = propriétaire, " +
    "opponent = adversaire, player = joueur, " +
    "gain N life = gagnez N points de vie, lose N life = perdez N " +
    "points de vie, pay N life = payez N points de vie, " +
    "token = jeton, copy = copie, permanent = permanent, " +
    "enters = arrive sur le champ de bataille, leaves = quitte, " +
    "dies = meurt, until end of turn = jusqu'à la fin du tour, " +
    "at end of turn = à la fin du tour, add {C} = ajoutez {C}, " +
    "flying = vol, first strike = initiative, deathtouch = contact " +
    "mortel, trample = piétinement, haste = célérité, " +
    "vigilance = vigilance, lifelink = lien de vie, reach = portée, " +
    "menace = menace, defender = défenseur, flash = flash, " +
    "hexproof = défense talismanique, scry = regard, mill = meuler. " +
    'Creature types: goblin = gobelin (NEVER "gobelins" for the type), ' +
    "elf = elfe, dwarf = nain, wizard = sorcier, rogue = gredin, " +
    "wurm = guivre, drake = drakôn.",
  de:
    "Official German MTG vocabulary (use these exact terms): " +
    "land = Land, tap = tappen, untap = enttappen, tapped = getappt, " +
    "target creature = Kreatur deiner Wahl, battlefield = Schlachtfeld, " +
    "enters = kommt aufs Schlachtfeld, graveyard = Friedhof, " +
    "library = Bibliothek, hand = Hand, exile = ins Exil schicken, " +
    "cast = wirken, spell = Zauberspruch, ability = Fähigkeit, " +
    "counter target spell = neutralisiere den Zauberspruch deiner Wahl, " +
    "deals N damage = fügt N Schadenspunkte zu (damage = Schadenspunkte), " +
    "draw a card = ziehe eine Karte, discard = abwerfen, " +
    "sacrifice = opfern, destroy = zerstören, token = Spielstein, " +
    "creature = Kreatur, sorcery = Hexerei, instant = Spontanzauber, " +
    "enchantment = Verzauberung, artifact = Artefakt, " +
    "upkeep = Versorgungssegment, end step = Endsegment, " +
    "gain N life = erhältst N Lebenspunkte dazu, opponent = Gegner, " +
    "+1/+1 counter = +1/+1-Marke, controller = Beherrscher.",
  es:
    "Official Spanish MTG vocabulary (use these exact terms): " +
    "land = tierra, tap = girar, untap = enderezar, tapped = girada, " +
    "target creature = la criatura objetivo, " +
    "battlefield = campo de batalla, graveyard = cementerio, " +
    "library = biblioteca, hand = mano, exile = exiliar, " +
    "cast = lanzar, spell = hechizo, ability = habilidad, " +
    "counter target spell = contrarresta el hechizo objetivo, " +
    "deals N damage = hace N puntos de daño, " +
    "draw a card = roba una carta, discard = descartar, " +
    "sacrifice = sacrificar, destroy = destruir, token = ficha, " +
    "creature = criatura, sorcery = conjuro, instant = instantáneo, " +
    "enchantment = encantamiento, artifact = artefacto, " +
    "upkeep = mantenimiento, end step = paso final, " +
    "gain N life = ganas N vidas, opponent = oponente, " +
    "+1/+1 counter = contador +1/+1, controller = controlador.",
  it:
    "Official Italian MTG vocabulary (use these exact terms): " +
    "land = terra, tap = TAPpare, untap = STAPpare, tapped = TAPpata, " +
    "target creature = la creatura bersaglio, " +
    "battlefield = campo di battaglia, graveyard = cimitero, " +
    "library = grimorio, hand = mano, exile = esiliare, " +
    "cast = lanciare, spell = magia, ability = abilità, " +
    "counter target spell = neutralizza una magia bersaglio, " +
    "deals N damage = infligge N danni, draw a card = pesca una carta, " +
    "discard = scartare, sacrifice = sacrificare, destroy = distruggere, " +
    "token = pedina, creature = creatura, sorcery = stregoneria, " +
    "instant = istantaneo, enchantment = incantesimo, " +
    "artifact = artefatto, upkeep = mantenimento, " +
    "end step = sottofase finale, gain N life = guadagni N punti vita, " +
    "opponent = avversario, +1/+1 counter = segnalino +1/+1, " +
    "controller = controllore.",
  pt:
    "Official Portuguese MTG vocabulary (use these exact terms): " +
    "land = terreno, tap = virar, untap = desvirar, tapped = virado, " +
    "target creature = a criatura alvo, battlefield = campo de batalha, " +
    "graveyard = cemitério, library = grimório, hand = mão, " +
    "exile = exilar, cast = conjurar, spell = mágica, " +
    "ability = habilidade, counter target spell = anule a mágica alvo, " +
    "deals N damage = causa N pontos de dano, " +
    "draw a card = compre um card, card = card, discard = descartar, " +
    "sacrifice = sacrificar, destroy = destruir, token = ficha, " +
    "creature = criatura, sorcery = feitiço, " +
    "instant = mágica instantânea, enchantment = encantamento, " +
    "artifact = artefato, upkeep = manutenção, end step = etapa final, " +
    "gain N life = ganhe N pontos de vida, opponent = oponente, " +
    "+1/+1 counter = marcador +1/+1, controller = controlador.",
  ja:
    "Official Japanese MTG vocabulary (use these exact terms): " +
    "land = 土地, tap = タップ, untap = アンタップ, target = 対象, " +
    "battlefield = 戦場, graveyard = 墓地, library = ライブラリー, " +
    "hand = 手札, exile = 追放, cast = 唱える, spell = 呪文, " +
    "ability = 能力, counter target spell = 対象の呪文を打ち消す, " +
    "deals N damage = N点のダメージを与える, draw a card = カードを1枚引く, " +
    "discard = 捨てる, sacrifice = 生け贄に捧げる, destroy = 破壊する, " +
    "token = トークン, creature = クリーチャー, sorcery = ソーサリー, " +
    "instant = インスタント, enchantment = エンチャント, " +
    "artifact = アーティファクト, upkeep = アップキープ, " +
    "end step = 終了ステップ, gain N life = N点のライフを得る, " +
    "opponent = 対戦相手, +1/+1 counter = +1/+1カウンター.",
};

async function aiTranslateImpl(text, lang, opts = {}) {
  const system = opts.isName
    ? "You are an expert Magic: The Gathering translator. The user gives you " +
      `the NAME (title) of a single MTG card. Translate ONLY that name into ` +
      `${LANG_NAME[lang]}, matching the official localized ${LANG_NAME[lang]} ` +
      "card name. It is a short title, NOT rules text: never output an ability, " +
      "reminder text, mana cost or explanation — only the translated name, on " +
      "one line, with nothing added."
    : "You are an expert Magic: The Gathering card translator. Translate the " +
      `English MTG card text given by the user into ${LANG_NAME[lang]}, using ` +
      "EXACTLY the official game terminology printed on localized " +
      `${LANG_NAME[lang]} MTG cards. ${MTG_GLOSSARY[lang] || ""} ` +
      "Preserve line breaks and symbols in braces like {T}, {2}, {W/U} exactly. " +
      'ALL-CAPS tokens like "CARDNAME" or "DUNGEONNAME0" are placeholders for ' +
      "names: keep them EXACTLY as-is in your output, never drop or replace them. " +
      "Output ONLY the translation, nothing else.";
  const resp = await fetchRetry(
    "https://text.pollinations.ai/openai",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openai",
        messages: [
          { role: "system", content: system },
          { role: "user", content: text },
        ],
      }),
    },
    2,
  );
  if (!resp.ok) throw new Error(`AI translator error (HTTP ${resp.status})`);
  const data = await resp.json();
  let out = data?.choices?.[0]?.message?.content?.trim();
  if (!out) throw new Error("AI translator: empty result");
  out = out.replace(/^["«\s]+|["»\s]+$/g, "");
  if (opts.isName) {
    // A name must stay a short single line — reject the model spilling into
    // rules text (a common failure on famous cards like Ancestral Recall).
    if (out.includes("\n") || out.length > text.length * 2 + 20) {
      throw new Error("AI translator: name looks like rules text");
    }
  } else if (out.length > text.length * 4 + 200) {
    throw new Error("AI translator: implausible output"); // guard against chatting
  }
  return out;
}

const MT_PROVIDERS = {
  ai: { label: "AI (MtG-aware)", fn: aiTranslateImpl },
  google: { label: "Google Translate", fn: googleTranslateImpl },
  bing: { label: "Microsoft Translator", fn: bingTranslateImpl },
  mymemory: { label: "MyMemory", fn: myMemoryTranslateImpl },
};

// Cached per face and language: the version picker's badge prediction and
// the actual translation both ask for it.
const mtgioCache = new Map();
function mtgioLookup(faceName, lang) {
  const key = `${lang}|${faceName}`;
  if (!mtgioCache.has(key)) mtgioCache.set(key, mtgioFetch(faceName, lang));
  return mtgioCache.get(key);
}

async function mtgioFetch(faceName, lang) {
  try {
    const url =
      "https://api.magicthegathering.io/v1/cards?name=" +
      encodeURIComponent(`"${faceName}"`);
    const resp = await fetchRetry(url, undefined, 2);
    if (!resp.ok) return null;
    const data = await resp.json();
    const target = MTGIO_LANG[lang];
    const best = {};
    for (const c of data.cards || []) {
      if (c.name.toLowerCase() !== faceName.toLowerCase()) continue;
      for (const f of c.foreignNames || []) {
        if (f.language !== target) continue;
        best.name = best.name || f.name;
        best.type = best.type || f.type;
        best.text = best.text || f.text;
      }
    }
    return best.name || best.type || best.text ? best : null;
  } catch {
    return null;
  }
}
