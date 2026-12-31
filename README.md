# Proxy Mat: print MTG proxies and play the deck in the browser

**Paste a Magic: The Gathering deck and get a PDF of playtest cards at 63 × 88 mm, ready to print and cut.** You can also play that deck right there, alone, against a horde of Zombies or in a race. It is free, has no ads and works without an account.

**[Open the site](https://proxy-mat.carlosandrealmeida.dev/)** or read the guide on [how to print proxies at home](https://proxy-mat.carlosandrealmeida.dev/guide).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/table-dark.webp">
  <img src="docs/img/table-light.webp" alt="A Commander deck open on the site, with every card in a grid and the paper options at the side">
</picture>

## How it works

1. Paste a deck link, a card list or the name of a precon.
2. Check the cards. You can change editions and quantities, add a card, or choose only the ones you want to print.
3. Download the PDF and print it at 100%, with no "fit to page".

| Where your deck is | What to do |
| --- | --- |
| Archidekt, MTGTop8, CubeCobra | Paste the link |
| Moxfield | Export the list and paste it |
| Any other site | Paste the list, one card per line, such as `1 Sol Ring (CMM) 410` |
| Commander precon | Type its name |

## What it does

- Prints cards at 63 × 88 mm, or 62 × 87 mm for perfect fit sleeves. A ruler in the margin shows whether your printer shrank the page.
- Fits nine cards on an A4 sheet and eighteen on an A3 sheet. The A4 PDF also prints whole on US Letter paper.
- Puts several decks on the same sheets, and can print only the cards that changed since your last PDF.
- Swaps a blurry scan for a sharper one with the same artwork and text. You can go back to the original.
- Handles double-faced cards, split cards, tokens and emblems.
- Offers cards in 11 languages. If a card was never printed in the one you chose, its text is translated over the English image.
- Keeps the history of a deck, so you can see what went in and out, take back a single change or return to an earlier version.
- Searches the [community decks](https://proxy-mat.carlosandrealmeida.dev/decks) of Archidekt by commander, colors, format, theme or bracket, and opens one on the table.
- Has [178 Commander precons](https://proxy-mat.carlosandrealmeida.dev/precons), each with what it does, how it plays and the full list. The decks of other formats are there too, and the search by name shows the main card and the colors of each one.
- Shows a deck as a grid, in piles, by name or with the rules of each card, grouped and sorted the way you want.
- Opens without a connection once you have been there, with the decks and pictures the browser kept.

Decks are saved in your browser. Signing in with Google is optional and keeps them in sync between devices.

## Play the deck

The [Play](https://proxy-mat.carlosandrealmeida.dev/play) tab takes a deck link, a list or a precon and puts it on a playmat. You choose who is on the other side before any card is dealt:

- [Alone](https://proxy-mat.carlosandrealmeida.dev/play/solo-playtest), to see how the deck draws and what it does turn by turn.
- Against a [horde of Zombies](https://proxy-mat.carlosandrealmeida.dev/play/horde-mode) that plays itself and attacks every turn, a different one in each game.
- In a race, to find out how many turns the deck takes to beat opponents who only take damage.

Any of them can have a ghost, an opponent you do not see who now and then counters a spell, removes a creature or clears the table. It shows what it is about to do, and you may refuse.

<img src="img/play/horde-en-wide.webp" width="640" alt="A game against the horde: a row of Zombies attacks and two creatures block, each tied to its attacker by a line">

There is no referee. The table untaps, draws, counts the damage and does what a card leaves no doubt about, and the menu of each card does the rest by hand. It can count your mana too, if you want it to. The tokens of the deck are at hand, any other one is found by name, and any card can be made into a token that is a copy of it. A game stays in the browser, so you can close the page and go on later.

## Custom cards

Put [your own picture, name and text](https://proxy-mat.carlosandrealmeida.dev/custom-cards) on a card and the frame it was printed with stays around them. It works on nearly every edition, from the 1993 frame to most showcases, and the PDF prints it like any other card. The pictures stay in your browser, and the deck file you download carries them to someone else.

<img src="img/custom-cards.webp" width="640" alt="A printed card beside the same card with another picture, name and artist">

## Run it yourself

You need Node.js 22.13 or newer.

```sh
npm ci
npm start     # http://127.0.0.1:4173
npm test      # or only some: npm test -- tests/seo.test.cjs
npm run build
```

To have the tests run by themselves before each push, tell Git once where the hook is: `git config core.hooksPath .githooks`.

The site is plain HTML, CSS and JavaScript, with a small Node server and SQLite, and no framework. PDFs are made in the browser with [jsPDF](https://github.com/parallax/jsPDF). [docs/architecture.md](docs/architecture.md) explains the folders, the API, the card database, the accounts and how a push reaches the server.

## Credits

This project started from [MtG Proxy Printer](https://github.com/BastienPasdeloup/MtG-Proxy-Printer) by Bastien Pasdeloup. You are free to copy, change and host your own version, and a credit is welcome. The parts that come from the original project are his, and he has not published a license for them.

Card data and images come from [Scryfall](https://scryfall.com), and precon lists from [MTGJSON](https://mtgjson.com).

The fonts are Overpass on the site, and [Alegreya](https://github.com/huertatipografica/Alegreya) and [STIX Two Text](https://github.com/stipub/stixfonts) on the cards. The editions with letters of their own use the closest free ones: [Cabin](https://github.com/impallari/Cabin), [Comic Relief](https://github.com/loudifier/Comic-Relief), [Luckiest Guy](https://fonts.google.com/specimen/Luckiest+Guy), [Share Tech Mono](https://fonts.google.com/specimen/Share+Tech+Mono), [Barlow Semi Condensed](https://github.com/jpt/barlow), [Smooch Sans](https://github.com/googlefonts/smooch-sans), [Bebas Neue](https://github.com/dharmatype/Bebas-Neue) and [Sancreek](https://github.com/googlefonts/sancreek). The name of the site is drawn with Barlow. They are under the SIL Open Font License, except Luckiest Guy, which is under the Apache License, and the license texts are in `fonts/`.

The signs of abilities and counters in the game come from the [Mana](https://github.com/andrewgioia/mana) font by Andrew Gioia. The symbols belong to Wizards of the Coast.

The cards are for personal playtesting. They are not valid in sanctioned tournaments and must not be sold or traded as real cards. This project is not affiliated with, endorsed or sponsored by Wizards of the Coast. Magic: The Gathering and its cards belong to Wizards of the Coast LLC and to the artists.
