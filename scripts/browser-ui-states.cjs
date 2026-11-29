const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

// Built-UI fixtures only; requests never reach the marketplace database.
const origin = 'http://127.0.0.1:5173', root = path.resolve('dist');
const card = { id: 'ui-state-card', name: 'UI state fixture', number: '7', set_id: 'ui-set',
  set_name: 'UI fixture set', rarity: 'Rare', language: 'en', source: 'UI fixture',
  image: '/ui-fixture.jpg', variants: [{ id: 'normal', label: 'Normal' }], reference_price: null };
const listing = { id: 'ui-listing', card, variant: 'normal', variant_label: 'Normal', condition: 'NM',
  asking_vnd: 250000, status: 'active', seller: 'UI fixture seller', image: card.image, is_owner: false };

(async () => {
  assert.ok(fs.existsSync(path.join(root, 'index.html')), 'run npm run build first');
  fs.mkdirSync('.impeccable/review', { recursive: true });
  const browser = await playwright.chromium.launch({ headless: true,
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [], mutations = [], widths = [320, 390, 768, 1024, 1280, 1440];
    let mode = 'normal', offline = false, registered = false, releaseListing;
    page.on('pageerror', error => errors.push(error.message));
    await page.route(origin + '/**', async route => {
      const request = route.request(), url = new URL(request.url()), pathname = url.pathname;
      if (pathname === card.image || pathname.endsWith('/image'))
        return route.fulfill({ path: path.resolve('data/evaluation/camera-scene.jpg') });
      if (pathname.startsWith('/api/v1/')) {
        if (offline) return route.fulfill({ status: 503, json: { detail: 'UI fixture offline' } });
        if (pathname.endsWith('/session')) return route.fulfill({ json: {} });
        if (pathname.endsWith('/me')) return route.fulfill({ json: {
          registered, role: registered ? 'member' : 'visitor', display_name: registered ? 'UI fixture' : null } });
        if (pathname.endsWith('/shop/sets')) return route.fulfill({ json: [{ id: card.set_id, name: card.set_name, count: 1, language: 'en' }] });
        if (pathname.endsWith('/shop/catalog')) return route.fulfill({ json: { items: mode === 'empty' ? [] : [card], total: mode === 'empty' ? 0 : 1 } });
        if (pathname.endsWith('/shop/listings')) return route.fulfill(mode === 'error'
          ? { status: 503, json: { detail: 'UI fixture listings error' } }
          : { json: mode === 'empty' ? [] : [listing] });
        if (pathname.endsWith('/shop/listings/' + listing.id)) {
          if (mode === 'loading') await new Promise(resolve => { releaseListing = resolve; });
          return route.fulfill(mode === 'error' ? { status: 503, json: { detail: 'UI fixture listing error' } } : { json: listing });
        }
        if (pathname.includes('/shop/cards/')) return route.fulfill(mode === 'error'
          ? { status: 404, json: { detail: 'UI fixture card missing' } } : { json: { card, listings: [] } });
        if (pathname.endsWith('/prices/batch') || pathname.endsWith('/shop/mine')) return route.fulfill({ json: [] });
        if (pathname.endsWith('/auth/logout')) return route.fulfill({ status: 503, json: { detail: 'UI fixture logout error' } });
        mutations.push(request.method() + ' ' + pathname);
        return route.fulfill({ status: 400, json: { detail: 'Unexpected UI fixture request' } });
      }
      const target = path.resolve(root, '.' + pathname);
      if (target.startsWith(root + path.sep) && fs.existsSync(target) && fs.statSync(target).isFile())
        return route.fulfill({ path: target });
      return route.fulfill({ path: path.join(root, 'index.html') });
    });
    const ready = async (route, selector) => {
      await page.goto(origin + route);
      await page.locator(selector).first().waitFor();
      await page.evaluate(() => document.fonts.ready);
    };
    const fits = async route => {
      for (const width of widths) {
        await page.setViewportSize({ width, height: width < 768 ? 844 : 1000 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, route + ' overflow at ' + width);
      }
    };
    for (const [route, selector] of [
      ['/', '.card-tile'], ['/market', '.card-tile'], ['/saved', '.empty-state'],
      ['/account', '.auth-form'], ['/sell', '.empty-state'], ['/cart', '.empty-state'],
    ]) {
      await ready(route, selector); await fits(route);
      await page.screenshot({ path: '.impeccable/review/ui-' + (route.slice(1) || 'catalog') + '-desktop.png', fullPage: true });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await ready('/', '.card-tile');
    const opener = page.getByRole('button', { name: 'Mở bộ lọc', exact: true });
    await opener.click();
    assert.equal(await opener.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('#market-filters').evaluate(dialog => dialog.contains(document.activeElement)), true);
    for (const label of ['Đóng bộ lọc', 'Xem kết quả']) {
      const box = await page.getByRole('dialog').getByRole('button', { name: label }).boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44, label + ' touch target');
    }
    await page.locator('#market-filters').evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)));
    await page.screenshot({ path: '.impeccable/review/ui-filters-mobile.png', fullPage: true });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#market-filters').open);
    assert.equal(await opener.getAttribute('aria-expanded'), 'false');
    assert.equal(await opener.evaluate(button => button === document.activeElement), true);
    mode = 'empty'; await ready('/market', '.empty-state');
    assert.match(await page.locator('.empty-state').innerText(), /Chưa có tin/);
    mode = 'error'; await ready('/market', '.results-area [role=alert]');
    assert.equal(await page.locator('.results-area').getByRole('button', { name: 'Thử lại' }).isVisible(), true);
    await ready('/cards/missing-ui-fixture', '[role=alert]');
    assert.equal(await page.locator('.detail-loading').count(), 0, 'failed detail must not keep announcing loading');
    mode = 'normal'; registered = true;
    await ready('/account', '.account-welcome');
    await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    await page.locator('.account-welcome [role=alert]').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Đăng xuất', exact: true }).isEnabled(), true);
    await ready('/sell?card=' + card.id, '.seller-form'); await fits('/sell (member)');
    await page.evaluate(id => localStorage.setItem('pkmlens-cart', JSON.stringify([id])), listing.id);
    mode = 'loading'; await ready('/cart', '.cart-skeleton');
    const checkout = page.getByRole('button', { name: 'Đặt hàng mô phỏng', exact: true });
    assert.equal(await checkout.isDisabled(), true);
    await page.waitForFunction(() => document.querySelector('.checkout-summary').textContent.includes('Đang tải giá'));
    assert.equal(typeof releaseListing, 'function'); releaseListing();
    await page.locator('.cart-row h2').waitFor();
    assert.equal(await checkout.isEnabled(), true);
    assert.match(await page.locator('.checkout-summary strong').innerText(), /250/);
    await fits('/cart (loaded)');
    mode = 'error'; await page.reload(); await page.locator('[role=alert]').waitFor();
    assert.equal(await checkout.isDisabled(), true);
    assert.match(await page.locator('.checkout-summary strong').innerText(), /Chưa tải được giá/);
    mode = 'normal'; offline = true; await ready('/', '.catalog-notice');
    assert.match(await page.locator('.catalog-notice').innerText(), /Chế độ xem trước/);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('.card-tile').first().waitFor();
    await page.evaluate(() => Promise.all([...document.images].map(image => {
      image.loading = 'eager'; return image.decode().catch(() => {});
    })));
    await page.screenshot({ path: '.impeccable/review/ui-offline-desktop.png', fullPage: true });
    assert.deepEqual(mutations, []); assert.deepEqual(errors, []);
    const report = { source: 'built UI with intercepted HTTP fixtures; no database writes', physicalDevice: false,
      responsiveWidths: widths, routes: ['/', '/market', '/saved', '/account', '/sell', '/cart'],
      filterKeyboardAndTouchTargets: true, emptyAndErrorStates: true, detailErrorStopsLoading: true,
      logoutErrorRecovery: true, cartLoadingAndFailureFence: true, offlinePreviewLabel: true, errors };
    fs.writeFileSync('reports/browser-ui-states.json', JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
