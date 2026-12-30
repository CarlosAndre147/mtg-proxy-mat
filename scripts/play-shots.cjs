"use strict";
/* The pictures of the game on the pages of the ways to play (img/play, site/play.cjs).
 *
 *   npm run build
 *   PLAYWRIGHT=/path/to/playwright-core node scripts/play-shots.cjs [ways] [languages]
 *   npm run build
 *
 * A game is played once for a computer and once for a phone, always with the same cards, and
 * the table keeps it. Then it is opened in each language and photographed. Run it again when
 * the table changes its looks. With `horde` or `solo` and with `pt,ja` it makes only those. */
const { chromium } = require(process.env.PLAYWRIGHT || "playwright-core"),
  sharp = require("sharp"),
  fs = require("node:fs"),
  path = require("node:path"),
  { createHash } = require("node:crypto");
const { createApp } = require("../server/app.cjs"),
  { LANGUAGES } = require("../site/config.cjs"),
  { WAYS } = require("../site/play.cjs");

const root = path.join(__dirname, ".."),
  OUT = path.join(root, "img/play"),
  KEPT = path.join(root, ".data/play-shots"), // what Scryfall answered, so that it is asked once
  DECK = "CallingAllAngels_FDC",
  SHAPES = {
    wide: { context: { viewport: { width: 1280, height: 800 } }, quality: 68 },
    tall: { context: { viewport: { width: 390, height: 620 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, quality: 58 },
  };
const [ways = WAYS.map((way) => way.mode).join(), langs = Object.keys(LANGUAGES).join()] = process.argv.slice(2),
  wait = (ms) => new Promise((done) => setTimeout(done, ms));

// The same luck every time.
function sameLuck() {
  let at = 7;
  const next = () => {
    at = (at + 0x6d2b79f5) | 0;
    let n = Math.imul(at ^ (at >>> 15), 1 | at);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
  const own = crypto.getRandomValues.bind(crypto);
  Math.random = next;
  crypto.getRandomValues = (list) =>
    list instanceof Uint32Array && list.length === 1 ? ((list[0] = (next() * 4294967296) >>> 0), list) : own(list);
  localStorage.setItem("proxy-mat-privacy", JSON.stringify({ choice: "no" }));
}

// Runs in the page: a few turns with angels on the table.
async function play(mode) {
  const wait = (ms) => new Promise((done) => setTimeout(done, ms)),
    zones = () => PlayUI.game.seats[0].zones,
    nameOf = (id) => PlayMoves.faceOf(id).name,
    find = (name) => [...zones().hand, ...zones().library].find((id) => nameOf(id) === name),
    act = async (action) => {
      PlayUI.act(action);
      await calm();
    },
    move = (ids, zone) => act({ type: "move", ids: ids.filter((id) => id != null), zone });
  // Nothing moves by itself any more: the horde has played, or waits for the person.
  async function calm() {
    let last = "";
    for (let same = 0, i = 0; same < 4 && i < 200; i++) {
      await wait(200);
      const now = PlayUI.record.at + document.querySelector("#play-next").textContent + PlayUI.isBusy();
      same = now === last && !PlayUI.isBusy() ? same + 1 : 0;
      last = now;
    }
  }
  document.querySelector("#play-keep").click();
  await calm();
  await move([...zones().library.filter((id) => nameOf(id) === "Plains").slice(0, 5), find("Sol Ring")], "battlefield");
  await move(["Bishop of Wings", "Youthful Valkyrie", "Angel of Vitality", "Vanguard Seraph", ...(mode === "solo" ? ["Lyra Dawnbringer"] : [])].map(find), "battlefield");
  await move(zones().hand.filter((id) => !/^(Plains|Lyra Dawnbringer)$/.test(nameOf(id))).slice(0, 6), "library");
  await move([zones().command[0]], "battlefield");
  const last = mode === "horde" ? 8 : 5;
  for (let i = 0; i < 30 && !(PlayUI.game.turn >= last && (mode === "solo" || PlayUI.game.horde.combat)); i++) {
    const button = document.querySelector("#play-pass:not([hidden]), #play-pass[hidden] + #play-next");
    // The horde waits for a card to be thrown away: the first that it takes.
    if (button.disabled) [...zones().hand, ...zones().battlefield].find((id) => PlayModes.main(id));
    else button.click();
    await calm();
  }
  if (mode === "solo") {
    const field = zones().battlefield;
    await move(["Swords to Plowshares", "Inspiring Overseer"].map(find), "graveyard");
    await act({ type: "count", ids: [field.find((id) => nameOf(id) === "Youthful Valkyrie")], kind: "+1/+1", by: 2 });
    await act({ type: "tap", ids: field.filter((id) => nameOf(id) === "Plains").slice(0, 3) });
  }
}
// Two of the angels are put in front of what attacks, by the gesture a person would make.
async function block(page, isTouch) {
  for (const [name, n] of [["Vanguard Seraph", 0], ["Bishop of Wings", 1]]) {
    const at = await page.evaluate(
      ([name, n]) => {
        PlayModes.main(PlayUI.game.seats[0].zones.battlefield.find((id) => PlayMoves.faceOf(id).name === name));
        const box = PlayStage.item(PlayUI.game.horde.combat.attackers[n]).el.getBoundingClientRect();
        return [box.x + box.width / 2, box.y + box.height / 2];
      },
      [name, n],
    );
    await wait(300);
    await (isTouch ? page.touchscreen.tap(...at) : page.mouse.click(...at));
    await wait(500);
  }
  if (!isTouch) await page.mouse.move(4, 300);
}

async function keepAnswers(context) {
  let turn = Promise.resolve();
  await context.route(/scryfall/, async (route) => {
    const asked = route.request(),
      file = path.join(KEPT, createHash("sha1").update(asked.method() + asked.url() + (asked.postData() || "")).digest("hex"));
    if (!fs.existsSync(`${file}.json`)) {
      if (/api\.scryfall/.test(asked.url())) await (turn = turn.then(() => wait(500)));
      try {
        const answer = await route.fetch(),
          body = await answer.body();
        if (!answer.ok()) return await route.fulfill({ response: answer, body });
        fs.writeFileSync(file, body);
        fs.writeFileSync(`${file}.json`, JSON.stringify({ status: answer.status(), headers: answer.headers() }));
      } catch {
        return route.abort().catch(() => {});
      }
    }
    await route.fulfill({ ...JSON.parse(fs.readFileSync(`${file}.json`, "utf8")), body: fs.readFileSync(file) }).catch(() => {});
  });
}
// The game is chosen before it is played: this is the button of a new one, or of the one that
// was left.
const enter = async (page, button) => {
  await page.locator(button).and(page.locator(":enabled")).click({ timeout: 90_000 });
  await opened(page);
};
const opened = (page) =>
  page.waitForFunction(() => window.PlayUI?.isOpen() && !PlayUI.isBusy(), null, { timeout: 90_000 }).then(() => wait(2500));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(KEPT, { recursive: true });
  // Copies that are packed already are taken by download managers, and the pages come without them.
  for (const name of fs.readdirSync(path.join(root, "public"), { recursive: true }))
    if (name.endsWith(".gz")) fs.rmSync(path.join(root, "public", name));
  const app = createApp({ root: path.join(root, "public"), dataDir: KEPT, cards: { update: false }, browse: { warm: false } });
  await new Promise((done) => app.server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${app.server.address().port}`,
    browser = await chromium.launch({ channel: process.env.CHANNEL || "chrome" });
  try {
    for (const mode of ways.split(","))
      for (const [shape, { context: options, quality }] of Object.entries(SHAPES)) {
        const context = await browser.newContext({ ...options, locale: "en-US" });
        await keepAnswers(context);
        await context.addInitScript(sameLuck);
        const first = await context.newPage();
        await first.goto(`${base}/#precon=${DECK}&play=${mode}`);
        await enter(first, "#play-start");
        await first.evaluate(play, mode);
        // The table keeps a game a moment after the last action.
        await wait(1500);
        // The deck is only being played, not on the table: the address says which one it is.
        const deck = await first.evaluate(() => new URLSearchParams(location.hash.slice(1)).get("deck"));
        await first.close();
        for (const lang of langs.split(",")) {
          const page = await context.newPage();
          await page.goto(`${base}${LANGUAGES[lang].prefix || "/"}#play&deck=${deck}`);
          await enter(page, "#play-resume");
          if (mode === "horde") await block(page, shape === "tall");
          await page.evaluate(() => PlayNote.close());
          await wait(800);
          const file = path.join(OUT, `${mode}-${lang}-${shape}.webp`);
          await sharp(await page.screenshot()).webp({ quality, effort: 6, smartSubsample: true }).toFile(file);
          console.log(path.relative(root, file), fs.statSync(file).size);
          await page.close();
        }
        await context.close();
      }
  } finally {
    await browser.close();
    app.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
