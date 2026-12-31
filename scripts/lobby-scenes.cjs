"use strict";
/* The pictures on the mats of the table before a game (img/lobby, src/styles/play-lobby.css).
 *
 *   PLAYWRIGHT=/path/to/playwright-core node scripts/lobby-scenes.cjs [folder]
 *   PLAYWRIGHT=/path/to/playwright-core node scripts/lobby-scenes.cjs --shared
 *
 * With --shared it makes the pictures a link to the game is shown with instead, beside the
 * name of the site (site/img/preview-play.png and preview-horde.png).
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
  isShared = process.argv[2] === "--shared",
  OUT = path.resolve((!isShared && process.argv[2]) || path.join(root, "img/lobby")),
  KEPT = path.join(root, ".data/play-shots"), // the same answers as play-shots.cjs
  SIZES = { tall: [480, 1100], wide: [800, 460] },
  // With few options, the slip leaves more of the mat to be seen.
  // On a phone on its side the ghost has all the height and what is left of the width.
  WIDE = { alone: [800, 760], horde: [800, 760], "horde-ghost": [1100, 460], "race-ghost": [1100, 460] },
  sizeOf = (scene, shape) => (shape === "wide" && WIDE[scene]) || SIZES[shape];

const deck = JSON.parse(fs.readFileSync(path.join(root, "data/precons/CallingAllAngels_FDC.json"), "utf8")),
  zombies = JSON.parse(fs.readFileSync(path.join(root, "data/horde-zombies.json"), "utf8")),
  GhostCards = require("../src/play/ghost-cards.js"),
  Thread = require("../src/play/thread.js"),
  pictures = new Map();
for (const { name, set, cn } of deck.cards) pictures.set(name, `https://api.scryfall.com/cards/${set}/${cn}?format=image&amp;version=large`);
const answer = GhostCards.LIST.find(({ name }) => name === "Swords to Plowshares");
pictures.set("answer", `https://api.scryfall.com/cards/${answer.id}?format=image&amp;version=large`);
for (const { name, id } of zombies)
  if (!pictures.has(name)) pictures.set(name, `https://api.scryfall.com/cards/${id}?format=image&amp;version=large`);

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
// What the ghost points at, its card and the thread between them, as play/links.js draws it.
function hit(name, x, y, w, [ax, ay]) {
  const tall = (w * 88) / 63;
  return `${card(name, x, y, w)}<i class="hit" style="left:${x - 4}px;top:${y - 4}px;width:${w + 8}px;height:${tall + 8}px"></i>${card("answer", ax, ay, w, 7)}${thread([ax, ay], [x, y], w, "is-foe")}`;
}
function thread([ax, ay], [x, y], w, side = "") {
  const tall = (w * 88) / 63,
    middle = (left, top) => ({ x: left + w / 2, y: top + tall / 2, w }),
    thick = w * 0.036,
    [long, half] = [thick * 3.5, thick * 1.9],
    way = Thread.join({ ...middle(ax, ay), r: side ? 7 : 0 }, middle(x, y), { point: long }),
    d = Thread.write(way),
    [start] = way.cubics[0],
    head = `d="M0 0L${-long} ${-half}V${half}Z" transform="translate(${way.tip.x} ${way.tip.y}) rotate(${(way.turn * 180) / Math.PI})"`,
    knot = (className, r) => `<circle class="${className} is-full" cx="${start.x}" cy="${start.y}" r="${r}"/>`;
  return `<svg class="play-links ${side}"><path class="play-link-edge" d="${d}" stroke-width="${thick + 2.6}"/>${knot("play-link-edge", thick * 0.95 + 1.3)}<path class="play-link-edge is-full is-head" ${head}/><path class="play-link-thread" d="${d}" stroke-width="${thick}"/><path class="play-link-twist" d="${d}" stroke-width="${thick}" stroke-dasharray="${thick * 0.24} ${thick * 0.46}"/>${knot("play-link-thread", thick * 0.95)}<path class="play-link-thread is-full is-head" ${head}/></svg>`;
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
// The mat goes on past the edges of the picture.
const SHARED = {
  play:
    row(["Lyra Dawnbringer", "Youthful Valkyrie", "Angel of Vitality", "Vanguard Seraph"], 40, 74, 172, 190) +
    fan(HAND, 330, 392, 190, 92),
  horde:
    far("horde", 346, "") +
    row(["Zombie", "Undead Warchief", "Zombie Giant", "Headless Rider"], 40, 66, 172, 190) +
    row(["Vanguard Seraph", "Bishop of Wings", "Lyra Dawnbringer", "Angel of Vitality"], 40, 392, 172, 190) +
    thread([40, 392], [40, 66], 172) +
    thread([420, 392], [420, 66], 172),
};
const shared = (scene) => {
  const cover = fs.readFileSync(path.join(root, "site/img/preview.html"), "utf8");
  return cover
    .replace("<style>", `<link rel="stylesheet" href="/lobby-scene.css"><style>${STYLE}
  .table{position:absolute;left:584px;top:-54px;width:800px;height:760px;box-sizing:border-box;border:22px solid #14181a;border-image:url(/img/playmat-seam.webp) 80/22px round;rotate:-4deg;box-shadow:0 1px 2px #0006,0 10px 26px #0004}
  .table>.play{position:absolute;inset:-22px}`)
    .replace(/<div class="f">[\s\S]*$/, `<div class="table"><div class="play">${SHARED[scene]}</div></div>`)
    .replaceAll("../../", "/");
};

const STYLE = `
  .table{position:relative;overflow:hidden;background:#2b3032 url(/img/playmat-knit.webp) 0 0/256px 256px;--square:13px}
  .far{position:absolute;inset:0 -22px auto;box-sizing:border-box;overflow:hidden;border:22px solid #14181a;border-top:0;border-image:url(/img/playmat-seam.webp) 80/22px round;background:#1c1f1c;box-shadow:0 2px 3px rgb(4 12 15/.6),0 10px 20px rgb(4 12 15/.45);--dawn:.35;--threat:.3}
  .far>*{position:absolute;inset:0}
  .card{position:absolute;aspect-ratio:63/88;border-radius:4.6%/3.3%;box-shadow:0 0 0 1px rgb(255 255 255/.16),0 2px 4px rgb(8 12 14/.6),0 8px 18px rgb(8 12 14/.4)}
  .hit{position:absolute;box-sizing:border-box;border:5px solid #e0523a;border-radius:5.7%/4.3%;box-shadow:0 0 0 1px #14110a,inset 0 0 0 1px #14110a}`;
const page = (scene, shape) => {
  const [w, h] = sizeOf(scene, shape);
  return `<!doctype html><html data-theme="light"><head><link rel="stylesheet" href="/lobby-scene.css"><style>
  html,body{margin:0;overflow:hidden}
${STYLE}
  .table{width:${w}px;height:${h}px}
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
    styles = ["tokens", "play-modes", "play-race", "play-links"]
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
    const sheetOf = async (html, width, height) => {
      const sheet = await context.newPage();
      await sheet.setViewportSize({ width, height });
      await sheet.route("**/lobby-scene", (route) => route.fulfill({ contentType: "text/html", body: html }));
      await sheet.goto(`${base}/lobby-scene`, { waitUntil: "networkidle" });
      await sheet.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((image) => image.decode())]));
      const picture = await sheet.screenshot();
      await sheet.close();
      return sharp(picture);
    };
    for (const scene of isShared ? Object.keys(SHARED) : []) {
      const file = path.join(root, `site/img/preview-${scene}.png`);
      await (await sheetOf(shared(scene), 1200, 630)).png({ palette: true, quality: 92, effort: 10 }).toFile(file);
      console.log(path.relative(root, file), fs.statSync(file).size);
    }
    for (const scene of isShared ? [] : Object.keys(SCENES))
      for (const shape of Object.keys(SIZES)) {
        const [width, height] = sizeOf(scene, shape);
        const file = path.join(OUT, `${scene}-${shape}.webp`);
        await (await sheetOf(page(scene, shape), width, height)).webp({ quality: 74, effort: 6, smartSubsample: true }).toFile(file);
        console.log(path.relative(root, file), fs.statSync(file).size);
      }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
