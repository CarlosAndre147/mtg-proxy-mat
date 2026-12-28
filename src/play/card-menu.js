/* What can be done to one card, with the key of each thing beside it. */
window.PlayCardMenu = (() => {
  const M = PlayMoves;
  const now = () => PlayUI.game;

  const ZONES = [
    ["battlefield", "B"],
    ["hand", "H"],
    ["graveyard", "G"],
    ["exile", "E"],
  ];
  // Everywhere the card may go from where it is.
  function ways(id, zone) {
    const rows = ZONES.filter(
      ([to]) => to !== zone && !(to === "battlefield" && (zone === "hand" || zone === "command" || zone === "stack")),
    ).map(([to, key]) => ({
      text: PlayWords.zone(to),
      key,
      act: () => M.send(id, to),
    }));
    rows.push(
      { text: t("play.toTop"), key: "Y", act: () => M.send(id, "library", "top") },
      { text: t("play.toBottom"), key: "Z", act: () => M.send(id, "library", "bottom") },
    );
    if (now().cards[id].commander && zone !== "command")
      rows.push({ text: PlayWords.zone("command"), act: () => M.send(id, "command") });
    return [{ rule: true }, { title: t("play.moveTo"), pairs: true }, ...rows];
  }
  function counters(id) {
    const card = now().cards[id],
      kinds = Object.keys(card.counters),
      first = kinds.includes("+1/+1") ? [] : ["+1/+1"];
    return [...first, ...kinds].map((kind) => ({
      steps: { text: PlayWords.counter(kind), value: card.counters[kind] || 0, change: (by) => M.count(id, kind, by) },
    }));
  }
  function field(id) {
    const card = now().cards[id];
    return [
      { text: card.tapped ? t("play.untap") : t("play.tap"), key: "T", act: () => M.tap(id) },
      M.canFlip(id) && { text: card.down ? t("play.faceUp") : t("play.flip"), key: "F", act: () => M.flip(id) },
      !card.down && { text: t("play.turnDown"), key: "V", act: () => M.down(id) },
      card.on
        ? { text: t("play.detach"), key: "A", act: () => PlayUI.act({ type: "attach", ids: [id], to: null }) }
        : { text: t("play.attach"), key: "A", act: () => PlayPointer.aim(id) },
      { text: t("play.clone"), key: "K", act: () => M.clone(id) },
      { rule: true },
      ...counters(id),
      { text: t("play.otherCounter"), stay: true, act: () => (choosing = true) },
      ...ways(id, "battlefield"),
    ];
  }
  let choosing = false;
  function kinds(id) {
    const form = document.createElement("form"),
      field = document.createElement("input"),
      add = document.createElement("button");
    form.className = "play-own";
    field.type = "text";
    field.maxLength = 24;
    field.placeholder = field.ariaLabel = t("play.ownCounter");
    add.textContent = t("add.btn");
    form.append(field, add);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const kind = field.value.trim();
      if (!kind) return;
      choosing = false;
      M.count(id, kind, 1);
      PlayMenu.render();
    });
    const has = now().cards[id].counters;
    return [
      { text: t("play.back"), stay: true, act: () => (choosing = false) },
      { rule: true },
      ...PlayWords.COUNTERS.filter((kind) => !has[kind]).map((kind) => ({
        text: PlayWords.counter(kind),
        stay: true,
        act: () => {
          choosing = false;
          M.count(id, kind, 1);
        },
      })),
      { node: form },
    ];
  }
  function rows(id, seen) {
    const zone = PlayTable.zoneOf(id);
    // It left while the menu was open: the menu goes with it.
    if (!zone || zone !== seen) return null;
    if (choosing) return kinds(id);
    if (zone === "battlefield") return field(id);
    const flip = zone !== "library" && now().cards[id] && PlayGame.defOf(now(), now().cards[id]).faces.length > 1;
    const { companion } = now().cards[id];
    const first = {
      sideboard: companion && { text: t("play.join"), key: "Enter", act: () => M.join(id) },
      hand: { text: t("play.play"), key: "Enter", act: () => M.play(id) },
      command: { text: t("play.cast"), key: "Enter", act: () => M.play(id) },
      stack: { text: t("play.resolve"), key: "Enter", act: () => M.resolve(id) },
    }[zone];
    return [
      first,
      zone === "hand" &&
        PlayCards.isSpell(M.faceOf(id).type) && {
          text: PlayWords.zone("battlefield"),
          key: "B",
          act: () => M.send(id, "battlefield"),
        },
      zone === "hand" && {
        text: t("play.playDown"),
        act: () => PlayUI.act({ type: "move", ids: [id], zone: "battlefield", down: true }),
      },
      flip && { text: t("play.flip"), key: "F", stay: true, act: () => M.flip(id) },
      zone === "command" && {
        steps: {
          text: t("play.tax"),
          value: (now().seats[0].tax[id] || 0) * 2,
          change: (by) => PlayUI.act({ type: "tax", id, by }),
        },
      },
      ...ways(id, zone),
    ];
  }
  function open(id, at, focus = false) {
    const card = now().cards[id],
      zone = PlayTable.zoneOf(id);
    if (!card || !zone) return;
    if (now().step === "opening") return void M.main(id);
    choosing = false;
    const item = PlayTable.item(id);
    item?.el.classList.add("is-current");
    PlayMenu.open({
      name: PlayWords.nameOf(now(), id),
      card: { def: PlayGame.defOf(now(), card), side: card.side },
      rows: () => rows(id, zone),
      at: at || boxOf(id),
      focus,
      onClose: () => item?.el.classList.remove("is-current"),
    });
  }
  function boxOf(id) {
    const el = PlayTable.item(id)?.el;
    if (!el) return { x: innerWidth / 2, y: innerHeight / 3 };
    const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect();
    return { x, y, w, h };
  }
  return { open };
})();
