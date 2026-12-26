#!/usr/bin/env bash
# Os links, as contas e os decks delas vivem num SQLite dentro da VPS. Todo dia eles são
# copiados para um banco no Postgres do Skulled, que já vai para fora da máquina no backup
# dele. O que entra na cópia está em server/copia.cjs.
#   copia.sh guardar   leva do site para o Postgres
#   copia.sh voltar    devolve ao site o que faltar nele (não mexe no que já existe)
set -euo pipefail
site=${SITE_CONTEINER:-proxy-table-site-1}
postgres=${BANCO_CONTEINER:-skulled-banco-db-1}
banco=${BANCO_NOME:-proxy_table}
psql() { docker exec -i "$postgres" psql -U supabase_admin -v ON_ERROR_STOP=1 -qAt "$@"; }
copia() { docker exec -i "$site" node server/copia.cjs "$1"; }

case ${1:?guardar ou voltar} in
    guardar)
        [ "$(psql -d postgres -c "select 1 from pg_database where datname = '$banco'")" = 1 ] ||
            psql -d postgres -c "create database $banco" -c "revoke all on database $banco from public"
        copia guardar < /dev/null | psql -d "$banco" -f -
        ;;
    voltar)
        copia consulta < /dev/null | psql -v FETCH_COUNT=100 -d "$banco" -f - | copia voltar
        ;;
    *) echo "uso: copia.sh guardar|voltar"; exit 1 ;;
esac
