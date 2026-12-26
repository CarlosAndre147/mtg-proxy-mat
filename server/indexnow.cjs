/* Avisa Bing, Yandex e os outros do IndexNow quais páginas mudaram desde a última
 * vez. O Google não participa: ele segue o sitemap. */
"use strict";
const fs = require("node:fs"),
  path = require("node:path");

async function avisar({ root, db, fetch: fetcher = fetch }) {
  try {
    if (!db) return 0;
    const { site, chave, paginas } = JSON.parse(
      fs.readFileSync(path.join(root, ".paginas.json"), "utf8"),
    );
    db.exec(
      "CREATE TABLE IF NOT EXISTS avisadas (url TEXT PRIMARY KEY, resumo TEXT NOT NULL) WITHOUT ROWID",
    );
    const antes = new Map(
      db.prepare("SELECT url, resumo FROM avisadas").all().map((r) => [r.url, r.resumo]),
    );
    const mudou = paginas.filter(([url, resumo]) => antes.get(url) !== resumo);
    if (!mudou.length) return 0;
    const res = await fetcher("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host: new URL(site).host,
        key: chave,
        keyLocation: `${site}/${chave}.txt`,
        urlList: mudou.map(([url]) => url),
      }),
      signal: AbortSignal.timeout(20000),
    });
    // Recusado, tenta de novo quando o site subir outra vez.
    if (!res.ok) throw Error(`HTTP ${res.status}`);
    const guardar = db.prepare("INSERT OR REPLACE INTO avisadas (url, resumo) VALUES (?, ?)");
    for (const linha of mudou) guardar.run(...linha);
    console.log(`buscadores avisados de ${mudou.length} páginas`);
    return mudou.length;
  } catch (error) {
    console.error(`aviso aos buscadores falhou (${error.message})`);
    return 0;
  }
}

module.exports = { avisar };
