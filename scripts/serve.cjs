// Desenvolvimento: a árvore crua, sem cache, com a mesma API da produção. Sem o
// sharp instalado a nitidez responde null; o banco fica em .dados/ (fora do git).
const path = require("node:path");
const { createApp } = require("../server/app.cjs");
const root = path.resolve(__dirname, "..");
const port = Number(process.env.PROXY_TABLE_PORT || 4173);
createApp({ root, dataDir: path.join(root, ".dados"), dev: true }).server.listen(
  port,
  "127.0.0.1",
  () => console.log(`Local: http://127.0.0.1:${port}`),
);
