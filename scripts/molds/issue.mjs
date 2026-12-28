// The issue that says which frames the weekly run made and which ones it refused. The list
// goes in it a second time, where only the next run sees it, so that it can add to it.

const MARK = "new-frames";

// Names come from outside, and a pipe or a mention would do something in the issue.
const plain = (text) =>
  String(text)
    .replace(/[|`<>[\]*_\\]/g, " ")
    .replaceAll("@", "")
    .replace(/\s+/g, " ")
    .trim();
const cardsIn = (cards) => {
  const all = cards.split(" ");
  return `${all.length} ${all.length === 1 ? "card" : "cards"}, such as ${all.slice(0, 3).map(plain).join(", ")}`;
};

// A bracket in an address would end the link.
const inLink = (text) => encodeURIComponent(text).replaceAll("(", "%28").replaceAll(")", "%29");

// What a body of before says: { made, refused }, or null when it is another issue.
export function readIssue(body) {
  const data = body?.match(new RegExp(`<!-- ${MARK} (.*?) -->`))?.[1];
  try {
    return data ? JSON.parse(Buffer.from(data, "base64").toString("utf8")) : null;
  } catch {
    return null;
  }
}

// `made` are { set, name, mold, again, cards, sheet } and `refused` { look, name, count, why,
// sheet }, with the address of each sheet. The later ones go over the ones of `before`, and
// the pull request closes the issue once it has a `number`.
export function writeIssue({ made, refused, before, repository, branch, number }) {
  const later = (all, key) => [...new Map(all.map((one) => [key(one), one])).values()],
    list = {
      made: later([...(before?.made ?? []), ...made], ({ set, mold }) => `${set} ${mold}`),
      refused: later([...(before?.refused ?? []), ...refused], ({ look }) => look),
    },
    parts = [];
  if (list.made.length) {
    const link = `https://github.com/${repository}/compare/main...${branch}?expand=1&title=${inLink("feat(molds): frames of the new sets")}${number ? `&body=${inLink(`Closes #${number}.`)}` : ""}`;
    parts.push(
      `## Ready to go in\n\n**[Open the pull request](${link})**\n\nThe pink is where the new picture goes. No old picture should be left beside it, and it should not go into the lines of the frame.`,
      ...list.made.map(
        ({ name, set, mold, again, cards, sheet }) =>
          `### ${plain(name)} (${plain(set)})\n\n${cardsIn(cards)}. ${again ? `It is the frame of \`${plain(mold)}\`, which the site has` : `The mold is \`${plain(mold)}\``}.\n\n![Sheet of ${plain(mold)}](${sheet})`,
      ),
    );
  }
  if (list.refused.length)
    parts.push(
      `## Left without a window\n\nOn these a custom picture can only cover the whole card. They are looked at again when they have more cards, and there is nothing to do about them.\n\n| Frame | Set | Cards | Why |\n| --- | --- | --- | --- |\n${list.refused
        .map(
          ({ look, name, count, why, sheet }) =>
            `| ${plain(look)} | ${plain(name)} | ${count} | ${plain(why)}${sheet ? ` ([sheet](${sheet}))` : ""} |`,
        )
        .join("\n")}`,
    );
  parts.push(`<!-- ${MARK} ${Buffer.from(JSON.stringify(list)).toString("base64")} -->`);
  const count = list.made.length;
  return {
    title: count ? `${count} new ${count === 1 ? "frame" : "frames"} to look at` : "New frames without a window",
    body: parts.join("\n\n"),
  };
}
