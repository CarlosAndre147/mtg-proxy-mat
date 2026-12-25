"use strict";
const path = require("node:path");
const { createApp } = require("./app.cjs");

const port = Number(process.env.PORT || 8080);
const { server, close } = createApp({
  root: process.env.PUBLIC_DIR || path.join(__dirname, "..", "public"),
  dataDir: process.env.DATA_DIR || "/dados",
});
server.listen(port, "0.0.0.0", () => console.log(`no ar na porta ${port}`));

let closing = false;
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    close().then(() => process.exit(0));
  });
