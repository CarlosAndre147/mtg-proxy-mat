const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { openDatabase } = require("../server/db.cjs");
const { guardar, voltar } = require("../server/copia.cjs");

let sqlite = true;
try {
  require("node:sqlite");
} catch {
  sqlite = false;
}
test(
  "the daily copy carries every row, odd characters included, and gives it back",
  { skip: !sqlite && "node:sqlite indisponível" },
  async () => {
    const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), "proxy-copia-"));
    const db = openDatabase(dir()),
      other = openDatabase(dir());
    db.exec(`INSERT INTO links VALUES ('l1', 'h', x'00ff5c', 5);
      INSERT INTO contas VALUES ('c1', 'g1', 'Zé \\ "x"\t', 2, 9);
      INSERT INTO decks VALUES ('c1', 'd1', 1, 's', x'1f8b'), ('c1', 'd2', 2, '', NULL);
      INSERT INTO links_conta VALUES ('v1', 'c1', '["d1"]', '{"a":"\\n"}')`);
    const sql = [...guardar(db)].join("");
    assert.ok(sql.includes('c1\tg1\tZé \\\\ "x"\\t\t2\t9\n'));
    assert.ok(sql.includes("l1\th\t\\\\x00ff5c\t5\n"));
    assert.ok(sql.includes("c1\td2\t2\t\t\\N\n"));
    assert.ok(sql.trimEnd().endsWith("commit;"));
    const rows = (from, table) => from.prepare(`SELECT * FROM ${table}`).all();
    const lines = [];
    for (const table of ["links", "contas", "decks", "links_conta"])
      for (const row of rows(db, table))
        lines.push(
          JSON.stringify([
            table,
            ...Object.values(row).map((v) =>
              v instanceof Uint8Array ? Buffer.from(v).toString("hex") : v,
            ),
          ]),
        );
    await voltar(other, lines);
    await voltar(other, lines);
    for (const table of ["links", "contas", "decks", "links_conta"])
      assert.deepEqual(rows(other, table), rows(db, table));
    db.close();
    other.close();
  },
);
