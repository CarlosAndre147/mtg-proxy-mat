# How it works inside

Proxy Mat is a static site with a small API behind it. The browser does the heavy work: it reads the deck, picks the images, lays out the sheets and writes the PDF. The server delivers the files, answers questions about cards and keeps the optional accounts.

## Folders

| Folder | What is in it |
| --- | --- |
| `src/core` | Rules with no page: deck parsing, printing choices, history, saving, undo |
| `src/app` | The table: loading a deck, translating cards, drawing the grid, picking an edition |
| `src/print` | Images, scan comparison, the PDF and its ruler |
| `src/ui` | Panels and dialogs around the table |
| `src/account`, `src/usage` | Sign-in and sync, statistics and the privacy choice |
| `src/i18n` | English and Portuguese texts, and one file per other language in `locales/` |
| `server` | The API, on `node:http` and `node:sqlite` |
| `site` | The generator of the pages that are not the table: guide, precons, about, privacy |
| `data` | The precon catalog, written by `scripts/update-precons.mjs` |
| `infra` | What runs on the server besides the image |

`index.html` lists the scripts in the order they load. They are classic scripts that share one scope, and `scripts/build.cjs` joins and minifies them, puts the hash of the content in each name, writes a `.gz` beside every text file and generates the pages. Nothing in `src` is renamed by the build, because the image worker is made from the source of a few functions.

## API

| Route | What it does |
| --- | --- |
| `GET /api/health` | `{"ok":true}` |
| `GET /api/deck?url=` | Reads a deck from Archidekt, MTGTop8 or CubeCobra. Only the identifier in the address is used, so the server never fetches an address somebody typed |
| `POST /api/cards/collection`, `POST /api/cards/printings`, `GET /api/cards/named` | Card data, from our copy of Scryfall |
| `POST /api/sharpness` | Measures how sharp Scryfall scans are and remembers it |
| `POST /api/links`, `GET /api/links/<id>` | Short links to shared decks |
| `POST /api/usage`, `DELETE /api/usage` | Usage statistics, and the request to erase them |
| `/api/account/…` | Sign-in, decks of the account and links that follow a deck |
| `/api/account/stats` | The numbers of the site, for its owner only ([Usage statistics](usage-statistics.md#the-page)) |

Every route has a per-IP limit, and the log records neither decks nor addresses. Moxfield refuses requests from servers and that is respected: the site asks for the exported list instead.

## Cards

Scryfall allows two requests per second on its collection, name and search routes, and blocks whoever goes over for 30 seconds. For volume it asks people to use its daily files, so once a day `server/cards-loader.cjs` downloads `all_cards` and `oracle_cards` (about 230 MB), builds a new SQLite file beside the current one, and `server/cards.cjs` swaps them with the site running.

The browser asks these routes first. Only what they do not know, such as a card announced today or a misspelled name, goes to Scryfall at the pace it allows. Images always come from Scryfall.

The load runs in its own process with little memory and low priority. When it fails, yesterday's database stays and it tries again in 10 minutes, then 20, up to every 6 hours. With no database at all, as in the first start, the browser talks to Scryfall directly. The file takes about 265 MB, twice that during the swap, and the load does not start with less than 1 GB free. `CARDS=0` turns it off, which is also the default of `npm start`.

## Scan quality

Scryfall has several scans of the same card, and some are blurry. `server/sharpness.cjs` explains the measure and its threshold, and `scripts/calibrate-sharpness.mjs` repeats the check on real cards. An edition only gives way to another with the same artwork, frame, language and printed text, and the card remembers the original.

## Accounts

Signing in is optional. Without it, decks stay in the browser. With it, the decks of the library are copied to the account and appear on every device; `src/account/account-sync.js` has the rules. A deck changed in two places at once becomes two decks, and an edit beats a deletion.

From Google the server keeps the account identifier and the first name. It needs `SITE_ORIGIN`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and `<SITE_ORIGIN>/api/account/callback` as an authorized redirect address. Without them the sign-in button does not appear.

## Statistics

What is counted, for how long and why is in [usage-statistics.md](usage-statistics.md).

## Publishing

Each push to `main` runs the tests, builds the image and stores it in GHCR. The server looks for a new image every 2 minutes and swaps it; if the new one does not come up healthy, the previous one returns. `update-precons.yml` refreshes the precon catalog every Monday.

The container has 256 MB of memory, a read-only file system and no published port, because requests arrive through a Cloudflare tunnel. The files in `infra/` live in `/opt/proxy-mat` and are copied by hand when they change. Every day `infra/backup.sh` copies links, accounts, decks and the totals of the statistics to a Postgres whose backups leave the machine, and `backup.sh restore` brings them back.

| Variable | Use |
| --- | --- |
| `SITE_ORIGIN` | Public address of the site |
| `SITE_OLD_HOSTS` | Hosts that redirect to it, separated by commas |
| `DATA_DIR` | Folder of the databases, `/data` in the image |
| `NOTIFY_SEARCH_ENGINES` | `1` tells IndexNow about pages that changed |
| `CARDS` | `0` turns off the daily card database |
