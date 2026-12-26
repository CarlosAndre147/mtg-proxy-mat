#!/usr/bin/env bash
# Links, accounts and their decks live in SQLite inside the server. Every day they are
# copied to a Postgres on the same machine whose backups already go elsewhere.
# server/backup.cjs decides what is copied.
#   backup.sh save      from the site to Postgres
#   backup.sh restore   gives the site back what it is missing; nothing is overwritten
set -euo pipefail
site=${SITE_CONTAINER:-proxy-mat-site-1}
postgres=${POSTGRES_CONTAINER:-skulled-banco-db-1}
user=${POSTGRES_ADMIN:-supabase_admin}
database=${BACKUP_DATABASE:-proxy_mat}
psql() { docker exec -i "$postgres" psql -U "$user" -v ON_ERROR_STOP=1 -qAt "$@"; }
backup() { docker exec -i "$site" node server/backup.cjs "$1"; }

case ${1:?save or restore} in
    save)
        [ "$(psql -d postgres -c "select 1 from pg_database where datname = '$database'")" = 1 ] ||
            psql -d postgres -c "create database $database" -c "revoke all on database $database from public"
        backup save < /dev/null | psql -d "$database" -f -
        ;;
    restore)
        backup query < /dev/null | psql -v FETCH_COUNT=100 -d "$database" -f - | backup restore
        ;;
    *) echo "usage: backup.sh save|restore"; exit 1 ;;
esac
