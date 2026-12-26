/* Monta o banco de cartas a partir dos arquivos diários do Scryfall (bulk data). Roda num
 * processo próprio, chamado por cartas.cjs, para o site seguir respondendo enquanto isso.
 *   node server/cards-loader.cjs <pasta>
 * Escreve <pasta>/cartas-nova.db e sai com 0; com 3 quando o arquivo de hoje já é o que está
 * no ar. Quem põe o banco novo no lugar é o cartas.cjs. */
"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  zlib = require("node:zlib"),
  { Readable, pipeline } = require("node:stream");
const { slimScryfall } = require("../src/core/core.js");

// Muda quando o que está guardado muda de forma: o banco antigo é refeito.
const FORMATO = "1",
  NOVA = "cartas-nova.db",
  IGUAL = 3;
const API = "https://api.scryfall.com",
  HEADERS = { "User-Agent": "proxy-table/1.0", Accept: "*/*" },
  MB = 1048576,
  POR_BLOCO = 40;

const bytesDe = (id) => Buffer.from(String(id).replaceAll("-", ""), "hex");

// Maiúscula, acento e pontuação não separam nomes, como na busca do Scryfall.
const chaveDoNome = (nome) =>
  String(nome)
    .normalize("NFKD")
    .toLowerCase()
    .replace(/æ/g, "ae")
    .replace(/œ/g, "oe")
    .replace(/ß/g, "ss")
    .replace(/[^\p{L}\p{N}]+/gu, "");

// O que não vai no baralho. Só responde por um nome quando nenhuma carta o tem, e as cartas
// de brincadeira, que às vezes repetem o nome de uma de verdade, ficam no meio.
const EXTRAS = new Set([
  "token",
  "double_faced_token",
  "emblem",
  "art_series",
  "front_card",
  "planar",
  "scheme",
  "vanguard",
]);

async function* linhas(fetcher, url, fonte) {
  const { hostname, origin } = new URL(url);
  if (!hostname.endsWith(".scryfall.io") && origin !== new URL(fonte).origin)
    throw new Error("endereço inesperado");
  const resposta = await fetcher(url, { headers: HEADERS });
  if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
  // O pipeline repassa o erro da origem: arquivo cortado não passa por inteiro.
  const texto = pipeline(
    Readable.fromWeb(resposta.body),
    zlib.createGunzip(),
    () => {},
  ).setEncoding("utf8");
  let resto = "";
  for await (const parte of texto) {
    const prontas = (resto + parte).split("\n");
    resto = prontas.pop();
    for (const linha of prontas) if (linha) yield JSON.parse(linha);
  }
  if (resto) yield JSON.parse(resto);
}

function lerFeita(arquivo) {
  let db;
  try {
    const { DatabaseSync } = require("node:sqlite");
    db = new DatabaseSync(arquivo, { readOnly: true });
    return Object.fromEntries(
      db
        .prepare("SELECT chave, valor FROM meta")
        .all()
        .map((m) => [m.chave, m.valor]),
    );
  } catch {
    return {};
  } finally {
    db?.close();
  }
}

async function carregar({
  dir,
  fetch: fetcher = fetch,
  fonte = API,
  minimo = 300000, // cartas; menos que isso é arquivo quebrado
  livre = 1024 * MB, // espaço que tem de sobrar no disco antes de começar
} = {}) {
  const { DatabaseSync } = require("node:sqlite");
  const arquivo = path.join(dir, NOVA);
  for (const resto of [arquivo, arquivo + "-journal"])
    fs.rmSync(resto, { force: true });
  const indice = await fetcher(`${fonte}/bulk-data`, { headers: HEADERS });
  if (!indice.ok) throw new Error(`HTTP ${indice.status}`);
  const de = Object.fromEntries(
    (await indice.json()).data.map((item) => [item.type, item]),
  );
  const { all_cards: todas, oracle_cards: padroes } = de;
  const feita = lerFeita(path.join(dir, "cartas.db"));
  if (feita.formato === FORMATO && feita.versao === todas.updated_at)
    return { igual: true };
  const disco = fs.statfsSync(dir);
  if (disco.bavail * disco.bsize < livre) throw new Error("disco cheio");

  // A edição que o Scryfall devolve para um nome é a do arquivo oracle_cards.
  const padrao = new Set();
  for await (const carta of linhas(fetcher, padroes.jsonl_download_uri, fonte))
    padrao.add(carta.id);

  const db = new DatabaseSync(arquivo);
  try {
    db.exec(`
      PRAGMA journal_mode = OFF;
      PRAGMA synchronous = OFF;
      PRAGMA cache_size = -8000;
      CREATE TABLE meta (chave TEXT PRIMARY KEY, valor TEXT) WITHOUT ROWID;
      CREATE TABLE blocos (n INTEGER PRIMARY KEY, corpo BLOB NOT NULL);
      -- papel: existe impressa. normal: existe sem ser foil.
      CREATE TABLE cartas (
        id BLOB NOT NULL, oracle BLOB, idioma TEXT NOT NULL, colecao TEXT NOT NULL,
        numero TEXT NOT NULL, data TEXT NOT NULL, papel INTEGER NOT NULL,
        normal INTEGER NOT NULL, padrao INTEGER NOT NULL, bloco INTEGER NOT NULL,
        linha INTEGER NOT NULL
      );
      -- tipo: 0 nome inteiro, 1 nome de uma face, 2 nome impresso em outro idioma.
      -- extra: 1 carta de brincadeira, 2 ficha, emblema e afins.
      CREATE TABLE nomes (
        nome TEXT NOT NULL, tipo INTEGER NOT NULL, extra INTEGER NOT NULL,
        idioma TEXT NOT NULL, oracle BLOB NOT NULL,
        PRIMARY KEY (nome, tipo, extra, idioma, oracle)
      ) WITHOUT ROWID;
      BEGIN;
    `);
    const poeBloco = db.prepare("INSERT INTO blocos (n, corpo) VALUES (?, ?)"),
      poeCarta = db.prepare(
        "INSERT INTO cartas VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      ),
      poeNome = db.prepare(
        "INSERT OR IGNORE INTO nomes VALUES (?, ?, ?, ?, ?)",
      );
    let blocos = 0,
      cartas = 0,
      atual = null;
    const idiomas = new Map();

    const grava = (grupo) => {
      const n = ++blocos;
      poeBloco.run(
        n,
        zlib.zstdCompressSync(grupo.map((c) => c.texto).join("\n")),
      );
      grupo.forEach((c, linha) => poeCarta.run(...c.campos, n, linha));
    };
    // As edições de uma carta vêm seguidas no arquivo e se parecem muito: juntas num bloco
    // ocupam uma fração do espaço. O inglês vai na frente, que é o mais pedido.
    const fecha = () => {
      if (!atual) return;
      const resto = [...atual.idiomas.entries()]
        .sort(([a], [b]) => (b === "en") - (a === "en"))
        .flatMap(([, grupo]) => grupo);
      for (let i = 0; i < resto.length; i += POR_BLOCO)
        grava(resto.slice(i, i + POR_BLOCO));
      atual = null;
    };

    for await (const carta of linhas(fetcher, todas.jsonl_download_uri, fonte)) {
      if (carta.object !== "card") continue;
      slimScryfall(carta);
      const chave = carta.oracle_id || carta.id;
      if (atual?.chave !== chave) {
        fecha();
        atual = { chave, idiomas: new Map() };
      }
      const oracle = carta.oracle_id ? bytesDe(carta.oracle_id) : null;
      if (!atual.idiomas.has(carta.lang)) atual.idiomas.set(carta.lang, []);
      const grupo = atual.idiomas.get(carta.lang);
      grupo.push({
        texto: JSON.stringify(carta),
        campos: [
          bytesDe(carta.id),
          oracle,
          carta.lang,
          carta.set,
          carta.collector_number,
          carta.released_at || "",
          Number(!!carta.games?.includes("paper")),
          Number(!!carta.nonfoil),
          Number(padrao.has(carta.id)),
        ],
      });
      if (grupo.length === POR_BLOCO) grava(grupo.splice(0));
      const extra = EXTRAS.has(carta.layout)
          ? 2
          : Number(carta.set_type === "funny"),
        faces = carta.card_faces || [];
      if (oracle && padrao.has(carta.id)) {
        poeNome.run(chaveDoNome(carta.name), 0, extra, "en", oracle);
        for (const face of faces)
          poeNome.run(chaveDoNome(face.name), 1, extra, "en", oracle);
      }
      if (oracle && carta.lang !== "en" && extra < 2)
        for (const impresso of new Set([
          carta.printed_name,
          ...faces.map((face) => face.printed_name),
          faces.map((face) => face.printed_name || "").join(""),
        ]))
          if (impresso)
            poeNome.run(chaveDoNome(impresso), 2, 0, carta.lang, oracle);
      cartas++;
      idiomas.set(carta.lang, (idiomas.get(carta.lang) || 0) + 1);
    }
    fecha();
    if (cartas < Math.max(minimo, Number(feita.cartas || 0) * 0.9))
      throw new Error(`só ${cartas} cartas`);
    db.exec(`
      CREATE UNIQUE INDEX cartas_id ON cartas (id);
      CREATE INDEX cartas_numero ON cartas (colecao, numero, idioma);
      CREATE INDEX cartas_oracle ON cartas (oracle, idioma);
      CREATE INDEX cartas_padrao ON cartas (oracle) WHERE padrao = 1;
    `);
    const meta = db.prepare("INSERT INTO meta VALUES (?, ?)");
    meta.run("formato", FORMATO);
    meta.run("versao", todas.updated_at);
    meta.run("cartas", String(cartas));
    db.exec("COMMIT");
    return { cartas, blocos, idiomas: Object.fromEntries(idiomas) };
  } finally {
    db.close();
  }
}

module.exports = { carregar, chaveDoNome, bytesDe, FORMATO, NOVA, IGUAL };

if (require.main === module) {
  // Sem memória no contêiner, o sistema encerra esta carga e não o site.
  try {
    fs.writeFileSync("/proc/self/oom_score_adj", "1000");
  } catch {}
  try {
    require("node:os").setPriority(19);
  } catch {}
  carregar({
    dir: process.argv[2],
    fonte: process.env.CARTAS_FONTE || API,
    minimo: process.env.CARTAS_MINIMO ? Number(process.env.CARTAS_MINIMO) : undefined,
  }).then(
    (r) => {
      if (!r.igual) console.log(`cartas atualizadas: ${r.cartas}`);
      process.exit(r.igual ? IGUAL : 0);
    },
    (erro) => {
      fs.rmSync(path.join(process.argv[2], NOVA), { force: true });
      console.error(`carga das cartas falhou (${erro.message})`);
      process.exit(1);
    },
  );
}
