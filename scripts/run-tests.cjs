"use strict";

/* Runs the tests: all of them, or only the files given to it.
 *
 *   npm test
 *   npm test -- tests/seo.test.cjs
 *
 * The site is built once, and only when a test reads it (tests/built-site.cjs). The tests
 * that do not read it run meanwhile, and what the others say comes after them. That copy and
 * everything the tests write go in one folder, removed at the end whatever happens. */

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

const children = new Set();
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => children.forEach((child) => child.kill(signal)));
// `later` takes what it writes, instead of the terminal.
const run = (args, env, later) =>
  new Promise((done, failed) => {
    const child = spawn(process.execPath, args, { cwd: root, env, stdio: later ? ["ignore", "pipe", "pipe"] : "inherit" });
    children.add(child);
    if (later) for (const stream of [child.stdout, child.stderr]) stream.on("data", (text) => later.push(text));
    child.on("error", failed);
    child.on("close", (code) => (children.delete(child), done(code ?? 1)));
  });
const BUILD = "const [, root, out] = process.argv; require(root + '/scripts/build.cjs').build({ root, out })";

async function main(args) {
  const flags = args.filter((arg) => arg.startsWith("-")),
    given = args.filter((arg) => !arg.startsWith("-")),
    files = given.length
      ? given
      : fs
          .readdirSync(path.join(root, "tests"))
          .filter((name) => name.endsWith(".test.cjs"))
          .map((name) => `tests/${name}`),
    readsSite = (file) => fs.readFileSync(path.resolve(root, file), "utf8").includes("./built-site.cjs"),
    ofSite = files.filter(readsSite),
    others = files.filter((file) => !readsSite(file)),
    // A test that never ends is stopped and told by its name, and what one leaves open does not
    // hold the whole run.
    LONGEST = 5 * 60 * 1000,
    // Half of a computer somebody is using, and all of one that is only for this.
    limit = process.env.CI ? [] : [`--test-concurrency=${Math.max(1, os.availableParallelism() >> 1)}`];
  removeOld();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), PREFIX)),
    temp = path.join(dir, "temp"),
    site = path.join(dir, "site");
  try {
    fs.mkdirSync(temp);
    const env = { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp },
      said = others.length ? [] : null,
      test = (list, more, later) => run(["--test", `--test-timeout=${LONGEST}`, "--test-force-exit", ...limit, ...flags, ...list], { ...env, ...more }, later);
    const onSite = async () => (await run(["-e", BUILD, root, site], env, said)) || (await test(ofSite, { BUILT_SITE: site }, said));
    const codes = await Promise.all([others.length ? test(others) : 0, ofSite.length ? onSite() : 0]);
    if (said?.length) process.stdout.write(Buffer.concat(said));
    return Math.max(...codes);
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
