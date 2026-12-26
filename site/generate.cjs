"use strict";
// Gera o que buscadores e robôs de IA leem: a tela inicial em cada idioma, guia,
// sobre, precons de Commander, versões em Markdown, sitemap, robots e llms.txt.
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const { createHash } = require("node:crypto");
const { marked } = require("marked");
const { porData, SITE, NOME, LOCALES, INDEXNOW, TEXTOS, preencher } = require("./config.cjs");
const FIGURAS = require("./figures.cjs");
const A4A3 = require("./content/a4-or-a3.json");
const paginasDePrecons = require("./precons.cjs");

const LANGS = Object.keys(LOCALES);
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
  const full = LOCALES[lang].prefixo + (p === "/" ? "" : p);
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
  const files = [...html.matchAll(/<script src="([\w/-]*i18n\.js)"/g)].map((m) => m[1]);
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
  const idiomas = fs.readdirSync(path.join(root, "src/i18n/locales")).map((f) => read(`src/i18n/locales/${f}`));
  vm.runInNewContext(
    [...idiomas, ...files.map(read)].join("\n;\n") +
      "\n;globalThis.lidas = { ...STRINGS, ...LOCALES };",
    context,
  );
  return context.lidas;
}

// A mesma tradução que o navegador faz, já no HTML.
function traduzir(html, lang, STRINGS) {
  const t = (key) => STRINGS[lang]?.[key] ?? STRINGS.en[key];
  // O que só as páginas do site têm; o navegador não mexe nisso.
  html = html.replace(
    /(<[a-z0-9]+\b[^>]*?)\sdata-site="([^"]+)"([^>]*>)[^<]*/g,
    (_, a, key, b) => a + b + esc(TEXTOS[lang][key]),
  );
  html = html.replace(
    /\salt=""\s+data-site-alt="([^"]+)"/g,
    (_, key) => ` alt="${esc(TEXTOS[lang][key])}"`,
  );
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
    `<meta name="theme-color" media="(prefers-color-scheme: light)" content="#1c5563">`,
    `<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0f2c34">`,
    `<link rel="icon" href="/favicon.ico" sizes="32x32">`,
    `<link rel="icon" href="/icon.svg" type="image/svg+xml">`,
    `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`,
    `<link rel="manifest" href="/site.webmanifest">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${NOME}">`,
    `<meta property="og:title" content="${esc(titulo.replace(` | ${NOME}`, ""))}">`,
    `<meta property="og:description" content="${esc(descricao)}">`,
    `<meta property="og:url" content="${abs(lang, p)}">`,
    `<meta property="og:locale" content="${LOCALES[lang].og}">`,
    ...LANGS.filter((l) => l !== lang).map(
      (l) => `<meta property="og:locale:alternate" content="${LOCALES[l].og}">`,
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

// A mesa é a mesma página do início, num outro lugar dela; o número de decks
// que estão nela é posto pelo navegador.
const NAV = { "/": "inicio", "/#table": "home.table", "/precons": "home.preconLists", "/guide": "home.guide", "/about": "home.about" };
const links = (lang, p) =>
  Object.entries(NAV)
    .map(([to, key]) =>
      to === "/#table"
        ? `<a href="${url(lang, "/")}#table" data-table>${esc(TEXTOS[lang][key])}<b data-table-count></b></a>`
        : `<a href="${url(lang, to)}"${p === to ? ' aria-current="page"' : ""}>${esc(TEXTOS[lang][key])}</a>`,
    )
    .join("");
const rodape = (lang, p) => `<footer class="site-footer">
      <p>${esc(TEXTOS[lang].legal)}</p>
      <div class="notice-footer"><nav aria-label="${esc(TEXTOS[lang]["home.languages"])}">${LANGS.map(
        (l) =>
          `<a href="${url(l, p)}" hreflang="${l}" lang="${LOCALES[l].tag}"${l === lang ? ' aria-current="true"' : ""}>${LOCALES[l].nome}</a>`,
      ).join("")}</nav>
      <nav aria-label="${esc(TEXTOS[lang]["home.privacy"])}"><a href="${url(lang, "/privacy")}"${p === "/privacy" ? ' aria-current="page"' : ""}>${esc(TEXTOS[lang]["home.privacy"])}</a><button type="button" data-privacy-choice>${esc(TEXTOS[lang]["home.cookies"])}</button></nav></div>
    </footer>`;

// O mesmo cabeçalho do app, tirado do próprio index.html, com links no lugar do
// que lá depende dos decks abertos.
function moldura(html, STRINGS) {
  const marca = html.match(/<a class="app-brand"[\s\S]*?<\/a\s*>/)[0];
  const escala = html.match(/<div class="mat-scale"[\s\S]*?<\/div>/)[0];
  const tema = html.match(/<button\s+class="icon-button theme-toggle"[\s\S]*?<\/button>/)[0].replace(/\s+/g, " ");
  const google = html.match(/<svg viewBox="0 0 18 18"[\s\S]*?<\/svg>/)[0].replace(/\s+/g, " ");
  const globo = html.match(/class="lang-pick"[\s\S]*?(<svg[\s\S]*?<\/svg>)/)[1];
  const pessoa = html.match(/class="account-enter"[\s\S]*?(<svg[\s\S]*?<\/svg>)/)[1];
  return (lang, p) => {
    const t = (key) => esc(STRINGS[lang][key]),
      inicio = url(lang, "/");
    return `<header class="app-header">
      ${marca.replace('href="#"', `href="${inicio}"`)}
      <nav class="site-nav" aria-label="${NOME}">${links(lang, p)}</nav>
      ${escala}
      <div class="app-actions">
        <a rel="nofollow" href="${inicio}#library">${t("workspace.library")}</a>
        <label class="lang-pick" title="${t("main.language")}">${globo}<span>${lang.toUpperCase()}</span><select data-languages aria-label="${t("main.language")}">${LANGS.map(
          (l) => `<option value="${l}" data-href="${url(l, p)}"${l === lang ? " selected" : ""}>${LOCALES[l].nome}</option>`,
        ).join("")}</select></label>
        ${tema.replace(/data-i18n-aria="[^"]*" data-i18n-title="[^"]*"/, `aria-label="${t("main.theme")}" title="${t("main.theme")}"`)}
        <button class="account-enter" type="button" popovertarget="sign-in" data-account="enter">${pessoa}<span>${t("account.signin")}</span></button>
        <a class="icon-button" data-account="home" href="${inicio}" aria-label="${t("account.menu")}" hidden><span class="account-initial"></span></a>
      </div>
    </header>
    <div id="sign-in" class="workspace-menu sign-in" popover="auto">
      <p>${t("account.why")}</p>
      <a rel="nofollow" href="/api/account/sign-in?return=${encodeURIComponent(inicio)}">${google}<span>${t("account.enter")}</span></a>
    </div>`;
  };
}

// O mesmo quadro de precons na tela inicial e na lista.
const capas = (itens, { capa, lang, nomes, urgentes = 0 }) =>
  itens
    .map(
      (d, i) =>
        `<li><a href="${url(lang, `/precons/${d.slug}`)}"><img src="${capa(d.commanders[0].id)}" width="146" height="204"${i < urgentes ? "" : ' loading="lazy"'} decoding="async" alt=""><b>${esc(d.name)}</b><span>${esc(nomes(d))}</span></a></li>`,
    )
    .join("");

// A busca corta o que passa da largura dela. O japonês ocupa o dobro por letra.
const CABE = (lang) => (lang === "ja" ? { titulo: 33, descricao: 82 } : { titulo: 62, descricao: 160 });
// O nome do site sai do título comprido: a busca já o mostra em cima.
const comNome = (lang, titulo) =>
  `${titulo} | ${NOME}`.length > CABE(lang).titulo ? titulo : `${titulo} | ${NOME}`;
// Descrição comprida perde a última frase, que é só o convite para abrir.
const noTamanho = (lang, texto) =>
  texto.length > CABE(lang).descricao ? texto.replace(/(?<=[.。])\s*[^.。]+[.。]$/, "") : texto;

function pagina({ lang, p, titulo, descricao, corpo, md, css, js, topo, aviso, fonte = "", dados = [], extra, busca = true }) {
  const cabecalho = busca
    ? cabeca({ lang, p, titulo: comNome(lang, titulo), descricao, md, extra })
    : `    <title>${esc(titulo)} | ${NOME}</title>\n    <meta name="robots" content="noindex">\n    <link rel="icon" href="/icon.svg" type="image/svg+xml">\n`;
  return `<!doctype html>
<html lang="${LOCALES[lang].tag}">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
${cabecalho}${fonte}${css.map((f) => `    <link rel="stylesheet" href="/${f}">\n`).join("")}    <script defer src="/${js}"></script>
${dados.map((d) => `    ${json(d)}\n`).join("")}    <script type="speculationrules">{"prefetch":[{"where":{"and":[{"href_matches":"/*"},{"not":{"href_matches":"/api/*"}}]},"eagerness":"moderate"}]}</script>
  </head>
  <body class="page">
    ${topo(lang, busca ? p : "/")}
    <main class="page-main"><div class="page-sheet">
${corpo}
    </div></main>
    ${rodape(lang, busca ? p : "/")}
    ${aviso(lang)}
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

// Um assunto do guia: o texto de um lado e, do outro, o que se olha enquanto
// faz (desenho, tabela, pedido para a gráfica). Subtítulos viram colunas.
function secao(parte, id) {
  const desenho = (html) => {
    const figura = html.match(/<!-- figura: (\w+) -->/)?.[1];
    return [figura ? `<div class="figure">${FIGURAS[figura]}</div>` : "", html.replace(/<!--[\s\S]*?-->\s*/g, "")];
  };
  const [abre, ...jeitos] = parte.replace("<h2>", `<h2 id="${id}">`).split(/(?=<h3>)/);
  if (jeitos.length)
    return `<section class="ways-section">${abre}<div class="ways">${jeitos
      .map((j) => `<div>${desenho(j).join("")}</div>`)
      .join("")}</div></section>`;
  let [ver, texto] = desenho(abre);
  // Com desenho ao lado, a tabela segue o texto.
  const comDesenho = !!ver;
  texto = texto.replace(/<table>[\s\S]*?<\/table>|<blockquote>[\s\S]*?<\/blockquote>/g, (bloco) => {
    // A espessura também aparece no tamanho dela.
    const feito = bloco.startsWith("<table>")
      ? `<div class="table">${bloco.replace(/<td>(\d)[.,](\d+) mm<\/td>/g, (td, a, b) => td.replace("<td>", `<td class="thick" style="--t:${a}.${b}">`))}</table></div>`.replace("</table></table>", "</table>")
      : bloco;
    if (comDesenho) return feito;
    ver += feito;
    return "";
  });
  const titulo = texto.match(/<h2[\s\S]*?<\/h2>/)[0];
  const resto = texto.replace(titulo, "").trim();
  return `<section>${titulo}${resto ? `<div class="body">${resto}</div>` : ""}${ver ? `<div class="show">${ver}</div>` : ""}</section>`;
}

// A conta das duas folhas. Sai pronta para 100 cartas, sem preço; o navegador a
// refaz com os números de cada um (pagina.js).
function conta(lang, STRINGS) {
  const t = A4A3[lang],
    formas = Object.fromEntries(
      Object.entries(STRINGS[lang])
        .filter(([k]) => k.startsWith("main.sheets."))
        .map(([k, v]) => [k.slice(12), v]),
    ),
    folhas = (n) =>
      (formas[new Intl.PluralRules(LOCALES[lang].tag).select(n)] || formas.other).replace("{n}", n),
    campo = (nome, texto, extra) =>
      `<label><span>${esc(texto)}</span><input name="${nome}" type="text" autocomplete="off" ${extra}></label>`,
    papel = (nome, figura, n) =>
      `<div class="math-paper" data-paper="${nome}"><div class="figure">${figura}</div><b>${nome.toUpperCase()}</b><span data-sheets>${esc(folhas(n))}</span><span data-total></span><span data-each></span></div>`;
  return `<div class="paper-math" data-math="${esc(JSON.stringify({ tag: LOCALES[lang].tag, real: lang === "pt", folhas: formas, ...t, titulo: undefined, descricao: undefined }))}">
<form class="math-in">${campo("cards", t.cards, 'inputmode="numeric" maxlength="5" value="100"')}${campo("a4", t.a4, 'inputmode="decimal" maxlength="10"')}${campo("a3", t.a3, 'inputmode="decimal" maxlength="10"')}</form>
<div class="math-say"><p role="status">${esc(preencher(t.times, { x: 2 }))}</p><a class="action" href="${url(lang, "/")}#table&amp;paper=a3" rel="nofollow">${esc(preencher(t.make, { paper: "A3" }))}</a></div>
<div class="math-out">${papel("a4", FIGURAS.folhaA4, 12)}${papel("a3", FIGURAS.folhaA3, 6)}</div>
</div>`;
}

// O mesmo deck pode ter saído mais de uma vez: na edição de colecionador ou, anos
// depois, no Commander Anthology. Com a lista igual ele é um deck só, com as
// versões para escolher. Vale por principal a primeira, e a comum antes da de
// colecionador.
const COLECIONADOR = / Collector['’]s Edition/i;
function juntar(decks) {
  const grupos = new Map();
  for (const d of decks) {
    const lista = Object.values(d.perfil.lista)
      .flat()
      .map(([nome, n]) => `${n} ${nome}`)
      .sort()
      .join("\n");
    if (!grupos.has(lista)) grupos.set(lista, []);
    grupos.get(lista).push(d);
  }
  return [...grupos.values()].map((versoes) => {
    versoes.sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        COLECIONADOR.test(a.name) - COLECIONADOR.test(b.name) ||
        a.name.localeCompare(b.name),
    );
    return { ...versoes[0], versoes };
  });
}

function precons(root) {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(root, "data", f), "utf8"));
  const paginas = read("precons-pages.json");
  const lista = read("precons-index.json").decks.filter((d) => paginas[d.fileName]);
  // Alguns nomes voltaram anos depois com outra lista: esses levam a coleção.
  const enderecos = (decks) => {
    const vezes = new Map();
    for (const d of decks) vezes.set(slug(d.name), (vezes.get(slug(d.name)) || 0) + 1);
    return (d) => {
      const base = slug(d.name),
        repete = vezes.get(base) > 1;
      return { repete, slug: repete ? `${base}-${d.code.toLowerCase()}` : base };
    };
  };
  const juntos = juntar(lista.map((d) => ({ ...d, ...paginas[d.fileName] }))),
    antes = enderecos(lista),
    agora = enderecos(juntos);
  return juntos
    .map((d) => {
      const { cards } = read(`precons/${d.fileName}.json`);
      const { repete, slug: endereco } = agora(d);
      const grupo = (fn) => cards.filter(fn);
      const total = cards
        .filter((c) => c.section !== "sideboard")
        .reduce((n, c) => n + c.qty, 0);
      return {
        ...d,
        total,
        titulo: repete ? `${d.name} (${d.set})` : d.name,
        slug: endereco,
        versoes: d.versoes.map((v) => ({
          ...v,
          ancora: COLECIONADOR.test(v.name) ? "collectors-edition" : v.code.toLowerCase(),
          // O endereço que ela teve quando era uma página à parte.
          antes: antes(v).slug,
        })),
        grupos: {
          comandante: grupo((c) => c.section === "commander"),
          deck: grupo((c) => c.section === "mainboard" && !BASICOS.test(c.name)),
          basicos: grupo((c) => c.section === "mainboard" && BASICOS.test(c.name)),
        },
      };
    })
    .sort((a, b) => (a.date === b.date ? (a.name < b.name ? -1 : 1) : a.date < b.date ? 1 : -1));
}

function gerar({ root, emit, html, css, js, idiomas }) {
  const STRINGS = strings(root);
  const decks = precons(root);
  const topo = moldura(html, STRINGS);
  // O aviso do app também está nas páginas, já no idioma de cada uma.
  const doAviso = html.match(/<section id="privacy-notice"[\s\S]*?<\/section>/)[0];
  const aviso = (lang) =>
    traduzir(doAviso, lang, STRINGS).replace('href="/privacy"', `href="${url(lang, "/privacy")}"`);
  const nomes = (lang) => (d) => d.commanders.map((c) => c.name).join(TEXTOS[lang].e);
  // A fonte chega junto com o estilo, como na tela inicial.
  // Quem escolheu claro ou escuro também vê assim desde o começo.
  const fonte = [
    html.match(/<meta name="color-scheme"[^>]*>/)[0],
    html.match(/<script data-theme-first>[\s\S]*?<\/script>/)[0],
    ...html.match(/<link\s+rel="preload"[^>]*>/g),
  ]
    .map((tag) => tag.replace(/\s+/g, " "))
    .join("\n    ");
  const montar = (o) => pagina({ css, js, topo, aviso, fonte: `    ${fonte}\n`, ...o });
  for (const f of ["folha.webp", "folha-380.webp"])
    emit(f, fs.readFileSync(path.join(root, "data", f)));
  // As outras densidades da régua, que a página cita só no srcset.
  for (const f of ["img/ruler-2x.webp", "img/ruler-3x.webp"])
    emit(f, fs.readFileSync(path.join(root, f)));
  const urls = [];
  const textos = (nome, lang) =>
    fs.readFileSync(path.join(__dirname, "content", `${nome}.${lang}.md`), "utf8").replace(/\r\n/g, "\n");
  const semFiguras = (md) => md.replace(/<!--[\s\S]*?-->\s*/g, "");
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
  const copias = new Set(fs.readdirSync(path.join(root, "data", "covers")));
  const capa = (id) =>
    copias.has(`${id}.webp`)
      ? `/${guardada(path.join(root, "data", "covers", `${id}.webp`), id)}`
      : imagem(id);
  const guardada = (file, id) => {
    const name = `covers/${id}.webp`;
    if (!guardadas.has(name)) emit(name, fs.readFileSync(file));
    guardadas.add(name);
    return name;
  };
  const guardadas = new Set();
  const P = paginasDePrecons({
    decks,
    url,
    capa,
    imagem,
    nomes,
    slug,
    t: (lang, k) => STRINGS[lang][k],
    colecionador: COLECIONADOR,
  });
  const absoluto = (md) => semFiguras(md).replace(/\]\(\//g, `](${SITE}/`);

  // Tela inicial: o próprio site, já no idioma, com os precons novos embaixo.
  for (const lang of LANGS) {
    const T = TEXTOS[lang];
    const novos = capas(decks.slice(0, 14), { capa, lang, nomes: nomes(lang) });
    const dados = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "WebSite",
          "@id": `${SITE}/#site`,
          name: NOME,
          url: `${SITE}/`,
          inLanguage: LANGS.map((l) => LOCALES[l].tag),
        },
        {
          "@type": "WebApplication",
          name: NOME,
          url: abs(lang, "/"),
          description: T.homeDescricao,
          inLanguage: LOCALES[lang].tag,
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
      .replace(/<html\b[^>]*>/, `<html lang="${LOCALES[lang].tag}" data-page-lang="${lang}">`)
      .replace(/[ \t]*<title>[^<]*<\/title>\r?\n/, () =>
        cabeca({ lang, p: "/", titulo, descricao: T.homeDescricao, md: "/index.md", extra: json(dados) }),
      )
      .replace(/[ \t]*<link\s+rel="icon"[^>]*data:[^>]*>\r?\n/, "")
      .replace(/(<ul id="home-precons"[^>]*>)\s*(<\/ul>)/, (_, a, b) => a + novos + b)
      // Só o inglês, que é o endereço sem idioma, manda cada um para o seu.
      .replace(/[ \t]*<script data-choose-language>[\s\S]*?<\/script>\r?\n/, (tag) =>
        lang === "en"
          ? tag.replace(" data-choose-language", "").replace("[]", JSON.stringify(LANGS.slice(1)))
          : "",
      )
      .replace(/(<(nav|div)\b[^>]*data-site-links[^>]*>)\s*(<\/\2>)/g, (_, a, _t, b) =>
        a.replace(" data-site-links", "") + links(lang, "/") + b,
      )
      .replace(/<footer id="site-footer"[^>]*><\/footer>/, rodape(lang, "/").replace("<footer ", '<footer data-home '))
      .replace('href="/privacy" data-i18n', `href="${url(lang, "/privacy")}" data-i18n`)
      .replace(/href="\/precons" data-all/, `href="${url(lang, "/precons")}"`)
      .replace(/[ \t]*<script defer src/, (tag) =>
        idiomas[lang] ? `    <script defer src="${idiomas[lang]}"></script>\n${tag}` : tag,
      );
    emit(`${arquivo(lang, "/")}.html`, pagina);
    anotar(lang, "/", titulo + T.homeDescricao + novos);
  }

  const forma = (md) => [...md.matchAll(/^(##+) /gm)].map((m) => m[1]).join();
  for (const nome of ["guide", "about", "a4-or-a3", "privacy"])
    for (const lang of LANGS) {
      const T =
          nome === "a4-or-a3"
            ? {
                ...TEXTOS[lang],
                [`${nome}Titulo`]: A4A3[lang].titulo,
                [`${nome}Descricao`]: A4A3[lang].descricao,
                [`home.${nome}`]: A4A3[lang].more,
              }
            : TEXTOS[lang],
        p = `/${nome}`,
        ingles = textos(nome, "en"),
        // Tradução que ainda não acompanhou o texto novo dá lugar ao inglês.
        emDia = forma(textos(nome, lang)) === forma(ingles),
        md = emDia ? textos(nome, lang) : ingles;
      // A âncora vem do título em inglês, a mesma em todos os idiomas.
      const ancoras = [...ingles.matchAll(/^## (.*)/gm)].map((m) => slug(m[1]));
      const [abertura, ...partes] = marked.parse(md).split(/(?=<h2>)/);
      const titulos = partes.map((parte) => parte.match(/<h2>([\s\S]*?)<\/h2>/)[1]);
      const corpo = partes.map((parte, i) => secao(parte, ancoras[i])).join("\n");
      const indice =
        nome === "guide"
          ? `<nav class="toc" aria-label="${esc(T["home.guide"])}"><ul>${titulos.map((t, i) => `<li><a href="#${ancoras[i]}">${t}</a></li>`).join("")}</ul></nav>`
          : "";
      emit(`${arquivo(lang, p)}.md`, absoluto(md));
      emit(
        `${arquivo(lang, p)}.html`,
        montar({
          lang,
          p,
          titulo: T[`${nome}Titulo`],
          descricao: T[`${nome}Descricao`],
          md: `${url(lang, p)}.md`,
          corpo: `<article class="${nome === "privacy" ? "about" : nome}"${emDia ? "" : ' lang="en"'}>\n<header class="finder-head">${abertura.replace("<!-- conta -->", "").replace("<p>", '<p class="lead">')}</header>${abertura.includes("<!-- conta -->") ? conta(lang, STRINGS) : ""}\n${indice}<div class="topics">\n${corpo}</div></article>`,
          dados: [trilha(lang, [[T[`home.${nome}`], p]])],
        }),
      );
      anotar(lang, p, md);
    }

  for (const lang of LANGS) {
    const T = TEXTOS[lang],
      tag = LOCALES[lang].tag;
    const data = (iso) =>
      new Date(`${iso}T12:00:00Z`).toLocaleDateString(tag === "en" ? "en-US" : tag, {
        dateStyle: "long",
        timeZone: "UTC",
      });
    emit(
      `${arquivo(lang, "/precons")}.html`,
      montar({
        lang,
        p: "/precons",
        titulo: T.preconsTitulo,
        descricao: preencher(T.preconsDescricao, { n: decks.length }),
        corpo: P.indice(lang),
        dados: [trilha(lang, [[T["home.preconLists"], "/precons"]])],
      }),
    );
    anotar(lang, "/precons", P.decks.map((d) => d.slug + P.textos(lang, d).faz).join());

    for (const k of P.comPagina) {
      const p = P.pagina(k),
        t = P.tema(lang, k),
        dentro = P.decks.filter((d) => d.temas.includes(k));
      emit(
        `${arquivo(lang, p)}.html`,
        montar({
          lang,
          p,
          titulo: t.titulo,
          descricao: t.texto,
          corpo: P.indice(lang, k),
          dados: [trilha(lang, [[T.preconsH1, "/precons"], [t.nome, p]])],
        }),
      );
      anotar(lang, p, t.texto + dentro.map((d) => d.slug).join());
    }

    for (const d of P.decks) {
      const p = `/precons/${d.slug}`;
      const info = {
        nome: d.name,
        total: d.total,
        comandantes: nomes(lang)(d),
        colecao: d.set,
        ano: d.date.slice(0, 4),
        data: data(d.date),
      };
      const grupos = [
        [d.grupos.comandante.length > 1 ? T.comandantes : T.comandante, d.grupos.comandante],
        [T.deck, d.grupos.deck],
        [T.basicos, d.grupos.basicos],
      ].filter(([, cartas]) => cartas.length);
      const vizinhos = P.decks.filter((o) => o.code === d.code && o !== d);
      const t = P.textos(lang, d);
      // Em russo a data já acaba em ponto.
      const linhaDe = (v) =>
        preencher(T.deckLinha, { ...info, colecao: v.set, data: data(v.date) }).replace(/\.\.$/, ".");
      const linha = linhaDe(d);
      if (lang === "en")
        emit(
          `precons/${d.slug}.md`,
          `# ${d.name}\n\n${linha} ${d.total} cards. Print it at ${abs("en", p)}\n\n${d.versoes.length > 1 ? `The same list came out as: ${d.versoes.map((v) => P.versao("en", d, v)).join("; ")}\n\n` : ""}${[t.faz, t.joga].filter(Boolean).join(" ")}\n\nThemes: ${d.temas.map((k) => P.nomeTema("en", k, d)).join(", ")}\n\n${grupos
            .map(([t, cartas]) => `## ${t}\n\n${cartas.map((c) => `- ${c.qty} ${c.name} (${c.set.toUpperCase()}) ${c.cn}`).join("\n")}\n`)
            .join("\n")}`,
        );
      emit(
        `${arquivo(lang, p)}.html`,
        montar({
          lang,
          p,
          titulo: preencher(T.deckTitulo, { nome: d.titulo }),
          descricao: t.attr
            ? noTamanho(lang, preencher(T.deckDescricao, info))
            : noTamanho(lang, `${t.faz} ${preencher(T.deckDescricaoCurta, info)}`),
          md: `/precons/${d.slug}.md`,
          extra: '<link rel="preconnect" href="https://cards.scryfall.io">',
          corpo: P.deck(lang, d, {
            linha,
            linhaDe,
            vizinhos,
            capas: capas(vizinhos.slice(0, 8), { capa, lang, nomes: nomes(lang) }),
          }),
          dados: [trilha(lang, [[T.preconsH1, "/precons"], [d.name, p]])],
        }),
      );
      anotar(lang, p, linha + t.faz + t.joga + JSON.stringify(d.grupos), d.date);
    }
  }

  // O endereço que uma versão já teve leva ao deck, com ela escolhida
  // (server/app.cjs).
  const mudaram = {};
  for (const d of decks)
    for (const [i, v] of d.versoes.entries()) {
      if (v.antes === d.slug) continue;
      const fim = i ? `#${v.ancora}` : "";
      for (const lang of LANGS)
        mudaram[url(lang, `/precons/${v.antes}`)] = url(lang, `/precons/${d.slug}`) + fim;
      mudaram[`/precons/${v.antes}.md`] = `/precons/${d.slug}.md`;
    }
  emit(".moved.json", JSON.stringify(mudaram));

  for (const lang of LANGS) {
    const T = TEXTOS[lang];
    emit(
      `${LOCALES[lang].prefixo.slice(1)}${lang === "en" ? "" : "/"}404.html`,
      montar({
        lang,
        p: "",
        titulo: T.naoAchei,
        busca: false,
        corpo: `<h1>${esc(T.naoAchei)}</h1><a class="action" href="${url(lang, "/")}">${esc(T["home.print"])}</a>`,
      }),
    );
  }

  const llms = `# ${NOME}

> ${NOME} is a free website that turns Magic: The Gathering decks into a PDF of playtest cards at real card size (63 × 88 mm). It runs in the browser and needs no account. Signing in with Google is optional and keeps the decks in sync between devices.

People paste a card list, a deck link from Archidekt, MTGTop8 or CubeCobra, or the name of a preconstructed deck. They check the cards, pick editions and quantities, and download a PDF with nine cards per A4 sheet or eighteen per A3 sheet. The A4 PDF also prints whole on US Letter paper at 100%. Several decks can share the same sheets. When an edition has a blurry scan, the site uses a sharper scan of the same card. Cards can be in 11 languages. The site is in ${LANGS.map((l) => new Intl.DisplayNames("en", { type: "language" }).of(l)).join(", ")}.

The cards are for personal playtesting. They are not valid in sanctioned events and must not be sold as real cards. The site is not affiliated with Wizards of the Coast.

## Pages

- [Print a deck](${abs("en", "/")}): the tool itself
- [How to print at the right size](${SITE}/guide.md): printer settings, paper, sleeves, cutting and sheets per deck
- [A4 or A3](${SITE}/a4-or-a3.md): which sheet is cheaper for proxies, with a calculator for sheets and price
- [Commander precons](${abs("en", "/precons")}): ${decks.length} preconstructed Commander decks, with what each one does, how it plays, colors, difficulty and the full list
- [About, credits and privacy](${SITE}/about.md): data sources, accounts, relation to Wizards of the Coast
- [Privacy](${SITE}/privacy.md): everything that is stored, why, for how long and how to erase it

## How to link to it

- A precon opens ready to print at \`${SITE}/#precon=FILE\`. The link is on the page of each deck.
- Every page of text has a Markdown version at the same address plus \`.md\`, for example ${SITE}/precons/${decks[0].slug}.md
- The other languages start with their code, for example ${abs("pt", "/guide")} or ${abs("es", "/guide")}

## Optional

- [Full text](${SITE}/llms-full.txt): the guide, A4 or A3, the about page and the index of every Commander precon
`;
  emit("llms.txt", llms);
  emit("index.md", llms);
  emit(
    "llms-full.txt",
    `${llms}\n${["guide", "a4-or-a3", "about", "privacy"].map((n) => absoluto(textos(n, "en"))).join("\n")}\n# Commander precons\n\n${P.decks
      .map((d) => `- [${d.name}](${SITE}/precons/${d.slug}.md): ${d.set}, ${d.date}, ${d.commanders.map((c) => c.name).join(" and ")}. ${P.textos("en", d).faz}`)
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
    ".pages.json",
    JSON.stringify({
      site: SITE,
      chave: INDEXNOW,
      paginas: urls.map((u) => [abs(u.lang, u.p), u.resumo]),
    }),
  );
  // Para os números de uso darem nome e tema aos precons (server/usage-queries.cjs).
  emit(
    ".precons.json",
    JSON.stringify(
      Object.fromEntries(
        P.decks.flatMap((d) =>
          d.versoes.map((v) => [
            v.fileName,
            { nome: v.name, slug: d.slug, cores: d.cores, temas: d.temas, comandantes: d.commanders.map((c) => c.name) },
          ]),
        ),
      ),
    ),
  );
  emit(
    "site.webmanifest",
    JSON.stringify({
      name: NOME,
      short_name: NOME,
      description: TEXTOS.en.homeDescricao,
      start_url: "/",
      display: "minimal-ui",
      background_color: "#1c5563",
      theme_color: "#1c5563",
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
