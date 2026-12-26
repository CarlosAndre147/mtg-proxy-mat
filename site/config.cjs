"use strict";
// Endereço público. Mudou o domínio, muda só aqui (e o compose, que liga o aviso
// aos buscadores).
const SITE = "https://playtest.carlosandrealmeida.dev";
const NOME = "Proxy Table";
// Os oito idiomas mais usados nos sites, todos com a interface e as páginas
// inteiras traduzidas. O inglês fica sem prefixo.
const IDIOMAS = {
  en: { prefixo: "", tag: "en", og: "en_US", nome: "English" },
  es: { prefixo: "/es", tag: "es", og: "es_ES", nome: "Español" },
  de: { prefixo: "/de", tag: "de", og: "de_DE", nome: "Deutsch" },
  ja: { prefixo: "/ja", tag: "ja", og: "ja_JP", nome: "日本語" },
  fr: { prefixo: "/fr", tag: "fr", og: "fr_FR", nome: "Français" },
  pt: { prefixo: "/pt", tag: "pt-BR", og: "pt_BR", nome: "Português" },
  ru: { prefixo: "/ru", tag: "ru", og: "ru_RU", nome: "Русский" },
  it: { prefixo: "/it", tag: "it", og: "it_IT", nome: "Italiano" },
};
// Chave pública do IndexNow: só prova que o aviso veio de quem publica o site.
const INDEXNOW = "5f1c7be2a94d4d0f8a36c1e7d2b90c44";
const TEXTOS = Object.fromEntries(
  Object.keys(IDIOMAS).map((lang) => [lang, require(`./textos/${lang}.json`)]),
);
const preencher = (texto, valores) =>
  texto.replace(/\{(\w+)\}/g, (tudo, nome) => valores[nome] ?? tudo);
// Do mais novo ao mais antigo.
const porData = (decks) =>
  [...decks].sort((a, b) =>
    a.date === b.date ? (a.name < b.name ? -1 : 1) : a.date < b.date ? 1 : -1,
  );
module.exports = { porData, SITE, NOME, IDIOMAS, INDEXNOW, TEXTOS, preencher };
