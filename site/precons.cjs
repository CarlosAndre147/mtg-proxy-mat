"use strict";
// As páginas dos precons: a lista com filtros, a mesma lista por jeito de jogar
// e a página de cada deck. O texto de cada um é escrito à mão em
// textos/precons/<idioma>.json; o precon novo, que ainda não tem, usa o texto
// do tema dele, tirado das próprias cartas (scripts/precons-perfil.cjs).
const fs = require("node:fs"),
  path = require("node:path");
const { TEXTOS, IDIOMAS, preencher } = require("./config.cjs");

const dir = path.join(__dirname, "textos", "precons");
const ler = (nome) => {
  const file = path.join(dir, `${nome}.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
};
const LANGS = Object.keys(IDIOMAS);
const ESCRITOS = Object.fromEntries(LANGS.map((l) => [l, ler(l)]));
const TEMAS = Object.fromEntries(LANGS.map((l) => [l, ler(`temas.${l}`)]));
const DECKS = ler("temas");
// Quantos decks um tema precisa ter para ganhar página.
const MINIMO = 3;
const CORES = ["w", "u", "b", "r", "g"];

const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const tema = (lang, k) => TEMAS[lang][k] || TEMAS.en[k];
// Enquanto um idioma não tem a tradução, o texto é o inglês, dito como inglês.
const emIngles = (lang, tem) => (tem || lang === "en" ? "" : ' lang="en"');

function completar(deck) {
  const manual = DECKS[deck.fileName],
    temas = manual?.temas || deck.perfil.temas;
  return {
    ...deck,
    temas,
    nivel: manual?.nivel || null,
    ano: deck.date.slice(0, 4),
    cores: deck.perfil.cores.toLowerCase(),
  };
}
function textos(lang, deck) {
  const seu = ESCRITOS[lang][deck.fileName],
    ingles = ESCRITOS.en[deck.fileName];
  if (seu || ingles) return { ...(seu || ingles), attr: emIngles(lang, seu) };
  const k = deck.temas[0];
  return { faz: tema(lang, k).texto, joga: "", attr: emIngles(lang, TEMAS[lang][k]) };
}

module.exports = ({ decks: todos, url, capa, imagem, nomes, slug, t: ui, colecionador }) => {
  const decks = todos.map(completar);
  const quantos = new Map();
  for (const d of decks) for (const k of d.temas) quantos.set(k, (quantos.get(k) || 0) + 1);
  const comPagina = [...quantos].filter(([, n]) => n >= MINIMO).map(([k]) => k);
  // O endereço vem do nome em inglês, o mesmo em todos os idiomas.
  const pagina = (k) => `/precons/theme/${slug(TEMAS.en[k].nome.replace("+1/+1", "plus-one"))}`;

  const pontos = (lang, cores) =>
    `<span class="pips" role="img" aria-label="${(cores || "c")
      .split("")
      .map((c) => TEXTOS[lang][`precons.${c}`])
      .join(", ")}">${(cores || "c")
      .split("")
      .map((c) => `<i data-c="${c}"></i>`)
      .join("")}</span>`;
  const nomeTema = (lang, k, d) =>
    k === "tribal" && d?.perfil.tribo
      ? `${tema(lang, k).nome} (${d.perfil.tribo})`
      : tema(lang, k).nome;
  const colecao = (d) => (d.set.includes(d.ano) ? d.set : `${d.set}, ${d.ano}`);

  // O que separa uma versão da outra: a coleção ou, na mesma coleção, a edição.
  const ano = (d) => d.date.slice(0, 4);
  const versao = (lang, d, v) =>
    colecionador.test(v.name)
      ? "Collector's Edition"
      : v !== d.versoes[0] || d.versoes.some((o) => o.code !== v.code)
        ? colecao({ ...v, ano: ano(v) })
        : TEXTOS[lang]["precons.comum"];
  // A mesma carta em cada versão, na ordem delas.
  function impressoes(d) {
    const filas = d.versoes.map((v) => {
      const fila = new Map();
      for (const [nome, , id] of Object.values(v.perfil.lista).flat())
        fila.set(nome, [...(fila.get(nome) || []), id]);
      return fila;
    });
    // O nome repetido (terrenos com duas artes) segue a ordem da lista.
    const vez = new Map();
    return {
      daLista(nome) {
        const n = vez.get(nome) || 0;
        vez.set(nome, n + 1);
        return filas.map((f) => f.get(nome)[n]);
      },
      doNome: (nome, id) => filas.map((f) => f.get(nome)?.[0] || id),
    };
  }

  const ficha = (lang, urgentes, noAno) => (d, i) => {
    const t = textos(lang, d);
    const varias = d.versoes.length > 1,
      anos = [...new Set(d.versoes.map(ano))].join(" "),
      // O que também se acha pela busca, sem estar escrito.
      busca = [
        ...d.temas.map((k) => nomeTema(lang, k, d)),
        ...(varias ? d.versoes.map((v) => `${v.name} ${v.set}`) : []),
        anos,
      ].join(" ");
    return `<li data-c="${d.cores || "c"}" data-n="${d.nivel || ""}" data-a="${anos}"${noAno ? ` data-v="${esc(busca)}"` : ""}><a href="${url(lang, `/precons/${d.slug}`)}"><img src="${capa(d.commanders[0].id)}" width="146" height="204"${i < urgentes ? "" : ' loading="lazy"'} decoding="async" alt=""><span class="precon-say"><b>${esc(d.name)}</b><span class="precon-cmd">${esc(nomes(lang)(d))}</span>${pontos(lang, d.cores)}<span class="precon-does"${t.attr}>${esc(t.faz)}</span><small>${esc(noAno ? d.set : colecao(d))}${varias ? ` (${esc(preencher(TEXTOS[lang]["precons.versoes"], { n: d.versoes.length }))})` : ""}</small></span></a></li>`;
  };
  const lista = (lang, itens) =>
    `<ul class="precon-list">${itens.map(ficha(lang, 0)).join("\n")}</ul>`;
  const porAno = (lang, itens, urgentes) => {
    const cada = ficha(lang, urgentes, true);
    return [...Map.groupBy(itens.map((d, i) => [d.ano, cada(d, i)]), ([a]) => a)]
      .map(
        ([a, fichas]) =>
          `<section class="precon-year"><h2>${a}</h2><ul class="precon-list">${fichas.map(([, html]) => html).join("\n")}</ul></section>`,
      )
      .join("\n");
  };

  // A lista inteira, ou só a de um tema: os mesmos filtros nas duas.
  function indice(lang, k = null) {
    const T = TEXTOS[lang],
      itens = k ? decks.filter((d) => d.temas.includes(k)) : decks;
    const anos = [...new Set(itens.flatMap((d) => d.versoes.map(ano)))].sort().reverse(),
      niveis = [1, 2, 3].filter((n) => itens.some((d) => d.nivel === n));
    const temasLinks = comPagina
      .map((o) => [tema(lang, o).nome, o])
      .sort(([a], [b]) => a.localeCompare(b, IDIOMAS[lang].tag))
      .map(
        ([nome, o]) =>
          `<li><a href="${url(lang, pagina(o))}" data-theme-link${o === k ? ' aria-current="page"' : ""}>${esc(nome)}<small>${quantos.get(o)}</small></a></li>`,
      )
      .join("");
    return `<div class="finder">
<header class="finder-head"><h1${k ? emIngles(lang, TEMAS[lang][k]) : ""}>${esc(k ? tema(lang, k).titulo : T.preconsH1)}</h1>
<p class="lead"${k ? emIngles(lang, TEMAS[lang][k]) : ""}>${esc(k ? tema(lang, k).texto : preencher(T.preconsIntro, { n: decks.length }))}</p></header>
<form class="finder-filters" id="precon-form" role="search" onsubmit="return false">
<input id="precon-filter" type="search" name="q" placeholder="${esc(T["precons.campo"])}" aria-label="${esc(T.buscar)}" autocomplete="off">
<details class="finder-more" open><summary>${esc(T["precons.filtros"])}</summary>
<fieldset class="finder-colors"><legend>${esc(T["precons.cores"])}</legend>${[...CORES, "c"]
      .map(
        (c) =>
          `<label class="pip" title="${esc(T[`precons.${c}`])}"><input type="checkbox" name="c" value="${c}" aria-label="${esc(T[`precons.${c}`])}"><i data-c="${c}" aria-hidden="true"></i></label>`,
      )
      .join("")}</fieldset>
<fieldset class="finder-level"><legend>${esc(T["precons.nivel"])}</legend>${niveis
      .map(
        (n) =>
          `<label class="check"><input type="checkbox" name="n" value="${n}">${esc(T[`precons.nivel${n}`])}</label>`,
      )
      .join("")}</fieldset>
<label class="finder-year"><span>${esc(T["precons.ano"])}</span><select name="a"><option value="">${esc(T["precons.todos"])}</option>${anos.map((a) => `<option>${a}</option>`).join("")}</select></label>
<nav class="finder-themes" aria-label="${esc(T["precons.temas"])}"><h2>${esc(T["precons.temas"])}</h2><ul><li><a href="${url(lang, "/precons")}" data-theme-link${k ? "" : ' aria-current="page"'}>${esc(T["precons.todos"])}<small>${decks.length}</small></a></li>${temasLinks}</ul></nav>
</details></form>
<div class="finder-results"><p class="finder-count"><b id="precon-count" role="status" data-text="${esc(T["precons.conta"])}" data-one="${esc(T["precons.conta1"])}">${esc(preencher(T["precons.conta"], { n: itens.length }))}</b><button id="precon-clear" class="quiet" type="button" hidden>${esc(T["precons.limpar"])}</button></p>
<p id="precon-none" hidden>${esc(T.nada)}</p>
${porAno(lang, itens, 6)}
<button id="precon-more" type="button" data-text="${esc(T["precons.mais"])}" hidden></button></div>
</div>
<noscript><style>#precon-filter,.finder-colors,.finder-level,.finder-year{display:none}</style></noscript>`;
  }

  // Quem divide tema e cor vem primeiro; os da mesma coleção já têm lugar.
  function parecidos(d) {
    const nota = (o) =>
      o.temas.reduce((n, k) => n + (k === d.temas[0] ? 3 : d.temas.includes(k) ? 2 : 0), 0) +
      (o.perfil.tribo && o.perfil.tribo === d.perfil.tribo ? 4 : 0) +
      [...o.cores].filter((c) => d.cores.includes(c)).length -
      [...o.cores].filter((c) => !d.cores.includes(c)).length;
    const vistos = new Set([d.commanders[0].name]);
    return decks
      .filter((o) => o !== d && o.code !== d.code)
      .map((o) => [nota(o), o])
      .sort(([a], [b]) => b - a)
      .filter(([, o]) => !vistos.has(o.commanders[0].name) && vistos.add(o.commanders[0].name))
      .slice(0, 6)
      .map(([, o]) => o);
  }

  // O nome é um botão que mostra a carta (pagina.js).
  const abre = (id, verso, dentro, classe = "", ids = [id]) =>
    `<button type="button"${classe} data-card="${id}"${verso ? " data-back" : ""}${ids.some((o) => o !== id) ? ` data-cards="${ids.join(" ")}"` : ""}>${dentro}</button>`;
  const visor = (lang) => {
    const rotulo = (k) => `aria-label="${esc(ui(lang, k))}" title="${esc(ui(lang, k))}"`;
    return `<dialog id="card-view" class="card-view" aria-labelledby="card-view-name" closedby="any">
<header><b id="card-view-name"></b><form method="dialog"><button class="icon-button" ${rotulo("dlg.close")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></form></header>
<div class="card-view-slot"></div>
<footer><button class="icon-button" type="button" data-step="-1" ${rotulo("main.previousCard")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><button type="button" data-turn>${esc(ui(lang, "main.flip"))}</button><button class="icon-button" type="button" data-step="1" ${rotulo("main.nextCard")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button></footer>
</dialog>`;
  };

  function deck(lang, d, { linha, linhaDe, capas, vizinhos }) {
    const T = TEXTOS[lang],
      t = textos(lang, d),
      { curva, media, lista: tipos, destaques } = d.perfil,
      alto = Math.max(...curva),
      imprimir = (v) => `${url(lang, "/")}#precon=${encodeURIComponent(v.fileName)}`,
      sai = impressoes(d),
      versos = new Set(Object.values(tipos).flatMap((l) => l.filter((c) => c[3]).map((c) => c[2])));
    const numero = new Intl.NumberFormat(IDIOMAS[lang].tag, { maximumFractionDigits: 1 }).format(media);
    return `<article class="deck">
<div class="deck-top">
<div class="deck-art">${d.commanders
      .slice(0, 2)
      .map(
        (c, i) =>
          abre(
            c.id,
            c.verso,
            `<img src="${imagem(c.id)}" width="488" height="680" alt="${esc(c.name)}"${i ? "" : ' fetchpriority="high"'}>`,
            "",
            d.versoes.map((v) => v.commanders[i]?.id || c.id),
          ),
      )
      .join("")}</div>
<div class="deck-say"><nav class="crumbs"><a href="${url(lang, "/precons")}">${T.preconsH1}</a></nav>
<h1>${esc(d.name)}</h1>
<p class="deck-cmd">${esc(nomes(lang)(d))} ${pontos(lang, d.cores)}</p>
<p class="deck-does"${t.attr}>${esc(t.faz)}</p>
${t.joga ? `<p${t.attr}>${esc(t.joga)}</p>` : ""}
<p class="tags">${d.temas
      .map((k) =>
        comPagina.includes(k)
          ? `<a href="${url(lang, pagina(k))}">${esc(nomeTema(lang, k, d))}</a>`
          : `<span>${esc(nomeTema(lang, k, d))}</span>`,
      )
      .join("")}</p>
${
  d.versoes.length > 1
    ? `<fieldset class="versions"><legend>${esc(T["precons.versao"])}</legend>${d.versoes
        .map(
          (v, i) =>
            `<label><input type="radio" name="versao" value="${v.ancora}" data-href="${esc(imprimir(v))}" data-line="${esc(linhaDe(v))}"${i ? "" : " checked"}>${esc(versao(lang, d, v))}</label>`,
        )
        .join("")}</fieldset><noscript><style>.versions{display:none}</style></noscript>`
    : ""
}
<a class="action" href="${imprimir(d)}">${T.imprimir}</a>
<p class="deck-from">${esc(linha)}</p></div>
<div class="deck-facts">${d.nivel ? `<h2>${esc(T["precons.nivel"])}</h2><p class="level" data-n="${d.nivel}">${esc(T[`precons.nivel${d.nivel}`])}<span aria-hidden="true"><i></i><i></i><i></i></span></p>` : ""}
<h2>${esc(T["precons.curva"])}</h2>
<ol class="curve">${curva
      .map(
        (n, i) =>
          `<li style="--n:${alto ? (n / alto).toFixed(2) : 0}"><b>${n}</b><i></i><span>${i === 7 ? "7+" : i}</span></li>`,
      )
      .join("")}</ol>
<p class="deck-from">${esc(preencher(T["precons.media"], { n: numero }))}</p></div>
</div>
${
  destaques.length
    ? `<section class="set deck-moves"><h2>${esc(T["precons.destaques"])}</h2><ul class="covers">${destaques
        .map(
          ([nome, id]) =>
            `<li>${abre(id, versos.has(id), `<img src="${imagem(id)}" width="146" height="204" loading="lazy" decoding="async" alt=""><b>${esc(nome)}</b>`, ' class="cover"', sai.doNome(nome, id))}</li>`,
        )
        .join("")}</ul></section>`
    : ""
}
<section class="deck-list"><h2>${esc(T["precons.lista"])}</h2><div class="deck-types">${Object.entries(tipos)
      .map(
        ([k, cartas]) =>
          `<div><h3>${esc(T[`tipo.${k}`])} <small>${cartas.reduce((n, [, q]) => n + q, 0)}</small></h3><ul class="cards">${cartas
            .map(([nome, q, id, verso]) => {
              const linha = `${q > 1 ? `<b>${q}</b> ` : ""}${esc(nome)}`;
              return `<li>${id ? abre(id, verso, linha, "", sai.daLista(nome)) : linha}</li>`;
            })
            .join("")}</ul></div>`,
      )
      .join("\n")}</div></section>
<section class="set"><h2>${esc(T["precons.parecidos"])}</h2>${lista(lang, parecidos(d))}</section>
${vizinhos.length ? `<section class="set"><h2>${esc(preencher(T.mesma, { colecao: d.set }))}</h2><ul class="covers">${capas}</ul></section>` : ""}
</article>
${visor(lang)}`;
  }

  return { decks, comPagina, pagina, indice, deck, textos, tema, nomeTema, versao };
};
