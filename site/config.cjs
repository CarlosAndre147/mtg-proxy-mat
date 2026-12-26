"use strict";
// Endereço público. Mudou o domínio, muda só aqui (e o compose, que liga o aviso
// aos buscadores).
const SITE = "https://playtest.carlosandrealmeida.dev";
const NOME = "Proxy Table";
// Só entram idiomas com a interface e as páginas inteiras traduzidas.
const IDIOMAS = {
  en: { prefixo: "", tag: "en", og: "en_US", nome: "English" },
  pt: { prefixo: "/pt", tag: "pt-BR", og: "pt_BR", nome: "Português" },
};
// Chave pública do IndexNow: só prova que o aviso veio de quem publica o site.
const INDEXNOW = "5f1c7be2a94d4d0f8a36c1e7d2b90c44";
const TEXTOS = {
  en: {
    homeTitulo: "Print MTG proxies at real card size, free",
    homeDescricao:
      "Paste a decklist, a deck link or the name of a Commander precon and download a PDF with every card at 63 × 88 mm. Free, no account needed.",
    guideTitulo: "How to print MTG proxies at the right size",
    guideDescricao:
      "Printer settings, paper, sleeves, cutting and how many sheets a deck takes, so your Magic proxies come out at 63 × 88 mm.",
    aboutTitulo: "About, credits and privacy",
    aboutDescricao:
      "What Proxy Table is, where the card data comes from and what is stored when you use it.",
    preconsTitulo: "Commander precon decklists to print",
    preconsH1: "Commander precons",
    preconsDescricao: (n) =>
      `Full card lists of ${n} Commander preconstructed decks, from 2011 to today. Open one to see the list and print it as proxies.`,
    preconsIntro: (n) =>
      `The ${n} Commander decks sold ready to play, newest first. Each page has the full list and opens the deck for printing in its exact edition.`,
    deckTitulo: (nome) => `${nome} decklist, ready to print`,
    deckDescricao: (d) =>
      `The ${d.total} cards of ${d.nome}, the ${d.comandantes} Commander precon from ${d.colecao} (${d.ano}). See the list and print it at real card size.`,
    deckLinha: (d) =>
      `Commander precon from ${d.colecao}, released on ${d.data}, led by ${d.comandantes}.`,
    imprimir: "Print this deck",
    mesma: (c) => `Other decks from ${c}`,
    comandante: ["Commander", "Commanders"],
    deck: "Deck",
    basicos: "Basic lands",
    navegacao: "Main",
    nav: { precons: "Precons", guide: "How to print", about: "About" },
    abrir: "Print a deck",
    e: " and ",
    naoAchei: "This page does not exist",
    naoAcheiTexto: "The address may have changed.",
    legal:
      "Not affiliated with or approved by Wizards of the Coast. Magic: The Gathering and its cards are property of Wizards of the Coast LLC.",
    inicio: "Home",
  },
  pt: {
    homeTitulo: "Imprimir proxies de Magic no tamanho certo, grátis",
    homeDescricao:
      "Cole uma lista, o link de um deck ou o nome de um precon de Commander e baixe um PDF com todas as cartas em 63 × 88 mm. De graça e sem cadastro.",
    guideTitulo: "Como imprimir proxies de Magic no tamanho certo",
    guideDescricao:
      "Configuração da impressora, papel, sleeve, corte e quantas folhas um deck gasta, para seus proxies saírem com 63 × 88 mm.",
    aboutTitulo: "Sobre, créditos e privacidade",
    aboutDescricao:
      "O que é o Proxy Table, de onde vêm os dados das cartas e o que fica guardado quando você usa.",
    preconsTitulo: "Listas dos precons de Commander para imprimir",
    preconsH1: "Precons de Commander",
    preconsDescricao: (n) =>
      `As listas completas de ${n} decks pré-construídos de Commander, de 2011 até hoje. Abra um para ver as cartas e imprimir como proxy.`,
    preconsIntro: (n) =>
      `Os ${n} decks de Commander vendidos prontos para jogar, do mais novo ao mais antigo. Cada página tem a lista completa e abre o deck para imprimir na edição exata.`,
    deckTitulo: (nome) => `Lista do ${nome} pronta para imprimir`,
    deckDescricao: (d) =>
      `As ${d.total} cartas do ${d.nome}, o precon de Commander de ${d.comandantes}, da coleção ${d.colecao} (${d.ano}). Veja a lista e imprima no tamanho real.`,
    deckLinha: (d) =>
      `Precon de Commander da coleção ${d.colecao}, lançado em ${d.data}, com ${d.comandantes} no comando.`,
    imprimir: "Imprimir este deck",
    mesma: (c) => `Outros decks de ${c}`,
    comandante: ["Comandante", "Comandantes"],
    deck: "Deck",
    basicos: "Terrenos básicos",
    navegacao: "Principal",
    nav: { precons: "Precons", guide: "Como imprimir", about: "Sobre" },
    abrir: "Imprimir um deck",
    e: " e ",
    naoAchei: "Esta página não existe",
    naoAcheiTexto: "O endereço pode ter mudado.",
    legal:
      "Sem ligação com a Wizards of the Coast nem aprovação dela. Magic: The Gathering e suas cartas pertencem à Wizards of the Coast LLC.",
    inicio: "Início",
  },
};
// Os seis precons da tela inicial.
const maisNovos = (decks) =>
  [...decks]
    .sort((a, b) =>
      a.date === b.date ? (a.name < b.name ? -1 : 1) : a.date < b.date ? 1 : -1,
    )
    .slice(0, 6);
module.exports = { maisNovos, SITE, NOME, IDIOMAS, INDEXNOW, TEXTOS };
