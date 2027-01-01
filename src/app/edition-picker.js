"use strict";

/* ------------------------------------------------------------
 * Edition picker: the images to choose from (printings of a card, or the
 * tokens matching a name), shown inside the open card or the add dialog
 * ---------------------------------------------------------- */

// Use the normal scan (488 × 680) for readable picker images, of one side for DFCs.
const thumbUrl = (p, side = 0) =>
  p.image_uris?.normal ||
  p.card_faces?.[side]?.image_uris?.normal ||
  p.image_uris?.large ||
  p.card_faces?.[side]?.image_uris?.large ||
  p.image_uris?.small ||
  p.card_faces?.[side]?.image_uris?.small ||
  "";

function createPickerImageLoader(root) {
  const states = new Map(),
    held = new Map(), // address -> a picture of the list before this one
    queue = new Set();
  let active = 0,
    disposed = false,
    frame = 0;
  const clearSource = (state) => {
    window.Slots?.end(state.img.parentElement);
    state.img.classList?.remove("is-loaded", "is-failed", "is-instant");
    state.img.removeAttribute("src");
    if (state.objectURL) URL.revokeObjectURL(state.objectURL);
    state.objectURL = state.shown = null;
  };
  const visible = (state, near) => {
    if (near && !state.near) state.failed = false;
    state.near = near;
    if (near) {
      queue.add(state);
      if (!state.objectURL) window.Slots?.wait(state.img.parentElement);
    } else {
      queue.delete(state);
      state.controller?.abort();
      clearSource(state);
    }
  };
  const needs = (state, what) => {
    const choice = state.img.closest?.(".thumb-item");
    if (choice) choice.dataset.needs = what;
  };
  const askAgain = () => {
    if (Reconnect.out) return;
    for (const state of states.values())
      if (state.failed && state.near) {
        state.failed = false;
        queue.add(state);
        window.Slots?.wait(state.img.parentElement);
      }
    pump();
  };
  document.addEventListener("connectionchange", askAgain);
  function pump() {
    if (disposed) return;
    while (active < 4 && queue.size) {
      const state = queue.values().next().value;
      queue.delete(state);
      if (
        !state.near ||
        state.controller ||
        state.shown === state.url ||
        state.failed ||
        !states.has(state.img)
      )
        continue;
      const controller = new AbortController();
      state.controller = controller;
      active++;
      (async () => {
        try {
          const response = await fetch(state.url, {
            signal: controller.signal,
          });
          if (!response.ok) throw new Error(`Preview HTTP ${response.status}`);
          const blob = await response.blob();
          if (
            controller.signal.aborted ||
            !state.near ||
            disposed ||
            !states.has(state.img)
          )
            return;
          const before = state.objectURL;
          state.objectURL = URL.createObjectURL(blob);
          state.shown = state.url;
          needs(state, "");
          // The one it takes the place of stays until then.
          if (!before) state.img.classList?.remove("is-loaded", "is-failed");
          state.img.src = state.objectURL;
          await state.img.decode();
          if (before) URL.revokeObjectURL(before);
        } catch (error) {
          state.failed =
            error.name !== "AbortError" && !controller.signal.aborted;
          // One whose picture is not here cannot be chosen until it can be seen.
          if (state.failed && Reconnect.isLost(error)) {
            needs(state, "scans");
            Reconnect.doubtScans();
          }
        } finally {
          state.controller = null;
          active--;
          if (
            state.failed ||
            controller.signal.aborted ||
            !state.near ||
            disposed ||
            !states.has(state.img)
          )
            clearSource(state);
          if (
            !state.failed &&
            state.near &&
            state.shown !== state.url &&
            !disposed &&
            states.has(state.img)
          )
            queue.add(state);
          pump();
        }
      })();
    }
  }
  const observer =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              const state = states.get(entry.target);
              if (state) visible(state, entry.isIntersecting);
            }
            pump();
          },
          { root, rootMargin: "160px 0px" },
        )
      : null;
  const scan = () => {
    frame = 0;
    if (disposed) return;
    const bounds = root.getBoundingClientRect();
    const entries = [...states.values()].map((state) => ({
      state,
      rect: state.img.getBoundingClientRect(),
    }));
    for (const { state, rect } of entries)
      visible(
        state,
        rect.bottom >= bounds.top - 160 && rect.top <= bounds.bottom + 160,
      );
    pump();
  };
  const schedule = () => {
    if (!frame && !disposed) frame = requestAnimationFrame(scan);
  };
  const onFocus = (event) => {
    const img = event.target
      .closest?.(".thumb-art-group")
      ?.querySelector("img");
    const state = states.get(img);
    if (state) {
      visible(state, true);
      pump();
    }
  };
  root.addEventListener("focusin", onFocus);
  if (!observer) {
    root.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
  }
  const letGo = () => {
    held.forEach(clearSource);
    held.clear();
  };
  const reset = () => {
    observer?.disconnect();
    letGo();
    for (const state of states.values()) {
      state.controller?.abort();
      if (state.objectURL && state.shown === state.url) held.set(state.url, state);
      else clearSource(state);
    }
    states.clear();
    queue.clear();
  };
  const follow = (state) => {
    states.set(state.img, state);
    if (observer) observer.observe(state.img);
    else schedule();
  };
  function watch(img, url) {
    if (!url || disposed) return;
    img.loading = "eager"; // Explicit viewport gating replaces browser prefetch heuristics.
    img.decoding = "async";
    follow({
      img,
      url,
      near: false,
      failed: false,
      objectURL: null,
      shown: null, // the address of what it shows
      controller: null,
    });
  }
  // The picture of an address, which is the very one of the list before when it was
  // there. One of `alike` stands for it while it does not come.
  function picture(url, alike = []) {
    const from = [url, ...alike].find((one) => held.has(one));
    if (from) {
      const state = held.get(from);
      held.delete(from);
      state.url = url;
      state.failed = false;
      follow(state);
      return state.img;
    }
    const img = document.createElement("img");
    img.alt = "";
    watch(img, url);
    return img;
  }
  return {
    watch,
    picture,
    letGo,
    reset,
    destroy() {
      disposed = true;
      reset();
      letGo();
      if (frame) cancelAnimationFrame(frame);
      document.removeEventListener("connectionchange", askAgain);
      root.removeEventListener("focusin", onFocus);
      if (!observer) {
        root.removeEventListener("scroll", schedule);
        window.removeEventListener("resize", schedule);
      }
    },
  };
}

function printingStyleText(print, side = 0) {
  const frameKeys = {
    2015: "modern",
    2003: "classic",
    1993: "retro",
    1997: "retro",
    future: "future",
  };
  const labels = [t("picker.style." + (frameKeys[print.frame] || "other"))];
  const effectKeys = {
    showcase: "showcase",
    extendedart: "extended",
    inverted: "inverted",
    etched: "etched",
    shatteredglass: "shattered",
  };
  for (const effect of print.frame_effects || []) {
    if (effectKeys[effect])
      labels.push(t("picker.style." + effectKeys[effect]));
  }
  if (print.full_art) labels.push(t("picker.style.fullArt"));
  if (print.textless) labels.push(t("picker.style.textless"));
  if (print.border_color === "borderless")
    labels.push(t("picker.style.borderless"));
  else if (print.border_color && print.border_color !== "black")
    labels.push(t("picker.style.border." + print.border_color));
  const own = print.card_faces?.[side];
  const watermark =
    print.watermark ||
    (own?.image_uris ? own : print.card_faces?.find((face) => face.watermark))
      ?.watermark;
  if (watermark)
    labels.push(
      t("picker.style.watermark", {
        name: watermark.charAt(0).toUpperCase() + watermark.slice(1),
      }),
    );
  if (print.security_stamp === "triangle") labels.push("Universes Beyond");
  const flavorName = print.flavor_name || (own?.image_uris && own.flavor_name);
  if (flavorName) labels.push(flavorName);
  if (print.lang && print.lang !== "en") labels.push(print.lang.toUpperCase());
  return labels.join(", ");
}

// The language of a scan and its place in the set: "LTC 15".
const printingLabel = (print) =>
  `${print.lang && print.lang !== "en" ? `${print.lang.toUpperCase()} ` : ""}${print.set.toUpperCase()} ${print.collector_number}`;

// The edition a group shows and hands over when opened: the one in use, or the
// first not taken by another copy, in the language in use when that is sharp.
function editionOfGroup(items, indices, selected) {
  if (indices.includes(selected)) return selected;
  const free = indices.filter((i) => !items[i].taken),
    lang = items[selected]?.lang;
  return (
    free.find((i) => items[i].lang === lang && !items[i].low) ??
    free[0] ??
    indices[0]
  );
}

// items: [{ thumb, lines: [caption lines], title, note, low, badge }], where
// badge is the status picking it would give (or a promise of one). Mounts the
// picker in `host`; `scroller` is what scrolls the images (its own list by
// default). onPick receives the chosen index; the picker stays open. onEnter
// receives the edition that stands for a group just opened, when another one
// is in use. `aside` goes at the end of the line of the steps, and `at` is a
// step (see `step` below) to open in, around the edition in use.
function mountPicker(
  host,
  items,
  {
    selected = -1,
    heading = "",
    artGroups = null,
    scroller = null,
    aside = null,
    at = 0,
    sharpest = () => new Set(),
    order = (indices) => indices,
    onPick = () => {},
    onEnter = () => {},
  } = {},
) {
  const node = (tag, className, text) => {
    const el = document.createElement(tag);
    el.className = className;
    if (text != null) el.textContent = text;
    return el;
  };
  const panel = node("div", "thumb-picker");
  panel.classList.toggle("thumb-printing-picker", !!artGroups);
  const head = node("div", "thumb-picker-head"),
    title = node("span", "thumb-heading", heading),
    back = node("button", "thumb-back quiet"),
    backText = document.createElement("span"),
    search = node("input", "thumb-search"),
    list = node("div", "thumb-picker-list");
  back.type = "button";
  back.hidden = true;
  back.innerHTML =
    '<svg viewBox="0 0 24 24" class="line" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>';
  back.append(backText);
  search.type = "search";
  search.placeholder = t("workbench.versionSearch");
  search.setAttribute("aria-label", t("workbench.versionSearch"));
  const pathSteps = [];
  if (artGroups && items.length > 1) {
    const path = node("div", "thumb-path");
    path.setAttribute("aria-label", t("picker.navigation"));
    for (const key of ["artStep", "styleStep", "editionStep"]) {
      const step = node("span", "", t("picker." + key));
      path.append(step);
      pathSteps.push(step);
    }
    if (aside) {
      const top = node("div", "thumb-top");
      top.append(path, aside);
      head.append(top);
    } else head.append(path);
  }
  head.append(back, title);
  // A handful of images is faster to look at than to search.
  if (artGroups && items.length > 6) head.append(search);
  if (items.length < 2) head.hidden = true;
  if (!artGroups) list.setAttribute("role", "listbox");
  panel.append(head, list);
  host.replaceChildren(panel);

  const root = scroller || list,
    imageLoader = createPickerImageLoader(root);
  const searchText = items.map((item) =>
    ProxyCore.normalize((item.title || "") + " " + (item.lines || []).join(" ")),
  );
  let buttons = [],
    activeGroup = null,
    activeFrame = null,
    artworkScroll = 0,
    frameScroll = 0,
    artworkCount = 30,
    frameCount = 30,
    rendered = 0,
    rows = [],
    closed = false,
    appendBatch = () => {};
  const sentinel = node("div", "thumb-more");
  sentinel.setAttribute("aria-hidden", "true");
  const maybeAppend = () => {
    if (closed || sentinel.hidden || !sentinel.isConnected) return;
    if (
      sentinel.getBoundingClientRect().top <=
      root.getBoundingClientRect().bottom + 240
    )
      appendBatch();
  };
  const moreObserver =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(
          (entries) => {
            if (entries.some((entry) => entry.isIntersecting)) maybeAppend();
          },
          { root, rootMargin: "240px 0px" },
        )
      : null;
  if (!moreObserver)
    root.addEventListener("scroll", maybeAppend, { passive: true });
  const inOrder = (list) =>
    [...list].sort(
      (a, b) =>
        Number(b.indices.includes(selected)) -
        Number(a.indices.includes(selected)),
    );
  let groups = inOrder(artGroups || items.map((_, i) => ({ indices: [i] })));
  // Back to the first images: the list itself, or its place in the page that
  // scrolls when the list does not.
  const toStart = () => {
    if (root === list) list.scrollTop = 0;
    else panel.scrollIntoView({ block: "start" });
  };
  // With a single artwork there is nothing to choose in the first step.
  const onlyArt = () =>
    artGroups && groups.length === 1 && groups[0].indices.length > 1
      ? groups[0]
      : null;
  let soleArt = onlyArt();
  const enter = (group) => {
    activeGroup = group;
    if (group.frames.length === 1) activeFrame = group.frames[0];
  };
  const leavesFrame = () => activeFrame && activeGroup.frames.length > 1;
  // Someone is inside a group they opened.
  const isInside = () => !!activeGroup && (!soleArt || !!leavesFrame());
  if (soleArt) enter(soleArt);
  if (at && artGroups) {
    const here = groups.find((group) => group.indices.includes(selected));
    if (here?.indices.length > 1) {
      enter(here);
      if (at > 1)
        activeFrame ||= here.frames.find(
          (frame) => frame.indices.length > 1 && frame.indices.includes(selected),
        );
    }
  }
  const paint = ({ minimum = 30, reveal = [] } = {}) => {
    const q = ProxyCore.normalize(search.value);
    title.textContent = activeFrame
      ? t("picker.sameStyle", { n: activeFrame.indices.length })
      : activeGroup
        ? t(
            activeGroup.frames.length === 1
              ? "picker.singleFrame"
              : "picker.frames",
            {
              n: activeGroup.frames.length,
              editions: activeGroup.indices.length,
            },
          )
        : heading;
    back.hidden = !activeGroup || (!!soleArt && !leavesFrame());
    backText.textContent = t(
      leavesFrame()
        ? "picker.frameBack"
        : "picker.artBack",
    );
    const stepIndex = activeFrame ? 2 : activeGroup ? 1 : 0;
    pathSteps.forEach((step, index) => {
      if (index === stepIndex) step.setAttribute("aria-current", "step");
      else step.removeAttribute("aria-current");
    });
    buttons = [];
    imageLoader.reset();
    moreObserver?.disconnect();
    list.replaceChildren();
    const visible = activeFrame
      ? order(activeFrame.indices).map((i) => ({ indices: [i] }))
      : activeGroup
        ? activeGroup.frames
        : groups;
    rows = [];
    for (const group of visible) {
      const indices = group.indices.filter((i) => searchText[i].includes(q));
      if (indices.length) rows.push({ group, indices });
    }
    rendered = 0;
    list.append(sentinel);
    appendBatch = (limit = rendered + 30) => {
      if (closed) return;
      const end = Math.min(limit, rows.length),
        fragment = document.createDocumentFragment();
      for (const { group, indices } of rows.slice(rendered, end)) {
        const i = editionOfGroup(items, indices, selected),
          item = items[i],
          opensGroup = artGroups && !activeFrame && indices.length > 1,
          styleView =
            artGroups && activeGroup && !activeFrame && item.styleLabel;
        const btn = node("button", "thumb-item");
        btn.type = "button";
        if (!artGroups) btn.setAttribute("role", "option");
        btn.dataset.printIndex = String(i);
        btn.title = item.title || "";
        mark(btn, i);
        const imgBox = node("span", "thumb-img");
        imgBox.append(
          imageLoader.picture(
            item.thumb,
            indices.map((one) => items[one].thumb),
          ),
        );
        if (item.low) imgBox.append(markElement("low"));
        if (item.badge) statusMark(imgBox, item.badge);
        const captions = styleView
          ? [item.styleLabel()]
          : (item.lines || []).filter(Boolean);
        if (opensGroup) captions.splice(1);
        btn.append(
          imgBox,
          ...captions.map((line) => node("span", "thumb-caption", line)),
        );
        if (item.note && !opensGroup)
          btn.append(node("span", "thumb-caption thumb-note", item.note));
        btn.addEventListener("click", () => {
          // Safari leaves the focus where it was, and the list would take the
          // person for gone and sort itself under the pointer.
          btn.focus({ preventScroll: true });
          onPick(i);
        });
        buttons.push(btn);
        if (!opensGroup) {
          fragment.append(btn);
          continue;
        }
        // The picture is the choice; what else there is like it opens apart.
        const cell = node("div", "thumb-group"),
          opensStyles = !activeGroup && group.frames.length > 1,
          opener = node(
            "button",
            "thumb-art-open quiet",
            t(opensStyles ? "picker.viewStyles" : "picker.viewEditions", {
              n: opensStyles ? group.frames.length : indices.length,
            }),
          );
        opener.type = "button";
        if (captions[0]) opener.setAttribute("aria-label", `${opener.textContent}, ${captions[0]}`);
        opener.addEventListener("click", () => {
          // The card changes at once, to the sharpest one if known by now.
          const first = editionOfGroup(items, order(indices), selected);
          if (first !== selected && !items[first].taken) onEnter(first);
          showGroup(group);
        });
        cell.append(btn, opener);
        fragment.append(cell);
      }
      list.insertBefore(fragment, sentinel);
      rendered = end;
      markSharpest();
      sentinel.hidden = rendered >= rows.length;
    };
    const revealSet = new Set(reveal);
    const revealAt = rows.findIndex((row) =>
      row.indices.some((i) => revealSet.has(i)),
    );
    appendBatch(Math.max(minimum, revealAt + 1));
    imageLoader.letGo();
    if (!sentinel.hidden) moreObserver?.observe(sentinel);
    if (!buttons.length)
      list.append(node("p", "thumb-empty", t("picker.noEditions")));
  };
  function mark(btn, i) {
    btn.classList.toggle("selected", i === selected);
    btn.setAttribute(
      artGroups ? "aria-pressed" : "aria-selected",
      String(i === selected),
    );
  }
  // The sharpest editions open the list also when that is only found out with
  // the list already on screen: the images walk to their new places.
  function sortRows() {
    if (!activeFrame) return;
    const place = new Map(order(activeFrame.indices).map((i, k) => [i, k])),
      at = (row) => place.get(row.indices[0]);
    if (rows.every((row, k) => !k || at(rows[k - 1]) < at(row))) return;
    const focused = buttons.indexOf(document.activeElement),
      held = focused < 0 ? null : buttons[focused].dataset.printIndex,
      top = root.scrollTop;
    if (rendered < rows.length) {
      paint({ minimum: rendered });
    } else {
      const from = new Map(buttons.map((b) => [b, b.getBoundingClientRect()]));
      rows.sort((a, b) => at(a) - at(b));
      const byIndex = new Map(buttons.map((b) => [b.dataset.printIndex, b]));
      buttons = rows.map((row) =>
        [...byIndex].find(([i]) => row.indices.includes(Number(i)))[1],
      );
      for (const b of buttons) list.insertBefore(b, sentinel);
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
        for (const b of buttons) {
          const was = from.get(b),
            is = b.getBoundingClientRect(),
            x = was.left - is.left,
            y = was.top - is.top;
          if (x || y)
            b.animate(
              [{ transform: `translate(${x}px,${y}px)` }, { transform: "none" }],
              { duration: 260, easing: "cubic-bezier(.2,.7,.2,1)" },
            );
        }
    }
    root.scrollTop = top;
    if (held != null)
      buttons
        .find((b) => b.dataset.printIndex === held)
        ?.focus({ preventScroll: true });
  }
  // Which of the editions with the same look has the best image.
  function markSharpest() {
    const best = activeFrame ? sharpest(activeFrame.indices) : new Set();
    for (const btn of buttons) {
      const box = btn.querySelector(".thumb-img"),
        label = box.querySelector(".thumb-best"),
        is = best.has(Number(btn.dataset.printIndex));
      if (is && !label) box.append(node("span", "thumb-best", t("picker.sharpest")));
      else if (!is) label?.remove();
    }
  }
  function statusMark(box, badge) {
    const show = (status) => {
      if (STATUS_MARKS[status] && !closed)
        box.append(markElement(STATUS_MARKS[status]));
    };
    const status = typeof badge === "function" ? badge() : badge;
    if (typeof status === "string") show(status);
    else status?.then(show, () => {});
  }
  function showGroup(group) {
    if (activeGroup) {
      frameScroll = root.scrollTop;
      frameCount = rendered;
      activeFrame = group;
    } else {
      artworkScroll = root.scrollTop;
      artworkCount = rendered;
      enter(group);
    }
    paint();
    toStart();
    focusSelected();
  }
  function focusSelected() {
    (
      buttons.find((btn) => Number(btn.dataset.printIndex) === selected) ||
      buttons[0]
    )?.focus({ preventScroll: true });
  }
  back.addEventListener("click", () => {
    const returnToFrames = leavesFrame();
    const previous = returnToFrames ? activeFrame : activeGroup;
    const scroll = returnToFrames ? frameScroll : artworkScroll;
    activeFrame = null;
    if (!returnToFrames) activeGroup = null;
    paint({
      minimum: returnToFrames ? frameCount : artworkCount,
      reveal: previous?.indices || [],
    });
    root.scrollTop = scroll;
    const target = buttons.find((btn) =>
      previous?.indices.includes(Number(btn.dataset.printIndex)),
    );
    target?.focus({ preventScroll: true });
    if (target) {
      const tile = target.getBoundingClientRect(),
        area = root.getBoundingClientRect();
      if (tile.top < area.top) root.scrollTop -= area.top - tile.top;
      else if (tile.bottom > area.bottom)
        root.scrollTop += tile.bottom - area.bottom;
    }
  });
  search.addEventListener("input", () => {
    paint();
    if (root === list) list.scrollTop = 0;
  });
  // With the phone keyboard open little is left under the field: it goes to the
  // top, so what it finds shows under it.
  const typing = new AbortController();
  const makeRoom = () => {
    if (document.activeElement !== search) return;
    if (!matchMedia("(pointer: coarse)").matches) return;
    if (visibleArea().bottom - search.getBoundingClientRect().bottom >= 230) return;
    search.scrollIntoView({ block: "start", behavior: "instant" });
  };
  search.addEventListener("focus", makeRoom);
  window.visualViewport?.addEventListener("resize", makeRoom, { signal: typing.signal });
  // Up and down walk the rows of images; left and right belong to the open
  // card, which moves to the previous or the next one.
  list.addEventListener("keydown", (e) => {
    const at = document.activeElement,
      k = buttons.indexOf(at.closest(".thumb-group")?.querySelector(".thumb-item") || at);
    if (k === -1 || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
    e.preventDefault();
    const columns =
        getComputedStyle(list).gridTemplateColumns.split(" ").length || 1,
      next = k + (e.key === "ArrowDown" ? columns : -columns);
    if (next >= buttons.length && rendered < rows.length) appendBatch();
    buttons[Math.min(next, buttons.length - 1)]?.focus();
  });
  paint();
  return {
    panel,
    focus: focusSelected,
    // How deep someone went: 0 where it opened, 1 the styles, 2 the editions.
    step: () => (!isInside() ? 0 : activeFrame ? 2 : 1),
    entered: isInside,
    markSharpest() {
      sortRows();
      markSharpest();
    },
    // The same editions, now that it is known which of them are sharper.
    regroup(list, index) {
      if (isInside()) return;
      const told = (all) => JSON.stringify(all.map((g) => [g.indices, g.frames]));
      const next = inOrder(list);
      if (index === selected && told(next) === told(groups)) return;
      selected = index;
      groups = next;
      soleArt = onlyArt();
      activeGroup = activeFrame = null;
      if (soleArt) enter(soleArt);
      const top = root.scrollTop;
      paint({ minimum: rendered });
      root.scrollTop = top;
    },
    // Another edition is in use now.
    select(index) {
      selected = index;
      for (const btn of buttons) mark(btn, Number(btn.dataset.printIndex));
    },
    destroy() {
      if (closed) return;
      closed = true;
      typing.abort();
      moreObserver?.disconnect();
      if (!moreObserver) root.removeEventListener("scroll", maybeAppend);
      imageLoader.destroy();
      panel.remove();
    },
  };
}

// The picker while the editions are looked up: the same lines, and places for the
// first images.
function mountPickerPlaces(host) {
  const panel = document.createElement("div"),
    steps = ["artStep", "styleStep", "editionStep"].map((key) => `<span>${t("picker." + key)}</span>`);
  panel.className = "thumb-picker thumb-printing-picker is-coming";
  panel.inert = true;
  panel.innerHTML = `<div class="thumb-picker-head"><div class="thumb-path">${steps.join("")}</div>
    <span class="thumb-heading"></span><input class="thumb-search" disabled></div>
    <div class="thumb-picker-list">${'<div class="thumb-item"><span class="thumb-img"></span></div>'.repeat(6)}</div>`;
  host.replaceChildren(panel);
  panel.querySelectorAll(".thumb-img").forEach((place) => window.Slots?.wait(place));
}

// One choice among images: resolves with the chosen index, or null when the
// dialog around it closes or another choice replaces it.
let closeThumbPicker = null;
function openThumbPicker(host, items, options = {}) {
  closeThumbPicker?.();
  return new Promise((resolve) => {
    const dialog = host.closest("dialog");
    const done = (result) => {
      picker.destroy();
      dialog?.removeEventListener("close", dismiss);
      closeThumbPicker = null;
      resolve(result);
    };
    const dismiss = () => done(null);
    const picker = mountPicker(host, items, { ...options, onPick: done });
    dialog?.addEventListener("close", dismiss);
    closeThumbPicker = dismiss;
    picker.focus();
  });
}

// The editions of a card as picker items, grouped by artwork and then style, all
// of them by the side of the card in view.
function printingChoices(card, side = 0) {
  const inUse = side
      ? placePrint(card, printOn(card, side))
      : card.printIndex,
    year = (p) => (p.released_at || "").slice(0, 4);
  // Editions already used by another copy of the card: picking one joins them.
  const used = new Set();
  for (const c of cards)
    if (c !== card && c.english.oracle_id === card.english.oracle_id)
      used.add(sidesKey(c.prints[c.printIndex], c.backPrint));
  const isUsed = (p) =>
    used.has(
      card.backPrint && side
        ? sidesKey(card.prints[card.printIndex], p)
        : sidesKey(p, card.backPrint),
    );
  const items = card.prints.map((p) => ({
    thumb: thumbUrl(p, side),
    styleLabel: () => printingStyleText(p, side),
    lines: [printingLabel(p), [p.set_name, year(p)].filter(Boolean).join(", ")],
    title: [printingLabel(p), p.set_name, year(p)].filter(Boolean).join(", "),
    note: isUsed(p) ? t("main.inUse") : "",
    taken: isUsed(p),
    lang: p.lang,
    low: !!p.image_status && p.image_status !== "highres_scan",
    badge: () => predictStatus(card, p),
  }));
  // Sharpest scan first when that is known; the edition in use stays ahead.
  const sorted = (indices) => {
    const ordered = window.ScanQuality?.sortEditions
      ? ScanQuality.sortEditions(card.prints, [...indices], side)
      : indices;
    return ordered.includes(inUse)
      ? [inUse, ...ordered.filter((i) => i !== inUse)]
      : ordered;
  };
  const artGroups = ProxyCore.groupPrintingsByArt(card.prints, inUse, side);
  for (const group of artGroups) {
    group.indices = sorted(group.indices);
    group.frames = ProxyCore.groupPrintingsByFrame(
      card.prints,
      group.indices,
      side,
    );
  }
  return {
    items,
    artGroups,
    selected: inUse,
    heading: t(
      items.length === 1 ? "picker.onePrinting" : artGroups.length === 1 ? "picker.singleArtwork" : "picker.artworks",
      { arts: artGroups.length, n: items.length },
    ),
  };
}

// The names of a card written over its title bar without being seen, so that
// the search of the browser finds the card and paints its mark there. The
// button already says the name to a screen reader.
function fillFindNames(layer, card, face = null) {
  const shown = CustomArt.nameOf(card),
    names = CustomArt.namesOf(card).filter((n) => face === null || n.side === face);
  layer.className = "find-names";
  layer.setAttribute("aria-hidden", "true");
  // The browser says which one it stops at (ui/page-find.js).
  if ("onbeforematch" in document) layer.setAttribute("hidden", "until-found");
  layer.replaceChildren(
    ...names.map(({ text, side }, i) => {
      const name = document.createElement("span");
      name.textContent = text;
      // Where two are marked at once, the first one stays on top.
      name.style.zIndex = names.length - i;
      // A letter of Chinese, Japanese or Korean is as wide as two of ours.
      const wide = text.match(/[\u1100-\u11ff\u2e80-\ud7af\uff00-\uff60]/g)?.length || 0;
      name.style.setProperty("--letters", text.length + wide);
      name.classList.toggle("on-second", !!card.rotated && side === 1);
      name.classList.toggle("is-shown", shown.includes(text));
      return name;
    }),
  );
  return layer;
}

function makeTile(card, index) {
  preferNormalCardPrints(card);
  const tile = document.createElement("div"),
    open = document.createElement("button"),
    name = document.createElement("span"),
    img = document.createElement("img"),
    marks = document.createElement("span"),
    qty = document.createElement("span"),
    names = document.createElement("span");
  tile.className = "card-tile";
  tile.classList.toggle("wide", !!card.rotated);
  tile.dataset.cardIndex = String(index);
  open.type = "button";
  open.className = "tile-open";
  name.className = "tile-name";
  marks.className = "card-marks";
  qty.className = "tile-qty";
  img.alt = "";
  img.decoding = "async";
  img.draggable = false;
  tintFor(tile, card);
  open.append(name, img, marks, qty, names);
  tile.append(open);
  tileOf.set(card, tile);
  tileCard.set(tile, card);
  syncTile(tile, card);
  setCardPreview(img, card, 0);
  watchCardPreview(img, tile);
  return tile;
}

// The tile a card already has, brought up to date, or a new one.
function tileFor(card, index, kept) {
  let tile = tileOf.get(card);
  const img = tile?.querySelector("img");
  if (img && gridPreviewSources.has(img)) {
    preferNormalCardPrints(card);
    tile.classList.toggle("wide", !!card.rotated);
    tile.dataset.cardIndex = String(index);
    syncTile(tile, card);
    setCardPreview(img, card, 0);
    rewatchCardPreview(img, tile);
  } else tile = makeTile(card, index);
  kept.add(tile.querySelector("img"));
  return tile;
}

// What the tile says besides the image. Runs for the whole grid after every
// edit, so it touches the page only when something changed.
function syncTile(tile, card) {
  if (!tile) return;
  const off = window.WorkbenchUI ? !WorkbenchUI.isPrinted(card) : false,
    marks = tile.classList.contains("is-broken")
      ? ["failed"]
      : cardMarks(card),
    label = CustomArt.nameOf(card),
    names = CustomArt.namesOf(card).map((n) => n.text),
    key = [label, card.qty, off, marks.join(), ...names].join("|");
  if (tile.dataset.shown === key) return;
  tile.dataset.shown = key;
  const open = tile.firstElementChild,
    [name, , markBox, qty, findNames] = open.children;
  name.textContent = label;
  fillFindNames(findNames, card);
  qty.textContent = card.qty;
  qty.hidden = card.qty < 2;
  // Words over the picture would cover it: the open card says the low one. The swapped one
  // is a button of its own.
  markBox.replaceChildren(...marks.filter((mark) => mark !== "low" && mark !== "swapped").map(markElement));
  window.SwapNote?.sync(tile, marks.includes("swapped"));
  tile.classList.toggle("is-print-excluded", off);
  if (off) tile.dataset.off = t("main.offPdf");
  else delete tile.dataset.off;
  open.setAttribute(
    "aria-label",
    [
      card.qty > 1 ? t("main.copies", { name: label, n: card.qty }) : label,
      off ? t("main.offPdf") : "",
      ...marks.map((mark) => t("main.mark." + mark)),
    ]
      .filter(Boolean)
      .join(", "),
  );
  const stepper = tile.querySelector(".tile-stepper");
  if (stepper) {
    stepper.children[0].disabled = card.qty <= 1;
    stepper.children[1].textContent = card.qty;
    stepper.children[2].disabled = card.qty >= 10000;
  }
}

function setCardQuantity(card, value) {
  if (sessionBusy()) return false;
  if (!Number.isSafeInteger(value) || value < 1 || value > 10000) return false;
  card.qty = value;
  refreshGridCounts();
  return true;
}

// − n + over the card under the pointer or the focus, made when first needed.
function addTileStepper(tile) {
  const card = tileCard.get(tile);
  if (!card || tile.querySelector(".tile-stepper")) return;
  const box = document.createElement("div"),
    value = document.createElement("b");
  box.className = "tile-stepper";
  const step = (by, key, path) => {
    const b = document.createElement("button"),
      label = t(key, { name: CustomArt.nameOf(card) });
    b.type = "button";
    b.setAttribute("aria-label", label);
    b.innerHTML = `<svg viewBox="0 0 24 24" class="line" aria-hidden="true"><path d="${path}"/></svg>`;
    b.addEventListener("click", () => setCardQuantity(card, card.qty + by));
    return b;
  };
  box.append(
    step(-1, "main.less", "M5 12h14"),
    value,
    step(1, "main.more", "M5 12h14M12 5v14"),
  );
  value.textContent = card.qty;
  box.children[0].disabled = card.qty <= 1;
  box.children[2].disabled = card.qty >= 10000;
  tile.append(box);
}
{
  const grid = $("card-grid");
  for (const type of ["pointerover", "focusin"])
    grid.addEventListener(type, (e) => {
      if (e.pointerType === "touch") return;
      const tile = e.target.closest(".card-tile");
      if (tile) addTileStepper(tile);
    });
  const reloadTile = (tile) => {
    const img = tile.querySelector("img"),
      src = img?.getAttribute("src");
    if (!src || !tile.isConnected || !tile.classList.contains("is-broken")) return;
    img.removeAttribute("src");
    img.src = src;
  };
  document.addEventListener("connectionchange", () => {
    if (!Limits.isOut("scans")) for (const tile of grid.querySelectorAll(".is-broken")) reloadTile(tile);
  });
  window.addEventListener("online", () => {
    for (const tile of grid.querySelectorAll(".is-broken")) reloadTile(tile);
  });
  // An image that did not load leaves the name of the card and a mark.
  for (const type of ["load", "error"])
    grid.addEventListener(
      type,
      (e) => {
        const tile = e.target.closest(".card-tile");
        if (!tile || !e.target.getAttribute("src")) return;
        tile.classList.toggle("is-broken", type === "error");
        // Asked once more by itself; after that, when the connection is back
        // or in the open card.
        if (type === "load") delete e.target.dataset.again;
        else if (!e.target.dataset.again) {
          e.target.dataset.again = "1";
          setTimeout(() => reloadTile(tile), 4000);
        }
        syncTile(tile, tileCard.get(tile));
      },
      true,
    );
  grid.addEventListener("click", (e) => {
    const tile = e.target.closest(".tile-open")?.closest(".card-tile");
    if (!tile || window.PickUI?.click(e, tileCard.get(tile))) return;
    window.CardDetail?.open(tileCard.get(tile));
  });
  // Arrows walk the grid; Tab still reaches the buttons of each card.
  grid.addEventListener("keydown", (e) => {
    if (!e.target.classList.contains("tile-open")) return;
    const here = tileCard.get(e.target.closest(".card-tile")),
      at = gridOrder.indexOf(here);
    let next = { ArrowLeft: at - 1, ArrowRight: at + 1 }[e.key];
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      // The nearest card in the row above or below.
      const from = e.target.getBoundingClientRect(),
        middle = from.left + from.width / 2,
        down = e.key === "ArrowDown";
      let best = Infinity;
      for (
        let i = at + (down ? 1 : -1), seen = 0;
        i >= 0 && i < gridOrder.length && seen < 40;
        i += down ? 1 : -1, seen++
      ) {
        const r = tileOf.get(gridOrder[i]).getBoundingClientRect(),
          rows = Math.abs(r.bottom - from.bottom);
        if (rows < 4) continue;
        const distance = rows * 10 + Math.abs(r.left + r.width / 2 - middle);
        if (distance < best) {
          best = distance;
          next = i;
        }
      }
    }
    if (next == null) return;
    e.preventDefault();
    if (gridOrder[next]) focusTile(gridOrder[next]);
  });
}

// Loading a section or changing the editions of a deck works on its list of
// cards until the end: an edit in the middle would be lost, or lose the load.
const sessionBusy = () => document.body.classList.contains("session-busy");

function removeCard(card) {
  if (sessionBusy()) return false;
  const deck = window.SessionUI?.activeDeck(),
    before = [...cards];
  // Without its last card the only deck leaves the table too.
  if (
    cards.length === 1 &&
    SessionUI.decks().length === 1 &&
    !deck.failedEntries?.length &&
    !deck.deferredEntries?.length
  ) {
    SessionUI.removeDeck(
      deck,
      t("main.removed", { name: CustomArt.nameOf(card) }),
    ).catch(console.error);
    return true;
  }
  cards = cards.filter((c) => c !== card);
  // Removing a card may orphan tokens only that card produced
  if (card.section !== "tokens") pruneOrphanTokens();
  const gone = before.filter((c) => !cards.includes(c));
  renderGrid();
  window.Undo?.push({
    text: t("main.removed", { name: CustomArt.nameOf(card) }),
    // Refused while the session is busy; the notice then keeps the action.
    undo: async () => {
      await SessionUI.run(async () => {
        const target = SessionUI.decks().find((d) => d === deck);
        if (!target) return;
        const next = [...target.cards];
        for (const c of gone)
          if (!next.includes(c)) next.splice(before.indexOf(c), 0, c);
        target.cards = next;
        if (SessionUI.activeDeck() !== target) return SessionUI.changed();
        cards = next;
        renderGrid();
      });
      if (cards.includes(card)) focusTile(card);
    },
  });
  return true;
}
