// The scripts of src/app as one text, in the order the page loads them, for tests
// that run a few of their functions outside a browser.
const fs = require("node:fs"),
  path = require("node:path");
const root = path.join(__dirname, "..", "..");
const page = fs.readFileSync(path.join(root, "index.html"), "utf8");

module.exports = [...page.matchAll(/<script src="(src\/app\/[\w-]+\.js)"/g)]
  .map(([, file]) => fs.readFileSync(path.join(root, file), "utf8"))
  .join("\n");
