const fs = require("node:fs"),
  path = require("node:path");
const files = [
  "index.html",
  "style.css",
  "workspace.css",
  "workspace-ui.js",
  "workbench-ui.js",
  "custom-cards-ui.js",
  "precon-search-ui.js",
  "collection-picker.js",
  "workspace-i18n.js",
  "app.js",
  "i18n.js",
  "session-i18n.js",
  "core.js",
  "persistence.js",
  "session-ui.js",
  "vendor/jspdf.umd.min.js",
  "data/precons.pack.json",
];
for (const file of files) {
  const to = path.join("public", file);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(file, to);
}
console.log(`Built ${files.length} static assets in public/`);
