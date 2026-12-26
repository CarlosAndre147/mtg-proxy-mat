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
    `);
    return db;
  } catch (error) {
    console.error(`banco indisponível (${error.code || error.name})`);
    return null;
  }
}

module.exports = { openDatabase };
