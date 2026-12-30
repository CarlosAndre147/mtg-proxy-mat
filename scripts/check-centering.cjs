"use strict";
/* Measures if the number or the icon of every small disc and button is in its middle.
 *
 *   npm run build && PORT=4400 npm start
 *   PLAYWRIGHT=/path/to/playwright-core node scripts/check-centering.cjs http://localhost:4400
 *
 * Each page is photographed at 4x with and without what is inside the marks. The difference
 * between the two is the ink, and its middle is compared with the middle of the mark.
 *
 * The browser puts a line of text on a whole pixel and the mark where the layout says, which
 * is up to half a pixel, and the round side of a digit is a little out of its height. More
 * than the two together is a fault, and the command ends with an error. */
const { chromium } = require(process.env.PLAYWRIGHT || "playwright-core");

const base = (process.argv[2] || "http://localhost:4400").replace(/\/$/, "");
const SCALE = 4,
  LIMIT = 0.6,
  SIZES = [
    [1440, 900],
    [390, 844],
  ];
const view = (name) => async (page) => {
  await page.selectOption('.list-controls [name="group"]', "cost");
  await page.click(`.segmented [data-view="${name}"]`);
  await page.evaluate(() => document.querySelector(".room-tabs").scrollIntoView());
};
const PAGES = [
  ["/precons/timey-wimey", view("text")],
  ["/precons/timey-wimey", view("rules")],
  ["/precons/timey-wimey", view("piles")],
  ["/precons/timey-wimey", view("images")],
  ["/precons"],
  ["/decks?colors=b&theme=dragons"],
  ["/guide"],
  ["/"],
];

// Runs in the page: a mark is small, is painted, and has up to three characters or one icon.
function findMarks() {
  const seen = new Set(),
    marks = [];
  const clear = (color) => color === "transparent" || color === "rgba(0, 0, 0, 0)";
  for (const el of document.querySelectorAll("button, a, i, b, span, small, kbd, div, li")) {
    const box = el.getBoundingClientRect(),
      style = getComputedStyle(el);
    if (box.width < 9 || box.height < 9 || box.width > 72 || box.height > 64) continue;
    if (box.top < 0 || box.left < 0 || box.bottom > innerHeight || box.right > innerWidth) continue;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const kids = [...el.children].filter((kid) => kid.checkVisibility()),
      text = el.textContent.trim(),
      painted = !clear(style.backgroundColor) || (style.borderTopWidth !== "0px" && !clear(style.borderTopColor)),
      number = !kids.length && text && text.length <= 3 && painted,
      icon = !text && kids.length === 1 && kids[0].matches("svg, img") && (painted || el.matches("button, a"));
    if (!number && !icon) continue;
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    if (!top || !(el.contains(top) || top.contains(el))) continue;
    const name = `${el.parentElement.className || el.parentElement.tagName} > ${el.id || el.className || el.tagName} ${text}`;
    if (seen.has(name)) continue;
    seen.add(name);
    el.dataset.mark = marks.length;
    marks.push({ name, x: box.left, y: box.top, w: box.width, h: box.height });
  }
  return marks;
}

// Runs in an empty page: where the two photographs differ, inside each mark.
async function measure([full, bare, marks, scale]) {
  const read = async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d");
    canvas.drawImage(image, 0, 0);
    return canvas.getImageData(0, 0, image.width, image.height);
  };
  const a = await read(full),
    b = await read(bare);
  return marks.flatMap(({ name, x, y, w, h }) => {
    const [left, top, right, bottom] = [x, y, x + w, y + h].map((n) => Math.round(n * scale)),
      xs = [],
      ys = [];
    for (let row = top; row < bottom; row++)
      for (let col = left; col < right; col++) {
        const at = (row * a.width + col) * 4;
        const off = [0, 1, 2].reduce((sum, i) => sum + Math.abs(a.data[at + i] - b.data[at + i]), 0);
        if (off > 90) (xs.push(col), ys.push(row));
      }
    if (!xs.length) return [];
    const middle = (all) => (all.reduce((m, n) => Math.min(m, n)) + all.reduce((m, n) => Math.max(m, n)) + 1) / 2;
    return [{ name, dx: (middle(xs) - (left + right) / 2) / scale, dy: (middle(ys) - (top + bottom) / 2) / scale }];
  });
}

const STILL = `*, *::before, *::after { transition: none !important; animation: none !important }
  html.bare [data-mark] { color: transparent !important }
  html.bare [data-mark] > :is(svg, img) { visibility: hidden !important }`;

(async () => {
  const browser = await chromium.launch({ channel: process.env.CHANNEL || "chrome" });
  const context = await browser.newContext({ deviceScaleFactor: SCALE });
  const page = await context.newPage(),
    desk = await context.newPage();
  const found = new Map();
  try {
    for (const [width, height] of SIZES)
      for (const [path, prepare] of PAGES) {
        await page.setViewportSize({ width, height });
        await page.goto(base + path);
        await prepare?.(page);
        await page.addStyleTag({ content: STILL });
        await page.waitForTimeout(700);
        const marks = await page.evaluate(findMarks),
          full = await page.screenshot();
        await page.evaluate(() => document.documentElement.classList.add("bare"));
        const bare = await page.screenshot();
        const photos = [full, bare].map((photo) => photo.toString("base64"));
        for (const mark of await desk.evaluate(measure, [...photos, marks, SCALE]))
          if (!found.has(mark.name)) found.set(mark.name, { ...mark, where: `${path} at ${width}` });
      }
  } finally {
    await browser.close();
  }
  const faults = [...found.values()].filter(({ dx, dy }) => Math.max(Math.abs(dx), Math.abs(dy)) > LIMIT);
  console.log(`${found.size} marks, ${faults.length} out of the middle`);
  for (const { name, dx, dy, where } of faults) console.log(`${dx.toFixed(2)} ${dy.toFixed(2)}  ${name}  (${where})`);
  process.exitCode = faults.length ? 1 : 0;
})();
