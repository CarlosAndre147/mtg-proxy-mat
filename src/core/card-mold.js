/* Frames whose window is not a plain rectangle: the art runs to the edge of the
 * card, behind a crown or under bars of dark glass. Each has a mold, a picture of
 * the card where white is art and black is frame, made by comparing many cards of
 * the same frame. Here the mold is found on a scan and cut out of it. It works on
 * plain pixels, with no page around. */
(function (root, factory) {
  if (typeof module === "object" && module.exports)
    module.exports = factory(
      require("./mold-layer.js"),
      require("./mold-find.js"),
      require("./mold-glass.js"),
      require("./mold-wipe.js"),
      require("./mold-pane.js"),
      require("./set-symbols.js"),
    );
  else
    root.CardMold = factory(
      root.MoldLayer,
      root.MoldFind,
      root.MoldGlass,
      root.MoldWipe,
      root.MoldPane,
      root.SetSymbols,
    );
})(globalThis, function (MoldLayer, MoldFind, MoldGlass, MoldWipe, MoldPane, SetSymbols) {
  "use strict";
  const { WIDTH, HEIGHT, clamp, lay, carve, blur, open } = MoldLayer;

  // Turns the pixels of a scan into the frame alone, see-through where the art was.
  // `shapes` names what lies over the text box of this card, "power" and the stamp,
  // and `signs` is what signsOn says of its symbols (core/card-molds.js).
  function cut(data, W, H, mold, place, { shapes = [], signs = {}, glassOf = {} } = {}) {
    // Some frames have a black line around the window, which hides where the old art ends:
    // it is cut a little into the line.
    const art = lay(open(mold.mask, mold.wider || 0), mold, place, W, H),
      scale = W / WIDTH,
      tab = shapes.includes("tab") && mold.tab && hasTab(data, W, mold.tab, place) && mold.tab;
    if (mold.fades) paintFades(data, W, H, mold, place);
    for (const name of shapes)
      if (mold.over?.[name])
        // One shape, or one at each end.
        for (const corners of Array.isArray(mold.over[name][0][0]) ? mold.over[name] : [mold.over[name]])
          carve(art, W, H, corners, place);
    if (tab) carve(art, W, H, tab.outer, place);
    const stamped = shapes.includes("oval") || shapes.includes("triangle");
    for (const pane of mold.bars || []) MoldWipe.wipe(data, W, H, pane, place, shapes.includes("power"), stamped);
    if (mold.panes) {
      const panes = lay(mold.panes, mold, place, W, H),
        turns = shapes.includes("front") || shapes.includes("back");
      for (const name of [...shapes, turns ? "turn" : "flat"])
        if (mold.shapes?.[name]) carve(panes, W, H, mold.shapes[name], place);
      SetSymbols.spare(carve, panes, W, H, shapes, mold);
      for (const pane of mold.painted)
        MoldPane.paint(data, W, H, panes, pane, place, { count: signs.title, signs: signs.box, shapes });
    }
    const pips = mold.pips ? MoldWipe.findPips(data, W, H, mold, place, signs.title) : [],
      shade = mold.shade && lay(mold.shade, mold, place, W, H);
    for (const pip of pips) MoldWipe.layPip(art, shade, W, H, pip, place);
    takeArt(data, art, shade);
    if (mold.glass) {
      const glass = lay(mold.glass, mold, place, W, H),
        drawn = mold.drawn && { layer: lay(mold.drawn, mold, place, W, H), colour: mold.ink };
      const turns = shapes.includes("front") || shapes.includes("back");
      for (const name of [...shapes, turns ? "turn" : "flat"])
        if (mold.shapes?.[name]) carve(glass, W, H, mold.shapes[name], place);
      SetSymbols.spare(carve, glass, W, H, shapes, mold);
      for (const name of shapes)
        if (mold.onBar?.[name]) carve(glass, W, H, mold.onBar[name], { ...place, dy: place.dy + place.drop });
      if (tab) carve(glass, W, H, tab.inner, place, 1);
      if (mold.rise) sinkLine(data, W, glass, mold, place);
      // The line at the foot has no glass: it is printed over the art itself.
      if (mold.zones.foot) {
        const [left, top, right, bottom] = mold.zones.foot.map((value) => Math.round(value * scale));
        for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) glass[y * W + x] = art[y * W + x];
      }
      for (const [name, zone] of Object.entries(mold.zones)) {
        // The sides leave room for the few pixels a card may be off.
        const [left, , right] = zone.map((value) => value * scale),
          rowOf = (y) => y * (place.sy || 1) + place.dy,
          drop = name === "title" || name === "foot" ? 0 : place.drop;
        MoldGlass.clean(
          data,
          W,
          H,
          glass,
          {
            name,
            signs: signs[name] || 0,
            slashes: name === "box" ? signs.slashes : 0,
            runs: signs.runs,
            spoken: signs.colours,
            anew: glassOf[name],
            least: name === "box" ? mold.faintBox : mold.faintBars,
            left: Math.round(left),
            right: Math.round(right),
            top: Math.round((rowOf(zone[1]) + drop) * scale),
            bottom: Math.round((rowOf(zone[3]) + (name === "box" ? 0 : drop)) * scale),
            scale,
            drawn,
            faint:
              tab &&
              name === "box" &&
              shapes.includes("tab-power") &&
              tab.power.map((value, n) => Math.round((value + (n % 2 ? place.dy : place.dx)) * scale)),
          },
          art,
        );
      }
    }
  }

  // Leaves the frame alone, with the light and the shadow it throws on the art: `shade` is
  // grey where there is none, lighter for white and darker for black.
  function takeArt(data, art, shade) {
    for (let i = 0; i < art.length; i++) {
      const cast = shade ? (shade[i] * 255 - 128) / 127 : 0,
        thrown = Math.abs(cast) < 0.02 ? 0 : clamp(Math.abs(cast), 0, 1) * art[i],
        solid = 1 - art[i] + thrown;
      if (thrown)
        for (let k = 0; k < 3; k++)
          data[i * 4 + k] = (data[i * 4 + k] * (1 - art[i]) + (cast > 0 ? 255 : 0) * thrown) / solid;
      data[i * 4 + 3] = Math.round(255 * solid);
    }
  }

  // Whether the frame leaves the text box in a tab: it has one colour all along.
  function hasTab(data, W, { line, like }, { dx, dy }) {
    const scale = W / WIDTH,
      at = ([x, y]) => (Math.round((y + dy) * scale) * W + Math.round((x + dx) * scale)) * 4,
      own = at(like);
    return line.every((point) => {
      const p = at(point);
      return Math.hypot(data[p] - data[own], data[p + 1] - data[own + 1], data[p + 2] - data[own + 2]) < 75;
    });
  }

  // The line around a type bar with nothing but art above it, which shows through more
  // and more on the way up.
  function sinkLine(data, W, glass, { rise: [from, to], zones: { type } }, { dy, drop }) {
    const scale = W / WIDTH,
      [left, top, right] = type.map((value) => value * scale),
      end = (to + dy + drop) * scale,
      start = (from + dy + drop) * scale;
    for (let y = Math.round(top + (dy + drop - 4) * scale); y < end; y++) {
      const part = clamp((y - start) / (end - start), 0, 1) ** 1.5;
      for (let x = Math.round(left - 4 * scale); x < right + 4 * scale; x++) {
        const i = y * W + x;
        data[i * 4 + 3] *= part + (1 - part) * glass[i];
      }
    }
  }

  // Where the art fades into the border, what is left of it takes the colour the
  // border has further on.
  function paintFades(data, W, H, mold, { dy, drop }) {
    const scale = H / HEIGHT,
      side = Math.round(mold.fades.side * (W / WIDTH));
    for (const { rows, like, low } of mold.fades.places) {
      const move = dy + (low ? drop : 0),
        source = Math.round((like + move) * scale);
      for (let y = Math.round((rows[0] + move) * scale); y < (rows[1] + move) * scale; y++)
        for (let x = 0; x < side; x++)
          for (const column of [x, W - 1 - x]) {
            const to = (y * W + column) * 4,
              from = (source * W + column) * 4;
            for (let k = 0; k < 3; k++) data[to + k] = data[from + k];
          }
    }
  }

  return { WIDTH, HEIGHT, blur, lay, cut, ...MoldFind };
});
