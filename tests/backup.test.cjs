const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { openDatabase } = require("../server/db.cjs");
const { save, restore, query } = require("../server/backup.cjs");

let sqlite = true;
try {
  require("node:sqlite");
} catch {
  sqlite = false;
}
test(
  "the daily copy carries every row, odd characters included, and gives it back",
  { skip: !sqlite && "node:sqlite is not available" },
  async () => {
    const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), "proxy-backup-"));
    const db = openDatabase(dir()),
      other = openDatabase(dir());
    db.exec(`INSERT INTO links VALUES ('l1', 'h', x'00ff5c', 5);
      INSERT INTO accounts VALUES ('c1', 'g1', 'Zé \\ "x"\t', 2, 9, 'ze@example.com'), ('c2', 'g2', 'Bia', 0, 9, NULL);
      INSERT INTO decks VALUES ('c1', 'd1', 1, 's', x'1f8b', x'1f', 'h1'), ('c1', 'd2', 7, '', NULL, NULL, '');
      INSERT INTO account_links VALUES ('v1', 'c1', '["d1"]', '{"a":"\\n"}')`);
    const sql = [...save(db)].join("");
    assert.ok(sql.includes('c1\tg1\tZé \\\\ "x"\\t\t2\t9\tze@example.com\n'));
    assert.ok(sql.includes("c2\tg2\tBia\t0\t9\t\\N\n"));
    // The copy made before the addresses gains the column, for saving and for reading back.
    for (const text of [sql, query]) {
      const column = text.indexOf("alter table if exists accounts add column if not exists email text;");
      assert.ok(column !== -1 && column < text.search(/copy new_accounts|'accounts'/));
    }
    assert.match(sql, /do update set name = excluded\.name[^;]*email = excluded\.email/);
    assert.ok(sql.includes("l1\th\t\\\\x00ff5c\t5\n"));
    assert.ok(sql.includes("c1\td2\t7\t\t\\N\t\\N\t\n"));
    assert.ok(sql.trimEnd().endsWith("commit;"));
    const rows = (from, table) => from.prepare(`SELECT * FROM ${table}`).all();
    const lines = [];
    for (const table of ["links", "accounts", "decks", "account_links"])
      for (const row of rows(db, table))
        lines.push(
          JSON.stringify([
            table,
            ...Object.values(row).map((v) =>
              v instanceof Uint8Array ? Buffer.from(v).toString("hex") : v,
            ),
          ]),
        );
    // Someone who came back before the copy did keeps the account, and the
    // numbers go on after the newest deck. Someone who left stays out.
    other.exec(`INSERT INTO accounts VALUES ('c1', 'g1', 'Zé', 1, 50, NULL);
      INSERT INTO deleted_accounts VALUES ('c9', 1)`);
    lines.push(JSON.stringify(["accounts", "c9", "g9", "Gone", 1, 1]));
    await restore(other, lines, 99);
    await restore(other, lines, 99);
    for (const table of ["links", "decks", "account_links"])
      assert.deepEqual(rows(other, table), rows(db, table));
    assert.deepEqual(
      rows(other, "accounts").map((c) => [c.id, c.rev, c.created_at, c.email]),
      [["c1", 7, 99, null], ["c2", 0, 99, null]],
    );
    db.close();
    other.close();
  },
);
