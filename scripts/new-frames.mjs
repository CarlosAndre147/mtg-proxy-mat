// The weekly run of .github/workflows/new-frames.yml: makes molds for the frames of recent
// sets that have none, and leaves them on a branch and in an issue for somebody to look at.
//   node scripts/new-frames.mjs             writes the molds and what was refused, and stops there
//   node scripts/new-frames.mjs --dry       writes nothing but the sheets and the issue, in work/molds
//   node scripts/new-frames.mjs --publish   as the workflow does, with the branch and the issue
// It never touches main. A frame that was refused is only tried again when it has more cards.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = fileURLToPath(new URL("../", import.meta.url)),
  WORK = `${ROOT}work/molds/`,
  REFUSED = "scripts/molds/reviewed.json",
  BRANCH = "new-frames",
  // The sheets have a branch of their own, which is never merged.
  SHEETS = "new-frames-sheets",
  BOT = "41898282+github-actions[bot]@users.noreply.github.com";

const { values: options } = parseArgs({
  options: {
    days: { type: "string", default: "90" },
    dry: { type: "boolean" },
    publish: { type: "boolean" },
  },
});

const git = (args, more) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", ...more }).trim(),
  gh = (args, input) => execFileSync("gh", args, { cwd: ROOT, encoding: "utf8", input }).trim(),
  works = (...args) => spawnSync("git", args, { cwd: ROOT, stdio: "ignore" }).status === 0;

// The sets that have a mold on one commit and not on another.
function setsMade(from, to) {
  const [before, after] = [from, to].map((commit) => {
    const module = { exports: {} };
    new Function("module", git(["show", `${commit}:src/core/molds-showcase.js`]))(module);
    return module.exports.MOLDS;
  });
  return new Set(
    Object.entries(after).flatMap(([name, { sets }]) => sets.filter((set) => !before[name]?.sets.includes(set))),
  );
}

// The branch of the weeks before, on top of main as it is now: what it has is not made twice.
function openBranch() {
  git(["config", "user.name", "github-actions[bot]"]);
  git(["config", "user.email", BOT]);
  const main = git(["rev-parse", "HEAD"]);
  if (!works("fetch", "origin", `+refs/heads/${BRANCH}:refs/remotes/origin/${BRANCH}`)) {
    git(["checkout", "-B", BRANCH]);
    return { main, remembered: {} };
  }
  const old = `origin/${BRANCH}`,
    remembered = JSON.parse(git(["show", `${old}:${REFUSED}`]));
  git(["checkout", "-B", BRANCH, old]);
  if (!works("rebase", main)) {
    works("rebase", "--abort");
    const others = git(["log", "--format=%ae", `${main}..${old}`])
      .split("\n")
      .filter((email) => email && email !== BOT);
    if (others.length)
      throw Error(`${BRANCH} has changes made by hand that no longer fit main. Merge it or delete it.`);
    // Its molds are made again, so the frames of those sets are as if nobody had seen them.
    const again = setsMade(main, old);
    git(["checkout", "-B", BRANCH, main]);
    return {
      main,
      remembered: Object.fromEntries(Object.entries(remembered).filter(([look]) => !again.has(look.split(" ")[0]))),
    };
  }
  return { main, remembered };
}

const { main, remembered } = options.publish ? openBranch() : { remembered: {} };

// Only now, as they read the molds of the branch.
const { LEAST_CARDS, REVIEWED, findKinds, readReviewed } = await import("./molds/check.mjs"),
  { report, whyOf, withRefused } = await import("./molds/frames.mjs"),
  { readIssue, writeIssue } = await import("./molds/issue.mjs"),
  { OutOfReach } = await import("./molds/scryfall.mjs");

// Null when Scryfall does not answer now nor in ten minutes: next week is soon enough.
async function patiently(work) {
  for (let attempt = 0; ; attempt++)
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof OutOfReach)) throw error;
      console.log(`Scryfall is out of reach: ${error.message}`);
      if (attempt || !options.publish) return null;
      await new Promise((resolve) => setTimeout(resolve, 10 * 60 * 1000));
    }
}

// What make-mold finds for the kinds of one set, or null when it could not see their scans.
async function makeMolds(set, kinds) {
  const file = `${WORK}found-${set}.json`,
    cards = [...new Set(kinds.flatMap(({ sides }) => sides.map(({ print }) => `${set}/${print.collector_number}`)))];
  await rm(file, { force: true });
  const { status } = spawnSync(
    process.execPath,
    ["scripts/make-mold.mjs", ...cards, "--report", file, ...(options.dry ? ["--dry"] : [])],
    { cwd: ROOT, stdio: "inherit" },
  );
  if (status === 3) return null;
  if (status) throw Error(`make-mold ended with ${status} for ${set}`);
  return existsSync(file) ? JSON.parse(await readFile(file, "utf8")) : [];
}

// Adds the sheets to their branch without checking it out, and says where each one is.
function publishSheets(names) {
  const env = { ...process.env, GIT_INDEX_FILE: `${WORK}sheets.index` },
    parent =
      works("fetch", "origin", `+refs/heads/${SHEETS}:refs/remotes/origin/${SHEETS}`) &&
      git(["rev-parse", `origin/${SHEETS}`]),
    folder = new Date().toISOString().slice(0, 10);
  git(["read-tree", ...(parent ? [parent] : ["--empty"])], { env });
  for (const name of names) {
    const blob = git(["hash-object", "-w", `${WORK}sheets/${name}.jpg`]);
    git(["update-index", "--add", "--cacheinfo", `100644,${blob},${folder}/${name}.jpg`], { env });
  }
  const tree = git(["write-tree"], { env }),
    commit = git(["commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", `Sheets of ${folder}`]);
  git(["push", "origin", `${commit}:refs/heads/${SHEETS}`]);
  return (name) => `https://raw.githubusercontent.com/${process.env.GITHUB_REPOSITORY}/${commit}/${folder}/${name}.jpg`;
}

// The open issue of the weeks before, if there is one.
const openIssue = () =>
  JSON.parse(gh(["issue", "list", "--state", "open", "--limit", "200", "--json", "number,body,author"]))
    .filter(({ author }) => /github-actions/.test(author.login))
    .map(({ number, body }) => ({ number, list: readIssue(body) }))
    .find(({ list }) => list);

async function run() {
  const seen = await patiently(() => findKinds({ days: Number(options.days) }));
  if (!seen) return;
  const reviewed = withRefused({ ...remembered, ...(await readReviewed()) }, []),
    { text, news } = report(seen.kinds, reviewed, LEAST_CARDS);
  console.log(`${seen.title}\n\n${text}\n`);
  if (!news.length) return;

  const made = [],
    refused = [];
  for (const set of new Set(news.map((kind) => kind.set))) {
    const kinds = news.filter((kind) => kind.set === set),
      own = await patiently(() => makeMolds(set, kinds));
    if (!own) continue;
    for (const one of own) if (one.mold) made.push({ ...one, name: kinds[0].name });
    for (const kind of kinds) {
      const why = whyOf(kind, own),
        first = own.find(
          (one) =>
            one.why &&
            one.sheet &&
            kind.sides.some(({ print }) => one.cards.split(" ").includes(print.collector_number)),
        );
      refused.push({
        kind,
        why: why ?? "The site has a window for nearly all of them",
        // Not a word about the ones that were refused before and still are.
        quiet: !why || kind.look in reviewed,
        sheet: first?.sheet,
      });
    }
  }
  const all = withRefused(reviewed, refused);
  if (!options.dry) await writeFile(REVIEWED, `${JSON.stringify(all, null, 2)}\n`);

  const told = refused.filter(({ quiet }) => !quiet),
    list = (sheetOf) => ({
      made: made.map((one) => ({ ...one, sheet: sheetOf(one.sheet) })),
      refused: told.map(({ kind, why, sheet }) => ({
        look: kind.look,
        name: kind.name,
        count: kind.sides.length,
        why,
        sheet: sheet && sheetOf(sheet),
      })),
    }),
    place = { repository: process.env.GITHUB_REPOSITORY || "owner/repository", branch: BRANCH };
  if (!options.publish) {
    const { title, body } = writeIssue({ ...list((name) => `sheets/${name}.jpg`), ...place });
    await mkdir(WORK, { recursive: true });
    await writeFile(`${WORK}issue.md`, `# ${title}\n\n${body}\n`);
    console.log(`\n${title}: ${WORK}issue.md`);
    return;
  }

  // Red when they fail: something is wrong with the command, and nothing goes out.
  if (made.length) execFileSync(process.execPath, ["scripts/run-tests.cjs"], { cwd: ROOT, stdio: "inherit" });
  const waiting = git(["rev-list", "--count", `${main}..HEAD`]) !== "0";
  git(["add", "img/molds", "src/core/molds-showcase.js", REFUSED]);
  if (!works("diff", "--cached", "--quiet")) {
    const names = [...new Set(made.map(({ set }) => set))].join(", ");
    git(["commit", "-m", names ? `feat(molds): new frames of ${names}` : "chore(molds): frames that get no window"]);
    git(["push", "--force-with-lease", "origin", BRANCH]);
  }
  if (!made.length && !told.length) return;

  const sheets = [...new Set([...made, ...told].map(({ sheet }) => sheet).filter(Boolean))],
    sheetOf = sheets.length ? publishSheets(sheets) : null,
    open = openIssue(),
    listed = list(sheetOf);
  // Once the branch is merged, what an issue says is done.
  if (open && !waiting) gh(["issue", "close", String(open.number)]);
  const before = open && waiting ? open : null,
    first = writeIssue({ ...listed, ...place, before: before?.list, number: before?.number });
  if (before) {
    gh(["issue", "edit", String(before.number), "--title", first.title, "--body-file", "-"], first.body);
    gh(["issue", "comment", String(before.number), "--body", "There is more in the list above since this week."]);
    return;
  }
  const owner = process.env.GITHUB_REPOSITORY.split("/")[0],
    number = gh(["issue", "create", "--title", first.title, "--assignee", owner, "--body-file", "-"], first.body)
      .split("/")
      .pop();
  if (made.length)
    // Now that it has a number, merging can close it.
    gh(["issue", "edit", number, "--body-file", "-"], writeIssue({ ...listed, ...place, number }).body);
  // With no frame to look at there is nothing to do, and it is only for whoever wants to know.
  else gh(["issue", "close", number]);
}

await run();
