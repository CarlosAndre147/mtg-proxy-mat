# Card frames

A custom card is the original scan with another picture in its window, so the site has to know where the window is. This is how it knows, and what to do when a set comes out with a frame it has never seen.

## How the site finds the window

1. **The usual frames** have a rectangular window. `src/core/custom-art.js` has the measures of each one, and the edges are found on the scan.
2. **Any other frame** needs a mold: a picture of 672 x 936 in `img/molds`, white where the art is and black where the frame is. `src/core/card-molds.js` says which molds an edition may have, from what Scryfall tells about it, and `src/core/mold-find.js` looks for the outline of each one on the scan. The one with the best score is used, if it has the least that its `accept` asks for.
3. **When none fits**, the card stays as it is and only takes a picture over all of it. A wrong mold would leave old art behind or cut into the frame, so the scores are strict.

The molds are in three lists. `card-molds.js` has the extended and borderless ones, `molds-full-art.js` has tokens, full art lands and the Future frame, and `molds-showcase.js` has the frames drawn for one set.

## Planeswalkers

The art of a planeswalker goes on behind the abilities and often over the frame, so a mold is not enough. `img/molds` has a clean picture of the frame in each colour (`walker-short-*` and `walker-tall-*`, for the two heights of the type bar), and `src/core/walker-frame.js` puts it over what the art hides. A name or a type line that loses some of its letters is written again, and so is a symbol of the cost. `src/core/walker-glass.js` makes the glass of the abilities again without the art and keeps the printed letters, symbols and shields. `src/core/molds-walkers.js` says which editions these are. On the etched ones and on the Prosperity Post an opaque box hides the art, so a mold (`walker-etched-short`, `walker-etched-tall`, `walker-news`) does it. A card whose frame or shields are not found keeps the picture over all of it.

Until 2014 the frame was another one, `walker-old-*`, with the measures in `KINDS.old`. Its scans go from pale to very strong colours, so the clean picture first takes those of the scan (`toned`), and its glass hides less of the art, not the same on every card. `molds-walkers.js` lists the names the art only comes close to, which stay as printed. Karn Liberated, whose whole frame shows the art, and Jace, the Mind Sculptor, with a box of its own, keep the picture over the whole card.

On the ones without a border the frame lies on the art, and the art shows through the bars too. `src/core/walker-open.js` takes the shape of the frame from `walker-open-*.png`, with its four kinds of foot, and paints it again from the same clean pictures. The picture goes to the edges of the card and shows out of focus through the bars, as the art did. One with art over its abilities or over the symbol of the set keeps the picture over the whole card. The file `molds-walkers.js` lists the few editions whose scan does not say whether the art hides their name.

## What works on a new card by itself

New cards in the usual frames, extended art, borderless with bars, tokens and full art lands need nothing, whatever their set. Neither does a new card of a showcase that has a mold, in the same set. Only a new drawing, or an old one that comes back in another set, asks for work.

Every Wednesday the workflow `new-frames.yml` looks for new frames, makes the molds it can and opens an issue with a picture of each one and a link to the pull request. All that is left to do is to look at them and merge. Without anything new it says nothing. `npm run new-frames -- --dry` does the same on a computer and writes the issue to `work/molds/issue.md`.

`npm run check-molds` lists the frames of the last 90 days without a mold and how many cards each has. It ends with 1 when there is a new one, 0 when there is none and 2 when Scryfall could not be reached.

## When there is a new frame

Run the command with the code of the set:

```
npm run make-mold khm
npm run make-mold khm -- --filter "cn>=285 cn<=330"
npm run make-mold sld/1567 sld/1568 sld/1569 sld/1570 sld/1571
```

It groups the cards by frame and compares them: what two cards share is frame, and what they do not is picture. Then it tries the mold on every card of the group, on the rest of the set and on showcases of other sets. A mold that passes is written to `img/molds` and gets its entry in `src/core/molds-showcase.js`. If the frame is one that the site already has, the set is added to that entry. Searches and scans are kept in `work/molds`, which is not in git.

Look at the sheet of each one in `work/molds/sheets` before committing. The cards come with pink in place of the art, the ones with the worst scores first, and below them there are pieces of the edge, as printed and without the art. Check that:

- no old art is left beside the pink, mostly in the corners and under the title;
- the pink does not go into the lines of the frame;
- the pink edge is as smooth as the printed one;
- the text box and the bars have nothing of the old picture.

If something is wrong, take the entry and the picture out again. `git diff` shows both. To see the sheets without writing anything else, add `--dry`.

Some cards have all the lines of the frame and a figure in front of them. The command puts their numbers in `except`, and on those a picture still covers the whole card. When it says to look at some cards, it had nothing to compare them with: open their scans, and add to `except` the ones where something of the picture, or a crown, lies over the frame.

## By hand

More frames can be done with a little help, always with the sheet in sight.

- `--together` takes the cards given as one frame, even with only three different pictures. When their numbers are what tells them from the others, the entry gets `only`, a list of them by set, where `"296-340"` is all of these. A bonus sheet with the frames of many sets, like `mul`, needs it.
- `--within "x,y x,y x,y ..."` says where the picture ends, for a frame whose own drawing was taken for picture.
- `--anyway` writes a mold that was refused, once its sheet was seen to be clean.
- The picture in `img/molds` can be touched up in any image editor. Corners come out rounder than they are, and thin points come out short.
- `wider: 1` cuts the window one pixel into the frame. It is for frames with a black line around the art, where a thin line of old art would stay behind on scans that lie half a pixel off.

For glass, `glass-<name>.png` has white where there is glass, `zones` has the title, the type line and the text box, and `shapes` has the outline of what lies over them, like the power. Any part of the bar that is solid stays black in it. If the frame has thin lines drawn on the glass, they go in `drawn-<name>.png`, as light as each line is solid, and `ink` has their colour. `showcase-deco` has all of this.

Glass so light that it hides most of the art, with a good part of it still showing, is painted anew in its own colour, and the letters and the mana are laid on it again. `panes-<name>.png` has white where there is any of it, `painted` has a rectangle about each bar and what is printed on it, and `shapes` works as it does for glass. `showcase-daybound` has all of this. When a lot of the art shows, `falls` paints the pane in a colour that goes evenly from top to foot, `words` says where there may be letters, and `discs` has the place of the mana among the rules of each card, because pale art behind a word looks like it. `showcase-inventions` has these.

The black lines of a set symbol are lost when the bar under it is cleaned, so nothing is cleaned there. Give the symbol of the set that the frame is from to `shapes`, under the code of the set. The ones of the sets that borrow frames are in `src/core/set-symbols.js`, and `symbol` says how far from the usual place they are on a mold.

## A frame in another set

`mat`, `mom`, `mul`, `moc`, `spg`, `sld` and `plst` print the frames of older sets, each card with another one. Add the set to the entry and the numbers of its cards to `only`. They are often a little larger or smaller than in the set they come from, by five pixels or so from end to end, which is enough for the outline to be missed or for old art to stay at one end. `sizes` has how much for each set, or for one card (`"mul 163z"`), as `[sx, sy, dx, dy]`: the scale across and down, and how many pixels it goes to the right and down after that. To measure it, find four or five corners of the frame on a scan of both sets, enlarged, and draw the line through them. It is right when the score is as high as on the set it comes from. Leave out the foils with a number of their own, like `165z` in `mul`, when that number is stamped over the frame.

## Before publishing

Give the mold a name that says what it is with `--name`, and run `npm test -- tests/card-molds.test.cjs`, which checks that every mold has its pictures.

## When it says no

| What it says | What it means |
| --- | --- |
| only N different cards | It takes five with different pictures. Wait for the rest of the set, or for the promos. The site can still use a mold it has, if it fits perfectly on all of them |
| the cards have no frame in common | They look alike in outline and nothing else. Often each has its own drawing |
| the pictures are too much alike | The art of all of them is in one colour or one pattern, and passes for frame |
| there is no window in the middle of the card | The frame leaves the picture somewhere else, or the picture covers all of it |
| the words are printed on the picture itself | There is nothing behind the text but the art, and a window would take the art from around each letter |
| the picture shows through | The bars or the text box are glass, and the old art would stay behind the text |
| the picture goes over the frame | Figures step out of the window on many cards. There is no window to change |
| only N% of the edge of the window is on a line of the frame | The edge is where the pictures of these cards happened to end, and other cards may have more |
| the edge of the window is uneven | Too few cards for a clean edge, or two frames that were taken for one |
| its outline is not told from other cards | Another frame of the set has lines in the same places |
| it is only good for N of the cards | The outline is too faint on the others, or the picture goes over it |
| the site does not find its place | The outline is too faint on the scans |

These frames go into `scripts/molds/reviewed.json` with the reason and their cards, under the name `check-molds` gives them, and nobody hears of them again until they have more cards. The weekly run writes there by itself. Glass can be cleaned by `src/core/mold-glass.js`, but it takes measures of its own for each frame, as `showcase-neon` has, and the command does not make them. The section above says which.
