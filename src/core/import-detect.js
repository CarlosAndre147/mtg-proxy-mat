/* What was written in the field that takes decks: links, a list, the name of a precon or
 * a link to shared decks. The table (ui/import-ui.js) and the pages of the ways to play
 * (site/play.js) read it the same way. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports,
    api = factory(node ? require("./core.js") : root.ProxyCore);
  if (node) module.exports = api;
  else root.ImportDetect = api;
})(globalThis, function (C) {
  "use strict";
  const SITE =
    /^(?:https?:\/\/)?(?:[\w-]+\.)*(archidekt\.com|cubecobra\.com|mtgtop8\.com|moxfield\.com)(?:[/?#]\S*)?$/i;
  const SHARE = /^(?:https?:\/\/\S*|\/?)#(?:[^\s]*&)?(?:share|d)=[\w-]+\S*$/i;
  const HEADER =
    /^(commander|commanders|companion|companions|deck|mainboard|maindeck|main|sideboard|side|sb|considering|maybeboard):?$/i;
  const QUANTITY = /^(SB:\s*)?\d+x?\s+\S/i;
  const isUrl = (word) => /^https?:\/\//i.test(word) || SITE.test(word);

  function detectImport(text) {
    const lines = String(text || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const found = {
      kind: "empty",
      links: [],
      moxfield: [],
      unsupported: [],
      entries: [],
      cards: 0,
      ignored: 0,
      text: "",
      name: "",
      share: "",
    };
    if (!lines.length) return found;
    const share = lines.find((line) => SHARE.test(line));
    if (share) return { ...found, kind: "share", share };
    const rest = [],
      kept = []; // with the blank lines, that tell the commander apart
    for (const line of String(text).split(/\r?\n/).map((one) => one.trim())) {
      if (!line) {
        if (kept.at(-1)) kept.push("");
        continue;
      }
      const words = line.split(/\s+/);
      if (!words.every(isUrl)) {
        rest.push(line);
        kept.push(line);
        continue;
      }
      for (const word of words) {
        const link = /^https?:\/\//i.test(word) ? word : "https://" + word;
        const site = word.match(SITE)?.[1]?.toLowerCase();
        const list = !site
          ? found.unsupported
          : site === "moxfield.com"
            ? found.moxfield
            : found.links;
        if (!list.includes(link)) list.push(link);
      }
    }
    if (!rest.length) return { ...found, kind: "links" };
    found.text = kept.join("\n").trim();
    found.entries = C.parseList(found.text);
    found.cards = found.entries.reduce((n, e) => n + e.qty, 0);
    if (
      lines.length === 1 &&
      !found.entries.length &&
      !QUANTITY.test(rest[0])
    )
      return { ...found, kind: "name", name: rest[0] };
    found.ignored = rest.filter(
      (line) =>
        !line.startsWith("//") && !HEADER.test(line) && !QUANTITY.test(line),
    ).length;
    return { ...found, kind: "list" };
  }

  // Opening a shared link takes its line out of the field and nothing else.
  function withoutLine(text, line) {
    const lines = String(text).split(/\r?\n/);
    const at = lines.findIndex((l) => l.trim() === line);
    if (at >= 0) lines.splice(at, 1);
    return lines.join("\n").trim() ? lines.join("\n") : "";
  }

  // "Use as a card from the list": lines without a quantity get one copy.
  function asCardLines(text) {
    return (
      String(text)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) =>
          HEADER.test(line) || QUANTITY.test(line) || isUrl(line)
            ? line
            : "1 " + line,
        )
        .join("\n") + "\n"
    );
  }

  return { detectImport, asCardLines, withoutLine };
});
