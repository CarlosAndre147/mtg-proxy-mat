/* A cópia diária, chamada por infra/copia.sh dentro do contêiner.
     node server/copia.cjs guardar   escreve o SQL que leva tudo para o Postgres
     node server/copia.cjs voltar    lê as linhas da cópia e põe no site o que falta
   Sessões e medidas ficam de fora: quem usa entra de novo, e o site mede de novo. */
"use strict";
const fs = require("node:fs"),
  path = require("node:path");

const TABELAS = {
  links: ["id", "hash", "corpo", "aberto"],
  contas: ["id", "google", "nome", "rev", "criada"],
  decks: ["conta", "id", "rev", "sig", "corpo"],
  links_conta: ["id", "conta", "chave", "ajustes"],
};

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
create table if not exists decks (conta text not null, id text not null, rev bigint not null, sig text not null, corpo bytea, primary key (conta, id));
create table if not exists links_conta (id text primary key, conta text not null, chave text not null, ajustes text not null);
`;
  // Tudo de um instante só, mesmo com gente gravando.
  db.exec("BEGIN");
  try {
    for (const [tabela, colunas] of Object.entries(TABELAS)) {
      yield `create temp table novos_${tabela} (like ${tabela}) on commit drop;\ncopy novos_${tabela} (${colunas.join(", ")}) from stdin;\n`;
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
  // Um site vazio não apaga a cópia. Conta excluída no site sai dela também.
  yield `insert into links select * from novos_links
  on conflict (id) do update set aberto = excluded.aberto where links.aberto < excluded.aberto;
delete from links where aberto < (extract(epoch from now()) - 200 * 86400) * 1000;
delete from contas where exists (select 1 from novos_contas) and id not in (select id from novos_contas);
insert into contas select * from novos_contas
  on conflict (id) do update set nome = excluded.nome, rev = excluded.rev, criada = excluded.criada
  where (contas.nome, contas.rev, contas.criada) is distinct from (excluded.nome, excluded.rev, excluded.criada);
delete from decks where conta not in (select id from contas)
  or (conta in (select id from novos_contas) and (conta, id) not in (select conta, id from novos_decks));
insert into decks select * from novos_decks
  on conflict (conta, id) do update set rev = excluded.rev, sig = excluded.sig, corpo = excluded.corpo
  where (decks.rev, decks.sig) is distinct from (excluded.rev, excluded.sig);
delete from links_conta where conta not in (select id from contas);
insert into links_conta select * from novos_links_conta
  on conflict (id) do update set ajustes = excluded.ajustes where links_conta.ajustes <> excluded.ajustes;
select (select count(*) from links) || ' links, ' || (select count(*) from contas) || ' contas e '
  || (select count(corpo) from decks) || ' decks guardados';
commit;
`;
}

// Cada linha é [tabela, colunas…], com o corpo em hexadecimal. O que já existe no
// site não é tocado: ele pode ter mudado depois da cópia.
async function voltar(db, linhas) {
  const total = {};
  const por = Object.fromEntries(
    Object.entries(TABELAS).map(([tabela, colunas]) => [
      tabela,
      db.prepare(
        `INSERT OR IGNORE INTO ${tabela} (${colunas.join(", ")}) VALUES (${colunas.map(() => "?").join(", ")})`,
      ),
    ]),
  );
  for await (const linha of linhas) {
    if (!linha) continue;
    const [tabela, ...valores] = JSON.parse(linha);
    const corpo = TABELAS[tabela].indexOf("corpo");
    if (corpo >= 0 && valores[corpo] !== null)
      valores[corpo] = Buffer.from(valores[corpo], "hex");
    total[tabela] =
      (total[tabela] || 0) + Number(por[tabela].run(...valores).changes);
  }
  return total;
}
const consulta = Object.entries(TABELAS)
  .map(
    ([tabela, colunas]) =>
      `select json_build_array('${tabela}', ${colunas.map((c) => (c === "corpo" ? "encode(corpo, 'hex')" : c)).join(", ")}) from ${tabela};`,
  )
  .join("\n");

module.exports = { guardar, voltar, consulta };

if (require.main === module)
  (async () => {
    const acao = process.argv[2];
    if (acao === "consulta") return console.log(consulta);
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(
      path.join(process.env.DATA_DIR || "/dados", "proxy-table.db"),
      { readOnly: acao === "guardar", timeout: 10000 },
    );
    if (acao === "guardar") {
      for (const trecho of guardar(db)) fs.writeFileSync(1, trecho);
    } else if (acao === "voltar") {
      const total = await voltar(
        db,
        require("node:readline").createInterface({ input: process.stdin }),
      );
      console.log("devolvidos:", JSON.stringify(total));
    } else throw Error("guardar, voltar ou consulta");
  })().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
