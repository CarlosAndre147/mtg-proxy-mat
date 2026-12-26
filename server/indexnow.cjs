/* Tells Bing, Yandex and the others in IndexNow which pages changed since the last time.
 * Google does not take part: it follows the sitemap. */
"use strict";
const fs = require("node:fs"),
  path = require("node:path");

async function notifySearchEngines({ root, db, fetch: fetcher = fetch }) {
  try {
    if (!db) return 0;
    const { site, key, pages } = JSON.parse(
      fs.readFileSync(path.join(root, ".pages.json"), "utf8"),
    );
    db.exec(
      "CREATE TABLE IF NOT EXISTS announced (url TEXT PRIMARY KEY, digest TEXT NOT NULL) WITHOUT ROWID",
    );
    const before = new Map(
      db.prepare("SELECT url, digest FROM announced").all().map((r) => [r.url, r.digest]),
    );
    const changed = pages.filter(([url, digest]) => before.get(url) !== digest);
    if (!changed.length) return 0;
    const res = await fetcher("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host: new URL(site).host,
        key,
        keyLocation: `${site}/${key}.txt`,
        urlList: changed.map(([url]) => url),
      }),
      signal: AbortSignal.timeout(20000),
    });
    // Refused, it is tried again the next time the site starts.
    if (!res.ok) throw Error(`HTTP ${res.status}`);
    const save = db.prepare("INSERT OR REPLACE INTO announced (url, digest) VALUES (?, ?)");
    for (const row of changed) save.run(...row);
    console.log(`search engines told about ${changed.length} pages`);
    return changed.length;
  } catch (error) {
    console.error(`could not tell the search engines (${error.message})`);
    return 0;
  }
}

module.exports = { notifySearchEngines };
