const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

// Built UI and intercepted catalog fixtures with local reference art; no database or inference calls.
const origin = 'http://127.0.0.1:5173', root = path.resolve(__dirname, '../dist');
const cards = Array.from({ length: 48 }, (_, index) => ({
  id: 'ribbon-fixture-' + index, name: 'Ribbon fixture ' + String(index).padStart(2, '0'),
  number: String(index + 1), total: 102, set_id: 'ribbon-fixture', set_name: 'UI fixture set',
  language: 'en', rarity: 'Rare', image: '/ribbon-fixture-' + (index % 12 + 1) + '.webp',
  source: 'UI fixture', variants: [{ id: 'normal', label: 'Normal' }],
  reference_price: { amount_vnd: 4800000 - index * 10000, variant: 'normal', condition: 'NM',
    source: 'UI fixture price', source_at: null, reason: null },
}));

(async () => {
  assert.ok(fs.existsSync(path.join(root, 'index.html')), 'Run npm run build first');
  fs.mkdirSync('.impeccable/review', { recursive: true });
  const browser = await playwright.chromium.launch({ headless: true,
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    const errors = [], catalogRequests = [];
    let mode = 'normal';
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.__ribbonVisibilityListeners = new Set();
      const add = document.addEventListener.bind(document), remove = document.removeEventListener.bind(document);
      document.addEventListener = (type, listener, options) => {
        if (type === 'visibilitychange') window.__ribbonVisibilityListeners.add(listener);
        return add(type, listener, options);
      };
      document.removeEventListener = (type, listener, options) => {
        if (type === 'visibilitychange') window.__ribbonVisibilityListeners.delete(listener);
        return remove(type, listener, options);
      };
    });
    await page.route('**/*', route => {
      const url = new URL(route.request().url()), pathname = url.pathname;
      if (url.origin !== origin) return route.abort();
      if (pathname === '/api/v1/session') return route.fulfill({ json: {} });
      if (pathname === '/api/v1/me') return route.fulfill({ json: { registered: false, display_name: null, role: 'visitor' } });
      if (pathname === '/api/v1/shop/sets') return route.fulfill({ json: [{ id: 'ribbon-fixture', name: 'UI fixture set', count: cards.length, language: 'en' }] });
      if (pathname === '/api/v1/shop/catalog') {
        const params = url.searchParams;
        catalogRequests.push(Object.fromEntries(params));
        if (params.get('limit') === '2') return route.fulfill({ json: { items: cards.slice(0, 2), total: cards.length } });
        const list = mode === 'empty' ? [] : mode === 'single' ? cards.slice(0, 1)
          : mode === 'broken' ? cards.map((card, index) => index === 0 ? { ...card, image: '/ribbon-broken.webp' } : card) : cards;
        const offset = Number(params.get('offset') || 0), limit = Number(params.get('limit') || 24);
        return route.fulfill({ json: { items: list.slice(offset, offset + limit), total: list.length, offset, limit } });
      }
      if (pathname === '/api/v1/shop/listings' || pathname === '/api/v1/shop/mine') return route.fulfill({ json: [] });
      if (pathname === '/api/v1/live/status') return route.fulfill({ json: { active: null, models: [] } });
      if (pathname === '/ribbon-broken.webp') return route.fulfill({ status: 404 });
      const art = pathname.match(/^\/ribbon-fixture-(\d+)\.webp$/);
      if (art) return route.fulfill({ path: path.resolve('data/gallery/base1-' + art[1] + '.webp') });
      if (pathname.startsWith('/api/v1/')) return route.fulfill({ json: [] });
      const file = path.resolve(root, '.' + pathname);
      if (file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ path: file });
      return route.fulfill({ path: path.join(root, 'index.html') });
    });
    const tracks = page.locator('.card-ribbon-track'), toggle = page.locator('.card-ribbon-toggle');
    const load = async () => {
      await page.goto(origin + '/');
      await page.locator('.card-ribbons').waitFor();
      await page.locator('.card-tile').first().waitFor();
      await page.evaluate(() => document.fonts.ready);
    };
    const translate = () => tracks.evaluateAll(items => items.map(item => new DOMMatrixReadOnly(getComputedStyle(item).transform).m42));
    const animationReady = () => tracks.evaluateAll(items => Promise.all(items.flatMap(item => item.getAnimations().map(animation => animation.ready))));
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    await load();
    assert.equal(await tracks.count(), 2);
    assert.equal(await page.locator('.card-ribbon-group').count(), 4);
    assert.equal(await page.locator('.card-ribbons a, .card-ribbons [tabindex]').count(), 0, 'decorative ribbons do not add navigation stops');
    assert.equal(await page.locator('.card-ribbons button').count(), 1);
    assert.equal(await page.locator('.card-ribbons img:not([alt=""])').count(), 0);
    assert.equal(await page.locator('.card-ribbon-left').getAttribute('aria-hidden'), 'true');
    assert.equal(await page.locator('.card-ribbon-right').getAttribute('aria-hidden'), 'true');
    assert.equal(catalogRequests.length, 2, 'ribbons reuse the existing catalog request');
    for (const track of await tracks.all()) {
      const groups = track.locator('.card-ribbon-group');
      assert.equal(await groups.first().locator('.card-ribbon-card').count(), 6);
      assert.deepEqual(await groups.first().locator('img').evaluateAll(items => items.map(item => item.getAttribute('src'))),
        await groups.last().locator('img').evaluateAll(items => items.map(item => item.getAttribute('src'))));
      const boxes = await groups.evaluateAll(items => items.map(item => item.getBoundingClientRect().height));
      assert.ok(Math.abs(boxes[0] - boxes[1]) < 1, 'loop groups have identical geometry');
    }
    const directions = await tracks.evaluateAll(items => items.map(item => getComputedStyle(item).animationDirection));
    assert.deepEqual(directions, ['normal', 'reverse']);
    await page.screenshot();
    await animationReady();
    const before = await translate();
    await page.waitForTimeout(180);
    const after = await translate();
    assert.ok(after[0] < before[0] && after[1] > before[1], 'the two strips actually move in opposite directions: ' + JSON.stringify({ before, after,
      state: await tracks.evaluateAll(items => items.map(item => ({ animation: getComputedStyle(item).animation, time: item.getAnimations()[0]?.currentTime,
        hidden: document.hidden, root: item.closest('.card-ribbons').className }))) }));
    const measureSeam = () => tracks.evaluateAll(items => items.map(track => {
      const animation = track.getAnimations()[0], duration = animation.effect.getComputedTiming().duration;
      const reverse = getComputedStyle(track).animationDirection === 'reverse';
      const groups = track.querySelectorAll('.card-ribbon-group');
      animation.currentTime = duration - 1;
      const before = groups[reverse ? 0 : 1].firstElementChild.getBoundingClientRect().top;
      animation.currentTime = duration + 1;
      const after = groups[reverse ? 1 : 0].firstElementChild.getBoundingClientRect().top;
      return Math.abs(after - before);
    }));
    const seamErrors = await measureSeam();
    assert.ok(seamErrors.every(value => value < 2), 'duplicated cards continue across the loop seam without a jump');
    await toggle.focus(); await page.keyboard.press('Enter');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    await animationReady();
    const paused = await translate(); await page.waitForTimeout(100);
    assert.deepEqual(await translate(), paused, 'keyboard pause stops both strips');
    await page.keyboard.press('Enter');
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    await page.waitForTimeout(100);
    assert.notDeepEqual(await translate(), paused, 'keyboard resume restarts movement');
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => document.querySelector('.card-ribbons').classList.contains('is-hidden'));
    await animationReady();
    const hidden = await translate(); await page.waitForTimeout(100);
    assert.deepEqual(await translate(), hidden, 'hidden tabs pause both strips');
    await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForFunction(() => !document.querySelector('.card-ribbons').classList.contains('is-hidden'));

    for (const [width, label] of [[1760, null], [1920, 'desktop'], [2560, 'wide']]) {
      await page.setViewportSize({ width, height: 1080 });
      const bounds = await page.evaluate(() => {
        const main = document.querySelector('#main').getBoundingClientRect();
        return { main: { left: main.left, right: main.right, width: main.width },
          rails: [...document.querySelectorAll('.card-ribbon-left,.card-ribbon-right')].map(item => {
            const box = item.getBoundingClientRect(); return { left: box.left, right: box.right, height: box.height };
          }) };
      });
      assert.equal(await overflow(), true, 'no horizontal overflow at ' + width);
      assert.ok(Math.abs(bounds.main.width - 1456) < 1, 'main content width stays unchanged at ' + width);
      assert.ok(bounds.rails[0].left >= 0 && bounds.rails[0].right <= bounds.main.left,
        'left ribbon stays in the unused gutter at ' + width);
      assert.ok(bounds.rails[1].left >= bounds.main.right && bounds.rails[1].right <= width,
        'right ribbon stays in the unused gutter at ' + width);
      assert.equal(await toggle.isVisible(), true);
      if (label) {
        await page.waitForFunction(() => [...document.querySelectorAll('.card-ribbon-card img,.hero-card img')]
          .filter(image => { const box = image.getBoundingClientRect(); return box.width && box.top < innerHeight && box.bottom > 0; })
          .every(image => image.complete && image.naturalWidth > 0));
        await page.screenshot({ path: '.impeccable/review/card-ribbons-' + label + '.png', animations: 'disabled' });
      }
    }
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.equal(await page.locator('.card-ribbon-left').isVisible(), false, 'ribbons hide at ' + width);
      assert.equal(await toggle.isVisible(), false);
      assert.equal(await overflow(), true);
      if (width === 390) await page.screenshot({ path: '.impeccable/review/card-ribbons-mobile.png' });
    }
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await toggle.isVisible(), false);
    const reduced = await translate(); await page.waitForTimeout(100);
    assert.deepEqual(await translate(), reduced, 'reduced motion leaves static art');
    assert.ok((await tracks.evaluateAll(items => items.map(item => getComputedStyle(item).animationName))).every(name => name === 'none'));
    await page.screenshot({ path: '.impeccable/review/card-ribbons-reduced.png', animations: 'disabled' });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const heroBefore = await page.locator('.hero-card').evaluateAll(items => items.map(item => item.getAttribute('href')));
    const sortedResponse = page.waitForResponse(response => response.url().includes('/shop/catalog?') && response.url().includes('sort=price-down') && response.url().includes('limit=24'));
    await page.getByRole('combobox', { name: 'Sắp xếp thẻ' }).selectOption('price-down');
    await sortedResponse;
    await page.getByRole('button', { name: 'Trang tiếp', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.card-tile h2 a')?.textContent === 'Ribbon fixture 24');
    assert.equal(await page.locator('.card-tile').count(), 24);
    assert.deepEqual(await page.locator('.hero-card').evaluateAll(items => items.map(item => item.getAttribute('href'))), heroBefore);
    assert.equal(catalogRequests.length, 4, 'animation, resizing and controls add no catalog requests');
    assert.ok(await page.evaluate(() => window.__ribbonVisibilityListeners.size > 0));
    for (const route of ['/market', '/saved', '/scan']) {
      await page.goto(origin + route); await page.locator('#main').waitFor();
      assert.equal(await page.locator('.card-ribbons').count(), 0, 'no decorative motion on ' + route);
    }
    await page.goto(origin + '/'); await page.locator('.card-ribbons').waitFor();
    await page.getByRole('link', { name: 'Chợ thẻ', exact: true }).first().click();
    await page.waitForURL(origin + '/market');
    assert.equal(await page.evaluate(() => window.__ribbonVisibilityListeners.size), 0, 'unmount cleans up visibility listeners');
    mode = 'single'; await load();
    const coverage = await page.locator('.card-ribbon-left').evaluate(rail => ({
      viewport: rail.getBoundingClientRect().height,
      group: rail.querySelector('.card-ribbon-group').getBoundingClientRect().height,
    }));
    assert.ok(coverage.group >= coverage.viewport, 'one card repeats enough to fill the full strip');
    assert.equal(await page.locator('.card-ribbon-card').count(), 24);
    await page.setViewportSize({ width: 1920, height: 2160 });
    const tall = await page.locator('.card-ribbon-left').evaluate(rail => ({
      viewport: rail.getBoundingClientRect().height,
      group: rail.querySelector('.card-ribbon-group').getBoundingClientRect().height,
    }));
    assert.ok(tall.group + .5 >= tall.viewport, 'the loop also fills unusually tall screens: ' + JSON.stringify(tall));
    const tallSeamErrors = await measureSeam();
    assert.ok(tallSeamErrors.every(value => value < 2), 'the loop stays seamless on unusually tall screens');
    mode = 'broken'; await page.setViewportSize({ width: 1920, height: 1080 }); await load();
    await page.waitForFunction(() => [...document.querySelectorAll('.card-ribbons img')].some(image => image.style.visibility === 'hidden'));
    assert.equal(await toggle.isVisible(), true, 'an image failure keeps the pause control usable');
    assert.equal(await overflow(), true);
    await page.getByRole('button', { name: 'Trang tiếp', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.card-tile h2 a')?.textContent === 'Ribbon fixture 24');
    assert.equal(await page.locator('.card-ribbons img').evaluateAll(items => items.some(image => image.style.visibility === 'hidden')), false,
      'new catalog identities recover visibility after an earlier image failure');
    mode = 'empty'; await page.goto(origin + '/'); await page.locator('.empty-state').waitFor();
    assert.equal(await page.locator('.card-ribbons').count(), 0, 'no strip claims missing catalog artwork');
    assert.deepEqual(errors, []);
    fs.writeFileSync('reports/browser-card-ribbons.json', JSON.stringify({
      source: 'Built React 18 UI, intercepted HTTP catalog fixtures and real local reference art; no production database calls or physical-device evaluation',
      visibleWidths: [1760, 1920, 2560], hiddenWidths: [1440, 390, 320],
      oppositeContinuousMotion: true, matchingDuplicateGroups: true, loopSeamErrorsPx: seamErrors, tallLoopSeamErrorsPx: tallSeamErrors,
      keyboardPauseResume: true, hiddenPagePause: true, visibilityListenerCleanup: true,
      reducedMotionStatic: true, gutterContainment: true, mainWidthPreserved: true,
      oneCardAndTallCoverage: true, imageFailureUsable: true, imageFailureThenNewPageRecovery: true, emptyCatalogHidden: true,
      catalogPaginationAndHeroPreserved: true, noAdditionalCatalogRequests: true,
      otherRoutesWithoutRibbons: true, decorativeImagesHiddenFromAssistiveTechnology: true, errors,
    }, null, 2) + '\n');
    console.log('Card ribbons browser passed: seamless opposite strips, pause/reduced/hidden motion, wide gutters, narrow/route isolation, catalog reuse and error/empty cases.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
