"use strict";
const fs = require("node:fs"),
  path = require("node:path");

// Devolve null quando o banco não abre (Node antigo, volume sem permissão): a
// API que depende dele responde erro e o site continua no ar.
function openDatabase(dir) {
  try {
    const { DatabaseSync } = require("node:sqlite");
    fs.mkdirSync(dir, { recursive: true });
    const db = new DatabaseSync(path.join(dir, "proxy-table.db"));
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS medidas (
        id TEXT PRIMARY KEY, versao INTEGER NOT NULL, arte REAL NOT NULL,
        texto REAL NOT NULL, borrada INTEGER NOT NULL, sinal TEXT NOT NULL
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS links (
        id TEXT PRIMARY KEY, hash TEXT NOT NULL, corpo BLOB NOT NULL,
        aberto INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS links_aberto ON links (aberto);
      CREATE TABLE IF NOT EXISTS contas (
        id TEXT PRIMARY KEY, google TEXT NOT NULL UNIQUE, nome TEXT NOT NULL,
        rev INTEGER NOT NULL DEFAULT 0, criada INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessoes (
        hash TEXT PRIMARY KEY, conta TEXT NOT NULL, expira INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS sessoes_conta ON sessoes (conta);
      -- corpo nulo: deck apagado, para os outros aparelhos saberem. portatil é só o
      -- que um link mostra.
      CREATE TABLE IF NOT EXISTS decks (
        conta TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL,
        sig TEXT NOT NULL, corpo BLOB, portatil BLOB, PRIMARY KEY (conta, id)
      );
      CREATE INDEX IF NOT EXISTS decks_rev ON decks (conta, rev);
      -- Para a cópia diária saber que a conta saiu, e não que o volume se perdeu.
      CREATE TABLE IF NOT EXISTS excluidas (
        id TEXT PRIMARY KEY, quando INTEGER NOT NULL
      );
      -- Links que mostram o deck como ele está hoje na conta.
      CREATE TABLE IF NOT EXISTS links_conta (
        id TEXT PRIMARY KEY, conta TEXT NOT NULL, chave TEXT NOT NULL,
        ajustes TEXT NOT NULL, UNIQUE (conta, chave)
      );
    `);
    // O resumo do histórico de cada deck chegou depois da tabela.
    if (!db.prepare("PRAGMA table_info(decks)").all().some((c) => c.name === "hist"))
      db.exec("ALTER TABLE decks ADD COLUMN hist TEXT NOT NULL DEFAULT ''");
    return db;
  } catch (error) {
    console.error(`banco indisponível (${error.code || error.name})`);
    return null;
  }
}

module.exports = { openDatabase };
