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

// What to say of the kinds of frame that no mold is good for: { text, news }. `reviewed`
// has the ones somebody looked at, with the reason they were left as they are, and one
// with fewer than `least` cards is too little to make a mold of.
export function report(kinds, reviewed, least) {
  const missing = kinds.filter(({ without }) => without > 0),
    cards = (count) => `${count} ${count === 1 ? "card" : "cards"}`,
    line = ({ look, name, without, sides }) =>
      `  ${look} (${name}): ${without === sides.length ? cards(without) : `about ${without} of ${cards(sides.length)}`}, such as ${some(
        sides.map(({ print }) => print.collector_number),
        3,
      ).join(", ")}`,
    news = missing.filter(({ look, without }) => !(look in reviewed) && without >= least),
    few = missing.filter(({ look, without }) => !(look in reviewed) && without < least),
    known = missing.filter(({ look }) => look in reviewed),
    parts = [];
  if (news.length) parts.push(`New frames without a mold:\n${news.map(line).join("\n")}`);
  if (few.length) parts.push(`Too few cards to make one yet:\n${few.map(line).join("\n")}`);
  if (known.length)
    parts.push(
      `Left without one on purpose:\n${known.map((kind) => `${line(kind)}. ${reviewed[kind.look]}`).join("\n")}`,
    );
  if (!news.length) parts.unshift("No new frame without a mold.");
  return { text: parts.join("\n\n"), news: news.length };
}
