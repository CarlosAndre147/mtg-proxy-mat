"use strict";

/* Runs the tests: all of them, or only the files given to it.
 *
 *   npm test
 *   npm test -- tests/seo.test.cjs
 *
 * The site is built once, and only when a test reads it (tests/built-site.cjs). That copy
 * and everything the tests write go in one folder, removed at the end whatever happens. */

const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { spawn } = require("node:child_process");

const root = path.resolve(__dirname, ".."),
  PREFIX = "proxy-mat-tests-",
  DAY = 24 * 60 * 60 * 1000;

const remove = (dir) => {
  try {
    // Windows holds a file for a moment after the process that had it open is gone.
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch (error) {
    console.error(`${dir} is still there: ${error.message}`);
  }
};

// Runs that were killed had no chance to clean up.
function removeOld() {
  for (const name of fs.readdirSync(os.tmpdir())) {
    if (!name.startsWith(PREFIX)) continue;
    const dir = path.join(os.tmpdir(), name);
    if (Date.now() - (fs.statSync(dir, { throwIfNoEntry: false })?.mtimeMs ?? Infinity) > DAY) remove(dir);
  }
}

const run = (args, env) =>
  new Promise((done, failed) => {
    const child = spawn(process.execPath, args, { cwd: root, env, stdio: "inherit" });
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => child.kill(signal));
    child.on("error", failed);
    child.on("close", (code) => done(code ?? 1));
  });

async function main(args) {
  const flags = args.filter((arg) => arg.startsWith("-")),
    given = args.filter((arg) => !arg.startsWith("-")),
    files = given.length
      ? given
      : fs
          .readdirSync(path.join(root, "tests"))
          .filter((name) => name.endsWith(".test.cjs"))
          .map((name) => `tests/${name}`),
    readsSite = files.some((file) => fs.readFileSync(path.resolve(root, file), "utf8").includes("./built-site.cjs"));
  removeOld();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), PREFIX)),
    temp = path.join(dir, "temp"),
    site = path.join(dir, "site");
  try {
    fs.mkdirSync(temp);
    if (readsSite) require("./build.cjs").build({ root, out: site });
    return await run(["--test", ...flags, ...files], {
      ...process.env,
      TMPDIR: temp,
      TEMP: temp,
      TMP: temp,
      ...(readsSite && { BUILT_SITE: site }),
    });
  } finally {
    remove(dir);
  }
}

main(process.argv.slice(2)).then(
  (code) => (process.exitCode = code),
  (error) => {
    console.error(error);
    process.exitCode = 1;
  },
);
