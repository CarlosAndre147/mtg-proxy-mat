/* The questions behind the numbers page (stats.cjs), which only the owner opens.
   Everything comes from the counts; nothing here reads `events`.
     const Q = createQueries(usage.db, { precons })
     Q.topPrintedPrecons({ days: 30, limit: 20 })
     Q.sum("pdf.total", { from: "2026-12-01", to: "2026-12-31" })
   `precons` is the build's .precons.json: name, address, colors and themes of each. */
"use strict";
const { TYPES, VITALS } = require("./usage.cjs");

const DAY = 86400000;
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

function createQueries(db, { precons = {}, now = Date.now } = {}) {
  // Both ends count. Without `from` and `to`, the last `days` up to today.
  const range = ({ days = 30, from = dayOf(now() - (days - 1) * DAY), to = "9999-12-31" } = {}) => [from, to];
  const months = (o) => range(o).map((day) => day.slice(0, 7));
  const q = {
    top: db.prepare(`SELECT key, SUM(n) AS n, SUM(total) AS total FROM counts
      WHERE name = ? AND day BETWEEN ? AND ? GROUP BY key HAVING SUM(n) >= ? ORDER BY 2 DESC, 1 LIMIT ?`),
    series: db.prepare(`SELECT day, SUM(n) AS n FROM counts
      WHERE name = ? AND day BETWEEN ? AND ? AND (? IS NULL OR key = ?) GROUP BY day ORDER BY day`),
    cards: db.prepare(`SELECT card, SUM(decks) AS decks, SUM(copies) AS copies FROM cards
      WHERE month BETWEEN ? AND ? GROUP BY card HAVING SUM(decks) >= ? ORDER BY 2 DESC, 3 DESC, 1 LIMIT ?`),
    commanders: db.prepare(`SELECT card, SUM(commander) AS decks FROM cards
      WHERE month BETWEEN ? AND ? GROUP BY card HAVING SUM(commander) >= ? ORDER BY 2 DESC, 1 LIMIT ?`),
    sets: db.prepare(`SELECT set_code, SUM(copies) AS copies, COUNT(DISTINCT card) AS cards FROM cards
      WHERE month BETWEEN ? AND ? AND set_code <> '' GROUP BY set_code HAVING SUM(decks) >= ? ORDER BY 2 DESC, 1 LIMIT ?`),
    cardPrints: db.prepare(`SELECT set_code, SUM(copies) AS copies, SUM(decks) AS decks FROM cards
      WHERE card = ? AND month BETWEEN ? AND ? GROUP BY set_code HAVING SUM(decks) >= ? ORDER BY 2 DESC, 1`),
    plays: db.prepare(`SELECT card, SUM(games) AS games, SUM(times) AS times FROM plays
      WHERE what = ? AND month BETWEEN ? AND ? GROUP BY card HAVING SUM(games) >= ? ORDER BY 2 DESC, 3 DESC, 1 LIMIT ?`),
    everything: db.prepare(`SELECT name, key, SUM(n) AS n, SUM(total) AS total FROM counts
      WHERE day BETWEEN ? AND ? GROUP BY name, key ORDER BY name, 3 DESC, key`),
    daily: db.prepare(`SELECT day, SUM(n) AS n, SUM(total) AS total FROM counts
      WHERE name = ? AND day BETWEEN ? AND ? GROUP BY day ORDER BY day`),
    latest: db.prepare(`SELECT key, n FROM counts WHERE name = ?1 AND day =
      (SELECT MAX(day) FROM counts WHERE name = ?1 AND day BETWEEN ?2 AND ?3)`),
    first: db.prepare("SELECT MIN(day) AS day FROM counts"),
  };

  // What happened most for one thing: count("pdf.paper") gives how many A4 and A3.
  const count = (name, { limit = 100, min = 1, ...o } = {}) =>
    q.top.all(name, ...range(o), min, limit).map((r) => ({ key: r.key, n: r.n, total: r.total }));
  // Day by day, for a chart. Without a key it adds up all of them.
  const series = (name, { key = null, ...o } = {}) =>
    q.series.all(name, ...range(o), key, key).map((r) => ({ day: r.day, n: r.n }));
  const sum = (name, options) => count(name, { ...options, limit: -1 }).reduce((n, r) => n + r.n, 0);
  const average = (name, options) => {
    const rows = count(name, { ...options, limit: -1 }),
      n = rows.reduce((a, r) => a + r.n, 0);
    return n ? rows.reduce((a, r) => a + r.total, 0) / n : null;
  };

  // Every count of a period at once: the sum of each name and its most frequent keys.
  function everything({ limit = 200, ...o } = {}) {
    const names = {};
    for (const { name, key, n, total } of q.everything.iterate(...range(o))) {
      const it = (names[name] ||= { n: 0, total: 0, keys: 0, rows: [] });
      it.n += n;
      it.total += total;
      it.keys++;
      if (it.rows.length < limit) it.rows.push({ key, n, total });
    }
    return names;
  }
  const daily = (name, o) => q.daily.all(name, ...range(o)).map((r) => ({ ...r }));
  // For what is measured each day and not added up, such as visitor.active.
  const latest = (name, o) =>
    Object.fromEntries(q.latest.all(name, ...range(o)).map((r) => [r.key, r.n]));
  const firstDay = () => q.first.get().day;

  const withPrecon = (rows) =>
    rows.map(({ key, n }) => ({ precon: key, n, ...precons[key] }));
  const topPrintedPrecons = (o) => withPrecon(count("print.precon", { limit: 20, ...o }));
  const topPlayedPrecons = (o) => withPrecon(count("game.precon", { limit: 20, ...o }));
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
  const fromCards = (query) => ({ limit = 50, min = 3, ...o } = {}) =>
    query.all(...months(o), min, limit).map((r) => ({ ...r }));
  const topCards = fromCards(q.cards);
  const topCommanders = fromCards(q.commanders);
  const topSets = fromCards(q.sets);
  // Of the games: `what` is "done", "no", "hand" or "undone" (usage.cjs).
  const topPlays = (what, { limit = 50, min = 3, ...o } = {}) =>
    q.plays.all(what, ...months(o), min, limit).map((r) => ({ ...r }));
  const cardPrints = (card, { min = 3, ...o } = {}) =>
    q.cardPrints.all(card, ...months({ days: 365, ...o }), min).map((r) => ({ ...r }));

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
  function speed(metric, { where = "", device = "", ...o } = {}) {
    const limits = [...VITALS[metric].map(String), "+"],
      byRange = Object.fromEntries(limits.map((l) => [l, 0]));
    for (const { key, n } of count(`vital.${metric}`, { ...o, limit: -1 })) {
      const [w, d, range] = key.split(":");
      if ((!where || w === where) && (!device || d === device)) byRange[range] += n;
    }
    const n = Object.values(byRange).reduce((a, b) => a + b, 0);
    let seen = 0;
    const p75 = n && limits.find((l) => (seen += byRange[l]) >= n * 0.75);
    return { n, p75: !n ? null : p75 === "+" ? Infinity : Number(p75) };
  }

  return {
    count, series, sum, average, everything, daily, latest, firstDay,
    topPrintedPrecons, topPlayedPrecons, topImportedPrecons, topViewedPrecons, themes,
    topCards, topCommanders, topSets, topPlays, cardPrints,
    colors, types, imports, speed,
  };
}

module.exports = { createQueries };
