/* The daily backup, run by infra/backup.sh inside the container.
     node server/backup.cjs save      writes the SQL that takes everything to Postgres
     node server/backup.cjs query     writes the SQL that reads it back
     node server/backup.cjs restore   reads those rows and adds what the site is missing
   Sessions and sharpness measures stay out: people sign in again and the site measures
   again. Of the statistics only the totals go, never the steps of a visit. */
"use strict";
const fs = require("node:fs"),
  path = require("node:path");
const { openUsage, tailMonth } = require("./usage.cjs");

const TABLES = {
  links: ["id", "hash", "body", "opened_at"],
  accounts: ["id", "google", "name", "rev", "created_at", "email"],
  decks: ["account", "id", "rev", "sig", "body", "portable", "hist"],
  account_links: ["id", "account", "key", "settings"],
};
const DELETED = ["id", "deleted_at"];
const BLOBS = ["body", "portable"];
// The statistics live in their own file (server/usage.cjs). Totals only grow, so the
// larger number is always the right one. The first three columns are the key.
const USAGE = {
  counts: ["day", "name", "key", "n", "total"],
  cards: ["month", "card", "set_code", "decks", "copies", "commander"],
  plays: ["month", "card", "what", "games", "times"],
};
const USAGE_KEYS = 3;
const CREATE_USAGE = `set client_min_messages = warning;
create table if not exists usage_counts (day text not null, name text not null, key text not null, n bigint not null, total double precision not null, primary key (name, day, key));
create table if not exists usage_cards (month text not null, card text not null, set_code text not null, decks bigint not null, copies bigint not null, commander bigint not null, primary key (month, card, set_code));
create table if not exists usage_plays (month text not null, card text not null, what text not null, games bigint not null, times bigint not null, primary key (month, card, what));
`;

// Copies made before the addresses were kept.
const ADD_EMAIL = "alter table if exists accounts add column if not exists email text;\n";

// One value as COPY reads it.
const copyField = (value) =>
  value === null
    ? "\\N"
    : value instanceof Uint8Array
      ? "\\\\x" + Buffer.from(value).toString("hex")
      : String(value).replace(
          /[\\\t\n\r]/g,
          (c) => ({ "\\": "\\\\", "\t": "\\t", "\n": "\\n", "\r": "\\r" })[c],
        );

function* copyRows(db, table, columns) {
  yield `copy new_${table} (${columns.join(", ")}) from stdin;\n`;
  const rows = db.prepare(`SELECT ${columns.join(", ")} FROM ${table}`).iterate();
  for (const row of rows)
    yield columns.map((c) => copyField(row[c])).join("\t") + "\n";
  yield "\\.\n";
}

// If reading stops halfway the commit never arrives, and the backup stays as it was.
function* save(db) {
  yield `set client_min_messages = warning;
begin;
create table if not exists links (id text primary key, hash text not null, body bytea not null, opened_at bigint not null);
create table if not exists accounts (id text primary key, google text not null unique, name text not null, rev bigint not null, created_at bigint not null);
${ADD_EMAIL}create table if not exists decks (account text not null, id text not null, rev bigint not null, sig text not null, body bytea, portable bytea, hist text not null default '', primary key (account, id));
create table if not exists account_links (id text primary key, account text not null, key text not null, settings text not null);
create temp table new_deleted_accounts (id text, deleted_at bigint) on commit drop;
`;
  // Everything from a single instant, even with people writing.
  db.exec("BEGIN");
  try {
    for (const [table, columns] of Object.entries(TABLES)) {
      yield `create temp table new_${table} (like ${table}) on commit drop;\n`;
      yield* copyRows(db, table, columns);
    }
    yield* copyRows(db, "deleted_accounts", DELETED);
  } finally {
    db.exec("COMMIT");
  }
  // What the site no longer has leaves the backup only when the person deleted the
  // account. A lost volume deletes nothing, even if people sign in before the restore.
  yield `insert into links select * from new_links
  on conflict (id) do update set opened_at = excluded.opened_at where links.opened_at < excluded.opened_at;
delete from links where opened_at < (extract(epoch from now()) - 200 * 86400) * 1000;
create temp table leaving on commit drop as
  select a.id from accounts a join new_deleted_accounts d on d.id = a.id where a.created_at <= d.deleted_at;
delete from account_links where account in (select id from leaving);
delete from decks where account in (select id from leaving);
delete from accounts where id in (select id from leaving);
insert into accounts select * from new_accounts
  on conflict (id) do update set name = excluded.name, rev = excluded.rev, created_at = excluded.created_at, email = excluded.email
  where (accounts.name, accounts.rev, accounts.created_at, accounts.email) is distinct from (excluded.name, excluded.rev, excluded.created_at, excluded.email);
insert into decks select * from new_decks
  on conflict (account, id) do update set rev = excluded.rev, sig = excluded.sig, body = excluded.body, portable = excluded.portable, hist = excluded.hist
  where (decks.rev, decks.sig) is distinct from (excluded.rev, excluded.sig);
insert into account_links select * from new_account_links
  on conflict (id) do update set settings = excluded.settings where account_links.settings <> excluded.settings;
select (select count(*) from links) || ' links, ' || (select count(*) from accounts) || ' accounts and '
  || (select count(body) from decks) || ' decks saved';
commit;
`;
}

// In a commit of its own, after the accounts: broken statistics do not hold them back.
function* saveUsage(db) {
  yield CREATE_USAGE + "begin;\n";
  db.exec("BEGIN");
  try {
    for (const [table, columns] of Object.entries(USAGE)) {
      yield `create temp table new_${table} (like usage_${table}) on commit drop;\n`;
      yield* copyRows(db, table, columns);
    }
  } finally {
    db.exec("COMMIT");
  }
  // Only rows that changed are written, so the backup of the backup stays small.
  for (const [table, columns] of Object.entries(USAGE)) {
    const totals = columns.slice(USAGE_KEYS);
    yield `insert into usage_${table} as old select * from new_${table}
  on conflict (${columns.slice(0, USAGE_KEYS).join(", ")}) do update set ${totals.map((c) => `${c} = greatest(old.${c}, excluded.${c})`).join(", ")}
  where ${totals.map((c) => `old.${c} < excluded.${c}`).join(" or ")};\n`;
  }
  yield `delete from usage_cards where decks = 1 and month < '${tailMonth(Date.now())}';
delete from usage_plays where games <= 1 and month < '${tailMonth(Date.now())}';
select (select count(*) from usage_counts) || ' counts and ' || (select count(*) from usage_cards) || ' cards in the statistics';
commit;
`;
}

const insertInto = (db, table, columns, rest = "") =>
  db.prepare(
    `INSERT ${rest ? "" : "OR IGNORE "}INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")}) ${rest}`,
  );
const mapTables = (tables, prepare) =>
  Object.fromEntries(
    Object.entries(tables).map(([table, columns]) => [table, prepare(table, columns)]),
  );

// Each line is [table, ...columns], with bodies in hexadecimal. What the site already has
// is not touched: it may have changed after the backup.
async function restore(db, lines, now = Date.now(), usage = null) {
  const deleted = db.prepare("SELECT 1 FROM deleted_accounts WHERE id = ?");
  const insert = mapTables(TABLES, (table, columns) => insertInto(db, table, columns));
  const insertUsage = mapTables(usage ? USAGE : {}, (table, columns) => {
    const larger = columns
      .slice(USAGE_KEYS)
      .map((c) => `${c} = MAX(${c}, excluded.${c})`);
    return insertInto(
      usage,
      table,
      columns,
      `ON CONFLICT DO UPDATE SET ${larger.join(", ")}`,
    );
  });
  const added = {};
  const count = (table, { changes }) =>
    (added[table] = (added[table] || 0) + Number(changes));
  // Many small rows: a single commit at the end.
  usage?.exec("BEGIN");
  for await (const line of lines) {
    if (!line) continue;
    const [table, ...values] = JSON.parse(line);
    if (table.startsWith("usage_")) {
      const statement = insertUsage[table.slice("usage_".length)];
      if (statement) count(table, statement.run(...values));
      continue;
    }
    const columns = TABLES[table];
    const account = values[columns.indexOf(table === "accounts" ? "id" : "account")];
    if (account && deleted.get(account)) continue;
    columns.forEach((name, i) => {
      if (BLOBS.includes(name) && values[i] !== null)
        values[i] = Buffer.from(values[i], "hex");
    });
    count(table, insert[table].run(...values));
  }
  usage?.exec("COMMIT");
  // Numbers go on after the newest deck that came back, and the new creation time makes
  // every device compare everything again.
  if (added.accounts || added.decks)
    db.prepare(
      `UPDATE accounts SET created_at = ?, rev = MAX(rev,
         (SELECT COALESCE(MAX(rev), 0) FROM decks WHERE account = accounts.id))`,
    ).run(now);
  return added;
}

const selectRows = (table, columns) =>
  `select json_build_array('${table}', ${columns
    .map((c) => (BLOBS.includes(c) ? `encode(${c}, 'hex')` : c))
    .join(", ")}) from ${table};`;
const query =
  CREATE_USAGE +
  ADD_EMAIL +
  [
    ...Object.entries(TABLES),
    ...Object.entries(USAGE).map(([table, columns]) => ["usage_" + table, columns]),
  ]
    .map(([table, columns]) => selectRows(table, columns))
    .join("\n");

async function main(action) {
  if (action === "query") return console.log(query);
  if (!["save", "restore"].includes(action))
    throw Error("usage: backup.cjs save|query|restore");
  const { DatabaseSync } = require("node:sqlite");
  const dir = process.env.DATA_DIR || "/data";
  const readOnly = action === "save";
  const db = new DatabaseSync(path.join(dir, "proxy-mat.db"), {
    readOnly,
    timeout: 10000,
  });
  const usage = fs.existsSync(path.join(dir, "usage.db"))
    ? openUsage(dir, { readOnly })
    : null;
  if (action === "save") {
    for (const chunk of save(db)) fs.writeFileSync(1, chunk);
    if (usage) for (const chunk of saveUsage(usage)) fs.writeFileSync(1, chunk);
    return;
  }
  const lines = require("node:readline").createInterface({ input: process.stdin });
  const added = await restore(db, lines, Date.now(), usage);
  console.log("restored:", JSON.stringify(added));
}

module.exports = { save, saveUsage, restore, query };

if (require.main === module)
  main(process.argv[2]).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
