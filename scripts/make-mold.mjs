// Makes the molds of a set whose frames the site does not know (docs/card-frames.md):
//   node scripts/make-mold.mjs khm                       every frame of the set without one
//   node scripts/make-mold.mjs khm --filter "is:showcase cn>=285"   only what a search finds
//   node scripts/make-mold.mjs sld/1567 sld/1568 sld/1569            a list of cards
// --together takes the given cards as one frame, whatever their paint, and --anyway writes a
// mold that was refused, for one whose sheet was looked at and is clean.
// --within "x,y x,y x,y ..." is for a frame whose own drawing is taken for picture, and says
// where the picture ends. --name <name> names the first one, --dry writes the sheets and nothing else, and
// --report <file> also leaves what it found there, for scripts/new-frames.mjs.
//
// It finds which cards share a frame, compares them to tell the frame from the picture, and
// tries the mold on them and on other cards. A good one goes into img/molds and
// core/molds-showcase.js; for the rest it says what is wrong. Every one leaves a sheet to
// look at in work/molds/sheets.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { HEIGHT, WIDTH, agreeOn, designsOf, maskOf, pictureOf } from "./molds/measure.mjs";
import {
  edgeOnLines,
  farBetween,
  glassIn,
  isAsNeeded,
  isUnderWords,
  leastScore,
  looseIn,
  needsOf,
  offPanes,
  raggedness,
  strangersOn,
} from "./molds/judge.mjs";
import { addEntry, addSet } from "./molds/entry.mjs";
import { OutOfReach, readScans, search, sidesOf } from "./molds/scryfall.mjs";
import { writeSheet } from "./molds/sheet.mjs";
import { CardMold, PICTURES, ShowcaseMolds, loadMold, moldOf, needsMold, withAlpha } from "./molds/site.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url)),
  SHOWCASES = `${ROOT}src/core/molds-showcase.js`,
  SHEETS = `${ROOT}work/molds/sheets/`,
  // Fewer than these say too little of what is frame and what only happens to be alike.
  LEAST_CARDS = 5,
  // Of the cards of a frame, how many a mold has to be good for.
  LEAST_KEPT = 0.75;

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    filter: { type: "string" },
    name: { type: "string" },
    dry: { type: "boolean" },
    together: { type: "boolean" },
    anyway: { type: "boolean" },
    within: { type: "string" },
    report: { type: "string" },
  },
});
if (!positionals.length) {
  console.error(
    'Usage: node scripts/make-mold.mjs <set | set/number ...> [--filter <search>] [--name <name>] [--together] [--anyway] [--within "x,y x,y ..."] [--dry] [--report <file>]',
  );
  process.exit(2);
}

const cards = positionals.filter((one) => one.includes("/")).map((one) => one.toLowerCase().split("/")),
  sets = [
    ...new Set([
      ...positionals.filter((one) => !one.includes("/")).map((one) => one.toLowerCase()),
      ...cards.map(([set]) => set),
    ]),
  ];

const say = (text) => console.log(text),
  numbers = (scans) => [...new Set(scans.map(({ print }) => print.collector_number))].join(" "),
  found = [],
  note = (group, what) => found.push({ set: group[0].print.set, cards: numbers(group), ...what });

// Where a mold lies on each scan and with what score.
const looks = new Map();
function lookAt(scan) {
  const look = looks.get(scan.key) ?? CardMold.edgesOf(withAlpha(scan.rgb));
  looks.delete(scan.key);
  looks.set(scan.key, look);
  // They take five megabytes each, and a set may have two thousand cards.
  if (looks.size > 400) looks.delete(looks.keys().next().value);
  return look;
}
function tryOn(mold, scans) {
  return scans.map((scan) => {
    const place = CardMold.find(lookAt(scan), mold, scan.print);
    return { scan, place, score: place.score };
  });
}

// The least score for the good cards of a frame. A card with a figure over the frame may have
// all its lines and as good a score as any: a few of those are left out by their numbers.
function leastOf(good, bad, rest) {
  const scores = (tried) => tried.map(({ score }) => score),
    least = leastScore(scores(good), scores([...bad, ...rest])),
    count = good.length + bad.length;
  if (least?.kept >= count * 0.9 || !bad.length) return least;
  const other = leastScore(scores(good), scores(rest));
  if (!other || other.kept <= (least?.kept ?? 0)) return least;
  const except = [
    ...new Set(bad.filter(({ score }) => score >= other.accept).map(({ scan }) => scan.print.collector_number)),
  ];
  return { ...other, ...(except.length && { except }) };
}

// Whether another card has all the lines of a frame, and no mold or one that hardly fits: it
// is a card of it that was not taken for one.
const usualOf = (tried) => Math.max(0.88, Math.min(...tried.map(({ score }) => score)));
const isOfTheFrame = ({ scan, score }, usual) => score >= usual && !(scan.mold?.score > score - 0.1);

// What is wrong with a mold on the cards of its frame, or how to use it.
function judge(mold, picture, agreed, group, rivals) {
  const strangers = strangersOn(
    agreed,
    picture,
    mold.mask.map((value) => value / 255),
  );
  let best;
  // Most sets lie in one place on their scans, and some need a closer look.
  for (const more of [{ hold: 0.04 }, { snug: true }]) {
    const tried = { ...mold, ...more },
      own = tryOn(tried, group).map((one, n) => {
        const [dx, dy] = agreed.scans[n].place;
        return {
          ...one,
          over: strangers[n].count > 0,
          alone: strangers[n].partners < 2,
          astray: Math.abs(one.place.dx - dx) > 1.2 || Math.abs(one.place.dy - dy) > 1.2,
        };
      }),
      good = own.filter((one) => !one.over && !one.astray),
      bad = own.filter((one) => one.over || one.astray),
      usual = usualOf(good),
      // The site takes the mold with the best score, so a card with a better one is no rival.
      rest = tryOn(tried, rivals).filter(
        (one) => !(one.scan.mold?.score > one.score + 0.02) && !isOfTheFrame(one, usual),
      ),
      least = leastOf(good, bad, rest),
      // The ones with a figure over the frame are left out by their numbers, and are nothing
      // against the mold as long as there are enough of the others.
      out = least?.except ? own.length - good.length - bad.filter(({ score }) => score < least.accept).length : 0,
      kept = least && countOf(good.map(({ scan }) => scan)) >= LEAST_CARDS ? least.kept / (own.length - out) : 0;
    if (!best || kept > best.kept + 0.05)
      best = {
        mold: { ...tried, accept: least?.accept, ...(least?.except && { except: least.except }) },
        ...{ more, own, good, bad, rest, least, kept },
      };
  }
  const { own, good, bad, rest, least, kept } = best;
  if (kept >= LEAST_KEPT) return best;
  const over = own.filter((one) => one.over).length,
    astray = own.filter((one) => one.astray && !one.over).length,
    close = rest.toSorted((a, b) => b.score - a.score)[0];
  best.why =
    over > own.length * (1 - LEAST_KEPT)
      ? `the picture goes over the frame on ${over} of ${own.length} cards`
      : astray > own.length * (1 - LEAST_KEPT)
        ? `the site does not find its place on ${astray} of ${own.length} cards`
        : bad.length > own.length * (1 - LEAST_KEPT)
          ? `the picture goes over the frame, or the site does not find its place, on ${bad.length} of ${own.length} cards`
          : close && close.score >= Math.max(0, ...bad.map(({ score }) => score))
            ? `its outline is not told from other cards: ${close.scan.print.set} ${close.scan.print.collector_number} has ${close.score.toFixed(2)}, and its own from ${Math.min(...good.map(({ score }) => score)).toFixed(2)}`
            : `it is only good for ${Math.round(kept * own.length)} of ${own.length} cards: the picture goes over the frame on ${over}, and the others have the same score`;
  return best;
}

const closest = (tried, where) => {
  const best = tried.toSorted((a, b) => b.score - a.score)[0];
  return best
    ? `the closest ${where} is ${best.scan.print.set} ${best.scan.print.collector_number} with ${best.score.toFixed(2)}`
    : `there is no other ${where} to take for it`;
};

// What the scans of a frame say of its window, or why they say nothing.
function measure(group, least = options.together ? 3 : LEAST_CARDS) {
  const pictures = countOf(group);
  if (pictures < least) return { why: `only ${pictures} different cards, and it takes ${least}` };
  const agreed = agreeOn(group);
  if (!agreed) return { why: "the cards have no frame in common" };
  const picture = pictureOf(agreed.shares);
  if (!picture) return { why: "the pictures are too much alike to be told from the frame" };
  let mask = maskOf(picture, agreed.lines);
  if (!mask) return { why: "there is no window in the middle of the card" };
  // The faint parts are of the window when it is cleaner with them.
  const wider = maskOf(picture, agreed.lines, { faint: true });
  if (raggedness(wider) < raggedness(mask) && edgeOnLines(wider, agreed.lines) >= edgeOnLines(mask, agreed.lines))
    mask = wider;
  return { agreed, picture, mask: offPanes(withinBounds(mask)) };
}

const bounds = options.within?.split(" ").map((point) => point.split(",").map(Number));
function withinBounds(mask) {
  if (!bounds) return mask;
  // A pixel is inside when a line from it crosses the shape an odd number of times.
  const isInside = (x, y) =>
    bounds.reduce((inside, [ax, ay], n) => {
      const [bx, by] = bounds.at(n - 1);
      return ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay) ? !inside : inside;
    }, false);
  return mask.map((value, i) => value && (isInside((i % WIDTH) + 0.5, Math.floor(i / WIDTH) + 0.5) ? value : 0));
}

const bytesOf = (mask) => Uint8Array.from(mask, (value) => Math.round(value * 255));
const countOf = (group) => new Set(group.map((scan) => scan.name)).size;

const setOf = ([scan]) => scan.print.set,
  // Each card is only compared with the ones of its own group.
  join = (own) => own.flatMap((group, n) => group.map((scan) => ({ ...scan, colour: `${n}` })));

// Some sets have a drawing for a few cards each, all around one window. Too few to tell
// where it is by themselves, they do it together: each is only compared with its own.
function together(groups) {
  const small = groups.filter((group) => countOf(group) >= 3 && countOf(group) < LEAST_CARDS),
    rest = groups.filter((group) => !small.includes(group)),
    pools = [];
  for (const group of small) {
    const { mask } = measure(group, 3),
      pool =
        mask &&
        pools.find((one) => one.mask && setOf(one.groups[0]) === setOf(group) && farBetween(one.mask, mask) < 9000);
    if (pool) pool.groups.push(group);
    else pools.push({ mask, groups: [group] });
  }
  // The window of a few cards may come out too rough to see that it is the same one.
  for (const pool of pools.filter((one) => one.groups.length > 1)) {
    const { mask } = measure(join(pool.groups));
    if (!mask) continue;
    const mold = { mask: bytesOf(mask), hold: 0.04 },
      least = Math.min(...tryOn(mold, pool.groups.flat()).map(({ score }) => score));
    for (const other of pools)
      if (
        other.groups.length === 1 &&
        setOf(other.groups[0]) === setOf(pool.groups[0]) &&
        tryOn(mold, other.groups[0]).every(({ score }) => score >= least)
      )
        pool.groups.push(...other.groups.splice(0));
  }
  return [
    ...rest,
    ...pools.filter((pool) => pool.groups.length).map(({ groups: own }) => (own.length > 1 ? join(own) : own[0])),
  ].sort((a, b) => b.length - a.length);
}

// Whether the edge is on the lines of a frame, as a wrong window would gather any card.
const ON_LINES = 0.88,
  isSound = ({ why, mask, agreed }) =>
    !why && !isUnderWords(mask) && looseIn(mask) <= 5 && edgeOnLines(mask, agreed.lines) >= ON_LINES;

// The colours of a frame are often taken for frames of their own. The ones where a mold finds
// its lines as well as on its own cards are measured with them, and leave the list.
function gather(first, measured, groups) {
  const own = [first];
  if (!isSound(measured)) return { group: first, measured };
  for (let turn = 0; turn < 4 && !measured.why; turn++) {
    const mold = { mask: bytesOf(measured.mask), hold: 0.04 },
      scoresOn = (scans) => tryOn(mold, scans).map(({ score }) => score),
      // A few cards of a frame may have a figure over its lines.
      least = scoresOn(own.flat()).toSorted((a, b) => a - b)[Math.floor(own.flat().length * 0.1)],
      // A darker paint makes its lines fainter: then the window has to be the same.
      isSame = (group) => {
        const other = measure(group);
        return isSound(other) && farBetween(other.mask, measured.mask) <= 1000;
      },
      more = groups.filter((group) => {
        if (setOf(group) !== setOf(first)) return false;
        const low = scoresOn(group).toSorted((a, b) => a - b)[Math.floor(group.length * (1 - LEAST_KEPT))];
        return low >= least || (low >= 0.85 && isSame(group));
      });
    if (!more.length) break;
    const next = measure(join([...own, ...more]));
    if (next.why) break;
    measured = next;
    own.push(...more);
    for (const group of more) groups.splice(groups.indexOf(group), 1);
  }
  return { group: own.length > 1 ? join(own) : first, measured };
}

// The panes where the picture is seen behind the words.
const glassOf = ({ agreed, mask }) =>
  Object.entries(glassIn(agreed, mask))
    .filter(([, far]) => far > 5)
    .map(([pane]) => pane);

const windowOf = (mold) => mold.mask.map((value) => (value > 127 ? 1 : 0));

// Which of these molds have the window that was measured, but for a line of the frame.
async function sameWindow(mask, names) {
  const same = new Set();
  for (const name of names) if (farBetween(mask, windowOf(await loadMold(name))) <= 300) same.add(name);
  return same;
}

// A frame of another set that comes back: its mold does for this one too, if the window is
// the same one. A good score only says that there are lines where the mold has its own, so
// with too few cards to measure the window it has to be nearly perfect on all of them.
const PERFECT = 0.97;
async function known(group, others, measured) {
  const { set } = group[0].print,
    panes = measured.why ? [] : glassOf(measured);
  for (const [name, { sets: own, needs }] of Object.entries(ShowcaseMolds.MOLDS)) {
    const mold = await loadMold(name),
      fits = (scans) => tryOn(mold, scans).filter(({ place, scan }) => CardMold.fits(place, mold, lookAt(scan))),
      fitting = fits(group);
    if (fitting.length < group.length * LEAST_KEPT || (panes.length && !mold.glass)) continue;
    if (
      measured.why
        ? fitting.length < group.length || fitting.some(({ score }) => score < PERFECT)
        : farBetween(measured.mask, windowOf(mold), 1.5) > 300
    )
      continue;
    if (own.includes(set) || !fitting.every(({ scan }) => isAsNeeded(scan.print, needs))) continue;
    const usual = usualOf(fitting),
      rivals = fits(others.filter(({ print }) => print.set === set && isAsNeeded(print, needs)));
    if (rivals.some((one) => !isOfTheFrame(one, usual))) continue;
    return { name, mold, fitting };
  }
  return null;
}

// The cards of its frame that the site will take a mold for.
const takenBy = ({ own, mold: { accept, except = [] } }) =>
  own.filter(({ score, scan }) => score >= accept && !except.includes(scan.print.collector_number));

// The cards with a clearly worse score than the ones a mold is good for, if those are enough.
const strangersTo = ({ own, mold: { accept } }) => {
  const [mine, strays] = [true, false].map((is) =>
    own.filter(({ score }) => score >= accept === is).map(({ scan }) => scan),
  );
  return countOf(mine) >= LEAST_CARDS ? strays : [];
};

// The sheet of a frame that is refused has the name of its first card.
const refusedSheet = ([{ print }]) => `no-${print.set}-${print.collector_number.replace(/\W/g, "_")}`;

async function make(group, rivals, name, measured) {
  const { agreed, picture, mask } = measured,
    mold = { mask: bytesOf(mask) },
    uneven = raggedness(mask),
    lined = edgeOnLines(mask, agreed.lines),
    glass = glassOf(measured),
    first = judge(mold, picture, agreed, group, rivals),
    // Given by hand, the numbers of the cards may tell them from the others.
    byNumber = options.together && !(first.least?.kept === group.length),
    verdict = byNumber ? judge(mold, picture, agreed, group, []) : first;
  const refusal = verdict.why;
  if (looseIn(mask) > 5 || isUnderWords(mask)) verdict.why = "the words are printed on the picture itself";
  else if (glass.length) verdict.why = `the picture shows through the ${glass.join(" and the ")}`;
  if (!verdict.why && lined < ON_LINES)
    verdict.why = `only ${Math.round(lined * 100)}% of the edge of the window is on a line of the frame`;
  // A drawing with points and teeth is on the lines of the frame, and any half of the cards
  // has the same ones. What is there by chance is not.
  if (!verdict.why && uneven > (lined > 0.95 ? 10 : 4) && !(lined > 0.95 && isSteady(group)))
    verdict.why = `the edge of the window is uneven (${uneven.toFixed(1)}), the cards are too few or too different`;
  if (options.anyway && verdict.why && verdict.least) {
    say(`  ${verdict.why}, and it goes in anyway`);
    verdict.why = null;
  }
  await writeSheet(
    `${SHEETS}${verdict.why ? refusedSheet(group) : name}.jpg`,
    `${verdict.why ? "no mold" : name}: ${verdict.why || `accept ${verdict.mold.accept}, good for ${verdict.least.kept} of ${group.length}, others up to ${Math.max(0, ...verdict.rest.map(({ score }) => score)).toFixed(2)}`}`,
    (verdict.why ? verdict.own : takenBy(verdict)).toSorted((a, b) => a.score - b.score),
    verdict.mold,
  );
  return {
    ...verdict,
    byNumber,
    // Some cards may be of another frame, and the rest may do without them.
    strays: verdict.why && verdict.why === refusal && verdict.least ? strangersTo(verdict) : [],
    mask: mold.mask,
    shape: `${Math.round(lined * 100)}% of its edge is on a line, with ${uneven.toFixed(1)} of unevenness`,
  };
}

// Whether half of the cards show the same window as the other half.
function isSteady(group) {
  const names = [...new Set(group.map(({ name }) => name))],
    halves = [0, 1].map((odd) => measure(group.filter(({ name }) => names.indexOf(name) % 2 === odd)).mask);
  return halves.every(Boolean) && farBetween(...halves, 1.5) < 1000;
}

// The groups that are left, without the cards that a mold fits: finishes of one frame may
// have been taken for frames of their own.
const withoutFitting = (mold, groups) =>
  groups
    .map((rest) => {
      const fitting = new Set(
        tryOn(mold, rest)
          .filter(({ score }) => score >= mold.accept)
          .map(({ scan }) => scan),
      );
      if (fitting.size) say(`  and fits ${numbers([...fitting])}`);
      return rest.filter((scan) => !fitting.has(scan));
    })
    .filter((rest) => rest.length);

const taken = new Set(Object.keys(ShowcaseMolds.MOLDS));
function freeName(wanted) {
  for (let n = 1; ; n++) {
    const name = `showcase-${wanted}${n > 1 ? `-${n}` : ""}`;
    if (!taken.has(name)) return name;
  }
}

async function run() {
  // One search for each set brings the cards of the frame and the ones to tell it from.
  const prints = [];
  for (const set of sets) prints.push(...(await search(`e:${set} game:paper lang:en`, { pages: 20 })));
  const wanted = options.filter
      ? new Set(
          (
            await search(`(${sets.map((set) => `e:${set}`).join(" or ")}) game:paper lang:en ${options.filter}`, {
              pages: 20,
            })
          ).map(({ id }) => id),
        )
      : null,
    listed = new Set(cards.map(([set, number]) => `${set}/${number}`)),
    all = await readScans(prints.flatMap(sidesOf).filter(needsMold)),
    left = [];
  for (const scan of all) {
    scan.mold = await moldOf(scan);
    if (!scan.mold) left.push(scan);
  }
  const chosen = left.filter(
    ({ print }) =>
      (!wanted || wanted.has(print.id)) &&
      (!listed.size || listed.has(`${print.set}/${print.collector_number.toLowerCase()}`)),
  );
  say(
    `${sets.join(", ")}: ${all.length} sides need a mold, ${all.length - left.length} have one, ${chosen.length} to look at`,
  );
  if (!chosen.length) return;

  // Cards of other showcase frames. The site does not try a mold on another set, so these
  // only say how much the outline is worth by itself.
  const elsewhere = (
      await search(
        `(${Object.values(ShowcaseMolds.MOLDS)
          .map(({ sets: [set] }) => `e:${set}`)
          .join(" or ")}) is:showcase game:paper lang:en`,
        { pages: 8, keep: 30 * 24 * 60 * 60 * 1000 },
      )
    )
      .filter(({ set }) => !sets.includes(set))
      .flatMap(sidesOf)
      .filter(needsMold),
    foreign = await readScans(elsewhere.filter((_, n) => n % Math.ceil(elsewhere.length / 60) === 0));

  let groups = options.together ? [chosen] : together(designsOf(chosen).map((group) => group.map((i) => chosen[i])));
  // The ones with a clear window first, as they may gather some of the others.
  const sound = groups.filter((group) => isSound(measure(group)));
  groups = [...sound, ...groups.filter((group) => !sound.includes(group))];
  while (groups.length) {
    const first = groups.shift(),
      { group, measured } = gather(first, measure(first), groups),
      { set } = group[0].print,
      others = all.filter((scan) => !group.some(({ key }) => key === scan.key) && scan.print.set === set),
      needs = needsOf(
        group.map(({ print }) => print),
        others.map(({ print }) => print),
      ),
      // The site only tries it on these.
      tried = others.filter(({ print }) => isAsNeeded(print, needs));
    say(`\n${group.length} alike: ${numbers(group)}`);
    const back = await known(group, others, measured);
    if (back) {
      say(`  the frame of ${back.name}, which fits ${back.fitting.length}`);
      await writeSheet(
        `${SHEETS}${set}-${back.name}.jpg`,
        `${back.name} on ${set}`,
        back.fitting.toSorted((a, b) => a.score - b.score),
        back.mold,
      );
      if (!options.dry) await writeFile(SHOWCASES, addSet(await readFile(SHOWCASES, "utf8"), back.name, set));
      note(
        back.fitting.map(({ scan }) => scan),
        { mold: back.name, again: true, sheet: `${set}-${back.name}` },
      );
      groups = withoutFitting(back.mold, groups);
      continue;
    }
    if (measured.why) {
      say(`  no mold: ${measured.why}`);
      note(group, { why: measured.why });
      continue;
    }
    // Some of them have a mold with this very window, which may well take the other.
    const same = await sameWindow(measured.mask, new Set(tried.map(({ mold }) => mold?.name).filter(Boolean))),
      rivals = tried.filter(({ mold }) => !same.has(mold?.name));
    const name = freeName(options.name || set),
      made = await make(group, rivals, name, measured);
    if (made.why) {
      say(`  no mold: ${made.why}`);
      say(`  ${made.shape}`);
      if (made.strays.length) {
        say(`  once more without ${numbers(made.strays)}`);
        groups.unshift(
          group.filter((scan) => !made.strays.includes(scan)),
          made.strays,
        );
        continue;
      }
      note(group, { why: made.why, sheet: refusedSheet(group) });
      continue;
    }
    taken.add(name);
    const good = takenBy(made).map(({ scan }) => scan),
      // A stray card that it does not fit has nothing to say of what the frame needs.
      own = needsOf(
        good.map(({ print }) => print),
        others.map(({ print }) => print),
      ),
      entry = {
        sets: [set],
        ...(made.byNumber ? { only: { [set]: numbers(good).split(" ") } } : Object.keys(own).length && { needs: own }),
        accept: made.mold.accept,
        ...(made.mold.snug && { snug: true }),
        ...(made.mold.except && !made.byNumber && { except: made.mold.except }),
      };
    say(`  ${name}: ${JSON.stringify(entry)}`);
    say(`  ${made.shape}`);
    say(
      `  good for ${made.least.kept} of ${group.length}. ${closest(made.rest, "of the set")}, and ${closest(tryOn(made.mold, foreign), "of other sets")}`,
    );
    const alone = takenBy(made).filter((one) => one.alone);
    if (alone.length)
      say(
        `  look at ${numbers(alone.map(({ scan }) => scan))}, too different from the rest to tell a figure over the frame`,
      );
    if (!options.dry) {
      await sharp(made.mask, { raw: { width: WIDTH, height: HEIGHT, channels: 1 } })
        .png({ compressionLevel: 9 })
        .toFile(`${PICTURES}${name}.png`);
      await writeFile(SHOWCASES, addEntry(await readFile(SHOWCASES, "utf8"), name, entry));
    }
    note(good, { mold: name, sheet: name });
    groups = withoutFitting(made.mold, groups);
  }
  say(`\nThe sheets are in ${SHEETS}`);
}

try {
  await run();
  if (options.report) await writeFile(options.report, JSON.stringify(found, null, 2));
} catch (error) {
  if (!(error instanceof OutOfReach)) throw error;
  console.error(error.message);
  process.exitCode = 3;
}
