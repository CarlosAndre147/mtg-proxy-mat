// What a set prints, put together by how it looks to Scryfall: one line for each kind of
// frame, with how many of its cards the site can open a window on.

const EFFECTS = ["showcase", "extendedart", "inverted", "etched", "shatteredglass"];

// The kind of frame of an edition, as a name that stays the same from week to week.
export const lookOf = (print) =>
  [
    print.set,
    ...EFFECTS.filter((effect) => print.frame_effects?.includes(effect)),
    print.border_color === "borderless" && "borderless",
    print.full_art && "full art",
    print.border_color !== "black" && print.border_color !== "borderless" && `${print.border_color} border`,
  ]
    .filter(Boolean)
    .join(" ");

// The sides by kind of frame: { look, set, name, sides }, the kinds with more cards first.
export function looksIn(sides) {
  const kinds = new Map();
  for (const side of sides) {
    const look = lookOf(side.print);
    if (!kinds.has(look)) kinds.set(look, { look, set: side.print.set, name: side.print.set_name, sides: [] });
    kinds.get(look).sides.push(side);
  }
  return [...kinds.values()].sort((a, b) => b.sides.length - a.sides.length || a.look.localeCompare(b.look));
}

// A few of a list, from one end to the other.
export const some = (list, count) =>
  list.length <= count
    ? [...list]
    : Array.from({ length: count }, (_, n) => list[Math.floor(((n + 0.5) * list.length) / count)]);

const numbersOf = ({ sides }) => [...new Set(sides.map(({ print }) => print.collector_number))];

// Whether a kind has cards that were not there when somebody, or the weekly run, refused it.
export const hasGrown = (kind, reviewed) => {
  const known = new Set(reviewed[kind.look]?.cards.split(" "));
  return numbersOf(kind).some((number) => !known.has(number));
};

// What to say of the kinds of frame that no mold is good for: { text, news }. `reviewed` has
// the ones that were refused, as { cards, why } by look, and one with fewer than `least`
// cards is too little to make a mold of.
export function report(kinds, reviewed, least) {
  const missing = kinds.filter(({ without }) => without > 0),
    cards = (count) => `${count} ${count === 1 ? "card" : "cards"}`,
    line = ({ look, name, without, sides }) =>
      `  ${look} (${name}): ${without === sides.length ? cards(without) : `about ${without} of ${cards(sides.length)}`}, such as ${some(
        sides.map(({ print }) => print.collector_number),
        3,
      ).join(", ")}`,
    known = missing.filter((kind) => !hasGrown(kind, reviewed)),
    rest = missing.filter((kind) => !known.includes(kind)),
    news = rest.filter(({ without }) => without >= least),
    few = rest.filter(({ without }) => without < least),
    parts = [];
  if (news.length) parts.push(`New frames without a mold:\n${news.map(line).join("\n")}`);
  if (few.length) parts.push(`Too few cards to make one yet:\n${few.map(line).join("\n")}`);
  if (known.length)
    parts.push(
      `Left without one on purpose:\n${known.map((kind) => `${line(kind)}. ${reviewed[kind.look].why}`).join("\n")}`,
    );
  if (!news.length) parts.unshift("No new frame without a mold.");
  return { text: parts.join("\n\n"), news };
}

// Why a kind got no mold, from what make-mold found of each group of its cards: the reason
// of most of them, and that the rest had others.
export function whyOf(kind, found) {
  const own = new Set(numbersOf(kind)),
    counts = new Map();
  for (const { set, cards, why } of found) {
    if (!why || set !== kind.set) continue;
    const count = cards.split(" ").filter((number) => own.has(number)).length,
      reason = why
        .replace(/^only \d+ different cards.*/, "too few cards for each drawing")
        .replace(/ on \d+ of \d+ cards$/, "");
    if (count) counts.set(reason, (counts.get(reason) || 0) + count);
  }
  const [first, ...others] = [...counts].sort((a, b) => b[1] - a[1]);
  if (!first) return null;
  const why = first[0][0].toUpperCase() + first[0].slice(1);
  return others.length
    ? `${why}, and other reasons on ${others.reduce((sum, [, count]) => sum + count, 0)} of the cards`
    : why;
}

// The refused kinds with these added, in order. The cards of before stay, as an old one is out of the last
// days and may come back into them.
export function withRefused(reviewed, refused) {
  const all = { ...reviewed };
  for (const { kind, why } of refused)
    all[kind.look] = {
      cards: [...new Set([...(all[kind.look]?.cards.split(" ") ?? []), ...numbersOf(kind)])].join(" "),
      why,
    };
  return Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)));
}
