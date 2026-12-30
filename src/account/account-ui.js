/* Signing in with Google and keeping the library in step with the account.
   Without it everything works as before, saved in this browser. */
window.AccountUI = (() => {
  "use strict";
  const S = ProxyStorage;
  const QUIET = 120000,
    BLIPS = 3; // failures in a row before a word is said: a server that restarts takes seconds
  let account = null,
    offered = false,
    isAway = false, // signed in the last time, and the server has not answered yet
    asked = false,
    state = "",
    timer = null,
    running = null,
    again = false,
    last = 0,
    misses = 0,
    split = []; // decks that became two in this pass

  async function request(path, options = {}) {
    const response = await fetch("/api/account" + path, {
      signal: AbortSignal.timeout(30000),
      ...options,
    });
    if (response.ok) return response;
    const error = Error("HTTP " + response.status);
    error.status = response.status;
    throw error;
  }
  const deckPath = (id) => "/decks/" + encodeURIComponent(id);
  const library = AccountSync.createAccountSync({
    storage: S,
    newId: () => crypto.randomUUID(),
    onMoved: (move) => SessionUI.deckMoved(move),
    onSplit: (deck) => split.push(deck),
    onRemoved: (id) => SessionUI.deckRemoved(id),
    api: {
      changes: async (since) =>
        (await request("/decks?since=" + since)).json(),
      async read(id) {
        const response = await request(deckPath(id));
        return {
          rev: Number(response.headers.get("X-Rev")),
          record: await response.json(),
        };
      },
      async write(id, base, record) {
        const packed = await new Response(
          new Blob([JSON.stringify(record)])
            .stream()
            .pipeThrough(new CompressionStream("gzip")),
        ).arrayBuffer();
        return (
          await request(deckPath(id) + "?base=" + base, {
            method: "PUT",
            headers: { "Content-Type": "application/gzip" },
            body: packed,
          })
        ).json();
      },
      remove: async (id, base) =>
        (
          await request(deckPath(id) + "?base=" + base, { method: "DELETE" })
        ).json(),
    },
  });

  // What the other pages know of the account without asking the server.
  const KNOWN = "proxy-mat-account";
  function known() {
    try {
      return localStorage.getItem(KNOWN);
    } catch {
      return null;
    }
  }
  let refusedName = ""; // the deck the account did not take
  function show(next = state) {
    state = next;
    if (isAway) return tellState(known(), t("account.menu"));
    for (const node of document.querySelectorAll('[data-account="enter"]'))
      node.hidden = !offered || !!account;
    $("account-open").hidden = !account;
    $("account-open").disabled = false;
    $("help-account").hidden = !offered;
    const storage = $("help-storage");
    storage.dataset.i18n = account ? "account.storage" : "footer.storage";
    storage.textContent = account ? t("account.storage") : t("footer.storage");
    const label = account?.name || t("account.menu"),
      initial = [...label][0].toUpperCase();
    try {
      if (!account) localStorage.removeItem(KNOWN);
      else localStorage.setItem(KNOWN, initial);
    } catch {}
    if (!account) return;
    // The page of numbers, which only the owner's account opens.
    $("account-stats").hidden = !account.owner;
    if (account.owner) $("account-stats").href = "/stats";
    tellState(initial, label);
  }
  function tellState(initial, label) {
    const isAsking = VersionsUI.waiting > 0 && !["full", "refused"].includes(state);
    $("account-open").hidden = false;
    $("account-open").disabled = false;
    $("account-initial").textContent = initial;
    $("account-open").setAttribute("aria-label", label);
    $("account-open").title = label;
    $("account-open").dataset.state = isAsking ? "versions" : state;
    $("account-name").textContent = label;
    // While it saves by itself there is nothing to say.
    const texts = {
      offline: t("account.offline"),
      full: t("account.full"),
      refused: refusedName
        ? t("account.refusedName", { name: refusedName })
        : t("account.refused"),
    };
    $("account-state").hidden = !texts[state];
    $("account-state").textContent = texts[state] || "";
    $("account-again").hidden = !["offline", "full", "refused"].includes(state);
    $("account-library").hidden = !["full", "refused"].includes(state);
  }
  function signedOut(text) {
    account = null;
    isAway = false;
    wait(null);
    $("account-menu").hidePopover();
    show("");
    if (text) setStatus(text, null, true);
  }

  // One tab at a time, so two of them never send the same deck.
  const alone = (work) =>
    navigator.locks ? navigator.locks.request("proxy-account", work) : work();
  async function pass() {
    const id = account.id;
    // Said until it is solved, and not taken away at each try.
    if (state !== "offline") show("saving");
    $("account-again").disabled = true;
    try {
      await SessionUI.flushLibrary();
      const result = await alone(() => library.sync(id));
      last = Date.now();
      misses = 0;
      if (account?.id !== id) return;
      refusedName = result.refusedName || "";
      show(result.problem || "saved");
      // Also when nothing arrived: another tab may have received it.
      await follow();
      tellSplit();
    } catch (error) {
      last = Date.now();
      if (error.status === 401) return signedOut(t("account.ended"));
      console.error("Account:", error);
      if (misses++ >= BLIPS || Limits.isOut("site")) show("offline");
      later(Reconnect.rest(misses - 1));
    } finally {
      $("account-again").disabled = false;
    }
  }
  // A deck changed here and on another device is now two, and the one from here has
  // another name.
  function tellSplit() {
    const [deck, ...more] = split.splice(0);
    if (!deck) return;
    const text = more.length ? t("account.splitMany", { n: more.length + 1 }) : t("account.split", deck);
    // Stays until it is read, whatever ends in the meantime.
    setStatus(text, null, true);
    told = text;
    tellWith($("status-text"), text, [
      ["account.compare", () => VersionsUI.open().catch(console.error)],
      ["dlg.close", hideStatus],
    ]);
  }
  // Opened from here or from the menu, the message has done its part.
  let told = "";
  function untell() {
    if (told && $("status-text").textContent.startsWith(told)) hideStatus();
    told = "";
  }
  function wait(ms) {
    clearTimeout(timer);
    timer = ms == null ? null : setTimeout(resume, ms);
  }
  function sync() {
    wait(null);
    if (!account) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await pass();
      } while (again && account);
    })().finally(() => (running = null));
    return running;
  }
  function later(ms = 1500) {
    if (account) wait(ms);
  }
  let following;
  async function follow() {
    clearTimeout(following);
    await VersionsUI.refresh();
    if (!(await SessionUI.followLibrary())) following = setTimeout(follow, 1500);
  }

  // A link to the decks as they are in the account, or null when one of them is
  // not there exactly as it is on screen.
  async function link(decks, settings) {
    if (!account || Limits.isOut("site")) return null;
    try {
      await sync();
      const ids = decks.map((d) => d.libraryId);
      const held = await library.holds(
        account.id,
        decks.map((d) => ({ id: d.libraryId, sig: d.librarySig })),
      );
      if (!held) return null;
      const response = await request("/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decks: ids, settings }),
        signal: AbortSignal.timeout(6000),
      });
      return (await response.json()).id;
    } catch (error) {
      console.error("Account link:", error);
      return null;
    }
  }

  async function start() {
    asked = true;
    const arrival = location.hash;
    // In the published bundle the session starts right after this script.
    await null;
    await SessionUI.ready;
    let answer;
    try {
      answer = await (await request("")).json();
    } catch {
      // Without an answer the menu has nothing to show; asked again in a while.
      if (!account && known()) {
        isAway = true;
        show("offline");
      } else if (!account) $("account-open").hidden = true;
      asked = false;
      wait(Reconnect.rest(misses++));
      return;
    }
    if (["#signed-in", "#sign-in-failed"].includes(arrival))
      history.replaceState(null, "", location.pathname + location.search);
    misses = 0;
    offered = !!answer.login;
    account = answer.account || null;
    isAway = false;
    // Nobody was signed in here before this. The address says it too, but not always.
    const isNew = arrival === "#signed-in" || !known(),
      isEnded = offered && !account && !!known();
    show(account ? "saving" : "");
    // While the page was closed, or without a connection.
    if (isEnded && !arrival.startsWith("#sign")) setStatus(t("account.ended"), null, true);
    if (arrival === "#sign-in-failed") setStatus(t("account.failed"), null, true);
    if (!account) return;
    if (isNew)
      await alone(() => library.arrive(account.id));
    await sync();
    // First time on this device: the decks are one click away.
    if (arrival === "#signed-in" && !SessionUI.decks().length) {
      const rows = await S.list("decks");
      if (rows.length) $("library-panel").showPopover();
    }
  }

  for (const node of document.querySelectorAll("[data-sign-in]"))
    node.addEventListener("click", async () => {
      await SessionUI.flushLibrary();
      await SessionUI.flush().catch(() => {});
      location.href =
        "/api/account/sign-in?return=" + encodeURIComponent(location.pathname);
    });
  $("account-again").addEventListener("click", sync);
  $("account-leave").addEventListener("click", async () => {
    try {
      await sync();
      await request("/sign-out", { method: "POST" });
      signedOut(t("account.left"));
    } catch {
      if (!account) return;
      show("offline");
      // The menu is already closed: said on the page.
      setStatus(t("account.leaveFailed"), null, true, () =>
        $("account-leave").click(),
      );
    }
  });
  $("account-delete").addEventListener("click", () => {
    $("account-delete-error").hidden = true;
    $("account-delete-dialog").showModal();
  });
  $("account-delete-confirm").addEventListener("click", async () => {
    const id = account?.id,
      problem = $("account-delete-error");
    problem.hidden = true;
    $("account-delete-confirm").disabled = true;
    wait(null);
    await running;
    try {
      await request("", { method: "DELETE" });
      await library.forgetAccount(id);
      signedOut(t("account.deleted"));
      $("account-delete-dialog").close();
    } catch {
      show("offline");
      problem.textContent = t("account.deleteFailed");
      problem.hidden = false;
    } finally {
      $("account-delete-confirm").disabled = false;
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      // A pending save goes now: the tab may not come back.
      if (timer != null) resume();
    } else if (Date.now() - last > 10000) resume();
  });
  function resume() {
    wait(null);
    return asked ? sync() : start();
  }
  window.addEventListener("online", resume);
  document.addEventListener("connectionchange", () => {
    if (!Limits.isOut("site")) resume();
    else if (account) show("offline");
  });
  VersionsUI.whenChanged((isOpen) => {
    if (isOpen) untell();
    if (account || isAway) show();
  });
  VersionsUI.refresh().catch((error) => console.error("Versions:", error));
  setInterval(() => {
    if (!document.hidden && Date.now() - last >= QUIET) resume();
  }, QUIET / 4);
  document.addEventListener("uilangchange", () => (offered || isAway) && show());
  start();
  // Only a deck deleted by somebody signed in leaves the account too.
  const dropped = (id, isGone) =>
    library.dropped(id, isGone && !!known()).catch((error) => console.error("Account:", error));
  return { changed: () => later(), follow, dropped, link };
})();
