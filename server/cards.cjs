/* As cartas do Scryfall respondidas daqui, de um banco refeito uma vez por dia a partir dos
 * arquivos que eles publicam para isso (bulk data). A API deles aceita dois pedidos por segundo
 * e barra por 30 segundos quem passa; importar alguns decks já passava.
 *   POST /api/cards/collection   { identifiers }                       como o /cards/collection
 *   POST /api/cards/printings   { ids, idioma, normais, limite }      as edições, por oracle id
 *   GET  /api/cards/named      ?exact= ou ?fuzzy=                    como o /cards/named
 * O que este banco não conhece volta dito como tal, e o navegador pergunta ao Scryfall.
 * cartas.db é refazível: fica num arquivo só dele e fora da cópia diária. */
"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  zlib = require("node:zlib"),
  { spawn } = require("node:child_process");
const {
  ApiError,
  send,
  readJson,
  clientIp,
  createLimiter,
} = require("./http.cjs");
const { chaveDoNome, bytesDe, FORMATO, NOVA, IGUAL } = require("./cards-loader.cjs");

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MINUTO = 60000,
  HORA = 60 * MINUTO;

// A ordem da busca do Scryfall: a mais nova primeiro e, no mesmo dia, coleção e número.
const numero = (n) => Number(/\d+/.exec(n)?.[0] || 0);
const depois = (a, b) => (a < b ? 1 : a > b ? -1 : 0);
const maisNova = (a, b) =>
  depois(a.data, b.data) ||
  depois(a.colecao, b.colecao) ||
  numero(b.numero) - numero(a.numero) ||
  depois(a.numero, b.numero);

function createCards({
  dataDir,
  update: atualizar = false,
  source: fonte,
  minimum: minimo,
  primeira = 15000, // o site sobe e responde antes de a primeira carga começar
  perMinute = 600,
} = {}) {
  const arquivo = path.join(dataDir, "cards.db"),
    nova = path.join(dataDir, NOVA),
    pedidos = createLimiter(perMinute, MINUTO);
  let banco = null,
    carga = null,
    relogio = null,
    falhas = 0,
    estrago = 0,
    fila = Promise.resolve(),
    naFila = 0,
    parado = false;

  function abrir(qual) {
    let db;
    try {
      const { DatabaseSync } = require("node:sqlite");
      db = new DatabaseSync(qual, { readOnly: true });
      const formato = db
        .prepare("SELECT valor FROM meta WHERE chave = 'formato'")
        .get()?.valor;
      if (formato !== FORMATO) throw new Error("formato antigo");
      const campos = "bloco, linha, colecao, numero, data";
      return {
        db,
        id: db.prepare(`SELECT ${campos} FROM cartas WHERE id = ?`),
        numero: db.prepare(
          `SELECT ${campos}, idioma FROM cartas WHERE colecao = ? AND numero = ?`,
        ),
        padrao: db.prepare(
          `SELECT ${campos} FROM cartas WHERE oracle = ? AND padrao = 1`,
        ),
        oracle: db.prepare("SELECT 1 FROM cartas WHERE oracle = ? LIMIT 1"),
        edicoes: db.prepare(
          `SELECT ${campos}, normal FROM cartas WHERE oracle = ? AND idioma = ? AND papel = 1`,
        ),
        nome: db.prepare(
          "SELECT tipo, extra, idioma, oracle FROM nomes WHERE nome = ?",
        ),
        bloco: db.prepare("SELECT corpo FROM blocos WHERE n = ?"),
      };
    } catch {
      db?.close();
      return null;
    }
  }
  function fechar() {
    try {
      banco?.db.close();
    } catch {}
    banco = null;
  }

  /* ---------- a carga diária ---------- */

  function agendar(ms) {
    clearTimeout(relogio);
    if (!atualizar || parado) return;
    relogio = setTimeout(carregar, ms);
    relogio.unref();
  }
  function carregar() {
    if (carga || parado) return;
    // Teto pequeno de memória: o contêiner tem 256 MB para a carga e o site juntos. Os
    // temporários do SQLite vão para o volume, porque o /tmp do contêiner é memória.
    carga = spawn(
      process.execPath,
      [
        "--max-old-space-size=64",
        "--max-semi-space-size=2",
        path.join(__dirname, "cards-loader.cjs"),
        dataDir,
      ],
      {
        stdio: ["ignore", "inherit", "inherit"],
        timeout: HORA,
        killSignal: "SIGKILL",
        windowsHide: true,
        env: {
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          SQLITE_TMPDIR: dataDir,
          ...(fonte && { CARDS_SOURCE: fonte }),
          ...(minimo !== undefined && { CARDS_MINIMUM: String(minimo) }),
        },
      },
    );
    const fim = (codigo) => {
      if (!carga) return;
      carga = null;
      if (parado) return;
      const pronta = codigo === IGUAL || (codigo === 0 && trocar());
      falhas = pronta ? 0 : falhas + 1;
      agendar(
        !pronta
          ? Math.min(6 * HORA, 10 * MINUTO * 2 ** (falhas - 1))
          : codigo === IGUAL
            ? 6 * HORA
            : 24 * HORA,
      );
    };
    carga.once("exit", fim);
    carga.once("error", () => fim(1));
  }
  // Sem espera entre fechar o banco velho e abrir o novo: nenhum pedido passa no meio.
  function trocar() {
    const teste = abrir(nova);
    if (!teste) return false;
    teste.db.close();
    fechar();
    try {
      fs.renameSync(nova, arquivo);
    } catch (erro) {
      console.error(`troca das cartas falhou (${erro.code || erro.name})`);
    }
    banco = abrir(arquivo);
    return !!banco;
  }

  banco = abrir(arquivo);
  if (banco) {
    const idade = Date.now() - fs.statSync(arquivo).mtimeMs;
    agendar(Math.max(primeira, 24 * HORA - idade));
  } else agendar(primeira);

  /* ---------- as respostas ---------- */

  // Um banco estragado sai do caminho e é refeito; até lá quem responde é o Scryfall.
  function consultar(fazer) {
    if (!banco) throw new ApiError(503, "source_unavailable");
    try {
      return fazer(banco);
    } catch (erro) {
      if (erro instanceof ApiError) throw erro;
      console.error(`cartas ilegíveis (${erro.code || erro.name})`);
      fechar();
      fs.rmSync(arquivo, { force: true });
      // Refeito e estragado de novo no mesmo dia: o problema não é o arquivo.
      agendar(Date.now() - estrago > 24 * HORA ? MINUTO : 24 * HORA);
      estrago = Date.now();
      throw new ApiError(503, "source_unavailable");
    }
  }
  // Os bytes de cada carta, sem JSON.parse nem texto no meio: seguem como estão guardados.
  function leitor(b) {
    const abertos = new Map();
    return ({ bloco, linha }) => {
      if (!abertos.has(bloco)) {
        const corpo = zlib.zstdDecompressSync(b.bloco.get(bloco).corpo),
          linhas = [];
        for (let de = 0, ate; de <= corpo.length; de = ate + 1) {
          ate = corpo.indexOf(10, de);
          if (ate === -1) ate = corpo.length;
          linhas.push(corpo.subarray(de, ate));
        }
        abertos.set(bloco, linhas);
      }
      return abertos.get(bloco)[linha];
    };
  }
  const VIRGULA = Buffer.from(",");
  const lista = (extra, cartas) =>
    Buffer.concat([
      Buffer.from(
        `{"object":"list",${JSON.stringify(extra).slice(1, -1)},"data":[`,
      ),
      ...cartas.flatMap((c, i) => (i ? [VIRGULA, c] : [c])),
      Buffer.from("]}"),
    ]);

  // Devolve a edição padrão do nome, ou null quando ele não aponta para uma carta só.
  function porNome(b, nome, traduzido) {
    const chave = chaveDoNome(nome);
    if (!chave) return null;
    const linhas = b.nome.all(chave);
    for (const [tipo, extra] of [
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 0],
      [1, 1],
      [1, 2],
    ]) {
      const achados = linhas.filter((l) => l.tipo === tipo && l.extra === extra);
      if (achados.length)
        return achados.length === 1 ? b.padrao.get(achados[0].oracle) : null;
    }
    // Nome impresso em outro idioma: a edição mais nova naquele idioma.
    if (!traduzido || !linhas.length) return null;
    const oracle = linhas[0].oracle;
    if (linhas.some((l) => l.tipo !== 2 || Buffer.compare(l.oracle, oracle)))
      return null;
    return (
      linhas
        .flatMap((l) => b.edicoes.all(oracle, l.idioma))
        .sort(maisNova)[0] || null
    );
  }
  // undefined: não conheço. null: conheço a carta e ela não existe nesse idioma.
  function porIdentificador(b, pedido) {
    if (!pedido || typeof pedido !== "object") return undefined;
    const { id, name, set, collector_number: n, lang } = pedido;
    if (typeof id === "string")
      return UUID.test(id) ? b.id.get(bytesDe(id)) : undefined;
    if (typeof set === "string" && n !== undefined) {
      const irmas = b.numero.all(set.toLowerCase(), String(n));
      const quer = irmas.find((c) => c.idioma === (lang || "en"));
      if (quer || !irmas.length) return quer;
      if (lang) return null;
      return irmas.length === 1 ? irmas[0] : undefined;
    }
    if (typeof name === "string" && set === undefined)
      return porNome(b, name.slice(0, 300), false) || undefined;
    return undefined;
  }

  function entrada(req) {
    // Isto serve às páginas daqui, não é uma cópia aberta do Scryfall.
    const de = req.headers["sec-fetch-site"];
    if (de && de !== "same-origin") throw new ApiError(403, "unsupported");
    if (!pedidos.take(clientIp(req))) throw new ApiError(429, "rate_limited");
  }
  function responder(req, res, corpo) {
    const headers = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      Vary: "Accept-Encoding",
    };
    if (corpo.length < 2048 || !/\bgzip\b/.test(req.headers["accept-encoding"]))
      return send(res, 200, headers, corpo);
    return new Promise((resolve, reject) =>
      zlib.gzip(corpo, { level: 4 }, (erro, menor) => {
        if (erro) return reject(erro);
        send(res, 200, { ...headers, "Content-Encoding": "gzip" }, menor);
        resolve();
      }),
    );
  }

  async function colecao(req, res) {
    entrada(req);
    const pedido = (await readJson(req, 65536))?.identifiers;
    if (!Array.isArray(pedido) || !pedido.length || pedido.length > 75)
      throw new ApiError(400, "unsupported");
    const corpo = consultar((b) => {
      const ler = leitor(b),
        achadas = [],
        faltam = [],
        inexistentes = [];
      for (const item of pedido) {
        const carta = porIdentificador(b, item);
        if (carta) achadas.push(ler(carta));
        else (carta === null ? inexistentes : faltam).push(item);
      }
      return lista({ not_found: faltam, inexistentes }, achadas);
    });
    await responder(req, res, corpo);
  }

  async function edicoes(req, res) {
    entrada(req);
    const { ids, idioma, normais, limite } = (await readJson(req, 8192)) || {};
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 30 ||
      !ids.every((id) => typeof id === "string" && UUID.test(id)) ||
      typeof idioma !== "string"
    )
      throw new ApiError(400, "unsupported");
    // Um catálogo passa de 5 MB aberto. Um por vez, muita gente junta não enche a memória.
    if (naFila >= 60) throw new ApiError(503, "source_unavailable");
    naFila++;
    const vez = fila.then(() => catalogo(req, res, ids, idioma, normais, limite));
    fila = vez.catch(() => {}).then(() => void naFila--);
    await vez;
  }
  async function catalogo(req, res, ids, idioma, normais, limite) {
    const corpo = consultar((b) => {
      const ler = leitor(b),
        achadas = [],
        faltam = [];
      for (const id of new Set(ids)) {
        const oracle = bytesDe(id);
        if (!b.oracle.get(oracle)) {
          faltam.push(id);
          continue;
        }
        const linhas = b.edicoes
          .all(oracle, idioma)
          .filter((c) => !normais || c.normal)
          .sort(maisNova);
        for (const linha of linhas.slice(0, Number(limite) || undefined))
          achadas.push(ler(linha));
      }
      return lista({ faltam }, achadas);
    });
    await responder(req, res, corpo);
  }

  async function nome(req, res, query) {
    entrada(req);
    const exato = query.get("exact"),
      nome = (exato ?? query.get("fuzzy") ?? "").slice(0, 300);
    const corpo = consultar((b) => {
      const carta = porNome(b, nome, exato === null);
      return carta && leitor(b)(carta);
    });
    if (!corpo) throw new ApiError(404, "not_found");
    await responder(req, res, corpo);
  }

  function stop() {
    parado = true;
    clearTimeout(relogio);
    carga?.kill("SIGKILL");
    fechar();
  }

  return {
    collection: colecao,
    printings: edicoes,
    named: nome,
    stop,
    ready: () => !!banco,
  };
}

module.exports = { createCards };
