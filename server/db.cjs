"use strict";
const fs = require("node:fs"),
  path = require("node:path");

// Returns null when the database does not open (an old Node, a volume without
// permission): the API that needs it answers with an error and the site stays up.
function openDatabase(dir) {
  try {
    const { DatabaseSync } = require("node:sqlite");
    fs.mkdirSync(dir, { recursive: true });
    const db = new DatabaseSync(path.join(dir, "proxy-mat.db"));
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS measures (
        id TEXT PRIMARY KEY, version INTEGER NOT NULL, art REAL NOT NULL,
        text REAL NOT NULL, soft INTEGER NOT NULL, signal TEXT NOT NULL
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS links (
        id TEXT PRIMARY KEY, hash TEXT NOT NULL, body BLOB NOT NULL,
        opened_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS links_opened_at ON links (opened_at);
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY, google TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
        rev INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, email TEXT
      );
      CREATE TABLE IF NOT EXISTS sessions (
        hash TEXT PRIMARY KEY, account TEXT NOT NULL, expires_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS sessions_account ON sessions (account);
      -- No body: the deck was deleted, kept so the other devices find out. portable is
      -- the part a shared link shows, and hist sums up the history of the deck.
      CREATE TABLE IF NOT EXISTS decks (
        account TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL,
        sig TEXT NOT NULL, body BLOB, portable BLOB, hist TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (account, id)
      );
      CREATE INDEX IF NOT EXISTS decks_rev ON decks (account, rev);
      -- Tells the daily backup that somebody left, and not that the volume was lost.
      CREATE TABLE IF NOT EXISTS deleted_accounts (
        id TEXT PRIMARY KEY, deleted_at INTEGER NOT NULL
      );
      -- Links that show the decks as they are in the account today.
      CREATE TABLE IF NOT EXISTS account_links (
        id TEXT PRIMARY KEY, account TEXT NOT NULL, key TEXT NOT NULL,
        settings TEXT NOT NULL, UNIQUE (account, key)
      );
    `);
    // Databases from before the addresses were kept.
    if (!db.prepare("SELECT 1 FROM pragma_table_info('accounts') WHERE name = 'email'").get())
      db.exec("ALTER TABLE accounts ADD COLUMN email TEXT");
    return db;
  } catch (error) {
    console.error(`database unavailable (${error.code || error.name})`);
    return null;
  }
}

module.exports = { openDatabase };
