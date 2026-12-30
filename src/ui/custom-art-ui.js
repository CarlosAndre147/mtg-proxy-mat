"use strict";

/* Putting the person's own picture and name on the open card. The picture is
 * placed on the card itself: dragged, pinched, scrolled closer or moved with
 * the arrows, seeing what will be printed. */
window.CustomArtUI = (() => {
  const dialog = $("card-dialog"),
    stage = $("art-stage"),
    canvas = $("art-canvas"),
    ctx = canvas.getContext("2d"),
    form = $("art-editor"),
    file = $("art-file"),
    name = $("art-name"),
    artist = $("art-artist"),
    // Power and toughness, or only the first for a loyalty.
    stats = [$("art-stat-0"), $("art-stat-1")],
    // The two texts of the box, by the name they are saved with.
    texts = {
      text: partFields($("art-parts"), { max: CustomArt.MAX_TEXT }),
      flavor: $("art-flavor"),
    },
    zoom = $("art-zoom"),
    message = $("art-message");
  const idle = window.requestIdleCallback || ((run) => setTimeout(run, 200));
  let work = null; // the card being changed and how it stands

  // Whether the picture may go in the place of the printed art, before seeing the scan.
  const hasWindow = (print, index) =>
    !!CustomArt.frameOf(print, index) ||
    HalfWindows.of(print).length > 0 ||
    CardMolds.of(print, index).length > 0;
  const frameNow = () => !work.windowless && hasWindow(work.print, work.index);

  /* ---- The texts ---- */

  // The words being written: those of the card or of its other half.
  const half = () => (work.half ? (work.side.second ||= { name: "" }) : work.side);
  // Where they can go on this scan, or nothing while that is not known.
  const places = () => (work.side.fit !== "card" && work.writes?.[work.half]) || null;
  const sourceNow = () => work.sources[work.half];

  // The numbers are those of one of the halves, or of the chosen one where both have them.
  const numbered = () => {
    const found = (work.side.fit !== "card" && work.stats) || [];
    return found[work.half] ? work.half : found.indexOf(true);
  };
  const statsSide = () => (numbered() > 0 ? (work.side.second ||= { name: "" }) : work.side);
  const printedStats = () =>
    CustomArt.statsOf(work.print, CardPlaces.facesOn(work.card.english, work.index)[Math.max(0, numbered())]);
  function showStats() {
    const { kind, text } = (numbered() >= 0 && printedStats()) || {};
    $("art-stats-field").hidden = !kind;
    if (!kind) return;
    const both = kind === "power",
      values = (statsSide().stats || text).split("/"),
      label = t({ power: "art.stats", loyalty: "art.startLoyalty", defense: "art.defense" }[kind]);
    $("art-stats-label").textContent = label;
    tabs.querySelector('[data-tool="stats"]').textContent = t("art." + kind);
    $("art-stats-reset").hidden = statsSide().stats === undefined;
    stats[0].setAttribute("aria-label", both ? t("art.power") : label);
    for (const [i, field] of stats.entries()) if (field !== document.activeElement) field.value = values[i] || "";
    for (const part of [stats[1], stats[1].previousElementSibling]) part.hidden = !both;
  }

  // What a field says while the person has not written on it: the printed text,
  // with the new name of the card.
  const usual = (key) =>
    key === "flavor"
      ? sourceNow().flavor
      : namedText(half(), sourceNow()) ?? sourceNow().rules;
  // Whether the new name could be in the printed text.
  const canFollow = () => CardText.follow(sourceNow(), half().name) !== null;
  // The parts its text has on the card, and which of them can be written there.
  function shapeNow() {
    const { print, card, index } = work,
      side = CardPlaces.facesOn(card.english, index)[work.half];
    return {
      kind: CardParts.kindOf(card.english, side),
      printed: sourceNow().rules,
      side: work.half,
      print: { border_color: print.border_color, frame_effects: print.frame_effects },
      costs: places()?.costs,
    };
  }
  function showTexts() {
    const shown = places();
    texts.text.shape(shapeNow());
    for (const [key, field] of Object.entries(texts)) {
      const own = half()[key];
      $(`art-${key}-field`).hidden = !shown?.[key];
      $(`art-${key}-reset`).hidden = own === undefined && !(key === "text" && canFollow());
      // Writing it again would send the cursor to the end.
      if (key === "text") field.show(own ?? usual(key), usual(key));
      else if (field !== document.activeElement) field.value = own ?? usual(key);
    }
    // As printed, it can still take the new name.
    const again = half().text === undefined && half().asPrinted && canFollow();
    $("art-text-reset").dataset.i18n = again ? "art.nameInText" : "art.resetText";
    $("art-text-reset").textContent = t($("art-text-reset").dataset.i18n);
  }
  // The text follows the name also after the person changed other words of it.
  function rename(next) {
    const words = half(),
      source = sourceNow(),
      before = words.name ? CardText.shortOf(words.name) : "";
    if (words.text !== undefined && !words.asPrinted)
      words.text = CardText.rename(
        words.text,
        before || source.name,
        next ? CardText.shortOf(next) : source.name,
        before ? undefined : source.about,
      );
    words.name = next;
  }

  /* ---- The pictures ---- */

  // The windows as they were found on this scan, or where they should be until then.
  function areas() {
    const { frame, side, print, index } = work;
    if (frame?.fit === side.fit && frame.areas.length) return frame.areas;
    const windows = side.fit === "card" || work.windowless ? [] : HalfWindows.of(print),
      whole = side.fit === "both" && HalfWindows.across(windows),
      halves = whole ? [whole] : windows;
    return halves.length ? halves : [{ art: CustomArt.windowOf(side, print, index) || [0, 0, 1, 1] }];
  }
  // Which window is being changed: that of the chosen half, where each has its own.
  const place = () => (areas().length > 1 ? work.half : 0);
  const areaNow = () => areas()[place()];
  // Whether one picture may go behind both windows.
  const canSpan = () => !work.windowless && !!HalfWindows.across(HalfWindows.of(work.print));
  // What is saved of the picture in it, and the picture itself.
  const pictured = () => (place() ? (work.side.second ||= { name: "" }) : work.side);
  const photoNow = () => work.photos[place()];
  const holes = () => work.photos.map(Boolean);

  /* ---- On a phone, one part at a time; with a finger, over the keyboard ---- */

  const { phone } = Screens,
    figure = dialog.querySelector(".card-figure"),
    face = $("card-face"),
    tabs = $("art-tabs"),
    tools = form.querySelector(".art-tools"),
    screen = window.visualViewport;
  // The middle of what each one changes, down the card.
  const middleOf = {
    name: () => 0.05,
    // On a card that lies down it runs along the side.
    artist: () => (work.card.rotated ? 0.5 : 0.955),
    stats() {
      const { layout } = work.print;
      if (printedStats().kind === "defense") return 0.05;
      return layout === "flip" ? [0.28, 0.69][numbered()] : layout === "leveler" ? 0.69 : 0.92;
    },
    text() {
      const box = CustomArt.boxOf(work.print, work.index)?.text;
      if (box) return (box[1] + box[3]) / 2;
      const { middle } = texts.text;
      if (middle && !work.card.rotated) return middle;
      // Lower on the halves of a split card and under a planeswalker.
      return work.card.rotated || /Planeswalker/.test(sourceNow().about.type) ? 0.78 : 0.5;
    },
  };
  // The whole card to place its picture, and the part being written as large as it goes.
  // A tablet does the same with what the keyboard leaves of the dialog.
  function placeCard() {
    if (!work || !(phone.matches || dialog.classList.contains("is-typing"))) return;
    const gap = phone.matches ? 12 : 0,
      room = figure.clientHeight,
      middle = middleOf[phone.matches ? dialog.dataset.tool : partInUse()],
      across = Math.min(1, (figure.clientWidth - gap * 2) / face.offsetWidth),
      whole = Math.min(across, (room - gap * 2) / face.offsetHeight),
      scale = middle ? across : whole,
      height = face.offsetHeight * scale;
    let shift = gap && (room - height) / 2;
    if (scale > whole)
      shift = Math.max(room - height - gap, Math.min(gap, room / 2 - middle() * height));
    face.style.setProperty("--art-shift", shift + "px");
    face.style.setProperty("--art-scale", scale);
  }
  new ResizeObserver(placeCard).observe(figure);
  const partInUse = () => document.activeElement?.closest("[data-part]")?.dataset.part;
  tools.addEventListener("focusin", placeCard);
  function showTool(tool) {
    dialog.dataset.tool = tool;
    for (const tab of tabs.children)
      tab.setAttribute("aria-pressed", String(tab.dataset.tool === tool));
    tools.scrollTop = 0;
    placeCard();
  }
  tabs.addEventListener("click", (e) => {
    const tool = e.target.closest("button")?.dataset.tool;
    if (tool) showTool(tool);
  });
  // The keyboard covers the page instead of shrinking it, so what is left in sight has
  // to be asked for.
  function fitScreen() {
    if (!work || !screen || screen.scale > 1.01) return;
    const typing = Screens.isTyping();
    dialog.style.setProperty("--art-room", screen.height + "px");
    dialog.style.setProperty("--art-from", screen.offsetTop + "px");
    if (dialog.classList.toggle("is-typing", typing) && form.contains(document.activeElement))
      document.activeElement.scrollIntoView({ block: "nearest" });
    placeCard();
  }
  for (const type of ["resize", "scroll"]) screen?.addEventListener(type, fitScreen);
  phone.addEventListener("change", fitScreen);

  /* ---- Showing it ---- */

  let drawing = 0;
  function draw() {
    if (drawing) return;
    drawing = requestAnimationFrame(() => {
      drawing = 0;
      if (work?.frame)
        paintFace(ctx, work.frame, work.photos[0], work.side, work.photos[1]);
    });
  }
  // The frame with the name is the slow part, so it is made again only when
  // the name or the kind of picture changes. `took` is how long the last one did.
  let took = 0;
  async function makeFrame() {
    const here = work,
      wanted = (here.wanted = {}),
      { fit } = here.side,
      started = performance.now();
    let frame;
    try {
      frame = await sideFrame(
        here.card,
        here.faces,
        here.native,
        here.index,
        { ...here.side },
        holes(),
        true,
      );
    } catch (error) {
      console.error(error);
      if (work === here) tell(t("art.noScan"), true);
      return;
    }
    if (work !== here || here.wanted !== wanted) return releaseImage(frame);
    // The scan shows a frame that is not one of the known ones.
    if (!frame.area && !here.windowless) {
      here.windowless = true;
      if (here.photos.some(Boolean)) {
        releaseImage(frame);
        changeFit("card");
        return makeFrame();
      }
    }
    took = performance.now() - started;
    releaseImage(here.frame);
    here.frame = frame;
    if (frame.writes) here.writes = frame.writes;
    if (frame.signs !== undefined) here.signs = frame.signs;
    if (frame.stats) here.stats = frame.stats;
    here.frame.fit = fit;
    dialog.classList.add("art-ready");
    sync();
    draw();
  }
  // Taking the printed words off the scan is slow only the first time, so it is done
  // before the first letter of a new `name` or `text`.
  function getReady(key) {
    const { card, faces, native, index, side } = work,
      ahead = { ...side, ...(side.second && { second: { ...side.second } }) },
      words = work.half ? (ahead.second ||= { name: "" }) : ahead;
    if (!places() || (key === "text" && !places().text) || words[key]) return;
    words[key] = key === "text" ? usual(key).replace(/\n|$/, " .$&") : printedName() + ".";
    sideFrame(card, faces, native, index, ahead, holes()).then(releaseImage, console.error);
  }
  // With a picture the old art comes off as well, so it is another start.
  function readyBoth() {
    const here = work;
    for (const key of ["name", "text"]) idle(() => work === here && getReady(key));
  }
  form.addEventListener("focusin", (e) => {
    const key = e.target === name ? "name" : e.target.closest("#art-parts") && "text";
    if (key) idle(() => work && getReady(key));
  });
  function tell(text, wrong = false) {
    message.textContent = text;
    message.classList.toggle("error-text", wrong);
    message.classList.toggle("field-hint", !wrong);
  }
  // Below this the dots of the picture start to show on paper.
  const SOFT = 150;
  function sync() {
    const { side } = work,
      photo = photoNow(),
      { zoom: closer = 1 } = pictured(),
      { art, fill = art, turn } = areaNow(),
      window = frameNow();
    for (const b of $("art-fit").children) {
      b.setAttribute("aria-pressed", String(b.dataset.fit === side.fit));
      b.disabled = b.dataset.fit !== "card" && !window;
    }
    const some = work.photos.some(Boolean),
      spans = canSpan(),
      [each, both, whole] = $("art-fit").children;
    each.textContent = t(spans ? "art.each" : "art.only");
    both.hidden = !spans;
    whole.hidden = !some;
    $("art-fit").hidden = !some && !spans;
    $("art-name-field").hidden = !places();
    // Also with nothing written, when the card already shows its own name.
    $("art-name-reset").hidden = lineIn(name) === printedName();
    // Only for the editions with letters of their own, and once there is something to write in them.
    $("art-letters").hidden = !places()?.lettering;
    for (const b of $("art-letters").children) {
      b.setAttribute("aria-pressed", String((half().lettering || "") === b.dataset.letters));
      b.disabled = !half().name && half().text === undefined;
    }
    $("art-plate").checked = half().plate !== false;
    $("art-plate").disabled = !half().name;
    // Until the scan is read nobody knows whether there is something to write.
    const known = side.fit === "card" || !!work.writes;
    const signs = side.fit !== "card" && !!work.signs,
      can = {
        image: true,
        name: !!places(),
        text: !!places()?.text || !!places()?.flavor,
        stats: numbered() >= 0,
        artist: signs,
      };
    $("art-artist-field").hidden = !signs;
    $("art-artist-reset").hidden = side.artist === undefined;
    for (const tab of tabs.children) {
      const { tool } = tab.dataset;
      tab.hidden = known && !can[tool];
      tab.disabled = !can[tool];
      if (tab.hidden && dialog.dataset.tool === tool) showTool("image");
    }
    showHalves();
    showStats();
    for (const b of $("art-half").children) b.setAttribute("aria-pressed", String(Number(b.dataset.half) === work.half));
    showTexts();
    // With a picture in one half only, its controls keep their place on the other.
    const beside = !photo && areas().length > 1 && some;
    $("art-zoom-field").hidden = !photo && !beside;
    zoom.disabled = !photo;
    // Until there is one, the empty window of the card asks for it. A card without a
    // window has its words to show there.
    const asks = !photo && (window || !work.writes?.some(Boolean));
    $("art-choose").hidden = asks && !beside;
    $("art-choose").textContent = t(photo ? "art.change" : "art.choose");
    $("art-remove").hidden = !photo || (areas().length < 2 && side.fit !== "both");
    dialog.classList.toggle("art-empty", asks);
    canvas.tabIndex = asks ? -1 : 0;
    const [left, top, right, bottom] = art;
    stage.style.setProperty("--art-left", left * 100 + "%");
    stage.style.setProperty("--art-top", top * 100 + "%");
    stage.style.setProperty("--art-width", (right - left) * 100 + "%");
    stage.style.setProperty("--art-height", (bottom - top) * 100 + "%");
    zoom.value = Math.log(closer) / Math.log(CustomArt.MAX_ZOOM);
    zoom.setAttribute("aria-valuetext", Math.round(closer * 100) + "%");
    // With nothing left of the person's, saving brings the printed card back.
    $("art-save").disabled = !CustomArt.cleanSide(side) && !work.card.customArt?.[work.index];
    if (!photo) return tell(window ? "" : t("art.noWindow"));
    const seen = turn ? { width: photo.height, height: photo.width } : photo,
      dots = CustomArt.dpi(seen, pictured(), fill, work.card.rotated);
    tell(dots < SOFT ? t("art.small") : window ? "" : t("art.noWindow"));
  }

  // The switch between the halves is for the pictures too where each has a window, and then
  // it stands above what it changes.
  function showHalves() {
    const both = areas().length > 1,
      halves = $("art-half"),
      before = $(both ? "art-fit" : "art-message");
    halves.dataset.part = (both ? "image name text" : "name text") + (work.stats?.every(Boolean) ? " stats" : "");
    if (halves.previousElementSibling !== before) before.after(halves);
    halves.hidden =
      work.sources.length < 2 || work.side.fit === "card" || !(both || work.writes?.every(Boolean));
  }

  /* ---- Choosing the picture ---- */

  const CENTERED = { x: 0.5, y: 0.5, zoom: 1 };
  // The pictures of the halves as they are placed, for each way of using them.
  const pictures = () =>
    [work.side, work.side.second || {}].map(({ photo, x, y, zoom }, i) => ({ photo, x, y, zoom, bitmap: work.photos[i] }));
  function setPictures([one, other]) {
    const { side } = work,
      put = (to, { bitmap, ...picture }) => Object.assign(to, picture);
    Object.assign(side, CENTERED, { photo: "" });
    if (one?.photo) put(side, one);
    if (side.second) dropPicture(side.second);
    if (other?.photo) put((side.second ||= { name: "" }), other);
    work.photos = [one?.bitmap || null, other?.bitmap || null];
  }
  // The picture being placed goes along to the new way. On a card with two windows each
  // way keeps its own, for whoever goes back to it.
  function changeFit(fit) {
    const { side, fitted } = work,
      now = pictures(),
      shown = now[place()].photo ? now[place()] : now.find(({ photo }) => photo);
    if (HalfWindows.of(work.print).length > 1) fitted[side.fit] = now;
    side.fit = fit;
    const alone = shown && { ...shown, ...CENTERED },
      before = fitted[fit]?.some(({ photo }) => photo) && fitted[fit];
    setPictures(before || (place() ? [null, alone] : [alone]));
  }
  function dropPicture(from) {
    for (const key of ["photo", "x", "y", "zoom"]) delete from[key];
  }

  async function use(chosen) {
    if (!chosen || !work) return;
    const here = work;
    form.setAttribute("aria-busy", "true");
    try {
      const id = await ArtPhotos.add(chosen),
        photo = await ArtPhotos.bitmap(id);
      if (work !== here || !photo) return;
      const shape = photo.width / photo.height,
        first = !here.photos.some(Boolean);
      Object.assign(pictured(), CENTERED, { photo: id });
      here.photos[place()] = photo;
      // A picture with the shape of a card is a card somebody made.
      if (first && (!frameNow() || (shape > 0.69 && shape < 0.74 && !here.card.rotated))) changeFit("card");
      sync();
      await makeFrame();
      if (work === here) readyBoth();
      canvas.focus({ preventScroll: true });
    } catch (error) {
      if (work === here)
        tell(error.shown ? error.message : t("art.notKept"), true);
      if (!error.shown) console.error(error);
    } finally {
      form.removeAttribute("aria-busy");
    }
  }
  const imageIn = (list) =>
    [...(list || [])].find((f) => f.type.startsWith("image/"));
  $("art-choose").addEventListener("click", () => file.click());
  $("art-pick").addEventListener("click", () => file.click());
  file.addEventListener("change", () => {
    use(file.files[0]);
    file.value = "";
  });

  /* ---- Placing it ---- */

  const view = () => {
    const { art, fill = art } = areaNow(),
      [left, top, right, bottom] = fill;
    const box = canvas.getBoundingClientRect();
    return {
      width: (right - left) * box.width,
      height: (bottom - top) * box.height,
      left: box.left + left * box.width,
      top: box.top + top * box.height,
    };
  };
  function move(change) {
    if (!work || !photoNow()) return;
    const seen = view();
    Object.assign(
      pictured(),
      areaNow().turn
        ? CustomArt.moved(photoNow(), { width: seen.height, height: seen.width }, pictured(), sideways(change, seen))
        : CustomArt.moved(photoNow(), seen, pictured(), change),
    );
    sync();
    draw();
  }
  // The same change for a picture turned to its right along with its half.
  const sideways = ({ dx = 0, dy = 0, at, ...others }, { width }) => ({
    ...others,
    dx: dy,
    dy: -dx,
    ...(at && { at: { x: at.y, y: width - at.x } }),
  });
  // The other half whose window is under the pointer, if any.
  function otherAt(e) {
    const box = canvas.getBoundingClientRect(),
      x = (e.clientX - box.left) / box.width,
      y = (e.clientY - box.top) / box.height,
      at = areas().findIndex(
        ({ art: [left, top, right, bottom] }) => x > left && x < right && y > top && y < bottom,
      );
    return at >= 0 && at !== place() ? at : null;
  }
  const pointers = new Map();
  canvas.addEventListener("pointerdown", (e) => {
    if (!work || e.button) return;
    // A picture on the other half can be dragged at once.
    const other = pointers.size ? null : otherAt(e);
    if (other !== null && work.photos[other]) chooseHalf(other);
    if (!photoNow() || otherAt(e) !== null) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    stage.classList.add("is-dragging");
  });
  // An empty one asks for its picture only after the finger is up, not to open the files.
  canvas.addEventListener("click", (e) => {
    const other = work && otherAt(e);
    if (other !== null) chooseHalf(other);
  });
  canvas.addEventListener("pointermove", (e) => {
    const from = pointers.get(e.pointerId);
    if (!from) return void (work && stage.classList.toggle("over-other", otherAt(e) !== null));
    const to = { x: e.clientX, y: e.clientY },
      other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
    pointers.set(e.pointerId, to);
    if (!other) return move({ dx: to.x - from.x, dy: to.y - from.y });
    // Two fingers: closer by how much they part, around the middle of them.
    const apart = (p) => Math.hypot(p.x - other.x, p.y - other.y) || 1,
      v = view();
    move({
      dx: (to.x - from.x) / 2,
      dy: (to.y - from.y) / 2,
      zoom: (pictured().zoom * apart(to)) / apart(from),
      at: { x: (from.x + other.x) / 2 - v.left, y: (from.y + other.y) / 2 - v.top },
    });
  });
  const release = (e) => {
    pointers.delete(e.pointerId);
    if (!pointers.size) stage.classList.remove("is-dragging");
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
    canvas.addEventListener(type, release);
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (!work || !photoNow()) return;
      e.preventDefault();
      const v = view();
      move({
        zoom: pictured().zoom * Math.exp(-e.deltaY / (e.deltaMode ? 20 : 600)),
        at: { x: e.clientX - v.left, y: e.clientY - v.top },
      });
    },
    { passive: false },
  );
  zoom.addEventListener("input", () =>
    move({ zoom: CustomArt.MAX_ZOOM ** Number(zoom.value) }),
  );
  canvas.addEventListener("keydown", (e) => {
    if (!work) return;
    const by = e.shiftKey ? 24 : 6,
      closer = pictured().zoom,
      step = {
        ArrowLeft: { dx: -by },
        ArrowRight: { dx: by },
        ArrowUp: { dy: -by },
        ArrowDown: { dy: by },
        "+": { zoom: closer * 1.1 },
        "=": { zoom: closer * 1.1 },
        "-": { zoom: closer / 1.1 },
      }[e.key];
    if (!step || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    move(step);
  });

  $("art-fit").addEventListener("click", (e) => {
    const fit = e.target.closest("button")?.dataset.fit;
    if (!fit || fit === work.side.fit) return;
    changeFit(fit);
    sync();
    makeFrame();
  });
  $("art-half").addEventListener("click", (e) => {
    const half = e.target.closest("button")?.dataset.half;
    if (half !== undefined && Number(half) !== work.half) chooseHalf(Number(half));
  });
  function chooseHalf(half) {
    work.half = half;
    showHalf();
    sync();
  }
  $("art-remove").addEventListener("click", () => {
    if (place()) dropPicture(work.side.second);
    else Object.assign(work.side, CENTERED, { photo: "" });
    work.photos[place()] = null;
    sync();
    makeFrame();
    $("art-pick").focus({ preventScroll: true });
  });
  function showHalf() {
    name.value = half().name || printedName();
    texts.text.tap = sourceNow().tap;
  }
  let typing = 0;
  // The name on the scan, which on some editions is not the one of the card.
  const printedName = () => {
    const { name: own, alias, lang } = sourceNow();
    return (lang === work.print.lang && alias) || own;
  };
  const lineIn = (field) => field.value.replace(/\s+/g, " ").trim();
  name.addEventListener("input", () => {
    const written = lineIn(name);
    rename(written === printedName() ? "" : written);
    changed();
  });
  // A card always has a name: left empty, the field goes back to the printed one.
  name.addEventListener("change", () => {
    if (!work || lineIn(name)) return;
    name.value = printedName();
    sync();
  });
  $("art-name-reset").addEventListener("click", () => {
    rename("");
    name.value = printedName();
    name.focus();
    changed(0);
  });
  $("art-letters").addEventListener("click", (e) => {
    const chosen = e.target.closest("button")?.dataset.letters;
    if (chosen === undefined) return;
    half().lettering = chosen || undefined;
    changed(0);
  });
  $("art-plate").addEventListener("change", (e) => {
    half().plate = e.target.checked ? undefined : false;
    changed(0);
  });
  // Letter by letter where the card keeps up, or else at the first pause.
  function changed(wait = 140) {
    sync();
    clearTimeout(typing);
    typing = setTimeout(() => work && makeFrame(), took < 40 ? 0 : wait);
  }
  for (const [key, field] of Object.entries(texts)) {
    (key === "text" ? $("art-parts") : field).addEventListener("input", () => {
      const same = field.isUsual?.(usual(key)) ?? field.value.trim() === usual(key).trim(),
        written = same ? undefined : field.value;
      if (written === undefined) delete half()[key];
      else half()[key] = written;
      changed(220);
    });
    $(`art-${key}-reset`).addEventListener("click", () => {
      const words = half();
      if (key === "text") {
        // Back to what the card says, and from there to the same with its new name.
        if (canFollow() && (words.text !== undefined || !words.asPrinted)) words.asPrinted = true;
        else delete words.asPrinted;
      }
      delete words[key];
      if (key === "text") field.show(usual(key), usual(key), true);
      else field.value = usual(key);
      field.focus();
      changed(0);
    });
  }

  const printedArtist = () => artistOf(work.print, work.index);
  artist.addEventListener("input", () => {
    const written = lineIn(artist);
    if (written === printedArtist()) delete work.side.artist;
    else work.side.artist = written;
    changed();
  });
  $("art-artist-reset").addEventListener("click", () => {
    delete work.side.artist;
    artist.value = printedArtist();
    artist.focus();
    changed(0);
  });

  for (const [i, field] of stats.entries()) {
    // Coming to it takes the whole number, that is written again at once.
    let fresh = false;
    field.addEventListener("focus", () => {
      fresh = true;
      field.select();
    });
    field.addEventListener("click", () => {
      if (fresh) field.select();
      fresh = false;
    });
    field.addEventListener("input", () => {
      const said = CustomArt.statOf(field.value);
      if (field.value !== said) field.value = said;
      const { text } = printedStats(),
        printed = text.split("/"),
        values = printed.map((value, n) => stats[n].value || value).join("/");
      if (values === text) delete statsSide().stats;
      else statsSide().stats = values;
      changed();
    });
    // Left empty it goes back to the printed one.
    field.addEventListener("change", () => {
      if (work && !field.value) field.value = printedStats().text.split("/")[i];
    });
  }
  $("art-stats-reset").addEventListener("click", () => {
    delete statsSide().stats;
    stats[0].focus();
    stats[0].value = printedStats().text.split("/")[0];
    changed(0);
  });
  // The signs that a keyboard of numbers may not have go where the cursor is.
  $("art-stats-signs").addEventListener("mousedown", (e) => e.preventDefault());
  $("art-stats-signs").addEventListener("click", (e) => {
    const sign = e.target.closest("button")?.textContent,
      field = stats.includes(document.activeElement) ? document.activeElement : stats[0];
    if (!sign) return;
    field.focus();
    field.setRangeText(sign, field.selectionStart, field.selectionEnd, "end");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });

  const put = (code) => texts.text.put(code),
    more = $("art-symbols-more");
  symbolPicker($("art-symbols"), [CardSymbols.USUAL], put);
  more.addEventListener("mousedown", (e) => e.preventDefault());
  more.addEventListener("click", () => {
    const all = $("art-symbols-all"),
      open = more.getAttribute("aria-expanded") !== "true";
    // Dozens of small pictures, only for whoever looks for them.
    if (!all.firstChild) symbolPicker(all, CardSymbols.GROUPS, put);
    more.setAttribute("aria-expanded", String(open));
    Fold.show(all, open);
    if (open && phone.matches)
      Promise.allSettled(all.getAnimations().map((motion) => motion.finished)).then(() =>
        tools.scrollBy({
          top: all.getBoundingClientRect().top - tools.getBoundingClientRect().top - more.offsetHeight,
          behavior: "smooth",
        }),
      );
  });

  /* ---- Opening and closing ---- */

  // `done` gets what the card should have from now on, or nothing when the
  // person gave up; it says whether that worked.
  async function open(card, index, { photo: chosen, done }) {
    close();
    const print = printOn(card, index),
      kept = card.customArt?.[index],
      window = hasWindow(print, index);
    work = {
      card,
      index,
      print,
      // Of each face on this image, and which one is being written.
      sources: CardPlaces.facesOn(card.english, index).map((face) => printedTextOf(card, face)),
      half: 0,
      writes: null,
      signs: false,
      stats: null,
      done,
      faces: card.plainFaces || card.faces,
      native: card.plainFaces ? card.plainNative : card.nativeFaces,
      side: kept
        ? { ...kept, ...(kept.second && { second: { ...kept.second } }) }
        : { photo: "", fit: "art", x: 0.5, y: 0.5, zoom: 1, name: "" },
      // The pictures themselves, one for each window.
      photos: [null, null],
      // Those of the other ways of using them, by `fit`.
      fitted: {},
      frame: null,
    };
    work.windowless = !window;
    const here = work;
    canvas.width = card.rotated ? 1056 : 756;
    canvas.height = card.rotated ? 756 : 1056;
    showHalf();
    artist.value = work.side.artist ?? printedArtist();
    for (const b of $("art-half").children)
      b.textContent = work.sources[b.dataset.half]?.name || "";
    form.hidden = false;
    dialog.classList.add("is-editing-art");
    showTool("image");
    fitScreen();
    sync();
    if (kept?.photo || kept?.second?.photo) {
      const photos = await Promise.all([kept.photo, kept.second?.photo].map(ArtPhotos.bitmap));
      if (work !== here) return;
      here.photos = photos;
      if (!photos[0]) here.side.photo = "";
      if (!photos[1] && here.side.second) dropPicture(here.side.second);
      if (!window && here.side.fit !== "card") changeFit("card");
      sync();
    }
    // Without a window or a picture yet, the printed card is what there is.
    await makeFrame();
    if (work !== here) return;
    const photo = photoNow();
    if (!photo) readyBoth();
    if (chosen) use(chosen);
    else
      (photo
        ? canvas
        : dialog.classList.contains("art-empty")
          ? $("art-pick")
          : // Here it would bring the keyboard up before anybody asked.
            phone.matches
            ? tabs.querySelector("button")
            : name
      ).focus({ preventScroll: true });
  }
  function close() {
    if (!work) return;
    clearTimeout(typing);
    releaseImage(work.frame);
    work = null;
    pointers.clear();
    form.hidden = true;
    stage.classList.remove("is-dragging");
    dialog.classList.remove("is-editing-art", "is-typing", "art-ready", "art-empty");
    delete dialog.dataset.tool;
    tell("");
  }
  async function finish(save) {
    if (!work) return;
    const { card, index, side, done } = work;
    if (!save) {
      close();
      return done(null);
    }
    const sides = [...(card.customArt || [null])];
    while (sides.length <= index) sides.push(null);
    sides[index] = side;
    form.setAttribute("aria-busy", "true");
    $("art-save").disabled = true;
    try {
      if (await done(CustomArt.clean(sides))) close();
      else if (work) sync();
    } finally {
      form.removeAttribute("aria-busy");
    }
  }
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!$("art-save").disabled) finish(true);
  });
  $("art-cancel").addEventListener("click", () => finish(false));
  // Escape leaves the picture first, then the card.
  dialog.addEventListener("cancel", (e) => {
    // Leaving the choice of a file says so too, and it comes up to here.
    if (!work || e.target !== dialog) return;
    e.preventDefault();
    finish(false);
  });
  dialog.addEventListener("close", close);
  document.addEventListener("uilangchange", () => work && sync());

  return { open, close, use, imageIn, isOpen: () => !!work };
})();
