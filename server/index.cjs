"use strict";
const path = require("node:path");
const { createApp } = require("./app.cjs");

const port = Number(process.env.PORT || 8080);
const root = process.env.PUBLIC_DIR || path.join(__dirname, "..", "public");
const { server, close, db } = createApp({
  root,
  dataDir: process.env.DATA_DIR || "/dados",
  mudou: { de: process.env.SITE_ANTIGO, para: process.env.SITE_ORIGEM },
  // As cartas vêm de um banco que se refaz todo dia (cartas.cjs). CARTAS=0 desliga a carga.
  cartas: { atualizar: process.env.CARTAS !== "0" },
  // Sem as chaves do Google o site funciona igual e o botão de entrar não aparece.
  conta: {
    origem: process.env.SITE_ORIGEM,
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  },
});
server.listen(port, "0.0.0.0", () => console.log(`no ar na porta ${port}`));
// Só no ar de verdade (compose.yml). Espera a troca de versão terminar.
if (process.env.AVISAR_BUSCADORES === "1")
  setTimeout(
    () => require("./indexnow.cjs").avisar({ root, db }),
    5 * 60000,
  ).unref();

let closing = false;
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    close().then(() => process.exit(0));
  });
