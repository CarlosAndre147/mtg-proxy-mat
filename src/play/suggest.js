/* What a card answers to something that just happened (offers.js says which and how). What the
 * card obliges to, with nothing to choose, is done by the table at once, as a step that can be
 * undone, and the slip of paper tells it for a moment. What is optional waits on the slip for
 * one press. Where there is something to choose the person points at it (choose.js): at once when the
 * card obliges to it, and after the press when it does not. Whoever goes on without it only leaves
 * it behind: it goes away with the step of the turn, with the card, or with the undo of what
 * brought it.
 *
 *   acted(told, before, action, game, at)   after each action, before the ways of playing see it
 *   came(step)                              a step of the turn that comes with no action
 *   went()                                  the game went back or on
 *   render()                                what is offered now, in its place
 *   atEnd()                                 whether something waits for the end step of this turn
 *   isAsking()                              whether there is something for the person to do now
 *   waiting(id)                             what the card asks for that only the person can do
 *   done(id)                                it was done
 *   take()                                  does the first one, as its button
 *   close()                                 leaves them all: true when there was something */
window.PlaySuggest = (() => {
  const root = document.getElementById("play-mat"),
    T = PlayTable,
    P = PlayGhostPlace,
    { make, icon, ownClicks } = PlayMenu,
    CHAIN = 20, // things done alone one after the other, past which it is a loop
    TOLD = 3200, // ms that what was done stays in sight
    MOST = 3, // rows where there is room for them
    MADE = ["Treasure", "Food", "Clue", "Blood", "Map", "Gold", "Powerstone", "Junk"];
  let watch = PlayOffers.watch(),
    offers = [],
    hand = [], // what the table saw come and does not know how to do: { id, def, side, says, turn, at }
    chain = 0,
    did = [], // what was just done alone: { def, side, text }
    fades = 0,
    choosing = null, // the offer whose cards are being pointed at
    told = "", // what was last said out loud
    drawn = "", // what the slip shows
    stood = null; // where it lies, and for what sizes
  const slip = ownClicks(make("div", "play-offer")),
    say = make("p", "sr-only");
  slip.setAttribute("role", "group");
  slip.hidden = true;
  say.setAttribute("role", "status");
  root.querySelector(".play-stage").after(slip, say);

  const game = () => PlayUI.game,
    isOn = () => game().options.suggest !== false,
    // The step it is. In the turn of the horde they wait for the person.
    stepNow = () => (PlayModes.away?.() ? "away" : `${game().turn} ${PlayUI.phase}`);

  /* ---- What waits ---- */

  function kindOf(each, { def }) {
    const all = PlayUI.tokens() || PlayUI.dealt.tokens.map((key) => PlayUI.dealt.defs[key]),
      from = game().defs[def];
    if (each.do === "helper") return PlayOffers.helperFor(each.which, { all, parts: PlayUI.partsFor(from, true) });
    return PlayOffers.tokenFor(PlayOffers.tokenOf(each), { own: PlayUI.madeFrom(from, all), all, parts: PlayUI.partsFor(from) });
  }
  // A token that could be anything is left to the person.
  const COMES = ["create", "helper", "amass", "incubate"],
    isKnown = (offer) => offer.does.every((each) => !COMES.includes(each.do) || kindOf(each, offer)),
    left = (offer) => PlayOffers.parts(game(), offer),
    ready = () => offers.filter((offer) => left(offer).length);
  function add(found, at) {
    offers.push(...found.filter(isKnown).map((offer) => ({ ...offer, says: PlayOffers.saysOf(offer), at })));
    const unknown = found.filter((offer) => !isKnown(offer)).map((offer) => ({ ...offer, says: PlayOffers.saysOf(offer) }));
    for (const { id, def, side, says, gone } of [...watch.byHand(), ...unknown])
      if (says && !hand.some((each) => each.id === id && each.says === says))
        hand.push({ id, def, side, says, gone, at, turn: game().turn });
  }
  /* They wait on their card until the person says it is done, the turn passes or the card leaves. */
  const isLeft = ({ id, gone, turn }) => turn === game().turn && (gone || PlayOffers.stands(game(), { id })),
    waiting = (id) => (isOn() ? hand.filter((each) => each.id === id && !each.gone && isLeft(each)).map(({ says }) => says) : []);
  function done(id) {
    hand = hand.filter((each) => each.id !== id);
    PlayTable.draw(game(), { still: true });
  }
  function acted(told, before, action, now, at) {
    const found = watch.acted(before, now, told, action, at);
    if (action.type !== "answer") chain = 0;
    if (action.type === "restart") offers = hand = [];
    if (now.options.suggest === false) return;
    PlayArrive.acted(before, now);
    add(found, at);
  }
  function came(step) {
    const at = PlayUI.record.at,
      found = watch.came(step, game(), at);
    if (isOn()) add(found, at);
    if (hand.some((each) => each.at === at)) T.draw(game(), { still: true });
  }
  // A watch of its own, so that nothing is taken as already offered.
  function atEnd() {
    if (!isOn()) return false;
    const other = PlayOffers.watch();
    return other.came("end", game()).some((offer) => !isKnown(offer) || left(offer).length) || other.byHand().length > 0;
  }
  const isAsking = () => (sift(), PlayPiles.isLooking() || ready().length > 0 || hand.length > 0);
  function went() {
    choosing = null;
    PlayChoose.stop();
    PlayArrive.clear();
    const { at } = PlayUI.record;
    watch.went(at);
    offers = offers.filter((offer) => offer.at <= at);
    hand = hand.filter((each) => each.at <= at);
  }
  function sift() {
    const step = stepNow();
    for (const offer of offers) if (!offer.step || offer.step === "away") offer.step = step;
    hand = hand.filter(isLeft);
    offers = isOn() ? offers.filter((offer) => offer.step === step && (offer.going || PlayOffers.stands(game(), offer))) : [];
  }

  /* ---- In words ---- */

  const locale = () => uiLangEntry(uiLang).tag;
  // The size never goes to a line of its own.
  function madeName({ name, power, toughness }) {
    if (power != null) return t("play.do.sized", { name: "*", size: `${power}/${toughness}` }).replace(" ", "\u00a0").replace("*", name);
    return MADE.includes(name) ? t("play.do.made." + name) : name;
  }
  function counterName(kind) {
    const name = PlayWords.counter(kind);
    if (/^[^a-z]/i.test(name) && /\d/.test(name)) return name;
    return t("play.do.kind", { kind: uiLang === "de" ? name : name.toLocaleLowerCase(locale()) });
  }
  // The words of the menus for what has them already.
  const OWN = { look: "play.lookN", draw: "play.drawN", mill: "play.millN", exile: "play.exileN", hurt: "play.do.lose" };
  function wordsOf(each, times, offer) {
    const { do: what, n: once, kind, on, token, tapped } = each,
      n = once * times,
      [one] = PlayOffers.onOf(game(), offer, each),
      name = one && PlayWords.nameOf(game(), one);
    if (OWN[what]) return plural(OWN[what], n, { n });
    if (what === "helper") return t("play.do." + each.which);
    if (what === "explore") return t("play.do.explore");
    if (what === "proliferate") return t("play.proliferateAll");
    if (what === "send") return t("play.do.send." + each.to);
    if (what === "untap" && on !== "host" && on !== "self") return t("play.do.untap." + on);
    if (what === "tap" || what === "untap") return t("play.do." + what, { name });
    if (what === "incubate") return plural("play.do.incubate", n, { n });
    if (what === "bolster" || on === "host" || (what === "amass" && one))
      return plural("play.do.count.on", n, { n, kind: counterName(kind && what === "count" ? kind : "+1/+1"), name });
    if (what === "amass") return wordsOf({ do: "create", n: 1, token: { ...PlayOffers.tokenOf(each), power: n, toughness: n } }, 1, offer);
    if (what === "player") return t("play.do." + kind, { n });
    if (what === "count")
      return plural(on === "self" ? "play.do.count" : "play.do.count." + on, n, { n, kind: counterName(kind) });
    if (what !== "create") return plural(`play.do.${what}`, n, { n });
    const made = madeName(token);
    return plural(tapped ? "play.do.createTapped" : "play.do.create", n, {
      n,
      what: made,
      a: /^([aeiou]|8|11\/|18\/)/i.test(made) ? "an" : "a",
    });
  }
  /* What the slip can say in the language of the person. The rest it says as the card does. */
  const SAID = new Set(["draw", "mill", "exile", "gain", "lose", "hurt", "look", "player", "create", "incubate", "amass", "bolster", "helper", "tap", "untap", "proliferate", "send", "count", "hit", "treat", "explore"]),
    ON = ["self", "host", "each", "others"],
    isSaid = (offer) =>
      !offer.going &&
      (!offer.says ||
      offer.does.every(({ do: what, n, on, who }) => SAID.has(what) && typeof n !== "object" && !who && (on === undefined || ON.includes(on)))),
    asksOf = (offer) => PlayOffers.asks?.(game(), offer) || [];
  function labelOf(group) {
    if (!isSaid(group[0])) return group[0].says || "";
    const does = left(group[0]),
      // Where the person looks at a card, each time is one of its own.
      once = does.some((each) => each.do === "look" || each.do === "explore"),
      times = once ? 1 : group.reduce((sum, { n }) => sum + n, 0),
      parts = does.map((each) => wordsOf(each, times, group[0])),
      low = parts.map((text, i) => (i ? text[0].toLocaleLowerCase(locale()) + text.slice(1) : text));
    return uiLang === "ja" ? low.join("、") : new Intl.ListFormat(locale(), { type: "conjunction" }).format(low);
  }
  const nameOf = ({ def, side }) => game().defs[def].faces[side || 0].name;

  /* ---- By itself ---- */

  /* What a card obliges to. In the turn of the other side it waits for the turn of the person, as
   * that one goes on by itself. Two cards that feed each other stop after a while and are asked. */
  function alone() {
    if (!isOn() || PlayPiles.isLooking() || PlayUI.isBusy() || choosing) return;
    sift();
    // What the person began goes on in any case.
    const waits = game().options.alone === false || PlayModes.away?.(),
      all = ready().filter(({ may, asked, going }) => !may && !asked && (going || !waits)),
      must = all.filter((offer) => !asksOf(offer).length);
    // What there is nothing to choose for is done before the person is asked about the others.
    if (!must.length && all.length) {
      all[0].asked = true;
      return choose(all[0]);
    }
    if (!must.length) return;
    if (chain >= CHAIN && !must.every(({ going }) => going)) return must.forEach((offer) => (offer.asked = true));
    chain++;
    // Of what the person began, there is nothing to tell.
    did = [...PlayOffers.grouped(must.filter(({ going }) => !going)).map((group) => ({ def: group[0].def, side: group[0].side, text: labelOf(group) })), ...(chain > 1 ? did : [])].slice(0, MOST);
    clearTimeout(fades);
    fades = setTimeout(() => ((did = []), render()), TOLD);
    answer(must);
  }
  function rowOfDone({ def, side, text }) {
    const row = make("div", "play-offer-row is-done"),
      art = make("i", "play-offer-art");
    art.append(...PlayLog.cropOf(game().defs[def], side || 0));
    const line = make("p", "play-says", text);
    line.insertAdjacentHTML("afterbegin", icon("M5 12.5l4.5 4.5L19 7.5"));
    row.append(art, make("b", "", nameOf({ def, side })), line);
    return row;
  }

  /* ---- Yes and no ---- */

  /* What the person started: a spell that resolves, or an ability that was paid for (resolve.js).
   * It goes on by itself to its end, whoever's turn it is. */
  function run(offer) {
    const one = { ...offer, going: true, at: PlayUI.record.at, step: stepNow() };
    if (!isKnown(one) || !left(one).length) {
      if (one.last) PlayUI.act(one.last);
      return;
    }
    offers.unshift(one);
    answer([one]);
  }
  /* One choice after the other, each time it answered. Who gives up in the middle finds it again on
   * the slip, with nothing done, and what the person had started is as if it was not. */
  function choose(offer) {
    const { n } = offer,
      chosen = {},
      name = nameOf(offer),
      at = T.item(offer.id)?.place && P.around(T.item(offer.id).place),
      so = { ...offer, chosen };
    choosing = offer;
    hide();
    const back = () => {
      if (choosing !== offer) return;
      choosing = null;
      if (offer.going && !offer.begun) offers = offers.filter((each) => each !== offer);
      render();
    };
    const next = () => {
      if (choosing !== offer) return;
      const [ask] = asksOf(so);
      if (ask?.x) return PlayChoose.number({ title: name, at, then: (x) => ((so.x = x), next()), back });
      const take = (ids) => ((chosen[ask.i] = ids), next());
      if (ask?.kind === "mana") {
        const options = ask.ids.map((mana) => ({ value: mana, text: [...new Set(mana)].map(PlayWords.color).join(" + ") }));
        return PlayChoose.pick({ title: t("play.arrive.color"), options, at, then: take, back });
      }
      if (ask) return PlayChoose.ask({ ...ask, away: isAway(so, ask), from: offer.id, name, then: take, back });
      choosing = null;
      offers = offers.filter((each) => each !== offer);
      if (n > 1) offers.unshift({ ...offer, n: n - 1, asked: false });
      const ready = { ...so, n: 1 };
      offers.unshift(ready);
      answer([ready], true);
    };
    next();
  }
  /* An opponent of whom there are no cards here has them somewhere else: the person knows what it
   * points at, and here nothing happens to it. */
  function isAway({ does }, { i }) {
    const { on, who } = does[i],
      point = on?.target ? on : who;
    if (game().horde || !point?.target) return false;
    // Of the opponents of a race the numbers are here, and their cards are not.
    if (typeof point.target === "string") return !game().race || point.target === "any" || !!point.walkers;
    return point.side !== "mine" && !/hand|library/.test(point.zone || "");
  }
  function answer(group, isAsked = false) {
    sift();
    const asking = !isAsked && group.find((offer) => offers.includes(offer) && asksOf(offer).length);
    if (asking) {
      // The others of its kind wait for their turn on the slip.
      const sure = group.filter((offer) => !asksOf(offer).length);
      if (sure.length) answer(sure);
      return choose(asking);
    }
    const yes = group.filter((offer) => offers.includes(offer));
    offers = offers.filter((offer) => !yes.includes(offer));
    const { action, look, rest, undone = [] } = PlayOffers.answer(game(), yes, kindOf);
    // A spell goes to its place with the last thing it does.
    for (const { last, id } of yes) if (last && !rest.some((each) => each.id === id)) action.then.push(last);
    if (action.then.length) PlayUI.act(action);
    // A number that nobody can tell from here is for the person.
    for (const { id, def, side, says, gone } of undone)
      if (says) hand.push({ id, def, side, says, gone, at: PlayUI.record.at, turn: game().turn });
    // What comes after a card that has to be looked at waits for that, and goes with its undo.
    offers.unshift(...rest.map((offer) => ({ ...offer, at: PlayUI.record.at, may: false, asked: false, going: true, begun: true })));
    if (look) PlayPiles.look(look);
    render();
  }
  function drop(group) {
    offers = offers.filter((offer) => !group.includes(offer));
    render();
  }
  function take() {
    const [first] = PlayOffers.grouped(ready());
    if (first && !slip.hidden) answer(first);
  }
  function close() {
    if (slip.hidden || slip.matches(".is-telling")) return false;
    drop(offers);
    return true;
  }

  /* ---- The slip ---- */

  // Whoever was on it with the keyboard goes on from the row that took its place.
  function pressed(run) {
    return () => {
      const held = slip.contains(document.activeElement) && document.activeElement.matches(":focus-visible");
      run();
      if (held) (slip.querySelector(".is-yes") || root).focus({ preventScroll: true });
    };
  }
  function button(kind, text, run) {
    const el = make("button", kind, text);
    el.type = "button";
    el.addEventListener("click", pressed(run));
    return el;
  }
  function rowOf(group, first) {
    const row = make("div", "play-offer-row"),
      said = isSaid(group[0]),
      yes = button("is-yes", said ? labelOf(group) : t("play.resolve"), () => answer(group)),
      no = button("icon-button", "", () => drop(group)),
      name = nameOf(group[0]),
      art = make("i", "play-offer-art");
    art.ariaHidden = "true";
    art.append(...PlayLog.cropOf(game().defs[group[0].def], group[0].side || 0));
    if (first) yes.setAttribute("aria-keyshortcuts", "O");
    yes.setAttribute("aria-label", `${name}. ${yes.textContent}`);
    no.setAttribute("aria-label", `${t("dlg.close")}, ${name}`);
    no.innerHTML = icon("M6 6l12 12M18 6L6 18");
    row.append(art, make("b", "", name), yes, no);
    if (!said) {
      row.classList.add("is-worded");
      if (group[0].says) yes.before(make("p", "play-says", group[0].says));
    }
    return row;
  }
  // What a card that is not on the table any more left to do: its words, and a button for when it is
  // done. The others say it on themselves.
  function rowOfLeft(each) {
    const row = make("div", "play-offer-row is-left"),
      art = make("i", "play-offer-art"),
      yes = button("is-yes", t("play.swapDone"), () => {
        hand = hand.filter((one) => one !== each);
        render();
      });
    art.ariaHidden = "true";
    art.append(...PlayLog.cropOf(game().defs[each.def], each.side || 0));
    yes.setAttribute("aria-label", `${nameOf(each)}. ${yes.textContent}`);
    row.append(art, make("b", "", nameOf(each)), make("p", "play-says", each.says), yes);
    return row;
  }
  const shape = () => {
    const { how, W } = T.boxes();
    return how === "lying" ? "lying" : how === "upright" && W <= 760 ? "strip" : "beside";
  };
  const isSeen = (el) => el.checkVisibility() && el.offsetWidth,
    boxOf = (el) => {
      const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect();
      return { x, y, w, h };
    },
    boxesOf = (what) => [...root.querySelectorAll(what)].filter(isSeen).map(boxOf);

  // `most` is how many rows there is room for.
  function render(most = MOST) {
    if (!PlayUI.isOpen()) return;
    // What a card asks as it enters comes before what it does.
    if (!PlayUI.isBusy() && PlayArrive.next()) return hide();
    alone();
    sift();
    const groups = PlayOffers.grouped(ready()),
      left = isOn() ? hand.filter(({ gone }) => gone) : [],
      how = shape(),
      // The cards being looked at are before this, and so is a question of the ghost where there
      // is only one place for both.
      waits = PlayPiles.isLooking() || !!choosing || (how !== "beside" && boxesOf(".gh-slip").length > 0);
    if (!(groups.length || left.length || did.length) || waits) return hide();
    const room = how === "beside" ? most : 1,
      shown = groups.slice(0, room),
      after = left.slice(0, room - shown.length),
      done = shown.length + after.length ? [] : did.slice(0, how === "lying" ? 1 : MOST),
      state = JSON.stringify([uiLang, how, groups.length, shown.map((group) => [group[0].def, nameOf(group[0]), labelOf(group)]), after.map(({ id, says }) => [id, says]), done]),
      fresh = slip.hidden;
    if (state !== drawn || fresh) {
      drawn = state;
      slip.dataset.how = how;
      slip.replaceChildren(...shown.map((group, i) => rowOf(group, !i)), ...after.map(rowOfLeft), ...done.map(rowOfDone));
      slip.classList.toggle("is-telling", done.length > 0);
      if (groups.length > 1) {
        const all = button("is-all", t("play.do.all", { n: groups.length }), () => answer(ready()));
        if (how === "beside") slip.append(all);
        else slip.firstChild.lastChild.before(all);
      }
    }
    slip.hidden = false;
    if (fresh) slip.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: "linear" });
    // Where all of them would lie over a card, the first one is enough.
    if (!place(how) && shown.length + after.length > 1) return render(1);
    const text = [...groups.map((group) => `${nameOf(group[0])}. ${labelOf(group)}`), ...after.map((each) => `${nameOf(each)}. ${each.says}`), ...done.map((each) => `${nameOf(each)}. ${each.text}`)].join(". ") + (groups.length ? ", O." : "");
    if (text !== told) say.textContent = told = text;
  }
  function hide() {
    slip.hidden = true;
    say.textContent = told = drawn = "";
    stood = null;
  }
  /* Over the yellow button, or as near to it as there is a place with nothing under it. It stays
   * there until something comes to lie under it. On a phone it has its own place: over the foot
   * of the piles, and on its side over the graveyard and the exile (play-panels.css). */
  function place(how) {
    slip.style.cssText = "";
    if (how === "lying") return true;
    const turns = boxOf(root.querySelector(".play-turns"));
    if (how === "strip") {
      slip.style.bottom = Math.round(root.getBoundingClientRect().bottom - turns.y + 4) + "px";
      return true;
    }
    const w = slip.offsetWidth,
      h = slip.offsetHeight,
      sizes = [innerWidth, innerHeight, w, h].join(),
      others = boxesOf(
        ".mz-card, [data-keep-clear], [data-under-bar], .gh-slip, .gh-attack, .gh-card, .play-bar, .play-life, .play-turns, .play-tools, .play-panel",
      );
    for (const [id, { place }] of T.items)
      if (place && ["battlefield", "stack", "hand"].includes(T.zoneOf(id))) others.push(P.around(place));
    if (stood?.sizes !== sizes || others.some((box) => P.shared(box, { ...stood, w, h })))
      stood = {
        sizes,
        ...P.aside({
          area: { x: 6, y: 6, w: innerWidth - 12, h: innerHeight - 12 },
          w,
          h,
          want: { x: turns.x + turns.w - w, y: turns.y - h - 14 },
          others,
          light: boxesOf(".play-place, .mz-spot, .mz-name"),
        }),
      };
    slip.style.left = Math.round(stood.x) + "px";
    slip.style.top = Math.round(stood.y) + "px";
    return stood.clear;
  }
  function clear() {
    watch = PlayOffers.watch();
    offers = hand = did = [];
    choosing = null;
    PlayArrive.clear();
    clearTimeout(fades);
    hide();
  }
  // One of a kind of token, as the slip would say it.
  const creating = (def) => wordsOf({ do: "create", n: 1, token: def.faces?.[0] || def }, 1, {});

  return { creating, run, waiting, done, acted, came, went, atEnd, isAsking, render, take, close, clear };
})();
