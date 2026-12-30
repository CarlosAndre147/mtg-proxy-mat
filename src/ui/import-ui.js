/* One field to add decks: links, a pasted list or a precon name. */
(function (root) {
  "use strict";
  const C =
    typeof module === "object" && module.exports
      ? require("../core/core.js")
      : root.ProxyCore;

  const SITE =
    /^(?:https?:\/\/)?(?:[\w-]+\.)*(archidekt\.com|cubecobra\.com|mtgtop8\.com|moxfield\.com)(?:[/?#]\S*)?$/i;
  const SHARE = /^(?:https?:\/\/\S*|\/?)#(?:[^\s]*&)?(?:share|d)=[\w-]+\S*$/i;
  const HEADER =
    /^(commander|commanders|companion|companions|deck|mainboard|maindeck|main|sideboard|side|sb|considering|maybeboard):?$/i;
  const QUANTITY = /^(SB:\s*)?\d+x?\s+\S/i;
  const isUrl = (word) => /^https?:\/\//i.test(word) || SITE.test(word);

  function detectImport(text) {
    const lines = String(text || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const found = {
      kind: "empty",
      links: [],
      moxfield: [],
      unsupported: [],
      entries: [],
      cards: 0,
      ignored: 0,
      text: "",
      name: "",
      share: "",
    };
    if (!lines.length) return found;
    const share = lines.find((line) => SHARE.test(line));
    if (share) return { ...found, kind: "share", share };
    const rest = [],
      kept = []; // with the blank lines, that tell the commander apart
    for (const line of String(text).split(/\r?\n/).map((one) => one.trim())) {
      if (!line) {
        if (kept.at(-1)) kept.push("");
        continue;
      }
      const words = line.split(/\s+/);
      if (!words.every(isUrl)) {
        rest.push(line);
        kept.push(line);
        continue;
      }
      for (const word of words) {
        const link = /^https?:\/\//i.test(word) ? word : "https://" + word;
        const site = word.match(SITE)?.[1]?.toLowerCase();
        const list = !site
          ? found.unsupported
          : site === "moxfield.com"
            ? found.moxfield
            : found.links;
        if (!list.includes(link)) list.push(link);
      }
    }
    if (!rest.length) return { ...found, kind: "links" };
    found.text = kept.join("\n").trim();
    found.entries = C.parseList(found.text);
    found.cards = found.entries.reduce((n, e) => n + e.qty, 0);
    if (
      lines.length === 1 &&
      !found.entries.length &&
      !QUANTITY.test(rest[0])
    )
      return { ...found, kind: "name", name: rest[0] };
    found.ignored = rest.filter(
      (line) =>
        !line.startsWith("//") && !HEADER.test(line) && !QUANTITY.test(line),
    ).length;
    return { ...found, kind: "list" };
  }

  // Opening a shared link takes its line out of the field and nothing else.
  function withoutLine(text, line) {
    const lines = String(text).split(/\r?\n/);
    const at = lines.findIndex((l) => l.trim() === line);
    if (at >= 0) lines.splice(at, 1);
    return lines.join("\n").trim() ? lines.join("\n") : "";
  }

  // "Use as a card from the list": lines without a quantity get one copy.
  function asCardLines(text) {
    return (
      String(text)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) =>
          HEADER.test(line) || QUANTITY.test(line) || isUrl(line)
            ? line
            : "1 " + line,
        )
        .join("\n") + "\n"
    );
  }

  if (typeof module === "object" && module.exports) {
    module.exports = { detectImport, asCardLines, withoutLine };
    return;
  }

  const $ = (id) => document.getElementById(id),
    field = $("import-field"),
    el = (tag, text, className) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text != null) node.textContent = text;
      return node;
    };
  // Moxfield links waiting for the exported list.
  let pendingMox = [],
    submitting = false,
    lost = false; // whether some of the last import failed for want of a connection
  // The source whose example is in the empty field.
  const sources = [...$("imp-from").children];
  let source = null;
  const PREFS_KEY = "proxy-mat-import-options";
  const PREFS = {
    language: ["language", "en"],
    version: ["preferred-version", "source"],
    lands: ["print-lands", "all"],
    tokens: ["include-tokens", "no"],
    sideboard: ["include-sideboard", "no"],
    maybeboard: ["include-maybeboard", "no"],
    translator: ["translator", "ai"],
  };

  function readPreferences() {
    try {
      return JSON.parse(localStorage.getItem(PREFS_KEY)) || {};
    } catch {
      return {};
    }
  }
  function applyPreferences() {
    const stored = readPreferences();
    for (const [key, [id]] of Object.entries(PREFS)) {
      const select = $(id);
      if ([...select.options].some((o) => o.value === stored[key]))
        select.value = stored[key];
    }
    // A card language chosen before stays, whatever the interface language.
    if (stored.language) cardLangPinned = true;
    updateOptionalControls();
    renderTags();
  }
  function rememberPreference(key, value) {
    try {
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({ ...readPreferences(), [key]: value }),
      );
    } catch {
      /* private mode */
    }
  }
  // What differs from the usual import stays in sight with the options closed.
  function renderTags() {
    const tags = [];
    const shown = (id) => !$(id).closest(".hidden");
    for (const [key, [id, usual]] of Object.entries(PREFS)) {
      const select = $(id);
      if (select.value === usual || !shown(id)) continue;
      const option = select.selectedOptions[0]?.textContent.trim() || "";
      tags.push(
        ["tokens", "sideboard", "maybeboard"].includes(key)
          ? t("imp.tag." + key)
          : key === "translator"
            ? option.replace(/\s*\[.*$/, "")
            : option,
      );
    }
    const name = $("new-deck-name").value.trim();
    if (name) tags.unshift(name);
    $("imp-tags").replaceChildren(
      ...tags.map((text) => el("span", text, "imp-tag")),
    );
  }

  // The name whose search Enter is waiting for.
  let awaited = null;
  // The precons picked, and the one a typed name can only mean.
  const precons = () => {
    const picked = root.PreconSearchUI?.selectedList() || [],
      typed =
        detectImport(field.value).kind === "name"
          ? root.PreconSearchUI?.only()
          : null;
    return typed && !picked.some((item) => item.fileName === typed.fileName)
      ? [...picked, typed]
      : picked;
  };
  // The imports the button would run right now.
  function plan(found = detectImport(field.value)) {
    const jobs = precons().map((item) => ({
      type: "precon",
      label: item.name,
      fileName: item.fileName,
      count: item.count,
    }));
    const hasList = found.kind === "list" && found.entries.length > 0;
    // One link and some cards make a single deck, as they always have.
    const combined = hasList && found.links.length === 1;
    if (found.kind === "links" || found.kind === "list")
      for (const link of found.links)
        jobs.push({
          type: "link",
          label: link.replace(/^https?:\/\/(www\.)?/i, ""),
          link,
          text: combined ? found.text : "",
        });
    if (hasList && !combined)
      jobs.push({
        type: "list",
        label: t("workbench.pastedList"),
        entries: found.entries,
        text: found.text,
      });
    return jobs;
  }
  // What has to answer for that. A list only asks for its cards, which are in two places.
  const needsFor = (found, jobs) =>
    jobs.some((job) => job.type !== "list") || (!jobs.length && /[#&]d=/.test(found.share)) ? "site" : "net";
  function readout(found) {
    const lines = [];
    const chosen = precons();
    if (chosen.length)
      lines.push(
        plural(
          "imp.cards",
          chosen.reduce((n, item) => n + item.count, 0),
          { n: chosen.reduce((n, item) => n + item.count, 0) },
        ),
      );
    if (found.kind === "share") lines.push(t("imp.shareLink"));
    const links = found.links.length;
    if (found.kind === "list") {
      if (links && found.cards)
        lines.push(
          t("imp.linksAndCards", {
            links: plural("imp.links", links, { n: links }),
            cards: plural("imp.cards", found.cards, { n: found.cards }),
          }),
        );
      else if (found.cards)
        lines.push(plural("imp.listCards", found.cards, { n: found.cards }));
    } else if (found.kind === "links" && links)
      lines.push(plural("imp.links", links, { n: links }));
    if (found.ignored)
      lines.push(plural("imp.ignored", found.ignored, { n: found.ignored }));
    if (found.unsupported.length)
      lines.push(
        t(links + found.moxfield.length + found.unsupported.length > 1 ? "imp.unsupported" : "imp.unsupportedOnly"),
      );
    return lines;
  }
  function renderMoxfield(found) {
    const links = [...new Set([...pendingMox, ...found.moxfield])];
    const asked = !field.value && source?.hasAttribute("data-moxfield");
    $("imp-moxfield").hidden = !links.length;
    $("imp-mox-links").replaceChildren(
      ...links.map((link) => {
        const a = el(
          "a",
          links.length > 1
            ? link.replace(/^https?:\/\/(www\.)?moxfield\.com\/decks\//i, "")
            : t("imp.moxOpen"),
          "imp-button",
        );
        a.href = link;
        a.target = "_blank";
        a.rel = "noopener";
        return a;
      }),
    );
    field.placeholder =
      source?.dataset.example ||
      t(links.length || asked ? "imp.moxPlaceholder" : "imp.placeholder");
  }
  function update() {
    const found = detectImport(field.value),
      jobs = plan(found),
      busy = submitting || document.body.classList.contains("session-busy");
    $("imp-read").replaceChildren(
      ...readout(found).map((line) => el("span", line)),
    );
    renderMoxfield(found);
    $("imp-from").hidden = $("imp-find").hidden =
      found.kind !== "empty" ||
      precons().length > 0 ||
      !$("imp-moxfield").hidden;
    for (const button of sources)
      button.setAttribute("aria-pressed", button === source);
    const unreadable = found.kind === "list" && found.ignored > 0;
    // The name just picked as a precon needs no second reading.
    const picked = (root.PreconSearchUI?.selectedList() || []).some((item) =>
      item.name.toLowerCase().includes(found.name.toLowerCase()),
    );
    $("imp-as-card").hidden = !(
      (found.kind === "name" && !picked) ||
      unreadable
    );
    $("imp-as-card").textContent =
      found.kind === "name"
        ? t("imp.asCard", { name: found.name })
        : t("imp.asCards");
    $("load-btn").textContent =
      found.kind === "share" && !jobs.length
        ? t("imp.openShare")
        : jobs.length > 1
          ? t("workspace.importMany", { n: jobs.length })
          : t("workspace.importAction");
    $("load-btn").dataset.needs = needsFor(found, jobs);
    // With nothing written yet it is lit, and takes the person to the field.
    $("load-btn").disabled =
      busy || (!jobs.length && !["share", "empty"].includes(found.kind));
    renderTags();
    return found;
  }
  // The preview of boards reads the same hidden inputs the loader reads.
  function preview(found) {
    const single = found.links.length === 1;
    $("deck-url").value = single ? found.links[0] : "";
    $("deck-text").value =
      found.kind === "list" && found.links.length < 2 ? found.text : "";
    refreshDeckBoards();
  }
  function changed() {
    Reconnect.forget($("load-btn"));
    field.rows = Math.min(10, Math.max(2, field.value.split("\n").length));
    const found = update();
    preview(found);
    root.PreconSearchUI?.search(found.kind === "name" ? found.name : "");
  }
  function setField(value) {
    field.value = value;
    changed();
    root.SessionUI?.changed();
  }
  // A Moxfield link leaves the field at once, ready for the exported list.
  function holdMoxfield(links) {
    pendingMox = [...new Set([...pendingMox, ...links])];
  }
  function moxfield(link) {
    holdMoxfield([link]);
    WorkspaceUI.openImport();
    update();
    field.focus();
  }

  // What each import asks of the table (askFor, session-ui.js).
  function askOf(job) {
    if (job.type === "precon") return { type: "precon", fileName: job.fileName };
    if (job.type === "link") return { type: "link", url: job.link, text: job.text.trim() };
    // The list exported from Moxfield keeps the address it came from.
    const url = pendingMox.length === 1 ? pendingMox[0] : "";
    return { type: "list", url, text: job.text.trim(), title: job.label };
  }
  async function submit() {
    if (submitting || document.body.classList.contains("session-busy") || Limits.holds($("load-btn"))) return;
    const found = detectImport(field.value),
      jobs = plan(found);
    if (!jobs.length) {
      if (found.kind === "share") {
        SessionUI.openImportLink(found.share);
        setField(withoutLine(field.value, found.share));
      } else if (found.kind === "empty") field.focus();
      return;
    }
    if (found.moxfield.length) holdMoxfield(found.moxfield);
    submitting = true;
    update();
    // The deck is seen arriving on the table, not behind the dialog.
    const over = $("import-dialog").open;
    WorkspaceUI.closeImport();
    const written = field.value,
      name = $("new-deck-name");
    // One name cannot serve several decks.
    if (jobs.length > 1) name.value = "";
    let failed = jobs;
    lost = false;
    try {
      const asked = jobs.map((job) => ({ ...job, ask: askOf(job) })),
        named = name.value,
        run =
          asked.length === 1
            ? SessionUI.bring(asked[0].ask, asked[0].label).then((came) => (came ? [] : jobs))
            : SessionUI.importBatch(asked);
      // What was asked is written down: the field does not hold it for another visit.
      field.value = name.value = "";
      SessionUI.changed();
      failed = await run;
      if (failed.length) name.value = named;
    } finally {
      submitting = false;
      const typed = field.value; // meanwhile
      field.value = failed.length ? written : typed;
      // Whatever failed stays in the field or selected, ready to try again.
      root.PreconSearchUI?.keep(
        failed.filter((j) => j.type === "precon").map((j) => j.fileName),
      );
      // With a shared link in the field nothing else of it was imported.
      if (failed.length < jobs.length && found.kind !== "share") {
        if (jobs.some((j) => j.type === "list" && !failed.includes(j)))
          pendingMox = [];
        const left = [
          ...(failed.length ? [] : [typed]),
          ...failed.filter((j) => j.type === "link").map((j) => j.link),
          ...found.unsupported,
        ];
        const list = failed.find((j) => j.type === "list" || j.text);
        if (list?.text) left.push(list.text);
        // A precon name typed after picking is only a search.
        field.value = left.filter(Boolean).join("\n");
      }
      $("deck-url").value = "";
      $("deck-text").value = "";
      changed();
      SessionUI.changed();
      // What did not come waits in the dialog, with the reason.
      if (over && failed.length) {
        WorkspaceUI.openImport();
        const reason = $("status-text");
        $("imp-error").textContent = reason.classList.contains("error")
          ? reason.textContent
          : "";
        $("imp-error").hidden = !$("imp-error").textContent;
      }
      // For want of a connection, the same button is pressed when it is back.
      if (failed.length && lost) Reconnect.waits($("load-btn"));
    }
  }
  // One that went on after its page was gone may still be written in the field.
  document.addEventListener("deckimport", ({ detail }) => {
    if (submitting || !detail.ask) return;
    const jobs = plan();
    if (jobs.length === 1 && JSON.stringify(askOf(jobs[0])) === JSON.stringify(detail.ask)) setField("");
  });
  document.addEventListener("deckimportfail", ({ detail }) => (lost ||= Reconnect.isLost(detail.error)));

  field.addEventListener("input", (event) => {
    $("imp-error").hidden = true;
    const found = detectImport(field.value);
    if (
      /^insertFrom/.test(event.inputType || "") &&
      found.kind === "links" &&
      found.moxfield.length &&
      !found.links.length &&
      !found.unsupported.length
    ) {
      holdMoxfield(found.moxfield);
      field.value = "";
    }
    changed();
  });
  field.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      submit();
      return;
    }
    const found = detectImport(field.value),
      oneLine = !field.value.includes("\n");
    if (
      (oneLine && ["links", "share"].includes(found.kind)) ||
      (found.kind === "empty" && precons().length)
    ) {
      event.preventDefault();
      submit();
    } else if (found.kind === "name") {
      event.preventDefault();
      // Enter before the search answers waits for it.
      awaited = root.PreconSearchUI?.pending() ? field.value : null;
      if (root.PreconSearchUI?.only()) submit();
    }
  });
  for (const button of sources)
    button.addEventListener("click", () => {
      source = button === source ? null : button;
      update();
      field.focus();
    });
  $("imp-as-card").addEventListener("click", () => {
    setField(asCardLines(field.value));
    field.focus();
  });
  $("new-deck-name").addEventListener("input", renderTags);
  for (const [key, [id]] of Object.entries(PREFS))
    $(id).addEventListener("change", () => {
      rememberPreference(key, $(id).value);
      renderTags();
    });
  document.addEventListener("uilangchange", () => {
    update();
  });
  document.addEventListener("preconselection", () => {
    Reconnect.forget($("load-btn"));
    update();
  });
  document.addEventListener("preconresults", () => {
    update();
    if (root.PreconSearchUI?.pending()) return;
    const go = awaited === field.value && root.PreconSearchUI?.only();
    awaited = null;
    if (go) submit();
  });
  root.ImportUI = {
    detectImport,
    submit,
    update,
    moxfield,
    setField,
    applyPreferences,
    refresh: changed,
    value: () => field.value,
  };
  applyPreferences();
  update();
})(globalThis);
