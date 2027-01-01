/* The open card: large image, quantity, PDF, edition and text choices. Left
 * and right walk the cards of the grid in the order shown. Adding a card by
 * hand is the other dialog here. */
window.CardDetail = (() => {
  const dialog = $("card-dialog"),
    face = $("card-face"),
    image = $("card-image"),
    host = $("card-editions"),
    // The mark of a back with an edition of its own. The list of editions has it.
    ownBackField = document.createElement("label"),
    ownBack = document.createElement("input"),
    panel = dialog.querySelector(".card-panel"),
    { upright, lying } = Screens;
  // On a phone everything scrolls together; elsewhere, only the list of images.
  const scroller = () => (upright.matches ? dialog : lying.matches ? panel : null);
  const toTop = () => scroller()?.scrollTo({ top: 0, behavior: "instant" });
  const nameOf = CustomArt.nameOf;
  ownBack.type = "checkbox";
  ownBackField.className = "check own-back";
  ownBackField.append(ownBack, document.createElement("span"));
  let card = null,
    side = 0,
    markingBack = false,
    picker = null,
    shown = [], // the printings in the order the picker got them
    pickerTimer = null,
    working = 0;

  // Browsers without closedby: a press and release on the backdrop closes.
  function closeOnBackdrop(dlg) {
    if ("closedBy" in HTMLDialogElement.prototype) return;
    const outside = (e) => {
      const r = dlg.getBoundingClientRect();
      return (
        e.target === dlg &&
        (e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom)
      );
    };
    let pressed = false;
    dlg.addEventListener("pointerdown", (e) => (pressed = outside(e)));
    dlg.addEventListener("click", (e) => {
      if (pressed && outside(e)) dlg.close();
      pressed = false;
    });
  }

  /* ---- The large image ---- */

  // The scan already in the browser cache shows first and the large one takes its
  // place when ready. Only the last request counts.
  let wanted = null;
  function showImage() {
    side = Math.min(side, card.faces.length - 1);
    face.classList.toggle("wide", !!card.rotated);
    tintFor(dialog, card);
    $("card-face-name").textContent = nameOf(card);
    image.alt = twoSided() ? nameOnSide(card, side) : nameOf(card);
    showImageSource(image, cardPreviewUrl(card, side));
    showLarge(card.faces[side]);
  }
  async function showLarge(url) {
    const request = (wanted = {}),
      current = () => dialog.open && wanted === request;
    // Passing by with the arrows should not download every card.
    await new Promise((resolve) => setTimeout(resolve, 160));
    if (!current()) return;
    try {
      await decoded(url);
    } catch {
      return; // the image already on screen stays
    }
    if (current()) image.src = url;
  }
  const decoded = (url) => {
    const probe = new Image();
    probe.src = url;
    return probe.decode();
  };

  /* ---- The panel ---- */

  // Whether each side has an image of its own.
  const twoSided = () => card.faces.length > 1;
  function render() {
    const at = gridOrder.indexOf(card),
      off = !WorkbenchUI.isPrinted(card),
      deck = SessionUI.activeDeck();
    // Left out by the options of the deck, whatever the card says.
    const offByDeck =
      !!deck &&
      !ProxyCore.printableCards(
        [{ ...deck, selected: true, cards: [{ ...card, printExcluded: false }] }],
        SessionUI.options(),
      ).length;
    $("card-title").textContent = nameOf(card);
    $("card-prev").disabled = at < 1;
    $("card-next").disabled = at < 0 || at === gridOrder.length - 1;
    const qty = $("card-qty");
    if (document.activeElement !== qty) qty.value = card.qty;
    qty.setAttribute("aria-label", t("workbench.quantity"));
    $("card-less").disabled = card.qty <= 1;
    $("card-more").disabled = card.qty >= 10000;
    for (const [id, key] of [
      ["card-less", "main.less"],
      ["card-more", "main.more"],
    ])
      $(id).setAttribute("aria-label", t(key, { name: nameOf(card) }));
    $("card-print").textContent = t(
      card.printExcluded ? "main.putIn" : "main.takeOut",
    );
    $("card-print").hidden = offByDeck;
    $("card-lead").hidden = !deck || !DeckLeaders.canAsk(deck, card);
    $("card-lead").textContent = t(DeckLeaders.leads(card) ? "main.stopLeading" : "main.lead");
    $("card-off-note").hidden = !offByDeck;
    $("card-off-note").textContent = offByDeck ? t("main.offByDeck") : "";
    face.classList.toggle("is-print-excluded", off);
    $("card-flip").hidden = !twoSided();
    $("card-flip").setAttribute("aria-pressed", String(side > 0));
    // Its place is kept while the front is in view, so that nothing moves.
    ownBackField.classList.toggle("is-away", !side);
    ownBackField.lastChild.textContent = t("main.ownBack");
    if (!markingBack) ownBack.checked = !!card.backPrint;

    $("card-low-note").hidden = !card.lowResScan && !card.scanSoft;
    $("card-swap").hidden = !SwapNote.isShown(card);
    if (SwapNote.isShown(card)) {
      const from = card.prints.find((p) => p.id === card.scanSwap.from);
      $("card-swap-undo").textContent = from
        ? t("main.swapUndo", { edition: printingLabel(from) })
        : t("main.original");
    }
    const translatable = printTranslatable(card),
      editable = printNeedsOverlay(card) && !!card.overlayTexts;
    $("card-language").hidden = !translatable;
    for (const b of $("card-language").children)
      b.setAttribute(
        "aria-pressed",
        String((b.dataset.text === "english") === !!card.forceEnglish),
      );
    $("card-edit-text").hidden = !editable;
    if (card.mtFailed && printNeedsOverlay(card) && $("card-error").hidden)
      showError(t("main.keptEnglish.one"), async () => {
        await change((c) => rebuildCard(c));
        if (card) showImage();
      });
    $("card-options").hidden = !translatable && !editable;
    const art = card.customArt,
      { customArtState: state } = card;
    $("card-art-label").textContent = t(art ? "art.edit" : "art.open");
    $("card-art-undo").hidden = !art;
    $("card-art-note").hidden = !state;
    $("card-art-note").textContent = state
      ? t(state === "missing" ? "art.missing" : "art.unfit")
      : "";
    dialog.setAttribute("aria-busy", String(working > 0));
  }
  function showError(text, again) {
    isMissing = false;
    tellWith($("card-error"), text, again ? [["main.tryAgain", again]] : []);
    $("card-error").hidden = !text;
  }
  let isMissing = false; // what the error says is of the picture
  image.addEventListener("error", () => {
    if (!card || !image.getAttribute("src")) return;
    showError(t("main.mark.failed"), () => {
      showError("");
      showImage();
    });
    isMissing = true;
  });
  image.addEventListener("load", () => isMissing && showError(""));
  // The large one, or both.
  document.addEventListener("picturesback", () => {
    if (dialog.open && card && image.getAttribute("src") !== card.faces[side]) showImage();
  });

  /* ---- Editions ---- */

  function dropPicker() {
    clearTimeout(pickerTimer);
    picker?.destroy();
    picker = null;
  }
  // A card imported with its exact edition only learns the others now.
  function findEditions(here, wait) {
    dropPicker();
    mountPickerPlaces(host);
    const note = document.createElement("p");
    note.className = "sr-only";
    note.setAttribute("role", "status");
    note.textContent = t("main.loadingEditions");
    host.append(note);
    pickerTimer = setTimeout(async () => {
      try {
        await completePrintCatalog(here);
      } catch {
        if (card === here && note.isConnected) tellMissing();
        return;
      }
      SessionUI.changed();
      if (card === here && dialog.open) mountEditions();
    }, wait);
  }
  // Only the edition in use, and a way to ask for the others again.
  function tellMissing() {
    const note = document.createElement("p"),
      again = document.createElement("button");
    mountPicked();
    note.className = "field-hint";
    note.setAttribute("role", "status");
    again.type = "button";
    again.className = "keycap";
    again.textContent = t("main.tryAgain");
    again.dataset.needs = "net";
    again.addEventListener("click", () => mountEditions());
    note.append(Limits.isOut("net") ? Limits.words() : t("main.moreEditionsFailed"), " ", again);
    host.append(note);
    Reconnect.waits(again);
  }
  // `at` opens it again in the step it was, and where the list was. Passing by with
  // the arrows should not ask for the editions of every card.
  function mountEditions(at = 0, wait = 0) {
    if (card.catalogPartial) return Limits.isOut("net") ? tellMissing() : findEditions(card, wait);
    mountPicked(at);
    sortBySharpness(card);
  }
  function mountPicked(at = 0) {
    const held = document.activeElement === ownBack,
      list = () => scroller() || host.querySelector(".thumb-picker-list"),
      top = at ? list()?.scrollTop : 0;
    dropPicker();
    const { items, ...options } = printingChoices(card, side),
      here = card;
    shown = card.prints;
    picker = mountPicker(host, items, {
      ...options,
      at,
      aside: twoSided() ? ownBackField : null,
      scroller: scroller(),
      sharpest: (indices) =>
        window.ScanQuality?.sharpest?.(shown, indices, side) || new Set(),
      order: (indices) =>
        window.ScanQuality?.orderEditions?.(
          shown,
          indices,
          placeInUse(),
          side,
        ) || indices,
      onPick: (index) => pick(here, index),
      onEnter: (index) => pick(here, index),
    });
    if (top) list().scrollTop = top;
    if (held && ownBackField.isConnected) ownBack.focus({ preventScroll: true });
  }

  // Sharpest first, once known. Someone already choosing keeps their place.
  async function sortBySharpness(here) {
    const face = side;
    if (!(await window.ScanQuality?.learnArtwork?.(here, face, inUse(here)))) return;
    if (card !== here || side !== face || !dialog.open) return;
    if (host.contains(document.activeElement) || picker?.entered())
      picker?.markSharpest();
    else regroup();
  }
  // The same list, with its images in the order known now.
  function regroup() {
    if (!picker || shown !== card.prints) return mountEditions();
    const { artGroups, selected } = printingChoices(card, side);
    picker.regroup(artGroups, selected);
  }

  // The full catalog may arrive after the picker was made and put the
  // printings in another order.
  const samePlace = (from, index, to) =>
    from === to ? index : to.findIndex((p) => p.id === from[index]?.id);
  // The edition on the side in view.
  const inUse = (here) =>
    here.prints.findIndex((p) => p.id === printOn(here, side).id);
  const placeInUse = () => samePlace(card.prints, inUse(card), shown);
  const markInUse = () => picker?.select(placeInUse());

  // Runs a change on the open card; a failure is told here and the card stays
  // as it was.
  async function change(action, errorKey = "status.updatefail") {
    const here = card;
    if (sessionBusy()) return showError(t("session.busy"));
    working++;
    showError("");
    render();
    try {
      return await action(here);
    } catch (error) {
      if (card === here)
        showError(
          Reconnect.isLost(error) ? friendlyError(error) : t(errorKey, { name: nameOf(here), msg: error.message }),
        );
    } finally {
      working--;
      if (card && dialog.open) render();
    }
  }
  async function pick(here, place) {
    const index = samePlace(shown, place, here.prints);
    if (index < 0 || index === inUse(here)) return;
    picker?.select(place);
    const kept = await change(
      () =>
        side && here.backPrint
          ? choosePrinting(here, here.printIndex, here.prints[index])
          : choosePrinting(here, index),
      "status.printfail",
    );
    if (!dialog.open || card !== here) return;
    if (kept && kept !== here) return show(kept, side);
    markInUse();
    render();
    showImage();
    // The artwork may be another one, not measured yet.
    sortBySharpness(here);
  }

  /* ---- Opening, walking, closing ---- */

  function show(next, face = next === card ? side : 0, wait = 0) {
    CustomArtUI.close();
    card = next;
    side = face;
    showError("");
    render();
    showImage();
    toTop();
    mountEditions(0, wait);
  }
  function open(next) {
    if (!next || !cards.includes(next)) return;
    if (!dialog.open) {
      dialog.showModal();
      window.BackStep?.opened(backStep);
    }
    show(next);
    // Not the first button: the arrows work from here at once.
    dialog.focus({ preventScroll: true });
  }
  function walk(by) {
    const next = gridOrder[gridOrder.indexOf(card) + by];
    if (!next) return;
    const from = document.activeElement;
    show(next, 0, 350);
    if (!from?.isConnected || from.disabled || !dialog.contains(from))
      dialog.focus({ preventScroll: true });
  }
  // What the back gesture closes: the editor of the picture or another dialog
  // over the card first, then the card.
  const backStep = {
    isOpen: () => dialog.open,
    close() {
      const over = [...document.querySelectorAll("dialog[open]")].filter((d) => d !== dialog);
      if (!dialog.open) return;
      if (over.length) over.at(-1).close();
      else if (CustomArtUI.isOpen()) $("art-cancel").click();
      else return dialog.close();
      return false;
    },
  };
  dialog.tabIndex = -1;
  closeOnBackdrop(dialog);
  $("card-close").addEventListener("click", () => dialog.close());
  $("card-prev").addEventListener("click", () => walk(-1));
  $("card-next").addEventListener("click", () => walk(1));
  dialog.addEventListener("keydown", (e) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (CustomArtUI.isOpen()) return;
    if (!by || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target.matches("input, select, textarea")) return;
    e.preventDefault();
    walk(by);
  });
  dialog.addEventListener("close", () => {
    window.BackStep?.closed(backStep);
    const last = card;
    card = null;
    wanted = null;
    dropPicker();
    dropImageSource(image);
    if (last) focusTile(last);
  });
  for (const way of [upright, lying])
    way.addEventListener("change", () => {
      if (dialog.open && card) mountEditions();
    });
  document.addEventListener("uilangchange", () => {
    if (dialog.open && card) show(card);
  });

  /* ---- Actions ---- */

  for (const [id, by] of [
    ["card-less", -1],
    ["card-more", 1],
  ])
    $(id).addEventListener("click", () => {
      setCardQuantity(card, card.qty + by);
      $("card-qty").value = card.qty;
      render();
    });
  $("card-qty").addEventListener("change", (e) => {
    setCardQuantity(card, Number(e.target.value));
    e.target.value = card.qty;
    render();
  });
  $("card-print").addEventListener("click", () => {
    if (sessionBusy()) return;
    card.printExcluded = !card.printExcluded;
    refreshGridCounts();
    render();
  });
  $("card-lead").addEventListener("click", () => {
    const deck = SessionUI.activeDeck();
    if (sessionBusy() || !deck) return;
    DeckLeaders.choose(deck, card);
    renderGrid();
    render();
  });
  $("card-remove").addEventListener("click", () => {
    if (sessionBusy()) return;
    const gone = card,
      at = gridOrder.indexOf(gone);
    card = null; // the focus goes to a neighbour, not to the removed card
    dialog.close();
    removeCard(gone);
    const near = gridOrder[Math.min(at, gridOrder.length - 1)];
    if (near) focusTile(near);
  });
  $("card-flip").addEventListener("click", () => {
    side = (side + 1) % card.faces.length;
    render();
    showImage();
    mountEditions(picker?.step());
  });
  ownBack.addEventListener("change", async () => {
    const here = card;
    if (markingBack) return; // what is marked in the end is what counts
    markingBack = true;
    while (card === here && ownBack.checked !== !!here.backPrint) {
      const own = ownBack.checked;
      await change((c) => setOwnBack(c, own));
      if (own !== !!here.backPrint) break; // it did not work, and said so
    }
    markingBack = false;
    if (card !== here || !dialog.open) return;
    render();
    showImage();
    markInUse();
    // The edition of the front may be in a group that is not open.
    if (!host.querySelector(".thumb-item.selected")) mountEditions(picker?.step());
  });
  $("card-language").addEventListener("click", async (e) => {
    const choice = e.target.closest("button")?.dataset.text;
    if (!choice || (choice === "english") === !!card.forceEnglish) return;
    await change((c) =>
      rebuildCard(c, { forceEnglish: choice === "english" }),
    );
    if (card) showImage();
  });
  $("card-edit-text").addEventListener("click", async () => {
    const saved = await change((c) => openEditDialog(c));
    if (saved && card) showImage();
  });
  /* ---- The person's own picture ---- */

  // Returns whether the card took it, so the editor knows when to close.
  async function keepArt(here, customArt) {
    const saved = await change(async (c) => {
      await rebuildCard(c, { customArt });
      return true;
    });
    if (saved) SessionUI.keepData();
    if (saved && card === here) {
      render();
      showImage();
    }
    return !!saved;
  }
  function editArt(photo = null) {
    const here = card;
    if (!here || sessionBusy()) return;
    toTop();
    CustomArtUI.open(here, side, {
      photo,
      async done(customArt) {
        if (customArt === null) {
          $("card-art").focus({ preventScroll: true });
          return true;
        }
        const saved = await keepArt(here, customArt);
        if (saved) requestAnimationFrame(() => $("card-art").focus());
        return saved;
      },
    });
  }
  $("card-art").addEventListener("click", () => editArt());
  $("card-art-undo").addEventListener("click", async () => {
    const here = card,
      before = here.customArt;
    if (!(await keepArt(here, undefined))) return;
    window.Undo?.push({
      text: t("art.isOriginal", { name: nameOf(here) }),
      undo: async () => {
        if (sessionBusy() || !cards.includes(here)) return;
        await rebuildCard(here, { customArt: before });
        if (card === here && dialog.open) {
          render();
          showImage();
        }
      },
    });
    $("card-art").focus({ preventScroll: true });
  });
  // A picture dropped or pasted while a card is open goes to that card.
  function takePicture(photo) {
    if (CustomArtUI.isOpen()) CustomArtUI.use(photo);
    else editArt(photo);
  }

  $("card-swap-undo").addEventListener("click", async () => {
    const here = card;
    await change((c) => window.ScanQuality?.revert(c));
    updateCardTile(here);
    if (card !== here) return;
    markInUse();
    showImage();
    dialog.focus({ preventScroll: true });
  });

  $("card-swap-seen").addEventListener("click", () => {
    if (sessionBusy()) return;
    SwapNote.dismiss(card);
    render();
    dialog.focus({ preventScroll: true });
  });

  /* ---- Adding a card by hand ---- */

  const adding = $("add-dialog"),
    form = $("add-form"),
    state = $("add-state"),
    inputs = { card: $("add-card-name"), token: $("add-token-name") };
  let kind = "card",
    replaces = null, // the entry with an unknown name this card stands for
    searches = null;
  function setKind(next) {
    kind = next;
    for (const b of form.querySelectorAll("[data-kind]"))
      b.setAttribute("aria-pressed", String(b.dataset.kind === kind));
    // The names are also in our copy; the tokens are only on Scryfall.
    $("add-submit").dataset.needs = kind === "token" ? "scans" : "net";
    for (const [key, input] of Object.entries(inputs))
      input.closest("label").hidden = key !== kind;
    for (const s of Object.values(searches || {})) s.close();
    state.textContent = "";
    closeThumbPicker?.();
  }
  // `typed` is a name written somewhere else, as in the search of the deck.
  function add(missing = null, typed = "") {
    if (!SessionUI.activeDeck()) return;
    searches ||= Object.fromEntries(
      Object.entries(inputs).map(([key, input]) => {
        input.addEventListener("cardchosen", () => $("add-submit").focus());
        return [
          key,
          FoundCards.bindSearch(input, {
            state,
            token: key === "token",
          }),
        ];
      }),
    );
    setKind("card");
    for (const input of Object.values(inputs)) input.value = "";
    replaces = missing;
    inputs.card.value = missing?.name || typed;
    $("add-qty").value = String(missing?.qty || 1);
    adding.showModal();
    inputs.card.focus();
    // The wrong name is there to be corrected, with its suggestions open.
    if (missing || typed) inputs.card.dispatchEvent(new Event("input", { bubbles: true }));
  }
  closeOnBackdrop(adding);
  // Escape first puts the list of names away, then closes the dialog.
  adding.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && adding.querySelector(":popover-open"))
        e.preventDefault();
    },
    true,
  );
  $("add-close").addEventListener("click", () => adding.close());
  adding.addEventListener("close", () => {
    for (const s of Object.values(searches || {})) s.close();
  });
  for (const b of form.querySelectorAll("[data-kind]"))
    b.addEventListener("click", () => {
      const typed = inputs[kind].value;
      setKind(b.dataset.kind);
      inputs[kind].value = typed;
      inputs[kind].focus();
      searches[kind].open();
    });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = inputs[kind],
      name = input.value.trim(),
      qty = Number($("add-qty").value);
    if (!name) return input.focus();
    if (!Number.isSafeInteger(qty) || qty < 1 || qty > 10000)
      return $("add-qty").focus();
    searches[kind].close();
    $("add-submit").disabled = true;
    state.textContent = t("workbench.addingCard");
    state.classList.remove("error-text");
    try {
      const done =
        kind === "card"
          ? await SessionUI.run(() =>
              addCustomCard(
                name,
                qty,
                replaces ? { section: replaces.section || "mainboard" } : {},
              ),
            ).then(() => true)
          : await SessionUI.run(() =>
              addTokenByName(
                name,
                qty,
                $("add-choices"),
                searches.token.chosen()?.card,
              ),
            );
      state.textContent = done ? t("workbench.cardAdded", { name }) : "";
      if (done && replaces) {
        SessionUI.dropMissing(replaces);
        replaces = null;
        return adding.close();
      }
      if (done) {
        input.value = "";
        $("add-qty").value = "1";
      }
      if (adding.open) input.focus();
    } catch (error) {
      hideStatus();
      state.textContent = friendlyError(error);
      state.classList.add("error-text");
    } finally {
      $("add-submit").disabled = false;
    }
  });

  // The scan comparison may change the card while it is open.
  function refresh(changed) {
    if (changed !== card || !dialog.open) return;
    render();
    showImage();
    // Someone going through the editions keeps their place in the list.
    if (host.contains(document.activeElement)) markInUse();
    else regroup();
  }
  // While decks load, the open card can be read and closed, not changed.
  new MutationObserver(() => {
    const busy = sessionBusy();
    for (const part of dialog.querySelectorAll(".card-panel > :not(.card-head)"))
      if (part.inert !== busy) part.inert = busy;
  }).observe(document.body, { attributes: true, attributeFilter: ["class"] });

  return { open, add, refresh, takePicture };
})();
