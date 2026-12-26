/* As perguntas da futura página de números, prontas e ainda sem rota pública.
   Tudo sai das contagens; nada aqui lê `eventos`.
     const C = createConsultas(uso.db, { precons });
     C.preconsMaisImpressos({ dias: 30, limite: 20 })
   `precons` é o .precons.json do build: nome, endereço, cores e temas de cada um. */
"use strict";
const { TIPOS, VITAIS } = require("./usage.cjs");

const DIA = 86400000;
const texto = (ms) => new Date(ms).toISOString().slice(0, 10);

function createConsultas(db, { precons = {}, now = Date.now } = {}) {
  const desde = (dias) => texto(now() - (dias - 1) * DIA);
  const mesDesde = (dias) => desde(dias).slice(0, 7);
  const q = {
    top: db.prepare(`SELECT chave, SUM(n) AS n, SUM(soma) AS soma FROM contagens
      WHERE nome = ? AND dia >= ? GROUP BY chave HAVING SUM(n) >= ? ORDER BY 2 DESC, 1 LIMIT ?`),
    serie: db.prepare(`SELECT dia, SUM(n) AS n FROM contagens
      WHERE nome = ? AND dia >= ? AND (? IS NULL OR chave = ?) GROUP BY dia ORDER BY dia`),
    cartas: db.prepare(`SELECT carta, SUM(decks) AS decks, SUM(copias) AS copias FROM cartas
      WHERE mes >= ? GROUP BY carta HAVING SUM(decks) >= ? ORDER BY 2 DESC, 3 DESC, 1 LIMIT ?`),
    comandantes: db.prepare(`SELECT carta, SUM(comandante) AS decks FROM cartas
      WHERE mes >= ? GROUP BY carta HAVING SUM(comandante) >= ? ORDER BY 2 DESC, 1 LIMIT ?`),
    colecoes: db.prepare(`SELECT colecao, SUM(copias) AS copias, COUNT(DISTINCT carta) AS cartas FROM cartas
      WHERE mes >= ? AND colecao <> '' GROUP BY colecao HAVING SUM(decks) >= ? ORDER BY 2 DESC, 1 LIMIT ?`),
    edicoesDaCarta: db.prepare(`SELECT colecao, SUM(copias) AS copias, SUM(decks) AS decks FROM cartas
      WHERE carta = ? AND mes >= ? GROUP BY colecao HAVING SUM(decks) >= ? ORDER BY 2 DESC, 1`),
  };

  // O que mais aconteceu de uma coisa: contar("pdf.papel") dá quantos A4 e quantos A3.
  const contar = (nome, { dias = 30, limite = 100, minimo = 1 } = {}) =>
    q.top.all(nome, desde(dias), minimo, limite).map((l) => ({ chave: l.chave, n: l.n, soma: l.soma }));
  // Dia a dia, para um gráfico. Sem a chave, soma todas.
  const serie = (nome, { chave = null, dias = 30 } = {}) =>
    q.serie.all(nome, desde(dias), chave, chave).map((l) => ({ dia: l.dia, n: l.n }));
  const total = (nome, opcoes) => contar(nome, { ...opcoes, limite: -1 }).reduce((n, l) => n + l.n, 0);
  const media = (nome, opcoes) => {
    const linhas = contar(nome, { ...opcoes, limite: -1 }),
      n = linhas.reduce((a, l) => a + l.n, 0);
    return n ? linhas.reduce((a, l) => a + l.soma, 0) / n : null;
  };

  const comPrecon = (linhas) =>
    linhas.map(({ chave, n }) => ({ precon: chave, n, ...precons[chave] }));
  const preconsMaisImpressos = (o) => comPrecon(contar("imprimir.precon", { limite: 20, ...o }));
  const preconsMaisImportados = (o) => comPrecon(contar("importar.precon", { limite: 20, ...o }));
  const preconsMaisVistos = (o = {}) =>
    contar("pagina.vista", { ...o, limite: -1 })
      .filter((l) => /^\/precons\/(?!theme\/)/.test(l.chave))
      .slice(0, o.limite || 20);
  // Os temas só existem para precons de Commander, que o site descreve.
  function temas(o = {}) {
    const soma = new Map();
    for (const { chave, n } of contar("imprimir.precon", { ...o, limite: -1 }))
      for (const tema of precons[chave]?.temas || []) soma.set(tema, (soma.get(tema) || 0) + n);
    return [...soma]
      .map(([tema, n]) => ({ tema, n }))
      .sort((a, b) => b.n - a.n || a.tema.localeCompare(b.tema))
      .slice(0, o.limite || 20);
  }

  /* Cartas são guardadas por mês: `dias` vai até o começo do mês em que cai. Uma carta
     que só um ou dois decks têm não aparece, para nenhuma lista ficar reconhecível. */
  const deCartas = (consulta) => ({ dias = 30, limite = 50, minimo = 3 } = {}) =>
    consulta.all(mesDesde(dias), minimo, limite).map((l) => ({ ...l }));
  const cartasMaisImpressas = deCartas(q.cartas);
  const comandantesMaisImpressos = deCartas(q.comandantes);
  const colecoesMaisImpressas = deCartas(q.colecoes);
  const edicoesDaCarta = (carta, { dias = 365, minimo = 3 } = {}) =>
    q.edicoesDaCarta.all(carta, mesDesde(dias), minimo).map((l) => ({ ...l }));

  // Quanto de cada cor: um deck branco e azul conta nas duas.
  function cores(o) {
    const soma = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
    for (const { chave, n } of contar("imprimir.cores", { ...o, limite: -1 }))
      for (const cor of chave) soma[cor] += n;
    return soma;
  }
  const tipos = (o) => {
    const por = Object.fromEntries(contar("imprimir.tipo", o).map((l) => [l.chave, l.soma]));
    return TIPOS.map((tipo) => ({ tipo, cartas: por[tipo] || 0 }));
  };

  // De cada cem importações de um lugar, quantas não deram certo e por quê.
  function importacoes(o) {
    const origens = {};
    const de = (nome) => (origens[nome] ||= { certo: 0, falhou: 0, motivos: {} });
    for (const { chave, n } of contar("importar.origem", { ...o, limite: -1 })) de(chave).certo = n;
    for (const { chave, n } of contar("importar.falha", { ...o, limite: -1 })) {
      const [origem, motivo] = chave.split(":");
      de(origem).falhou += n;
      de(origem).motivos[motivo] = n;
    }
    return origens;
  }
  // 75 de cada 100 aberturas ficaram abaixo do valor dado (o corte que o Google usa).
  function velocidade(medida, { dias = 30, onde = "", aparelho = "" } = {}) {
    const limites = [...VITAIS[medida].map(String), "+"],
      por = Object.fromEntries(limites.map((l) => [l, 0]));
    for (const { chave, n } of contar(`vital.${medida}`, { dias, limite: -1 })) {
      const [o, a, f] = chave.split(":");
      if ((!onde || o === onde) && (!aparelho || a === aparelho)) por[f] += n;
    }
    const n = Object.values(por).reduce((a, b) => a + b, 0);
    let visto = 0;
    const p75 = n && limites.find((l) => (visto += por[l]) >= n * 0.75);
    return { n, p75: !n ? null : p75 === "+" ? Infinity : Number(p75) };
  }

  return {
    contar, serie, total, media,
    preconsMaisImpressos, preconsMaisImportados, preconsMaisVistos, temas,
    cartasMaisImpressas, comandantesMaisImpressos, colecoesMaisImpressas, edicoesDaCarta,
    cores, tipos, importacoes, velocidade,
  };
}

module.exports = { createConsultas };
