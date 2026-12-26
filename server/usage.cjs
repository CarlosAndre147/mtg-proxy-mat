/* /api/usage: o que as pessoas fazem no site, em contagens. O porquê de cada dado está
   em docs/usage-statistics.md.
   Quem não respondeu ao aviso só soma em contagens, sem identificador. Quem aceitou
   também deixa a visita em `eventos`, por 90 dias. As cartas nunca passam por lá.
   Nada daqui guarda IP, User-Agent, texto digitado, nome ou endereço de deck. */
"use strict";
const fs = require("node:fs"),
  path = require("node:path");
const { gzipSync, gunzipSync } = require("node:zlib");
const { ApiError, readJson, clientIp, createLimiter } = require("./http.cjs");

const DIA = 86400000;
const dia = (ms) => new Date(ms).toISOString().slice(0, 10);
const inicio = (texto) => Date.parse(`${texto}T00:00:00Z`);

// Arquivo próprio: se ele encher ou estragar, as contas e os decks nem percebem.
function openUsage(dir, { paginasMax = 65536, readOnly = false } = {}) {
  try {
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(path.join(dir, "usage.db"), { readOnly, timeout: 5000 });
    if (readOnly) return db;
    db.exec(`
      PRAGMA auto_vacuum = INCREMENTAL;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA max_page_count = ${paginasMax};
      -- Para sempre: quantas vezes cada coisa aconteceu em cada dia (UTC).
      CREATE TABLE IF NOT EXISTS contagens (
        dia TEXT NOT NULL, nome TEXT NOT NULL, chave TEXT NOT NULL,
        n INTEGER NOT NULL, soma REAL NOT NULL, PRIMARY KEY (nome, dia, chave)
      ) WITHOUT ROWID;
      -- Por mês, para um dia de pouco movimento não mostrar a lista de ninguém.
      CREATE TABLE IF NOT EXISTS cartas (
        mes TEXT NOT NULL, carta TEXT NOT NULL, colecao TEXT NOT NULL,
        decks INTEGER NOT NULL, copias INTEGER NOT NULL, comandante INTEGER NOT NULL,
        PRIMARY KEY (mes, carta, colecao)
      ) WITHOUT ROWID;
      -- Só de quem aceitou, e só por 90 dias.
      CREATE TABLE IF NOT EXISTS eventos (
        quando INTEGER NOT NULL, visitante TEXT NOT NULL, visita TEXT NOT NULL,
        nome TEXT NOT NULL, dados TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS eventos_quando ON eventos (quando);
      CREATE INDEX IF NOT EXISTS eventos_visitante ON eventos (visitante, quando);
      CREATE TABLE IF NOT EXISTS guardado (chave TEXT PRIMARY KEY, valor BLOB, quando INTEGER NOT NULL);
    `);
    return db;
  } catch (error) {
    console.error(`estatísticas indisponíveis (${error.code || error.name})`);
    return null;
  }
}

/* ---- O que pode chegar ---- */

const um =
  (...valores) =>
  (v) =>
    valores.includes(v);
const numero = (min, max) => (v) => typeof v === "number" && v >= min && v <= max;
const inteiro = (min, max) => (v) => Number.isInteger(v) && v >= min && v <= max;
const sim = um(true, false);
// Endereço de site e etiqueta de campanha não têm lista: valem pela forma, e com um
// teto de valores diferentes por dia (ABERTAS).
const DOMINIO = /^(?=.{4,60}$)[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/;
const dominio = (v) => typeof v === "string" && DOMINIO.test(v);
const etiqueta = (v) => typeof v === "string" && /^[a-z0-9_-]{1,40}$/.test(v);
const ABERTAS = new Set(["entrada.origem", "entrada.lingua", "campanha.origem", "campanha.meio", "campanha.nome"]);
const ABERTAS_POR_DIA = 200;

const ORIGENS = ["archidekt", "mtgtop8", "cubecobra", "moxfield", "outro", "lista", "precon", "link", "arquivo"];
const MOTIVOS = ["naoachei", "fora", "limite", "semrede", "vazio", "endereco", "ilegivel", "moxfield", "outro"];
const TIPOS = ["criatura", "planeswalker", "batalha", "artefato", "encantamento", "instantanea", "feitico", "terreno"];
const FERRAMENTAS = [
  "biblioteca", "compartilhar", "link_copiado", "link_enviado", "copia_baixada", "arquivo_baixado",
  "so_mudou", "folha_teste", "baixar_de_novo", "historico", "historico_atualizar", "historico_voltar",
  "folhas", "carta_aberta", "troca_edicao", "nitidez_desfeita", "traducao", "texto_editado", "carta_avulsa",
  "carta_adicionada", "carta_removida", "troca_colecao", "desfazer", "tema", "idioma", "ajuda", "preco",
  "conta_entrar", "conta_sair", "conta_excluir", "filtro_precons", "a4_ou_a3", "painel_fechado", "mudou_ignorado",
];
const ERROS = [
  "Error", "TypeError", "ReferenceError", "RangeError", "SyntaxError", "URIError", "AbortError",
  "TimeoutError", "NetworkError", "QuotaExceededError", "NotAllowedError", "InvalidStateError",
  "SecurityError", "DataCloneError", "EncodingError", "outro",
];
const CORES = /^W?U?B?R?G?$/;

// Em qual faixa um número cai: a chave é o limite de cima, e "+" o que passa de todos.
const faixa = (v, limites) => String(limites.find((l) => v <= l) ?? "+");
const CARTAS = [20, 40, 60, 75, 100, 200, 400];
const VITAIS = {
  lcp: [500, 1000, 1500, 2000, 2500, 3000, 4000, 6000],
  inp: [50, 100, 150, 200, 300, 500, 1000],
  cls: [0.01, 0.05, 0.1, 0.15, 0.25, 0.5],
};

/* Cada evento: os campos aceitos (com "?" os que podem faltar) e o que ele soma.
   `anonimo` nunca vai para `eventos`, mesmo com aceite; `aceite` só vale com ele. */
const EVENTOS = {
  pagina: {
    campos: (c) => ({ p: (v) => typeof v === "string" && c.paginas.has(v) }),
    somar(d, c, mais) {
      const { p, lang } = c.paginas.get(d.p);
      mais("pagina.vista", p);
      mais("pagina.idioma", lang);
    },
  },
  mesa: { campos: () => ({}), somar: (d, c, mais) => mais("pagina.vista", "#table") },
  importou: {
    campos: (c) => ({
      de: um(...ORIGENS),
      "precon?": (v) => c.precons.has(v),
      cartas: inteiro(0, 100000),
    }),
    somar(d, c, mais) {
      mais("importar.origem", d.de);
      mais("importar.tamanho", faixa(d.cartas, CARTAS), 1, d.cartas);
      if (d.precon) mais("importar.precon", d.precon);
    },
  },
  falhou: {
    campos: () => ({ de: um(...ORIGENS), por: um(...MOTIVOS) }),
    somar: (d, c, mais) => mais("importar.falha", `${d.de}:${d.por}`),
  },
  busca: {
    campos: () => ({ onde: um("inicio", "precons") }),
    somar: (d, c, mais) => mais("busca.vazia", d.onde),
  },
  pdf: {
    campos: () => ({
      previa: sim,
      so: um("tudo", "mudou"),
      papel: um("a4", "a3"),
      tamanho: um("card", "sleeve"),
      linhas: sim,
      fichas: sim,
      terrenos: um("all", "no-basic", "none"),
      dupla: um("nenhuma", "both", "front"),
      folhas: inteiro(1, 5000),
      decks: inteiro(1, 1000),
      cartas: inteiro(1, 100000),
      nitidas: inteiro(0, 100000),
      demorou: inteiro(0, 3600000),
      desde: inteiro(0, 86400),
    }),
    somar(d, c, mais) {
      mais("pdf.total", d.previa ? "previa" : d.so === "mudou" ? "mudou" : "baixou");
      mais("pdf.demorou", faixa(d.demorou / 1000, [2, 5, 10, 20, 40, 80, 160]), 1, d.demorou);
      if (d.previa) return;
      mais("pdf.papel", d.papel);
      mais("pdf.tamanho", d.tamanho);
      mais("pdf.linhas", d.linhas ? "sim" : "nao");
      mais("pdf.fichas", d.fichas ? "sim" : "nao");
      mais("pdf.terrenos", d.terrenos);
      mais("pdf.dupla", d.dupla);
      mais("pdf.folhas", faixa(d.folhas, [1, 3, 6, 12, 25, 50, 100]), 1, d.folhas);
      mais("pdf.decks", faixa(d.decks, [1, 2, 3, 4, 6, 10]), 1, d.decks);
      mais("pdf.cartas", faixa(d.cartas, CARTAS), 1, d.cartas);
      mais("pdf.nitidas", d.nitidas ? "sim" : "nao", 1, d.nitidas);
      mais("pdf.desde", faixa(d.desde / 60, [1, 2, 5, 10, 20, 40, 80]), 1, d.desde);
      mais("pdf.pais", c.pais);
      mais("pdf.aparelho", c.familia.aparelho);
      mais("pdf.hora", new Date(c.agora).toISOString().slice(11, 13));
    },
  },
  pdffim: {
    campos: () => ({
      como: um("cancelou", "falhou", "saiu"),
      em: um("prepare", "sheets", "save", "rede", "pendente", "janela", "outro"),
    }),
    somar: (d, c, mais) => mais("pdf.parou", `${d.como}:${d.em}`),
  },
  // O feitio de um deck impresso, sem as cartas dele e sem dizer de quem é.
  deck: {
    anonimo: true,
    campos: (c) => ({
      "precon?": (v) => c.precons.has(v),
      de: um(...ORIGENS, "avulsa"),
      cartas: inteiro(1, 100000),
      cores: (v) => typeof v === "string" && CORES.test(v),
      custo: numero(0, 20),
      comandante: sim,
      tipos: (v) =>
        Array.isArray(v) && v.length === TIPOS.length && v.every(inteiro(0, 100000)),
    }),
    somar(d, c, mais) {
      mais("imprimir.origem", d.de);
      mais("imprimir.tamanho", faixa(d.cartas, CARTAS), 1, d.cartas);
      mais("imprimir.cores", d.cores || "C");
      mais("imprimir.custo", faixa(d.custo, [1, 1.5, 2, 2.5, 3, 3.5, 4, 5]), 1, d.custo);
      mais("imprimir.comandante", d.comandante ? "sim" : "nao");
      d.tipos.forEach((n, i) => n && mais("imprimir.tipo", TIPOS[i], 1, n));
      if (d.precon) mais("imprimir.precon", d.precon);
    },
  },
  ferramenta: {
    campos: () => ({ f: um(...FERRAMENTAS) }),
    somar: (d, c, mais) => mais("ferramenta", d.f),
  },
  erro: {
    campos: () => ({ t: um(...ERROS) }),
    somar: (d, c, mais) => mais("erro", d.t),
  },
  aceitou: {
    campos: (c) => ({ p: (v) => typeof v === "string" && c.paginas.has(v) }),
    somar: (d, c, mais) => mais("aviso", "aceitou"),
  },
  // Daqui para baixo, só com o aceite.
  ambiente: {
    aceite: true,
    campos: () => ({
      largura: um(360, 480, 768, 1024, 1440, 1920, 2560, 9999),
      tema: um("claro", "escuro"),
      tocavel: sim,
      dias: inteiro(0, 400),
      "de?": dominio,
      "origem?": etiqueta,
      "meio?": etiqueta,
      "campanha?": etiqueta,
    }),
    completar: (d, c) => ({ ...d, pais: c.pais, ...c.familia }),
    somar(d, c, mais) {
      mais("visita.largura", String(d.largura));
      mais("visita.tema", d.tema);
      mais("visita.tocavel", d.tocavel ? "sim" : "nao");
      if (d.origem) mais("campanha.origem", d.origem);
      if (d.meio) mais("campanha.meio", d.meio);
      if (d.campanha) mais("campanha.nome", d.campanha);
    },
  },
  vital: {
    aceite: true,
    campos: () => ({
      m: um("lcp", "inp", "cls"),
      v: numero(0, 120000),
      onde: um("app", "pagina"),
    }),
    somar(d, c, mais) {
      const f = faixa(d.v, VITAIS[d.m]);
      mais(`vital.${d.m}`, `${d.onde}:${c.familia.aparelho}:${f}`, 1, d.v);
    },
  },
};

function conferir(nome, dados, ctx) {
  if (!Object.hasOwn(EVENTOS, nome)) return null;
  const evento = EVENTOS[nome],
    campos = evento.campos(ctx);
  if (!dados || typeof dados !== "object" || Array.isArray(dados)) return null;
  const limpo = {};
  for (const [campo, serve] of Object.entries(campos)) {
    const chave = campo.replace("?", "");
    if (dados[chave] === undefined && campo.endsWith("?")) continue;
    if (!serve(dados[chave])) return null;
    limpo[chave] = dados[chave];
  }
  // Campo que ninguém pediu derruba o evento inteiro.
  if (Object.keys(dados).some((k) => !(k in limpo))) return null;
  return { evento, limpo };
}

/* ---- De quem vem ---- */

const ROBO = /bot|crawl|spider|slurp|headless|preview|lighthouse|python|curl|wget|monitor|scrap|fetch\/|axios|http-client/i;
// Só a família, nunca a versão nem o texto inteiro.
function familia(ua = "") {
  const navegador = /Edg/.test(ua)
    ? "edge"
    : /OPR|Opera/.test(ua)
      ? "opera"
      : /SamsungBrowser/.test(ua)
        ? "samsung"
        : /Firefox|FxiOS/.test(ua)
          ? "firefox"
          : /Chrome|CriOS/.test(ua)
            ? "chrome"
            : /Safari/.test(ua)
              ? "safari"
              : "outro";
  const sistema = /Android/.test(ua)
    ? "android"
    : /iPhone|iPad|iPod/.test(ua)
      ? "ios"
      : /Windows/.test(ua)
        ? "windows"
        : /CrOS/.test(ua)
          ? "chromeos"
          : /Mac OS X/.test(ua)
            ? "mac"
            : /Linux/.test(ua)
              ? "linux"
              : "outro";
  const aparelho = /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))
    ? "tablet"
    : /Mobi|iPhone/.test(ua)
      ? "celular"
      : "computador";
  return { navegador, sistema, aparelho };
}
const pais = (req) => {
  const code = String(req.headers["cf-ipcountry"] || "");
  return /^[A-Z][A-Z0-9]$/.test(code) ? code : "XX";
};
// Quem pede para não ser acompanhado não entra nem na contagem.
const pediuParaNao = (req) => req.headers["sec-gpc"] === "1" || req.headers.dnt === "1";
const robo = (req) => {
  const ua = String(req.headers["user-agent"] || "");
  return !ua || ROBO.test(ua);
};

function lerPaginas(root) {
  const paginas = new Map();
  try {
    const { site, paginas: lista } = JSON.parse(
      fs.readFileSync(path.join(root, ".pages.json"), "utf8"),
    );
    for (const [url] of lista) {
      const p = url.slice(site.length) || "/",
        lang = /^\/([a-z]{2})(?=\/|$)/.exec(p)?.[1];
      paginas.set(p, { p: (lang ? p.slice(3) : p) || "/", lang: lang || "en" });
    }
  } catch {
    // Desenvolvimento: só existe a tela inicial.
    paginas.set("/", { p: "/", lang: "en" });
  }
  return paginas;
}
function lerPrecons(root) {
  try {
    const { decks } = JSON.parse(
      fs.readFileSync(path.join(root, "data", "precons-index.json"), "utf8"),
    );
    return new Set(decks.map((d) => d.fileName));
  } catch {
    return new Set();
  }
}

function createUsage({
  dataDir,
  root,
  fetch: fetcher = fetch,
  now = Date.now,
  diasCrus = 90,
  maxCrus = 300000,
  maxPorDia = 300000,
  pedidosPorJanela = 240,
  eventosPorJanela = 1200,
  cartasPorJanela = 12000,
  paginasMax,
} = {}) {
  const db = openUsage(dataDir, { paginasMax });
  if (!db) return null;
  const paginas = lerPaginas(root),
    precons = lerPrecons(root);
  const JANELA = 600000,
    pedidos = createLimiter(pedidosPorJanela, JANELA, now),
    cotas = createLimiter(eventosPorJanela, JANELA, now),
    cotasCartas = createLimiter(cartasPorJanela, JANELA, now),
    // O site inteiro, para muitos endereços juntos também não encherem o disco.
    total = createLimiter(maxPorDia, DIA, now);
  const q = {
    somar: db.prepare(`INSERT INTO contagens (dia, nome, chave, n, soma) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT DO UPDATE SET n = n + excluded.n, soma = soma + excluded.soma`),
    tem: db.prepare("SELECT 1 FROM contagens WHERE nome = ? AND dia = ? AND chave = ?"),
    quantas: db.prepare("SELECT COUNT(*) AS n FROM contagens WHERE nome = ? AND dia = ?"),
    cru: db.prepare("INSERT INTO eventos (quando, visitante, visita, nome, dados) VALUES (?, ?, ?, ?, ?)"),
    crus: db.prepare("SELECT COUNT(*) AS n FROM eventos"),
    esquecer: db.prepare("DELETE FROM eventos WHERE visitante = ?"),
    carta: db.prepare(`INSERT INTO cartas (mes, carta, colecao, decks, copias, comandante)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET decks = decks + excluded.decks,
        copias = copias + excluded.copias, comandante = comandante + excluded.comandante`),
    ler: db.prepare("SELECT valor, quando FROM guardado WHERE chave = ?"),
    guardar: db.prepare("INSERT OR REPLACE INTO guardado (chave, valor, quando) VALUES (?, ?, ?)"),
  };
  let crus = q.crus.get().n;

  const somarEm = (quando) => (nome, chave, n = 1, soma = 0) => {
    if (
      ABERTAS.has(nome) &&
      !q.tem.get(nome, quando, chave) &&
      q.quantas.get(nome, quando).n >= ABERTAS_POR_DIA
    )
      chave = "outros";
    q.somar.run(quando, nome, chave, n, soma);
  };
  function junto(fazer) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const valor = fazer();
      db.exec("COMMIT");
      return valor;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  // Estatística que falha não vira erro do site.
  function semDerrubar(fazer) {
    try {
      return fazer();
    } catch (error) {
      console.error(`estatística perdida (${error.code || error.name})`);
      return null;
    }
  }

  /* ---- A chegada, contada quando a página é entregue ---- */

  // Tudo o que está aqui já vem no pedido da página, que existiria de qualquer jeito.
  // Cada dado soma sozinho: não dá para cruzar o país com o navegador.
  function chegada(req, pathname) {
    const h = req.headers;
    if (
      req.method !== "GET" ||
      !paginas.has(pathname) ||
      h["sec-fetch-mode"] !== "navigate" ||
      h["sec-fetch-dest"] !== "document" ||
      h["sec-fetch-site"] === "same-origin" ||
      h["sec-purpose"] ||
      // Recarregar não é chegar.
      /max-age=0|no-cache/.test(h["cache-control"] || "") ||
      pediuParaNao(req) ||
      robo(req)
    )
      return;
    semDerrubar(() =>
      junto(() => {
        const mais = somarEm(dia(now())),
          quem = familia(h["user-agent"]);
        mais("entrada.pagina", paginas.get(pathname).p);
        mais("entrada.pais", pais(req));
        mais("entrada.navegador", quem.navegador);
        mais("entrada.sistema", quem.sistema);
        mais("entrada.aparelho", quem.aparelho);
        mais("entrada.origem", deOnde(h.referer, h.host));
        // A língua do navegador diz qual tradução falta.
        const lingua = /^[a-z]{2,3}(?=[-,;]|$)/i.exec(h["accept-language"] || "")?.[0];
        mais("entrada.lingua", lingua?.toLowerCase() || "outra");
      }),
    );
  }
  function deOnde(referer, host) {
    if (!referer) return "direto";
    try {
      const de = new URL(referer).hostname.toLowerCase().replace(/^www\./, "");
      if (host && de === host.replace(/:\d+$/, "").replace(/^www\./, "")) return "direto";
      return DOMINIO.test(de) ? de : "outros";
    } catch {
      return "outros";
    }
  }

  /* ---- O que o navegador manda ---- */

  async function receber(req, res) {
    const ip = clientIp(req);
    if (!pedidos.take(ip)) throw new ApiError(429, "rate_limited");
    const corpo = await readJson(req, 65536);
    const responder = () => {
      res.writeHead(204, { "Cache-Control": "no-store" });
      res.end();
    };
    if (!corpo || typeof corpo !== "object" || corpo.v !== 1)
      throw new ApiError(400, "unsupported");
    if (pediuParaNao(req) || robo(req)) return responder();
    if (Array.isArray(corpo.cartas)) {
      // Sem identificador, por construção: um corpo com os dois é recusado.
      if (corpo.id || corpo.eventos) throw new ApiError(400, "unsupported");
      const linhas = corpo.cartas.slice(0, cotasCartas.take(ip, Math.min(corpo.cartas.length, 3000)));
      responder();
      return somarCartas(linhas.slice(0, total.take("site", linhas.length)));
    }
    if (!Array.isArray(corpo.eventos)) throw new ApiError(400, "unsupported");
    const comAceite =
      /^[\w-]{22}$/.test(corpo.id) && /^[\w-]{11}$/.test(corpo.visita);
    // Identificador malfeito não vira contagem anônima por engano.
    if (!comAceite && (corpo.id || corpo.visita)) throw new ApiError(400, "unsupported");
    const lista = corpo.eventos.slice(0, cotas.take(ip, Math.min(corpo.eventos.length, 100)));
    semDerrubar(() => juntarEventos(req, corpo, lista.slice(0, total.take("site", lista.length)), comAceite));
    responder();
  }
  function juntarEventos(req, corpo, lista, comAceite) {
    if (!lista.length) return;
    const agora = now(),
      ctx = {
        paginas,
        precons,
        agora,
        pais: pais(req),
        familia: familia(req.headers["user-agent"]),
      };
    junto(() => {
      const mais = somarEm(dia(agora));
      for (const item of lista) {
        const [nome, dados = {}, ha = 0] = Array.isArray(item) ? item : [];
        const serve = conferir(nome, dados, ctx);
        if (!serve || (serve.evento.aceite && !comAceite)) continue;
        serve.evento.somar(serve.limpo, ctx, mais);
        if (!comAceite || serve.evento.anonimo || crus >= maxCrus) continue;
        const atraso = Number.isFinite(ha) ? Math.min(Math.max(ha, 0), 3600) : 0;
        const inteiro = serve.evento.completar?.(serve.limpo, ctx) || serve.limpo;
        q.cru.run(Math.round(agora - atraso * 1000), corpo.id, corpo.visita, nome, JSON.stringify(inteiro));
        crus++;
      }
    });
  }

  // Mudar de ideia apaga o que ficou guardado com aquele identificador.
  async function esquecer(req, res) {
    if (!pedidos.take(clientIp(req))) throw new ApiError(429, "rate_limited");
    const { id } = (await readJson(req, 1024)) || {};
    if (!/^[\w-]{22}$/.test(id)) throw new ApiError(400, "unsupported");
    crus -= Number(q.esquecer.run(id).changes);
    res.writeHead(204, { "Cache-Control": "no-store" });
    res.end();
  }

  /* ---- Cartas ---- */

  // Os nomes que existem, segundo o Scryfall. É a lista fechada das cartas; sem ela
  // nenhuma carta é contada.
  let catalogo = null,
    buscando = null,
    tentouEm = 0;
  function lerCatalogo() {
    const guardado = q.ler.get("catalogo");
    if (!guardado) return null;
    const { nomes, colecoes } = JSON.parse(gunzipSync(guardado.valor));
    return { nomes: new Set(nomes), colecoes: new Set(colecoes), quando: guardado.quando };
  }
  async function buscarCatalogo() {
    tentouEm = now();
    const pedir = async (caminho) => {
      const r = await fetcher(`https://api.scryfall.com/${caminho}`, {
        headers: { "User-Agent": "proxy-table/1.0", Accept: "application/json" },
        signal: AbortSignal.timeout(20000),
      });
      if (!r.ok) throw Error(`HTTP ${r.status}`);
      return (await r.json()).data;
    };
    const nomes = await pedir("catalog/card-names"),
      colecoes = (await pedir("sets")).map((s) => s.code);
    if (!nomes.length || !colecoes.length) throw Error("catálogo vazio");
    q.guardar.run("catalogo", gzipSync(JSON.stringify({ nomes, colecoes })), now());
    catalogo = { nomes: new Set(nomes), colecoes: new Set(colecoes), quando: now() };
  }
  async function osNomes() {
    catalogo ||= semDerrubar(lerCatalogo);
    const velho = !catalogo || now() - catalogo.quando > 7 * DIA;
    if (velho && !buscando && now() - tentouEm > 600000)
      buscando = buscarCatalogo()
        .catch((error) => console.error(`catálogo de cartas não veio (${error.message})`))
        .finally(() => (buscando = null));
    // O da semana passada serve enquanto o novo não chega.
    if (!catalogo) await buscando;
    return catalogo;
  }
  async function somarCartas(linhas) {
    if (!linhas.length) return;
    const sabe = await osNomes();
    if (!sabe) return;
    const mes = dia(now()).slice(0, 7),
      serveN = inteiro(1, 10000);
    semDerrubar(() =>
      junto(() => {
        for (const linha of linhas) {
          if (!Array.isArray(linha)) continue;
          const [carta, colecao, copias, decks, comandante] = linha;
          if (
            sabe.nomes.has(carta) &&
            (colecao === "" || sabe.colecoes.has(colecao)) &&
            serveN(copias) &&
            serveN(decks) &&
            inteiro(0, decks)(comandante)
          )
            q.carta.run(mes, carta, colecao, decks, copias, comandante);
        }
      }),
    );
  }

  /* ---- O fim do dia ---- */

  const tipoDePagina = (p) =>
    p === "/"
      ? "inicio"
      : p === "/precons" || p.startsWith("/precons/theme/")
        ? "precons"
        : p.startsWith("/precons/")
          ? "precon"
          : p.slice(1);
  // O que só dá para saber ligando os passos de quem aceitou vira contagem antes de
  // os passos serem apagados.
  function fecharDia(texto) {
    const de = inicio(texto),
      ate = de + DIA,
      mais = somarEm(texto);
    const visitas = new Map(),
      pessoas = new Map();
    for (const e of db
      .prepare("SELECT * FROM eventos WHERE quando >= ? AND quando < ? ORDER BY quando")
      .iterate(de, ate)) {
      const dados = JSON.parse(e.dados);
      if (!visitas.has(e.visita))
        visitas.set(e.visita, { de: e.quando, ate: e.quando, paginas: 0, fez: new Set(), antes: "" });
      const v = visitas.get(e.visita);
      v.ate = e.quando;
      pessoas.set(e.visitante, pessoas.get(e.visitante) || dados.dias > 0);
      // A visita começa na página em que a pessoa aceitou.
      const pagina = e.nome === "pagina" || e.nome === "aceitou";
      if (pagina) v.paginas++;
      if (["importou", "pdf"].includes(e.nome)) v.fez.add(e.nome);
      const passo =
        pagina
          ? tipoDePagina(paginas.get(dados.p)?.p || dados.p)
          : ["mesa", "importou", "falhou", "pdf", "pdffim"].includes(e.nome)
            ? e.nome
            : e.nome === "ferramenta"
              ? dados.f
              : "";
      if (!passo || passo === v.antes) continue;
      mais("visita.passo", `${v.antes || "chegou"}>${passo}`);
      v.antes = passo;
    }
    if (!visitas.size) return;
    const antes = db.prepare("SELECT MAX(quando) AS q FROM eventos WHERE visitante = ? AND quando < ?");
    for (const [visitante, jaTinha] of pessoas) {
      const { q: ultima } = antes.get(visitante, de);
      mais("visitante", ultima || jaTinha ? "voltou" : "novo");
      if (ultima) mais("visitante.volta", faixa(Math.ceil((de - ultima) / DIA), [1, 3, 7, 14, 30, 60]));
    }
    for (const dias of [7, 30])
      mais(
        "visitante.ativos",
        String(dias),
        db
          .prepare("SELECT COUNT(DISTINCT visitante) AS n FROM eventos WHERE quando >= ? AND quando < ?")
          .get(ate - dias * DIA, ate).n,
      );
    for (const v of visitas.values()) {
      mais("visita.paginas", faixa(v.paginas, [1, 2, 3, 5, 10, 20]), 1, v.paginas);
      mais("visita.minutos", faixa((v.ate - v.de) / 60000, [1, 3, 5, 10, 20, 40, 80]), 1, (v.ate - v.de) / 60000);
      mais("visita.chegou", "abriu");
      for (const passo of v.fez) mais("visita.chegou", passo);
    }
  }
  function cuidar() {
    // Uma hora de folga para o que ainda chega da noite anterior.
    const hoje = dia(now() - 3600000);
    const ultimo = q.ler.get("fechado");
    let vez = ultimo
      ? dia(inicio(Buffer.from(ultimo.valor).toString()) + DIA)
      : dia(db.prepare("SELECT MIN(quando) AS q FROM eventos").get().q ?? now());
    for (; vez < hoje; vez = dia(inicio(vez) + DIA))
      junto(() => {
        fecharDia(vez);
        q.guardar.run("fechado", Buffer.from(vez), now());
      });
    let saiu = Number(
      db.prepare("DELETE FROM eventos WHERE quando < ?").run(now() - diasCrus * DIA).changes,
    );
    crus -= saiu;
    // Chegando perto do teto do arquivo, a cauda não espera o ano: sem espaço, tudo
    // pararia de ser contado.
    const ocupado = () => {
      const { page_count: usadas } = db.prepare("PRAGMA page_count").get(),
        { freelist_count: livres } = db.prepare("PRAGMA freelist_count").get(),
        { max_page_count: teto } = db.prepare("PRAGMA max_page_count").get();
      return (usadas - livres) / teto;
    };
    const ate = ocupado() > 0.7 ? hoje.slice(0, 7) : tailMonth(now());
    saiu += Number(db.prepare("DELETE FROM cartas WHERE mes < ? AND decks = 1").run(ate).changes);
    if (saiu) db.exec("PRAGMA incremental_vacuum");
  }
  const rotina = () => semDerrubar(cuidar);
  rotina();
  const relogio = setInterval(rotina, 3600000);
  relogio.unref();

  return {
    db,
    arrival: chegada,
    receive: receber,
    forget: esquecer,
    maintain: cuidar,
    addCards: somarCartas,
    close() {
      clearInterval(relogio);
      db.close();
    },
  };
}
// Depois de um ano, carta que só um deck imprimiu naquele mês sai. A cópia de
// segurança usa a mesma regra.
const tailMonth = (agora) => dia(agora - 365 * DIA).slice(0, 7);

module.exports = { createUsage, openUsage, familia, EVENTOS, FERRAMENTAS, TIPOS, VITAIS, tailMonth };
