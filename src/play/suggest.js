/* What a card answers to something that just happened (offers.js says which and how). It waits on
 * the slip of paper until the person resolves it, and where there is something to choose the
 * person then points at it (choose.js). The turn does not go on over what a card obliges to: it is
 * resolved, or left with the cross. What is optional is left by going on: it goes away with the
 * step of the turn, with the card, or with the undo of what brought it. Who asks for it in the
 * menu of the table has what is obliged done at once (`alone`), and the slip tells it for a moment.
 *
 * The slip is also the stack: the spells that wait and the abilities that wait are in it, the last
 * to come on top. What is on top has its buttons, and the rest is under it with no more than its
 * name, until what is over it is done.
 *
 *   acted(told, before, action, game, at)   after each action, before the ways of playing see it
 *   came(step)                              a step of the turn that comes with no action
 *   went()                                  the game went back or on
 *   run(offer, copies)                      what the person started, to its end
 *   render()                                what is offered now, in its place
 *   atEnd()                                 whether something waits for the end step of this turn
 *   isAsking()                              whether there is something for the person to do now
 *   waiting(id)                             what the card asks for that only the person can do
 *   done(id, says)                          it was done, all of it or what has those words
 *   insists()                               whether the turn has to wait, which the slip then shows
 *   take()                                  does the first one, as its button
 *   attacking(sent)                         what comes before the damage of an attack, as a promise
 *   isTop(id)                               whether a spell is the next to resolve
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
  const watching = () => PlayOffers.watch({ modes: true, unsure: true });
  let watch = watching(),
    offers = [],
    cast = new Map(), // the step of the game in which each spell went to the stack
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
    isKnown = (offer) => (offer.does || []).every((each) => !COMES.includes(each.do) || kindOf(each, offer)),
    left = (offer) => (offer.modes ? [] : PlayOffers.parts(game(), offer)),
    all = () => offers.filter((offer) => offer.modes || left(offer).length),
    /* A spell that was cast after it came is over it. What the spell itself set off as it was cast
     * is over the spell. */
    stack = () => game().seats[0].zones.stack,
    castAt = (id) => cast.get(id) ?? -1,
    isUnder = ({ at, going }) => !going && stack().some((id) => castAt(id) > at),
    // The last to come is over the others, and of the ones that came together none is.
    ready = () => all().filter((offer) => !isUnder(offer)).sort((a, b) => b.at - a.at),
    isTop = (id) => stack().at(-1) === id && !ready().length;
  // For who counts how the site is used (src/usage/usage-play.js).
  const tell = (how, offers) => offers.length && document.dispatchEvent(new CustomEvent("playcount", { detail: { what: "solved", how, offers } }));
  const toHand = (each) => (hand.push(each), tell("hand", [each]));
  function add(found, at) {
    offers.push(...found.filter(isKnown).map((offer) => ({ ...offer, says: PlayOffers.saysOf(offer), at })));
    const unknown = found.filter((offer) => !isKnown(offer)).map((offer) => ({ ...offer, says: PlayOffers.saysOf(offer) }));
    for (const { id, def, side, says, gone } of [...watch.byHand(), ...unknown])
      if (says && !hand.some((each) => each.id === id && each.says === says))
        toHand({ id, def, side, says, gone, at, turn: game().turn });
  }
  /* They wait on their card until the person says it is done, the turn passes or the card leaves. */
  const isLeft = ({ id, gone, turn }) => turn === game().turn && (gone || PlayOffers.stands(game(), { id })),
    waiting = (id) => (isOn() ? hand.filter((each) => each.id === id && !each.gone && isLeft(each)).map(({ says }) => says) : []);
  function done(id, says) {
    hand = hand.filter((each) => each.id !== id || (says && each.says !== says));
    PlayTable.draw(game(), { still: true });
  }
  function acted(told, before, action, now, at) {
    const found = watch.acted(before, now, told, action, at),
      were = before.seats[0].zones.stack;
    for (const id of now.seats[0].zones.stack) if (!were.includes(id)) cast.set(id, at);
    if (action.type !== "answer") chain = 0;
    goesOn = true;
    if (action.type === "restart") offers = hand = [];
    for (const { what, ids, attacking: by } of told) if (/^(?:create|move)$/.test(what) && by) joined.push({ by, ids });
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
  /* What has to come before the blows of an attack that is about to be made: `sent` has who goes at
   * whom ({ horde: ids } or { 0: ids }). It tells when all of it was answered, with the ones
   * that came already attacking, and with `false` that the game went elsewhere meanwhile. */
  let before = null,
    joined = [], // { by, ids } of the ones that came already attacking
    goesOn = false; // the last thing was done, and not undone
  function attacking(sent) {
    before?.(false);
    before = null;
    joined = [];
    if (!isOn()) return Promise.resolve(joined);
    add(watch.attacking(sent, game(), PlayUI.record.at), PlayUI.record.at);
    return new Promise((done) => {
      before = done;
      render();
    });
  }
  // Nothing is left of what the attack set off.
  function settled() {
    if (!before || choosing || PlayChoose.isOn() || PlayPiles.isLooking() || PlayUI.isBusy() || ready().length || stack().length) return;
    const done = before;
    before = null;
    done(joined);
  }
  // A watch of its own, so that nothing is taken as already offered.
  function atEnd() {
    if (!isOn()) return false;
    const other = watching();
    return other.came("end", game()).some((offer) => !isKnown(offer) || offer.modes || left(offer).length) || other.byHand().length > 0;
  }
  const isAsking = () => (sift(), PlayPiles.isLooking() || all().length > 0 || hand.length > 0);
  function went() {
    choosing = null;
    goesOn = false;
    before?.(false);
    before = null;
    // The spell that was asking may not be there now.
    if (held) PlayMenu.close();
    held = false;
    PlayChoose.stop();
    PlayArrive.clear();
    const { at } = PlayUI.record;
    watch.went(at);
    for (const [id, when] of cast) if (when > at) cast.delete(id);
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
    // The ones that come attacking are in the attack already, and that needs no words.
    joining = (offer) => (each) => !(offer.coming && each.do === "hand" && each.attacking),
    isSaid = (offer) =>
      !offer.going &&
      !offer.modes &&
      !offer.unless &&
      !offer.unsure &&
      (!offer.says ||
      offer.does.filter(joining(offer)).every(({ do: what, n, on, who, may, hang, if: asked, divide, by }) => SAID.has(what) && typeof n !== "object" && !who && !may && hang == null && !asked && !divide && !by && (on === undefined || ON.includes(on)))),
    asksOf = (offer) => PlayOffers.asks?.(game(), offer) || [],
    needsMore = (offer) => !!offer.modes || asksOf(offer).length > 0;
  function labelOf(group) {
    if (!isSaid(group[0])) return group[0].says || "";
    const does = left(group[0]).filter(joining(group[0])),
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
    const waits = !game().options.alone || PlayModes.away?.(),
      all = ready().filter(({ may, asked, going }) => !may && !asked && (going || !waits)),
      must = all.filter((offer) => !needsMore(offer));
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
    for (const offer of must) offer.alone = true;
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
  function run(offer, copies = []) {
    held = false;
    const [one, ...others] = [offer, ...copies].map((each) => ({ ...each, going: true, at: PlayUI.record.at, step: stepNow() }));
    if (!isKnown(one) || !left(one).length) {
      if (one.last) PlayUI.act(one.last);
      return;
    }
    // The copies of a spell come after what was paid for it.
    offers.unshift(one, ...others);
    answer([one]);
  }
  /* One choice after the other, each time it answered. Who gives up in the middle finds it again on
   * the slip, with nothing done, and what the person had started is as if it was not. */
  function choose(offer) {
    if (offer.modes) return chooseMode(offer);
    const { n } = offer,
      chosen = {},
      name = offer.name || nameOf(offer),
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
      if (ask?.ask) return special(ask, { offer, name, at, back, take: (ids) => ((chosen[ask.i] = ids), next()) });
      if (ask?.x) return PlayChoose.number({ title: name, ...(ask.says && { says: saidWith(so, ask.says).replaceAll("~", name), what: ask.says.replaceAll("~", name) }), at, then: (x) => ((so.x = x), next()), back });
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
  // Something of a card that is only for the person, told on the slip.
  function leave(id, says) {
    const { def, side } = game().cards[id];
    toHand({ id, def, side, says, gone: true, at: PlayUI.record.at, turn: game().turn });
  }
  // The sentence of the card that has these words, or only them.
  const saidWith = ({ says }, words) => (says || "").split(/\n|(?<=\.) /).find((each) => each.includes(words)) || words[0].toUpperCase() + words.slice(1);
  const COLORS = { White: "W", Blue: "U", Black: "B", Red: "R", Green: "G" };
  // One of a few ways to do it, in the language of the person when it is something the slip can say.
  const NAMED = { You: "play.you", "Another player": "play.otherPlayer", Spell: "play.aSpell", Ability: "play.anAbility" };
  function wayOf(does, says, offer) {
    if (Object.hasOwn(NAMED, says)) return t(NAMED[says]);
    const [each] = does;
    if (does.length > 1) return says;
    if (each.do === "count" && !/counter/.test(says)) return PlayWords.given(each.kind);
    if (each.do === "mana" && COLORS[says]) return PlayWords.color(COLORS[says]);
    if (each.do === "pump") return PlayWords.counter(says);
    if (each.do === "raise" && each.on?.zone) return PlayWords.zone(each.on.zone);
    const one = typeof each.on === "object" && PlayOffers.onOf(game(), offer, each)[0],
      isKnown = SAID.has(each.do) && typeof each.n !== "object" && (!each.on || ON.includes(each.on) || (one && /^(?:tap|untap|send)$/.test(each.do)));
    return isKnown ? wordsOf(each, 1, offer) : says;
  }
  // What is not only some cards to point at (offers.js, `asks`).
  function special(ask, { offer, name, at, take, back }) {
    const { ids, options, ways, says, card, mana } = ask,
      title = t("play.chooseFor", { name }),
      wordsOf = (id) => PlayWords.nameOf(game(), id),
      more = { ...ask, from: offer.id, name, at, then: take, back };
    const how = {
      may: () =>
        PlayChoose.pick({
          title: ids?.length === 1 && ids[0] !== offer.id ? `${name}, ${wordsOf(ids[0])}` : name,
          says: says || offer.says,
          options: [
            { text: t("play.resolve") + (mana ? ` ${mana}` : ""), value: "yes", main: true },
            { text: t("play.skip"), value: "" },
          ],
          at,
          then: ([yes]) => take(yes ? [yes] : []),
          back,
        }),
      mode: () => PlayChoose.pick({ title, options: options.map((text, i) => ({ text: ways ? wayOf(ways[i], text, offer) : text, value: ids[i] })), at, then: take, back }),
      color: () => PlayChoose.pick({ title: t("play.arrive.color"), options: PlayArrive.optionsOf("color"), at, then: take, back }),
      type: () => PlayChoose.pick({ title: t("play.arrive.type"), options: PlayArrive.optionsOf("type"), at, then: take, back }),
      divide: () => PlayChoose.divide(more),
      dig: () => PlayChoose.ask(more),
      order: () => PlayChoose.ask({ ...more, order: true }),
      discover: () => PlayChoose.pick({ title: wordsOf(card), options: [{ text: t("play.cast"), value: "cast" }, { text: PlayWords.zone("hand"), value: "hand" }], at, then: take, back }),
    };
    how[ask.ask]();
  }
  /* Which of the things it says, before what they are about. One that the table does not know how to
   * do is left to the person, as any other. */
  function chooseMode(offer) {
    const { least, most, list } = offer.modes,
      item = T.item(offer.id),
      off = (mode) => PlayOffers.isPicked(game(), offer.id, offer.modes, mode);
    // The ones of the same kind before it took what there was.
    if (list.every(off)) return drop([offer]);
    choosing = offer;
    hide();
    PlayChoose.pick({
      title: t("play.chooseFor", { name: nameOf(offer) }),
      options: list.map((mode, i) => ({ text: mode.says.replace(/^[•+]\s*/, ""), value: i, off: off(mode) })),
      least,
      most: Math.min(most, list.length),
      at: item?.place && P.around(item.place),
      then: (places) => {
        choosing = null;
        const i = offers.indexOf(offer);
        if (i < 0) return render();
        for (const { says } of places.map((place) => list[place]).filter(({ does }) => !does))
          toHand({ id: offer.id, def: offer.def, side: offer.side, says, gone: offer.gone, at: PlayUI.record.at, turn: game().turn });
        const one = PlayOffers.picked(offer, places);
        if (!one.does.length) return drop([offer]);
        offers[i] = { ...one, n: 1, says: offer.says };
        if (offer.n > 1) offers.splice(i + 1, 0, { ...offer, n: offer.n - 1, asked: false });
        answer([offers[i]]);
      },
      back: () => {
        if (choosing !== offer) return;
        choosing = null;
        render();
      },
    });
  }
  /* An opponent of whom there are no cards here has them somewhere else: the person knows what it
   * points at, and here nothing happens to it. */
  function isAway({ does }, { i }) {
    const { on, who, with: other } = does[i],
      point = [on, other, on?.side].find((each) => each?.target) || who;
    if (game().horde || !point?.target) return false;
    // Of the opponents of a race the numbers are here, and their cards are not.
    if (typeof point.target === "string") return !game().race || point.target === "any" || !!point.walkers;
    return point.side !== "mine" && !/hand|library/.test(point.zone || "");
  }
  function answer(group, isAsked = false) {
    sift();
    const asking = !isAsked && group.find((offer) => offers.includes(offer) && needsMore(offer));
    if (asking) {
      // The others of its kind wait for their turn on the slip.
      const sure = group.filter((offer) => !needsMore(offer));
      if (sure.length) answer(sure);
      return choose(asking);
    }
    const yes = group.filter((offer) => offers.includes(offer));
    offers = offers.filter((offer) => !yes.includes(offer));
    // What is left of one for later is still the same one.
    for (const offer of yes.filter(({ counted }) => !counted)) {
      tell(offer.going ? "cast" : offer.may ? "yes" : offer.alone ? "alone" : "chosen", [offer]);
      offer.counted = true;
    }
    const { action, look, rest, undone = [] } = PlayOffers.answer(game(), yes, kindOf);
    // A spell goes to its place with the last thing it does.
    for (const { last, id } of yes) if (last && !rest.some((each) => each.id === id) && !action.then.some((each) => each.type === "move" && each.ids?.includes(id))) action.then.push(last);
    if (action.then.length) PlayUI.act(action);
    // A number that nobody can tell from here is for the person.
    for (const { id, def, side, says, gone } of undone)
      if (says) toHand({ id, def, side, says, gone, at: PlayUI.record.at, turn: game().turn });
    // What comes after a card that has to be looked at waits for that, and goes with its undo.
    offers.unshift(...rest.map((offer) => ({ ...offer, at: PlayUI.record.at, may: false, asked: false, going: true, begun: true })));
    if (look) PlayPiles.look(look);
    render();
  }
  // What a card obliges to is not passed over by going on with the turn.
  function insists() {
    if (slip.hidden || PlayModes.away?.() || !ready().some(({ may, unsure }) => !may && !unsure)) return false;
    const row = slip.querySelector(".play-offer-row");
    if (T.isCalm()) row.querySelector(".is-yes")?.focus({ preventScroll: true });
    else slip.animate([{ scale: 1 }, { scale: 1.05 }, { scale: 1 }], { duration: 260, easing: "ease-in-out" });
    say.textContent = "";
    requestAnimationFrame(() => (say.textContent = told));
    return true;
  }
  function drop(group) {
    tell("no", group.filter(({ modes }) => !modes));
    offers = offers.filter((offer) => !group.includes(offer));
    render();
  }
  function take() {
    if (slip.hidden) return;
    const [first] = PlayOffers.grouped(ready()),
      top = stack().at(-1);
    if (first) answer(first);
    else if (top) PlayMoves.resolve(top);
  }
  function close() {
    if (slip.hidden || slip.matches(".is-telling") || !ready().length) return false;
    drop(ready());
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
      // Of what is optional the button says what it does, and what is obliged is resolved.
      isShort = said && group[0].may,
      yes = button("is-yes", isShort ? labelOf(group) : t("play.resolve"), () => answer(group)),
      no = button("icon-button", "", () => drop(group)),
      name = nameOf(group[0]),
      art = make("i", "play-offer-art");
    art.ariaHidden = "true";
    art.append(...PlayLog.cropOf(game().defs[group[0].def], group[0].side || 0));
    if (first) yes.setAttribute("aria-keyshortcuts", "O");
    yes.setAttribute("aria-label", `${name}. ${yes.textContent}${isShort ? "" : `. ${labelOf(group)}`}`);
    no.setAttribute("aria-label", `${t("dlg.close")}, ${name}`);
    no.innerHTML = icon("M6 6l12 12M18 6L6 18");
    row.append(art, make("b", "", name), yes, no);
    if (!isShort) {
      const says = labelOf(group) || group[0].says;
      row.classList.add("is-worded");
      if (says) yes.before(make("p", "play-says", says));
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
  /* ---- The stack ---- */

  // A spell that waits, as a row with its button while nothing is over it.
  function rowOfSpell(id) {
    const row = make("div", "play-offer-row is-spell"),
      name = PlayCosts.nameOf(game(), id),
      yes = button("is-yes", t("play.resolve"), () => PlayMoves.resolve(id));
    yes.setAttribute("aria-label", `${name}. ${yes.textContent}`);
    yes.setAttribute("aria-keyshortcuts", "O");
    row.append(artOf(game().cards[id]), make("b", "", name), yes);
    return row;
  }
  function artOf({ def, side }) {
    const art = make("i", "play-offer-art");
    art.ariaHidden = "true";
    art.append(...PlayLog.cropOf(game().defs[def], side || 0));
    return art;
  }
  /* What waits under the top, the next one first: { id } of a spell or { group } of an ability. */
  function under(groups) {
    const spells = stack().map((id, i) => ({ id, at: castAt(id), i })),
      held = PlayOffers.grouped(all().filter(isUnder)).map((group) => ({ group, at: group[0].at, i: -1 }));
    if (!groups.length) spells.pop();
    // Of what came at once, the ability is over the spell that set it off.
    return [...spells, ...held].sort((a, b) => b.at - a.at || !!b.group - !!a.group || b.i - a.i);
  }
  /* One of them, whose menu does it out of its turn: the table is of the person. */
  function waitOf({ id, group }) {
    const name = id ? PlayCosts.nameOf(game(), id) : nameOf(group[0]),
      row = make("button", "play-wait"),
      says = group && (labelOf(group) || group[0].says);
    row.type = "button";
    row.append(artOf(id ? game().cards[id] : group[0]), make("b", "", name), make("span", "", says || ""));
    row.setAttribute("aria-label", says ? `${name}. ${says}` : name);
    row.addEventListener("click", () => {
      if (id) return PlayCardMenu.open(id);
      PlayMenu.open({
        name,
        kind: "todo",
        at: boxOf(row),
        rows: () => [
          { title: name },
          { node: make("p", "play-says", says) },
          { main: true, text: t("play.resolve"), act: () => answer(group) },
          { text: t("play.skip"), act: () => drop(group) },
        ],
      });
    });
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
    settled();
    sift();
    // The card of the turn comes once the upkeep has nothing more to do (`hold` in game.js). After an
    // undo it waits for the person, or nobody could go back from it.
    if (goesOn && game().holding && !(ready().length || stack().length || choosing || held || PlayPiles.isLooking() || PlayUI.isBusy())) return void PlayUI.act({ type: "draw", step: true });
    const groups = PlayOffers.grouped(ready()),
      left = isOn() ? hand.filter(({ gone }) => gone) : [],
      how = shape(),
      // The cards being looked at are before this, and so is a question of the ghost where there
      // is only one place for both.
      waits = PlayPiles.isLooking() || !!choosing || held || (how !== "beside" && boxesOf(".gh-slip").length > 0);
    if (!(groups.length || left.length || did.length || stack().length) || waits) return hide();
    const room = how === "beside" ? most : 1,
      shown = groups.slice(0, room),
      // With nothing over it, the last spell is the one that resolves.
      top = groups.length ? null : stack().at(-1),
      waiting = [...groups.slice(room).map((group) => ({ group })), ...under(groups)],
      after = left.slice(0, Math.max(0, room - shown.length - (top ? 1 : 0))),
      done = shown.length + after.length || top ? [] : did.slice(0, how === "lying" ? 1 : MOST),
      state = JSON.stringify([uiLang, how, groups.length, shown.map((group) => [group[0].def, nameOf(group[0]), labelOf(group)]), after.map(({ id, says }) => [id, says]), done, top, waiting.map(({ id, group }) => id || [group[0].def, labelOf(group)])]),
      fresh = slip.hidden;
    if (state !== drawn || fresh) {
      drawn = state;
      slip.dataset.how = how;
      slip.replaceChildren(...shown.map((group, i) => rowOf(group, !i)), ...(top ? [rowOfSpell(top)] : []), ...after.map(rowOfLeft), ...done.map(rowOfDone));
      slip.classList.toggle("is-telling", done.length > 0);
      slip.classList.toggle("is-stack", !!top || waiting.length > 0);
      const all = groups.length > 1 && button("is-all", t("play.do.all", { n: groups.length }), () => answer(ready()));
      if (all && how !== "strip") slip.append(all);
      if (waiting.length) {
        const box = make("div", "play-waits");
        box.setAttribute("role", "group");
        box.setAttribute("aria-label", t("play.after"));
        box.append(make("small", "", t("play.after")), ...waiting.map(waitOf));
        // On a phone it is beside the ones it is also for.
        if (all && how === "strip") box.append(all);
        slip.append(box);
      }
    }
    slip.hidden = false;
    if (fresh) slip.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: "linear" });
    // Where it would lie over a card, the ones that wait are only their pictures.
    slip.classList.remove("is-tight");
    let clear = place(how);
    if (!clear && waiting.length) {
      slip.classList.add("is-tight");
      stood = null;
      clear = place(how);
    }
    // Where all of them would, the first one is enough.
    if (!clear && shown.length + after.length > 1) return render(1);
    const text = [...(top ? [PlayWords.nameOf(game(), top)] : []), ...groups.map((group) => `${nameOf(group[0])}. ${labelOf(group)}`), ...after.map((each) => `${nameOf(each)}. ${each.says}`), ...done.map((each) => `${nameOf(each)}. ${each.text}`)].join(". ") + (groups.length ? ", O." : "");
    if (text !== told) say.textContent = told = text;
  }
  // What a spell asks before it resolves is asked instead of the button that began it.
  let held = false;
  function hold(on) {
    held = on;
    on ? hide() : render();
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
    watch = watching();
    offers = hand = did = [];
    cast = new Map();
    before?.(false);
    before = null;
    choosing = null;
    PlayArrive.clear();
    clearTimeout(fades);
    hide();
  }
  // One of a kind of token, as the slip would say it.
  const creating = (def) => wordsOf({ do: "create", n: 1, token: def.faces?.[0] || def }, 1, {});

  return { creating, artOf, hold, isTop, attacking, leave, run, waiting, done, acted, came, went, atEnd, isAsking, insists, render, take, close, clear };
})();
