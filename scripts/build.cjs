// Builds public/ from index.html: joins and minifies the scripts and CSS it
// names, hashes the file names and writes a .gz next to each text file.
// No identifier is renamed, because the image worker uses the functions' source.
const fs = require("node:fs"),
  path = require("node:path");
const { createHash } = require("node:crypto");
const { gzipSync } = require("node:zlib");
const esbuild = require("esbuild");
const { emitWorkers } = require("./offline.cjs");

const WORKER = [
  "src/worker/page.js",
  "src/core/core.js",
  "src/core/archidekt-deck.js",
  "src/print/images.js",
  "src/app/state.js",
  "src/app/reconnect.js",
  "src/app/answers.js",
  "src/app/network.js",
  "src/app/deck-sources.js",
  "src/app/card-lookup.js",
  "src/app/translation.js",
  "src/app/translation-terms.js",
  "src/app/card-translation.js",
  "src/app/helper-cards.js",
  "src/app/card-images.js",
  "src/app/card-entry.js",
  "src/app/deck-loading.js",
  "src/print/print-ruler.js",
  "src/print/page-legend.js",
  "src/print/pdf.js",
  "src/worker/load-worker.js",
];

const LOCAL = /^(?!\/\/|[a-z][a-z0-9+.-]*:|#)/i;
const SCRIPT = /[ \t]*<script\b[^>]*\bsrc="([^"]+)"[^>]*>\s*<\/script>\r?\n?/g;
const STYLE =
  /[ \t]*<link\b(?=[^>]*\brel="stylesheet")[^>]*\bhref="([^"]+)"[^>]*>\r?\n?/g;

// "use strict" at the top of a file covers the whole script, so files with and
// without it cannot share a bundle.
const isStrict = (code) =>
  /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use strict["']/.test(code);

// Once joined, a later file's const exists (uninitialized) for the earlier ones,
// and a typeof that used to give "undefined" would throw.
function checkTypeof(files) {
  for (const [i, later] of files.entries())
    for (const [, name] of later.code.matchAll(
      /^(?:const|let|class)\s+([A-Za-z_$][\w$]*)/gm,
    ))
      for (const earlier of files.slice(0, i))
        if (
          new RegExp(`typeof ${name.replace(/\$/g, "\\$")}(?![\\w$])`).test(
            earlier.code,
          )
        )
          throw Error(
            `${earlier.name} uses typeof ${name}, declared in ${later.name}`,
          );
}

// The test sheet in each paper, with the same bytes in every build.
function testSheets(root) {
  const { jsPDF } = require(path.join(root, "vendor", "jspdf.umd.min.js")),
    { testSheet } = require(path.join(root, "src/print/print-ruler.js"));
  return [
    ["a4", 210, 297],
    ["a3", 420, 297],
  ].map(([name, w, h]) => {
    const doc = new jsPDF({ unit: "mm", format: name, orientation: w > h ? "landscape" : "portrait", compress: true });
    doc.setCreationDate(new Date(Date.UTC(2026, 11, 26)));
    doc.setFileId("0".repeat(32));
    doc.viewerPreferences({ PrintScaling: "None" });
    testSheet(doc, { w, h });
    return [name, Buffer.from(doc.output("arraybuffer"))];
  });
}

// What the search by name shows of each precon besides its name: its commander or the card that
// stands for it, its colors, the set it came with and what it is for: the format, the way it is
// played, or the product when it is only that. It is a file of its own, asked for by who
// searches, since the index is also read to know which precon a deck is.
const JAPANESE = { Standard: "スタンダード", Pioneer: "パイオニア", Modern: "モダン", Brawl: "ブロール" };
function facesOf(root) {
  const json = (name) => JSON.parse(fs.readFileSync(path.join(root, "data", name), "utf8")),
    { typeOf, modeOf } = require(path.join(root, "src/core/precon-modes.js")),
    words = JSON.parse(fs.readFileSync(path.join(root, "site/content/precon-modes.json"), "utf8")),
    { decks } = json("precons-index.json"),
    pages = json("precons-pages.json"),
    others = json("precons-modes.json"),
    fileOf = new Map(decks.map(({ name, code, fileName }) => [`${name} ${code}`, fileName])),
    sets = [],
    kinds = [],
    faces = {},
    // Those of a shelf with several products, or of none, go by the name on the box.
    kindOf = (deck) => {
      const mode = modeOf(deck),
        type = typeOf(deck);
      if (mode === "constructed") return /Pioneer|Modern|Brawl/.exec(type)?.[0] || "Standard";
      return !mode || ["sets", "starter", "special"].includes(mode) ? type : mode;
    };
  for (const deck of decks) {
    const { name, code, fileName } = deck;
    // The collector's edition is the same list, so it goes by the usual one.
    const page = pages[fileName] || pages[fileOf.get(`${name.replace(/ Collector's Edition$/, "")} ${code}`)],
      { cover, card, colors, set } = page
        ? {
            cover: page.commanders[0].id,
            card: page.commanders.map((one) => one.name.split(" // ")[0]).join(", "),
            colors: page.profile.colors.toLowerCase(),
            set: page.set,
          }
        : others[fileName];
    const kind = kindOf(deck);
    if (!sets.includes(set)) sets.push(set);
    if (!kinds.includes(kind)) kinds.push(kind);
    faces[fileName] = [cover, card, colors, sets.indexOf(set), kinds.indexOf(kind)];
  }
  const modes = Object.fromEntries(
    Object.entries(words).map(([lang, by]) => [lang, kinds.map((kind) => by[kind]?.name || (lang === "ja" && JAPANESE[kind]) || kind)]),
  );
  return JSON.stringify({ sets, modes, faces });
}

function build({ root = path.resolve(__dirname, ".."), out } = {}) {
  out ||= path.join(root, "public");
  const read = (name) => fs.readFileSync(path.join(root, name));
  fs.rmSync(out, { recursive: true, force: true });
  const emitted = [];
  const emit = (name, data) => {
    const to = path.join(out, name);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, data);
    if (/\.(html|js|css|json|svg|xml|txt|md|webmanifest)$/.test(name))
      fs.writeFileSync(`${to}.gz`, gzipSync(data, { level: 9 }));
    emitted.push(name);
  };
  const hashed = (name, data) => {
    const hash = createHash("sha256").update(data).digest("hex").slice(0, 10);
    const ext = path.extname(name);
    const result = `${name.slice(0, -ext.length)}.${hash}${ext}`;
    emit(result, data);
    return result;
  };

  // What the first paint needs comes inside the page, where the tag is.
  const small = (loader, files) =>
    esbuild.transformSync(files.map(read).join("\n"), { loader, minify: true, charset: "utf8" }).code;
  const inline = {};
  let html = read("index.html")
    .toString("utf8")
    .replace(/<script data-inline src="([^"]+)"><\/script>/g, (tag, src) => {
      inline[path.basename(src, ".js")] = small("js", [src]).trim();
      return `<script>${inline[path.basename(src, ".js")]}</script>`;
    });

  // What is only loaded when somebody opens it: each template marked so is one more
  // set of files, and the page keeps the tags that ask for them.
  const later = [];
  html = html.replace(/(<template data-later="([\w-]+)">)([\s\S]*?)(<\/template>)/g, (_, open, name, inner, close) => {
    later.push({ name, open, inner, close });
    return `<!--later:${name}-->`;
  });

  // Libraries come minified. The hashed name serves both the script tag and the
  // later loadScriptOnce("vendor/…") calls.
  const vendor = new Map();
  if (fs.existsSync(path.join(root, "vendor")))
    for (const file of fs.readdirSync(path.join(root, "vendor")))
      vendor.set(
        `vendor/${file}`,
        hashed(`vendor/${file}`, read(`vendor/${file}`)),
      );
  // Locales also load only when someone uses them.
  if (fs.existsSync(path.join(root, "src/i18n/locales")))
    for (const file of fs.readdirSync(path.join(root, "src/i18n/locales")))
      vendor.set(
        `src/i18n/locales/${file}`,
        hashed(
          `locales/${file}`,
          esbuild.transformSync(read(`src/i18n/locales/${file}`).toString("utf8"), {
            loader: "js",
            minifyWhitespace: true,
            charset: "utf8",
          }).code,
        ),
      );
  const withVendor = (code) => {
    for (const [name, result] of vendor)
      code = code.replace(
        new RegExp(`(["'\`])(?:\\./|(/))?${name.replace(/\./g, "\\.")}\\1`, "g"),
        (_, quote, root = "") => quote + root + result + quote,
      );
    return code;
  };

  const scripts = [...html.matchAll(SCRIPT)].filter((m) => LOCAL.test(m[1]));
  const groups = [];
  for (const [, src] of scripts) {
    if (vendor.has(src)) {
      groups.push({ vendor: vendor.get(src) });
      continue;
    }
    const code = read(src).toString("utf8").replace(/^﻿/, "");
    const strict = isStrict(code);
    const last = groups.at(-1);
    if (last?.files && last.strict === strict)
      last.files.push({ name: src, code });
    else groups.push({ strict, files: [{ name: src, code }] });
  }
  const tags = groups.map((group, i) => {
    let src = group.vendor;
    if (!src) {
      checkTypeof(group.files);
      const joined = group.files.map((f) => f.code).join("\n;\n");
      const { code } = esbuild.transformSync(
        (group.strict ? '"use strict";\n' : "") + joined,
        {
          loader: "js",
          minifyWhitespace: true,
          minifySyntax: true,
          charset: "utf8",
        },
      );
      src = hashed(`app${i + 1}.js`, withVendor(code));
    }
    return `    <script defer src="${src}"></script>\n`;
  });

  // What goes on loading away from the table: its own functions, in a worker.
  if (fs.existsSync(path.join(root, "src/worker"))) {
    const code = WORKER.map((name) => read(name).toString("utf8")).join("\n;\n"),
      made = esbuild.transformSync(code, {
        loader: "js",
        minifyWhitespace: true,
        minifySyntax: true,
        charset: "utf8",
        logLevel: "silent", // some functions take the place of others on purpose
      }).code;
    html = html.replace('data-worker=""', `data-worker="/${hashed("load-worker.js", withVendor(made))}"`);
  }

  // Files the CSS names (fonts, textures) get hashed names, and the page follows
  // when it names the same file.
  const cited = new Map();
  const withAssets = (css) =>
    css.replace(/url\((["']?)([^"')]+)\1\)/g, (all, quote, file) => {
      const name = file.replace(/^\//, "").replace(/\?inline$/, "");
      if (!LOCAL.test(file) || !fs.existsSync(path.join(root, name))) return all;
      // What has to be there from the first paint travels inside the stylesheet.
      if (file.endsWith("?inline"))
        return `url("data:image/svg+xml,${encodeURIComponent(read(name).toString("utf8").replace(/\s+/g, " "))
          .replace(/%(?:20|2C|2F|3A|3B|3D|28|29)/g, decodeURIComponent).replace(/[()]/g, escape)}")`;
      if (!cited.has(name)) cited.set(name, hashed(name, read(name)));
      return `url(/${cited.get(name)})`;
    });

  const styles = [...html.matchAll(STYLE)].filter((m) => LOCAL.test(m[1]));
  let styleTag = "";
  if (styles.length) {
    const css = esbuild.transformSync(
      styles.map(([, href]) => read(href).toString("utf8")).join("\n"),
      {
        loader: "css",
        minifyWhitespace: true,
        minifySyntax: true,
        charset: "utf8",
      },
    ).code;
    styleTag = `    <link rel="stylesheet" href="${hashed("style.css", withAssets(css))}">\n`;
  }

  // The style bundle replaces the first tag, and the script bundles the last one.
  let seen = 0;
  html = html.replace(STYLE, (tag, href) =>
    !LOCAL.test(href) ? tag : seen++ ? "" : styleTag,
  );
  seen = 0;
  html = html.replace(SCRIPT, (tag, src) => {
    if (!LOCAL.test(src)) return tag;
    return ++seen === scripts.length ? tags.join("") : "";
  });

  for (const { name, open, inner, close } of later) {
    const files = (tag) => [...inner.matchAll(tag)].map(([, file]) => ({ name: file, code: read(file).toString("utf8") }));
    const css = files(STYLE),
      js = files(SCRIPT);
    checkTypeof(js);
    const style = esbuild.transformSync(css.map(({ code }) => code).join("\n"), { loader: "css", minifyWhitespace: true, minifySyntax: true, charset: "utf8" }).code,
      script = esbuild.transformSync(js.map(({ code }) => code).join("\n;\n"), { loader: "js", minifyWhitespace: true, minifySyntax: true, charset: "utf8" }).code,
      tags = [
        css.length ? `      <link rel="stylesheet" href="${hashed(`${name}.css`, withAssets(style))}">\n` : "",
        `      <script defer src="${hashed(`${name}.js`, withVendor(script))}"></script>\n`,
      ];
    const once = (tag) => () => tag.splice(0).join("");
    const body = inner.replace(STYLE, once([tags[0]])).replace(SCRIPT, once([tags[1]])).replace(/\n\s+/g, "\n");
    html = html.replace(`<!--later:${name}-->`, () => open + body + close);
  }

  for (const [name, result] of cited)
    html = html.replaceAll(`"/${name}"`, `"/${result}"`);

  // Anything else the page names (images, icons) is copied as is.
  for (const [, file] of html.matchAll(/\b(?:src|href)="([^"?#]+)"/g))
    if (
      LOCAL.test(file) &&
      !emitted.includes(file) &&
      fs.existsSync(path.join(root, file)) &&
      fs.statSync(path.join(root, file)).isFile()
    )
      emit(file, read(file));

  if (fs.existsSync(path.join(root, "img/molds")))
    for (const file of fs.readdirSync(path.join(root, "img/molds")))
      emit(`img/molds/${file}`, read(`img/molds/${file}`));

  // The cards of the horde go with the page that can bring it to the table.
  const lists = ["precons-index.json", "precons-signatures.json"];
  if (later.some(({ name }) => name === "play-horde")) lists.push("horde-zombies.json");
  for (const file of lists)
    emit(`data/${file}`, read(`data/${file}`));
  // The site writes these with what the page of each deck says (site/generate.cjs).
  const hasPages = fs.existsSync(path.join(root, "site", "generate.cjs"));
  if (!hasPages)
    for (const file of fs.readdirSync(path.join(root, "data", "precons")))
      emit(`data/precons/${file}`, read(`data/precons/${file}`));

  // The test sheet ships ready: it works without JavaScript and in every
  // language, since it only has numbers.
  if (fs.existsSync(path.join(root, "src/print/print-ruler.js")))
    for (const [name, data] of testSheets(root)) emit(`files/test-sheet-${name}.pdf`, data);

  // Only the real project has the search pages. Tests build fragments of it.
  if (hasPages) {
    emit("data/precons-faces.json", facesOf(root));
    html = html.replace('data-keeper=""', 'data-keeper="/sw.js"');
    const css = small("css", ["site/pages.css"]);
    const js = small("js", ["src/ui/theme.js", "src/ui/fold.js", "src/usage/usage.js", "src/app/reconnect.js", "src/ui/loads-runner.js", "src/offline/limits.js", "src/offline/keep-site.js", "site/page.js"]);
    require(path.join(root, "site", "generate.cjs")).generate({
      root,
      emit,
      hashed,
      html,
      // The pages wear the app's stylesheet too.
      css: [styleTag.match(/href="([^"]+)"/)[1], hashed("pages.css", withAssets(css))],
      js: hashed("page.js", js),
      inline: { slots: inline.slots + inline.passage, privacy: inline.privacy, loads: inline.loads + "\n" + inline["loads-notice"] },
      fonts: Object.fromEntries([...cited].filter(([name]) => name.startsWith("fonts/"))),
      // The page of a deck, from a precon or from the community.
      deckView: {
        css: hashed("deck-view.css", withAssets(small("css", ["src/ui/card-views.css", "site/deck-view.css"]))),
        js: hashed(
          "deck-view.js",
          small("js", [
            "src/core/card-symbols.js",
            "src/core/card-facts.js",
            "src/core/deck-math.js",
            "src/ui/card-views.js",
            "site/deck-view.js",
          ]),
        ),
        precon: hashed("precon-deck.js", small("js", ["site/precon-deck.js"])),
      },
      finder: {
        css: hashed("decks.css", small("css", ["site/decks.css"])),
        js: hashed(
          "decks.js",
          small("js", [
            "site/decks-words.js",
            "src/core/card-suggestions.js",
            "src/core/archidekt-deck.js",
            "src/ui/screens.js",
            "src/ui/field-list.js",
            "src/app/card-search.js",
            "src/ui/found-cards.js",
            "site/decks.js",
          ]),
        ),
      },
      play: {
        css: hashed("start-play.css", small("css", ["src/styles/deck-field.css", "site/play.css"])),
        js: hashed("start-play.js", small("js", ["src/core/core.js", "src/core/import-detect.js", "src/core/play-decks.js", "src/core/card-symbols.js", "src/ui/precon-face.js", "src/core/deck-field.js", "site/play.js"])),
      },
      stats: {
        css: hashed("stats.css", small("css", ["site/stats.css"])),
        js: hashed("stats.js", small("js", ["site/stats.js"])),
      },
      locales: Object.fromEntries(
        [...vendor]
          .filter(([name]) => name.startsWith("src/i18n/locales/"))
          .map(([name, result]) => [path.basename(name, ".js"), result]),
      ),
    });
    const { LANGUAGES } = require(path.join(root, "site", "config.cjs"));
    emitWorkers({ out, emit, small, langs: Object.keys(LANGUAGES), prefix: (lang) => LANGUAGES[lang].prefix });
  } else emit("index.html", html);
  return emitted;
}

module.exports = { build, testSheets };

if (require.main === module)
  console.log(`Built ${build().length} static assets in public/`);
