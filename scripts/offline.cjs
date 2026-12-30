"use strict";
/* What opens without a connection, and the service worker that keeps it.
 *
 * A page is kept by adding its address here. The files it names are found by reading it,
 * and so are the ones that those name: a script that loads another later on needs no line
 * of its own. */
const fs = require("node:fs"),
  path = require("node:path");
const { createHash } = require("node:crypto");

const PAGES = ["/", "/guide", "/a4-or-a3", "/custom-cards", "/play", "/play/horde-mode", "/play/solo-playtest", "/about", "/privacy", "/precons", "/precons/deck", "/decks", "/offline"];

// Too heavy, or too rarely needed, to come along: the worker keeps these when they are used.
const WHEN_USED = /^(?:covers|data|img\/molds|img\/custom-cards|img\/play|img\/rule-30cm)\b/;
// A way of playing, with its pictures: kept once somebody has played it.
const WHEN_PLAYED = /^(?:play-\w+\.|img\/modes\/)/;
// The letters of cards are named by the styles, and only a few cards need each one. A font
// that the page itself names is one of the interface.
const isLettering = (name, from) => name.startsWith("fonts/") && !from.endsWith(".html");

function versionOf({ out, langs, prefix }) {
  const all = new Set(
      fs.readdirSync(out, { recursive: true, withFileTypes: true })
        // The packed copies are the server's to send, and never an address: a download
        // manager takes one for a file that somebody wants to save.
        .filter((entry) => entry.isFile() && !entry.name.endsWith(".gz"))
        .map((entry) => path.relative(out, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/")),
    ),
    texts = new Map(),
    read = (name) => {
      if (!texts.has(name)) texts.set(name, fs.readFileSync(path.join(out, name), "utf8"));
      return texts.get(name);
    },
    used = new Set(),
    localeOf = (name) => /^locales\/([a-z]{2})\./.exec(name)?.[1];
  // Every file of the site a page is made of, whoever names it.
  function filesOf(page) {
    const found = new Set(),
      look = (from) => {
        for (const [, name] of read(from).matchAll(/["'`(=,\s]\/?([\w-][\w./-]*\.\w+)/g)) {
          if (!all.has(name) || found.has(name) || /\.(?:html|md|pdf|xml|txt|json)$/.test(name)) continue;
          if (WHEN_USED.test(name) || localeOf(name)) continue;
          if (WHEN_PLAYED.test(name)) {
            if (used.has(name)) continue;
            used.add(name);
            if (/\.css$/.test(name)) look(name);
            continue;
          }
          if (isLettering(name, from)) {
            used.add(name);
            continue;
          }
          found.add(name);
          if (/\.(?:js|css)$/.test(name)) look(name);
        }
      };
    look(page);
    return found;
  }
  const addressOf = (lang, page) => (page === "/" ? prefix(lang) || "/" : prefix(lang) + page),
    fileOf = (address) => (address === "/" ? "index.html" : `${address.slice(1)}.html`),
    files = new Set(),
    own = {},
    hash = createHash("sha256");
  for (const lang of langs) {
    const pages = PAGES.map((page) => addressOf(lang, page)),
      named = new Set();
    for (const address of pages) {
      hash.update(read(fileOf(address)));
      for (const name of filesOf(fileOf(address))) named.add(name);
    }
    own[lang] = { pages, named };
  }
  // What every language names comes with all of them; the rest, only with its own.
  for (const name of own[langs[0]].named)
    if (langs.every((lang) => own[lang].named.has(name))) files.add(name);
  const isHashed = (name) => /\.[0-9a-f]{10}\.\w+$/.test(name),
    plain = [...files].filter((name) => !isHashed(name));
  for (const name of plain) hash.update(fs.readFileSync(path.join(out, name)));
  // What draws a card that was changed, beside the letters.
  const pieces = [...all].filter((name) => name.startsWith("img/molds/")).sort(),
    ofPieces = createHash("sha256");
  for (const name of pieces) ofPieces.update(name).update(fs.readFileSync(path.join(out, name)));
  // The precons that had another address, by the name in it, which is the same in every
  // language (site/generate.cjs).
  const moved = {};
  if (all.has(".moved.json"))
    for (const [from, to] of Object.entries(JSON.parse(read(".moved.json"))))
      if (/^\/precons\/[\w-]+$/.test(from)) moved[from.slice(9)] = to.slice(9);
  const build = {
    files: [...files].filter(isHashed),
    plain,
    used: [...used].filter((name) => !files.has(name)),
    tools: {
      id: ofPieces.digest("hex").slice(0, 10),
      letters: [...used].filter((name) => name.startsWith("fonts/") && !files.has(name)),
      files: pieces,
    },
    moved,
    langs: Object.fromEntries(
      langs.map((lang) => [
        lang,
        {
          pages: own[lang].pages,
          files: [
            ...[...own[lang].named].filter((name) => !files.has(name)),
            ...[...all].filter((name) => localeOf(name) === lang && isHashed(name)),
          ],
        },
      ]),
    ),
  };
  hash.update(JSON.stringify(build));
  return { hash, build };
}

function emitWorkers({ out, emit, small, langs, prefix }) {
  const { hash, build } = versionOf({ out, langs, prefix }),
    code = small("js", ["src/offline/worker.js"]);
  build.id = hash.update(code).digest("hex").slice(0, 10);
  if (!code.includes("BUILD={}")) throw Error("worker.js has no place for its version");
  emit("sw.js", code.replace("BUILD={}", () => `BUILD=${JSON.stringify(build)}`));
  emit("sw-off.js", small("js", ["src/offline/removal.js"]));
  return build;
}

module.exports = { PAGES, emitWorkers };
