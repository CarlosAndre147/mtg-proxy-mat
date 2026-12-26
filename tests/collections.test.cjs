const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  C = require("../src/core/core.js");
test("confirmed precon sets and sets actually used rank ahead of unused available editions", () => {
  const ds = [
    {
      selected: true,
      cards: [
        {
          qty: 4,
          printIndex: 0,
          prints: [
            { set: "used", set_name: "Zed" },
            { set: "aaa", set_name: "Alpha" },
            { set: "pre", set_name: "Precon" },
          ],
        },
      ],
    },
  ];
  const r = C.collectionChoices(ds, ["pre"]);
  assert.deepEqual(
    r.map((s) => s.code),
    ["pre", "used", "aaa"],
  );
  assert.equal(r[1].used, 4);
  assert.equal(r[0].precon, true);
  assert.equal(r[2].used, 0);
  assert.equal(r[2].available, 4);
});
