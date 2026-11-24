// Run with playwright-cli run-code on a local server. Uses a fresh context;
// never deletes or changes the user's browser storage.
async (page) => {
  const origin = new URL(page.url()).origin;
  const context = await page.context().browser().newContext();
  const isolated = await context.newPage();
  try {
    const legacy = await context.newPage();
    await legacy.goto(origin + "/core.js");
    await legacy.evaluate(async () => {
      const opened = indexedDB.open("proxy-table", 1);
      opened.onupgradeneeded = () => {
        for (const name of ["state", "decks", "history"])
          opened.result.createObjectStore(name, { keyPath: "id" });
      };
      const db = await new Promise((resolve, reject) => {
        opened.onsuccess = () => resolve(opened.result);
        opened.onerror = () => reject(opened.error);
      });
      const tx = db.transaction(["state", "decks", "history"], "readwrite");
      tx.objectStore("state").put({
        id: "current",
        value: {
          version: 1,
          activeId: "protected",
          decks: [
            {
              id: "protected",
              title: "Protected session",
              cards: [],
              deferredEntries: [],
              failedEntries: [],
            },
          ],
          draft: { text: "Protected draft" },
        },
      });
      tx.objectStore("decks").put({
        id: "legacy-deck",
        title: "Legacy deck",
        updated: 10,
        deck: {
          title: "Legacy deck",
          cards: [
            {
              name: "Spell",
              qty: 2,
              section: "mainboard",
              faces: ["retained-image"],
            },
            { name: "Token", qty: 3, section: "tokens" },
          ],
          deferredEntries: [{ name: "Swamp", qty: 98, section: "mainboard" }],
        },
        settings: { lands: "none" },
      });
      tx.objectStore("history").put({
        id: "legacy-history",
        title: "Legacy history",
        updated: 5,
        value: { version: 1, decks: [], draft: { text: "retained draft" } },
      });
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onabort = tx.onerror = () => reject(tx.error);
      });
      // Emulate the deployed v1 app: no versionchange handler and an open DB.
      window.legacyConnection = db;
    });
    await context.addInitScript(() => {
      const open = indexedDB.open.bind(indexedDB);
      indexedDB.open = (...args) => {
        const req = open(...args);
        req.addEventListener("blocked", () => {
          window.blockedStorageUpgrade = true;
        });
        return req;
      };
    });
    await isolated.goto(origin + "/");
    await isolated.waitForFunction(() => window.blockedStorageUpgrade);
    const blocked = await isolated.evaluate(async () => {
      SessionUI.changed();
      await SessionUI.flush();
      return {
        busy: document.body.classList.contains("session-busy"),
        controlsLocked: document.querySelector("#controls").inert,
      };
    });
    if (!blocked.busy || !blocked.controlsLocked)
      throw Error("Blocked upgrade exposed an editable empty session");
    const blockedMessages = await isolated.evaluate(() => {
      setUiLang("en", { persist: false });
      const en = document.querySelector("#save-state").textContent;
      setUiLang("pt", { persist: false });
      return { en, pt: document.querySelector("#save-state").textContent };
    });
    if (
      blockedMessages.en !==
        "Close other Proxy Table tabs to finish restoring this session." ||
      blockedMessages.pt !==
        "Feche as outras abas do Proxy Table para concluir a restauração desta sessão."
    )
      throw Error(
        "Blocked upgrade did not show localized recovery instructions",
      );
    const protectedTitle = await legacy.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const req = legacyConnection
            .transaction("state")
            .objectStore("state")
            .get("current");
          req.onsuccess = () => resolve(req.result.value.decks[0].title);
          req.onerror = () => reject(req.error);
        }),
    );
    if (protectedTitle !== "Protected session")
      throw Error("Blocked boot overwrote current state");
    await legacy.close();
    await isolated.evaluate(() => SessionUI.ready);
    const restored = await isolated.evaluate(async () => {
      const saved = await ProxyStorage.get("state", "current");
      const result = {
        title: SessionUI.decks()[0]?.title,
        draft: document.querySelector("#deck-text").value,
        persistedTitle: saved?.value.decks[0]?.title,
        status: document.querySelector("#save-state").textContent,
      };
      await ProxyStorage.put("state", {
        id: "current",
        value: { version: 1, decks: [] },
      });
      return result;
    });
    if (
      restored.title !== "Protected session" ||
      restored.persistedTitle !== "Protected session" ||
      restored.draft !== "Protected draft"
    )
      throw Error("Pending upgrade did not restore protected work");
    if (Object.values(blockedMessages).includes(restored.status))
      throw Error("Blocked instruction was not cleared");
    await isolated.goto(origin + "/core.js");
    await isolated.addScriptTag({ url: origin + "/core.js" });
    await isolated.addScriptTag({ url: origin + "/persistence.js" });
    const migration = await isolated.evaluate(async () => {
      const S = ProxyStorage;
      const decks = await S.list("decks"),
        history = await S.list("history");
      if (
        JSON.stringify(decks) !==
        JSON.stringify([
          {
            id: "legacy-deck",
            title: "Legacy deck",
            updated: 10,
            counts: {
              deckCards: 100,
              individualCards: 0,
              tokens: 3,
              total: 103,
            },
            count: 100,
          },
        ])
      )
        throw Error("Legacy deck metadata/count was not migrated correctly");
      if ("value" in history[0] || "deck" in decks[0])
        throw Error("List retained payload");
      const legacy = await S.get("decks", "legacy-deck");
      if (legacy.deck.cards[0].faces[0] !== "retained-image")
        throw Error("Legacy payload changed");
      if (
        (await S.get("history", "legacy-history")).value.draft.text !==
        "retained draft"
      )
        throw Error("Legacy history changed");
      await S.put("decks", {
        id: "new-deck",
        title: "New deck",
        updated: 20,
        deck: {
          title: "New deck",
          cards: [],
          deferredEntries: [],
          failedEntries: [],
        },
      });
      if ((await S.list("decks")).length !== 2)
        throw Error("New metadata missing");
      let rejected = false;
      try {
        await S.put("decks", {
          id: "invalid-deck",
          title: "Uncloneable",
          updated: 30,
          deck: { cards: [], callback: () => {} },
        });
      } catch {
        rejected = true;
      }
      if (
        !rejected ||
        (await S.list("decks")).some((row) => row.id === "invalid-deck")
      )
        throw Error("Failed payload write left metadata behind");
      await S.remove("decks", "legacy-deck");
      if ((await S.list("decks")).some((row) => row.id === "legacy-deck"))
        throw Error("Deleted deck left stale metadata");
      if (await S.get("decks", "legacy-deck"))
        throw Error("Deck payload was not removed");
      return {
        legacyCount: decks[0].count,
        payloadPreserved: true,
        writesAndDeletesIndexed: true,
      };
    });
    await context.addInitScript(() => {
      let storage;
      window.storagePayloadReads = [];
      Object.defineProperty(window, "ProxyStorage", {
        get: () => storage,
        set: (value) => {
          storage = value;
          const get = value.get,
            all = value.all;
          value.get = (store, id) => {
            if (store === "decks" || store === "history")
              window.storagePayloadReads.push([store, id]);
            return get(store, id);
          };
          value.all = (store) => {
            if (store === "decks" || store === "history")
              throw Error("Library loaded all payloads");
            return all(store);
          };
        },
      });
    });
    await isolated.goto(origin + "/");
    await isolated.evaluate(() => SessionUI.ready);
    await isolated.evaluate(async () => {
      let release;
      const action = SessionUI.run(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      );
      const pending = SessionUI.flush();
      release();
      await action;
      await Promise.race([
        pending,
        new Promise((_, reject) =>
          setTimeout(
            () => reject(Error("Clean busy flush never resumed")),
            2000,
          ),
        ),
      ]);
    });
    const listed = await isolated.evaluate(() => ({
      reads: storagePayloadReads.slice(),
      decks: document.querySelector("#saved-decks").textContent,
      history: document.querySelector("#recent-sessions").textContent,
    }));
    if (listed.reads.length)
      throw Error("Rendering library eagerly read a payload");
    if (
      !listed.decks.includes("New deck") ||
      !listed.history.includes("Legacy history")
    )
      throw Error("Metadata library did not render");
    await isolated.evaluate(() => WorkspaceUI.openLibrary());
    await isolated.locator("#saved-decks .library-row button").first().click();
    await isolated.waitForFunction(
      () =>
        SessionUI.decks().length === 1 &&
        !document.body.classList.contains("session-busy"),
    );
    await isolated.evaluate(() => SessionUI.flush());
    const opened = await isolated.evaluate(() => ({
      reads: storagePayloadReads.slice(),
      title: SessionUI.decks()[0].title,
    }));
    if (
      opened.title !== "New deck" ||
      opened.reads.length !== 1 ||
      opened.reads[0][1] !== "new-deck"
    )
      throw Error("Open did not fetch just its selected deck");
    const emptyContext = await page.context().browser().newContext();
    try {
      const emptyLegacy = await emptyContext.newPage();
      await emptyLegacy.goto(origin + "/core.js");
      await emptyLegacy.evaluate(async () => {
        const req = indexedDB.open("proxy-table", 1);
        req.onupgradeneeded = () => {
          for (const name of ["state", "decks", "history"])
            req.result.createObjectStore(name, { keyPath: "id" });
        };
        window.legacyConnection = await new Promise((resolve, reject) => {
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      });
      const emptyApp = await emptyContext.newPage();
      await emptyApp.goto(origin + "/");
      await emptyApp.waitForFunction(
        () =>
          document.querySelector("#save-state")?.textContent ===
          t("session.storageBlocked"),
      );
      await emptyLegacy.close();
      await emptyApp.evaluate(() => SessionUI.ready);
      if ((await emptyApp.locator("#save-state").textContent()) !== "")
        throw Error(
          "Blocked instruction remained after upgrading an empty legacy database",
        );
    } finally {
      await emptyContext.close();
    }
    return {
      blockedUpgradePreservedSession: true,
      blockedMessages,
      emptyUpgradeClearedStatus: true,
      migration,
      metadataOnlyRender: true,
      onDemandOpen: opened,
    };
  } finally {
    await context.close();
  }
};
