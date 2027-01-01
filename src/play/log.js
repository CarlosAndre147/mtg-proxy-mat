/* Everything that was done in the game, by turn, the last on top. A line is also the way back to
 * that moment, and so are the name of a turn and the four keys at the foot. What comes after it
 * can still be done again. */
window.PlayLog = (() => {
  const root = document.getElementById("play-mat"),
    { make, icon } = PlayMenu,
    MOST = 3, // names in one line, and pictures beside it
    PERSON = 0;
  let panel = null,
    before = null,
    near = null, // brings the pictures of the lines that are in sight
    drawn = new Map(), // the lines on the page, by what they say
    stood = null, // where the game was when the list last moved to it
    lines = [], // one for each action: { facts, turn, life } and what joins it to the next one
    of = null, // the record they are of
    tongue = null; // and the language

  /* ---- What each action was ---- */

  // Of two faces on one picture it is called by the first, as when it is cast.
  const short = (name) => name.split(" // ")[0];
  function cardOf(game, last, id) {
    const from = game.cards[id] ? game : last?.cards[id] ? last : null;
    if (!from) return null;
    return { name: short(PlayWords.nameOf(from, id)), def: PlayGame.defOf?.(from, from.cards[id]), side: from.cards[id].side };
  }
  let lists = null;
  function names(cards) {
    const n = new Map();
    for (const { name } of cards) n.set(name, (n.get(name) || 0) + 1);
    const words = [...n].map(([name, many]) => (many > 1 ? `${name} ×${many}` : name));
    if (words.length < 2) return words[0] || "";
    const { tag } = uiLangEntry(uiLang);
    if (lists?.tag !== tag) lists = { tag, of: new Intl.ListFormat(tag, { type: "conjunction" }) };
    if (words.length <= MOST) return lists.of.format(words);
    return t("play.log.more", { names: words.slice(0, MOST).join(uiLang === "ja" ? "、" : ", "), n: words.length - MOST });
  }
  const signed = (n) => (n < 0 ? "\u2212" : "+") + Math.abs(n);

  /* A fact is one sentence: { key, cards or ids, n, say(who, n, parts), mark, total }. Two in a row with the
   * same key are one, with the cards and the numbers of both. A mark stands where there is no
   * card to show, and the total is what the number of the sentence led to. */
  const says = (name, more) => ({ key: name, say: (who) => t("play.log." + name, { who }), ...more }),
    plain = (name, mark) => () => ({ say: () => t("play.log." + name), mark });
  const OUT = { graveyard: "graveyard", exile: "exile", hand: "hand", command: "command", sideboard: "side", battlefield: "field", stack: "stack" };
  function wayOf({ from, zone, place, tuck }, game, told) {
    if (zone === "library")
      return tuck ? "tuck" : place === "bottom" ? "bottom" : typeof place === "number" && place > 0 ? "nth" : "top";
    if (zone === "stack") return from === "battlefield" ? "stack" : "cast";
    if (from === "stack" && (zone === "battlefield" || zone === "graveyard")) return "resolve";
    if (zone === "battlefield" && (from === "hand" || from === "command")) return "play";
    if (zone === "graveyard" && from === "hand") return "discard";
    // In a combat, or in the turn of the other side, it was not who plays that sent it there.
    if (zone === "graveyard" && from === "battlefield" && (game.horde?.on || told.some(({ what }) => what === "combat")))
      return "lose";
    return OUT[zone] || "nth";
  }
  // A kind may have any name that somebody typed.
  const had = (from, kind) => (from && Object.hasOwn(from.counters, kind) ? from.counters[kind] : 0);
  const LINES = {
    // Which card it was that did the rest of the line.
    answers: ({ by }, who, { defs }) =>
      says("answer", { cards: by.map(({ def, side }) => ({ name: short(defs[def].faces[side || 0].name), def: defs[def], side })) }),
    deal: () => ({ say: () => t("play.restarted"), mark: "cards" }),
    keep: ({ n }) => ({ say: () => plural("play.log.keep", n, { n }), mark: "cards" }),
    mulligan: plain("mulligan", "cards"),
    arrange: plain("arrange", "cards"),
    shuffle: plain("shuffle", "shuffle"),
    // Passing the turn does it, which nobody has to be told.
    untapAll: (_, who, game, last, told) => (told.some(({ what }) => what === "turn") ? null : plain("untapAll", "cards")()),
    draw: () => says("draw"),
    tap: () => says("tap"),
    untap: () => says("untap"),
    settle: () => says("settle"),
    create: () => says("create"),
    double: () => says("double"),
    pick: () => says("pick"),
    flip: () => says("flip"),
    regenerate: () => says("regenerate"),
    regenerated: () => says("regenerated"),
    extraTurn: ({ n }) => ({ say: () => plural("play.log.extraTurn", n, { n }), mark: "end" }),
    extraCombat: ({ n }) => ({ say: () => plural("play.log.extraCombat", n, { n }), mark: { sign: "first strike" } }),
    fog: () => says("fog", { mark: { sign: "shield" } }),
    spared: ({ n }) => ({ say: () => plural("play.log.spared", n, { n }), mark: { sign: "shield" } }),
    allow: () => says("allow"),
    freeze: () => ({ key: "freeze", say: (who) => t("play.log.mark", { who, word: t("play.stay") }) }),
    down: () => says("down"),
    up: () => says("up"),
    detach: () => says("detach"),
    move: (each, who, game, last, told) => says(wayOf(each, game, told)),
    mill: ({ zone }) => says(zone === "graveyard" ? "mill" : OUT[zone] || "nth"),
    gone: ({ zone }, who, game, last, told) => says(wayOf({ from: "battlefield", zone }, game, told)),
    attach: ({ to }, who) => ({ say: (what) => t("play.log.attach", { who: what, to: who([to]) }) }),
    copy: ({ of: other }, who) =>
      other ? { say: (what) => t("play.log.copy", { who: what, to: who([other]) }) } : says("uncopy"),
    count({ ids, kind, by }, who, game, last) {
      const [id] = ids,
        now = had(game.cards[id], kind),
        // One that the counters killed has none left to count.
        n = game.cards[id] && last?.cards[id] && now ? now - had(last.cards[id], kind) : by;
      return {
        key: ["count", kind, ...ids].join(),
        same: true,
        n,
        total: ids.length === 1 && now ? now : null,
        say: (what, many) =>
          plural(many < 0 ? "play.log.uncount" : "play.log.count", Math.abs(many), { n: Math.abs(many), kind: PlayWords.counter(kind), who: what }),
      };
    },
    life: ({ from, to }) => ({ key: "life", n: to - from, total: PlayWords.number(to), mark: "life", say: (_, n) => lifeSaid(n) }),
    damage: ({ from, by }, who, game) => ({
      key: "damage" + from,
      n: by,
      total: PlayWords.number(game.seats?.[PERSON].life ?? ""),
      mark: "life",
      say: (_, n) => (n < 0 ? lifeSaid(-n) : plural("play.log.damage", n, { n })),
    }),
    player({ kind, to, seat = PERSON }, who, game, last) {
      return {
        key: ["player", seat, kind].join(),
        n: to - had(last?.seats?.[seat], kind),
        total: to,
        mark: { sign: kind },
        say: (_, n) => `${PlayWords.player(kind)} ${signed(n)}`,
      };
    },
    // One that its new size killed has the printed one again.
    resize({ ids, size }, who, game) {
      const now = PlayModes.zoneOf?.(ids[0]) === "battlefield" && PlayModes.strengthOf(game, game.cards[ids[0]]);
      return { say: (what) => t("play.log.size", { who: what, size: (now || size)?.join("/") ?? "" }) };
    },
    become: () => says("become"),
    gain: ({ word, on = true }) => ({
      say: (who) => t(on ? "play.log.give" : "play.log.take", { who, word: PlayWords.ability(word) }),
    }),
    set({ stay, out, note }) {
      const word = note || (stay ? t("play.stay") : out ? t("play.out") : "");
      return word ? { say: (who) => t("play.log.mark", { who, word }) } : says("unmark");
    },
    proliferate: ({ mine }) => ({
      say: () =>
        [t("play.log.proliferate"), ...mine.map(([kind, n]) => `${PlayWords.player(kind)} ${n}`)].join(", "),
      mark: "cards",
    }),
    roll: ({ sides, results }) => ({ say: () => PlayLuck.say(sides, results[0]), mark: "die" }),
    limit: ({ kind, n, from }) => ({ say: () => t("play.limit." + kind, { n, who: from }), mark: "end" }),
  };
  function lifeSaid(n) {
    return plural(n < 0 ? "play.log.lifeLost" : "play.log.lifeWon", Math.abs(n), { n: Math.abs(n) });
  }
  // Lines of the ways of playing: each one may tell what the table would not, or tell it
  // better, as a fact or only in words. It gives nothing for what is not its own.
  const theirs = [];
  function factOf(each, who, game, last, told) {
    let made;
    for (const one of theirs) if ((made = one[each.what]?.(each, who, game, last, told)) != null) break;
    made ??= LINES[each.what]?.(each, who, game, last, told);
    if (!made) return null;
    const fact = { key: null, n: 0, total: null, ...(typeof made === "string" ? { say: () => made } : made) };
    fact.cards ||= (fact.ids || each.ids || (each.id ? [each.id] : [])).map((id) => cardOf(game, last, id)).filter(Boolean);
    fact.mark ||= { hit: "hit" }[each.what] || "cards";
    fact.what = each.what;
    return fact;
  }
  const sum = (a, b) => a && Object.fromEntries(Object.keys(a).map((name) => [name, (a[name] || 0) + (b[name] || 0)]));
  const joined = (a, b) => ({
    ...a,
    said: null,
    parts: sum(a.parts, b.parts),
    cards: a.same ? b.cards : [...a.cards, ...b.cards],
    n: a.n + b.n,
    total: b.total,
  });
  function lineOf(told, game, last) {
    const who = (ids) => names(ids.map((id) => cardOf(game, last, id)).filter(Boolean)),
      // A token that the person sent away is in the line of those that they sent.
      sent = new Set(told.flatMap(({ what, ids }) => (what === "move" ? ids : []))),
      facts = [];
    for (const each of told) {
      if (each.what === "gone" && sent.has(each.id)) continue;
      const fact = factOf(each, who, game, last, told);
      if (!fact) continue;
      const i = facts.findIndex(({ key }) => key && key === fact.key);
      if (i < 0) facts.push(fact);
      else facts[i] = joined(facts[i], fact);
    }
    const moved = told.find(({ what }) => what === "move"),
      turns = told.filter(({ what }) => what === "tap" || what === "untap");
    return {
      facts,
      turn: game.step === "opening" ? 0 : game.turn,
      life: game.seats?.[PERSON].life,
      cast: moved?.zone === "stack" ? moved.ids[0] : null,
      resolves: moved?.from === "stack" ? moved.ids[0] : null,
      // Only cards that turned, each with how it ended.
      taps:
        facts.length && facts.every(({ key }) => key === "tap" || key === "untap")
          ? turns.flatMap(({ what, ids }) => ids.map((id) => [id, { on: what === "tap", card: cardOf(game, last, id) }]))
          : null,
    };
  }
  // Each sentence is made once: there may be hundreds, and they are drawn again at each step.
  const saidBy = (fact) => (fact.said ||= [fact.say(names(fact.cards), fact.n, fact.parts)].flat()),
    wordsOf = ({ facts }) => [...new Set(facts.flatMap(saidBy))];
  // After each action, while both games are at hand.
  function note(record, told, last) {
    if (of !== record || tongue !== uiLang) return;
    lines.length = record.at - 1;
    lines.push(lineOf(told, record.game, last));
    render();
  }
  function read(record) {
    if (of === record && tongue === uiLang && lines.length === record.length) return;
    of = record;
    tongue = uiLang;
    lines = [];
    record.each((told, game, last) => lines.push(lineOf(told, game, last)));
  }

  /* ---- The lines that are shown ---- */

  // What was done again and again is one line, up to where the game is now.
  function rows(at) {
    const all = [];
    lines.forEach((line, i) => {
      if (!line.facts.length) return;
      const last = all.at(-1),
        one = last?.facts.length === 1 && line.facts.length === 1;
      if (last && last.turn === line.turn && !(at >= last.at && at <= i)) {
        if (last.taps && line.taps) {
          // Turned and turned back is as if nothing had been done.
          for (const [id, now] of line.taps)
            if (last.taps.has(id) && last.taps.get(id).on !== now.on) last.taps.delete(id);
            else last.taps.set(id, now);
          return void (last.at = i + 1);
        }
        // A spell and what comes of it, with nothing in between.
        if (last.cast && last.cast === line.resolves) {
          const rest = line.facts.filter(({ what }) => what !== "move");
          return void Object.assign(last, { at: i + 1, facts: [...last.facts, ...rest], cast: null });
        }
        // Two spells are two things, even one right after the other.
        if (one && line.facts[0].key && line.facts[0].key !== "cast" && last.facts[0].key === line.facts[0].key)
          return void Object.assign(last, { at: i + 1, facts: [joined(last.facts[0], line.facts[0])], cast: line.cast });
      }
      all.push({ ...line, taps: line.taps && new Map(line.taps), at: i + 1 });
    });
    for (const row of all) {
      if (row.taps)
        row.facts = [true, false].flatMap((on) => {
          const cards = [...row.taps.values()].filter((each) => each.on === on).map(({ card }) => card).filter(Boolean);
          return cards.length ? [{ ...says(on ? "tap" : "untap"), cards, n: 0 }] : [];
        });
      row.facts = row.facts.filter(({ key, n }) => n || !/^(life|damage|count|player)/.test(key || ""));
    }
    return all.filter((row) => row.facts.length);
  }
  // Where each turn begins, and the life at its end. What comes before the first one has no
  // number, and a game begun again counts them from the start.
  function turnsOf() {
    const all = [];
    lines.forEach(({ turn, life }, i) => {
      if (all.at(-1)?.turn !== turn) all.push({ turn, at: i + 1 });
      Object.assign(all.at(-1), { life });
    });
    return all;
  }

  const MARKS = {
    life: "M12 19.5C7 16 4 13 4 9.3A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 8 1.7c0 3.7-3 6.7-8 10.2z",
    cards: "M8.5 4.5h7v12h-7zM8.5 6.2 3.8 7.9l3.9 10.7 4.3-1.6M15.5 6.2l4.7 1.7-3.9 10.7-4.3-1.6",
    shuffle: "M3.5 7H7l9 10h4.5M3.5 17H7L16 7h4.5M18 4.5 20.5 7 18 9.5M18 14.5l2.5 2.5-2.5 2.5",
    die: "M4.5 4.5h15v15h-15zM8.6 8.6h.01M15.4 8.6h.01M12 12h.01M8.6 15.4h.01M15.4 15.4h.01",
    hit: "M19.5 4.5 9 15M19.5 4.5H15L7 12.500M19.5 4.5V9L11.5 17M5.5 11.500l7 7M8.5 15.500l-4 4",
    end: "M6 20V4.5h12l-3 4 3 4H6",
  };
  // The pictures of the cards one behind the other, or the sign of what is not a card.
  function artOf({ facts }) {
    const art = make("span", "play-log-art"),
      cards = [...new Map(facts.flatMap((fact) => fact.cards).filter(({ def }) => def).map((card) => [card.name, card])).values()];
    art.ariaHidden = "true";
    if (!cards.length) {
      const { mark } = facts[0],
        sign = mark.sign && PlaySigns.make(mark.sign),
        place = make("i", "is-mark");
      if (sign) place.append(sign);
      else place.innerHTML = icon(MARKS[mark] || MARKS.cards);
      art.append(place);
      return art;
    }
    art.append(...cards.slice(0, MOST).map(() => make("i")));
    art.cards = cards.slice(0, MOST);
    near.observe(art);
    return art;
  }
  function picture(art) {
    art.cards.forEach(({ def, side }, i) => art.children[i].append(...cropOf(def, side)));
  }
  // The picture of a card, for a place that only shows its art: a list, empty when there is none.
  function cropOf(def, side) {
    const url = PlayImages.urlOf(def, side);
    if (!url) return [];
    const img = new Image();
    img.alt = "";
    img.decoding = "async";
    img.draggable = false;
    img.onerror = () => img.remove();
    img.onload = () => img.classList.toggle("is-lying", img.naturalWidth > img.naturalHeight);
    img.src = url;
    return [img];
  }
  // A line that says the same is the one that was there, with its pictures.
  function kept(key, build, now) {
    const el = drawn.get(key) || build();
    now.set(key, el);
    return el;
  }
  function press(at, className) {
    const line = make("li"),
      button = make("button", className);
    button.type = "button";
    button.dataset.at = at;
    line.append(button);
    return line;
  }
  function rowOf(row) {
    const text = wordsOf(row),
      total = row.facts.length === 1 ? row.facts[0].total : null;
    return [
      ["row", row.at, total, ...text].join("|"),
      () => {
        const line = press(row.at, "play-log-row"),
          said = make("span", "play-log-said");
        said.append(...text.map((each) => make("span", "", each)));
        line.firstChild.append(artOf(row), said);
        if (total != null) line.firstChild.append(make("b", "", total));
        return line;
      },
    ];
  }
  function headOf({ turn, at, life }) {
    return [
      ["turn", turn, at, life].join("|"),
      () => {
        const line = press(at, "play-log-turn"),
          left = make("span", "play-log-life");
        left.innerHTML = icon(MARKS.life);
        left.append(make("b", "", PlayWords.number(life ?? "")));
        line.className = "is-turn";
        line.firstChild.append(make("span", "", t("play.turnN", { n: turn })), left);
        line.firstChild.setAttribute("aria-label", `${t("play.turnN", { n: turn })}, ${t("play.life")} ${life}`);
        return line;
      },
    ];
  }
  let ways = {}; // where each key of the foot goes, or nothing at the ends
  function render() {
    if (!panel) return;
    const { record } = PlayUI,
      { at, length } = record;
    read(record);
    const list = panel.querySelector(".play-log"),
      held = list.contains(document.activeElement),
      all = rows(at),
      parts = turnsOf(),
      turns = parts.filter(({ turn }) => turn),
      now = new Map(),
      out = [];
    let left = all.length;
    for (const part of parts.reverse()) {
      if (part.turn) out.push(kept(...headOf(part), now));
      while (left && all[left - 1].at >= part.at) out.push(kept(...rowOf(all[--left]), now));
    }
    drawn = now;
    // Only what changed is touched: going back and forth moves nothing.
    if (out.length !== list.children.length || out.some((el, i) => el !== list.children[i])) list.replaceChildren(...out);
    if (!out.length) list.append(make("li", "play-log-none", t("play.log.none")));

    // The last thing that was done, or the name of a turn in which nothing was yet.
    const buttons = [...list.querySelectorAll("[data-at]")],
      best = Math.max(...buttons.map((el) => Number(el.dataset.at)).filter((each) => each <= at)),
      same = buttons.filter((el) => Number(el.dataset.at) === best),
      here = same.find((el) => el.matches(".play-log-row")) || same[0];
    for (const el of buttons) {
      el.classList.toggle("is-ahead", Number(el.dataset.at) > at);
      if (el === here) el.setAttribute("aria-current", "step");
      else el.removeAttribute("aria-current");
    }
    const stops = [...new Set([...turns, ...all].map((each) => each.at))].sort((a, b) => a - b),
      starts = turns.map((each) => each.at),
      end = at < length ? length : null;
    ways = {
      turnBack: starts.findLast((each) => each < at),
      stepBack: stops.findLast((each) => each < Math.min(at, best)),
      stepOn: stops.find((each) => each > at) ?? end,
      turnOn: starts.find((each) => each > at) ?? end,
    };
    for (const el of panel.querySelectorAll("[data-way]")) {
      const off = ways[el.dataset.way] == null;
      if (off && el === document.activeElement) here?.focus({ preventScroll: true });
      el.disabled = off;
    }
    if (held && !list.contains(document.activeElement)) here?.focus({ preventScroll: true });
    if (stood !== at) here?.scrollIntoView({ block: "nearest" });
    stood = at;
  }
  function move(way) {
    if (ways[way] != null) PlayUI.goTo(ways[way]);
  }
  function foot() {
    const bar = make("div", "play-log-ways");
    for (const [way, path] of Object.entries({
      turnBack: "M18 6l-6 6 6 6M11 6l-6 6 6 6",
      stepBack: "M14.5 6l-6 6 6 6",
      stepOn: "M9.5 6l6 6-6 6",
      turnOn: "M6 6l6 6-6 6M13 6l6 6-6 6",
    })) {
      const button = make("button", "keycap");
      button.type = "button";
      button.dataset.way = way;
      button.title = button.ariaLabel = t("play.log." + way);
      button.innerHTML = icon(path);
      button.addEventListener("click", () => move(way));
      bar.append(button);
    }
    return bar;
  }
  // Left and right go through the game, up and down only from line to line.
  function keys(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const way = { ArrowLeft: "stepBack", ArrowRight: "stepOn" }[e.key],
      step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!way && !step) return;
    e.preventDefault();
    e.stopPropagation();
    if (way) {
      move(way);
      // The focus goes along, so that up and down begin at the line where the game is.
      if (e.target.closest(".play-log")) panel?.querySelector(".play-log [aria-current]")?.focus({ preventScroll: true });
      return;
    }
    const all = [...panel.querySelectorAll(".play-log [data-at]")],
      at = all.indexOf(document.activeElement),
      to = at < 0 ? panel.querySelector(".play-log [aria-current]") : all[at + step];
    to?.focus({ preventScroll: true });
    to?.scrollIntoView({ block: "nearest" });
  }

  function open() {
    if (panel) return close();
    PlayMenu.close();
    PlayPiles.close({ quiet: true });
    PlayTable.unfold(false);
    before = document.activeElement;
    panel = PlayMenu.ownClicks(make("section", "play-panel paper is-log"));
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", t("play.log"));
    const head = make("header", "play-panel-head"),
      shut = make("button", "icon-button"),
      list = make("ol", "play-log");
    shut.type = "button";
    shut.setAttribute("aria-label", t("dlg.close"));
    shut.innerHTML = icon("M6 6l12 12M18 6L6 18");
    shut.addEventListener("click", () => close());
    head.append(make("h3", "", t("play.log")), make("b", "play-panel-count"), shut);
    list.addEventListener("click", (e) => {
      const at = e.target.closest("[data-at]")?.dataset.at;
      if (at) PlayUI.goTo(Number(at));
    });
    panel.addEventListener("keydown", keys);
    panel.append(head, list, foot());
    root.append(panel);
    root.classList.add("has-panel");
    drawn = new Map();
    stood = null;
    near = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) if (isIntersecting) (near.unobserve(target), picture(target));
      },
      { root: list, rootMargin: "200px 0px" },
    );
    render();
    if (PlayTable.boxes().how === "wide") {
      const mine = panel;
      requestAnimationFrame(() => {
        if (panel !== mine) return;
        PlayTable.setInset(panel.getBoundingClientRect().width);
        PlayTable.draw(PlayUI.game);
      });
    }
    if (matchMedia("(pointer: fine)").matches) (panel.querySelector("[aria-current]") || shut).focus();
    BackStep.opened(layer);
  }
  function close({ quiet = false } = {}) {
    if (!panel) return false;
    const inside = panel.contains(document.activeElement);
    panel.remove();
    panel = null;
    near.disconnect();
    drawn.clear();
    root.classList.remove("has-panel");
    PlayTable.setInset(0);
    if (inside && before?.isConnected) before.focus({ preventScroll: true });
    BackStep.closed(layer);
    if (!quiet) PlayTable.draw(PlayUI.game);
    return true;
  }
  const has = (x, y) => {
    if (!panel) return false;
    const { left, right, top, bottom } = panel.getBoundingClientRect();
    return x >= left && x <= right && y >= top && y <= bottom;
  };
  const layer = { close: () => void close(), isOpen: () => !!panel };
  return {
    open,
    close,
    note,
    // What the line of one action says.
    textOf: (told, game, last) => wordsOf(lineOf(told, game, last)).join(". "),
    // The lines of a record as they are shown: where each one leads and what it says.
    linesOf(record) {
      read(record);
      return rows(record.at).map((row) => ({ at: row.at, turn: row.turn, text: wordsOf(row).join(". ") }));
    },
    // What was cut came back, and the lines are read again.
    forget: () => void (of = null),
    render,
    cropOf,
    isOpen: () => !!panel,
    has,
    tell(lines) {
      theirs.push(lines);
      of = null;
    },
  };
})();
