# Usage statistics

The site counts how it is used, so that its owner knows what to improve and so that the page of numbers can show the most printed precons, commanders and cards. The collection is our own, with no Google Analytics or any other third party. This page says what goes in, what was left out and which sources the split rests on.

The code is in `src/usage/privacy.js` (the choice and the notice), `src/usage/usage.js` (the sending), `src/usage/usage-app.js` (what the app counts), `src/usage/usage-play.js` (what the games count), `server/usage.cjs` (the closed list, the database and the cleanup), `server/usage-queries.cjs` (the ready-made questions) and `server/stats.cjs` with `site/stats.js` (the page).

## Who goes where

| Situation | What the browser keeps | What the browser sends | What the server keeps |
|---|---|---|---|
| Has not answered the notice | nothing | what the person did, with no identifier | totals only |
| Declined | the word "no" | nothing | the arrival at the page, as a total. What was tied to the number is erased |
| Accepted | a random 128-bit number, replaced every 180 days, and the visit's, which ends after 30 idle minutes | what they did, the environment and the speed, with the number | totals, and the steps of the visit for 90 days |
| Sec-GPC or Do Not Track | nothing | nothing | nothing |
| Signed in as the owner of the site | the same as anyone, and the cookie `__Host-uncounted` | the same as anyone | nothing |
| The owner signed out, in a browser with that cookie | the same as anyone | the same as anyone | nothing |

The notice does not show up by itself on the table, or for anyone using GPC or Do Not Track. The choice can be changed under Cookies, in the footer of the pages or in the three-dot menu.

The cookie `__Host-uncounted` holds only a `1`. The server sets it when the owner uses the site signed in, never for anyone else, and each visit makes it last another 400 days. It opens nothing. A browser where the owner has never signed in counts like any other.

The cards of a PDF, and the ones a game worked on, go in requests of their own, which the server refuses if they carry an identifier. The outline of a deck (colors, types, average cost) never sits beside the number either, even after a yes.

## What is collected

The totals are kept forever in the `counts` table, one row per day, name and key. The name in code style is what you pass to `count()` and `series()`.

### On arrival, counted by the server

It only uses what already comes with the page request. Each item adds up on its own, so the country cannot be crossed with the browser. Robots, reloads, prefetch and navigation inside the site do not count.

| Data | What question it answers |
|---|---|
| `arrival.page` | Where do people come in? |
| `arrival.source`, the domain only | Which sites bring people? |
| `arrival.country`, from the Cloudflare header | Which countries are they from? |
| `arrival.language`, without the region | Which translation is missing? |
| `arrival.browser`, `arrival.os`, `arrival.device`, the family only | Where does the site need testing? |

### From what the person does

| Data | What question it answers |
|---|---|
| `page.view`, `page.language` | Which precons and pages are viewed most, and in which language? |
| `import.source` and `import.failure`, with the reason | Where do decks come from, and which source is broken? |
| `import.precon`, `import.size` | Which precons are of interest, and how big are the decks? |
| `search.empty` | How many searches for a precon or a community deck find nothing? The text is not kept |
| `pdf.total` (downloaded, preview, changed cards only) | How many PDFs does the site make? |
| `pdf.paper`, `pdf.size`, `pdf.lines`, `pdf.tokens`, `pdf.lands`, `pdf.dfc` | Which options deserve to be the default? |
| `pdf.sheets`, `pdf.decks`, `pdf.cards`, `pdf.sharper` | How much is printed at a time, and how many cards get a better image? |
| `pdf.took`, `pdf.since`, `pdf.stopped` | How long does the person wait, how long until the first PDF, and at which step do they give up? |
| `pdf.country`, `pdf.device`, `pdf.hour` (UTC) | Are the people who print different from the ones who only visit? |
| `print.precon` | Which precons are printed most? The theme comes from here, together with the catalog |
| `print.source`, `print.size`, `print.colors`, `print.cost`, `print.type`, `print.commander` | What are the printed decks like? |
| `tool` | Who uses edition swap, history, sharing, the art editor, the account and the rest? Each counts once per open page |
| `table.by`, `table.sort` | How do people group and sort the cards of the table, when they change it? |
| `error`, only the JavaScript type | Did some version break? |
| `notice` | How many people accepted? |

### From the games

The game announces what happens in it, and `usage-play.js` adds it up. A game tells when it begins, at some of its turns and when it ends. The rest is told when it is left or the page goes to the background.

| Data | What question it answers |
|---|---|
| `game.way`, `game.start`, `game.back` | How many games begin in each way of playing, how many are started over, and how many are taken up again later? |
| `game.level`, `game.foes`, `game.ghost`, `game.format` | Which levels, opponents and formats are played? |
| `game.deck`, `game.source`, `game.precon` | Do people play the deck they print, and which precons are played? |
| `game.help` | Does anybody turn off what the table does by itself? |
| `game.turn` (the way of playing and turns 1, 2, 3, 5, 7, 10, 15, 20 and 30), `game.turns`, `game.minutes` | How far do games go? More than two minutes without a move are not counted as playing |
| `game.end`, `game.level_end`, with the turn | Is a level too easy or too hard? A game played alone has no end |
| `game.work` | Of what the cards ask for, how much does the table do alone, after a choice or a yes, how much is skipped, left to the person, or undone right after? |
| `game.undos`, `game.tool` | How often is something undone, and which tools of the game are used? Each tool counts once per game |
| `game.country`, `game.device`, `game.hour` (UTC) | Are the people who play different from the ones who print? |

The `plays` table has the cards behind `game.work`, by month: in how many games each one was done by the table, skipped, left to the person or undone right after, and how many times. A card that many people undo may be read wrong, and one that is often left to the person is worth teaching to the table. The name is always the one in Scryfall's catalog, never one that the person gave to the card, and tokens stay out.

### Cards

The `cards` table adds up, by month and not by day, in how many decks and with how many copies each card came out, in which set and whether it was the commander. Each deck counts once while the page is open. A name only gets in if it is in Scryfall's catalog, which the server downloads every week. Single cards, tokens and a PDF with only what changed do not count.

After 12 months, a card that only one deck printed in that month is removed. This happens earlier if the file goes past 70% of its maximum size. The `plays` table follows the same rule, with games. The queries only show a card with three decks or games or more, because in a quiet month the raw table can still bring a list to mind. That is why the page, and any other to come, goes through `server/usage-queries.cjs`.

### Only from those who accepted

| Data | Retention | What question it answers |
|---|---|---|
| The steps of the visit, with the time and a random number (`events`) | 90 days | In what order do people use the site? |
| `visit.width` in ranges, `visit.theme`, `visit.touch` | total kept forever | Which screens matter? |
| `campaign.source`, `campaign.medium`, `campaign.name` (utm) | total kept forever | Did a promotion work? |
| `vital.lcp`, `vital.inp`, `vital.cls` | total kept forever | Is the site fast on people's devices? |
| `visitor`, `visitor.return`, `visitor.active` | total kept forever | How many people come back, and after how many days? |
| `visit.step`, `visit.reached`, `visit.pages`, `visit.minutes` | total kept forever | How many visits reach the PDF or a game? |

The totals of the last two rows are made when the day closes, before the steps are erased. They only cover those who accepted and must not be presented as the total number of visitors.

## What we decided not to collect

| Data | Reason |
|---|---|
| IP and full User-Agent | They identify. The IP only stays in memory, for the request limit |
| Email, name and account id | The statistics do not need to know who someone is. The account has them, and nothing ties one to the other |
| The moves of a game | Only what they add up to is sent |
| Typed text, pasted list, deck title and deck address | They can tell who the person is or which deck it is |
| A link between cards and the number of those who accepted | Somebody's taste is not a statistic |
| Unique visitors among those who did not accept | Plausible and Umami do this with a code derived from the IP and the User-Agent. Under the EDPB guidelines this can still depend on consent, and here the number is not worth the risk |
| How many people declined | After a no, nothing is sent |
| City, region and browser version | They leave groups too small and change no decision |
| Theme of a private deck | It would have to be guessed from the cards |
| Screen recording, clicks and scrolling | A lot of data about the person for little answer |

## The database

The statistics live in `usage.db`, in the data directory, apart from the accounts. If it fills up or breaks, the site carries on without counting and the decks do not notice. The ceiling is 256 MB.

Maintenance runs by itself every hour. It closes the days that have passed, erases steps older than 90 days and trims the long tail of cards.

In a simulation of one year with 200 visits and 40 PDFs of 75 cards a day, the file reached 33 MB, 22 of which were cards. With 2,000 visits a day for 60 days, it reached 59 MB. The simulation draws cards and editions more spread out than real ones, so less is expected.

Against junk, every event has its name and values on a closed list, and one extra field drops the event. A request takes 64 KB at most. There is a limit per address every 10 minutes and another for the whole site per day. Domains and campaigns, which have no list, stop at 200 different values per day.

The daily backup takes `counts`, `cards` and `plays` to Postgres (`usage_counts`, `usage_cards` and `usage_plays`) and only writes the rows that changed. The steps of those who accepted do not go, so that the 90-day limit and the request to erase actually hold.

## The ready-made questions

```js
const { createQueries } = require("./server/usage-queries.cjs");
const Q = createQueries(usage.db, { precons }); // .precons.json from the build
Q.topPrintedPrecons({ days: 30, limit: 20 });
Q.topCommanders({ days: 90 });
Q.imports({ days: 7 });
```

There are also `topPlayedPrecons`, `topPlays`, `topImportedPrecons`, `topViewedPrecons`, `themes`, `topCards`, `topSets`, `cardPrints`, `colors`, `types`, `speed` and the general `count`, `series`, `sum`, `average`, `daily`, `latest` and `everything`. All of them take either `days` or `from` and `to`.

## The page

`/stats` draws all of this for the owner of the site. To anyone else the address does not exist: the server answers the site's 404 page, signed in or not. The way in is to sign in on the site and open the link in the account menu. The numbers come from routes that only answer to the same account:

| Route | What it answers |
|---|---|
| `/api/account/stats?from=&to=` | Every number of the period, and the days of the period before it |
| `/api/account/stats/card?name=&from=&to=` | In which editions a card was printed |
| `/api/account/stats.csv?from=&to=` | The counts, one line per day, name and key, separated by semicolons |
| `/api/account/stats/accounts` | Every account in order of arrival, with email, first name, time and number of decks |
| `/api/account/stats/accounts.csv` | The same list for a spreadsheet, on the clock of Brazil |

The account is the one whose id is in `OWNER_ACCOUNT`, on the server. The id is the `id` that `/api/account` answers to whoever is signed in. Without the variable the page opens for nobody. Any other account gets a 404, and nobody signed in gets a 401.

The owner's account is left out of the numbers of accounts and of the list. Links made without an account cannot be told apart, so the owner's are in that total. An account shows a dash in place of the email until its next sign-in if it is older than the address being kept, or if Google does not say the address is verified.

A period is only compared with the one before it when the counting had already begun by then. Days are UTC days, and the hours of the PDFs show on the clock of whoever reads. Cards are kept by month, so a period shows the whole months it touches.

## Sources

Read on December 26, 2026. This is the reading of whoever wrote the code, not legal advice.

- [LGPD, Law 13.709](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm), Brazil's data protection law. Article 12 leaves anonymized data out, articles 7 and 10 deal with legitimate interest, and article 8 requires that withdrawing be easy.
- [ANPD cookie guide](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf). Audience measurement can rest on legitimate interest when it is aggregated and builds no profile. The notice needs a visible way to decline, without highlighting only the accept.
- CNIL, [audience measurement](https://www.cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies-solutions-pour-les-outils-de-mesure-daudience), [guidelines](https://www.cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies/lignes-directrices-modificatives-et-recommandation) and [sheet 16](https://www.cnil.fr/en/sheet-ndeg16-use-analytics-your-websites-and-applications). The exemption asks for anonymous statistics, for the site's own use only, with no campaigns, with only the referring domain and with objection respected. That is where the browser's complete silence after a no comes from, and utm only after a yes.
- [EDPB Guidelines 2/2023](https://www.edpb.europa.eu/system/files/2024-10/edpb_guidelines_202302_technical_scope_art_53_eprivacydirective_v2_en_0.pdf). A script that sends data read from the device is already access, even without a cookie. So before a yes the browser does not read width, theme or speed, and the country and browser family come from the headers. Under that strict reading, even sending actions with no identifier can be disputed in Europe.
- [Plausible](https://plausible.io/data-policy), [Umami](https://umami.is/docs/faq) with its [session code](https://raw.githubusercontent.com/umami-software/umami/master/src/lib/crypto.ts), and GoatCounter on [sessions](https://www.goatcounter.com/help/sessions) and [GDPR](https://www.goatcounter.com/help/gdpr). All three count visits without cookies. GoatCounter keeps only totals that cannot be crossed, and the arrival count here follows that idea.
- [Global Privacy Control](https://w3c.github.io/gpc/), [Cloudflare](https://developers.cloudflare.com/fundamentals/reference/http-headers/) headers and [its cookies](https://developers.cloudflare.com/fundamentals/reference/policies-compliances/cloudflare-cookies/), [sendBeacon](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/sendBeacon) and [Web Vitals](https://web.dev/articles/vitals).
- [EDHREC](https://edhrec.com/), [MTGTop8](https://www.mtgtop8.com/topcards) and [Archidekt](https://archidekt.com/) publish the most used commanders and cards by period, themes, colors and archetypes. The ready-made queries follow that line.

The ICO and the British law refused automated reading and were not read.
