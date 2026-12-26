/* A cópia diária, chamada por infra/backup.sh dentro do contêiner.
     node server/backup.cjs guardar   escreve o SQL que leva tudo para o Postgres
     node server/backup.cjs voltar    lê as linhas da cópia e põe no site o que falta
   Sessões e medidas ficam de fora: quem usa entra de novo, e o site mede de novo.
   Das estatísticas vão as contagens; o caminho de quem aceitou fica só no site. */
"use strict";
const fs = require("node:fs"),
  path = require("node:path");
const { abrirUso, mesDaCauda } = require("./usage.cjs");

const TABELAS = {
  links: ["id", "hash", "corpo", "aberto"],
  contas: ["id", "google", "nome", "rev", "criada"],
  decks: ["conta", "id", "rev", "sig", "corpo", "portatil", "hist"],
  links_conta: ["id", "conta", "chave", "ajustes"],
};
// Num arquivo à parte (server/usage.cjs). Só crescem: vale sempre o número maior.
const USO = {
  contagens: ["dia", "nome", "chave", "n", "soma"],
  cartas: ["mes", "carta", "colecao", "decks", "copias", "comandante"],
};
const CHAVES_USO = 3;
const CRIAR_USO = `set client_min_messages = warning;
create table if not exists uso_contagens (dia text not null, nome text not null, chave text not null, n bigint not null, soma double precision not null, primary key (nome, dia, chave));
create table if not exists uso_cartas (mes text not null, carta text not null, colecao text not null, decks bigint not null, copias bigint not null, comandante bigint not null, primary key (mes, carta, colecao));
`;
const EXCLUIDAS = ["id", "quando"];
const BLOBS = ["corpo", "portatil"];

const campo = (value) =>
  value === null
    ? "\\N"
    : value instanceof Uint8Array
      ? "\\\\x" + Buffer.from(value).toString("hex")
      : String(value).replace(
          /[\\\t\n\r]/g,
          (c) => ({ "\\": "\\\\", "\t": "\\t", "\n": "\\n", "\r": "\\r" })[c],
        );

// Se a leitura parar no meio, o commit não chega e nada muda na cópia.
function* guardar(db) {
  yield `set client_min_messages = warning;
begin;
create table if not exists links (id text primary key, hash text not null, corpo bytea not null, aberto bigint not null);
create table if not exists contas (id text primary key, google text not null unique, nome text not null, rev bigint not null, criada bigint not null);
create table if not exists decks (conta text not null, id text not null, rev bigint not null, sig text not null, corpo bytea, portatil bytea, hist text not null default '', primary key (conta, id));
alter table decks add column if not exists hist text not null default '';
create table if not exists links_conta (id text primary key, conta text not null, chave text not null, ajustes text not null);
create temp table novos_excluidas (id text, quando bigint) on commit drop;
`;
  // Tudo de um instante só, mesmo com gente gravando.
  db.exec("BEGIN");
  try {
    for (const [tabela, colunas] of Object.entries({
      ...TABELAS,
      excluidas: EXCLUIDAS,
    })) {
      if (TABELAS[tabela])
        yield `create temp table novos_${tabela} (like ${tabela}) on commit drop;\n`;
      yield `copy novos_${tabela} (${colunas.join(", ")}) from stdin;\n`;
      const linhas = db
        .prepare(`SELECT ${colunas.join(", ")} FROM ${tabela}`)
        .iterate();
      for (const linha of linhas)
        yield colunas.map((c) => campo(linha[c])).join("\t") + "\n";
      yield "\\.\n";
    }
  } finally {
    db.exec("COMMIT");
  }
  // O que falta no site só sai da cópia quando a pessoa excluiu a conta. Volume
  // perdido, mesmo com gente entrando de novo antes do "voltar", não apaga nada.
  yield `insert into links select * from novos_links
  on conflict (id) do update set aberto = excluded.aberto where links.aberto < excluded.aberto;
delete from links where aberto < (extract(epoch from now()) - 200 * 86400) * 1000;
create temp table sair on commit drop as
  select c.id from contas c join novos_excluidas e on e.id = c.id where c.criada <= e.quando;
delete from links_conta where conta in (select id from sair);
delete from decks where conta in (select id from sair);
delete from contas where id in (select id from sair);
insert into contas select * from novos_contas
  on conflict (id) do update set nome = excluded.nome, rev = excluded.rev, criada = excluded.criada
  where (contas.nome, contas.rev, contas.criada) is distinct from (excluded.nome, excluded.rev, excluded.criada);
insert into decks select * from novos_decks
  on conflict (conta, id) do update set rev = excluded.rev, sig = excluded.sig, corpo = excluded.corpo, portatil = excluded.portatil, hist = excluded.hist
  where (decks.rev, decks.sig) is distinct from (excluded.rev, excluded.sig);
insert into links_conta select * from novos_links_conta
  on conflict (id) do update set ajustes = excluded.ajustes where links_conta.ajustes <> excluded.ajustes;
select (select count(*) from links) || ' links, ' || (select count(*) from contas) || ' contas e '
  || (select count(corpo) from decks) || ' decks guardados';
commit;
`;
}

// Num commit próprio, depois das contas: estatística com defeito não segura a cópia delas.
function* guardarUso(db) {
  yield CRIAR_USO + "begin;\n";
  db.exec("BEGIN");
  try {
    for (const [tabela, colunas] of Object.entries(USO)) {
      yield `create temp table novos_${tabela} (like uso_${tabela}) on commit drop;
copy novos_${tabela} (${colunas.join(", ")}) from stdin;\n`;
      for (const linha of db.prepare(`SELECT ${colunas.join(", ")} FROM ${tabela}`).iterate())
        yield colunas.map((c) => campo(linha[c])).join("\t") + "\n";
      yield "\\.\n";
    }
  } finally {
    db.exec("COMMIT");
  }
  // Só escreve a linha que mudou, para a cópia da cópia não inchar.
  for (const [tabela, colunas] of Object.entries(USO)) {
    const soma = colunas.slice(CHAVES_USO);
    yield `insert into uso_${tabela} as antes select * from novos_${tabela}
  on conflict (${colunas.slice(0, CHAVES_USO).join(", ")}) do update set ${soma.map((c) => `${c} = greatest(antes.${c}, excluded.${c})`).join(", ")}
  where ${soma.map((c) => `antes.${c} < excluded.${c}`).join(" or ")};\n`;
  }
  yield `delete from uso_cartas where decks = 1 and mes < '${mesDaCauda(Date.now())}';
select (select count(*) from uso_contagens) || ' contagens e ' || (select count(*) from uso_cartas) || ' cartas nas estatísticas';
commit;
`;
}

// Cada linha é [tabela, colunas…], com o corpo em hexadecimal. O que já existe no
// site não é tocado: ele pode ter mudado depois da cópia.
async function voltar(db, linhas, now = Date.now(), uso = null) {
  const saiu = db.prepare("SELECT 1 FROM excluidas WHERE id = ?");
  const total = {};
  const por = Object.fromEntries(
    Object.entries(TABELAS).map(([tabela, colunas]) => [
      tabela,
      db.prepare(
        `INSERT OR IGNORE INTO ${tabela} (${colunas.join(", ")}) VALUES (${colunas.map(() => "?").join(", ")})`,
      ),
    ]),
  );
  const porUso = Object.fromEntries(
    Object.entries(uso ? USO : {}).map(([tabela, colunas]) => [
      "uso_" + tabela,
      uso.prepare(
        `INSERT INTO ${tabela} (${colunas.join(", ")}) VALUES (${colunas.map(() => "?").join(", ")})
         ON CONFLICT DO UPDATE SET ${colunas
           .slice(CHAVES_USO)
           .map((c) => `${c} = MAX(${c}, excluded.${c})`)
           .join(", ")}`,
      ),
    ]),
  );
  // São muitas linhas pequenas: um commit só no fim.
  uso?.exec("BEGIN");
  for await (const linha of linhas) {
    if (!linha) continue;
    const [tabela, ...valores] = JSON.parse(linha);
    if (tabela.startsWith("uso_")) {
      if (porUso[tabela])
        total[tabela] = (total[tabela] || 0) + Number(porUso[tabela].run(...valores).changes);
      continue;
    }
    const colunas = TABELAS[tabela];
    const conta = valores[colunas.indexOf(tabela === "contas" ? "id" : "conta")];
    if (conta && saiu.get(conta)) continue;
    colunas.forEach((nome, i) => {
      if (BLOBS.includes(nome) && valores[i] !== null)
        valores[i] = Buffer.from(valores[i], "hex");
    });
    total[tabela] =
      (total[tabela] || 0) + Number(por[tabela].run(...valores).changes);
  }
  uso?.exec("COMMIT");
  // Os números continuam depois do maior deck que voltou, e a era nova faz cada
  // aparelho comparar tudo de novo.
  if (total.contas || total.decks)
    db.prepare(
      `UPDATE contas SET criada = ?, rev = MAX(rev,
         (SELECT COALESCE(MAX(rev), 0) FROM decks WHERE conta = contas.id))`,
    ).run(now);
  return total;
}
const consulta = CRIAR_USO + Object.entries(TABELAS)
  .map(
    ([tabela, colunas]) =>
      `select json_build_array('${tabela}', ${colunas.map((c) =>
      BLOBS.includes(c)
        ? `encode(${c}, 'hex')`
        : // Uma cópia de antes do histórico ainda não tem a coluna.
          c === "hist"
          ? "coalesce(to_jsonb(decks) ->> 'hist', '')"
          : c).join(", ")}) from ${tabela};`,
  )
  .concat(
    Object.entries(USO).map(
      ([tabela, colunas]) =>
        `select json_build_array('uso_${tabela}', ${colunas.join(", ")}) from uso_${tabela};`,
    ),
  )
  .join("\n");

module.exports = { guardar, guardarUso, voltar, consulta };

if (require.main === module)
  (async () => {
    const acao = process.argv[2];
    if (acao === "consulta") return console.log(consulta);
    const { DatabaseSync } = require("node:sqlite");
    const dir = process.env.DATA_DIR || "/dados";
    const db = new DatabaseSync(path.join(dir, "proxy-table.db"), {
      readOnly: acao === "guardar",
      timeout: 10000,
    });
    const uso = fs.existsSync(path.join(dir, "uso.db"))
      ? abrirUso(dir, { readOnly: acao === "guardar" })
      : null;
    if (acao === "guardar") {
      for (const trecho of guardar(db)) fs.writeFileSync(1, trecho);
      if (uso) for (const trecho of guardarUso(uso)) fs.writeFileSync(1, trecho);
    } else if (acao === "voltar") {
      const total = await voltar(
        db,
        require("node:readline").createInterface({ input: process.stdin }),
        Date.now(),
        uso,
      );
      console.log("devolvidos:", JSON.stringify(total));
    } else throw Error("guardar, voltar ou consulta");
  })().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
