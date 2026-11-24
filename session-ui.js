/* Session ownership, library and sharing. The existing card editor sees only the active deck. */
window.SessionUI = (() => {
  "use strict";
  const C = ProxyCore,
    S = ProxyStorage;
  let decks = [],
    activeId = null,
    busy = false,
    booting = true;
  let revision = 0,
    savedRevision = -1,
    saveTimer,
    saving = Promise.resolve();
  let catalogPromise,
    catalog,
    pendingImport = null,
    lastOptions = "";
  const active = () => decks.find((d) => d.id === activeId);
  const id = () => crypto.randomUUID();
  const count = (deck) => deck.cards.reduce((n, c) => n + c.qty, 0);
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const button = (label, action, cls = "") => {
    const b = el("button", label, cls);
    b.type = "button";
    b.addEventListener("click", () => {
      if (!busy) Promise.resolve(action()).catch(reportError);
    });
    return b;
  };
  const reportError = (error) =>
    setStatus(
      t("session.importError", { msg: error.message || String(error) }),
      null,
      true,
    );
  function options() {
    return {
      paper: $("print-paper").value,
      size: $("print-size").value,
      lands: $("print-lands").value,
      dfc: $("print-dfc").value,
      tokens: $("print-tokens").checked,
      cutLines: $("print-cutlines").checked,
    };
  }
  function applyOptions(value = {}) {
    for (const [key, node] of [
      ["paper", "print-paper"],
      ["size", "print-size"],
      ["lands", "print-lands"],
      ["dfc", "print-dfc"],
    ])
      if (value[key] != null) $(node).value = value[key];
    for (const [key, node] of [
      ["tokens", "print-tokens"],
      ["cutLines", "print-cutlines"],
    ])
      if (value[key] != null) $(node).checked = value[key];
    $("print-backs").checked = $("print-dfc").value === "duplex";
  }
  function sync() {
    const deck = active();
    if (deck) {
      deck.cards = cards;
      deck.failedEntries = failedEntries;
      deck.title = deckTitle;
      deck.lang = currentLang;
      if (deck.undo && deck.undoSignature !== C.cardEditSignature(deck.cards)) {
        deck.undo = null;
        deck.undoSignature = null;
      }
    }
  }
  function currentState() {
    sync();
    return S.snapshot({
      version: 1,
      decks,
      activeId,
      settings: options(),
      draft: {
        name: $("new-deck-name").value,
        url: $("deck-url").value,
        text: $("deck-text").value,
        language: $("language").value,
      },
      updated: Date.now(),
    });
  }
  function changed() {
    if (booting) return;
    sync();
    revision++;
    clearTimeout(saveTimer);
    $("save-state").textContent = t("session.saving");
    saveTimer = setTimeout(flush, 450);
    render();
  }
  function flush() {
    clearTimeout(saveTimer);
    if (booting || savedRevision === revision) return saving;
    const token = revision;
    let value;
    try {
      value = currentState();
    } catch (error) {
      $("save-state").textContent = t("session.storageFail");
      return Promise.reject(error);
    }
    saving = saving
      .catch(() => {})
      .then(() => S.put("state", { id: "current", value }))
      .then(() => {
        savedRevision = Math.max(savedRevision, token);
        if (savedRevision === revision)
          $("save-state").textContent = t("session.saved");
      })
      .catch((error) => {
        $("save-state").textContent = t("session.storageFail");
        console.error("Autosave:", error);
      });
    return saving;
  }
  async function checkpoint() {
    sync();
    if (!decks.length) return;
    await S.put("history", {
      id: id(),
      title: decks.map((d) => d.title).join(" + "),
      updated: Date.now(),
      value: currentState(),
    });
    const rows = (await S.all("history")).sort((a, b) => b.updated - a.updated);
    for (const row of rows.slice(5)) await S.remove("history", row.id);
    await renderLibrary();
  }
  async function run(action) {
    if (busy) throw Error(t("session.busy"));
    busy = true;
    setBusy();
    try {
      return await action();
    } finally {
      busy = false;
      setBusy();
      render();
    }
  }
  function setBusy() {
    for (const selector of [
      "#controls",
      "#session-decks",
      "#card-grid",
      "#precon-panel",
      "#library-panel",
      ".print-panel",
      ".session-tools",
    ])
      for (const node of document.querySelectorAll(selector)) node.inert = busy;
    for (const key of ["load-btn", "retry-btn", "generate-btn"])
      $(key).disabled = busy;
    document.body.classList.toggle("session-busy", busy);
  }
  function activate(deck) {
    sync();
    activeId = deck?.id || null;
    cards = deck?.cards || [];
    failedEntries = deck?.failedEntries || [];
    deckTitle = deck?.title || "";
    currentLang = deck?.lang || "en";
    emptyDeck = !!deck;
    if (deck) renderGrid();
    else {
      $("card-grid").replaceChildren();
      $("deck-section").classList.add("hidden");
    }
    render();
  }
  async function loadDeck() {
    return run(async () => {
      const before = active();
      sync();
      let added = false;
      try {
        setStatus(t("status.loadingdeck"), 0.02);
        const source = await loadDecklist();
        deckCache = null;
        if (!source && !(await askEmptyDeck())) {
          hideStatus();
          return;
        }
        const originalEntries = source ? C.mergeEntries(source.entries) : [];
        const language = $("language").value;
        const deck = {
          id: id(),
          title: (
            $("new-deck-name").value.trim() ||
            source?.title ||
            t("deck.custom")
          ).slice(0, 200),
          source: $("deck-url").value.trim(),
          originalEntries,
          cards: [],
          selected: true,
          failedEntries: [],
          lang: language,
        };
        activeId = null;
        cards = [];
        failedEntries = [];
        deckTitle = deck.title;
        currentLang = language;
        const entries = originalEntries.filter(
          (e) =>
            !(
              $("include-sideboard").value === "no" && e.section === "sideboard"
            ) &&
            !(
              $("include-maybeboard").value === "no" &&
              e.section === "maybeboard"
            ),
        );
        failedEntries = await loadEntries(
          entries,
          language,
          !!source?.sortByType,
        );
        if ($("include-tokens").value === "yes") {
          const tokens = await collectTokenEntries(cards.map((c) => c.english));
          if (tokens.length)
            failedEntries.push(...(await loadEntries(tokens, language)));
        }
        deck.cards = cards;
        deck.failedEntries = failedEntries;
        if (source && !cards.length) throw Error(t("status.nocard"));
        activate(before);
        await checkpoint().catch(() => {});
        decks.push(deck);
        activeId = deck.id;
        cards = deck.cards;
        failedEntries = deck.failedEntries;
        deckTitle = deck.title;
        currentLang = language;
        emptyDeck = true;
        added = true;
        await identify(deck, true);
        cards = deck.cards;
        failedEntries = deck.failedEntries;
        deckTitle = deck.title;
        renderGrid();
        reportLoadResult();
        $("deck-url").value = "";
        $("deck-text").value = "";
        $("new-deck-name").value = "";
        deckCache = null;
        refreshDeckBoards();
        changed();
      } catch (error) {
        if (!added) activate(before);
        reportError(error);
      }
    });
  }
  function updateStats() {
    sync();
    const opt = options(),
      pages = C.buildPages(decks, opt),
      items = C.printableCards(decks, opt);
    const total = items.reduce((n, x) => n + x.card.qty, 0),
      slots = pages.reduce((n, p) => n + p.length, 0);
    $("session-summary").textContent = t("session.summary", {
      decks: decks.filter((d) => d.selected).length,
      cards: total,
      slots,
      pages: pages.length * (opt.dfc === "duplex" ? 2 : 1),
      paper: opt.paper.toUpperCase(),
    });
    const deck = active();
    if (deck) {
      const included = C.printableCards(
        [{ ...deck, selected: true }],
        opt,
      ).reduce((n, x) => n + x.card.qty, 0);
      $("deck-stats").textContent = t("session.filtered", {
        included,
        excluded: count(deck) - included,
      });
    }
    $("generate-btn").disabled = busy || !slots;
    $("print-backs-hint").classList.toggle("hidden", opt.dfc !== "duplex");
  }
  function render() {
    sync();
    const list = $("session-decks");
    list.replaceChildren();
    if (!decks.length) list.append(el("p", t("session.empty"), "session-help"));
    decks.forEach((deck, index) => {
      const row = el(
        "div",
        null,
        "session-deck" + (deck.id === activeId ? " active" : ""),
      );
      const check = el("input");
      check.type = "checkbox";
      check.checked = deck.selected;
      check.setAttribute(
        "aria-label",
        t("session.selected", { name: deck.title }),
      );
      check.disabled = busy;
      check.addEventListener("change", () => {
        deck.selected = check.checked;
        changed();
      });
      const number = el("span", String(index + 1), "deck-index");
      const title = el("input");
      title.type = "text";
      title.value = deck.title;
      title.maxLength = 200;
      title.setAttribute("aria-label", t("session.rename"));
      title.disabled = busy;
      title.addEventListener("change", () => {
        deck.title = title.value.trim() || deck.title;
        if (deck.id === activeId) {
          deckTitle = deck.title;
          $("deck-name").textContent = deckTitle;
        }
        changed();
      });
      const meta = el(
        "span",
        t("session.deckCount", { n: count(deck) }),
        "deck-count",
      );
      const actions = el("div", null, "deck-actions");
      const edit = button(
        t(deck.id === activeId ? "session.editing" : "session.edit"),
        () => {
          activate(deck);
          changed();
          $("deck-name").scrollIntoView({ behavior: "smooth", block: "start" });
        },
      );
      edit.setAttribute("aria-pressed", String(deck.id === activeId));
      const up = button(t("session.up"), () => {
        sync();
        [decks[index - 1], decks[index]] = [decks[index], decks[index - 1]];
        changed();
      });
      up.disabled = busy || index === 0;
      const down = button(t("session.down"), () => {
        sync();
        [decks[index + 1], decks[index]] = [decks[index], decks[index + 1]];
        changed();
      });
      down.disabled = busy || index === decks.length - 1;
      actions.append(
        edit,
        button(t("session.save"), () => saveDeck(deck)),
        up,
        down,
        button(
          t("session.remove"),
          async () => {
            if (!confirm(t("session.removeConfirm"))) return;
            await checkpoint();
            const next = decks.filter((d) => d !== deck);
            if (activeId === deck.id) {
              sync();
              decks = next;
              activeId = null;
              activate(decks[0]);
            } else decks = next;
            changed();
          },
          "danger-text",
        ),
      );
      row.append(check, number, title, meta, actions);
      list.append(row);
    });
    updateStats();
    renderPrecon();
    renderSets();
    $("deck-section").classList.toggle("hidden", !active());
    $("retry-btn").classList.toggle("hidden", !failedEntries.length);
  }
  function renderSets() {
    const select = $("preferred-set"),
      previous = select.value,
      sets = new Map();
    for (const d of decks.filter((d) => d.selected))
      for (const c of d.cards) {
        if (c.section === "tokens") continue;
        const seen = new Set();
        for (const p of c.prints) {
          if (seen.has(p.set)) continue;
          seen.add(p.set);
          const item = sets.get(p.set) || { name: p.set_name || p.set, qty: 0 };
          item.qty += c.qty;
          sets.set(p.set, item);
        }
      }
    select.replaceChildren(new Option(t("session.chooseSet"), ""));
    for (const [code, item] of [...sets].sort((a, b) =>
      a[1].name.localeCompare(b[1].name),
    ))
      select.add(
        new Option(`${code.toUpperCase()} · ${item.name} (${item.qty})`, code),
      );
    if (sets.has(previous)) select.value = previous;
  }
  async function getCatalog() {
    if (!catalogPromise)
      catalogPromise = fetch("data/precons.pack.json")
        .then(async (r) => {
          if (!r.ok) throw Error(t("session.catalogFail"));
          const pack = await r.json();
          const bytes = Uint8Array.from(atob(pack.data), (c) =>
            c.charCodeAt(0),
          );
          return JSON.parse(
            await new Response(
              new Blob([bytes])
                .stream()
                .pipeThrough(new DecompressionStream("gzip")),
            ).text(),
          );
        })
        .then((data) => {
          catalog = data;
          return data;
        })
        .catch((error) => {
          catalogPromise = null;
          throw error;
        });
    return catalogPromise;
  }
  async function identify(deck, automatic = false) {
    try {
      const data = await getCatalog();
      const result = C.matchPrecons(
        deck.originalEntries?.length ? deck.originalEntries : deck.cards,
        data.decks,
      );
      deck.precon = {
        exact: result.exact.map((c) => c.reference.fileName),
        candidates: result.candidates.map((c) => ({
          fileName: c.reference.fileName,
          score: c.score,
          differences: c.differences,
        })),
      };
      if (
        automatic &&
        result.exact.length === 1 &&
        !deck.failedEntries.length
      ) {
        await applyReference(deck, result.exact[0].reference);
      }
      renderPrecon();
    } catch (error) {
      deck.precon = { error: error.message };
    }
  }
  function renderPrecon() {
    const deck = active();
    if (!deck) return;
    const info = deck.precon;
    $("catalog-info").textContent = catalog
      ? t("session.catalog", { n: catalog.decks.length, date: catalog.updated })
      : "";
    const out = $("precon-result"),
      choices = $("precon-candidates");
    choices.replaceChildren();
    if (info?.candidates?.length && !catalog) {
      out.textContent = t("session.loading");
      getCatalog()
        .then(renderPrecon)
        .catch((error) => {
          out.textContent = error.message;
        });
      return;
    }
    if (!info) {
      out.textContent = "";
    } else if (info.error) {
      out.textContent = info.error;
    } else if (!info.candidates.length) {
      out.textContent = t("session.noMatch");
    } else {
      const exact =
        info.exact.length === 1
          ? catalog?.decks.find((d) => d.fileName === info.exact[0])
          : null;
      out.textContent = exact
        ? t("session.exact", { name: exact.name, code: exact.code })
        : info.exact.length > 1
          ? t("session.ambiguous")
          : t("session.partial", {
              name:
                catalog?.decks.find(
                  (d) => d.fileName === info.candidates[0].fileName,
                )?.name || "",
              percent: Math.round(info.candidates[0].score * 100),
            });
      const select = el("select");
      select.setAttribute("aria-label", t("session.chooseReference"));
      for (const candidate of info.candidates) {
        const ref = catalog?.decks.find(
          (d) => d.fileName === candidate.fileName,
        );
        if (ref)
          select.add(
            new Option(
              `${ref.name} (${ref.code}) · ${Math.round(candidate.score * 100)}%`,
              ref.fileName,
            ),
          );
      }
      const details = el("ul", null, "reference-differences");
      const link = el("a", t("session.reference"));
      link.target = "_blank";
      link.rel = "noopener";
      const refresh = () => {
        const candidate = info.candidates.find(
          (c) => c.fileName === select.value,
        );
        details.replaceChildren(
          ...(candidate?.differences || [])
            .slice(0, 20)
            .map((d) => el("li", t("session.haveWant", d))),
        );
        const ref = catalog.decks.find((d) => d.fileName === select.value);
        link.href = /^https:\/\//.test(ref?.source || "")
          ? ref.source
          : "https://mtgjson.com";
      };
      select.addEventListener("change", refresh);
      refresh();
      choices.append(
        select,
        button(t("session.applyReference"), () =>
          run(async () => {
            await applyReference(
              deck,
              catalog.decks.find((d) => d.fileName === select.value),
            );
            cards = deck.cards;
            renderGrid();
            changed();
          }),
        ),
        link,
        details,
      );
    }
    $("undo-versions").disabled = busy || !deck.undo;
    const report = $("version-report-content");
    report.replaceChildren();
    if (deck.report) {
      report.append(
        el("p", t("session.applied", { n: deck.report.changed })),
        el("p", t("session.pending", { n: deck.report.pending.length })),
      );
      const ul = el("ul");
      for (const item of deck.report.changes || [])
        ul.append(
          el("li", `${item.name}: ${item.from} → ${item.to} ×${item.qty}`),
        );
      for (const item of deck.report.pending)
        ul.append(el("li", `${item.name}: ${item.reason}`));
      report.append(ul);
    }
  }
  const printingLabel = (c) => {
    const p = c.prints[c.printIndex];
    return `${p.set.toUpperCase()} #${p.collector_number}`;
  };
  async function changedPrinting(card, index) {
    const draft = { ...card, printIndex: index };
    draft.faces = await buildFaces(draft);
    draft.status = computeStatus(draft);
    return draft;
  }
  async function applyReference(deck, reference) {
    if (!reference) return;
    const undo = S.snapshot(deck.cards);
    const result = [],
      report = { changed: 0, pending: [], changes: [] };
    for (const assignment of C.preconAssignments(deck.cards, reference)) {
      const c = { ...assignment.card, qty: assignment.qty };
      if (!assignment.set) {
        result.push(c);
        continue;
      }
      const index = c.prints.findIndex(
        (p) =>
          p.set === assignment.set &&
          String(p.collector_number) === String(assignment.cn) &&
          p.lang === c.lang,
      );
      const target = index;
      if (target < 0) {
        report.pending.push({
          name: c.name,
          reason: t("session.missingPrint", {
            set: assignment.set.toUpperCase(),
            cn: assignment.cn,
          }),
        });
        result.push(c);
        continue;
      }
      if (target === c.printIndex) {
        result.push(c);
        continue;
      }
      try {
        const updated = await changedPrinting(c, target);
        report.changed++;
        report.changes.push({
          name: c.name,
          qty: c.qty,
          from: printingLabel(c),
          to: printingLabel(updated),
        });
        result.push(updated);
      } catch {
        report.pending.push({ name: c.name, reason: t("session.imageFail") });
        result.push(c);
      }
    }
    deck.cards = result;
    if (deck.id === activeId) cards = result;
    deck.undo = undo;
    deck.undoSignature = C.cardEditSignature(result);
    deck.report = report;
    deck.reference = reference.fileName;
  }
  async function applySet() {
    const set = $("preferred-set").value;
    if (!set) return;
    return run(async () => {
      sync();
      for (const d of decks.filter((d) => d.selected)) {
        const undo = S.snapshot(d.cards);
        d.report = { changed: 0, pending: [], changes: [] };
        const next = [];
        for (const c of d.cards) {
          const index = C.preferredPrint(c, set);
          if (index < 0) {
            d.report.pending.push({ name: c.name, reason: t("session.noSet") });
            next.push(c);
          } else if (index === c.printIndex) next.push(c);
          else
            try {
              const updated = await changedPrinting(c, index);
              d.report.changed++;
              d.report.changes.push({
                name: c.name,
                qty: c.qty,
                from: printingLabel(c),
                to: printingLabel(updated),
              });
              next.push(updated);
            } catch {
              d.report.pending.push({
                name: c.name,
                reason: t("session.imageFail"),
              });
              next.push(c);
            }
        }
        d.cards = next;
        if (d.id === activeId) cards = next;
        d.undo = undo;
        d.undoSignature = C.cardEditSignature(next);
      }
      const d = active();
      if (d) cards = d.cards;
      renderGrid();
      changed();
      $("version-report").open = true;
    });
  }
  async function saveDeck(deck) {
    sync();
    const key = deck.libraryId || id();
    await S.put("decks", {
      id: key,
      title: deck.title,
      updated: Date.now(),
      deck: S.snapshot({ ...deck, libraryId: key, undo: undefined }),
    });
    deck.libraryId = key;
    changed();
    await renderLibrary();
    $("library-panel").open = true;
  }
  async function renderLibrary() {
    try {
      const rows = (await S.all("decks")).sort((a, b) => b.updated - a.updated);
      const wrap = $("saved-decks");
      wrap.replaceChildren();
      if (!rows.length)
        wrap.append(el("p", t("session.libraryEmpty"), "session-help"));
      for (const row of rows) {
        const item = el("div", null, "library-row");
        item.append(
          el(
            "span",
            `${row.title} · ${count(row.deck)} ${uiLang === "pt" ? "cartas" : "cards"}`,
          ),
          button(t("session.open"), () =>
            run(async () => {
              await checkpoint();
              sync();
              const deck = S.snapshot(row.deck);
              deck.id = id();
              deck.selected = true;
              deck.undo = null;
              decks.push(deck);
              activate(deck);
              changed();
            }),
          ),
          button(
            t("session.delete"),
            async () => {
              if (confirm(t("session.deleteConfirm"))) {
                await S.remove("decks", row.id);
                await renderLibrary();
              }
            },
            "danger-text",
          ),
        );
        wrap.append(item);
      }
      const histories = (await S.all("history")).sort(
        (a, b) => b.updated - a.updated,
      );
      const history = $("recent-sessions");
      history.replaceChildren();
      if (!histories.length)
        history.append(el("p", t("session.historyEmpty"), "session-help"));
      for (const row of histories) {
        const item = el("div", null, "library-row");
        item.append(
          el(
            "span",
            `${row.title.slice(0, 140)} · ${new Date(row.updated).toLocaleString()}`,
          ),
          button(t("session.replace"), () =>
            run(async () => {
              await checkpoint();
              restore(S.snapshot(row.value));
              changed();
            }),
          ),
        );
        history.append(item);
      }
    } catch (error) {
      $("saved-decks").textContent = t("session.storageFail");
      console.error(error);
    }
  }
  function restore(state) {
    if (state.version !== 1 || !Array.isArray(state.decks))
      throw Error("Unsupported saved session");
    activeId = null;
    decks = state.decks;
    applyOptions(state.settings);
    const draft = state.draft || {};
    $("new-deck-name").value = draft.name || "";
    $("deck-url").value = draft.url || "";
    $("deck-text").value = draft.text || "";
    if (draft.language) $("language").value = draft.language;
    activate(decks.find((d) => d.id === state.activeId) || decks[0]);
  }
  function exportBackup() {
    sync();
    const data = C.portableSession(decks, options());
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const a = el("a");
    a.href = url;
    a.download = "proxy-table-backup.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function showImport(data) {
    pendingImport = C.validatePortable(data);
    $("import-preview").replaceChildren(
      ...data.decks.map((d) =>
        el(
          "li",
          `${d.title} · ${d.cards.reduce((n, c) => n + c.qty, 0)} ${uiLang === "pt" ? "cartas" : "cards"}`,
        ),
      ),
    );
    $("import-message").textContent = t("session.readyImport", {
      decks: data.decks.length,
      cards: data.decks.reduce(
        (n, d) => n + d.cards.reduce((q, c) => q + c.qty, 0),
        0,
      ),
    });
    $("merge-import").disabled = !data.decks.length;
    $("replace-import").disabled = !data.decks.length;
  }
  function clearImport() {
    pendingImport = null;
    $("merge-import").disabled = true;
    $("replace-import").disabled = true;
    $("import-preview").replaceChildren();
    $("import-message").textContent = "";
  }
  async function previewLink(text) {
    clearImport();
    try {
      const url = new URL(text, location.href);
      const hash = new URLSearchParams(url.hash.slice(1));
      const encoded = hash.get("share");
      if (!encoded) throw Error("Missing share data");
      showImport(await S.decode(encoded));
    } catch (error) {
      $("import-message").textContent = t("session.importError", {
        msg: error.message,
      });
    }
  }
  async function share() {
    sync();
    const selected = decks.filter((d) => d.selected && d.cards.length);
    if (!selected.length) throw Error(t("session.noSelection"));
    $("session-share-dialog").showModal();
    $("share-link").value = "";
    $("share-message").textContent = "";
    $("copy-share").disabled = true;
    const encoded = await S.encode(C.portableSession(selected, options()));
    if (encoded.length > S.MAX_LINK) {
      $("share-message").textContent = t("session.tooLong");
      return;
    }
    const url = new URL(location.href);
    url.search = "";
    url.hash = "share=" + encoded;
    $("share-link").value = url.href;
    $("copy-share").disabled = false;
  }
  async function hydrate(portable) {
    const selected = new Map();
    const ids = [
      ...new Set(portable.cards.map((c) => c.print?.id).filter(Boolean)),
    ];
    for (let i = 0; i < ids.length; i += 75) {
      const response = await fetchRetry(`${SCRYFALL}/cards/collection`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifiers: ids.slice(i, i + 75).map((id) => ({ id })),
        }),
      });
      if (!response.ok) throw Error("Scryfall HTTP " + response.status);
      for (const p of (await response.json()).data || []) selected.set(p.id, p);
      await sleep(120);
    }
    const deck = {
      id: id(),
      title: portable.title,
      source: portable.source || "",
      selected: portable.selected !== false,
      cards: [],
      originalEntries: portable.originalEntries || [],
      failedEntries: portable.failedEntries || [],
      lang: portable.cards[0]?.lang || "en",
    };
    const loaded = [];
    {
      const groups = new Map();
      for (const c of portable.cards) {
        const print = selected.get(c.print?.id);
        if (!print) throw Error(t("session.networkPending"));
        const english = await toEnglishCard(print);
        const entry = {
          name: c.name,
          qty: c.qty,
          section: c.section || "mainboard",
          card: english,
          print: { id: c.print.id, set: c.print.set, cn: c.print.cn },
          exactPrint: print,
          manual: !!c.manual,
          helper: c.helper,
          custom: {
            overlayTexts: c.overlayTexts || null,
            forceEnglish: !!c.forceEnglish,
            useOriginalImage: !!c.useOriginalImage,
            usedMT: !!c.usedMT,
          },
        };
        const lang = c.lang || "en";
        if (!groups.has(lang)) groups.set(lang, []);
        groups.get(lang).push(entry);
      }
      for (const [lang, entries] of groups) {
        const failed = await loadEntries(entries, lang, false, loaded);
        if (failed.length) throw Error(t("session.networkPending"));
      }
      deck.cards = loaded;
      if (deck.cards.length !== portable.cards.length)
        throw Error(t("session.networkPending"));
      for (let i = 0; i < portable.cards.length; i++) {
        const expected = portable.cards[i];
        if (
          !deck.cards.some(
            (c) =>
              c.name === expected.name &&
              c.prints[c.printIndex].id === expected.print.id,
          )
        )
          throw Error(t("session.networkPending"));
      }
      return deck;
    }
  }
  async function importPending(replace = false) {
    if (!pendingImport) return;
    const data = C.validatePortable(pendingImport);
    return run(async () => {
      const imported = [];
      for (const d of data.decks) imported.push(await hydrate(d));
      await checkpoint();
      sync();
      if (replace) {
        activeId = null;
        decks = [];
        applyOptions(data.settings);
      }
      decks.push(...imported);
      activate(imported[0] || active());
      changed();
      $("session-import-dialog").close();
      history.replaceState(null, "", location.pathname + location.search);
      clearImport();
      hideStatus();
    });
  }
  function drawPageLegend(doc, page, g, number, total) {
    // ASCII labels avoid jsPDF standard fonts corrupting accented deck names.
    const ascii = (text) =>
      String(text)
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^\x20-\x7e]/g, "?");
    const rows = [];
    let previous;
    page.forEach((slot, i) => {
      if (slot.deckId === previous?.id) previous.end = i + 1;
      else {
        previous = {
          id: slot.deckId,
          n: slot.deckNumber,
          title: slot.deckTitle,
          start: i + 1,
          end: i + 1,
        };
        rows.push(previous);
      }
    });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6);
    doc.setTextColor(65);
    doc.text(`Proxy Table | ${number}/${total}`, g.marginX, 3.5);
    // Right-hand mini grid maps each physical position to its numbered deck.
    const cell = Math.min(2.1, (g.marginY - 3) / g.rows),
      mapW = g.cols * cell,
      mapX = g.w - g.marginX - mapW;
    const legendWidth = mapX - g.marginX - 3;
    const names = rows.map(
      (r) =>
        `${r.n} ${ascii(r.title).slice(0, 42)}: ${r.start}${r.end !== r.start ? "-" + r.end : ""}`,
    );
    const available = Math.max(1, Math.floor((g.marginY - 8) / 2.2));
    let lines = doc.splitTextToSize(names.join(" | "), legendWidth);
    if (lines.length > available)
      lines = doc.splitTextToSize(
        rows
          .map(
            (r) => `${r.n} ${ascii(r.title).slice(0, 12)}: ${r.start}-${r.end}`,
          )
          .join(" | "),
        legendWidth,
      );
    if (lines.length > available)
      lines = doc.splitTextToSize(
        rows.map((r) => `${r.n}: ${r.start}-${r.end}`).join(" | "),
        legendWidth,
      );
    lines
      .slice(0, available)
      .forEach((line, i) => doc.text(line, g.marginX, 6 + i * 2.2));
    doc.setFontSize(4.5);
    doc.setDrawColor(160);
    doc.setLineWidth(0.08);
    page.forEach((slot, i) => {
      const x = mapX + (i % g.cols) * cell,
        y = 2 + Math.floor(i / g.cols) * cell;
      doc.rect(x, y, cell, cell);
      doc.text(String(slot.deckNumber), x + cell / 2, y + 1.5, {
        align: "center",
      });
    });
  }
  async function boot() {
    busy = true;
    setBusy();
    try {
      const saved = await S.get("state", "current");
      if (saved?.value) {
        restore(saved.value);
        $("save-state").textContent = t("session.restored");
      }
      savedRevision = revision;
    } catch (error) {
      $("save-state").textContent = t("session.restoreFail");
      console.error(error);
    } finally {
      booting = false;
      busy = false;
      setBusy();
      render();
    }
    await renderLibrary();
    const params = new URLSearchParams(location.hash.slice(1));
    if (params.has("share")) {
      $("session-import-dialog").showModal();
      $("shared-link").value = location.href;
      await previewLink(location.href);
    }
  }
  $("share-session").addEventListener("click", () =>
    share().catch(reportError),
  );
  $("export-session").addEventListener("click", exportBackup);
  $("import-session").addEventListener("click", () => {
    clearImport();
    $("session-import-dialog").showModal();
  });
  $("preview-import").addEventListener("click", () =>
    previewLink($("shared-link").value.trim()),
  );
  $("import-file").addEventListener("change", async (event) => {
    clearImport();
    try {
      const file = event.target.files[0];
      if (!file) return;
      if (file.size > S.MAX_BYTES) throw Error("File too large");
      showImport(JSON.parse(await file.text()));
    } catch (error) {
      $("import-message").textContent = t("session.importError", {
        msg: error.message,
      });
    }
    event.target.value = "";
  });
  $("merge-import").addEventListener("click", () =>
    importPending(false).catch((error) => {
      $("import-message").textContent = t("session.importError", {
        msg: error.message,
      });
    }),
  );
  $("replace-import").addEventListener("click", () =>
    importPending(true).catch((error) => {
      $("import-message").textContent = t("session.importError", {
        msg: error.message,
      });
    }),
  );
  $("copy-share").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("share-link").value);
      $("share-message").textContent = t("session.copied");
    } catch {
      $("share-link").select();
    }
  });
  $("save-session").addEventListener("click", () =>
    checkpoint().catch(reportError),
  );
  $("reset-session").addEventListener("click", () =>
    run(async () => {
      if (!confirm(t("session.resetConfirm"))) return;
      await checkpoint();
      activeId = null;
      decks = [];
      cards = [];
      failedEntries = [];
      emptyDeck = false;
      deckTitle = "";
      $("deck-url").value = "";
      $("deck-text").value = "";
      $("new-deck-name").value = "";
      history.replaceState(null, "", location.pathname + location.search);
      render();
      changed();
      await flush();
    }).catch(reportError),
  );
  $("check-precon").addEventListener("click", () =>
    run(async () => {
      sync();
      if (active()) await identify(active());
      changed();
    }).catch(reportError),
  );
  $("undo-versions").addEventListener("click", () => {
    const deck = active();
    if (!deck?.undo || busy) return;
    cards = deck.undo;
    deck.cards = cards;
    deck.undo = null;
    deck.report = null;
    renderGrid();
    changed();
  });
  $("apply-set").addEventListener("click", () => applySet().catch(reportError));
  for (const key of [
    "print-paper",
    "print-size",
    "print-lands",
    "print-dfc",
    "print-tokens",
    "print-cutlines",
  ])
    $(key).addEventListener("change", () => {
      $("print-backs").checked = $("print-dfc").value === "duplex";
      changed();
    });
  for (const key of ["new-deck-name", "deck-url", "deck-text", "language"])
    $(key).addEventListener("input", () => {
      if (!booting) changed();
    });
  document.addEventListener("uilangchange", () => {
    render();
    renderLibrary();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flush();
  });
  window.addEventListener("pagehide", () => flush());
  const api = {
    loadDeck,
    changed,
    flush,
    updateStats,
    options,
    decks: () => {
      sync();
      return decks;
    },
    drawPageLegend,
    isSaved: () => savedRevision === revision,
    ready: null,
    run,
  };
  // Start after assignment of window.SessionUI so editor callbacks can see it.
  queueMicrotask(() => {
    api.ready = boot();
  });
  return api;
})();
