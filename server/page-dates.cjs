/* The day each page changed, for the sitemap. A build does not know what was there before
 * it, and a date that is the same in every page is one search engines learn to ignore. So
 * the text of each page (.pages.json) is compared with the one of the last start. A page
 * not seen to change yet has no date. */
"use strict";
const fs = require("node:fs"),
  path = require("node:path");

function createPageDates({ root, db, now = () => new Date() }) {
  let dates = new Map();
  try {
    const { pages } = JSON.parse(fs.readFileSync(path.join(root, ".pages.json"), "utf8"));
    if (db) dates = compare(db, pages, now().toISOString().slice(0, 10));
  } catch (error) {
    if (error.code !== "ENOENT") console.error(`no dates for the sitemap (${error.message})`);
  }
  return {
    write: (sitemap) =>
      sitemap.replace(/<loc>([^<]+)<\/loc>/g, (loc, url) =>
        dates.get(url) ? `${loc}<lastmod>${dates.get(url)}</lastmod>` : loc,
      ),
  };
}

function compare(db, pages, today) {
  db.exec("CREATE TABLE IF NOT EXISTS page_dates (url TEXT PRIMARY KEY, digest TEXT NOT NULL, changed TEXT) WITHOUT ROWID");
  const rowsOf = (table, columns) => db.prepare(`SELECT ${columns} FROM ${table}`).all().map((row) => [row.url, row]);
  let before = new Map(rowsOf("page_dates", "url, digest, changed"));
  // The first time, what was told to the search engines (indexnow.cjs) is what was there.
  const isFirst = !before.size;
  if (isFirst && db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'announced'").get())
    before = new Map(rowsOf("announced", "url, digest"));
  const isKnown = before.size > 0,
    save = db.prepare("INSERT OR REPLACE INTO page_dates (url, digest, changed) VALUES (?, ?, ?)"),
    dates = new Map();
  db.exec("BEGIN");
  try {
    for (const [url, digest] of pages) {
      const old = before.get(url),
        isSame = old?.digest === digest,
        changed = isSame ? old.changed || null : isKnown ? today : null;
      dates.set(url, changed);
      if (!isSame || isFirst) save.run(url, digest, changed);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return dates;
}

module.exports = { createPageDates };
