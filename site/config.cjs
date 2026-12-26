"use strict";
// The public address. A new domain changes here and in the compose file, which
// turns on the IndexNow ping.
const SITE = "https://proxy-mat.carlosandrealmeida.dev";
const NAME = "Proxy Mat";
// The interface and every page are translated into each of these. English has no prefix.
const LANGUAGES = {
  en: { prefix: "", tag: "en", og: "en_US", name: "English" },
  es: { prefix: "/es", tag: "es", og: "es_ES", name: "Español" },
  de: { prefix: "/de", tag: "de", og: "de_DE", name: "Deutsch" },
  ja: { prefix: "/ja", tag: "ja", og: "ja_JP", name: "日本語" },
  fr: { prefix: "/fr", tag: "fr", og: "fr_FR", name: "Français" },
  pt: { prefix: "/pt", tag: "pt-BR", og: "pt_BR", name: "Português" },
  ru: { prefix: "/ru", tag: "ru", og: "ru_RU", name: "Русский" },
  it: { prefix: "/it", tag: "it", og: "it_IT", name: "Italiano" },
};
// The IndexNow key is public: it only proves the ping came from whoever publishes the site.
const INDEXNOW = "5f1c7be2a94d4d0f8a36c1e7d2b90c44";
const TEXTS = Object.fromEntries(
  Object.keys(LANGUAGES).map((lang) => [lang, require(`./content/${lang}.json`)]),
);
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (all, key) => values[key] ?? all);
// Newest first.
const byDate = (decks) =>
  [...decks].sort((a, b) =>
    a.date === b.date ? (a.name < b.name ? -1 : 1) : a.date < b.date ? 1 : -1,
  );
module.exports = { byDate, SITE, NAME, LANGUAGES, INDEXNOW, TEXTS, fill };
