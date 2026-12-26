// Monta public/ a partir do index.html: junta e reduz os scripts e o CSS que
// ele cita, põe o hash do conteúdo no nome e deixa um .gz ao lado de cada texto.
// Nenhum identificador é renomeado: o worker de imagem usa o código das funções.
const fs = require("node:fs"),
  path = require("node:path");
const { createHash } = require("node:crypto");
const { gzipSync } = require("node:zlib");
const esbuild = require("esbuild");

const LOCAL = /^(?!\/\/|[a-z][a-z0-9+.-]*:|#)/i;
const SCRIPT = /[ \t]*<script\b[^>]*\bsrc="([^"]+)"[^>]*>\s*<\/script>\r?\n?/g;
const STYLE =
  /[ \t]*<link\b(?=[^>]*\brel="stylesheet")[^>]*\bhref="([^"]+)"[^>]*>\r?\n?/g;

// "use strict" no começo do arquivo vale para o script inteiro, então arquivos
// com e sem a diretiva não podem ir para o mesmo pacote.
const isStrict = (code) =>
  /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use strict["']/.test(code);

// Juntos, um const de um arquivo posterior passa a existir (sem valor) para os
// anteriores, e um typeof que antes dava "undefined" estouraria.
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
            `${earlier.name} usa typeof ${name}, declarado em ${later.name}`,
          );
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

  let html = read("index.html").toString("utf8");

  // Bibliotecas já vêm reduzidas. O nome com hash vale tanto para a tag quanto
  // para quem carrega depois, por loadScriptOnce("vendor/…").
  const vendor = new Map();
  if (fs.existsSync(path.join(root, "vendor")))
    for (const file of fs.readdirSync(path.join(root, "vendor")))
      vendor.set(
        `vendor/${file}`,
        hashed(`vendor/${file}`, read(`vendor/${file}`)),
      );
  // Os idiomas também só carregam quando alguém usa.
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
        new RegExp(`(["'\`])(?:\\./)?${name.replace(/\./g, "\\.")}\\1`, "g"),
        `$1${result}$1`,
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

  // O que o CSS cita (fontes, texturas) vai com o hash no nome, e a página que
  // cita o mesmo arquivo passa a citar esse nome.
  const cited = new Map();
  const withAssets = (css) =>
    css.replace(/url\((["']?)([^"')]+)\1\)/g, (all, quote, file) => {
      const name = file.replace(/^\//, "");
      if (!LOCAL.test(file) || !fs.existsSync(path.join(root, name))) return all;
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

  // O pacote entra no lugar da primeira tag, e os scripts no lugar da última.
  let seen = 0;
  html = html.replace(STYLE, (tag, href) =>
    !LOCAL.test(href) ? tag : seen++ ? "" : styleTag,
  );
  seen = 0;
  html = html.replace(SCRIPT, (tag, src) => {
    if (!LOCAL.test(src)) return tag;
    return ++seen === scripts.length ? tags.join("") : "";
  });

  for (const [name, result] of cited)
    html = html.replaceAll(`"/${name}"`, `"/${result}"`);

  // O que mais a página cita (imagens, ícones) vai como está.
  for (const [, file] of html.matchAll(/\b(?:src|href)="([^"?#]+)"/g))
    if (
      LOCAL.test(file) &&
      !emitted.includes(file) &&
      fs.existsSync(path.join(root, file)) &&
      fs.statSync(path.join(root, file)).isFile()
    )
      emit(file, read(file));

  for (const file of ["precons-index.json", "precons-signatures.json"])
    emit(`data/${file}`, read(`data/${file}`));
  for (const file of fs.readdirSync(path.join(root, "data", "precons")))
    emit(`data/precons/${file}`, read(`data/precons/${file}`));

  // A folha de teste sai pronta: serve a quem está sem JavaScript e a qualquer
  // idioma, porque só tem números.
  if (fs.existsSync(path.join(root, "src/print/print-ruler.js"))) {
    const { jsPDF } = require(path.join(root, "vendor", "jspdf.umd.min.js"));
    const { testSheet } = require(path.join(root, "src/print/print-ruler.js"));
    for (const [name, w, h] of [
      ["a4", 210, 297],
      ["a3", 420, 297],
    ]) {
      const doc = new jsPDF({ unit: "mm", format: name, orientation: w > h ? "landscape" : "portrait", compress: true });
      // O mesmo arquivo em toda montagem.
      doc.setCreationDate(new Date(Date.UTC(2026, 11, 26)));
      doc.setFileId("0".repeat(32));
      testSheet(doc, { w, h });
      emit(`files/test-sheet-${name}.pdf`, Buffer.from(doc.output("arraybuffer")));
    }
  }

  // Só o projeto de verdade tem as páginas de busca; os testes montam pedaços.
  if (fs.existsSync(path.join(root, "site", "generate.cjs"))) {
    const css = esbuild.transformSync(read("site/pages.css").toString("utf8"), {
      loader: "css",
      minify: true,
      charset: "utf8",
    }).code;
    const js = esbuild.transformSync(["src/ui/theme.js", "src/ui/fold.js", "src/usage/privacy.js", "src/usage/usage.js", "site/page.js"].map(read).join("\n"), {
      minify: true,
      charset: "utf8",
    }).code;
    require(path.join(root, "site", "generate.cjs")).gerar({
      root,
      emit,
      html,
      // O estilo do app também veste as páginas.
      css: [styleTag.match(/href="([^"]+)"/)[1], hashed("paginas.css", withAssets(css))],
      js: hashed("pagina.js", js),
      idiomas: Object.fromEntries(
        [...vendor]
          .filter(([name]) => name.startsWith("src/i18n/locales/"))
          .map(([name, result]) => [path.basename(name, ".js"), result]),
      ),
    });
  } else emit("index.html", html);
  return emitted;
}

module.exports = { build };

if (require.main === module)
  console.log(`Built ${build().length} static assets in public/`);
