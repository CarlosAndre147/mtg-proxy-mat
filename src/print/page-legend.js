"use strict";

/* What is on each sheet, written at its top: the decks by number, and a small grid
 * that tells which card is from which. */
function drawPageLegend(doc, page, g, number, total) {
  // ASCII labels avoid jsPDF standard fonts corrupting accented deck names.
  const ascii = (text) =>
    String(text)
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\x20-\x7e]/g, "?");
  const rows = [];
  let previous;
  page.forEach((slot, i) => {
    const position = (slot.position ?? i) + 1;
    if (slot.deckId === previous?.id) previous.end = position;
    else {
      previous = {
        id: slot.deckId,
        n: slot.deckNumber,
        title: slot.deckTitle,
        start: position,
        end: position,
      };
      rows.push(previous);
    }
  });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6);
  doc.setTextColor(65);
  doc.text(`Proxy Mat | ${number}/${total}`, g.marginX, 3.5);
  // Right-hand mini grid maps each physical position to its numbered deck.
  const cell = Math.min(2.1, (g.marginY - 3) / g.rows),
    mapW = g.cols * cell,
    mapX = g.w - g.marginX - mapW;
  const legendWidth = mapX - g.marginX - 3;
  const names = rows.map(
    (r) =>
      `${r.n} ${ascii(r.title).slice(0, 42)}: ${r.start}${r.end !== r.start ? "-" + r.end : ""}`,
  );
  const available = Math.max(1, Math.floor((g.marginY - 8) / 2.2));
  let lines = doc.splitTextToSize(names.join(" | "), legendWidth);
  if (lines.length > available)
    lines = doc.splitTextToSize(
      rows
        .map(
          (r) => `${r.n} ${ascii(r.title).slice(0, 12)}: ${r.start}-${r.end}`,
        )
        .join(" | "),
      legendWidth,
    );
  if (lines.length > available)
    lines = doc.splitTextToSize(
      rows.map((r) => `${r.n}: ${r.start}-${r.end}`).join(" | "),
      legendWidth,
    );
  lines
    .slice(0, available)
    .forEach((line, i) => doc.text(line, g.marginX, 6 + i * 2.2));
  doc.setFontSize(4.5);
  doc.setDrawColor(160);
  doc.setLineWidth(0.08);
  page.forEach((slot, i) => {
    const x = mapX + (i % g.cols) * cell,
      y = 2 + Math.floor(i / g.cols) * cell;
    doc.rect(x, y, cell, cell);
    doc.text(String(slot.deckNumber), x + cell / 2, y + 1.5, {
      align: "center",
    });
  });
}
