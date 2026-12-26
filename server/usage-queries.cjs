/* The questions of a future page of numbers, ready and still without a public route.
   Everything comes from the counts; nothing here reads `events`.
     const Q = createQueries(usage.db, { precons })
     Q.topPrintedPrecons({ days: 30, limit: 20 })
   `precons` is the build's .precons.json: name, address, colors and themes of each. */
"use strict";
const { TYPES, VITALS } = require("./usage.cjs");

const DAY = 86400000;
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

function createQueries(db, { precons = {}, now = Date.now } = {}) {
  const since = (days) => dayOf(now() - (days - 1) * DAY);
  const monthSince = (days) => since(days).slice(0, 7);
  const q = {
    top: db.prepare(`SELECT key, SUM(n) AS n, SUM(total) AS total FROM counts
      WHERE name = ? AND day >= ? GROUP BY key HAVING SUM(n) >= ? ORDER BY 2 DESC, 1 LIMIT ?`),
    series: db.prepare(`SELECT day, SUM(n) AS n FROM counts
      WHERE name = ? AND day >= ? AND (? IS NULL OR key = ?) GROUP BY day ORDER BY day`),
    cards: db.prepare(`SELECT card, SUM(decks) AS decks, SUM(copies) AS copies FROM cards
      WHERE month >= ? GROUP BY card HAVING SUM(decks) >= ? ORDER BY 2 DESC, 3 DESC, 1 LIMIT ?`),
    commanders: db.prepare(`SELECT card, SUM(commander) AS decks FROM cards
      WHERE month >= ? GROUP BY card HAVING SUM(commander) >= ? ORDER BY 2 DESC, 1 LIMIT ?`),
    sets: db.prepare(`SELECT set_code, SUM(copies) AS copies, COUNT(DISTINCT card) AS cards FROM cards
      WHERE month >= ? AND set_code <> '' GROUP BY set_code HAVING SUM(decks) >= ? ORDER BY 2 DESC, 1 LIMIT ?`),
    cardPrints: db.prepare(`SELECT set_code, SUM(copies) AS copies, SUM(decks) AS decks FROM cards
      WHERE card = ? AND month >= ? GROUP BY set_code HAVING SUM(decks) >= ? ORDER BY 2 DESC, 1`),
  };

  // What happened most for one thing: count("pdf.paper") gives how many A4 and A3.
  const count = (name, { days = 30, limit = 100, min = 1 } = {}) =>
    q.top.all(name, since(days), min, limit).map((r) => ({ key: r.key, n: r.n, total: r.total }));
  // Day by day, for a chart. Without a key it adds up all of them.
  const series = (name, { key = null, days = 30 } = {}) =>
    q.series.all(name, since(days), key, key).map((r) => ({ day: r.day, n: r.n }));
  const sum = (name, options) => count(name, { ...options, limit: -1 }).reduce((n, r) => n + r.n, 0);
  const average = (name, options) => {
    const rows = count(name, { ...options, limit: -1 }),
      n = rows.reduce((a, r) => a + r.n, 0);
    return n ? rows.reduce((a, r) => a + r.total, 0) / n : null;
  };

  const withPrecon = (rows) =>
    rows.map(({ key, n }) => ({ precon: key, n, ...precons[key] }));
  const topPrintedPrecons = (o) => withPrecon(count("print.precon", { limit: 20, ...o }));
  const topImportedPrecons = (o) => withPrecon(count("import.precon", { limit: 20, ...o }));
  const topViewedPrecons = (o = {}) =>
    count("page.view", { ...o, limit: -1 })
      .filter((r) => /^\/precons\/(?!theme\/)/.test(r.key))
      .slice(0, o.limit || 20);
  // Themes only exist for Commander precons, which the site describes.
  function themes(o = {}) {
    const totals = new Map();
    for (const { key, n } of count("print.precon", { ...o, limit: -1 }))
      for (const theme of precons[key]?.themes || []) totals.set(theme, (totals.get(theme) || 0) + n);
    return [...totals]
      .map(([theme, n]) => ({ theme, n }))
      .sort((a, b) => b.n - a.n || a.theme.localeCompare(b.theme))
      .slice(0, o.limit || 20);
  }

  /* Cards are kept by month: `days` reaches back to the start of the month it falls
     in. A card only one or two decks have is not shown, so no list can be recognized. */
  const fromCards = (query) => ({ days = 30, limit = 50, min = 3 } = {}) =>
    query.all(monthSince(days), min, limit).map((r) => ({ ...r }));
  const topCards = fromCards(q.cards);
  const topCommanders = fromCards(q.commanders);
  const topSets = fromCards(q.sets);
  const cardPrints = (card, { days = 365, min = 3 } = {}) =>
    q.cardPrints.all(card, monthSince(days), min).map((r) => ({ ...r }));

  // How much of each color: a white and blue deck counts in both.
  function colors(o) {
    const totals = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
    for (const { key, n } of count("print.colors", { ...o, limit: -1 }))
      for (const color of key) totals[color] += n;
    return totals;
  }
  const types = (o) => {
    const byType = Object.fromEntries(count("print.type", o).map((r) => [r.key, r.total]));
    return TYPES.map((type) => ({ type, cards: byType[type] || 0 }));
  };

  // Out of the imports from each place, how many failed and why.
  function imports(o) {
    const sources = {};
    const of = (name) => (sources[name] ||= { ok: 0, failed: 0, reasons: {} });
    for (const { key, n } of count("import.source", { ...o, limit: -1 })) of(key).ok = n;
    for (const { key, n } of count("import.failure", { ...o, limit: -1 })) {
      const [source, reason] = key.split(":");
      of(source).failed += n;
      of(source).reasons[reason] = n;
    }
    return sources;
  }
  // 75 in every 100 openings stayed under the value given (the cut Google uses).
  function speed(metric, { days = 30, where = "", device = "" } = {}) {
    const limits = [...VITALS[metric].map(String), "+"],
      byRange = Object.fromEntries(limits.map((l) => [l, 0]));
    for (const { key, n } of count(`vital.${metric}`, { days, limit: -1 })) {
      const [w, d, range] = key.split(":");
      if ((!where || w === where) && (!device || d === device)) byRange[range] += n;
    }
    const n = Object.values(byRange).reduce((a, b) => a + b, 0);
    let seen = 0;
    const p75 = n && limits.find((l) => (seen += byRange[l]) >= n * 0.75);
    return { n, p75: !n ? null : p75 === "+" ? Infinity : Number(p75) };
  }

  return {
    count, series, sum, average,
    topPrintedPrecons, topImportedPrecons, topViewedPrecons, themes,
    topCards, topCommanders, topSets, cardPrints,
    colors, types, imports, speed,
  };
}

module.exports = { createQueries };
