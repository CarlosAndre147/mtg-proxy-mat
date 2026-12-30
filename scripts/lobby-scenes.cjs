"use strict";
/* The pictures on the mats of the table before a game (img/lobby, src/styles/play-lobby.css).
 *
 *   PLAYWRIGHT=/path/to/playwright-core node scripts/lobby-scenes.cjs [folder]
 *
 * Each one is a table laid by hand with the cards, the mats and the styles of the game: a
 * hand and a few angels for who plays alone, the horde coming over the graveyard, and the
 * opponents of a race on their lanes. Each one has another for when the ghost goes along, with a
 * card of it pointing at one of the angels. `tall` is for
 * the mats side by side and `wide` for a phone, where they are one under the other. The slip
 * of paper covers the foot of them, so what matters is at the top. */
const { chromium } = require(process.env.PLAYWRIGHT || "playwright-core"),
  sharp = require("sharp"),
  fs = require("node:fs"),
  path = require("node:path"),
  { createHash } = require("node:crypto");

const root = path.join(__dirname, ".."),
  OUT = path.resolve(process.argv[2] || path.join(root, "img/lobby")),
  KEPT = path.join(root, ".data/play-shots"), // the same answers as play-shots.cjs
  SIZES = { tall: [480, 1100], wide: [800, 460] },
  // With few options, the slip leaves more of the mat to be seen.
  // On a phone on its side the ghost has all the height and what is left of the width.
  WIDE = { alone: [800, 760], horde: [800, 760], "horde-ghost": [1100, 460], "race-ghost": [1100, 460] },
  sizeOf = (scene, shape) => (shape === "wide" && WIDE[scene]) || SIZES[shape];

const deck = JSON.parse(fs.readFileSync(path.join(root, "data/precons/CallingAllAngels_FDC.json"), "utf8")),
  zombies = JSON.parse(fs.readFileSync(path.join(root, "data/horde-zombies.json"), "utf8")),
  GhostCards = require("../src/play/ghost-cards.js"),
  pictures = new Map();
for (const { name, set, cn } of deck.cards) pictures.set(name, `https://api.scryfall.com/cards/${set}/${cn}?format=image&amp;version=large`);
const answer = GhostCards.LIST.find(({ name }) => name === "Swords to Plowshares");
pictures.set("answer", `https://api.scryfall.com/cards/${answer.id}?format=image&amp;version=large`);
for (const { name, image_uris } of zombies) pictures.set(name, image_uris.large);

const card = (name, x, y, w, turn = 0) => {
  if (!pictures.has(name)) throw Error(`No picture of ${name}`);
  return `<img class="card" src="${pictures.get(name)}" style="left:${x}px;top:${y}px;width:${w}px;rotate:${turn}deg">`;
};
const row = (names, x, y, w, step) => names.map((name, i) => card(name, x + i * step, y, w)).join("");
// Held in a hand under the picture.
const fan = (names, x, y, w, step) =>
  names
    .map((name, i) => {
      const from = i - (names.length - 1) / 2;
      return card(name, x + from * step - w / 2, y + from * from * w * 0.03, w, from * 5);
    })
    .join("");
// What the ghost points at, its card and the line between them, as in styles/play-ghost.css.
function hit(name, x, y, w, [ax, ay]) {
  const tall = (w * 88) / 63,
    [fromX, fromY] = [ax + w / 2, ay + tall / 2],
    side = Math.sign(fromX - x - w / 2),
    [toX, toY] = [x + w / 2 + side * (w / 2 - 16), y + tall / 2],
    line = `left:${fromX}px;top:${fromY}px;width:${Math.hypot(toX - fromX, toY - fromY)}px;rotate:${(Math.atan2(toY - fromY, toX - fromX) * 180) / Math.PI}deg`;
  return `${card(name, x, y, w)}<i class="hit" style="left:${x - 4}px;top:${y - 4}px;width:${w + 8}px;height:${tall + 8}px"></i><i class="gh-trace" style="position:absolute;${line}"></i>${card("answer", ax, ay, w, 7)}`;
}
// A mat on the other side, of which only the near edge is in the picture.
const far = (scene, height, inside) =>
  `<div class="far" data-scene="${scene}" style="height:${height}px"><div class="mz-ground"></div><div class="mz-print"></div><div class="mz-weave"></div>${inside}</div>`;
const slips = (numbers, x, y, w, h, step) =>
  numbers
    .map((n, i) => `<div class="mr-foe paper" style="left:${x + i * step}px;top:${y}px;width:${w}px;height:${h}px"><b>${n}</b></div>`)
    .join("");

const LANDS = ["Plains", "Plains", "Plains", "Plains"],
  HAND = ["Seraph of the Sword", "Serra Avenger", "Plains", "Righteous Valkyrie", "Swords to Plowshares"],
  SCENES = {
    alone: {
      tall: row(["Lyra Dawnbringer", "Youthful Valkyrie"], 24, 24, 206, 226) + row(LANDS, 82, 362, 190, 42) + fan(HAND, 240, 700, 190, 58),
      wide: row(["Lyra Dawnbringer", "Youthful Valkyrie", "Angel of Vitality", "Vanguard Seraph"], 20, 24, 178, 194) + row(LANDS, 20, 306, 178, 40) + fan(HAND, 586, 312, 178, 56),
    },
    "alone-ghost": {
      tall:
        hit("Lyra Dawnbringer", 26, 44, 196, [256, 40]) +
        row(["Youthful Valkyrie", "Angel of Vitality"], 24, 398, 206, 226) +
        row(LANDS, 82, 744, 190, 42),
      wide: row(["Youthful Valkyrie", "Angel of Vitality"], 20, 24, 178, 194) + hit("Lyra Dawnbringer", 408, 24, 178, [602, 34]),
    },
    horde: {
      tall:
        far("horde", 650, "") +
        row(["Zombie", "Undead Warchief"], 32, 22, 200, 216) +
        row(["Zombie Giant", "Headless Rider"], 32, 320, 200, 216) +
        row(["Vanguard Seraph", "Bishop of Wings"], 32, 694, 200, 216),
      wide: far("horde", 770, "") + row(["Zombie", "Undead Warchief", "Zombie Giant", "Headless Rider"], 20, 24, 178, 194),
    },
    "horde-ghost": {
      tall:
        far("horde", 208, "") +
        row(["Zombie", "Undead Warchief", "Zombie Giant"], 32, 10, 130, 143) +
        hit("Vanguard Seraph", 30, 246, 180, [260, 240]) +
        row(["Bishop of Wings", "Angel of Vitality"], 24, 540, 206, 226) +
        row(LANDS, 82, 850, 170, 42),
      wide:
        far("horde", 196, "") +
        row(["Undead Warchief", "Zombie", "Headless Rider", "Zombie Giant", "Undead Warchief", "Headless Rider", "Zombie"], 128, 10, 118, 136) +
        row(["Bishop of Wings", "Angel of Vitality", "Bishop of Wings"], 186, 214, 160, 174) +
        hit("Vanguard Seraph", 740, 214, 160, [922, 216]),
    },
    race: {
      tall:
        far("race", 136, "") +
        slips([40, 27, 12], 54, 24, 116, 68, 128) +
        row(["Lyra Dawnbringer", "Vanguard Seraph"], 24, 168, 206, 226) +
        row(["Youthful Valkyrie", "Angel of Vitality"], 24, 476, 206, 226) +
        row(LANDS, 82, 794, 190, 42),
      wide: far("race", 146, "") + slips([40, 27, 12], 92, 27, 196, 80, 210) + row(["Lyra Dawnbringer", "Youthful Valkyrie", "Angel of Vitality", "Vanguard Seraph"], 20, 172, 178, 194),
    },
    "race-ghost": {
      tall:
        far("race", 136, "") +
        slips([40, 27, 12], 54, 24, 116, 68, 128) +
        hit("Lyra Dawnbringer", 30, 174, 180, [260, 168]) +
        row(["Youthful Valkyrie", "Angel of Vitality"], 24, 476, 206, 226) +
        row(LANDS, 82, 794, 190, 42),
      wide:
        far("race", 146, "") +
        slips([40, 27, 12], 242, 27, 196, 80, 210) +
        row(["Youthful Valkyrie", "Vanguard Seraph", "Angel of Vitality"], 134, 176, 170, 186) +
        hit("Lyra Dawnbringer", 712, 176, 170, [906, 184]),
    },
  };
const SQUARES = { tall: 13, wide: 13 };

const page = (scene, shape) => {
  const [w, h] = sizeOf(scene, shape);
  return `<!doctype html><html data-theme="light"><head><link rel="stylesheet" href="/lobby-scene.css"><style>
  html,body{margin:0;overflow:hidden}
  .table{position:relative;width:${w}px;height:${h}px;overflow:hidden;background:#2b3032 url(/img/playmat-knit.webp) 0 0/256px 256px;--square:${SQUARES[shape]}px}
  .far{position:absolute;inset:0 -22px auto;box-sizing:border-box;overflow:hidden;border:22px solid #14181a;border-top:0;border-image:url(/img/playmat-seam.webp) 80/22px round;background:#1c1f1c;box-shadow:0 2px 3px rgb(4 12 15/.6),0 10px 20px rgb(4 12 15/.45);--dawn:.35;--threat:.3}
  .far>*{position:absolute;inset:0}
  .card{position:absolute;aspect-ratio:63/88;border-radius:4.6%/3.3%;box-shadow:0 0 0 1px rgb(255 255 255/.16),0 2px 4px rgb(8 12 14/.6),0 8px 18px rgb(8 12 14/.4)}
  .gh-trace{--hit:#d5341b;height:7px!important;margin-top:-3.5px!important}
  .hit{position:absolute;box-sizing:border-box;border:5px solid #d5341b;border-radius:5.7%/4.3%;box-shadow:0 0 0 1px #14110a,inset 0 0 0 1px #14110a}
  .mr-foe{display:grid;grid-template-columns:1fr;place-items:center;background:var(--paper-fill);color:var(--ink);font:800 ${shape === "tall" ? 48 : 50}px Overpass}
  .mr-foe b{font-size:inherit!important;line-height:1;text-box:trim-both cap alphabetic}
  </style></head><body><div class="table play">${SCENES[scene][shape]}</div></body></html>`;
};

async function keepAnswers(context) {
  let turn = Promise.resolve();
  await context.route(/scryfall/, async (route) => {
    const asked = route.request(),
      file = path.join(KEPT, createHash("sha1").update(asked.method() + asked.url()).digest("hex"));
    if (!fs.existsSync(`${file}.json`)) {
      await (turn = turn.then(() => new Promise((done) => setTimeout(done, 500))));
      const answer = await route.fetch({ headers: { ...asked.headers(), "user-agent": "card-layout-check/1.0" } });
      if (!answer.ok()) return route.abort();
      fs.writeFileSync(file, await answer.body());
      fs.writeFileSync(`${file}.json`, JSON.stringify({ status: answer.status(), headers: answer.headers() }));
    }
    await route.fulfill({ ...JSON.parse(fs.readFileSync(`${file}.json`, "utf8")), body: fs.readFileSync(file) });
  });
}

(async () => {
  for (const folder of [OUT, KEPT]) fs.mkdirSync(folder, { recursive: true });
  const base = "http://table.localhost",
    styles = ["tokens", "play-modes", "play-race", "play-ghost"]
      .map((name) => fs.readFileSync(path.join(root, `src/styles/${name}.css`), "utf8"))
      .join("\n"),
    browser = await chromium.launch({ channel: process.env.CHANNEL || "chrome" });
  try {
    const context = await browser.newContext();
    await keepAnswers(context);
    // The pictures and the letters of the site, from this folder.
    await context.route(/table\.localhost\/(img|fonts)\//, (route) =>
      route.fulfill({ path: path.join(root, new URL(route.request().url()).pathname) }),
    );
    await context.route("**/lobby-scene.css", (route) => route.fulfill({ contentType: "text/css", body: styles }));
    for (const scene of Object.keys(SCENES))
      for (const shape of Object.keys(SIZES)) {
        const [width, height] = sizeOf(scene, shape);
        const sheet = await context.newPage();
        await sheet.setViewportSize({ width, height });
        await sheet.route("**/lobby-scene", (route) => route.fulfill({ contentType: "text/html", body: page(scene, shape) }));
        await sheet.goto(`${base}/lobby-scene`, { waitUntil: "networkidle" });
        await sheet.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((image) => image.decode())]));
        const file = path.join(OUT, `${scene}-${shape}.webp`);
        await sharp(await sheet.screenshot()).webp({ quality: 74, effort: 6, smartSubsample: true }).toFile(file);
        console.log(path.relative(root, file), fs.statSync(file).size);
        await sheet.close();
      }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
