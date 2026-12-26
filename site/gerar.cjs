"use strict";
// Gera o que buscadores e robôs de IA leem: a tela inicial em cada idioma, guia,
// sobre, precons de Commander, versões em Markdown, sitemap, robots e llms.txt.
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const { createHash } = require("node:crypto");
const { marked } = require("marked");
const { maisNovos, SITE, NOME, IDIOMAS, INDEXNOW, TEXTOS } = require("./config.cjs");

const LANGS = Object.keys(IDIOMAS);
const BASICOS = /^(Snow-Covered )?(Plains|Island|Swamp|Mountain|Forest|Wastes)$/;
const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const slug = (s) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’.]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const url = (lang, p) => {
  const full = IDIOMAS[lang].prefixo + (p === "/" ? "" : p);
  return full || "/";
};
const abs = (lang, p) => SITE + url(lang, p).replace(/^\/$/, "/");
const json = (data) =>
  `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
const imagem = (id, size = "normal") =>
  `https://cards.scryfall.io/${size}/front/${id[0]}/${id[1]}/${id}.jpg`;

// Os textos da interface vivem nos scripts do site; um DOM vazio basta para lê-los.
function strings(root) {
  const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
  const html = read("index.html");
  const files = [...html.matchAll(/<script src="([\w-]*i18n\.js)"/g)].map((m) => m[1]);
  const context = {
    document: {
      getElementById: () => null,
      querySelectorAll: () => [],
      documentElement: { dataset: {} },
      dispatchEvent() {},
      addEventListener() {},
    },
    navigator: { languages: ["en"] },
    CustomEvent: class {},
    Intl,
  };
  context.window = context;
  vm.runInNewContext(
    files.map(read).join("\n;\n") + "\n;globalThis.lidas = STRINGS;",
    context,
  );
  return context.lidas;
}

// A mesma tradução que o navegador faz, já no HTML.
function traduzir(html, lang, STRINGS) {
  const t = (key) => STRINGS[lang]?.[key] ?? STRINGS.en[key];
  html = html.replace(
    /<([a-z][a-z0-9]*)\b((?:"[^"]*"|[^">])*?\sdata-i18n="([^"]+)"(?:"[^"]*"|[^">])*)>([^<]*)<\/\1(\s*)>/g,
    (all, tag, attrs, key, _text, space) => {
      const text = t(key);
      // Frases com lacuna e a nota dos tradutores ficam para o navegador.
      if (text == null || /\{\w+\}/.test(text) || /data-stars/.test(attrs)) return all;
      return `<${tag}${attrs}>${esc(text)}</${tag}${space}>`;
    },
  );
  return html.replace(/<[a-z][a-z0-9]*\b(?:"[^"]*"|[^">])*>/g, (tag) => {
    for (const [data, attr] of [
      ["placeholder", "placeholder"],
      ["title", "title"],
      ["aria", "aria-label"],
      ["label", "label"],
    ]) {
      const key = tag.match(new RegExp(`\\sdata-i18n-${data}="([^"]+)"`))?.[1];
      const text = key && t(key);
      if (!text || /\{\w+\}/.test(text)) continue;
      const bare = tag.replace(new RegExp(`\\s${attr}="[^"]*"`), "");
      tag = bare.replace(/^<[a-z0-9]+/, (m) => `${m} ${attr}="${esc(text)}"`);
    }
    return tag;
  });
}

function cabeca({ lang, p, titulo, descricao, md, extra = "" }) {
  const alternates = LANGS.map(
    (l) => `<link rel="alternate" hreflang="${l}" href="${abs(l, p)}">`,
  );
  return [
    `<title>${esc(titulo)}</title>`,
    `<meta name="description" content="${esc(descricao)}">`,
    `<link rel="canonical" href="${abs(lang, p)}">`,
    ...alternates,
    `<link rel="alternate" hreflang="x-default" href="${abs("en", p)}">`,
    md ? `<link rel="alternate" type="text/markdown" href="${md}">` : "",
    `<meta name="robots" content="max-image-preview:large">`,
    `<meta name="theme-color" content="#11141a">`,
    `<link rel="icon" href="/favicon.ico" sizes="32x32">`,
    `<link rel="icon" href="/icon.svg" type="image/svg+xml">`,
    `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`,
    `<link rel="manifest" href="/site.webmanifest">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${NOME}">`,
    `<meta property="og:title" content="${esc(titulo.replace(` | ${NOME}`, ""))}">`,
    `<meta property="og:description" content="${esc(descricao)}">`,
    `<meta property="og:url" content="${abs(lang, p)}">`,
    `<meta property="og:locale" content="${IDIOMAS[lang].og}">`,
    ...LANGS.filter((l) => l !== lang).map(
      (l) => `<meta property="og:locale:alternate" content="${IDIOMAS[l].og}">`,
    ),
    `<meta property="og:image" content="${SITE}/preview.png">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${NOME}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    extra,
  ]
    .filter(Boolean)
    .map((line) => `    ${line}\n`)
    .join("");
}

const MARCA =
  '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="5" y="3" width="18" height="24" rx="3"/><path d="M12 29h12a3 3 0 0 0 3-3V9"/></svg>';

function pagina({ lang, p, titulo, descricao, corpo, md, css, dados = [], extra, busca = true }) {
  const T = TEXTOS[lang],
    outro = LANGS.find((l) => l !== lang);
  const nav = Object.entries(T.nav)
    .map(([key, nome]) => {
      const atual = p === `/${key}` ? ' aria-current="page"' : "";
      return `<a href="${url(lang, `/${key}`)}"${atual}>${nome}</a>`;
    })
    .join("");
  const cabecalho = busca
    ? cabeca({ lang, p, titulo: `${titulo} | ${NOME}`, descricao, md, extra })
    : `    <title>${esc(titulo)} | ${NOME}</title>\n    <meta name="robots" content="noindex">\n    <link rel="icon" href="/icon.svg" type="image/svg+xml">\n`;
  return `<!doctype html>
<html lang="${IDIOMAS[lang].tag}">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
${cabecalho}    <link rel="stylesheet" href="/${css}">
${dados.map((d) => `    ${json(d)}\n`).join("")}    <script type="speculationrules">{"prefetch":[{"where":{"href_matches":"/*"},"eagerness":"moderate"}]}</script>
  </head>
  <body>
    <header class="topo">
      <a class="marca" href="${url(lang, "/")}">${MARCA}<span>${NOME}</span></a>
      <nav aria-label="${T.navegacao}">${nav}</nav>
      <a class="acao" href="${url(lang, "/")}">${T.abrir}</a>
    </header>
    <main>
${corpo}
    </main>
    <footer>
      <p>${T.legal}</p>
      ${busca ? `<a href="${url(outro, p)}" hreflang="${outro}" lang="${IDIOMAS[outro].tag}">${IDIOMAS[outro].nome}</a>` : ""}
    </footer>
  </body>
</html>
`;
}

const trilha = (lang, itens) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [[TEXTOS[lang].inicio, "/"], ...itens].map(([name, p], i) => ({
    "@type": "ListItem",
    position: i + 1,
    name,
    item: abs(lang, p),
  })),
});

function precons(root) {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(root, "data", f), "utf8"));
  const paginas = read("precons-pages.json");
  const lista = read("precons-index.json").decks.filter((d) => paginas[d.fileName]);
  const repetidos = new Map();
  for (const d of lista) repetidos.set(slug(d.name), (repetidos.get(slug(d.name)) || 0) + 1);
  return lista
    .map((d) => {
      const { cards } = read(`precons/${d.fileName}.json`);
      const base = slug(d.name);
      const grupo = (fn) => cards.filter(fn);
      const total = cards
        .filter((c) => c.section !== "sideboard")
        .reduce((n, c) => n + c.qty, 0);
      return {
        ...d,
        ...paginas[d.fileName],
        total,
        // Alguns nomes voltaram anos depois com outra lista.
        titulo: repetidos.get(base) > 1 ? `${d.name} (${paginas[d.fileName].set})` : d.name,
        slug: repetidos.get(base) > 1 ? `${base}-${d.code.toLowerCase()}` : base,
        grupos: {
          comandante: grupo((c) => c.section === "commander"),
          deck: grupo((c) => c.section === "mainboard" && !BASICOS.test(c.name)),
          basicos: grupo((c) => c.section === "mainboard" && BASICOS.test(c.name)),
        },
      };
    })
    .sort((a, b) => (a.date === b.date ? (a.name < b.name ? -1 : 1) : a.date < b.date ? 1 : -1));
}

function gerar({ root, emit, html, css }) {
  const STRINGS = strings(root);
  const decks = precons(root);
  const urls = [];
  const textos = (nome, lang) =>
    fs.readFileSync(path.join(__dirname, "textos", `${nome}.${lang}.md`), "utf8").replace(/\r\n/g, "\n");
  const arquivo = (lang, p) => (p === "/" ? (lang === "en" ? "index" : lang) : url(lang, p).slice(1));
  // O que a página diz, sem os endereços com hash: só mudança de verdade conta.
  const anotar = (lang, p, conteudo, data) =>
    urls.push({
      lang,
      p,
      data,
      resumo: createHash("sha256").update(conteudo).digest("hex").slice(0, 16),
    });
  // Sem a cópia do tamanho certo, vale a do Scryfall.
  const capa = (id) => {
    const file = path.join(root, "data", "capas", `${id}.webp`);
    return fs.existsSync(file) ? `/${guardada(file, id)}` : imagem(id);
  };
  const guardada = (file, id) => {
    const name = `capas/${id}.webp`;
    if (!guardadas.has(name)) emit(name, fs.readFileSync(file));
    guardadas.add(name);
    return name;
  };
  const guardadas = new Set();
  const absoluto = (md) => md.replace(/\]\(\//g, `](${SITE}/`);

  // Tela inicial: o próprio site, já no idioma, com os precons novos embaixo.
  for (const lang of LANGS) {
    const T = TEXTOS[lang];
    const novos = maisNovos(decks)
      .map(
        (d, i) =>
          `<li><a href="${url(lang, `/precons/${d.slug}`)}"><img src="${capa(d.commanders[0].id)}" width="146" height="204"${i ? (i < 3 ? "" : ' loading="lazy"') : ' fetchpriority="high"'} decoding="async" alt=""><span>${esc(d.name)}</span></a></li>`,
      )
      .join("");
    const dados = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "WebSite",
          "@id": `${SITE}/#site`,
          name: NOME,
          url: `${SITE}/`,
          inLanguage: LANGS.map((l) => IDIOMAS[l].tag),
        },
        {
          "@type": "WebApplication",
          name: NOME,
          url: abs(lang, "/"),
          description: T.homeDescricao,
          inLanguage: IDIOMAS[lang].tag,
          applicationCategory: "UtilitiesApplication",
          operatingSystem: "Any",
          browserRequirements: "Requires JavaScript",
          isAccessibleForFree: true,
          offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
          image: `${SITE}/preview.png`,
          isPartOf: { "@id": `${SITE}/#site` },
        },
      ],
    };
    const titulo = `${T.homeTitulo} | ${NOME}`;
    const pagina = traduzir(html, lang, STRINGS)
      .replace(/<html\b[^>]*>/, `<html lang="${IDIOMAS[lang].tag}"${lang === "en" ? "" : ` data-page-lang="${lang}"`}>`)
      .replace(/[ \t]*<title>[^<]*<\/title>\r?\n/, () =>
        cabeca({ lang, p: "/", titulo, descricao: T.homeDescricao, md: "/index.md", extra: json(dados) }),
      )
      .replace(/[ \t]*<link\s+rel="icon"[^>]*data:[^>]*>\r?\n/, "")
      .replace(/(<ul id="home-precons"[^>]*>)\s*(<\/ul>)/, (_, a, b) => a + novos + b)
      .replace(/(<a\b[^>]*\bdata-page="([^"]+)"[^>]*?)\shref="[^"]*"/g, (_, a, p) => `${a} href="${url(lang, p)}"`);
    emit(`${arquivo(lang, "/")}.html`, pagina);
    anotar(lang, "/", titulo + T.homeDescricao + novos);
  }

  for (const nome of ["guide", "about"])
    for (const lang of LANGS) {
      const T = TEXTOS[lang],
        p = `/${nome}`,
        md = textos(nome, lang);
      const corpo = marked
        .parse(md)
        .replace(/<h2>(.*?)<\/h2>/g, (_, t) => `<h2 id="${slug(t.replace(/<[^>]+>|&\w+;|&#\d+;/g, ""))}">${t}</h2>`)
        .replace(/<table>/g, '<div class="tabela"><table>')
        .replace(/<\/table>/g, "</table></div>");
      emit(`${arquivo(lang, p)}.md`, absoluto(md));
      emit(
        `${arquivo(lang, p)}.html`,
        pagina({
          lang,
          p,
          titulo: T[`${nome}Titulo`],
          descricao: T[`${nome}Descricao`],
          md: `${url(lang, p)}.md`,
          css,
          corpo: `<article class="texto">\n${corpo}</article>`,
          dados: [trilha(lang, [[T.nav[nome], p]])],
        }),
      );
      anotar(lang, p, md);
    }

  for (const lang of LANGS) {
    const T = TEXTOS[lang],
      tag = IDIOMAS[lang].tag;
    const data = (iso) =>
      new Date(`${iso}T12:00:00Z`).toLocaleDateString(tag === "en" ? "en-US" : tag, {
        dateStyle: "long",
        timeZone: "UTC",
      });
    const nomes = (d) => d.commanders.map((c) => c.name).join(T.e);

    const colecoes = Map.groupBy(decks, (d) => `${d.set}|${d.date.slice(0, 4)}`);
    const blocos = [...colecoes].map(([chave, itens]) => {
      const [colecao, ano] = chave.split("|");
      const titulo = colecao.includes(ano) ? colecao : `${colecao}, ${ano}`;
      return { titulo, itens };
    });
    emit(
      `${arquivo(lang, "/precons")}.html`,
      pagina({
        lang,
        p: "/precons",
        titulo: T.preconsTitulo,
        descricao: T.preconsDescricao(decks.length),
        css,
        corpo: `<h1>${T.preconsH1}</h1>
<p class="intro">${T.preconsIntro(decks.length)}</p>
${blocos
  .map(
    (b) =>
      `<section class="colecao"><h2>${esc(b.titulo)}</h2><ul>${b.itens
        .map(
          (d) =>
            `<li><a href="${url(lang, `/precons/${d.slug}`)}">${esc(d.name)}</a><span>${esc(nomes(d))}</span></li>`,
        )
        .join("")}</ul></section>`,
  )
  .join("\n")}`,
        dados: [trilha(lang, [[T.nav.precons, "/precons"]])],
      }),
    );
    anotar(lang, "/precons", decks.map((d) => d.slug).join());

    for (const d of decks) {
      const p = `/precons/${d.slug}`;
      const info = {
        nome: d.name,
        total: d.total,
        comandantes: nomes(d),
        colecao: d.set,
        ano: d.date.slice(0, 4),
        data: data(d.date),
      };
      const grupos = [
        [T.comandante[Number(d.grupos.comandante.length > 1)], d.grupos.comandante],
        [T.deck, d.grupos.deck],
        [T.basicos, d.grupos.basicos],
      ].filter(([, cartas]) => cartas.length);
      const soma = (cartas) => cartas.reduce((n, c) => n + c.qty, 0);
      const vizinhos = decks.filter((o) => o.code === d.code && o !== d);
      const linha = T.deckLinha(info);
      if (lang === "en")
        emit(
          `precons/${d.slug}.md`,
          `# ${d.name}\n\n${linha} ${d.total} cards. Print it at ${abs("en", p)}\n\n${grupos
            .map(([t, cartas]) => `## ${t}\n\n${cartas.map((c) => `- ${c.qty} ${c.name} (${c.set.toUpperCase()}) ${c.cn}`).join("\n")}\n`)
            .join("\n")}`,
        );
      emit(
        `${arquivo(lang, p)}.html`,
        pagina({
          lang,
          p,
          titulo: T.deckTitulo(d.titulo),
          descricao: T.deckDescricao(info),
          md: `/precons/${d.slug}.md`,
          css,
          extra: '<link rel="preconnect" href="https://cards.scryfall.io">',
          corpo: `<nav class="trilha"><a href="${url(lang, "/precons")}">${T.preconsH1}</a></nav>
<div class="deck">
<div class="capa">${d.commanders
            .slice(0, 2)
            .map(
              (c, i) =>
                `<img src="${imagem(c.id)}" width="488" height="680" alt="${esc(c.name)}"${i ? "" : ' fetchpriority="high"'}>`,
            )
            .join("")}</div>
<div class="lista"><h1>${esc(d.name)}</h1>
<p class="intro">${esc(linha)}</p>
<a class="acao grande" href="${url(lang, "/")}#precon=${encodeURIComponent(d.fileName)}">${T.imprimir}</a>
${grupos
  .map(
    ([t, cartas]) =>
      `<h2>${t} <small>${soma(cartas)}</small></h2><ul class="cartas">${cartas.map((c) => `<li><b>${c.qty}</b> ${esc(c.name)}</li>`).join("")}</ul>`,
  )
  .join("\n")}
${vizinhos.length ? `<h2>${esc(T.mesma(d.set))}</h2><ul class="vizinhos">${vizinhos.map((o) => `<li><a href="${url(lang, `/precons/${o.slug}`)}">${esc(o.name)}</a></li>`).join("")}</ul>` : ""}
</div></div>`,
          dados: [trilha(lang, [[T.preconsH1, "/precons"], [d.name, p]])],
        }),
      );
      anotar(lang, p, linha + JSON.stringify(d.grupos), d.date);
    }
  }

  const T = TEXTOS.en;
  emit(
    "404.html",
    pagina({
      lang: "en",
      p: "",
      titulo: T.naoAchei,
      css,
      busca: false,
      corpo: LANGS.map(
        (l) =>
          `<section class="texto" lang="${IDIOMAS[l].tag}"><h${l === "en" ? 1 : 2}>${TEXTOS[l].naoAchei}</h${l === "en" ? 1 : 2}><p>${TEXTOS[l].naoAcheiTexto} <a href="${url(l, "/")}">${NOME}</a></p></section>`,
      ).join("\n"),
    }),
  );

  const llms = `# ${NOME}

> ${NOME} is a free website that turns Magic: The Gathering decks into a PDF of playtest cards at real card size (63 × 88 mm). It runs in the browser and needs no account. Signing in with Google is optional and keeps the decks in sync between devices.

People paste a card list, a deck link from Archidekt, MTGTop8 or CubeCobra, or the name of a preconstructed deck. They check the cards, pick editions and quantities, and download a PDF with nine cards per A4 or Letter sheet, or sixteen per A3 sheet. Several decks can share the same sheets. When an edition has a blurry scan, the site uses a sharper scan of the same card. Cards can be in 11 languages. The interface is complete in English and Portuguese.

The cards are for personal playtesting. They are not valid in sanctioned events and must not be sold as real cards. The site is not affiliated with Wizards of the Coast.

## Pages

- [Print a deck](${abs("en", "/")}): the tool itself
- [How to print at the right size](${SITE}/guide.md): printer settings, paper, sleeves, cutting and sheets per deck
- [Commander precons](${abs("en", "/precons")}): full lists of ${decks.length} preconstructed Commander decks
- [About, credits and privacy](${SITE}/about.md): data sources, what is stored, relation to Wizards of the Coast

## How to link to it

- A precon opens ready to print at \`${SITE}/#precon=FILE\`. The link is on the page of each deck.
- Every page of text has a Markdown version at the same address plus \`.md\`, for example ${SITE}/precons/${decks[0].slug}.md
- Portuguese pages start with /pt, for example ${abs("pt", "/guide")}

## Optional

- [Full text](${SITE}/llms-full.txt): the guide, the about page and the index of every Commander precon
`;
  emit("llms.txt", llms);
  emit("index.md", llms);
  emit(
    "llms-full.txt",
    `${llms}\n${["guide", "about"].map((n) => absoluto(textos(n, "en"))).join("\n")}\n# Commander precons\n\n${decks
      .map((d) => `- [${d.name}](${SITE}/precons/${d.slug}.md): ${d.set}, ${d.date}, ${d.commanders.map((c) => c.name).join(" and ")}`)
      .join("\n")}\n`,
  );

  const TEXTO_EM = "2026-12-26";
  emit(
    "sitemap.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls
  .map(
    ({ lang, p, data }) =>
      `<url><loc>${abs(lang, p)}</loc><lastmod>${data > TEXTO_EM ? data : TEXTO_EM}</lastmod>${LANGS.map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${abs(l, p)}"/>`).join("")}<xhtml:link rel="alternate" hreflang="x-default" href="${abs("en", p)}"/></url>`,
  )
  .join("\n")}
</urlset>
`,
  );
  // Quem busca para responder a alguém entra pelo nome, para não restar dúvida.
  const robos = [
    "OAI-SearchBot", "ChatGPT-User", "GPTBot", "Claude-SearchBot", "Claude-User", "ClaudeBot",
    "PerplexityBot", "Perplexity-User", "Google-Extended", "Applebot", "Applebot-Extended",
    "MistralAI-User", "DuckAssistBot", "Amazonbot", "meta-externalagent", "CCBot",
  ];
  emit(
    "robots.txt",
    `User-agent: *\nDisallow: /api/\n\n${robos.map((r) => `User-agent: ${r}`).join("\n")}\nAllow: /\nDisallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\n`,
  );
  emit(`${INDEXNOW}.txt`, INDEXNOW);
  // Para o servidor saber o que mudou e avisar os buscadores (server/indexnow.cjs).
  emit(
    ".paginas.json",
    JSON.stringify({
      site: SITE,
      chave: INDEXNOW,
      paginas: urls.map((u) => [abs(u.lang, u.p), u.resumo]),
    }),
  );
  emit(
    "site.webmanifest",
    JSON.stringify({
      name: NOME,
      short_name: NOME,
      description: T.homeDescricao,
      start_url: "/",
      display: "minimal-ui",
      background_color: "#11141a",
      theme_color: "#11141a",
      icons: [
        { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      ],
    }),
  );
  for (const file of fs.readdirSync(path.join(__dirname, "img")))
    if (/\.(png|ico|svg)$/.test(file)) emit(file, fs.readFileSync(path.join(__dirname, "img", file)));
}

module.exports = { gerar, traduzir, slug };
