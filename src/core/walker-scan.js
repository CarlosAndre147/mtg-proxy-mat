/* Where things are on the scan of a planeswalker: the type bar, which stands
 * higher the more abilities there are, and the loyalty costs down the left side.
 * It works on plain pixels, with no page around. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.WalkerScan = factory();
})(globalThis, function () {
  "use strict";
  // The size the measures were taken at.
  const WIDTH = 672,
    HEIGHT = 936;

  // "+1: Draw a card." The cost is a picture on the card, not text. Translations
  // write its sign in many ways, and Japanese ones with wide digits.
  const SIGN = "[+＋\\-‐‑‒–—―−－]",
    NUMBER = "(?:[0-9０-９]+|[XxＸ])",
    COST = new RegExp(`^\\s*(${SIGN}?\\s?${NUMBER})\\s*[:：]\\s*`),
    // Machine translation sometimes runs the abilities together.
    RUN_ON = new RegExp(`(?<=[.!。！」”"»)])\\s*(?=${SIGN}?\\s?${NUMBER}\\s?[:：])`, "g");
  const linesOf = (text) =>
    (text || "")
      .replace(RUN_ON, "\n")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

  // The text as the card has it: one group for each cost and one for what
  // comes before the first or after the last. The options of an ability, each
  // with its bullet, stay with it.
  const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
  // The cost a line starts with, along with what stands between them.
  const costIn = (line) => {
    const [lead, cost] = COST.exec(line) || [];
    return lead ? { lead, cost } : null;
  };
  function groupsOf(text) {
    const groups = [];
    for (const line of linesOf(text)) {
      const start = costIn(line),
        last = groups.at(-1);
      if (start) groups.push({ cost: start.cost, text: capital(line.slice(start.lead.length)) });
      else if (last && (!last.cost || line.startsWith("•"))) last.text += "\n" + line;
      else groups.push({ cost: "", text: line });
    }
    return groups;
  }

  const lightness = (data) => {
    const lum = new Float32Array(WIDTH * HEIGHT);
    for (let i = 0; i < lum.length; i++)
      lum[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    return lum;
  };
  const row = (y) => Math.round(y * HEIGHT);

  // Top and bottom of the type bar on the frames there are, as fractions.
  const BARS = [
    [0.565, 0.6185],
    [0.583, 0.6365],
    [0.495, 0.5485],
  ];
  // The bar is between two dark lines that run the whole way across.
  function typeBar(lum) {
    const dark = (y) => {
      const depth = [];
      for (let x = Math.round(WIDTH * 0.12); x < WIDTH * 0.8; x += 3) {
        const at = (Y) => lum[Y * WIDTH + x];
        depth.push(Math.min(at(y - 4), at(y + 4)) - at(y));
      }
      return depth.sort((a, b) => a - b)[Math.floor(depth.length * 0.3)];
    };
    const near = (y) => {
      let best = [-Infinity, y];
      for (let Y = row(y) - 7; Y <= row(y) + 7; Y++) {
        const depth = dark(Y);
        if (depth > best[0]) best = [depth, Y / HEIGHT];
      }
      return best;
    };
    let found = null;
    for (const [top, bottom] of BARS) {
      const [above, from] = near(top),
        [below] = near(bottom),
        score = Math.max(0, above) + Math.max(0, below);
      // Under the bar the text box starts with a line much like it: only the
      // upper one is sure.
      if (!found || score > found.score)
        found = { score, top: from, bottom: from + bottom - top + 0.003 };
    }
    return found;
  }

  // The costs are black shapes with a light edge: those that add loyalty point up
  // and those that take it point down. Where the edge is above and below the
  // number, in pixels, at the sides and in the middle.
  const SHAPES = {
    up: { above: [-14, -23], below: [15, 15] },
    down: { above: [-17, -17], below: [13, 23] },
    level: { above: [-18, -18], below: [17, 17] },
  };
  const MIDDLE = 68,
    HALF = 25,
    APART = 55;
  const shapeOf = (cost) =>
    /^[+＋]/.test(cost) ? "up" : /^[0-9０-９Xx]/.test(cost) ? "level" : "down";

  // How much a shape stands out around each row: the light of its edge against
  // the black inside, nearly all the way around.
  function standing(lum, { above, below }, from) {
    const score = new Float32Array(HEIGHT);
    for (let y = from; y < HEIGHT - 70; y++)
      for (const shift of [-3, 0, 3]) {
        const steps = [];
        for (let t = -0.9; t < 0.95; t += 0.15) {
          const x = Math.round(MIDDLE + shift + t * HALF);
          for (const [[side, tip], inward] of [
            [above, 1],
            [below, -1],
          ]) {
            const edge = y + Math.round(tip + (side - tip) * Math.abs(t));
            let light = 0;
            for (let j = -2; j <= 2; j++)
              light = Math.max(light, lum[(edge + j) * WIDTH + x]);
            steps.push(light - lum[(edge + inward * 6) * WIDTH + x]);
          }
        }
        steps.sort((a, b) => a - b);
        score[y] = Math.max(score[y], steps[Math.floor(steps.length * 0.2)]);
      }
    return score;
  }

  // The middle of each cost, from the top, or null when they are not all there.
  function placesOf(lum, wanted, from) {
    let before = null;
    const steps = [];
    for (const cost of wanted) {
      const score = standing(lum, SHAPES[shapeOf(cost)], from),
        best = new Float32Array(HEIGHT).fill(-Infinity),
        back = new Int16Array(HEIGHT);
      // The best place for the ones above, down to each row.
      let top = 0;
      for (let y = from; y < HEIGHT; y++) {
        if (before && y - APART >= from && before[y - APART] > before[top]) top = y - APART;
        if (!before) best[y] = score[y];
        else if (before[top] > -Infinity && y - top >= APART) best[y] = before[top] + score[y];
        back[y] = top;
      }
      steps.push({ score, back });
      before = best;
    }
    let y = before.indexOf(Math.max(...before));
    const found = [];
    for (const { score, back } of steps.reverse()) {
      if (score[y] < 80) return null;
      found.unshift((y + 0.5) / HEIGHT);
      y = back[y];
    }
    return found;
  }

  // Whether the abilities are in light letters on dark glass, by what stands out from the glass
  // around it. The measures are apart from the costs on the left and the loyalty at the foot.
  function isLight(lum, from) {
    let light = 0,
      dark = 0;
    for (let y = from; y + 16 <= row(0.88); y += 16)
      for (let x = 126; x + 40 <= 612; x += 40) {
        const all = [];
        for (let j = 0; j < 16; j++) all.push(...lum.subarray((y + j) * WIDTH + x, (y + j) * WIDTH + x + 40));
        const glass = [...all].sort((a, b) => a - b)[all.length >> 1];
        for (const value of all)
          if (value > glass + 50) light++;
          else if (value < glass - 50) dark++;
      }
    return light > dark;
  }

  // Everything together, for the English text of the card. Null when the scan has
  // some other frame.
  function find(data, text) {
    const lum = lightness(data),
      bar = typeBar(lum),
      groups = groupsOf(text),
      wanted = groups.map((group) => group.cost).filter(Boolean);
    if (!wanted.length || bar.score < 30) return null;
    const middles = placesOf(lum, wanted, row(bar.bottom) + 25);
    if (!middles) return null;
    const light = isLight(lum, row(bar.top + 0.012));
    return { bar: [bar.top, bar.bottom], groups, middles, score: bar.score, ...(light && { light }) };
  }

  // The stretch of the box that belongs to each group, as [top, bottom]. What
  // has a cost is around it, and the rest takes what is left above or below.
  function rowsOf(groups, middles, top, bottom) {
    const first = middles[0],
      last = middles.at(-1),
      before = !groups[0].cost,
      after = !groups.at(-1).cost,
      // Half of what one takes, leaving at least as much to a text without a cost.
      half = Math.min(
        middles.length > 1 ? (last - first) / (middles.length - 1) / 2 : Infinity,
        (first - top) / (before ? 2 : 1),
        (bottom - last) / (after ? 2 : 1),
      );
    let next = 0;
    return groups.map((group, i) => {
      if (!group.cost) return i ? [last + half, bottom] : [top, first - half];
      const at = middles[next++],
        above = next > 1 ? (middles[next - 2] + at) / 2 : before ? at - half : top,
        below =
          next < middles.length ? (at + middles[next]) / 2 : after ? at + half : bottom,
        reach = Math.min(at - above, below - at);
      return [at - reach, at + reach];
    });
  }

  return { WIDTH, HEIGHT, linesOf, costIn, capital, groupsOf, isLight, find, rowsOf };
});
