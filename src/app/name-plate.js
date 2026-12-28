"use strict";

/* ------------------------------------------------------------
 * The printed name of a card that goes by another, on a plate under its title bar.
 * It is built like the one on the official cards with two names: the line of the
 * frame leaves the bar in a curve on each side and closes below, over glass that
 * darkens the picture. The line has the colours it has on the scan, from one end to
 * the other, so that the plate is part of whatever frame the card has.
 * ---------------------------------------------------------- */

// In parts of the height of the card, measured on Ikoria, Crimson Vow, Secret Lair and
// the Commander decks. Those across go with the height too, as the curve is the same
// on a narrow plate.
const NAME_PLATE = {
  line: 0.0046, // how thick the line is
  rim: 0.0016, // and the black one on each side of it
  height: 0.0337, // from the middle of the line of the bar to that of the lower one
  corner: 0.0283, // how far in the curve ends
  bulge: 0.0098,
  cap: 0.0152,
  base: 0.0226, // under the middle of the line of the bar
  half: 0.286, // of the widest one
  arch: 0.0111, // how much higher the crown of a legendary card ends in the middle
  span: 0.2567, // and from there to where it stops falling
};

// The line of the frame under a title bar, looked for between two rows of `view`: it is
// lighter than what is above and below it. Gives back its middle row and its colour
// along the plate. Where the picture comes right under the bar there is none, and the
// plate gets one of its own, in the colour of the bar. Until 2003 there is no bar, and it
// comes out of the bevel around the `window`.
function lineUnderBar(view, H, { top, bottom, left, right, window, line }) {
  const x = Math.max(0, Math.round(left)),
    y = Math.round(top - 0.007 * H),
    w = Math.min(view.width, Math.round(right)) - x,
    h = Math.round(bottom + 0.007 * H) - y,
    { data } = view
      .getContext("2d", { willReadFrequently: true })
      .getImageData(x, y, w, h),
    rows = Array.from({ length: h }, (_, j) => {
      let sum = 0;
      for (let i = 0; i < w; i += 4)
        sum += lightOf(...data.subarray((j * w + i) * 4, (j * w + i) * 4 + 3));
      return sum / Math.ceil(w / 4);
    }),
    around = Math.round(0.0042 * H),
    mean = (j) => (rows[j - 1] + rows[j] + rows[j + 1]) / 3;
  let best = { rise: 8, at: null };
  for (let j = around + 1; j < h - around - 1; j++) {
    const rise = mean(j) - Math.max(mean(j - around), mean(j + around));
    if (rise > best.rise) best = { rise, at: j };
  }
  let at = best.at,
    from = at;
  if (line) {
    at = Math.round(line.row * H) - y;
    from = at + Math.round(0.0016 * H);
  }
  else if (window) {
    at = Math.round(window - (NAME_PLATE.line / 2) * H) - y;
    from = at - Math.round(0.0025 * H);
  } else if (at === null) {
    const step = (j) =>
      Math.abs(
        rows[j - 1] +
          rows[j - 2] +
          rows[j - 3] -
          rows[j] -
          rows[j + 1] -
          rows[j + 2],
      );
    let end = around + 3;
    for (let j = end; j < h - around - 3; j++) if (step(j) > step(end)) end = j;
    at = end + Math.round((NAME_PLATE.line / 2) * H);
    from = Math.max(1, end - Math.round(0.008 * H));
  }
  const parts = 14;
  // The middle of each stretch, so that the grain of the frame does not show as stripes.
  const colours = Array.from({ length: parts }, (_, k) => {
    const start = Math.floor((k * w) / parts),
      end = Math.floor(((k + 1) * w) / parts);
    return [0, 1, 2].map((c) => {
      const values = [];
      for (let j = from - 1; j <= from + 1; j++)
        for (let i = start; i < end; i++)
          values.push(data[(j * w + i) * 4 + c]);
      return values.sort((a, b) => a - b)[values.length >> 1];
    });
  });
  // With the art over the line only its ends can be trusted.
  if (line?.plain)
    colours.forEach((colour, k) =>
      colour.forEach((_, c) => {
        colour[c] = Math.round(
          colours[0][c] +
            ((colours[parts - 1][c] - colours[0][c]) * k) / (parts - 1),
        );
      }),
    );
  return { y: y + at, colours };
}

// The crown of a legendary card goes on under its bar at both ends, in one piece with the
// line. What it covers there, or null without one.
function wingOf(view, H, y, { x, way, colour }) {
  const corner = NAME_PLATE.corner * H,
    pen = view.getContext("2d", { willReadFrequently: true }),
    column = Math.round(x + corner * 0.3 * way),
    from = Math.round(y + NAME_PLATE.line * 0.5 * H),
    { data } = pen.getImageData(column, from, 1, Math.round(0.03 * H));
  let down = 0;
  while (
    down * 4 < data.length &&
    colour.every((part, c) => Math.abs(part - data[down * 4 + c]) < 45)
  )
    down++;
  // As far as its own dark rim.
  if (down < 0.004 * H || down * 4 >= data.length) return null;
  const image = document.createElement("canvas"),
    left = Math.round(way > 0 ? x - corner : x - corner * 1.1);
  image.width = Math.round(corner * 2.1);
  image.height = Math.round(down + 0.0025 * H);
  image.getContext("2d").drawImage(view, -left, -from);
  return { image, x: left, y: from, down };
}

// Between its wings the crown ends in a shallow curve, which would show through the
// glass. In its place goes what is right below it, turned over. `down` is where the wings
// end.
function withoutCrown(view, H, y, { left, right, mid, down }) {
  const x = Math.round(left),
    from = Math.round(y + NAME_PLATE.line * 0.5 * H),
    w = Math.round(right) - x,
    h = Math.round(NAME_PLATE.height * 2 * H),
    rim = Math.round(0.0035 * H),
    image = view
      .getContext("2d", { willReadFrequently: true })
      .getImageData(x, from, w, h),
    { data } = image,
    was = data.slice();
  for (let i = 0; i < w; i++) {
    const out = Math.min(1, Math.abs(x + i - mid) / (NAME_PLATE.span * H)),
      end =
        Math.max(0, Math.round(down - NAME_PLATE.arch * H * (1 - out ** 3.2))) +
        rim;
    for (let j = 0; j < end; j++)
      for (let c = 0; c < 4; c++)
        data[(j * w + i) * 4 + c] = was[((end * 2 - j) * w + i) * 4 + c];
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d").putImageData(image, 0, 0);
  return { image: canvas, x, y: from };
}

// `top` is where the bar ends, `mid` the middle of the plate and `room` how wide it can
// be, in pixels of `ctx`. `H` is the height of the upright card and `view` the card as it
// is before the plate, the same way up.
function paintNamePlate(
  ctx,
  view,
  H,
  { top, mid, room, reach = 0.019, window, line: known },
  name,
  lang,
) {
  const { line, rim, height, corner, bulge, cap, base, half } =
      Object.fromEntries(
        Object.entries(NAME_PLATE).map(([key, part]) => [key, part * H]),
      ),
    side = Math.min(half, room / 2),
    left = mid - side,
    right = mid + side,
    { y, colours } = lineUnderBar(view, H, {
      top,
      bottom: top + reach * H,
      left,
      right,
      window,
      line: known,
    }),
    low = y + height,
    wings = [
      { x: left, way: 1, colour: colours[0] },
      { x: right, way: -1, colour: colours.at(-1) },
    ].map((end) => wingOf(view, H, y, end));
  // Down one side, along the bottom and up the other.
  const curve = (x, way) => {
    const across = corner * way,
      long = Math.hypot(corner, height);
    return [
      x + across / 2 + ((height * bulge) / long) * way * 2,
      y + height / 2 - (corner * bulge * 2) / long,
    ];
  };
  const [ax, ay] = curve(left, 1),
    [bx, by] = curve(right, -1),
    outline = new Path2D();
  outline.moveTo(left, y);
  outline.quadraticCurveTo(ax, ay, left + corner, low);
  outline.lineTo(right - corner, low);
  outline.quadraticCurveTo(bx, by, right, y);
  // The outer side of each curve, which lies on the wing of a crown when there is one.
  const outside = new Path2D(outline);
  outside.lineTo(right + corner, y);
  outside.lineTo(right + corner, low + height);
  outside.lineTo(left - corner, low + height);
  outside.lineTo(left - corner, y);
  outside.closePath();
  const across = ctx.createLinearGradient(left, 0, right, 0);
  colours.forEach((colour, k) =>
    across.addColorStop((k + 0.5) / colours.length, `rgb(${colour.join(" ")})`),
  );

  ctx.save();
  // What is above belongs to the bar.
  ctx.beginPath();
  ctx.rect(left - H, y + line / 2, 2 * H, H);
  ctx.clip();
  if (wings.some(Boolean)) {
    const under = withoutCrown(view, H, y, {
      left,
      right,
      mid,
      down: Math.max(...wings.map((wing) => wing?.down ?? 0)),
    });
    ctx.save();
    ctx.clip(outline);
    // Over the hole for a picture there is nothing to put there either.
    ctx.globalCompositeOperation = "copy";
    ctx.drawImage(under.image, under.x, under.y);
    ctx.restore();
    releaseImage(under.image);
  }
  ctx.fillStyle = "rgb(12 12 16 / 0.6)";
  ctx.fill(outline);
  ctx.lineJoin = "miter";
  ctx.strokeStyle = "#060607";
  ctx.lineWidth = line + rim * 2;
  ctx.stroke(outline);
  ctx.fillStyle = "#060607";
  ctx.fillRect(
    left + corner / 3,
    y + line / 2,
    right - left - (corner * 2) / 3,
    rim,
  );
  ctx.restore();
  for (const wing of wings) {
    if (!wing) continue;
    ctx.save();
    ctx.clip(outside);
    ctx.drawImage(wing.image, wing.x, wing.y);
    ctx.restore();
    releaseImage(wing.image);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(left - H, y, 2 * H, H);
  ctx.clip();
  ctx.lineJoin = "miter";
  ctx.strokeStyle = across;
  ctx.lineWidth = line;
  ctx.stroke(outline);
  ctx.restore();

  ctx.save();
  const size = cap / 0.656;
  ctx.font = `italic 400 ${size}px ${textFont(lang)}`;
  ctx.letterSpacing = `${size * 0.022}px`;
  ctx.textBaseline = "alphabetic";
  const { width } = ctx.measureText(name),
    squeeze = Math.min(1, (right - left - corner * 2 - 0.016 * H) / width);
  ctx.translate(mid - (width * squeeze) / 2, y + base);
  ctx.scale(squeeze, 1);
  ctx.fillStyle = "#fff";
  ctx.fillText(name, 0, 0);
  ctx.restore();
}

// The plates of a card whose words are turned some other way (paintWords).
function paintNamePlates(ctx, plaques, lying, lang, line) {
  const { width, height } = ctx.canvas,
    tall = lying ? width : height;
  for (const { turn, text, top, middle, room } of plaques) {
    const back = ((lying ? 90 : 0) - turn + 360) % 360,
      view = back
        ? turnedCanvas(ctx.canvas, 360 - back, width, height)
        : ctx.canvas,
      { width: w, height: h } = view;
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.rotate(back * (Math.PI / 180));
    ctx.translate(-w / 2, -h / 2);
    paintNamePlate(
      ctx,
      view,
      tall,
      {
        top: top * h,
        mid: middle * w,
        room: room * w,
        line: back ? undefined : line,
      },
      text,
      lang,
    );
    ctx.restore();
    if (back) releaseImage(view);
  }
}
