# How it works inside

Proxy Mat is a static site with a small API behind it. The browser does the heavy work: it reads the deck, picks the images, lays out the sheets and writes the PDF. The server delivers the files, answers questions about cards and keeps the optional accounts.

## Folders

| Folder | What is in it |
| --- | --- |
| `src/core` | Rules with no page: deck parsing, printing choices, history, saving, undo, where things are on a card |
| `src/app` | The table: loading a deck, drawing the grid, picking an edition, painting translated and custom cards |
| `src/print` | Images, scan comparison, the PDF and its ruler |
| `src/ui` | Panels and dialogs around the table |
| `src/play`, `src/modes` | Playing a deck, and what sits on the other side of the table |
| `src/worker` | What goes on with a deck or a PDF away from the table |
| `src/offline` | The service worker, and what keeps the site and the pictures for when there is no connection |
| `src/account`, `src/usage` | Sign-in, sync and the choice between two versions of a deck, statistics and the privacy choice |
| `src/i18n` | English and Portuguese texts, and one file per other language in `locales/` |
| `server` | The API, on `node:http` and `node:sqlite` |
| `site` | The generator of the pages that are not the table: guide, custom cards, A4 or A3, precons, about, privacy |
| `data` | The precon catalog, written by `scripts/update-precons.mjs`, and the cards of the horde, written by `scripts/update-horde.mjs` |
| `infra` | What runs on the server besides the image |

`index.html` lists the scripts in the order they load. They are classic scripts that share one scope, and `scripts/build.cjs` joins and minifies them, puts the hash of the content in each name, writes a `.gz` beside every text file and generates the pages. Nothing in `src` is renamed by the build, because the image worker is made from the source of a few functions.

## API

| Route | What it does |
| --- | --- |
| `GET /api/health` | `{"ok":true}` |
| `GET /api/deck?url=` | Reads a deck from Archidekt, MTGTop8 or CubeCobra. Only the identifier in the address is used, so the server never fetches an address somebody typed |
| `GET /api/decks`, `GET /api/decks/<id>` | Community decks of Archidekt: a search by the filters of `server/deck-filters.cjs`, and one deck. The answer is 202 with the seconds left while the request waits for its turn |
| `POST /api/cards/collection`, `POST /api/cards/printings`, `GET /api/cards/named`, `GET /api/cards/search` | Card data, from our copy of Scryfall |
| `POST /api/sharpness` | Measures how sharp Scryfall scans are and remembers it |
| `POST /api/links`, `GET /api/links/<id>` | Short links to shared decks |
| `POST /api/usage`, `DELETE /api/usage` | Usage statistics, and the request to erase them |
| `/api/account/…` | Sign-in, decks of the account and links that follow a deck |
| `/api/account/stats…` | The numbers of the site and the list of accounts, for its owner only ([Usage statistics](usage-statistics.md#the-page)) |

Every route has a per-IP limit, and the log records neither decks nor addresses. Moxfield refuses requests from servers and that is respected: the site asks for the exported list instead.

## Community decks

The page `/decks` searches the public decks of Archidekt. The server asks them eight times a minute at most, for everything: searches, decks and links pasted in the import field all go through the one line of `server/archidekt.cjs`. Whoever is waiting at a screen goes first, then the next pages, then renewals, then the warming up. A 429 stops the whole line for as long as they ask. The requests carry no address or header of the visitor.

`server/browse.cjs` keeps the answers in `archidekt.db`: the most viewed decks of a search for 12 hours and the latest, which are the usual order, for one; and a deck until a search shows that its author changed it, or for a week when no search shows it any more. What is past that is shown at once and renewed behind. Equal searches are one request and one entry, and the entry is named by a hash, so the file does not say what was typed. Precons, private, unlisted and empty decks never leave the server. While nobody needs the line, one request every 30 seconds gets things ready: at any hour the first screen in both orders and its most viewed decks, and between 5 and 10 UTC the usual searches. `DECKS=0` turns this off.

`/api/decks/<id>/similar` finds decks like one (`server/deck-kin.cjs`). Archidekt says how popular each card is and what it does, and the roles a deck has more of than cards in general do are its plan. The three cards that serve the plan best, without being in every deck, are searched for, together with the commander. Decks found by more than one search come first, then tags, colors, bracket and, for the decks we already have, the whole lists. That is up to five requests for a deck, behind what somebody asked for, and good for a week.

The page itself is `site/decks.cjs` (its body), `site/decks.js` and `site/decks.css`. `src/core/archidekt-deck.js` reads a deck into the sections of the table, for the page and for the import alike.

## Cards

Scryfall allows two requests per second on its collection, name and search routes, and blocks whoever goes over for 30 seconds. For volume it asks people to use its daily files, so once a day `server/cards-loader.cjs` downloads `all_cards` and `oracle_cards` (about 230 MB), builds a new SQLite file beside the current one, and `server/cards.cjs` swaps them with the site running.

The browser asks these routes first. Only what they do not know, such as a card announced today or a misspelled name, goes to Scryfall at the pace it allows. Images always come from Scryfall.

The list under the name field works the same way (`src/app/card-search.js`). The names come from Scryfall's autocomplete and are shown at once; one request to our copy then brings the cost, the type and the picture of all of them. Tokens, and names in the language of the cards, take a single search that already has everything. Only the last thing typed is asked: a search given up while it waits for its turn is never sent.

The load runs in its own process with little memory and low priority. When it fails, yesterday's database stays and it tries again in 10 minutes, then 20, up to every 6 hours. With no database at all, as in the first start, the browser talks to Scryfall directly. The file takes about 265 MB, twice that during the swap, and the load does not start with less than 1 GB free. `CARDS=0` turns it off, which is also the default of `npm start`.

## Decks and PDFs on their way

A deck that is loading and a PDF that is being made go on when the person changes pages, closes the tab or loses the connection. Each one is written down in the browser before it starts (`src/core/loads.js`) and only leaves when its deck is saved in the session, its file is downloaded or somebody cancels it. After a week, or a day for a PDF, it is forgotten.

| File | Its part |
| --- | --- |
| `src/core/loads.js` | The list, how far each one came, and the lock (`navigator.locks`) that lets one tab at a time work on it |
| `src/ui/loads-runner.js` | Takes the ones nobody is working on, on every page, and starts the worker |
| `src/worker/load-worker.js`, `page.js` | The worker. It uses the functions of the table, joined by `scripts/build.cjs`, with `page.js` in the place of the page |
| `src/app/answers.js` | Keeps in Cache Storage what was already answered, so nothing is asked for twice. It is erased with the last load |
| `src/ui/loads-notice.js`, `src/styles/loads.css` | The slip in the corner, the same on every page |

Only the table puts a deck in the session, with the load's own id, so a deck cannot arrive twice. Away from it the worker does the part that needs the network; the table then finds every answer at hand. A deck in another language still has to be painted there, and the bar keeps half of its way for that. On the start page a finished deck is put on the table behind the page.

A PDF is drawn in the worker from the start, from the sheets the table wrote down. This needs `OffscreenCanvas`, locks and IndexedDB. A browser without them asks before leaving the page, as nothing would go on with the PDF.

The bundle of the notice is inline and comes right after the header, so the slip is there from the first paint and does not blink between pages. A script that the worker uses cannot read the page: what it needs from the options goes in the load.

## Playing

`#play` opens a table to play the open deck, first with nothing on it but what there is to choose. It has no referee: the site does what nobody wants to do by hand and the person does the rest. Its files are in `<template data-later="play">` at the end of `index.html` and only come when somebody opens it.

`src/play/game.js` is the game with no page. Every action is a function from one state to the next, and the luck comes from a seed, so a saved game is its first state and the list of actions (`record.js`). `layout.js` says where each card goes, and `table.js` moves it there with `translate`, `rotate` and `scale` only. On an upright phone the piles wait under one another beside the hand, so the cards on the table have the room; `lay` in `table.js` puts them in a row, for the key that asks for it and while a card is dragged.

What a card says is done by hand from its menu (`card-menu.js`), and there is a way for each thing cards ask for: a size or an ability for the turn or for good (`resize` and `gain`), a color, type or name that was chosen, not untapping, phasing out, and revealing until a kind of card turns up. The table only does by itself what a text leaves nothing to decide about: entering tapped or with a number of counters (`entryOf` in `cards.js`) the lands that enter tapped "unless you control" something a line of types tells (`unlessOf`), and the keywords cards give. Any other sentence with "unless", "if", "for each" or X is left to the person. What a card has besides what is printed on it is shown with the signs of `signs.js`, which `node scripts/make-signs.mjs` takes from the Mana font. `reads` in the game marks the ones that started with this, since a saved game is played again from its first state: `true` in the first ones, 2 since the lands are counted, and 3 since the hand comes in order.

The hand comes in order (`hold` in `game.js`): the lands, then the rest by cost, color and name. A card that is drawn or comes back goes to its place, and one that was dragged along the hand stays where it was left.

What a card answers to something that happens is offered, or done when the card obliges to it. `answers.js` reads in the text the moment ("When this creature enters") and `effects.js` what is done then, as a list of things: numbers that are counted, targets, choices and what one thing says of the one before. An ability is read whole or not at all, and one with a word that is not known is for the person. What the table has no way to do, as preventing the next 3 damage or an attack that somebody is obliged to, is told to the person with the words of the card while the rest is done. The same goes for what a target has to be and the table does not remember ("that was dealt damage this turn"), which stays in the words of the target (`loose`), and when a text means all of those the person says which ones they are, and an amount that nobody can count from here is asked for as X. Something optional in the middle asks when its turn comes, "repeat this process" goes back to where it began for as long as the text or the person says, and what follows "if you do" or "otherwise" goes by that answer. What waits for the end step, for the upkeep or for a card to leave stays in the game (`later`) and is offered when the moment comes; what waits for a creature to die this turn (`brief`) is forgotten when the turn changes. A card that becomes something else keeps it in `as`, which `faceOf` adds to what is printed, and a card that was exiled keeps in `by` which one did it, for "return the exiled card". The condition after an "if" is read by `conditionOf` and checked by `conditions.js`: what is controlled, life, zones, counters, and what happened in the turn, which the game keeps in `past`. `bends` marks the cards that change what others do, and while one of them is on the table what it changes is not offered. Of an ability with more than one moment, the ones the table knows are kept, and it leaves out what would come too late for it: the attack is heard of with its damage, and the upkeep with the card of the turn already drawn. `offers.js` compares the game before and after each action and says which cards answered and how many times. It also says what is left to do now (`parts`): an aura that taps its creature waits until it is on one, bolster waits while two creatures are as weak, and an ability that triggers once each turn is offered once. The monarch, the initiative and the Ring come as their helper cards, and the Ring counts on its card how many times it tempted. Where a card has to be looked at, as in "scry 1, then draw a card", the yes stops there, and the rest is offered again after it. `suggest.js` shows them in a slip of paper with one button each, which goes away with the step of the turn, with the card or with an undo. The end step is not one of the stops of a turn, but passing one stops there once when something waits for it (`atEnd`). What is done goes in the record as one `answer` action with ordinary actions in its `then`: one step to undo, and a line of the log that names the card. "Suggest simple effects" in the menu of the table turns it off.

What a card obliges to waits on the slip for "Resolve", as what is optional does, and the turn does not go on over it (`insists` in `suggest.js`): it is resolved, or left with the cross. With `alone` on in the options, which nobody has until asking for it, it is done at once when there is nothing to choose, as an `answer` of its own in the record, so one undo takes back only that, and the slip tells it for a moment. Then it waits for the turn of the person when the other side is playing, and after 20 in a row, which is a loop, the person is asked. With `suggest` off nothing is read. What has a target or a choice asks for it once it is resolved (`choose.js`): the cards are pointed at on the table, or picked from a list when they are in another zone. What a card asks as it enters, as the life of a land or a kind of creature, is asked by `arrive.js` before anything else is done. A spell that resolves and an ability of the menu of a card go the same way (`resolve.js`): the price is a part of the list, with what has to be chosen for it first, and the spell goes to its place in the same step as the last thing it does. Giving up before anything was done leaves all as it was.

The slip is also the stack (`stack` in `suggest.js`): the spells and the abilities that wait, together. The last to come is on top with its button, and what is under it is under "Then", where its menu does it out of its turn or drops it. The half of a card that was cast is kept by the game in `past`, so a creature with an adventure goes to the battlefield and its adventure to exile.

The same list says what an instant or a sorcery does (`spellOf`) and what an ability with a cost does and asks for (`pressesOf`). `cards.js` keeps them on the face as `spell` and `presses`, with the modes of a spell each one by itself, and the ones that were not understood keep only their words. `aims.js` turns the list into cards of the table: who fits a target, how many there are of something, how big a card was when it left. `asks` in `offers.js` says what the person still has to choose, X included, and `answer` does the rest with ordinary actions and stops at the next choice. A condition that only the person knows is asked in the words of the card (`do: "ask"`), before any target, and what the table cannot check about a target (`loose`) is written beside the choice. Damage that does not kill a creature is not written anywhere, since the table keeps no damage: whoever plays has it in mind. An opponent of a race is only numbers, so what is asked of their cards is done by hand.

An ability whose moment the table cannot see, or that has a condition it cannot check, is kept in `fires` when the rest of it is read whole (`firedBy` in `answers.js`). `fires` in `costs.js` adds the ones about opponents, whose cards are not here, and the menu of the card has a key for each: whoever presses it says that the moment came. Of what came with it only the player is asked for, so what leans on a card or a number of that moment has no key.

The moments are of the person and of who they play against: the cards of the horde, the foes of a race, whose draws and lost life are told by the table, and the spells of a ghost. `happened` in `offers.js` puts what an action changed under one name for each moment, and `conditions.js` answers an "if" with yes, no or not known. `watch` leaves by hand what it was not asked to offer. With `modes` an ability that says "choose one" comes with its choices, and `picked` makes the offer of the ones that were taken. With `unsure` it also offers what only the person can confirm, as whether a spell was kicked. An attack comes with its damage, so what an attacker gets before it is only offered by `attacking`, called while the attack is about to be made. The tokens that come attacking are created there, and the attack takes them in `also`: their damage counts, and they were not declared. A keyword that stands for something later (battle cry, afterlife, extort) is read by the words of the rules, in `MEANS` of `answers.js`. An upkeep comes before the card of the turn: when something was offered in it, `hold` keeps that card until it is answered (`goesOn` in `suggest.js`). What comes attacking, a token or a card that was put there, says with `attacking` who brought it, and the attack that waits for its answers takes it along (`joined`).

When the moment of an ability comes and the table does not know how to do what it says, the card gets a sign (`todo` in `signs.js`) until the person says it is done, the turn passes or the card leaves. `split` in `answers.js` keeps the words of those abilities in `hand`, `byHand` in `offers.js` says which ones came, and `suggest.js` holds them. A card that already left has no place for a sign, so its words go in the slip. Alone at the table, an ability about opponents asks for nothing. An ability whose moment is not known gives no sign.

What a card gives all the time it is on the table uses no stack, so it is counted and not offered. `boosts.js` reads it: sizes ("Creatures you control get +1/+0 for each experience counter you have."), keywords given to others or under a condition ("As long as you control your commander, other creatures you control have trample."), stars that are counted, and what others give as mana abilities (`madeBy`). A sentence with a word it does not know is left out, and `whenTrue` checks the conditions. `strengthOf` in `game.js` adds the sizes to the counters, and what the person writes is what is seen. Each face also keeps in `rules` the facts of the player (no maximum hand size, additional lands, cheaper spells, what does not untap, what others do to a card that comes in). The game itself only uses the last two; the rest is there for who needs it. `entryOf` keeps in `enters` what is paid, shown, chosen or counted as a card comes in, and `cards.js` keeps in `makesFor` and `pain` the mana that asks for more than a tap, beside `makes`. The cards of the horde have their own rules (`horde-cards.js`) and are not read by it. A saved game keeps in `reads` how much of the text it started with, so none changes when a file here learns something: 5 counts all of this and 6 what the next two paragraphs tell.

What a card asks for besides its mana is read by `effects.js` too: the price of a spell or of an ability, what may be paid on top (kicker, overload, cleave, buyback and the like), what takes from the price, and a limit that is only told in its words. `costs.js` puts it together with the cards of a game: what can be paid now, what the person has to say first, and the offers with the price and the effect in one step. The page asks it and never reads a price by itself. The parts of a split card, an adventure or an omen are in `halves` of the face, each with its own cost and effect. The mana is never charged, only told.

What a card changes in what others do is read by `instead.js`: twice the tokens, one more counter, a trigger that comes once more, more mana from a land, or a card that is exiled where it would go to the graveyard. `game.js` and `offers.js` ask it as they do each thing. A sentence that is not known stays in `bends`. An ability that a card gives in quotes is read as if the other card had it printed, and the menu has it in the same list as the ones of its own.

Mana is counted by who wants it. `makesOf` in `cards.js` reads what a card makes when it is tapped and nothing else is paid, and its menu has a button for each way (`tapFor`). With "Count mana when tapping" on, a tap does the same, and asks only when there is more than one answer. What was made waits in a column at the right of the mat, where pressing one spends it, and it goes away with each step of the turn. Nothing checks whether a spell was paid for. The menu also turns a card into a copy of another (`copy`), makes a token that is a copy of a card in any open zone or the token its text asks for (`create`), and puts a card at any place counted from the top of the library. The panel of tokens has a field that finds any card or token of Magic (`anyCard` in `side-menus.js`); what is chosen there stays in the panel for the rest of the game. A token that copies a card, and a card that became a copy, say so over their picture. The menu of the life keeps the counters of the player, any name included, and proliferates everything of theirs at once, leaving out -1/-1, stun, poison and rad. The monarch, the initiative, the Ring and the city's blessing are their helper cards, put on the table from that same field.

A turn untaps and draws by itself and then has three stops, `STOPS` in `game.js`: the main phase, the combat and the second main. The yellow button names the next one and goes there, and after the last it passes the turn, which the small button beside it does from anywhere. `offer` in `play-ui.js` writes both, and a way to play may ask it for a button of its own. Upkeep, draw and end are chosen on the marks or in their menu.

A card may add turns and combats (`extra` in `game.js`). `game.extra` counts the turns that come before anybody else plays, and `game.ahead` has the stops that are left in this turn when there are more of them than usual, which `nextStop` goes by and the yellow button names. `past.again` counts the additional combats, so that what comes with a combat is heard in each of them. What was given until the next turn is kept with the number of the turn it ends with (`LASTS`), and the turn of the horde has the number of the one before it. A creature that will regenerate has a count in `regen`, and the combat, the horde, the ghost and the offers spend it where it would be destroyed. Damage that is prevented is a list of rules in `game.fog`, each with who deals it and who takes it, and `prevented` is asked about every hit. A rule with `left` is a shield for so much damage and one with `once` for a single hit: `through` says how much gets past them, and `spend` takes from them what was stopped.

A card that may be played from the exile or the graveyard has that written on it, in `plays`: whether it can only be cast, for free or for another cost, and until when. It goes away with the time it has, or when the card goes anywhere else. `frozen` is on a permanent that will not untap, for some untap steps or for as long as another card is there or is tapped. The choices that were made of a card that says "one that hasn't been chosen" are in `used`, beside the abilities that can be used only once.

Each card keeps the turn in which it came under the control of who has it (`came`), and `sick` in `game.js` tells from it who has summoning sickness: a creature that came this turn and has no haste that the table knows of. The sign on the card is all it does. Whoever is sent to attack alone goes, and only sending everybody leaves the sick ones behind.

### Before a game

The deck, who it is against and the format are chosen on the same table, before any card is dealt. Every address of a game arrives here.

| File | Its part |
| --- | --- |
| `src/play/plan.js` | A plan: who one plays against, how hard it is, the ghost of each way of playing and the format. It is made from the last choices or from a saved game, and says which options a new game has |
| `src/play/lobby.js` | The screen: three mats, one for each way of playing, and the choices on the slip of the chosen one, in one grid for all of them: a name, and a control of the same size as the others. How hard the horde is and the ghost are lists. The deck is one column as wide as the button under it: its picture, and a paper whose two lines are the buttons for another deck and another format. It knows no rules and only hands a plan to `play-ui.js` |
| `src/core/deck-field.js` | The field that takes another deck, the same of the pages in `/play` |
| `src/play/hint.js` | The question mark beside a name, and the slip of paper that tells what it is: on the mats and in the menu of the ghost. One popover for all of them, so that nothing cuts it |
| `img/lobby` | What is on each mat, laid by hand with the cards and the styles of the game: `PLAYWRIGHT=… node scripts/lobby-scenes.cjs` |

This screen is one step of the history and the game is the next, marked with `game` in its state. Going back from a game comes here, where it can go on, and loading the page again in the middle of one goes straight to it. A new game goes in the record of the one that was left: a `restart` has in `then` whatever puts the other side at the table, so one Undo brings the old game back whole. While the plan is still the one of the game that was left, going on is the yellow button; with something changed it is starting, and each button says which game is its own. The ghost starts at "No", and turning it on in one way of playing does not turn it on in the others. Changing the deck keeps the plan, and only takes another format when the new deck is of another.

### The ways to play against something

Each one has a template of its own, `play-…`, brought when somebody chooses it or by a saved game that has one. `play-modes` comes before any of them, with what they share: the gesture to attack (`fight.js`), the time of what moves (`film.js`) and the mat on the other side (`scene.js`). `src/play/modes.js` has the few doors through which the table asks them anything, and more than one may be at the table: whoever one plays against joins with `PlayModes.add`, and the ghost, which goes with any of them, is `window.PlayGhostUI`.

What ties one card to another is a thread, of the same make as the seam of the mat. `thread.js` has the sums, with no page: where it leaves one card, where it passes between the others and where its point ends. `links.js` draws all of them, whoever asks, with `set` for the ones that stay and `aim` for the one that follows the pointer. In `play-links.css` basted stitches are what is not decided or not enough yet, and a whole cord or a whole frame is what is. The frame around a card is the same thread, in `img/play-stitch.svg`. Yellow stays with the button and with the focus of the keys. Where the mats lie side by side, on a phone held sideways, a thread goes along the row and each opponent of a race has a lane of its own (`beside` in `thread.js`).

### The horde

A zombie deck that plays itself.

| File | Its part |
| --- | --- |
| `src/play/horde.js` | The rules. Its turn is a queue of steps kept in the game; `next` says which one comes, or what the person has to decide |
| `src/play/horde-cards.js` | The cards it is drawn from, what each one does when nobody plays it, and the moods |
| `src/play/combat.js`, `abilities.js`, `keywords.js` | Who may block whom, and what a combat leads to |
| `src/modes/horde-ui.js` | Does the steps at the pace the person chose, and stops where they decide |
| `src/modes/stage.js` | Its cards and piles, on a mat above the person's, with what the person hung from them |
| `src/modes/theirs.js` | What the person does to its cards by hand: the rows of their menu, choosing several of them, dropping an aura on one |
| `src/modes/fight.js` | The one gesture to attack and to block, the threads of who goes at whom, and what it would lead to |
| `src/modes/film.js` | The time of what moves by itself: speed, hurrying, and going frame by frame to look at it |
| `src/modes/scene.js` | The mat and its print, which get lighter as its library runs out and darker as its attack grows |
| `src/modes/horde-setup.js`, `result.js` | Sitting down with its cards, and how the game ended. The best turn of each deck on each level stays in the browser |

A card that asks the horde to pay does nothing, since it has all the mana it wants. One that keeps a creature from attacking with no cost and no condition is read from its text (`bars` in `keywords.js`), and for the rest the person says it in the menu of the creature, which is the `hold` of `horde.js`.

Its cards have the menu of the person's own cards, and what is done there are the same actions of `game.js`, so a creature that is sent to the graveyard by hand dies as in a combat and sets off what the horde does when something dies. One sent to its hand is cast again in its next main phase, as in the rules of the horde. It chooses at random, and so does the row for that.

The levels are in `LEVELS` in `plan.js`.

Each game draws another horde (`gather` in `horde.js`): it is in one of nine moods, and more than half of its cards go with that one, always with the first that it casts. How many tokens it has and how soon it speeds up change a little too. The draw comes from the luck of the game, so the same seed always brings the same horde. The game keeps the kinds of card that came, and only their pictures are asked for. A game from before the moods has its own list inside of it and goes on with that.

To add a card, put its line and its rule in `horde-cards.js`, run `node scripts/update-horde.mjs`, and write its test against the current Oracle text. A card is only there if the horde can do all that it says without anybody choosing for it. Then `node scripts/horde-sim.cjs 1000` plays every level with a plain deck and says how many games are lost, when, and how alike two hordes are; the numbers in `MOODS` make up for a mood that is easier or harder than the others.

The graveyard on the mat is drawn by `node scripts/horde-ink/ink.mjs` from a scene of ours in Blender, and the cloth by `node scripts/mode-scenes.mjs`. The backs of the cards, the person's and the horde's, are drawn by `node scripts/card-backs.mjs`.

### The race

How many turns the deck takes to beat one to three opponents who only take damage.

| File | Its part |
| --- | --- |
| `src/play/race.js` | The rules, and the book: the best turn, the average, the wins of each turn and what changed in the deck between two races |
| `src/play/race-store.js` | Keeps the book of each deck in IndexedDB (`proxy-mat-races`), away from the decks, with the whole game of the best race and of the last three |
| `src/modes/race-ui.js` | Sends the creatures at the opponents, opens their numbers, and writes each race that ends. What is undone leaves the book too |
| `src/modes/race-stage.js` | The mat on the other side and a slip of paper for each opponent |
| `src/modes/race-result.js` | How it ended, on the same mat, and the list of all the races of the deck |

Only races of the same kind are compared: as many opponents, with as much life. One left after its first turn counts as given up. The game knows the seed it was shuffled with, so the same opening can be dealt again. What is printed on the mat is computed in `scripts/mode-scenes.mjs`, each end the reflection of the other, and the page gives it the colour. The mat has an odd number of whole squares across, so no square is cut.

### The ghost

Opponents nobody sees, who counter a spell, kill a creature or sweep the table now and then, with real cards. It goes with any way of playing.

| File | Its part |
| --- | --- |
| `src/play/ghost.js`, `ghost-cards.js`, `ghost-odds.js` | The rules. What it does is a question kept in `ghost.asks`, and the next turn takes yes for an answer |
| `src/modes/ghost-ui.js` | Its card on the table, what it hits, the two answers and the attack beside the life. Its first card and its first attack come with a note that says whose they are and what the buttons answer |
| `src/modes/ghost-place.js` | Where the card lies: off its targets and over as little of the rest as there is a way to |
| `src/modes/ghost-setup.js` | Its choices, which come with the game; the rest comes when it is turned on |

What the person changes in a question before answering is not in the game until they answer or go to the next turn. The card keeps away from any element with `data-keep-clear`, and on a screen held upright the attack goes under the one with `data-under-bar`.

### Its own address

`/play` is the tab of the site, and it opens on the table before a game. The page is the one of the app with the game already in it and without what the start page says (`emitPlayDoor` in `site/generate.cjs`), so nothing there may be named beside the page: a file is asked for from the root. `data-page` and `data-home` in its `<html>` say where it is, and `src/ui/play-door.js` makes the addresses, which there are `/play#deck=ID`.

With no deck in the address it takes the one that was played last, then the one open on the table, the last one of the library, and the last of those only played (`lastDeck` in `play-ui.js`). One of the library is played without going to the table. With none at all, the paper of the deck has the field that takes one. Going from there to the table, or leaving when no page of the site came before it, opens another page.

### The pages that lead to it

`/play/horde-mode` and `/play/solo-playtest` are for who looks for a way to play and has not been to the table yet. Each one opens on a field that takes a deck, and under it says how that game is played.

| File | Its part |
| --- | --- |
| `site/play.cjs` | The pages. `WAYS` has their addresses, and the numbers of the levels come from `LEVELS` |
| `site/content/horde-mode.<lang>.md`, `solo-playtest.<lang>.md` | What there is to read, one file per language |
| `src/core/deck-field.js` | Reads the field as the table does (`src/core/import-detect.js`) and asks for the deck behind the page. What is wrong is told beside the field, and the game only opens once the deck is known to be there |
| `site/play.js` | That field on these pages, and the decks this browser already has |
| `img/play` | The game as it is, for a computer (`wide`) and a phone (`tall`) in each language |

A load with `play` (`src/core/loads.js`) is a deck asked for only to be played. It never goes to the table, which is what is going to be printed: `src/core/play-decks.js` keeps the last twelve in a base of their own, each named after what was asked, so the same precon or list goes on with the same game. `play-ui.js` waits for the one in the address, and the menu of the game sends it to the table. The addresses below are turned into `#play&deck=ID`, which also takes the ID of a deck of the table.

| Address | What it does |
| --- | --- |
| `/#precon=FILE&play`, `/#archidekt=ID&play` | Brings that deck to the table before a game |
| `…&play=horde` | The same, with the horde chosen, at the level of the last time or the normal one. It may also be `solo`, `ghost` or `race` |
| `/#play=horde` | The open deck of the table, with the horde chosen |

The pictures are made by `PLAYWRIGHT=… node scripts/play-shots.cjs`, which plays the same game every time and photographs it in each language. Run it when the table changes its looks.

A new way to play gets a page with a line in `WAYS`, its texts, and its address in `PAGES` of `scripts/offline.cjs`.

## The page of a deck

A precon and a deck of the community share one page (`site/deck-view.{cjs,js,css}`). Its modes and lists of precons are
in `src/core/precon-modes.js` and `site/precon-lists.cjs`.

| File | Its part |
| --- | --- |
| `src/core/deck-math.js` | The numbers of a deck, the filters, and `arrange(entries, { by, sort, tag, coin, leaders })`, which groups and sorts plain card facts. `GROUPS` and `ORDERS` are the criteria |
| `src/core/card-facts.js` | What the page needs to know of each card |
| `src/ui/card-views.{js,css}` | The four views. `CardViews.create(…).draw(container, groups, { view, zoom })` draws them in any element, with nothing of the page around it |

The table uses the same views (`src/ui/table-view.js`). It groups and sorts the cards of the open deck, hands the tiles their groups in `src/app/card-grid.js` and draws the piles, the names and the rules itself. The choice of each view stays in the browser.

## The search for a precon

The field that takes a deck also finds precons by name, and each line shows the main card, its colors, the set and the
kind of deck. `facesOf` in `scripts/build.cjs` writes all of that in `data/precons-faces.json` from the catalog, so nothing
is asked of the server. `src/ui/precon-face.js` draws a line and `src/ui/precon-search-ui.js` the list, the same in every
field that takes a deck.

## The dates of the sitemap

A build does not know what a page said before, so the day each one changed is told by the server (`server/page-dates.cjs`). At each start it compares the text of the pages with the one of the last start, kept in the database, and writes the day in `sitemap.xml` as it is sent. A page not seen to change has no date.

## What search engines read of the other modes

The lists of the other modes have their own title and description in `site/content/precon-modes.json`. A deck
without a page of its own opens at `/precons/deck?id=<file>`, which is not indexed.

## Without a connection

Whoever has decks can open the site, the decks and make the PDF without a network. The service worker (`src/offline/worker.js`, published as `/sw.js`) only comes in when the network fails, the server answers 5xx or takes more than 4 seconds. With a connection every page comes from the network as if it was not there, so a deploy reaches people as fast as before.

| File | Its part |
| --- | --- |
| `scripts/offline.cjs` | The list of pages to keep. The files of each one are found by reading it, and the build writes them in the worker |
| `src/offline/worker.js` | Keeps a version and answers with it |
| `src/offline/keep-site.js` | Registers the worker, on every page, once there is a deck on the table or in the library. Who only reads the site downloads nothing |
| `src/offline/keep-pictures.js` | Keeps the large scans of the decks on the table and of the last ones changed, 800 at most. None is downloaded with data saving on or, where the browser tells, on mobile data |
| `src/offline/removal.js` | Takes the worker off |
| `src/app/reconnect.js` | Finds out what does not answer, says when it is back and tries again what failed |
| `src/offline/limits.js` | The sign in the header and the controls that wait for the network |

To keep one more page, add its address to `PAGES` in `scripts/offline.cjs`. Fonts of cards, covers, molds, the lists of precons and the horde are kept when they are first used, and so are the last 20 precons opened. Whoever has played against the horde also has the pictures of all of its cards, after the ones of the decks and if there is room. Once the scans of the decks are here, the worker also keeps the molds, the fonts and the symbols, for a card to be changed without a connection.

A version is its pages in a cache of their own (`proxy-mat-offline-pages-<id>`) and its files in one that all versions share (`proxy-mat-offline-files`). Files have the hash of their content in the name, and the hash is checked before one is kept. A page is kept only if every file it names is of the same version. The version counts once all of it is there, so a deploy in the middle of the download leaves nothing half done: that version is given up and the new one is kept at the next page. When the network fails, the newest whole version opens. The files of an older one stay while a page made of them is open, which the worker finds out by asking the pages.

The worker never answers `/api`, `/stats` or anything that is not a GET. It only hands over what the browser had already asked for ahead of it (`preloadResponse`): left alone, the browser asks again, and a sign-in that arrives twice is refused. `/sw.js` is served with `no-store`, and browsers ask for it at every page.

**To take it off everybody's browser**, put `OFFLINE=0` in `/opt/proxy-mat/google.env` and run `docker compose up -d site`. `/sw.js` then answers with `removal.js`, which erases the copies and unregisters itself the next time each person opens a page. The decks are in IndexedDB and stay. It also works on a worker that answers every page with an error, because browsers look for a new one without going through the one they have. They only look after the page got an answer, though, so a worker that never answers would hold on: that is what `LIMIT` in `worker.js` prevents, and no change may take it out. Publishing an image from before the worker existed does not take it off.

### What the page says

`Reconnect.out` is empty with a connection, `net` when nothing answers, `site` when only our server is out and `scans` when only Scryfall is. The page has it in `data-out` on the root and hears of a change by `connectionchange`. A tab keeps it in `sessionStorage`, and the script in the head of every page reads it, so the next page is drawn already knowing.

A browser never asks again for a picture that failed, so `Reconnect` does it for every one on the page once its server answers. Code that keeps pictures out of the page, or draws from them, does its part on `picturesback`. A picture that should say nothing when it is missing goes through `Reconnect.hideMissing`: taken out of the page, it would not be there to come back.

A page looks for trouble when something fails, when the browser says the network is gone, and when somebody comes back to a page left alone for a minute. `navigator.onLine` is only a reason to look. Nothing is told in the first 6 seconds, which is more than a deploy takes, unless somebody touches what needs the network: then what is known is told at once. Nothing polls while all is well.

The sign lies over the name in the header and moves nothing there. It is the only place that tells the state, and a message about a failure uses its words while it is up (`whileOut` in `src/app/network.js`).

A control that needs the network says so in `data-needs`, with `net`, `site` or `scans`. That is all a new one has to do: `limits.js` marks it with `data-limited` and `aria-disabled` while that is out, holds the click and frees it afterwards. `net` is for what our server and Scryfall can both answer, and it waits only when both are out. A control whose need depends on what it would do writes `data-needs` again when that changes, empty when it needs nothing. Links need nothing: the ones to pages that are not kept are found by reading the caches.

## What search engines read of a precon

`deckTitle` and `deckDescription` in `site/content/<lang>.json` are lists, written from the longest to the shortest. The build takes the first that fits what a search result shows (`longestThatFits` in `site/generate.cjs`), so a long name or two commanders never cuts the name. The only structured data of these pages is the breadcrumb, the one type Google documents that matches them.

## Scan quality

Scryfall has several scans of the same card, and some are blurry. `server/sharpness.cjs` explains the measure and its threshold, and `scripts/calibrate-sharpness.mjs` repeats the check on real cards. An edition only gives way to another with the same artwork, frame, language and printed text, and the card remembers the original. The back of a two-sided card is measured as `<id>:back`.

A card has one edition, `prints[printIndex]`, and the back of a two-sided card may have another, kept in `backPrint`. Without it the back follows the front. `printOn(card, side)` in `src/app/card-images.js` says which edition a side shows.

## Painting cards

A translated card and a custom one are the original scan with other words or another picture on it. Everything happens in the browser, on the pixels of the scan, and the frame is never drawn again but for what the art hides of it on a planeswalker.

| File | Its part |
| --- | --- |
| `src/core/custom-art.js` | Which editions have a window for a picture, where it is on each frame, and what a deck keeps about a custom card |
| `src/core/card-parts.js` | Tells the parts of a text apart (chapters, loyalty abilities, levels, the two texts of a prototype) and puts them together again as the one text a deck keeps |
| `src/core/card-places.js` | Where the names, type lines and text boxes are on sagas, split cards, battles and the other layouts |
| `src/core/half-windows.js` | The windows of the cards with two halves on one image, one for the picture of each half, and the glass of the Rooms |
| `src/core/card-scan.js`, `text-scan.js`, `walker-scan.js` | Find the art window, the printed letters and the loyalty costs in a scan, and take the ink out leaving the paper behind it |
| `src/core/walker-frame.js`, `walker-glass.js`, `src/app/walker-window.js` | Open the window of a planeswalker: find its frame, make it whole where the art goes over it, and make again the glass of the abilities |
| `src/core/walker-open.js` | The same for a planeswalker without a border, whose frame lies on the art: make all of it again, and keep only the letters, the symbols and the shields |
| `src/core/card-text.js`, `card-symbols.js` | Make the rules text follow a new name, break it into lines that fit and set the game symbols in it |
| `src/core/letter-match.js`, `src/app/printed-words.js` | Find a name or a type line by drawing the same words and looking for them, on the frames whose bars do not say where they are |
| `src/core/card-lettering.js` | The editions with letters of their own, the closest free font for each and where it goes |
| `src/core/soft-fill.js` | Fill what is left where outlined letters were, from the colours around them |
| `src/core/number-shapes.js`, `src/app/card-stats.js` | The figures power, toughness and loyalty are printed in, drawn from the mean of many scans, and how to find a number with them and put another in its place |
| `src/app/card-painter.js`, `card-text-box.js`, `walker-box.js`, `card-credit.js`, `helper-cards.js` | Write the new words on the cleared scan |
| `src/app/custom-art.js`, `art-photos.js` | Make the finished card from what the deck keeps, and store the pictures |
| `src/ui/screens.js` | When the open card takes the whole screen of a phone, upright or lying down |
| `src/ui/custom-art-ui.js`, `part-fields.js`, `symbol-field.js`, `file-drop.js` | The editor, a field for each part of the text, the field with symbols they are made of, and dropped or pasted files |

Frames drawn for a set need a mold, and [card-frames.md](card-frames.md) says how one is made.

An edition with letters of its own takes the new name in a font like them, and whoever makes the card can ask for the standard one. To add an edition, put its font in `fonts/`, its `@font-face` in `src/styles/custom-art.css` and a line in `card-lettering.js`.

Scans are not aligned with one another, so the measures in `custom-art.js` and `card-places.js` only say where to look, and the edges are found in the pixels of each scan. New cards work without a change here as long as they use a known frame. When the frame is unknown or the printed letters cannot be told from the background, the card stays as printed: a custom one takes a picture over the whole card, and a translated one stays in English.

Pictures live in an IndexedDB database of their own, apart from the decks. What goes to an account, a link or the statistics is made from the decks without the custom part, so none of it leaves the browser that way. The deck file is the exception, and it carries the pictures inside. A picture that no deck has used for 30 days is erased.

## Accounts

Signing in is optional. Without it, decks stay in the browser. With it, the decks of the library are copied to the account and appear on every device; `src/account/account-sync.js` has the rules.

Everything is saved in the browser first, so nothing changes without a connection: what was done goes up in the first pass after it is back, which `Reconnect` starts. A pass sends only the decks that differ from what the account was last known to have.

| File | Its part |
| --- | --- |
| `src/account/account-sync.js` | One pass: what changed there, then what changed here. It runs in Node too, and `tests/offline-edits.test.cjs` has several devices, a server and a connection that fails at every point |
| `src/core/deck-merge.js` | Puts two versions of a deck together, card by card, from the one both came from |
| `src/account/deck-versions.js`, `versions-ui.js` | The two decks left when that is not possible, and the dialog where one is chosen |
| `src/account/account-ui.js` | Signing in, when to start a pass, and the letter in the header with its menu |

To know what each side changed, the browser keeps a print of the version the account has: the name, the options and a hash of each card, some 5 KB a deck, in `versions:<id>` of the store `state`. A card is its name, with every copy of it in any section. What one side changed goes in; what both changed the same way is one change. A card or a name changed in different ways leaves two decks, the one of the account and a copy of the one that was here, and both have everything the two did not disagree about. Without a print, as in a browser that has not synced since they began, any difference leaves two decks.

The two are listed in `pairs`, in the browser that found them. The letter in the header is outlined, its menu offers the choice and nothing waits for it: both are decks like any other. The one that is not kept goes to the recent sessions, and the choice can be undone.

An edit beats a deletion. What was sent without an answer coming back is written down before it goes (`tried`), so that it is not taken later for a change of another device. A deck deleted by somebody signed in is written down as well (`account-drops`), because the sign-in may end before the account hears of it. One deleted while signed out stays in the account and comes back at the next sign-in. A table that is open follows what arrives, and an edit made on it meanwhile goes through the same merge (`createLibrary` in `src/core/persistence.js`).

From Google the server keeps the account identifier, the first name and the email address, when Google says it is verified. Each sign-in brings the current name and address, and deleting the account erases them. The address is for the owner to know who uses the site and to write to them: only `/stats` shows it. Sign-in needs `SITE_ORIGIN`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and `<SITE_ORIGIN>/api/account/callback` as an authorized redirect address. Without them the sign-in button does not appear.

## The logo and the shared picture

The name has a yellow card in the place of its O, and the icon is the P with the card beside it. Both are drawn as curves in
`index.html`, from Barlow ExtraBold. The header shows the name, and only the icon where the name does not fit
(`src/styles/responsive.css`).

| What | How it is made |
| --- | --- |
| `site/img/icon.svg`, `favicon.ico`, `icon-*.png`, `apple-touch-icon.png` | `node scripts/make-icons.mjs`, from the icon in `index.html` |
| `data/sheet.webp` | An A4 sheet with the nine cards of `SHEET` in `scripts/precons-pages.mjs`, chosen by hand. `update-precons.mjs` makes it again when the list changes |
| `site/img/preview.png` | What a shared link shows: `site/img/preview.html` photographed at 1200 × 630, by hand |

## Statistics

What is counted, for how long and why is in [usage-statistics.md](usage-statistics.md).

## Publishing

The suite runs three times on the way: before each push (`.githooks/pre-push`, once Git is told of it with `git config core.hooksPath .githooks`), in the pull request, and again on `main`.

Each push to `main` runs the tests, builds the image and stores it in GHCR. The server looks for a new image every 2 minutes and swaps it; if the new one does not come up healthy, the previous one returns. `update-precons.yml` refreshes the precon catalog every Monday.

The container has 256 MB of memory, a read-only file system and no published port, because requests arrive through a Cloudflare tunnel. The files in `infra/` live in `/opt/proxy-mat` and are copied by hand when they change. Every day `infra/backup.sh` copies links, accounts, decks and the totals of the statistics to a Postgres whose backups leave the machine, and `backup.sh restore` brings them back.

| Variable | Use |
| --- | --- |
| `SITE_ORIGIN` | Public address of the site |
| `SITE_OLD_HOSTS` | Hosts that redirect to it, separated by commas |
| `DATA_DIR` | Folder of the databases, `/data` in the image |
| `NOTIFY_SEARCH_ENGINES` | `1` tells IndexNow about pages that changed |
| `CARDS` | `0` turns off the daily card database |
| `OFFLINE` | `0` takes the service worker off the browsers that have it |
