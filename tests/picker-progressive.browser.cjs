async (page) => {
  const all = await (await page.request.get('http://127.0.0.1:4180/all-prints.json')).json();
  const prints = all.filter(p => p.name === 'Mountain');
  const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 960 } });
  const p = await context.newPage();
  let starts = 0;
  try {
    await p.route('https://cards.scryfall.io/__picker_regression__/**', async route => {
      starts++;
      await new Promise(resolve => setTimeout(resolve, 150));
      try { await route.fulfill({ headers: { 'Content-Type': 'image/svg+xml', 'Access-Control-Allow-Origin': '*' }, body: '<svg xmlns="http://www.w3.org/2000/svg" width="146" height="204"/>' }); } catch {}
    });
    await p.goto(new URL(page.url()).origin);
    await p.evaluate(() => SessionUI.ready);
    await p.evaluate(prints => {
      const dialog = document.createElement('dialog'), anchor = document.createElement('div');
      dialog.id = 'regression'; dialog.append(anchor); document.body.append(dialog); dialog.showModal();
      // Here the list scrolls, as it does in the open card on a desktop.
      const style = document.createElement('style');
      style.textContent = '#regression{width:560px}#regression .thumb-picker{height:420px}#regression .thumb-picker-list{flex:1}';
      document.head.append(style);
      const items = prints.map((print, i) => ({ thumb: 'https://cards.scryfall.io/__picker_regression__/' + i, lines: [print.set + ' #' + print.collector_number], title: 'exact-' + i }));
      const groups = ProxyCore.groupPrintingsByArt(prints, 0);
      for (const group of groups) group.frames = ProxyCore.groupPrintingsByFrame(prints, group.indices);
      window.regression = { anchor, items, groups, choice: null };
      openThumbPicker(anchor, items, { selected: 0, artGroups: groups }).then(i => regression.choice = i);
    }, prints);
    if (await p.locator('.thumb-item').count() !== 30) throw Error('Initial land DOM is not bounded');
    await p.locator('.thumb-picker-list').evaluate(list => { list.scrollTop = list.scrollHeight; });
    await p.waitForFunction(() => document.querySelectorAll('.thumb-item').length === 60);
    const last = p.locator('.thumb-item').filter({ has: p.locator('.thumb-art-open') }).last();
    if (await last.count()) {
      // Scrolling to it loads the next images, and "last" would become another one.
      const index = await last.getAttribute('data-print-index');
      const branch = p.locator('.thumb-item[data-print-index="' + index + '"]');
      await branch.scrollIntoViewIfNeeded();
      await p.waitForFunction(() => document.querySelectorAll('.thumb-item').length === 90);
      const savedScroll = await p.locator('.thumb-picker-list').evaluate(list => list.scrollTop);
      await branch.click();
      await p.locator('.thumb-back').click();
      if (await p.locator('.thumb-item').count() < 60) throw Error('Back discarded loaded rows');
      const restored = await p.locator('.thumb-picker-list').evaluate(list => list.scrollTop);
      if (Math.abs(restored - savedScroll) > 4) throw Error('Back lost scroll position: ' + savedScroll + ' → ' + restored);
      if (!await p.locator('.thumb-item[data-print-index="' + index + '"]').count()) throw Error('Back lost exact group index');
    }
    await p.locator('.thumb-search').fill('exact-' + (prints.length - 1));
    if (await p.locator('.thumb-item').count() !== 1) throw Error('Search missed unmounted edition');
    await p.locator('.thumb-item').click();
    if (await p.evaluate(() => regression.choice) !== prints.length - 1) throw Error('Search selected wrong printing');
    await p.evaluate(() => { openThumbPicker(regression.anchor, regression.items.slice(0, 100), { heading: 'Keyboard' }); });
    const columns = await p.locator('.thumb-picker-list').evaluate(list => getComputedStyle(list).gridTemplateColumns.split(' ').length);
    await p.locator('.thumb-item').nth(29).focus();
    await p.keyboard.press('ArrowDown');
    if (await p.evaluate(() => document.activeElement?.dataset.printIndex) !== String(29 + columns)) throw Error('Keyboard cannot cross batch boundary');
    await p.keyboard.press('Escape');
    await p.evaluate(() => { document.querySelector('#regression').showModal(); openThumbPicker(regression.anchor, regression.items, { heading: 'Cancel' }); });
    await p.waitForTimeout(25);
    const inFlight = starts;
    await p.keyboard.press('Escape');
    await p.waitForTimeout(250);
    if (await p.locator('.thumb-picker').count() || starts !== inFlight) throw Error('Closed picker continued loading');
    return { prints: prints.length, initialTiles: 30, moreTiles: 60, searchLastExact: true, keyboardNextBatch: true, closeStoppedRequests: true };
  } finally { await p.unrouteAll({ behavior: 'wait' }); await context.close(); }
}
