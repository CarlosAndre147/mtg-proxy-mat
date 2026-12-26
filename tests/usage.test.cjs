const { test, after } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  http = require("node:http"),
  os = require("node:os"),
  path = require("node:path");
const { createApp } = require("../server/app.cjs");
const { openUsage, TIPOS } = require("../server/usage.cjs");
const { createQueries } = require("../server/usage-queries.cjs");
const { guardarUso, voltar, consulta } = require("../server/backup.cjs");
const { openDatabase } = require("../server/db.cjs");

let sqlite = true;
try {
  require("node:sqlite");
} catch {
  sqlite = false;
}
const options = { skip: !sqlite && "node:sqlite indisponível" };
const DAY = 86400000;
const temp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `proxy-${name}-`));
const root = temp("uso-site");
fs.mkdirSync(path.join(root, "data"));
fs.writeFileSync(path.join(root, "index.html"), "<h1>Oi</h1>");
fs.writeFileSync(path.join(root, "guide.html"), "<h1>Guide</h1>");
fs.writeFileSync(
  path.join(root, "data", "precons-index.json"),
  JSON.stringify({ decks: [{ fileName: "Aang_TLE" }, { fileName: "Ahoy_LCC" }] }),
);
fs.writeFileSync(
  path.join(root, ".pages.json"),
  JSON.stringify({
    site: "https://x.example",
    paginas: [["https://x.example"], ["https://x.example/guide"], ["https://x.example/pt/guide"]],
  }),
);
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const ID = "A".repeat(22),
  VISIT = "b".repeat(11);
const PDF = {
  previa: false, so: "tudo", papel: "a4", tamanho: "card", linhas: true, fichas: true, terrenos: "all",
  dupla: "both", folhas: 12, decks: 1, cartas: 100, nitidas: 3, demorou: 9000, desde: 200,
};
const DECK = {
  precon: "Aang_TLE", de: "precon", cartas: 100, cores: "WUR", custo: 3.1, comandante: true,
  tipos: [30, 1, 0, 8, 9, 10, 5, 37],
};

// Also when a test stops halfway.
const open = new Set();
after(() => Promise.all([...open].map((app) => app.close())));
async function site(more = {}) {
  const clock = { now: Date.parse("2026-12-26T12:00:00Z") };
  const asked = [];
  const app = createApp({
    root,
    dataDir: temp("uso-dados"),
    usage: {
      now: () => clock.now,
      fetch: async (url) => {
        asked.push(url);
        return Response.json({
          data: url.endsWith("card-names") ? ["Sol Ring", "Aang"] : [{ code: "tle" }, { code: "c21" }],
        });
      },
      ...more,
    },
  });
  open.add(app);
  await new Promise((ok) => app.server.listen(0, "127.0.0.1", ok));
  const { port } = app.server.address(),
    db = app.usage.db;
  const ask = (method, url, headers = {}, body) =>
    new Promise((ok, no) => {
      const req = http.request({ port, host: "127.0.0.1", method, path: url, headers: { "User-Agent": UA, "Content-Length": Buffer.byteLength(body || ""), ...headers } }, (res) => {
        res.resume();
        res.on("end", () => ok(res.statusCode));
      });
      req.on("error", no);
      req.end(body);
    });
  const send = (body, headers = {}, method = "POST") =>
    ask(method, "/api/usage", { "Content-Type": "application/json", ...headers }, JSON.stringify(body));
  return {
    close: () => (open.delete(app), app.close()),
    app, db, clock, asked, ask, send,
    tell: (eventos, who = {}, headers) => send({ v: 1, ...who, eventos }, headers),
    count: (nome) =>
      Object.fromEntries(
        db.prepare("SELECT chave, SUM(n) AS n FROM contagens WHERE nome = ? GROUP BY chave").all(nome).map((l) => [l.chave, l.n]),
      ),
    size: (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n,
  };
}

test("without an answer only totals are kept; after a yes the steps are too", options, async () => {
  const s = await site();
  const events = [["pagina", { p: "/pt/guide" }], ["importou", { de: "precon", precon: "Aang_TLE", cartas: 100 }], ["pdf", PDF], ["deck", DECK]];
  assert.equal(await s.tell(events), 204);
  assert.deepEqual(s.count("pagina.vista"), { "/guide": 1 });
  assert.deepEqual(s.count("pagina.idioma"), { pt: 1 });
  assert.deepEqual(s.count("importar.precon"), { Aang_TLE: 1 });
  assert.deepEqual(s.count("imprimir.cores"), { WUR: 1 });
  assert.equal(s.size("eventos"), 0);
  // What asks for a yes does not enter without it.
  const place = { largura: 1440, tema: "escuro", tocavel: false, dias: 0, de: "edhrec.com", origem: "news" };
  await s.tell([["ambiente", place], ["vital", { m: "lcp", v: 900, onde: "app" }]]);
  assert.deepEqual(s.count("visita.tema"), {});

  await s.tell([["ambiente", place], ["vital", { m: "lcp", v: 900, onde: "app" }], ...events], { id: ID, visita: VISIT }, { "CF-IPCountry": "BR" });
  assert.deepEqual(s.count("visita.tema"), { escuro: 1 });
  assert.deepEqual(s.count("vital.lcp"), { "app:computador:1000": 1 });
  const kept = s.db.prepare("SELECT nome, dados FROM eventos").all();
  // The outline of a deck never sits beside a number.
  assert.deepEqual(kept.map((e) => e.nome), ["ambiente", "vital", "pagina", "importou", "pdf"]);
  assert.deepEqual(JSON.parse(kept[0].dados), {
    ...place, pais: "BR", navegador: "chrome", sistema: "windows", aparelho: "computador",
  });
  // Changing one's mind takes the steps away and leaves the totals.
  assert.equal(await s.send({ id: ID }, {}, "DELETE"), 204);
  assert.equal(s.size("eventos"), 0);
  assert.deepEqual(s.count("imprimir.precon"), { Aang_TLE: 2 });
  await s.close();
});

test("nothing outside the closed lists gets in", options, async () => {
  const s = await site();
  const refused = [
    ["qualquer", {}],
    ["constructor", {}],
    ["pagina", { p: "/deck/meu-deck" }],
    ["pagina", {}],
    ["importou", { de: "lista", cartas: 60, titulo: "Meu deck" }],
    ["importou", { de: "https://archidekt.com/decks/1", cartas: 60 }],
    ["importou", { de: "precon", precon: "Meu deck", cartas: 60 }],
    ["falhou", { de: "lista", por: "texto que alguém digitou" }],
    ["pdf", { ...PDF, folhas: 1e9 }],
    ["deck", { ...DECK, cores: "UW" }],
    ["deck", { ...DECK, tipos: [1] }],
    ["erro", { t: "TypeError: x at https://..." }],
    ["ferramenta", { f: "nova" }],
    "pagina", null, 3, ["pagina", null], ["pagina", []],
  ];
  assert.equal(await s.tell(refused), 204);
  assert.equal(s.size("contagens"), 0);
  // The whole request, when it is not one of ours.
  for (const body of [
    null, [], {}, { v: 2, eventos: [] }, { v: 1 }, { v: 1, eventos: {} },
    { v: 1, id: "eu@exemplo.com", visita: VISIT, eventos: [["mesa"]] },
    { v: 1, id: ID, eventos: [["mesa"]] },
    { v: 1, id: ID, visita: VISIT, cartas: [["Sol Ring", "c21", 1, 1, 0]] },
  ])
    assert.equal(await s.send(body), 400, JSON.stringify(body));
  assert.equal(await s.send({ v: 1, eventos: [["mesa", { x: "a".repeat(70000) }]] }), 413);
  assert.equal(await s.ask("GET", "/api/usage"), 405);
  assert.equal(s.size("contagens"), 0);
  await s.close();
});

test("who asks not to be tracked, and robots, leave nothing", options, async () => {
  const s = await site();
  const arrive = { "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document", "Sec-Fetch-Site": "none" };
  for (const h of [{ "Sec-GPC": "1" }, { DNT: "1" }, { "User-Agent": "Googlebot/2.1" }]) {
    assert.equal(await s.tell([["mesa"]], { id: ID, visita: VISIT }, h), 204);
    await s.send({ v: 1, cartas: [["Sol Ring", "c21", 1, 1, 0]] }, h);
    assert.equal(await s.ask("GET", "/guide", { ...arrive, ...h }), 200);
  }
  for (const table of ["contagens", "eventos", "cartas"]) assert.equal(s.size(table), 0);
  // The right to have it erased does not depend on the signal.
  assert.equal(await s.send({ id: ID }, { "Sec-GPC": "1" }, "DELETE"), 204);
  await s.close();
});

test("an arrival counts once, each thing on its own and nothing of the person", options, async () => {
  const s = await site();
  const arrive = {
    "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document", "Sec-Fetch-Site": "cross-site",
    "CF-IPCountry": "BR", "CF-Connecting-IP": "203.0.113.7", "Accept-Language": "pt-BR,pt;q=0.9",
    Referer: "https://www.reddit.com/r/magicTCG/comments/segredo?u=1",
  };
  await s.ask("GET", "/pt/guide", arrive);
  await s.ask("GET", "/guide", { ...arrive, "Sec-Fetch-Site": "same-origin" }); // inside the site
  await s.ask("GET", "/guide", { ...arrive, "Cache-Control": "max-age=0" }); // reload
  await s.ask("GET", "/guide", { ...arrive, "Sec-Purpose": "prefetch" });
  await s.ask("GET", "/nada", arrive);
  await s.ask("GET", "/guide"); // not a browser opening a page
  assert.deepEqual(
    s.db.prepare("SELECT nome, chave, n FROM contagens ORDER BY nome").all().map((l) => [l.nome, l.chave, l.n]),
    [
      ["entrada.aparelho", "computador", 1], ["entrada.lingua", "pt", 1], ["entrada.navegador", "chrome", 1],
      ["entrada.origem", "reddit.com", 1], ["entrada.pagina", "/guide", 1], ["entrada.pais", "BR", 1],
      ["entrada.sistema", "windows", 1],
    ],
  );
  // A made-up address each time stops making new rows.
  for (let i = 0; i < 230; i++)
    s.app.usage.arrival({ method: "GET", headers: { host: "x", "user-agent": UA, "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", referer: `https://a${i}.example/` } }, "/guide");
  const from = s.count("entrada.origem");
  assert.equal(Object.keys(from).length, 201);
  assert.equal(from.outros, 31);
  await s.close();
});

test("cards count by name and month, only the ones that exist", options, async () => {
  const s = await site();
  const rows = [["Sol Ring", "c21", 1, 1, 0], ["Aang", "tle", 1, 1, 1], ["Meu deck secreto", "tle", 1, 1, 0], ["Aang", "zzz", 1, 1, 0], ["Aang", "tle", -1, 1, 0], ["Aang", "tle", 1, 1, 9], "x"];
  assert.equal(await s.send({ v: 1, cartas: rows }), 204);
  assert.equal(await s.send({ v: 1, cartas: rows }), 204);
  await new Promise((ok) => setTimeout(ok, 50));
  assert.deepEqual(s.db.prepare("SELECT * FROM cartas").all().map((l) => Object.values(l)), [
    ["2026-12", "Aang", "tle", 2, 2, 2],
    ["2026-12", "Sol Ring", "c21", 2, 2, 0],
  ]);
  assert.equal(s.asked.length, 2, "o catálogo é buscado uma vez");
  await s.close();

  const off = await site({ fetch: async () => { throw Error("sem rede"); } });
  await off.app.usage.addCards(rows);
  assert.equal(off.size("cartas"), 0);
  await off.close();
});

test("one address, and all of them together, have a ceiling", options, async () => {
  const s = await site({ pedidosPorJanela: 3, eventosPorJanela: 5 });
  const many = Array(4).fill(["mesa"]);
  assert.equal(await s.tell(many), 204);
  assert.equal(await s.tell(many), 204);
  assert.equal(s.count("pagina.vista")["#table"], 5);
  assert.equal(await s.tell(many), 204);
  assert.equal(await s.tell(many), 429);
  await s.close();

  const whole = await site({ maxPorDia: 6, maxCrus: 2 });
  await whole.tell(Array(10).fill(["mesa"]), { id: ID, visita: VISIT });
  assert.equal(whole.count("pagina.vista")["#table"], 6);
  assert.equal(whole.size("eventos"), 2);
  await whole.close();

  // A full disk is not an error of the site.
  const full = await site({ paginasMax: 20 });
  const log = console.error;
  console.error = () => {};
  for (let i = 0; i < 100; i++)
    assert.equal(await full.tell(Array(100).fill(["pagina", { p: "/guide" }]), { id: ID, visita: VISIT }), 204);
  console.error = log;
  assert.equal(await full.ask("GET", "/guide"), 200);
  await full.close();
});

test("the day closes by itself: visits become totals and the steps leave after 90 days", options, async () => {
  const s = await site();
  const who = { id: ID, visita: VISIT };
  const place = { largura: 390, tema: "claro", tocavel: true, dias: 0 };
  await s.tell([["ambiente", place, 0], ["aceitou", { p: "/" }]], who);
  s.clock.now += 5 * 60000;
  await s.tell([["mesa", {}, 60], ["importou", { de: "lista", cartas: 60 }, 60], ["pdf", PDF]], who);
  s.app.usage.maintain();
  assert.deepEqual(s.count("visitante"), {}, "o dia ainda não acabou");
  s.clock.now += 3 * DAY;
  await s.tell([["ambiente", { ...place, dias: 3 }], ["pagina", { p: "/guide" }]], { id: ID, visita: "c".repeat(11) });
  s.clock.now += DAY;
  s.app.usage.maintain();
  s.app.usage.maintain();
  assert.deepEqual(s.count("visitante"), { novo: 1, voltou: 1 });
  assert.deepEqual(s.count("visitante.volta"), { 3: 1 });
  assert.deepEqual(s.count("visita.passo"), { "chegou>inicio": 1, "inicio>mesa": 1, "mesa>importou": 1, "importou>pdf": 1, "chegou>guide": 1 });
  assert.deepEqual(s.count("visita.chegou"), { abriu: 2, importou: 1, pdf: 1 });
  assert.deepEqual(s.count("visita.minutos"), { 1: 1, 5: 1 });
  const before = s.size("contagens"),
    pages = s.count("pagina.vista");
  s.clock.now += 91 * DAY;
  s.app.usage.maintain();
  assert.equal(s.size("eventos"), 0);
  assert.equal(s.size("contagens"), before);
  assert.deepEqual(s.count("pagina.vista"), pages);
  // A year later the card a single deck had leaves; the others stay.
  s.db.exec("INSERT INTO cartas VALUES ('2026-12', 'Aang', 'tle', 1, 1, 0), ('2026-12', 'Sol Ring', 'c21', 2, 2, 0)");
  s.clock.now += 366 * DAY;
  s.app.usage.maintain();
  assert.deepEqual(s.db.prepare("SELECT carta FROM cartas").all().map((l) => l.carta), ["Sol Ring"]);
  await s.close();
});

test("a file near its ceiling lets go of last month's rare cards by itself", options, async () => {
  const s = await site({ paginasMax: 90 });
  s.db.exec(`WITH RECURSIVE i(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM i WHERE n < 6000)
    INSERT INTO cartas SELECT '2026-11', 'Uma carta qualquer ' || n, 'tle', 1, 1, 0 FROM i LIMIT 5500`);
  s.db.exec("INSERT INTO cartas VALUES ('2026-11', 'Aang', 'tle', 2, 2, 0), ('2026-12', 'Aang', 'tle', 1, 1, 0)");
  s.app.usage.maintain();
  assert.equal(s.size("cartas"), 2);
  await s.close();
});

test("the questions of the future page have answers", options, async () => {
  const s = await site();
  const Q = createQueries(s.db, {
    now: () => s.clock.now,
    precons: { Aang_TLE: { nome: "Aang", temas: ["allies"] }, Ahoy_LCC: { nome: "Ahoy", temas: ["pirates", "allies"] } },
  });
  const print = (deck) => ["deck", { ...DECK, ...deck }];
  await s.tell([print(), print()]);
  s.clock.now += 40 * DAY;
  await s.tell([
    print({ precon: "Ahoy_LCC" }), print({ precon: "Ahoy_LCC", cores: "" }), print(),
    print({ precon: undefined, de: "lista" }), ["pdf", PDF], ["pdf", { ...PDF, papel: "a3", folhas: 6 }],
    ["importou", { de: "archidekt", cartas: 100 }], ["falhou", { de: "archidekt", por: "fora" }],
    ["pagina", { p: "/" }],
  ]);
  for (const v of [900, 900, 900, 5000]) await s.tell([["vital", { m: "lcp", v, onde: "app" }]], { id: ID, visita: VISIT });
  assert.deepEqual(Q.preconsMaisImpressos({ dias: 30 }).map((p) => [p.nome, p.n]), [["Ahoy", 2], ["Aang", 1]]);
  assert.deepEqual(Q.preconsMaisImpressos({ dias: 90 }).map((p) => [p.nome, p.n]), [["Aang", 3], ["Ahoy", 2]]);
  assert.deepEqual(Q.temas({ dias: 30 }), [{ tema: "allies", n: 3 }, { tema: "pirates", n: 2 }]);
  assert.deepEqual(Q.cores({ dias: 30 }), { W: 3, U: 3, B: 0, R: 3, G: 0, C: 1 });
  assert.equal(Q.tipos({ dias: 30 }).length, TIPOS.length);
  assert.equal(Q.tipos({ dias: 30 })[0].cartas, 120);
  assert.deepEqual(Q.importacoes({ dias: 30 }).archidekt, { certo: 1, falhou: 1, motivos: { fora: 1 } });
  assert.equal(Q.media("pdf.folhas"), 9);
  assert.equal(Q.total("pdf.total"), 2);
  assert.deepEqual(Q.serie("pdf.papel", { chave: "a3" }), [{ dia: "2027-02-04", n: 1 }]);
  assert.deepEqual(Q.velocidade("lcp"), { n: 4, p75: 1000 });
  s.db.exec(`INSERT INTO cartas VALUES ('2027-02', 'Aang', 'tle', 2, 2, 2), ('2027-01', 'Aang', 'c21', 2, 9, 1),
    ('2027-02', 'Rara', 'tle', 2, 2, 0), ('2026-11', 'Sol Ring', 'c21', 50, 50, 0)`);
  // What only two decks had is not shown.
  assert.deepEqual(Q.cartasMaisImpressas(), [{ carta: "Aang", decks: 4, copias: 11 }]);
  assert.deepEqual(Q.comandantesMaisImpressos(), [{ carta: "Aang", decks: 3 }]);
  assert.equal(Q.cartasMaisImpressas({ dias: 100 })[0].carta, "Sol Ring");
  await s.close();
});

test("the totals go in the daily copy and come back; the steps stay out", options, async () => {
  const from = openUsage(temp("uso-copia")),
    dir = temp("uso-volta");
  const to = openUsage(dir),
    accounts = openDatabase(dir);
  from.exec(`INSERT INTO contagens VALUES ('2026-12-26', 'pdf.papel', 'a4', 5, 0), ('2026-12-26', 'pdf.folhas', '12', 2, 20.5);
    INSERT INTO cartas VALUES ('2026-12', 'Jötun Grunt', '', 3, 4, 0);
    INSERT INTO eventos VALUES (1, '${ID}', '${VISIT}', 'mesa', '{}')`);
  const sql = [...guardarUso(from)].join("");
  assert.ok(sql.includes("2026-12-26\tpdf.papel\ta4\t5\t0\n"));
  assert.ok(sql.includes("2026-12\tJötun Grunt\t\t3\t4\t0\n"));
  assert.ok(!sql.includes(ID));
  assert.ok(!consulta.includes("eventos"));
  const all = (db, t) => db.prepare(`SELECT * FROM ${t}`).all();
  const lines = ["contagens", "cartas"].flatMap((t) =>
    all(from, t).map((l) => JSON.stringify(["uso_" + t, ...Object.values(l)])),
  );
  // Twice does not count twice, and a bigger number of the site stays.
  to.exec("INSERT INTO contagens VALUES ('2026-12-26', 'pdf.papel', 'a4', 1, 0), ('2026-12-27', 'pdf.papel', 'a4', 8, 0)");
  await voltar(accounts, lines, 99, to);
  await voltar(accounts, lines, 99, to);
  assert.deepEqual(all(to, "cartas"), all(from, "cartas"));
  assert.deepEqual(all(to, "contagens").map((l) => l.n), [2, 5, 8]);
  // A site from before the statistics ignores them.
  assert.deepEqual(await voltar(accounts, lines, 99), {});
  for (const db of [from, to, accounts]) db.close();
});
