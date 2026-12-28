"use strict";

/* The site as it is published, for the tests that only read it: the folder of the copy
 * that scripts/run-tests.cjs makes for the whole run. A test started on its own, with
 * `node --test`, makes one and removes it when it ends. */

const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");

function builtSite() {
  if (process.env.BUILT_SITE) return process.env.BUILT_SITE;
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "proxy-mat-tests-"));
  process.on("exit", () => fs.rmSync(out, { recursive: true, force: true }));
  require("../scripts/build.cjs").build({ root: path.resolve(__dirname, ".."), out });
  return out;
}

module.exports = { builtSite };
