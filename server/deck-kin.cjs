/* Which decks are like this one. The cards everybody plays say nothing, so each card is
 * weighed by how few decks have it and by how much it serves the plan of this deck. The
 * plan comes from what the cards do: Archidekt gives each one its roles ("sacrifice
 * outlet", "mass reanimation"), and the plan is the roles this deck has more of than
 * cards in general do. */
"use strict";
// role -> its share of the cards people play, counted over the lists of some decks of
// several formats. Only the proportion matters, so it does not need to be kept up to date.
const USUAL = require("./card-roles.json");

const RARE = 0.002, // the share of a role not in that list
  BASIC = /^(Snow-Covered )?(Plains|Island|Swamp|Mountain|Forest)$|^Wastes$/,
  // About the words of a card or the history of its print, not about what it does.
  IDLE = /^(cycle-|alliteration|meme|namesake|unique type|single english|rules nightmare|notorious|tutored by name)/;

// 0 for what is in every deck, 1 for what few have. A rank that is missing is a new card.
const rarity = (rank) => Math.min(1, Math.max(0, Math.log10((rank || 4000) / 60) / 2.2));

/* cards: [{ name, rank, roles, land, lead }] without what is outside the deck.
 * Gives { roles: { role: weight }, cards: { name: weight } }, the heaviest of each. */
function profile(cards) {
  const own = cards.filter((c) => !BASIC.test(c.name)),
    counts = new Map();
  for (const card of own) for (const role of new Set(card.roles)) counts.set(role, (counts.get(role) || 0) + 1);
  const plan = new Map();
  for (const [role, n] of counts) {
    if (n < 3 || IDLE.test(role)) continue;
    const times = n / own.length / (USUAL[role] || RARE);
    if (times > 1.5) plan.set(role, (n / own.length) * Math.log2(times));
  }
  const weigh = (card) => {
    const serves = card.roles.reduce((sum, role) => sum + (plan.get(role) || 0), 0);
    return rarity(card.rank) * (0.15 + serves) * (card.land ? 0.5 : 1);
  };
  const top = (pairs, n) => {
    const best = pairs.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n),
      most = best[0]?.[1] || 1;
    return Object.fromEntries(best.map(([key, value]) => [key, Math.round((value / most) * 1000) / 1000]));
  };
  return {
    roles: top([...plan], 24),
    cards: top(
      own.filter((c) => !c.lead).map((c) => [c.name, weigh(c)]),
      70,
    ),
  };
}

/* The cards to look for in other decks: they say most about the plan, and enough people
 * play them for a search to bring something. */
function signatures(cards, own, n) {
  const facts = new Map(cards.map((c) => [c.name, c])),
    chosen = [];
  const usable = Object.keys(own.cards).filter((name) => {
    const { rank, land } = facts.get(name) || {};
    return !land && rank >= 250 && rank <= 9000;
  });
  while (chosen.length < n && usable.length) {
    // Each one tells a different part of the plan.
    const told = new Set(chosen.flatMap((name) => facts.get(name).roles));
    const fresh = (name) => {
      const roles = facts.get(name).roles.filter((role) => own.roles[role]),
        sum = (list) => list.reduce((total, role) => total + own.roles[role], 0);
      return own.cards[name] * (0.4 + 0.6 * (sum(roles.filter((role) => !told.has(role))) / (sum(roles) || 1)));
    };
    usable.sort((a, b) => fresh(b) - fresh(a));
    chosen.push(usable.shift());
  }
  return chosen;
}

function cosine(a = {}, b = {}) {
  let both = 0,
    left = 0,
    right = 0;
  for (const key in a) {
    left += a[key] ** 2;
    if (Object.hasOwn(b, key)) both += a[key] * b[key];
  }
  for (const key in b) right += b[key] ** 2;
  return both && both / Math.sqrt(left * right);
}
const shared = (a, b) => [...a].filter((c) => b.includes(c)).length;
const alike = (a, b) => (a === b ? 1 : shared(a, b) / (new Set(a + b).size || 1));

/* lists: [{ why: { commander } | { card, weight } | {}, items, count }], the answers of
 * the searches. `profileOf` gives the profile of a deck that was already opened, if any. */
function rank(deck, lists, { profileOf = () => null, limit = 12 } = {}) {
  const found = new Map();
  for (const { why, items, count = items.length } of lists) {
    // A card in ten decks says more than one in a thousand.
    const few = 1.5 - 0.25 * Math.log10(Math.max(1, count));
    for (const item of items) {
      if (item.id === deck.id) continue;
      const entry = found.get(item.id) || { item, commander: false, cards: [], proof: 0 };
      if (why.commander) ((entry.commander = true), (entry.proof += 1.1));
      else if (why.card) (entry.cards.push(why.card), (entry.proof += (0.5 + 0.7 * why.weight) * few));
      else entry.proof += 0.2;
      found.set(item.id, entry);
    }
  }
  // A search shows no commander, only a picture, which is of the commander most times.
  const arts = new Set([deck.art]);
  for (const { why, items } of lists) if (why.commander) for (const item of items) arts.add(item.art);
  arts.delete("");
  for (const entry of found.values()) {
    const known = profileOf(entry.item.id);
    entry.known = known;
    if (known?.lead && deck.kin.lead) entry.commander = known.lead === deck.kin.lead;
    else entry.commander ||= arts.has(entry.item.art);
  }
  const all = [...found.values()],
    times = new Map();
  for (const { item } of all) for (const tag of new Set(item.tags)) times.set(tag, (times.get(tag) || 0) + 1);
  const tagsOf = (tags) =>
    Object.fromEntries([...new Set(tags)].map((tag) => [tag, Math.log2(1 + all.length / (times.get(tag) || 1))]));
  const mine = tagsOf(deck.tags);
  for (const entry of all) {
    const { item, known } = entry,
      theirs = tagsOf(item.tags);
    entry.tags = item.tags.filter((tag) => mine[tag]);
    entry.score =
      entry.proof +
      1.5 * cosine(mine, theirs) +
      0.6 * alike(deck.colors, item.colors) +
      (deck.bracket && item.bracket ? 0.35 * (1 - Math.abs(deck.bracket - item.bracket) / 2) : 0) +
      0.12 * Math.log10(1 + item.views);
    // Card by card, when we have the other list. It weighs as much as everything else.
    if (known) {
      const same = cosine(deck.kin.cards, known.cards);
      // The same list in another account is not a suggestion.
      if (same > 0.93) entry.score = -Infinity;
      else entry.score += 3 * (0.6 * Math.sqrt(same) + 0.4 * cosine(deck.kin.roles, known.roles)) - 0.9;
    }
  }
  // Best first, but not twelve times the same thing: one deck by person, and other
  // commanders come in even when the most like it are of the same one.
  const chosen = [],
    people = new Set([deck.by]),
    names = new Set([deck.name.toLowerCase()]);
  let rest = all.filter((entry) => entry.score > -Infinity);
  while (chosen.length < limit && rest.length) {
    const already = chosen.filter((entry) => entry.commander).length,
      top = rest.reduce((a, b) => (b.score > a.score ? b : a)),
      others = rest.filter((entry) => !entry.commander && entry.score > top.score / 2);
    const best =
      top.commander && others.length && already > chosen.length / 2
        ? others.reduce((a, b) => (b.score > a.score ? b : a))
        : top;
    rest = rest.filter((entry) => entry !== best);
    const name = best.item.name.toLowerCase();
    if (people.has(best.item.by) || names.has(name)) continue;
    people.add(best.item.by);
    names.add(name);
    chosen.push(best);
  }
  return chosen;
}

/* The same for the precons, whose lists we have whole: { key, code, lead, colors, themes,
 * tribe, cards: [names] }. Gives a function from one of them to the ones most like it.
 * A card in few precons says more than one that is in all. */
function amongPrecons(precons) {
  const times = new Map();
  for (const { cards } of precons) for (const name of new Set(cards)) times.set(name, (times.get(name) || 0) + 1);
  const weights = new Map(
    precons.map((precon) => [
      precon,
      Object.fromEntries(
        [...new Set(precon.cards)]
          .filter((name) => !BASIC.test(name))
          .map((name) => [name, Math.log(precons.length / times.get(name))]),
      ),
    ]),
  );
  return (deck, limit = 6) => {
    const mine = weights.get(deck),
      seen = new Set([deck.lead]);
    return precons
      .filter((other) => other !== deck && other.code !== deck.code)
      .map((other) => {
        const themes = other.themes.filter((theme) => deck.themes.includes(theme)).length,
          first = other.themes.includes(deck.themes[0]) ? 0.5 : 0;
        const score =
          2 * Math.sqrt(cosine(mine, weights.get(other))) +
          (themes && 0.8 * (themes / Math.max(other.themes.length, deck.themes.length)) + first) +
          (deck.tribe && other.tribe === deck.tribe ? 1 : 0) +
          0.8 * alike(deck.colors, other.colors);
        return { other, score };
      })
      .sort((a, b) => b.score - a.score)
      .filter(({ other }) => !seen.has(other.lead) && seen.add(other.lead))
      .slice(0, limit)
      .map(({ other }) => other);
  };
}

module.exports = { profile, signatures, rank, amongPrecons };
