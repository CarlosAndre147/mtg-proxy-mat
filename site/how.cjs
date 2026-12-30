"use strict";
// How a precon plays: five paragraphs kept in content/how-guides, in English and Portuguese.
// The page of the deck has them folded, so its list stays near. A page in another language
// has none, for nobody to find half of it in theirs. Card names come between [[ and ]].
const fs = require("node:fs"),
  path = require("node:path");
const WORDS = require("./content/how.json");

const folder = path.join(__dirname, "content", "how-guides"),
  guides = Object.fromEntries(
    fs
      .readdirSync(folder)
      .filter((file) => file.endsWith(".json"))
      .map((file) => [file.slice(0, -5), JSON.parse(fs.readFileSync(path.join(folder, file), "utf8"))]),
  );
const guideOf = (lang, id) => (WORDS[lang] && guides[id]?.[lang]) || null;
const pieces = (text) =>
  text
    .split(/(\[\[[^\]]+\]\])/)
    .filter(Boolean)
    .map((part) => (part.startsWith("[[") ? { card: part.slice(2, -2) } : { text: part }));

// `cardOf(name)` is the button that opens the card, already written, or its name alone.
function section(lang, id, { esc, cardOf }) {
  const guide = guideOf(lang, id);
  if (!guide) return "";
  const paragraphs = guide
    .map((text) => `<p>${pieces(text).map((part) => (part.card ? cardOf(part.card) : esc(part.text))).join("")}</p>`)
    .join("\n");
  return `<section class="set how"><details><summary><h2>${esc(WORDS[lang].title)}</h2></summary>
${paragraphs}
<p class="how-source">${esc(WORDS[lang].source)}</p></details></section>`;
}
// The same in Markdown, for who reads the page without its frame.
const markdown = (lang, id) => {
  const guide = guideOf(lang, id);
  return guide
    ? [`## ${WORDS[lang].title}`, ...guide.map((text) => text.replace(/\[\[|\]\]/g, "")), WORDS[lang].source].join("\n\n")
    : "";
};

module.exports = { guides, pieces, section, markdown };
