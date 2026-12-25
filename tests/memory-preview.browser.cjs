// Isolated browser regression: preview work is bounded and stale results drop.
async (page) => {
  const context = await page.context().browser().newContext();
  const isolated = await context.newPage();
  try {
    await isolated.goto(new URL(page.url()).origin);
    await isolated.evaluate(() => SessionUI.ready);
    await isolated.evaluate(() => {
      const image =
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
      const entries = ["One", "Two", "Three"].map((name) => ({
        name,
        qty: 1,
        lang: "en",
        section: "mainboard",
        english: { name, layout: "normal" },
        prints: [
          {
            name,
            lang: "en",
            set: "tst",
            collector_number: name,
            image_status: "highres_scan",
            image_uris: { large: image, normal: image },
          },
        ],
        printIndex: 0,
        faces: [image],
        nativeFaces: true,
        status: "localized",
      }));
      SessionUI.decks().push({
        id: "preview-test",
        title: "Preview",
        selected: true,
        cards: entries,
        printOptions: {
          lands: "all",
          tokens: false,
          sideboard: false,
          maybeboard: false,
        },
      });
      SessionUI.switchDeck("preview-test");
      window.previewJobs = [];
      window.previewLive = 0;
      window.previewPeak = 0;
      CardImageRuntime.previewSource = (card, source) =>
        new Promise((resolve) => {
          previewLive++;
          previewPeak = Math.max(previewPeak, previewLive);
          previewJobs.push({
            name: card.name,
            finish() {
              previewLive--;
              resolve(source);
            },
          });
        });
      document.querySelector(".tile-open").click();
    });
    await isolated.waitForFunction(() => previewJobs.length === 1);
    // Walking the cards while the first image is still being treated.
    await isolated.keyboard.press("ArrowRight");
    await isolated.keyboard.press("ArrowRight");
    await isolated.waitForTimeout(400);
    await isolated.evaluate(() => {
      if (previewJobs.length !== 1 || previewJobs[0].name !== "One")
        throw Error("Preview work ran concurrently");
      previewJobs[0].finish();
    });
    await isolated.waitForFunction(() => previewJobs.length === 2);
    await isolated.evaluate(() => {
      if (previewJobs[1].name !== "Three" || previewPeak !== 1)
        throw Error("Stale preview was queued");
      document.querySelector("#card-close").click();
      previewJobs[1].finish();
    });
    await isolated.waitForFunction(
      () =>
        previewLive === 0 &&
        !document.querySelector("#card-image").hasAttribute("src"),
    );
    const result = await isolated.evaluate(() => ({
      jobs: previewJobs.map((j) => j.name),
      peak: previewPeak,
      released: !document
        .querySelector("#card-image")
        .hasAttribute("src"),
      noSavedRaster: SessionUI.decks()[0].cards.every((c) =>
        c.faces[0].startsWith("data:image/png"),
      ),
    }));
    if (!result.released || !result.noSavedRaster)
      throw Error("Preview leaked an image or changed card state");
    isolated.on("dialog", dialog => dialog.accept());
    await isolated.evaluate(() => document.querySelector("#reset-session").click());
    await isolated.waitForFunction(() => SessionUI.decks().length === 0 && !document.body.classList.contains("session-busy"));
    const empty = await isolated.evaluate(() => ({
      cards: window.__cards__?.length || 0,
      watched: gridPreviewImages.size,
      tiles: document.querySelectorAll("#card-grid .card-tile").length,
    }));
    if (empty.cards || empty.watched || empty.tiles)
      throw Error("Empty workspace retained its previous card graph: " + JSON.stringify(empty));
    result.emptyWorkspaceReleased = true;
    return result;
  } finally {
    await context.close();
  }
}
