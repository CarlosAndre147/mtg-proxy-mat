"use strict";
const path = require("node:path");
const { createApp } = require("./app.cjs");

const port = Number(process.env.PORT || 8080);
const root = process.env.PUBLIC_DIR || path.join(__dirname, "..", "public");
const { server, close, db } = createApp({
  root,
  dataDir: process.env.DATA_DIR || "/data",
  // Comma-separated hosts that redirect here.
  moved: {
    from: (process.env.SITE_OLD_HOSTS || "").split(",").filter(Boolean),
    to: process.env.SITE_ORIGIN,
  },
  // Card data comes from a database rebuilt every day (cards.cjs). CARDS=0 skips the load.
  cards: { update: process.env.CARDS !== "0" },
  // Community decks: the likeliest searches are made ready in advance. DECKS=0 skips it.
  browse: { warm: process.env.DECKS !== "0" },
  // The site opens without a connection. OFFLINE=0 takes that off everybody's browser.
  offline: process.env.OFFLINE !== "0",
  // Without the Google keys the site works the same and offers no sign-in.
  account: {
    origin: process.env.SITE_ORIGIN,
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    // The id of the account that opens /stats. Without it nobody does.
    owner: process.env.OWNER_ACCOUNT,
  },
});
server.listen(port, "0.0.0.0", () => console.log(`listening on port ${port}`));
// Only in production (compose.yml), once the previous version is gone.
if (process.env.NOTIFY_SEARCH_ENGINES === "1")
  setTimeout(
    () => require("./indexnow.cjs").notifySearchEngines({ root, db }),
    5 * 60000,
  ).unref();

let closing = false;
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    close().then(() => process.exit(0));
  });
