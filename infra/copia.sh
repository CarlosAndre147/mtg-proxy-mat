#!/usr/bin/env bash
# Os links curtos vivem num SQLite dentro da VPS. Todo dia eles são copiados para o banco
# proxy_table, no Postgres do Skulled, que já vai para fora da máquina no backup dele.
#   copia.sh guardar   leva os links do site para o Postgres
#   copia.sh voltar    devolve ao site os que faltarem nele (não mexe nos que já existem)
# As medidas de nitidez ficam de fora: o site mede de novo quando precisa.
set -euo pipefail
site=${SITE_CONTEINER:-proxy-table-site-1}
postgres=${BANCO_CONTEINER:-skulled-banco-db-1}
banco=${BANCO_NOME:-proxy_table}
psql() { docker exec -i "$postgres" psql -U supabase_admin -v ON_ERROR_STOP=1 -qAt "$@"; }

case ${1:?guardar ou voltar} in
    guardar)
        [ "$(psql -d postgres -c "select 1 from pg_database where datname = '$banco'")" = 1 ] ||
            psql -d postgres -c "create database $banco" -c "revoke all on database $banco from public"
        # Se a leitura parar no meio, o commit não chega e nada muda. Um site vazio não apaga
        # a cópia: ela só perde o que ninguém abre há mais tempo do que o próprio site guarda.
        docker exec "$site" node -e '
            const { DatabaseSync } = require("node:sqlite");
            const db = new DatabaseSync("/dados/proxy-table.db", { readOnly: true });
            const out = (s) => require("node:fs").writeSync(1, s);
            out(`set client_min_messages = warning;
                begin;
                create table if not exists links (id text primary key, hash text not null, corpo bytea not null, aberto bigint not null);
                create temp table novos (like links) on commit drop;
                copy novos from stdin;\n`);
            for (const l of db.prepare("SELECT id, hash, corpo, aberto FROM links").iterate())
                out(`${l.id}\t${l.hash}\t\\\\x${Buffer.from(l.corpo).toString("hex")}\t${l.aberto}\n`);
            out(`\\.
                insert into links select * from novos
                    on conflict (id) do update set aberto = excluded.aberto where links.aberto < excluded.aberto;
                delete from links where aberto < (extract(epoch from now()) - 200 * 86400) * 1000;
                select count(*) || $$ links guardados, $$ || (select count(*) from novos) || $$ no site$$ from links;
                commit;\n`);
        ' | psql -d "$banco" -f -
        ;;
    voltar)
        psql -d "$banco" -c "copy (select id, hash, encode(corpo, 'hex'), aberto from links) to stdout" |
            docker exec -i "$site" node -e '
                const { DatabaseSync } = require("node:sqlite");
                const db = new DatabaseSync("/dados/proxy-table.db", { timeout: 5000 });
                const por = db.prepare("INSERT OR IGNORE INTO links (id, hash, corpo, aberto) VALUES (?, ?, ?, ?)");
                let n = 0;
                (async () => {
                    for await (const linha of require("node:readline").createInterface({ input: process.stdin })) {
                        const [id, hash, corpo, aberto] = linha.split("\t");
                        n += Number(por.run(id, hash, Buffer.from(corpo, "hex"), Number(aberto)).changes);
                    }
                    console.log(`${n} links devolvidos`);
                })();
            '
        ;;
    *) echo "uso: copia.sh guardar|voltar"; exit 1 ;;
esac
