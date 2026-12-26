/* Os decks de cada conta. O aparelho manda a revisão em que se baseou; se o deck
   mudou depois dela, a resposta é 409 e quem decide o que fazer é o aparelho. */
"use strict";
const { randomBytes } = require("node:crypto");
const { gunzipSync } = require("node:zlib");
const {
  ApiError,
  send,
  sendJson,
  readBytes,
  readJson,
} = require("./http.cjs");
const ProxyCore = require("../core.js");

const ID = /^[\w-]{1,64}$/;
const MB = 1024 * 1024;

function createDecks({
  db,
  maxGz = 3 * MB,
  maxRaw = 16 * MB,
  maxDecks = 500,
  maxConta = 100 * MB,
  maxTudo = 10 * 1024 * MB,
} = {}) {
  if (!db) throw new Error("sem banco");
  const q = {
    lista: db.prepare(
      "SELECT id, rev, sig, corpo IS NULL AS apagado FROM decks WHERE conta = ? AND rev > ? ORDER BY rev",
    ),
    rev: db.prepare("SELECT rev FROM contas WHERE id = ?"),
    subir: db.prepare(
      "UPDATE contas SET rev = rev + 1 WHERE id = ? RETURNING rev",
    ),
    um: db.prepare(
      "SELECT rev, sig, corpo FROM decks WHERE conta = ? AND id = ?",
    ),
    estado: db.prepare(
      "SELECT rev, sig, corpo IS NULL AS apagado, COALESCE(LENGTH(corpo), 0) AS bytes FROM decks WHERE conta = ? AND id = ?",
    ),
    por: db.prepare(
      `INSERT INTO decks (conta, id, rev, sig, corpo) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (conta, id) DO UPDATE SET rev = excluded.rev, sig = excluded.sig, corpo = excluded.corpo`,
    ),
    uso: db.prepare(
      "SELECT COUNT(corpo) AS n, COALESCE(SUM(LENGTH(corpo)), 0) AS bytes FROM decks WHERE conta = ?",
    ),
    paginas: db.prepare("PRAGMA page_count"),
    tamanho: db.prepare("PRAGMA page_size"),
    link: db.prepare("SELECT id FROM links_conta WHERE conta = ? AND chave = ?"),
    ajustar: db.prepare("UPDATE links_conta SET ajustes = ? WHERE id = ?"),
    ligar: db.prepare(
      "INSERT INTO links_conta (id, conta, chave, ajustes) VALUES (?, ?, ?, ?)",
    ),
    seguir: db.prepare("SELECT conta, chave, ajustes FROM links_conta WHERE id = ?"),
  };
  const checkId = (id) => {
    if (!ID.test(id)) throw new ApiError(400, "nao_suportado");
  };
  const conflito = (res, rev) => sendJson(res, 409, { erro: "conflito", rev });
  const abrir = (corpo) => JSON.parse(gunzipSync(corpo).toString("utf8"));
  // A gravação e o número novo saem juntos.
  function gravar(conta, id, sig, corpo) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const { rev } = q.subir.get(conta);
      q.por.run(conta, id, rev, sig, corpo);
      db.exec("COMMIT");
      return rev;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function listar(req, res, conta, params) {
    const desde = Number(params.get("desde")) || 0;
    sendJson(res, 200, {
      rev: q.rev.get(conta).rev,
      decks: q.lista
        .all(conta, desde)
        .map(({ id, rev, sig, apagado }) =>
          apagado ? { id, rev, apagado: true } : { id, rev, sig },
        ),
    });
  }

  function ler(req, res, conta, id) {
    checkId(id);
    const row = q.um.get(conta, id);
    if (!row?.corpo) throw new ApiError(404, "nao_encontrado");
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
    const bytes = await readBytes(req, maxGz);
    let record;
    try {
      const raw = gunzipSync(bytes, { maxOutputLength: maxRaw }).toString();
      record = JSON.parse(raw);
      if (record.id !== id || !/^[\w-]{1,80}$/.test(record.sig)) throw Error();
      ProxyCore.validatePortable(
        ProxyCore.portableSession([record.deck], record.settings),
      );
    } catch {
      throw new ApiError(400, "nao_suportado");
    }
    // Lido depois do corpo: enquanto ele chegava, outro aparelho pode ter gravado.
    const atual = q.estado.get(conta, id);
    if (atual && !atual.apagado) {
      if (atual.sig === record.sig) return sendJson(res, 200, { rev: atual.rev });
      if (atual.rev !== base) return conflito(res, atual.rev);
    }
    const uso = q.uso.get(conta);
    const novo = !atual || atual.apagado;
    if (
      (novo && uso.n >= maxDecks) ||
      uso.bytes - (atual?.bytes || 0) + bytes.length > maxConta ||
      q.paginas.get().page_count * q.tamanho.get().page_size > maxTudo
    )
      throw new ApiError(507, "cheio");
    if (!q.rev.get(conta)) throw new ApiError(401, "entre");
    sendJson(res, 200, { rev: gravar(conta, id, record.sig, bytes) });
  }

  function apagar(req, res, conta, id, params) {
    checkId(id);
    const atual = q.estado.get(conta, id);
    if (!atual || atual.apagado)
      return sendJson(res, 200, { rev: atual?.rev || 0 });
    if (atual.rev !== Number(params.get("base"))) return conflito(res, atual.rev);
    sendJson(res, 200, { rev: gravar(conta, id, "", null) });
  }

  const montar = (conta, ids, ajustes) => {
    const decks = ids
      .map((id) => q.um.get(conta, id)?.corpo)
      .filter(Boolean)
      .map((corpo) => ({ ...abrir(corpo).deck, selected: true }));
    if (!decks.length) return null;
    return ProxyCore.validatePortable(
      ProxyCore.portableSession(decks, ajustes),
    );
  };

  async function criarLink(req, res, conta) {
    const { decks: ids, ajustes } = await readJson(req, 64 * 1024);
    let dados;
    try {
      if (!Array.isArray(ids) || !ids.length || ids.length > 30) throw Error();
      ids.forEach(checkId);
      if (ids.some((id) => !q.um.get(conta, id)?.corpo)) throw Error();
      dados = montar(conta, ids, ajustes);
    } catch {
      throw new ApiError(400, "nao_suportado");
    }
    // O mesmo conjunto de decks tem sempre o mesmo link.
    const chave = JSON.stringify([...new Set(ids)]);
    const texto = JSON.stringify(dados.settings || {});
    let id = q.link.get(conta, chave)?.id;
    if (id) q.ajustar.run(texto, id);
    else {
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

  return { listar, ler, guardar, apagar, criarLink, vivo };
}

module.exports = { createDecks };
