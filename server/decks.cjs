/* The decks of each account. A device sends the revision it started from; if the deck
   changed after that, the answer is 409 and the device decides what to do. */
"use strict";
const { randomBytes } = require("node:crypto");
const { gzipSync, gunzipSync } = require("node:zlib");
const { ApiError, sendJson, sendPacked, readBytes, readJson } = require("./http.cjs");
const ProxyCore = require("../src/core/core.js");

const ID = /^[\w-]{1,64}$/;
const MB = 1024 * 1024;

function createDecks({
  db,
  // A deck of 100 different cards takes about 540 KB, or 50 KB compressed.
  maxPacked = 1.5 * MB,
  maxRaw = 4 * MB,
  maxLinks = 200,
  maxLinkSize = 4 * MB,
  uploadsPerAccount = 2,
  uploadsAtOnce = 12,
  maxDecks = 500,
  maxAccountSize = 100 * MB,
  maxDatabaseSize = 10 * 1024 * MB,
} = {}) {
  if (!db) throw new Error("no database");
  const q = {
    changes: db.prepare(
      "SELECT id, rev, sig, hist, body IS NULL AS deleted FROM decks WHERE account = ? AND rev > ? ORDER BY rev",
    ),
    account: db.prepare("SELECT rev, created_at FROM accounts WHERE id = ?"),
    nextRev: db.prepare(
      "UPDATE accounts SET rev = rev + 1 WHERE id = ? RETURNING rev",
    ),
    body: db.prepare("SELECT rev, body FROM decks WHERE account = ? AND id = ?"),
    portable: db.prepare(
      "SELECT portable FROM decks WHERE account = ? AND id = ? AND body IS NOT NULL",
    ),
    state: db.prepare(
      "SELECT rev, sig, hist, body IS NULL AS deleted, COALESCE(LENGTH(body), 0) AS bytes FROM decks WHERE account = ? AND id = ?",
    ),
    save: db.prepare(
      `INSERT INTO decks (account, id, rev, sig, body, portable, hist) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (account, id) DO UPDATE SET rev = excluded.rev, sig = excluded.sig,
         body = excluded.body, portable = excluded.portable, hist = excluded.hist`,
    ),
    used: db.prepare(
      "SELECT COUNT(body) AS n, COALESCE(SUM(LENGTH(body)), 0) AS bytes FROM decks WHERE account = ?",
    ),
    pages: db.prepare("PRAGMA page_count"),
    freePages: db.prepare("PRAGMA freelist_count"),
    pageSize: db.prepare("PRAGMA page_size"),
    countLinks: db.prepare("SELECT COUNT(*) AS n FROM account_links WHERE account = ?"),
    findLink: db.prepare("SELECT id FROM account_links WHERE account = ? AND key = ?"),
    openLink: db.prepare(
      "SELECT account, key, settings FROM account_links WHERE id = ?",
    ),
    updateLink: db.prepare("UPDATE account_links SET settings = ? WHERE id = ?"),
    addLink: db.prepare(
      "INSERT INTO account_links (id, account, key, settings) VALUES (?, ?, ?, ?)",
    ),
  };
  const checkId = (id) => {
    if (!ID.test(id)) throw new ApiError(400, "unsupported");
  };
  const conflict = (res, rev) => sendJson(res, 409, { error: "conflict", rev });
  const databaseFull = () =>
    (q.pages.get().page_count - q.freePages.get().freelist_count) *
      q.pageSize.get().page_size >
    maxDatabaseSize;

  // Bodies on their way in: each one takes memory until it is done.
  const uploads = new Map();
  let uploading = 0;
  async function receive(req, account) {
    const own = uploads.get(account) || 0;
    if (own >= uploadsPerAccount || uploading >= uploadsAtOnce)
      throw new ApiError(429, "rate_limited");
    uploads.set(account, own + 1);
    uploading++;
    try {
      return await readBytes(req, maxPacked);
    } finally {
      uploading--;
      const left = uploads.get(account) - 1;
      if (left) uploads.set(account, left);
      else uploads.delete(account);
    }
  }

  // The deck and its new number are written together.
  function save(account, id, { sig = "", body = null, portable = null, hist = "" }) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const { rev } = q.nextRev.get(account);
      q.save.run(account, id, rev, sig, body, portable, hist);
      db.exec("COMMIT");
      return rev;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function list(req, res, account, params) {
    const since = Number(params.get("since")) || 0;
    const { rev, created_at: era } = q.account.get(account);
    sendJson(res, 200, {
      rev,
      // Changes when the account is made again or comes back from a backup.
      era,
      decks: q.changes
        .all(account, since)
        .map(({ id, rev, sig, hist, deleted }) =>
          deleted
            ? { id, rev, deleted: true }
            : { id, rev, sig, ...(hist ? { hist } : {}) },
        ),
    });
  }

  function read(req, res, account, id) {
    checkId(id);
    const row = q.body.get(account, id);
    if (!row?.body) throw new ApiError(404, "not_found");
    sendPacked(req, res, Buffer.from(row.body), { "X-Rev": String(row.rev) });
  }

  function parseRecord(bytes, id) {
    try {
      const record = JSON.parse(
        gunzipSync(bytes, { maxOutputLength: maxRaw }).toString(),
      );
      if (record.id !== id || !/^[\w-]{1,80}$/.test(record.sig)) throw Error();
      if (record.hist != null && !/^\w{1,40}$/.test(record.hist)) throw Error();
      const { decks } = ProxyCore.validatePortable(
        ProxyCore.portableSession([record.deck], record.settings),
      );
      return {
        sig: record.sig,
        hist: record.hist || "",
        portable: gzipSync(JSON.stringify(decks[0])),
      };
    } catch {
      throw new ApiError(400, "unsupported");
    }
  }

  async function write(req, res, account, id, params) {
    checkId(id);
    const base = Number(params.get("base")) || 0;
    const body = await receive(req, account);
    const record = parseRecord(body, id);
    // Read after the body: another device may have written while it was arriving.
    const current = q.state.get(account, id);
    if (current && !current.deleted) {
      // Whoever sends no history does not erase the one already kept.
      const unchanged =
        current.sig === record.sig && (!record.hist || record.hist === current.hist);
      if (unchanged) return sendJson(res, 200, { rev: current.rev });
      if (current.rev !== base) return conflict(res, current.rev);
    }
    const used = q.used.get(account);
    const isNew = !current || current.deleted;
    if (
      (isNew && used.n >= maxDecks) ||
      used.bytes - (current?.bytes || 0) + body.length > maxAccountSize ||
      databaseFull()
    )
      throw new ApiError(507, "full");
    if (!q.account.get(account)) throw new ApiError(401, "sign_in");
    sendJson(res, 200, { rev: save(account, id, { ...record, body }) });
  }

  function remove(req, res, account, id, params) {
    checkId(id);
    const current = q.state.get(account, id);
    if (!current || current.deleted)
      return sendJson(res, 200, { rev: current?.rev || 0 });
    if (current.rev !== Number(params.get("base")))
      return conflict(res, current.rev);
    sendJson(res, 200, { rev: save(account, id, {}) });
  }

  /* ---- Links that follow the account ---- */

  function assemble(account, ids, settings) {
    const decks = [];
    let room = maxLinkSize;
    for (const id of ids) {
      const packed = q.portable.get(account, id)?.portable;
      if (!packed) continue;
      // Past the limit gunzipSync refuses instead of filling the memory.
      const text = gunzipSync(packed, { maxOutputLength: Math.max(1, room) });
      room -= text.length;
      decks.push({ ...JSON.parse(text.toString("utf8")), selected: true });
    }
    if (!decks.length) return null;
    return ProxyCore.validatePortable({ version: 1, settings, decks });
  }

  async function createLink(req, res, account) {
    const { decks: ids, settings } = await readJson(req, 64 * 1024);
    let session;
    try {
      if (!Array.isArray(ids) || !ids.length || ids.length > 30) throw Error();
      ids.forEach(checkId);
      if (ids.some((id) => !q.portable.get(account, id))) throw Error();
      session = assemble(account, ids, settings);
    } catch {
      throw new ApiError(400, "unsupported");
    }
    // The same set of decks always has the same link.
    const key = JSON.stringify([...new Set(ids)]);
    const kept = JSON.stringify(session.settings || {});
    let id = q.findLink.get(account, key)?.id;
    if (id) q.updateLink.run(kept, id);
    else {
      if (q.countLinks.get(account).n >= maxLinks || databaseFull())
        throw new ApiError(507, "full");
      id = randomBytes(8).toString("base64url").slice(0, 10);
      q.addLink.run(id, account, key, kept);
    }
    sendJson(res, 201, { id });
  }

  // What a link that follows the account shows today, or null when nothing is left.
  function live(id) {
    const link = q.openLink.get(id);
    if (!link) return null;
    try {
      const session = assemble(
        link.account,
        JSON.parse(link.key),
        JSON.parse(link.settings),
      );
      return session && JSON.stringify(session);
    } catch {
      return null;
    }
  }

  return { list, read, write, remove, createLink, live };
}

module.exports = { createDecks };
