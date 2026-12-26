const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  http = require("node:http"),
  vm = require("node:vm"),
  zlib = require("node:zlib");
const core = require("../src/core/core.js");
const { createApp } = require("../server/app.cjs");
const { carregar, chaveDoNome } = require("../server/cards-loader.cjs");

let sqlite = !!zlib.zstdCompressSync;
try {
  require("node:sqlite");
} catch {
  sqlite = false;
}
const needsDb = { skip: !sqlite && "node:sqlite ou zstd indisponível" };
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "cartas-"));

const uuid = (n) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let proximo = 100;
const carta = (oracle, name, extra = {}) => ({
  object: "card",
  id: uuid(proximo++),
  oracle_id: uuid(oracle),
  name,
  lang: "en",
  released_at: "2020-01-01",
  set: "aaa",
  collector_number: "1",
  layout: "normal",
  set_type: "expansion",
  games: ["paper"],
  nonfoil: true,
  foil: false,
  prices: { usd: "1" },
  image_uris: { small: "s", normal: "n", large: "l", png: "p" },
  ...extra,
});
function acervo() {
  const en = carta(1, "Lightning Bolt", { set: "m10", collector_number: "146" }),
    nova = carta(1, "Lightning Bolt", {
      set: "clu",
      collector_number: "141",
      released_at: "2024-02-23",
    }),
    variante = carta(1, "Lightning Bolt", {
      set: "clu",
      collector_number: "300",
      released_at: "2024-02-23",
    }),
    foil = carta(1, "Lightning Bolt", { set: "foi", nonfoil: false, foil: true }),
    digital = carta(1, "Lightning Bolt", { set: "dig", games: ["mtgo"] }),
    pt = carta(1, "Lightning Bolt", {
      lang: "pt",
      set: "m10",
      collector_number: "146",
      printed_name: "Raio",
    });
  const duas = carta(2, "Delver of Secrets // Insectile Aberration", {
    set: "isd",
    collector_number: "51",
    layout: "transform",
    card_faces: [
      { name: "Delver of Secrets" },
      { name: "Insectile Aberration" },
    ],
  });
  const vim = carta(3, "Lim-Dûl's Vault", { set: "all", collector_number: "107" });
  const zumbi = carta(4, "Zombie", { set: "tm20", layout: "token" }),
    outroZumbi = carta(5, "Zombie", { set: "tm21", layout: "token" });
  const sangue = carta(6, "Blood", { set: "tvow", layout: "token" }),
    carne = carta(7, "Flesh // Blood", {
      set: "dgm",
      layout: "split",
      card_faces: [{ name: "Flesh" }, { name: "Blood" }],
    });
  const seria = carta(8, "Rampant Growth", { set: "m10", collector_number: "201" }),
    piada = carta(9, "Rampant, Growth", { set: "unk", set_type: "funny" });
  const todas = [en, nova, variante, foil, digital, pt, duas, vim, zumbi, outroZumbi, sangue, carne, seria, piada];
  const padroes = [nova, duas, vim, zumbi, outroZumbi, sangue, carne, seria, piada];
  return { todas, padroes, en, nova, variante, foil, digital, pt, duas, vim, sangue, carne, seria };
}
const jsonl = (cartas) =>
  zlib.gzipSync(cartas.map((c) => JSON.stringify(c)).join("\n") + "\n");

// Um Scryfall de mentira, só com os arquivos diários.
async function publicar(t, dados) {
  const estado = { versao: "v1", dados, pedidos: [], cortar: false };
  const server = http.createServer((req, res) => {
    estado.pedidos.push(req.url);
    const base = `http://127.0.0.1:${server.address().port}`;
    if (req.url === "/bulk-data")
      return res.end(
        JSON.stringify({
          data: ["all_cards", "oracle_cards"].map((type) => ({
            type,
            updated_at: estado.versao,
            jsonl_download_uri: `${base}/${type}`,
          })),
        }),
      );
    const corpo = jsonl(
      req.url === "/all_cards" ? estado.dados.todas : estado.dados.padroes,
    );
    res.end(
      estado.cortar && req.url === "/all_cards"
        ? corpo.subarray(0, corpo.length - 20)
        : corpo,
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  estado.fonte = `http://127.0.0.1:${server.address().port}`;
  return estado;
}
async function subir(t, dataDir, cartas) {
  const app = createApp({ root: temp(), dataDir, cards: cartas });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  t.after(() => app.close());
  const base = `http://127.0.0.1:${app.server.address().port}/api/cards/`;
  const post = (rota, corpo, headers = {}) =>
    fetch(base + rota, { method: "POST", headers, body: JSON.stringify(corpo) });
  return {
    app,
    post,
    colecao: async (...identifiers) =>
      (await post("collection", { identifiers })).json(),
    edicoes: async (corpo) => (await post("printings", corpo)).json(),
    nome: (query) => fetch(base + "named?" + new URLSearchParams(query)),
  };
}
// O banco já no lugar, sem processo filho.
async function pronto(t) {
  const dados = acervo(),
    scryfall = await publicar(t, dados),
    dir = temp();
  await carregar({ dir, fonte: scryfall.fonte, minimo: 1, livre: 0 });
  fs.renameSync(path.join(dir, "cartas-nova.db"), path.join(dir, "cards.db"));
  return { ...dados, scryfall, dir, ...(await subir(t, dir)) };
}
const ids = (resposta) => resposta.data.map((c) => c.id);

test("coleção responde por id, nome, face e coleção com número, já enxuta", needsDb, async (t) => {
  const s = await pronto(t);
  const r = await s.colecao(
    { id: s.foil.id },
    { name: "LIGHTNING bolt" },
    { name: "Delver of Secrets" },
    { name: "Delver of Secrets // Insectile Aberration" },
    { name: "Lim-Dul's Vault" },
    { set: "M10", collector_number: "146" },
    { set: "m10", collector_number: "146", lang: "pt" },
  );
  assert.deepEqual(ids(r), [
    s.foil.id,
    s.nova.id, // a edição do arquivo oracle_cards
    s.duas.id,
    s.duas.id,
    s.vim.id,
    s.en.id,
    s.pt.id,
  ]);
  assert.deepEqual(r.not_found, []);
  assert.deepEqual(r.data[0], core.slimScryfall(structuredClone(s.foil)));
  assert.equal(r.data[0].prices, undefined);
  assert.equal(r.data[0].image_uris.png, undefined);
});

test("o que o banco não conhece volta como não achado; o idioma que não existe, como inexistente", needsDb, async (t) => {
  const s = await pronto(t);
  const estranhos = [
    { id: uuid(9999) },
    { name: "Carta de Amanhã" },
    { name: "Zombie" }, // duas fichas diferentes com o mesmo nome
    { set: "zzz", collector_number: "1", lang: "pt" },
    { name: "Lightning Bolt", set: "m10" },
  ];
  const semRusso = { set: "m10", collector_number: "146", lang: "ru" };
  const r = await s.colecao(...estranhos, semRusso);
  assert.deepEqual(r.data, []);
  assert.deepEqual(r.not_found, estranhos);
  assert.deepEqual(r.inexistentes, [semRusso]);
});

test("a carta de verdade vence a de brincadeira, e a ficha vence a face de outra carta", needsDb, async (t) => {
  const s = await pronto(t);
  assert.deepEqual(ids(await s.colecao({ name: "Rampant Growth" }, { name: "Blood" })), [
    s.seria.id,
    s.sangue.id,
  ]);
});

test("edições vêm da mais nova para a mais velha, só impressas e no idioma pedido", needsDb, async (t) => {
  const s = await pronto(t);
  const pedido = { ids: [uuid(1), uuid(777)], idioma: "en" };
  const normais = await s.edicoes({ ...pedido, normais: true });
  assert.deepEqual(ids(normais), [s.variante.id, s.nova.id, s.en.id]);
  assert.deepEqual(normais.faltam, [uuid(777)]);
  assert.ok(ids(await s.edicoes({ ...pedido, normais: false })).includes(s.foil.id));
  assert.deepEqual(ids(await s.edicoes({ ...pedido, limite: 1 })), [s.variante.id]);
  assert.deepEqual(ids(await s.edicoes({ ids: [uuid(1)], idioma: "pt" })), [s.pt.id]);
  const nenhuma = await s.edicoes({ ids: [uuid(1)], idioma: "ja" });
  assert.deepEqual([nenhuma.data, nenhuma.faltam], [[], []]);
});

test("nome aproximado aceita acento, pontuação e o nome impresso; o exato só o inglês", needsDb, async (t) => {
  const s = await pronto(t);
  assert.equal((await (await s.nome({ fuzzy: "raio" })).json()).id, s.pt.id);
  assert.equal((await s.nome({ exact: "Raio" })).status, 404);
  assert.equal((await (await s.nome({ exact: "Blood" })).json()).id, s.sangue.id);
  assert.equal((await s.nome({ fuzzy: "Lightnng Bolt" })).status, 404);
  assert.equal((await s.nome({ fuzzy: "" })).status, 404);
  assert.equal(chaveDoNome("Æther Vial"), chaveDoNome("aether vial"));
});

test("a rota só atende as páginas daqui e recusa pedidos fora do formato", needsDb, async (t) => {
  const s = await pronto(t);
  const um = { identifiers: [{ name: "Blood" }] };
  for (const de of ["cross-site", "same-site", "none"])
    assert.equal((await s.post("collection", um, { "sec-fetch-site": de })).status, 403);
  assert.equal((await s.post("collection", um, { "sec-fetch-site": "same-origin" })).status, 200);
  assert.equal((await s.post("collection", { identifiers: Array(76).fill({}) })).status, 400);
  assert.equal((await s.post("collection", {})).status, 400);
  assert.equal((await s.post("printings", { ids: ["x"], idioma: "en" })).status, 400);
});

test("a primeira carga corre ao lado do site", needsDb, async (t) => {
  const dados = acervo(),
    scryfall = await publicar(t, dados),
    dir = temp();
  const s = await subir(t, dir, {
    update: true,
    source: scryfall.fonte,
    minimum: 1,
    primeira: 50,
  });
  assert.equal((await s.nome({ exact: "Blood" })).status, 503);
  for (let i = 0; i < 300 && !s.app.cards.ready(); i++)
    await new Promise((r) => setTimeout(r, 50));
  assert.equal((await s.nome({ exact: "Blood" })).status, 200);
  // Só o banco das cartas e o do site: nada da carga fica para trás.
  assert.deepEqual(
    fs.readdirSync(dir).filter((f) => !/^(proxy-mat|usage\.db)/.test(f)),
    ["cards.db"],
  );
});

test("o banco de ontem responde até o de hoje ficar pronto, e troca com o site no ar", needsDb, async (t) => {
  const s = await pronto(t);
  await s.app.close();
  const ontem = (Date.now() - 2 * 86400000) / 1000;
  fs.utimesSync(path.join(s.dir, "cards.db"), ontem, ontem);
  s.scryfall.versao = "v2";
  s.scryfall.dados = acervo();
  const app = await subir(t, s.dir, {
    update: true,
    source: s.scryfall.fonte,
    minimum: 1,
    primeira: 50,
  });
  const vistos = new Set();
  for (let i = 0; i < 300 && vistos.size < 2; i++) {
    const r = await app.nome({ exact: "Blood" });
    assert.equal(r.status, 200);
    vistos.add((await r.json()).id);
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.deepEqual([...vistos], [s.sangue.id, s.scryfall.dados.sangue.id]);
});

test("arquivo cortado, vazio ou repetido não vira banco novo", needsDb, async (t) => {
  const scryfall = await publicar(t, acervo()),
    dir = temp(),
    opcoes = { dir, fonte: scryfall.fonte, minimo: 1, livre: 0 };
  scryfall.cortar = true;
  await assert.rejects(carregar(opcoes));
  scryfall.cortar = false;
  await assert.rejects(carregar({ ...opcoes, minimo: 1000 }), /só 14 cartas/);
  await assert.rejects(carregar({ ...opcoes, livre: Infinity }), /disco cheio/);
  assert.equal((await carregar(opcoes)).cartas, 14);
  fs.renameSync(path.join(dir, "cartas-nova.db"), path.join(dir, "cards.db"));
  assert.deepEqual(await carregar(opcoes), { igual: true });
  // Um arquivo que encolheu de repente é suspeito.
  scryfall.versao = "v2";
  scryfall.dados = { ...scryfall.dados, todas: scryfall.dados.todas.slice(0, 7) };
  await assert.rejects(carregar(opcoes), /só 7 cartas/);
});

test("um banco estragado sai do caminho em vez de derrubar a rota", needsDb, async (t) => {
  const dir = temp();
  fs.writeFileSync(path.join(dir, "cards.db"), "isto não é um banco");
  const s = await subir(t, dir);
  assert.equal((await s.nome({ exact: "Blood" })).status, 503);
  const outro = await pronto(t);
  const { DatabaseSync } = require("node:sqlite");
  await outro.app.close();
  const db = new DatabaseSync(path.join(outro.dir, "cards.db"));
  db.exec("UPDATE blocos SET corpo = x'00'");
  db.close();
  const ruim = await subir(t, outro.dir);
  assert.equal((await ruim.nome({ exact: "Blood" })).status, 503);
  assert.equal(fs.existsSync(path.join(outro.dir, "cards.db")), false);
});

test("as cartas ficam fora do banco que vai para a cópia diária", needsDb, async (t) => {
  const s = await pronto(t);
  const tabelas = s.app.db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all()
    .map((l) => l.name);
  for (const nome of ["cartas", "blocos", "nomes"])
    assert.ok(!tabelas.includes(nome));
  const { guardar } = require("../server/backup.cjs");
  assert.doesNotMatch([...guardar(s.app.db)].join(""), /Lightning Bolt|blocos/);
});

/* ---------- the browser side ---------- */

function browser(fetcher, { now = 0 } = {}) {
  const source = require("./helpers/app-source.cjs");
  const clock = { now, slept: [] };
  const messages = [];
  const context = vm.createContext({
    ProxyCore: core,
    URL,
    navigator: { onLine: true },
    AbortSignal: { timeout: () => undefined },
    Date: { now: () => clock.now },
    performance: { now: () => clock.now },
    sleep: async (ms) => {
      clock.slept.push(ms);
      clock.now += ms;
    },
    $: () => ({
      classList: { contains: () => false },
      querySelector: () => null,
    }),
    t: (key, values) => `${key} ${values?.s}`,
    setStatus: (text) => messages.push(text),
    rememberLookup: (cache, key, value) => cache.set(key, value),
    fetch: (url, options) => fetcher(String(url), options, clock),
  });
  vm.runInContext(
    source.slice(
      source.indexOf("// Scryfall's published limits"),
      source.indexOf("// While several decks import, every status line names"),
    ),
    context,
  );
  return { context, clock, messages };
}
const reply = (data, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => data,
});
const API = "https://api.scryfall.com";
const collection = (identifiers) => ({
  method: "POST",
  body: JSON.stringify({ identifiers }),
});

test("cards our server knows never reach Scryfall; only the rest is asked there", async () => {
  const asked = [];
  const { context } = browser(async (url, options) => {
    asked.push(url);
    const { identifiers } = JSON.parse(options.body);
    if (url.startsWith("/api/cards/"))
      return reply({
        data: identifiers.filter((i) => i.name !== "New").map((i) => ({ name: i.name })),
        not_found: identifiers.filter((i) => i.name === "New"),
        inexistentes: [],
      });
    assert.deepEqual(identifiers, [{ name: "New" }]);
    return reply({ data: [{ name: "New" }], not_found: [] });
  });
  const known = await context.fetchRetry(API + "/cards/collection", collection([{ name: "A" }]));
  assert.equal((await known.json()).data.length, 1);
  assert.deepEqual(asked, ["/api/cards/collection"]);
  const mixed = await context.fetchRetry(
    API + "/cards/collection",
    collection([{ name: "A" }, { name: "New" }]),
  );
  assert.deepEqual(
    Array.from((await mixed.json()).data, (c) => c.name),
    ["A", "New"],
  );
});

test("an edition that does not exist in a language is a 404 without asking Scryfall", async () => {
  const { context } = browser(async (url, options) => {
    assert.equal(url, "/api/cards/collection");
    return reply({
      data: [],
      not_found: [],
      inexistentes: JSON.parse(options.body).identifiers,
    });
  });
  const resp = await context.fetchRetry(API + "/cards/m10/146/ru");
  assert.deepEqual([resp.ok, resp.status], [false, 404]);
});

test("with our server out, Scryfall answers and the route rests for a minute", async () => {
  let own = 0;
  const { context, clock } = browser(async (url) => {
    if (url.startsWith("/api/")) {
      own++;
      return reply({ error: "source_unavailable" }, 503);
    }
    return reply({ name: "Sol Ring" });
  });
  for (let i = 0; i < 3; i++) {
    const resp = await context.fetchRetry(API + "/cards/named?exact=Sol+Ring");
    assert.equal((await resp.json()).name, "Sol Ring");
  }
  assert.equal(own, 1);
  clock.now += 61000;
  await context.fetchRetry(API + "/cards/named?exact=Sol+Ring");
  assert.equal(own, 2);
});

test("requests to Scryfall stay under two per second on the routes with that limit", async () => {
  const starts = [];
  const { context } = browser(async (url, options, clock) => {
    starts.push(clock.now);
    return reply({ data: [] });
  });
  for (let i = 0; i < 6; i++)
    await context.fetchDirect(
      API + (i % 2 ? "/cards/named?exact=x" : "/cards/collection"),
      collection([]),
    );
  for (let i = 1; i < starts.length; i++)
    assert.ok(starts[i] - starts[i - 1] >= 500, starts.join());
});

test("a refusal stops every request for the 30 seconds Scryfall asks for", async () => {
  const starts = [];
  let refused = false;
  const { context, messages } = browser(async (url, options, clock) => {
    starts.push(clock.now);
    if (!refused) return ((refused = true), reply({}, 429));
    return reply({ name: "x" });
  });
  await context.fetchDirect(API + "/cards/named?exact=x");
  assert.equal(starts.length, 2);
  assert.ok(starts[1] - starts[0] >= 30000);
  assert.deepEqual(messages, ["status.scryfallWait 31"]);
});
