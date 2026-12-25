async (page) => {
  const context = await page.context().browser().newContext({ viewport: { width: 390, height: 844 } });
  const p = await context.newPage();
  const reports = [];
  try {
    await p.goto(new URL(page.url()).origin);
    await p.evaluate(() => SessionUI.ready);
    await p.evaluate(() => setUiLang('pt', { persist: false }));
    await p.evaluate(() => WorkspaceUI.openImport());
    for (const width of [390, 320, 1440]) {
      await p.setViewportSize({ width, height: 844 });
      for (const query of ['Earth', 'Commander', 'Endless Punishment']) {
        await p.locator('#import-field').fill(query);
        await p.waitForFunction(() => document.querySelectorAll('#precon-search-results button').length > 0);
        const report = await p.locator('#precon-search-results').evaluate(list => {
          const buttons = [...list.querySelectorAll('button')];
          const clipped = buttons.flatMap(button => {
            const box = button.getBoundingClientRect();
            return [...button.children].filter(child => {
              const rect = child.getBoundingClientRect();
              return rect.top < box.top || rect.bottom > box.bottom || rect.left < box.left || rect.right > box.right;
            }).map(child => ({ name: button.textContent, text: child.textContent, height: box.height, childHeight: child.getBoundingClientRect().height }));
          });
          return { count: buttons.length, height: list.clientHeight, scrollHeight: list.scrollHeight, clipped, horizontalOverflow: list.scrollWidth > list.clientWidth };
        });
        reports.push({ width, query, ...report });
        if (width === 390 && query === 'Earth') await p.screenshot({ path: 'output/playwright/precon-search-mobile.png', fullPage: true });
        if (report.clipped.length || report.horizontalOverflow) throw Error('Precon result content overflows: ' + JSON.stringify(reports.at(-1)));
        if (report.count > 5 && report.scrollHeight <= report.height) throw Error('Many results do not scroll');
        await p.evaluate(() => PreconSearchUI.clear());
        const last = p.locator('#precon-search-results button').last();
        await last.click();
        if (await last.getAttribute('aria-pressed') !== 'true' || await p.locator('#load-btn').isDisabled()) throw Error('Result cannot be selected');
      }
    }
    await p.evaluate(() => PreconSearchUI.clear());
    await p.locator('#import-field').fill('no-precon-matches-this-987');
    await p.waitForFunction(() => document.querySelector('#precon-search-state').textContent.includes('Nenhum'));
    if (await p.locator('#precon-search-results button').count() || !await p.locator('#load-btn').isDisabled()) throw Error('Empty search kept a selection');
    return { cases: reports.map(({ width, query, count, clipped }) => ({ width, query, count, clipped: clipped.length })), resultSelection: true, emptyState: true };
  } finally { await context.close(); }
}
