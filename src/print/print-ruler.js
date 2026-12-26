/* A 100 mm ruler to lay a real one against: it tells whether the printer kept
   the size. On the first sheet of the PDF, and on a sheet of its own. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PrintRuler = api;
})(globalThis, function () {
  "use strict";
  const LENGTH = 100;
  // `side` is where the marks grow from the line: -1 up or left, 1 down or right.
  function ruler(doc, x, y, { vertical = false, side = -1, mark = 3 } = {}) {
    const line = (along, from, to) =>
      vertical
        ? doc.line(x + from, y + along, x + to, y + along)
        : doc.line(x + along, y + from, x + along, y + to);
    doc.setDrawColor(40);
    doc.setLineWidth(0.12);
    if (vertical) doc.line(x, y, x, y + LENGTH);
    else doc.line(x, y, x + LENGTH, y);
    for (let mm = 0; mm <= LENGTH; mm++) {
      const size = mm % 10 === 0 ? mark : mm % 5 === 0 ? mark * 0.7 : mark * 0.45;
      line(mm, 0, side * size);
    }
  }
  // In the empty border around the cards, clear of the cut marks.
  function onSheet(doc, g) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.5);
    doc.setTextColor(65);
    if (g.marginY >= 14) {
      const x = (g.w - LENGTH) / 2,
        y = g.h - g.marginY + 9.4;
      ruler(doc, x, y, { mark: 2.4 });
      doc.text("0", x - 0.6, y + 2.2, { align: "right" });
      doc.text("100 mm", x + LENGTH + 0.6, y + 2.2);
      return { x, y, vertical: false };
    }
    const x = g.marginX - 6.6,
      y = (g.h - LENGTH) / 2;
    ruler(doc, x, y, { vertical: true, mark: 2.2 });
    doc.text("0", x, y - 1, { align: "right" });
    doc.text("100 mm", x, y + LENGTH + 2.6, { align: "center" });
    return { x, y, vertical: true };
  }
  // The outline of a card and a ruler each way. Only numbers, so that one file
  // serves every language.
  function testSheet(doc, { w, h }) {
    const cw = 63,
      ch = 88,
      x = (w - LENGTH) / 2,
      y = Math.max(30, (h - 180) / 2);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(30);
    doc.setFontSize(11);
    ruler(doc, x, y, { side: -1, mark: 5 });
    for (let mm = 0; mm <= LENGTH; mm += 10)
      doc.text(String(mm), x + mm, y + 4.6, { align: "center" });
    doc.text("mm", x + LENGTH + 6, y + 4.6);
    ruler(doc, x, y + 22, { vertical: true, side: -1, mark: 5 });
    for (let mm = 0; mm <= LENGTH; mm += 10)
      doc.text(String(mm), x + 1.6, y + 22 + mm + 1.3);
    const cx = x + LENGTH - cw,
      cy = y + 28;
    doc.setDrawColor(20);
    doc.setLineWidth(0.25);
    doc.roundedRect(cx, cy, cw, ch, 3.2, 3.2, "S");
    doc.setFontSize(15);
    doc.text("63 \u00d7 88 mm", cx + cw / 2, cy + ch / 2 + 2, { align: "center" });
    // Cut marks, as on the sheets with cards.
    doc.setDrawColor(130);
    doc.setLineWidth(0.12);
    for (const [px, dx] of [[cx, -1], [cx + cw, 1]])
      for (const [py, dy] of [[cy, -1], [cy + ch, 1]]) {
        doc.line(px + dx * 2, py, px + dx * 7, py);
        doc.line(px, py + dy * 2, px, py + dy * 7);
      }
  }
  return { LENGTH, onSheet, testSheet };
});
