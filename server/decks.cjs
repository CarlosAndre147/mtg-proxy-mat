/* Os decks de cada conta. O aparelho manda a revisão em que se baseou; se o deck
   mudou depois dela, a resposta é 409 e quem decide o que fazer é o aparelho. */
"use strict";
const { randomBytes } = require("node:crypto");
const { gzipSync, gunzipSync } = require("node:zlib");
const {
  ApiError,
  send,
  sendJson,
  readBytes,
  readJson,
} = require("./http.cjs");
const ProxyCore = require("../src/core/core.js");

const ID = /^[\w-]{1,64}$/;
const MB = 1024 * 1024;

function createDecks({
  db,
  // Um deck de 100 cartas diferentes tem uns 540 KB, ou 50 KB comprimido.
  maxGz = 1.5 * MB,
  maxRaw = 4 * MB,
  maxLinks = 200,
  maxLink = 4 * MB,
  porConta = 2,
  aoMesmoTempo = 12,
  maxDecks = 500,
  maxConta = 100 * MB,
  maxTudo = 10 * 1024 * MB,
} = {}) {
  if (!db) throw new Error("sem banco");
  const q = {
    lista: db.prepare(
      "SELECT id, rev, sig, hist, corpo IS NULL AS apagado FROM decks WHERE conta = ? AND rev > ? ORDER BY rev",
    ),
    rev: db.prepare("SELECT rev, criada FROM contas WHERE id = ?"),
    subir: db.prepare(
      "UPDATE contas SET rev = rev + 1 WHERE id = ? RETURNING rev",
    ),
    um: db.prepare(
      "SELECT rev, corpo FROM decks WHERE conta = ? AND id = ?",
    ),
    portatil: db.prepare(
      "SELECT portatil FROM decks WHERE conta = ? AND id = ? AND corpo IS NOT NULL",
    ),
    estado: db.prepare(
      "SELECT rev, sig, hist, corpo IS NULL AS apagado, COALESCE(LENGTH(corpo), 0) AS bytes FROM decks WHERE conta = ? AND id = ?",
    ),
    por: db.prepare(
      `INSERT INTO decks (conta, id, rev, sig, corpo, portatil, hist) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (conta, id) DO UPDATE SET rev = excluded.rev, sig = excluded.sig,
         corpo = excluded.corpo, portatil = excluded.portatil, hist = excluded.hist`,
    ),
    uso: db.prepare(
      "SELECT COUNT(corpo) AS n, COALESCE(SUM(LENGTH(corpo)), 0) AS bytes FROM decks WHERE conta = ?",
    ),
    paginas: db.prepare("PRAGMA page_count"),
    livres: db.prepare("PRAGMA freelist_count"),
    quantos: db.prepare("SELECT COUNT(*) AS n FROM links_conta WHERE conta = ?"),
    tamanho: db.prepare("PRAGMA page_size"),
    link: db.prepare("SELECT id FROM links_conta WHERE conta = ? AND chave = ?"),
    ajustar: db.prepare("UPDATE links_conta SET ajustes = ? WHERE id = ?"),
    ligar: db.prepare(
      "INSERT INTO links_conta (id, conta, chave, ajustes) VALUES (?, ?, ?, ?)",
    ),
    seguir: db.prepare("SELECT conta, chave, ajustes FROM links_conta WHERE id = ?"),
  };
  const checkId = (id) => {
    if (!ID.test(id)) throw new ApiError(400, "unsupported");
  };
  const conflito = (res, rev) => sendJson(res, 409, { error: "conflict", rev });
  const cheio = () =>
    (q.paginas.get().page_count - q.livres.get().freelist_count) *
      q.tamanho.get().page_size >
    maxTudo;
  // Corpos chegando agora: cada um ocupa memória até terminar.
  const chegando = new Map();
  let total = 0;
  async function receber(req, conta) {
    const meus = chegando.get(conta) || 0;
    if (meus >= porConta || total >= aoMesmoTempo)
      throw new ApiError(429, "rate_limited");
    chegando.set(conta, meus + 1);
    total++;
    try {
      return await readBytes(req, maxGz);
    } finally {
      total--;
      const agora = chegando.get(conta) - 1;
      if (agora) chegando.set(conta, agora);
      else chegando.delete(conta);
    }
  }
  // A gravação e o número novo saem juntos.
  function gravar(conta, id, sig, corpo, portatil, hist = "") {
    db.exec("BEGIN IMMEDIATE");
    try {
      const { rev } = q.subir.get(conta);
      q.por.run(conta, id, rev, sig, corpo, portatil, hist);
      db.exec("COMMIT");
      return rev;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function listar(req, res, conta, params) {
    const desde = Number(params.get("desde")) || 0;
    const { rev, criada } = q.rev.get(conta);
    sendJson(res, 200, {
      rev,
      // Muda quando a conta é refeita ou volta de uma cópia.
      era: criada,
      decks: q.lista
        .all(conta, desde)
        .map(({ id, rev, sig, hist, apagado }) =>
          apagado
            ? { id, rev, apagado: true }
            : { id, rev, sig, ...(hist ? { hist } : {}) },
        ),
    });
  }

  function ler(req, res, conta, id) {
    checkId(id);
    const row = q.um.get(conta, id);
    if (!row?.corpo) throw new ApiError(404, "not_found");
    const packed = Buffer.from(row.corpo);
    const gzip = /\bgzip\b/.test(req.headers["accept-encoding"] || "");
    send(
      res,
      200,
      {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Rev": String(row.rev),
        Vary: "Accept-Encoding",
        ...(gzip ? { "Content-Encoding": "gzip" } : {}),
      },
      gzip ? packed : gunzipSync(packed),
    );
  }

  async function guardar(req, res, conta, id, params) {
    checkId(id);
    const base = Number(params.get("base")) || 0;
    const bytes = await receber(req, conta);
    let record, portatil;
    try {
      const raw = gunzipSync(bytes, { maxOutputLength: maxRaw }).toString();
      record = JSON.parse(raw);
      if (record.id !== id || !/^[\w-]{1,80}$/.test(record.sig)) throw Error();
      if (record.hist != null && !/^\w{1,40}$/.test(record.hist)) throw Error();
      const { decks } = ProxyCore.validatePortable(
        ProxyCore.portableSession([record.deck], record.settings),
      );
      portatil = gzipSync(JSON.stringify(decks[0]));
    } catch {
      throw new ApiError(400, "unsupported");
    }
    // Lido depois do corpo: enquanto ele chegava, outro aparelho pode ter gravado.
    const atual = q.estado.get(conta, id);
    if (atual && !atual.apagado) {
      // Quem não manda histórico não apaga o que já está guardado.
      if (atual.sig === record.sig && (!record.hist || record.hist === atual.hist))
        return sendJson(res, 200, { rev: atual.rev });
      if (atual.rev !== base) return conflito(res, atual.rev);
    }
    const uso = q.uso.get(conta);
    const novo = !atual || atual.apagado;
    if (
      (novo && uso.n >= maxDecks) ||
      uso.bytes - (atual?.bytes || 0) + bytes.length > maxConta ||
      cheio()
    )
      throw new ApiError(507, "full");
    if (!q.rev.get(conta)) throw new ApiError(401, "sign_in");
    sendJson(res, 200, {
      rev: gravar(conta, id, record.sig, bytes, portatil, record.hist || ""),
    });
  }

  function apagar(req, res, conta, id, params) {
    checkId(id);
    const atual = q.estado.get(conta, id);
    if (!atual || atual.apagado)
      return sendJson(res, 200, { rev: atual?.rev || 0 });
    if (atual.rev !== Number(params.get("base"))) return conflito(res, atual.rev);
    sendJson(res, 200, { rev: gravar(conta, id, "", null, null) });
  }

  const montar = (conta, ids, ajustes) => {
    const decks = [];
    let resta = maxLink;
    for (const id of ids) {
      const corpo = q.portatil.get(conta, id)?.portatil;
      if (!corpo) continue;
      // Além do limite, gunzipSync recusa em vez de ocupar a memória.
      const texto = gunzipSync(corpo, { maxOutputLength: Math.max(1, resta) });
      resta -= texto.length;
      decks.push({ ...JSON.parse(texto.toString("utf8")), selected: true });
    }
    if (!decks.length) return null;
    return ProxyCore.validatePortable({ version: 1, settings: ajustes, decks });
  };

  async function criarLink(req, res, conta) {
    const { decks: ids, ajustes } = await readJson(req, 64 * 1024);
    let dados;
    try {
      if (!Array.isArray(ids) || !ids.length || ids.length > 30) throw Error();
      ids.forEach(checkId);
      if (ids.some((id) => !q.portatil.get(conta, id))) throw Error();
      dados = montar(conta, ids, ajustes);
    } catch {
      throw new ApiError(400, "unsupported");
    }
    // O mesmo conjunto de decks tem sempre o mesmo link.
    const chave = JSON.stringify([...new Set(ids)]);
    const texto = JSON.stringify(dados.settings || {});
    let id = q.link.get(conta, chave)?.id;
    if (id) q.ajustar.run(texto, id);
    else {
      if (q.quantos.get(conta).n >= maxLinks || cheio())
        throw new ApiError(507, "full");
      id = randomBytes(8).toString("base64url").slice(0, 10);
      q.ligar.run(id, conta, chave, texto);
    }
    sendJson(res, 201, { id });
  }

  // O corpo de um link que acompanha a conta, ou null se não há mais nada nele.
  function vivo(id) {
    const link = q.seguir.get(id);
    if (!link) return null;
    try {
      const dados = montar(
        link.conta,
        JSON.parse(link.chave),
        JSON.parse(link.ajustes),
      );
      return dados && JSON.stringify(dados);
    } catch {
      return null;
    }
  }

  return {
    list: listar,
    read: ler,
    write: guardar,
    remove: apagar,
    createLink: criarLink,
    live: vivo,
  };
}

module.exports = { createDecks };
