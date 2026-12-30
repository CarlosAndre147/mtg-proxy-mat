/* Interface texts and languages.
 *
 * English and Portuguese come with the site. Each other language is a file in
 * src/i18n/locales/, complete, fetched the first time somebody uses it. A test checks
 * that none of them is missing a text.
 *
 * In the HTML:
 *   data-i18n             → textContent
 *   data-i18n-html        → innerHTML (strings may carry <strong>/<br>)
 *   data-i18n-title       → title attribute
 *   data-i18n-placeholder → placeholder attribute
 *   data-i18n-label       → label attribute (optgroup)
 *   data-i18n-note        → second line of an option
 *   data-i18n-aria        → aria-label attribute
 *   data-stars="a|b"      → appends the translator rating suffix
 */

// The eight languages most used by websites. Cards can be in others too.
// `tag` is the BCP-47 code put on <html lang>.
const UI_LANGS = [
  { code: "en", name: "English", tag: "en" },
  { code: "es", name: "Español", tag: "es", file: "/src/i18n/locales/es.js" },
  { code: "de", name: "Deutsch", tag: "de", file: "/src/i18n/locales/de.js" },
  { code: "ja", name: "日本語", tag: "ja", file: "/src/i18n/locales/ja.js" },
  { code: "fr", name: "Français", tag: "fr", file: "/src/i18n/locales/fr.js" },
  { code: "pt", name: "Português", tag: "pt-BR" },
  { code: "ru", name: "Русский", tag: "ru", file: "/src/i18n/locales/ru.js" },
  { code: "it", name: "Italiano", tag: "it", file: "/src/i18n/locales/it.js" },
];

// Link markup injected into strings that mention Scryfall ({scryfall}).
const LINK_SCRYFALL =
  '<a href="https://scryfall.com" target="_blank" rel="noopener">Scryfall</a>';

const STRINGS = {

  /* ---------------------------------------------------------- English */
  en: {
    "ctrl.cardlang": "Card language",
    "ctrl.translator": "Translator",
    "ctrl.ratings": "[speed {s} / quality {q}]",
    "opt.ai": "MtG-aware AI",
    "opt.google": "Google Translate",
    "opt.bing": "Microsoft Translator",
    "opt.mymemory": "MyMemory",
    "ctrl.version": "Preferred version",
    "ctrl.maybeboard": "Considering",
    "ctrl.tokens": "Tokens",
    "opt.include": "Include",
    "opt.exclude": "Exclude",
    "btn.retry": "Retry failed cards",
    "print.cutlines": "Cut lines",
    "print.paper": "Paper",
    "print.size": "Card size",
    "dlg.empty.title": "No decklist",
    "dlg.empty.body": "You didn't provide a deck URL or a pasted list.<br>Start with an empty deck and add cards one by one?",
    "dlg.empty.start": "Start empty deck",
    "dlg.cancel": "Cancel",
    "dlg.close": "Close",
    "dlg.edit.title": "Edit translated text",
    "dlg.save": "Save",
    "dlg.dfc.title": "Double-sided cards",
    "dlg.dfc.body.one": "This deck contains {n} double-sided card.<br>Do you want to print its back as well, or only the front?",
    "dlg.dfc.body.other": "This deck contains {n} double-sided cards.<br>Do you want to print their backs as well, or only the fronts?",
    "dlg.dfc.both": "Front + back",
    "dlg.dfc.front": "Front only",
    "status.resolving": "Resolving {n} cards on Scryfall…",
    "status.lookuplang": "Looking up {lang} printings…",
    "status.lookup": "Looking up printings…",
    "status.images": "Fetching images ({done}/{total})",
    "status.tokens.one": "Fetching {n} token…",
    "status.tokens.other": "Fetching {n} tokens…",
    "status.donefailed.one": "Done, but {n} card could not be loaded: {list}",
    "status.donefailed.other": "Done, but {n} cards could not be loaded: {list}",
    "status.nocard": "No card could be loaded. Check the decklist and try again.",
    "status.loadingdeck": "Loading decklist…",
    "status.error": "Error: {msg}",
    "status.updatefail": "Could not update {name}: {msg}",
    "status.printfail": "Could not load that printing of {name}: {msg}",
    "status.adding": "Adding {name}…",
    "deck.custom": "Custom deck",
    "deck.pasted": "Pasted decklist",
    "deck.mtgtop8": "MTGTop8 deck",
    "deck.archidekt": "Archidekt deck",
    "deck.cubecobra": "CubeCobra deck",
    "deck.cubecobracube": "CubeCobra cube",
    "grid.card.one": "card",
    "tile.remove": "Remove this card",
    "add.btn": "Add",
    "picker.tokens": "{n} matching tokens, pick one",
    "edit.face": "Face {n}",
    "edit.name": "Name",
    "edit.type": "Type line",
    "edit.text": "Text. Symbols in braces like {T}, {2}, {W} are drawn as icons",
    "err.archidektid": "Could not extract deck ID from Archidekt URL",
    "err.archidektempty": "Archidekt deck appears to be empty",
    "err.mtgtop8id": "Could not extract deck ID (d=…) from MTGTop8 URL",
    "err.mtgtop8empty": "MTGTop8 deck appears to be empty",
    "err.cubecobraid": "Could not extract cube or deck ID from CubeCobra URL",
    "err.cubecobraempty": "CubeCobra cube or deck appears to be empty",
    "err.url": "This link isn't from a supported site. Moxfield, Archidekt, MTGTop8 and CubeCobra links work.",
    "err.parse": "Could not parse any card from the pasted text",
    "err.notfound": "card not found on Scryfall",
    "err.notoken": "no token or emblem found with that name",
  },

  /* ---------------------------------------------------------- Português */
  pt: {
    "ctrl.cardlang": "Idioma das cartas",
    "ctrl.translator": "Tradutor",
    "ctrl.ratings": "[velocidade {s} / qualidade {q}]",
    "opt.ai": "IA especialista em MtG",
    "opt.google": "Google Tradutor",
    "opt.bing": "Microsoft Translator",
    "opt.mymemory": "MyMemory",
    "ctrl.version": "Versão preferida",
    "ctrl.maybeboard": "Em consideração",
    "ctrl.tokens": "Fichas",
    "opt.include": "Incluir",
    "opt.exclude": "Excluir",
    "btn.retry": "Tentar novamente as cartas com falha",
    "print.cutlines": "Linhas de corte",
    "print.paper": "Papel",
    "print.size": "Tamanho das cartas",
    "dlg.empty.title": "Sem decklist",
    "dlg.empty.body": "Você não informou uma URL de deck nem colou uma lista.<br>Começar com um deck vazio e adicionar cartas uma a uma?",
    "dlg.empty.start": "Começar deck vazio",
    "dlg.cancel": "Cancelar",
    "dlg.close": "Fechar",
    "dlg.edit.title": "Editar o texto traduzido",
    "dlg.save": "Salvar",
    "dlg.dfc.title": "Cartas de face dupla",
    "dlg.dfc.body.one": "Este deck contém {n} carta de face dupla.<br>Você quer imprimir também o verso ou apenas a frente?",
    "dlg.dfc.body.other": "Este deck contém {n} cartas de face dupla.<br>Você quer imprimir também o verso ou apenas a frente?",
    "dlg.dfc.both": "Frente + verso",
    "dlg.dfc.front": "Somente a frente",
    "status.resolving": "Resolvendo {n} cartas no Scryfall…",
    "status.lookuplang": "Procurando edições em {lang}…",
    "status.lookup": "Procurando edições…",
    "status.images": "Baixando imagens ({done}/{total})",
    "status.tokens.one": "Baixando {n} ficha…",
    "status.tokens.other": "Baixando {n} fichas…",
    "status.donefailed.one": "Concluído, mas {n} carta não pôde ser carregada: {list}",
    "status.donefailed.other": "Concluído, mas {n} cartas não puderam ser carregadas: {list}",
    "status.nocard": "Nenhuma carta pôde ser carregada. Confira a lista e tente de novo.",
    "status.loadingdeck": "Carregando a decklist…",
    "status.error": "Erro: {msg}",
    "status.updatefail": "Não foi possível atualizar {name}: {msg}",
    "status.printfail": "Não foi possível carregar essa edição de {name}: {msg}",
    "status.adding": "Adicionando {name}…",
    "deck.custom": "Deck personalizado",
    "deck.pasted": "Decklist colada",
    "deck.mtgtop8": "Deck do MTGTop8",
    "deck.archidekt": "Deck do Archidekt",
    "deck.cubecobra": "Deck do CubeCobra",
    "deck.cubecobracube": "Cube do CubeCobra",
    "grid.card.one": "carta",
    "tile.remove": "Remover esta carta",
    "add.btn": "Adicionar",
    "picker.tokens": "Escolha uma das {n} fichas encontradas",
    "edit.face": "Face {n}",
    "edit.name": "Nome",
    "edit.type": "Linha de tipo",
    "edit.text": "Texto. Símbolos entre chaves como {T}, {2}, {W} viram ícones",
    "err.archidektid": "Não foi possível extrair o ID do deck da URL do Archidekt",
    "err.archidektempty": "O deck do Archidekt parece estar vazio",
    "err.mtgtop8id": "Não foi possível extrair o ID do deck (d=…) da URL do MTGTop8",
    "err.mtgtop8empty": "O deck do MTGTop8 parece estar vazio",
    "err.cubecobraid": "Não foi possível extrair o ID do cube ou do deck da URL do CubeCobra",
    "err.cubecobraempty": "O cube ou o deck do CubeCobra parece estar vazio",
    "err.url": "Esse endereço não serve. Use um link do Moxfield, Archidekt, MTGTop8 ou CubeCobra",
    "err.parse": "Nenhuma carta pôde ser lida no texto colado",
    "err.notfound": "carta não encontrada no Scryfall",
    "err.notoken": "nenhuma ficha ou emblema encontrado com esse nome",
  },
};

/* ------------------------------------------------------------
 * Runtime
 * ---------------------------------------------------------- */

const UI_LANG_KEY = "proxy-mat-language";
let uiLang = "en";

const uiLangEntry = (code) => UI_LANGS.find((l) => l.code === code) || UI_LANGS[0];

// The files of src/i18n/locales/ leave their texts in LOCALES, whichever loads first.
const uiTexts = (code) => (STRINGS[code] ||= globalThis.LOCALES?.[code]);
function loadUiLang({ code, file }) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = file;
    script.onload = () => (uiTexts(code) ? resolve() : reject(Error(file)));
    script.onerror = () => {
      script.remove();
      reject(Error(file));
    };
    document.head.append(script);
  });
}

// Only substitutes placeholders that were actually passed, so rules-text
// braces in the strings themselves ({T}, {2}, {W}…) are left alone.
function t(key, params = {}) {
  const raw = STRINGS[uiLang]?.[key] ?? STRINGS.en[key] ?? key;
  return raw.replace(/\{(\w+)\}/g, (m, name) =>
    Object.prototype.hasOwnProperty.call(params, name) ? params[name] : m);
}

// Plural form of a counted noun: `base` is a key prefix whose variants are
// named after the CLDR categories ("grid.card.one", ".few", ".many",
// ".other"). Intl.PluralRules picks the category for the locale, and any
// category a language does not spell out falls back to ".other".
const pluralRules = new Map();
function plural(base, n, params = {}) {
  const tag = uiLangEntry(uiLang).tag;
  if (!pluralRules.has(tag)) pluralRules.set(tag, new Intl.PluralRules(tag));
  const key = `${base}.${pluralRules.get(tag).select(n)}`;
  const known = (k) => (STRINGS[uiLang]?.[k] ?? STRINGS.en[k]) !== undefined;
  return t(known(key) ? key : `${base}.other`, params);
}

// Browser preference → one of our locales ("pt-BR" → pt…).
function detectUiLang() {
  for (const pref of navigator.languages || [navigator.language || ""]) {
    const base = pref.toLowerCase().split("-")[0];
    if (UI_LANGS.some((l) => l.code === base)) return base;
  }
  return "en";
}

// Translate everything carrying a data-i18n* attribute. What comes with texts of its own,
// still on their way, keeps the words the page was written with (play-i18n.js).
function applyI18n() {
  const globals = { scryfall: LINK_SCRYFALL },
    known = (key) => (STRINGS[uiLang]?.[key] ?? STRINGS.en[key]) !== undefined;
  for (const el of document.querySelectorAll("[data-i18n]")) {
    if (!known(el.dataset.i18n)) continue;
    let text = t(el.dataset.i18n, globals);
    // Translator options: "<name> [speed ★☆☆ / quality ★★★]"
    if (el.dataset.stars) {
      const [s, q] = el.dataset.stars.split("|");
      text += " " + t("ctrl.ratings", { s, q });
    }
    el.textContent = text;
  }
  for (const el of document.querySelectorAll("[data-i18n-html]")) {
    el.innerHTML = t(el.dataset.i18nHtml, globals);
  }
  for (const el of document.querySelectorAll("[data-i18n-title]")) {
    if (known(el.dataset.i18nTitle)) el.title = t(el.dataset.i18nTitle, globals);
  }
  // Where the list of a select can be drawn, the note goes under the option
  // (src/styles); elsewhere it follows the text.
  const drawn = window.CSS?.supports?.("appearance", "base-select");
  for (const el of document.querySelectorAll("[data-i18n-note]")) {
    const note = t(el.dataset.i18nNote);
    el.dataset.text ||= el.textContent.trim();
    if (drawn) el.dataset.note = note;
    else el.textContent = `${el.dataset.text} (${note})`;
  }
  for (const el of document.querySelectorAll("[data-i18n-label]")) {
    el.label = t(el.dataset.i18nLabel);
  }
  for (const el of document.querySelectorAll("[data-i18n-placeholder]")) {
    el.placeholder = t(el.dataset.i18nPlaceholder, globals);
  }
  for (const el of document.querySelectorAll("[data-i18n-aria]")) {
    if (known(el.dataset.i18nAria)) el.setAttribute("aria-label", t(el.dataset.i18nAria, globals));
  }
}

// Switch the interface language: persist it, retranslate the static markup
// and let the app repaint whatever it rendered itself (grid, badges…).
let wantedLang = "";
function setUiLang(code, { persist = true } = {}) {
  const entry = uiLangEntry(code);
  wantedLang = entry.code;
  if (!uiTexts(entry.code)) {
    // Without the file the language stays as it was, and the menu shows it.
    loadUiLang(entry).then(
      () => wantedLang === entry.code && setUiLang(entry.code, { persist }),
      () => {
        wantedLang = uiLang;
        applyI18n();
        document.dispatchEvent(new CustomEvent("uilangchange", { detail: uiLang }));
        if (typeof setStatus === "function")
          setStatus(t("err.language"), null, true, () =>
            setUiLang(entry.code, { persist }),
          );
      },
    );
    return;
  }
  uiLang = entry.code;
  document.documentElement.lang = entry.tag;
  if (persist) {
    try { localStorage.setItem(UI_LANG_KEY, uiLang); } catch { /* private mode */ }
  }
  applyI18n();
  document.dispatchEvent(new CustomEvent("uilangchange", { detail: uiLang }));
}

let storedLang = null;
try { storedLang = localStorage.getItem(UI_LANG_KEY); } catch { /* private mode */ }
// Each language has its address, and the page is served in the one of its own.
const pageLang = document.documentElement.dataset.pageLang;
setUiLang(pageLang || storedLang || detectUiLang(), { persist: false });
