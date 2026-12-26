// Development server: the source tree, uncached, with the production API. Without
// sharp installed, sharpness answers null. The database lives in .data/.
const path = require("node:path");
const { createApp } = require("../server/app.cjs");
const root = path.resolve(__dirname, "..");
const port = Number(process.env.DEV_PORT || 4173);
createApp({ root, dataDir: path.join(root, ".data"), dev: true }).server.listen(
  port,
  "127.0.0.1",
  () => console.log(`Local: http://127.0.0.1:${port}`),
);
