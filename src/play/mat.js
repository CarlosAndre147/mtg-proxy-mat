/* The person's own photo printed on the cloth. It never leaves this browser: it has a
 * database of its own, and nothing that goes to an account, a link or a file reads it.
 * What was chosen about it is kept apart from the photo, which stays whole. */
window.PlayMat = (() => {
  const root = document.getElementById("play-mat"),
    cloth = root.querySelector(".play-cloth"),
    T = PlayTable,
    { make, icon } = PlayMenu;
  const LONGEST = 2560, // px kept of the longest side, and drawn at most
    CENTER = { x: 0.5, y: 0.5, zoom: 1 },
    NEW = { turn: 0, flip: false, opacity: 0.8, light: 0, blur: 0, base: CENTER, own: {} };
  let blob = null,
    photo = null, // the bitmap of it
    set = null, // what was chosen, as NEW
    print = null, // the canvas on the cloth
    asked = null; // what is coming from the database

  /* ---- Kept in this browser ---- */

  let ready = null;
  const wait = (request) =>
    new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  function open() {
    ready ||= new Promise((resolve, reject) => {
      const request = indexedDB.open("proxy-mat-playmat", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("mat");
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = db.onclose = () => {
          db.close();
          ready = null;
        };
        resolve(db);
      };
      request.onblocked = () => reject(Error("blocked"));
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      ready = null;
      throw error;
    });
    return ready;
  }
  const store = async (mode) => (await open()).transaction("mat", mode).objectStore("mat");
  async function keep(what) {
    try {
      const mat = await store("readwrite");
      if (!set) return void (await wait(mat.clear()));
      if (what === "photo") mat.put(blob, "photo");
      const request = mat.put(set, "set");
      // A full disk is only known when all of it is written.
      await new Promise((resolve, reject) => {
        request.transaction.oncomplete = resolve;
        request.transaction.onabort = () => reject(request.transaction.error || Error("aborted"));
      });
    } catch (error) {
      console.error("Playmat:", error);
      if (set) PlayNote.show(t("art.notKept"), { stay: true, kind: "mat" });
    }
  }
  async function find() {
    const mat = await store("readonly"),
      [kept, chosen] = await Promise.all([wait(mat.get("photo")), wait(mat.get("set"))]);
    if (!kept || !chosen || set) return;
    const image = await createImageBitmap(kept);
    if (set) return releaseImage(image);
    blob = kept;
    photo = image;
    set = { ...NEW, ...chosen };
  }
  // On the table from the first moment it is open, whatever the deck.
  function show() {
    asked ||= find().catch((error) => console.error("Playmat:", error));
    return asked.then(() => PlayUI.isOpen() && draw());
  }

  /* ---- Printing it ---- */

  const sheet = (w, h, often) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w));
    canvas.height = Math.max(1, Math.round(h));
    const ctx = canvas.getContext("2d", often && { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    return [canvas, ctx];
  };
  // The photo turned, mirrored and out of focus, made again only when one of them changes.
  let turned = null;
  function upright() {
    const key = [set.turn, set.flip, set.blur].join();
    if (turned?.of === photo && turned.key === key) return turned;
    if (turned) (releaseImage(turned.canvas), releaseImage(turned.small));
    const side = set.turn % 2,
      [w, h] = side ? [photo.height, photo.width] : [photo.width, photo.height];
    let [canvas, ctx] = sheet(w, h);
    ctx.translate(w / 2, h / 2);
    if (set.flip) ctx.scale(-1, 1);
    ctx.rotate((set.turn * Math.PI) / 2);
    ctx.drawImage(photo, -photo.width / 2, -photo.height / 2);
    if (set.blur) canvas = soften(canvas, set.blur);
    const k = 200 / Math.max(w, h),
      [small, pen] = sheet(w * k, h * k, true);
    pen.drawImage(canvas, 0, 0, small.width, small.height);
    return (turned = { of: photo, key, canvas, small, width: w, height: h });
  }
  // Made small and large again by halves, which is a blur in every browser.
  function soften(from, amount) {
    const { width: w, height: h } = from,
      least = Math.max(w, h) / (1 + amount * amount * 60);
    const sizes = [];
    for (let k = 1; Math.max(w, h) * k > least * 1.01;) sizes.push((k = Math.max(k / 2, least / Math.max(w, h))));
    if (!sizes.length) return from;
    let last = from;
    const to = (k) => {
      const [canvas, ctx] = sheet(w * k, h * k);
      ctx.drawImage(last, 0, 0, canvas.width, canvas.height);
      releaseImage(last);
      last = canvas;
    };
    for (const k of sizes) to(k);
    for (let k = sizes.at(-1) * 2; k < 0.5; k *= 2) to(k);
    return last;
  }

  // The cloth and its weave: a tile of the color, and one of gray that only has the threads.
  let tiles = null;
  const weave = () =>
    (tiles ||= new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        const { naturalWidth: w, naturalHeight: h } = image,
          [plain, a] = sheet(w, h),
          [threads, b] = sheet(w, h, true);
        a.drawImage(image, 0, 0);
        b.drawImage(image, 0, 0);
        const data = b.getImageData(0, 0, w, h),
          { data: px } = data;
        let sum = 0;
        for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
        const middle = sum / (w * h);
        for (let i = 0; i < px.length; i += 4)
          px[i] = px[i + 1] = px[i + 2] = Math.min(255, (128 * (px[i] + px[i + 1] + px[i + 2])) / middle);
        b.putImageData(data, 0, 0);
        resolve({ plain, threads });
      };
      image.onerror = reject;
      image.src = getComputedStyle(cloth).backgroundImage.slice(5, -2);
    }).catch((error) => {
      tiles = null;
      throw error;
    }));

  /* The cards, their rings and the corners of a place have to be seen over any photo. What
   * is darker than CALM is left as it is; from there up it is darkened, more the lighter it
   * is, so that white ends at LIGHTEST and what was lighter than its side still is. */
  const CALM = 0.14,
    LIGHTEST = 0.27,
    CLOTH = [43, 48, 50];
  const linear = Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 3294 : Math.pow((i / 255 + 0.055) / 1.055, 2.4)));
  function veil(small, part, across, down) {
    const FINE = 3, // looked at in parts, because many small lights among dark ones tire more
      [fine, look] = sheet(across * FINE, down * FINE, true),
      [canvas, ctx] = sheet(across, down, true),
      k = small.width / turned.width;
    look.drawImage(small, part.x * k, part.y * k, part.w * k, part.h * k, 0, 0, fine.width, fine.height);
    const { data: px } = look.getImageData(0, 0, fine.width, fine.height),
      out = ctx.createImageData(across, down),
      { opacity, light } = set,
      shade = Math.abs(light) * 0.6,
      to = light > 0 ? 255 : 0;
    const lightAt = (i) => {
      const strong = (px[i + 3] / 255) * opacity;
      let sum = 0;
      for (const [j, share] of [0.2126, 0.7152, 0.0722].entries()) {
        const own = px[i + j] * (1 - shade) + to * shade;
        sum += share * linear[Math.round(own * strong + CLOTH[j] * (1 - strong))];
      }
      return sum;
    };
    let any = false;
    for (let y = 0; y < down; y++)
      for (let x = 0; x < across; x++) {
        let sum = 0,
          most = 0;
        for (let i = 0; i < FINE * FINE; i++) {
          const one = lightAt(((y * FINE + Math.floor(i / FINE)) * fine.width + x * FINE + (i % FINE)) * 4);
          sum += one;
          most = Math.max(most, one);
        }
        const seen = (sum / (FINE * FINE) + most) / 2,
          goal = CALM + (LIGHTEST - CALM) * Math.sqrt(Math.max(0, seen - CALM) / (1 - CALM)),
          keeps = seen > CALM ? Math.min(1, Math.pow(goal / seen, 1 / 2.2)) : 1,
          at = (y * across + x) * 4;
        if (keeps < 1) any = true;
        out.data[at] = out.data[at + 1] = out.data[at + 2] = Math.round(255 * keeps);
        out.data[at + 3] = 255;
      }
    ctx.putImageData(out, 0, 0);
    return any ? canvas : null;
  }

  const shape = () => T.boxes().how,
    placed = () => set.own[shape()] || set.base;
  const inner = () => ({ width: cloth.clientWidth, height: cloth.clientHeight });
  // The place is kept as the point of the photo in the middle of the cloth, so that it is
  // the same in a cloth of another shape.
  function slack(size, { x, y, zoom }) {
    const whole = upright(),
      { w, h } = CustomArt.crop(whole, size, { x: 0, y: 0, zoom }),
      at = (middle, all, seen) =>
        all - seen < 0.01 ? 0.5 : Math.max(0, Math.min(1, (middle * all - seen / 2) / (all - seen)));
    return { x: at(x, whole.width, w), y: at(y, whole.height, h), zoom };
  }
  function middleOf(size, side) {
    const whole = upright(),
      { x, y, w, h } = CustomArt.crop(whole, size, side);
    return { x: (x + w / 2) / whole.width, y: (y + h / 2) / whole.height, zoom: side.zoom };
  }

  let drawing = 0;
  function draw() {
    if (!set) return bare();
    if (drawing) return;
    drawing = requestAnimationFrame(async () => {
      try {
        const tile = await weave();
        if (set) paint(tile);
      } catch (error) {
        console.error("Playmat:", error);
      }
      drawing = 0;
    });
  }
  function paint({ plain, threads }) {
    const size = inner();
    if (!size.width) return;
    const k = Math.min(devicePixelRatio, 2, LONGEST / Math.max(size.width, size.height)),
      w = Math.round(size.width * k),
      h = Math.round(size.height * k),
      first = !print;
    if (first) {
      print = make("canvas", "play-print");
      cloth.append(print);
    }
    if (print.width !== w || print.height !== h) Object.assign(print, { width: w, height: h });
    const whole = upright(),
      part = CustomArt.crop(whole, size, slack(size, placed())),
      ctx = print.getContext("2d", { alpha: false });
    const fill = (tile) => {
      const pattern = ctx.createPattern(tile, "repeat"),
        scale = (256 / tile.width) * k; // as wide as on the plain cloth
      pattern.setTransform(new DOMMatrix([scale, 0, 0, scale, 0, 0]));
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, w, h);
    };
    ctx.imageSmoothingQuality = "high";
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    fill(plain);
    ctx.globalAlpha = set.opacity;
    ctx.drawImage(whole.canvas, ...inside(whole, part), 0, 0, w, h);
    if (set.light) {
      ctx.globalAlpha = Math.abs(set.light) * 0.6 * set.opacity;
      ctx.fillStyle = set.light > 0 ? "#fff" : "#000";
      ctx.fillRect(0, 0, w, h);
    }
    ctx.globalAlpha = set.opacity;
    ctx.globalCompositeOperation = "hard-light";
    fill(threads);
    ctx.globalAlpha = 1;
    const over = veil(whole.small, part, Math.ceil(size.width / 24), Math.ceil(size.height / 24));
    if (over) {
      ctx.globalCompositeOperation = "multiply";
      ctx.drawImage(over, 0, 0, w, h);
      ctx.globalCompositeOperation = "source-over";
    }
    if (first && !T.isCalm()) print.animate([{ opacity: 0 }, { opacity: 1 }], 180);
  }
  // Out of focus, the photo is drawn on a smaller sheet than its own.
  const inside = ({ canvas, width }, { x, y, w, h }) => [x, y, w, h].map((n) => (n * canvas.width) / width);
  function bare() {
    print?.remove();
    print = null;
  }

  /* ---- Choosing another ---- */

  const file = make("input");
  file.type = "file";
  file.accept = "image/*";
  file.hidden = true;
  root.append(file);
  file.addEventListener("change", () => {
    use(file.files[0]);
    file.value = "";
  });
  async function use(chosen) {
    if (!chosen) return;
    root.classList.add("is-busy");
    try {
      const small = await ArtPhotos.shrink(chosen, LONGEST, false),
        image = await createImageBitmap(small);
      if (!PlayUI.isOpen()) return releaseImage(image);
      const before = set && state();
      blob = small;
      photo = image;
      // The way it is printed is kept; where it is belongs to the other photo.
      set = { ...NEW, ...set, turn: 0, flip: false, base: CENTER, own: {} };
      edit();
      if (before) past.push(before);
      sync();
      draw();
      keep("photo");
    } catch (error) {
      if (!error.shown) console.error(error);
      PlayNote.show(error.shown ? error.message : t("art.unreadable"), { stay: true, kind: "mat" });
    } finally {
      root.classList.remove("is-busy");
    }
  }

  /* ---- Changing it, on the table itself ---- */

  let bar = null,
    hold = null,
    before = null,
    past = []; // how it was before each change
  const state = () => ({ blob, photo, set: structuredClone(set) });
  // One change for a whole gesture, or for a slider from when it is taken to when it is left.
  let since = null;
  const begin = () => (since ||= state());
  function done() {
    if (since && JSON.stringify(since.set) !== JSON.stringify(set)) {
      past.push(since);
      keep();
    }
    since = null;
    sync();
  }
  function change(next) {
    begin();
    Object.assign(set, next);
    done();
    draw();
  }
  function move(step) {
    const size = inner(),
      now = slack(size, placed()),
      alone = !since;
    begin();
    const next = middleOf(size, CustomArt.moved(upright(), size, now, step));
    set.own = { ...set.own, [shape()]: next };
    // While only one shape of screen was used, its place is the one of all of them.
    if (Object.keys(set.own).length === 1) set.base = next;
    if (alone) done();
    else sync();
    draw();
  }
  function undo() {
    const last = past.pop();
    if (!last) return false;
    const other = last.blob !== blob;
    ({ blob, photo, set } = last);
    since = null;
    if (!set) return close();
    keep(other ? "photo" : "");
    sync();
    draw();
    return true;
  }
  // The cloth as it always was. The photo is gone from here, unless this is undone.
  function off() {
    const last = state();
    close();
    blob = photo = set = null;
    bare();
    keep();
    PlayNote.show(t("play.mat.off"), {
      button: t("play.undo"),
      act: () => {
        ({ blob, photo, set } = last);
        draw();
        keep("photo");
      },
    });
  }

  const SLIDERS = {
    zoom: { text: "art.zoom", min: 0, max: 1, get: () => Math.log(placed().zoom) / Math.log(CustomArt.MAX_ZOOM) },
    opacity: { text: "play.mat.opacity", min: 0.15, max: 1, get: () => set.opacity },
    light: { text: "play.mat.light", min: -1, max: 1, get: () => set.light },
    blur: { text: "play.mat.blur", min: 0, max: 1, get: () => set.blur },
  };
  function slider(key) {
    const { text, min, max } = SLIDERS[key],
      label = make("label", "play-print-slider"),
      input = make("input");
    Object.assign(input, { type: "range", min, max, step: 0.01 });
    input.dataset.key = key;
    input.addEventListener("input", () => {
      const value = Number(input.value);
      if (key === "zoom") {
        begin();
        return move({ zoom: CustomArt.MAX_ZOOM ** value });
      }
      begin();
      // The middle is easy to find again.
      set[key] = key === "light" && Math.abs(value) < 0.06 ? 0 : value;
      sync();
      draw();
    });
    input.addEventListener("change", done);
    label.append(make("span", "", t(text)), input);
    return label;
  }
  const button = (text, act, className = "") => {
    const el = make("button", className, text);
    el.type = "button";
    el.addEventListener("click", act);
    return el;
  };
  function sync() {
    if (!bar) return;
    for (const input of bar.querySelectorAll("input")) {
      const value = SLIDERS[input.dataset.key].get();
      if (Math.abs(Number(input.value) - value) > 0.006) input.value = value;
      const { key } = input.dataset;
      const percent = key === "zoom" ? placed().zoom : key === "light" ? 1 + value * 0.6 : value;
      input.setAttribute("aria-valuetext", Math.round(percent * 100) + "%");
    }
    bar.querySelector(".play-print-undo").disabled = !past.length;
    bar.querySelector(".play-print-flip").setAttribute("aria-pressed", String(set.flip));
  }
  function tab(which) {
    bar.dataset.shows = which;
    for (const el of bar.querySelectorAll("[data-tab]"))
      el.setAttribute("aria-pressed", String(el.dataset.tab === which));
  }
  // What a quarter turn does to the middle that was chosen.
  const quarter = ({ x, y, zoom }) => ({ x: 1 - y, y: x, zoom });
  const mirrored = ({ x, y, zoom }) => ({ x: 1 - x, y, zoom });
  const eachPlace = (run) => ({
    base: run(set.base),
    own: Object.fromEntries(Object.entries(set.own).map(([how, at]) => [how, run(at)])),
  });

  function edit() {
    if (bar || !set) return;
    PlayMenu.close();
    PlayPiles.close({ quiet: true });
    PlayLog.close({ quiet: true });
    PlayGroup.clear();
    PlayPointer.cancel();
    T.unfold(false);
    past = [];
    before = document.activeElement;
    hold = make("div", "play-print-hold");
    hold.tabIndex = 0;
    hold.setAttribute("role", "img");
    hold.setAttribute("aria-label", t("play.mat.move"));
    artGestures(hold, {
      ready: () => !!bar,
      view: () => hold.getBoundingClientRect(),
      zoom: () => placed().zoom,
      move,
      held(on) {
        root.classList.toggle("is-moving-print", on);
        if (on) begin();
        else done();
      },
    });
    bar = make("section", "play-print-bar paper");
    bar.setAttribute("role", "dialog");
    bar.setAttribute("aria-label", t("play.mat"));
    const tabs = make("div", "segmented");
    for (const [which, text] of [
      ["place", t("play.mat.photo")],
      ["look", t("play.mat.adjust")],
    ]) {
      const el = button(text, () => tab(which));
      el.dataset.tab = which;
      tabs.append(el);
    }
    const page = (which, ...parts) => {
      const box = make("div", "play-print-page");
      box.dataset.page = which;
      const sliders = make("div"),
        buttons = make("div", "play-print-buttons");
      sliders.append(...parts.slice(0, 2));
      buttons.append(...parts.slice(2));
      box.append(sliders, buttons);
      return box;
    };
    const back = button("", undo, "icon-button play-print-undo"),
      end = make("div", "play-print-end");
    back.setAttribute("aria-label", t("play.undo"));
    back.title = t("play.undo");
    back.innerHTML = icon("M4 9h10a5.5 5.5 0 0 1 0 11H9M8 4.5 3.5 9 8 13.5");
    end.append(
      back,
      button(t("play.swapDone"), () => close(), "primary"),
    );
    bar.append(
      tabs,
      page(
        "place",
        slider("zoom"),
        slider("opacity"),
        button(t("play.mat.change"), () => file.click()),
        button(t("play.mat.cloth"), off),
      ),
      page(
        "look",
        slider("light"),
        slider("blur"),
        button(t("play.mat.turn"), () => change({ turn: (set.turn + (set.flip ? 3 : 1)) % 4, ...eachPlace(quarter) })),
        button(t("play.mat.flip"), () => change({ flip: !set.flip, ...eachPlace(mirrored) }), "play-print-flip"),
      ),
      end,
    );
    root.append(hold, bar);
    root.classList.add("is-printing");
    tab("place");
    fit();
    sync();
    if (matchMedia("(pointer: fine)").matches) hold.focus({ preventScroll: true });
    BackStep.opened(layer);
  }
  function fit() {
    if (!hold) return;
    const { left, top, width, height } = cloth.getBoundingClientRect(),
      edge = cloth.clientLeft;
    hold.style.cssText = `left:${left + edge}px;top:${top + edge}px;width:${width - edge * 2}px;height:${height - edge * 2}px`;
  }
  function close() {
    if (!bar) return false;
    if (since) done();
    const inside = bar.contains(document.activeElement) || hold === document.activeElement;
    bar.remove();
    hold.remove();
    bar = hold = null;
    past = [];
    root.classList.remove("is-printing", "is-moving-print");
    if (inside) (before?.isConnected && before !== document.body ? before : root).focus({ preventScroll: true });
    BackStep.closed(layer);
    return true;
  }
  const layer = { close: () => void close(), isOpen: () => !!bar };
  const choose = () => (set ? edit() : file.click());

  // The cloth has another size: the window changed, or somebody sat on the other side.
  function refit() {
    if (!PlayUI.isOpen()) return;
    fit();
    if (bar) sync();
    if (set) draw();
  }
  addEventListener("resize", refit);

  // A picture dropped or pasted on the table is for the cloth.
  const imageIn = (list) => [...(list || [])].find(({ type }) => type.startsWith("image/"));
  addEventListener(
    "drop",
    (e) => {
      if (!PlayUI.isOpen()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      use(imageIn(e.dataTransfer?.files));
    },
    true,
  );
  addEventListener(
    "dragover",
    (e) => {
      if (!PlayUI.isOpen() || !e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      e.dataTransfer.dropEffect = "copy";
    },
    true,
  );
  addEventListener("paste", (e) => {
    const image = PlayUI.isOpen() && !e.target.closest?.("input") && imageIn(e.clipboardData?.files);
    if (!image) return;
    e.preventDefault();
    use(image);
  });

  return {
    show,
    refit,
    choose,
    use,
    close,
    undo,
    off,
    isOpen: () => !!bar,
    has: () => !!set,
    get print() {
      return print;
    },
  };
})();
