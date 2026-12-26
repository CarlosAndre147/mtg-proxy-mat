// The main screen with stand-ins for the PDF job and the scan comparison:
// grid, open card, undo, notices and progress, on a desktop and on a phone.
async (page) => {
  const base = new URL(page.url()).origin,
    results = [];
  for (const [width, height, columns] of [
    [1440, 900, 6],
    [390, 844, 3],
  ]) {
    const context = await page
        .context()
        .browser()
        .newContext({
          viewport: { width, height },
          isMobile: width < 700,
          hasTouch: width < 700,
        }),
      p = await context.newPage(),
      errors = [];
    p.on("pageerror", (error) => errors.push(String(error)));
    const check = (ok, message) => {
      if (!ok) throw Error(`${width}: ${message}`);
    };
    try {
      await p.route("**/*", (route) =>
        route.request().url().startsWith(base)
          ? route.continue()
          : route.abort(),
      );
      await p.goto(base);
      await p.evaluate(() => SessionUI.ready);
      await p.evaluate(() => {
        setUiLang("pt", { persist: false });
        const image =
          "data:image/svg+xml;base64," +
          btoa(
            '<svg xmlns="http://www.w3.org/2000/svg" width="63" height="88"><rect width="63" height="88" fill="#668"/></svg>',
          );
        const entry = (name, i) => {
          const print = (cn) => ({
            id: `${name}-${cn}`,
            name,
            oracle_id: name,
            lang: "en",
            layout: "normal",
            type_line: "Creature",
            set: "tst",
            set_name: "Test set",
            collector_number: String(cn),
            released_at: "2020-01-01",
            frame: "2015",
            border_color: "black",
            finishes: ["nonfoil"],
            image_status: "highres_scan",
            image_uris: { large: image, normal: image },
          });
          const prints = [print(i), print(i + 100)];
          return {
            name,
            qty: 1,
            lang: "en",
            section: "mainboard",
            english: prints[0],
            prints,
            printIndex: 0,
            faces: [image],
            nativeFaces: true,
            status: "localized",
          };
        };
        const entries = Array.from({ length: 24 }, (_, i) =>
          entry("Card " + (i + 1), i + 1),
        );
        entries[3].scanSwap = { from: "Card 4-104", to: "Card 4-4" };
        entries[4].scanSoft = true;
        SessionUI.decks().push({
          id: "main-test",
          title: "Teste",
          selected: true,
          cards: entries,
          printOptions: {
            lands: "all",
            tokens: false,
            sideboard: false,
            maybeboard: false,
          },
        });
        SessionUI.switchDeck("main-test");
        window.calls = [];
        window.PdfJob = {
          running: false,
          start(options) {
            this.running = true;
            calls.push(options);
          },
          cancel() {
            this.running = false;
            say("pdfcancel");
          },
        };
        window.ScanQuality = {
          revert: async (card) => {
            card.printIndex = 1;
            delete card.scanSwap;
          },
        };
        window.say = (name, detail) =>
          document.dispatchEvent(new CustomEvent(name, { detail }));
      });

      // The grid: columns, first card near the top, no sideways scroll.
      const grid = await p.evaluate(() => ({
        columns: getComputedStyle(
          document.querySelector("#card-grid .card-grid"),
        ).gridTemplateColumns.split(" ").length,
        top: document.querySelector(".card-tile").getBoundingClientRect().top,
        wide: document.documentElement.scrollWidth,
        quantities: [...document.querySelectorAll(".tile-qty")].filter(
          (e) => !e.hidden,
        ).length,
      }));
      check(grid.columns === columns, `${grid.columns} columns`);
      check(grid.top < 180, `first card at ${grid.top}`);
      check(grid.wide === width, "the page scrolls sideways");
      check(grid.quantities === 0, "a single copy shows its quantity");

      // Quantity from the grid with the keyboard; a finger opens the card.
      if (width < 700) {
        await p.locator(".tile-open").first().tap();
        await p.locator("#card-more").tap();
        await p.locator("#card-close").tap();
      } else {
        await p.locator(".tile-open").first().focus();
        await p.locator(".tile-stepper button").last().focus();
        await p.keyboard.press("Enter");
      }
      check(
        (await p.locator(".tile-qty").first().textContent()) === "2",
        "the tile did not follow its quantity",
      );

      // The open card: arrows, PDF inclusion, focus back on the last card.
      await p.locator(".tile-open").nth(1).click();
      await p.keyboard.press("ArrowRight");
      const title = () => p.locator("#card-title").textContent();
      check((await title()) === "Card 3", "the arrow did not walk the grid");
      await p.locator("#card-print").click();
      check(
        await p.evaluate(() => SessionUI.activeDeck().cards[2].printExcluded),
        "the card stayed in the PDF",
      );
      await p.keyboard.press("ArrowRight");
      check(
        (await p.locator("#card-swap-undo").textContent()).includes("TST 104"),
        "the swap does not name the edition it replaced",
      );
      await p.locator("#card-swap-undo").click();
      await p.locator("#card-swap").waitFor({ state: "hidden" });
      await p.keyboard.press("ArrowRight");
      check(
        await p.locator("#card-scan").isVisible(),
        "a soft scan offers no choice of image",
      );
      await p.keyboard.press("Escape");
      await p.waitForFunction(() =>
        document.activeElement
          ?.getAttribute("aria-label")
          ?.startsWith("Card 5"),
      );
      check(
        (await p.locator(".is-print-excluded").count()) === 1,
        "the tile does not show it is out of the PDF",
      );

      // Removing, and Undo putting the card back in its place.
      await p.locator(".tile-open").nth(1).click();
      await p.locator("#card-remove").click();
      await p.waitForFunction(() => cards.length === 23);
      const covered = await p.evaluate(() => {
        const a = document.querySelector(".imp-toast").getBoundingClientRect();
        return ["generate-btn", "bar-download"].some((id) => {
          const b = document.getElementById(id).getBoundingClientRect();
          return (
            b.width &&
            a.left < b.right &&
            b.left < a.right &&
            a.top < b.bottom &&
            b.top < a.bottom
          );
        });
      });
      check(!covered, "the notice covers the PDF button");
      await p.locator(".imp-toast-action").click();
      await p.waitForFunction(() => cards[1]?.name === "Card 2");

      // The PDF: one start, progress with cancel, and the page still usable.
      const start = p.locator(width < 700 ? "#bar-download" : "#generate-btn"),
        cancel = p.locator(width < 700 ? "#bar-cancel" : "#cancel-pdf");
      await start.click();
      await p.evaluate(() =>
        say("pdfprogress", { sheet: 2, total: 3, phase: "sheets" }),
      );
      check(!(await start.isVisible()), "the button did not become progress");
      check(
        await p.evaluate(() =>
          [...document.querySelectorAll(".pdf-progress span")].some(
            (e) => e.offsetParent && e.textContent === "Folha 2 de 3",
          ),
        ),
        "progress does not tell the sheet",
      );
      await p.locator(".tile-open").nth(2).click();
      check((await title()) === "Card 3", "the page is locked meanwhile");
      await p.keyboard.press("Escape");
      await cancel.click();
      await start.waitFor({ state: "visible" });
      await p.evaluate(() => say("pdferror", { message: "Sem resposta." }));
      const note = width < 700 ? "#bar-note" : "#pdf-result";
      check(
        (await p.locator(note).textContent()).includes("Sem resposta."),
        "a failure is not told",
      );
      check(
        await p.evaluate(() => calls.length === 1 && !calls[0].preview),
        "the job did not start once",
      );

      if (width < 700) {
        const small = await p.evaluate(() =>
          [...document.querySelectorAll("button, select, input")]
            .filter((e) => e.checkVisibility({ visibilityProperty: true }))
            .filter((e) => {
              const r = (
                e.closest("label, .session-deck") || e
              ).getBoundingClientRect();
              return (
                r.right > 0 &&
                r.left < innerWidth &&
                (r.width < 39.5 || r.height < 39.5)
              );
            })
            .map((e) => e.id || e.className || e.outerHTML),
        );
        check(!small.length, `small touch targets: ${small}`);
        await p.locator("#open-print-panel").click();
        check(
          await p.locator(".paper-choice[data-paper='a3']").isVisible(),
          "the paper does not open the panel",
        );
        await p.keyboard.press("Escape");
        await p.waitForFunction(
          () => document.activeElement?.id === "open-print-panel",
        );
      }
      if (errors.length) throw Error(errors.join("\n"));
      results.push({ width, ...grid });
    } finally {
      await p.unrouteAll({ behavior: "wait" });
      await context.close();
    }
  }
  return results;
}
