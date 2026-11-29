const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

// Built React UI and intercepted catalog fixtures; this does not verify physical foil.
const origin = 'http://127.0.0.1:5173';
const root = path.resolve(__dirname, '../dist');
const printing = { id: 'holo-fixture', name: 'Alakazam', number: '1', total: 102,
  set_id: 'base1', set_name: 'Base Set', language: 'en', rarity: 'Rare Holo',
  image: '/holo-fixture.webp', source: 'UI fixture', reference_price: null,
  variants: [{ id: 'holo', label: 'Holo' }, { id: 'reverse-holo', label: 'Reverse Holo' }, { id: 'normal', label: 'Normal' }] };
const sale = { id: 'holo-sale', card: printing, variant: 'holo', variant_label: 'Holo', condition: 'NM',
  asking_vnd: 123000, status: 'active', seller: 'UI fixture', image: printing.image, is_owner: false };

(async () => {
  assert.ok(fs.existsSync(path.join(root, 'index.html')), 'Run npm run build first');
  const browser = await playwright.chromium.launch({ headless: true,
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, hasTouch: true });
    const page = await context.newPage(), errors = [], priceRequests = [], vendorRequests = [];
    let broken = false, fixture = printing, imageFile = 'data/gallery/base1-1.webp';
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      const request = window.requestAnimationFrame.bind(window), cancel = window.cancelAnimationFrame.bind(window);
      window.__holoFrames = new Set();
      window.requestAnimationFrame = callback => {
        const id = request(now => { window.__holoFrames.delete(id); callback(now); });
        window.__holoFrames.add(id); return id;
      };
      window.cancelAnimationFrame = id => { window.__holoFrames.delete(id); cancel(id); };
    });
    await page.route(origin + '/**', route => {
      const request = route.request(), pathname = new URL(request.url()).pathname;
      const card = { ...fixture, image: broken ? '/broken-holo.webp' : printing.image };
      if (pathname.startsWith('/vendor/poke-holo/')) vendorRequests.push(pathname);
      if (pathname === '/holo-fixture.webp' || /\/api\/v1\/cards\/.+\/image$/.test(pathname))
        return route.fulfill({ path: path.resolve(imageFile) });
      if (pathname === '/broken-holo.webp') return route.fulfill({ status: 404 });
      if (pathname.startsWith('/api/v1/')) {
        if (pathname === '/api/v1/session') return route.fulfill({ json: {} });
        if (pathname === '/api/v1/me') return route.fulfill({ json: { registered: false, display_name: null, role: 'visitor' } });
        if (pathname.startsWith('/api/v1/shop/cards/')) return route.fulfill({ json: { card, listings: [sale] } });
        if (pathname === '/api/v1/shop/listings/holo-sale') return route.fulfill({ json: { ...sale, reference_price: null } });
        if (pathname === '/api/v1/prices/batch') {
          const [item] = request.postDataJSON().items; priceRequests.push(item);
          return route.fulfill({ json: [{ ...item, amount_vnd: item.variant === 'normal' ? 50000 : 100000,
            source: 'UI fixture price', source_at: null, reason: null }] });
        }
        if (pathname === '/api/v1/shop/sets') return route.fulfill({ json: [] });
        if (pathname === '/api/v1/live/status') return route.fulfill({ json: { active: null, models: [] } });
        if (pathname === '/api/v1/shop/catalog') return route.fulfill({ json: { items: [card], total: 1 } });
        return route.fulfill({ json: [] });
      }
      const file = /\.[a-z\d]+$/i.test(pathname) ? path.resolve(root, '.' + pathname) : path.join(root, 'index.html');
      if (file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile())
        return route.fulfill({ path: file });
      return route.fulfill({ status: 404 });
    });
    const surface = page.locator('.poke-holo'), rotator = page.locator('.card__rotator');
    const mounted = async () => {
      await surface.waitFor();
      await page.waitForFunction(() => document.querySelector('link[data-poke-holo]')?.sheet
        && document.querySelector('.poke-holo img')?.naturalWidth > 0);
    };
    const state = () => surface.evaluate(element => ({
      rotate: parseFloat(element.style.getPropertyValue('--rotate-x')),
      opacity: parseFloat(element.style.getPropertyValue('--card-opacity')),
    }));
    const settled = () => page.waitForFunction(() => {
      const style = document.querySelector('.poke-holo')?.style;
      return window.__holoFrames.size === 0 && parseFloat(style?.getPropertyValue('--rotate-x')) === 0
        && parseFloat(style?.getPropertyValue('--card-opacity')) === 0;
    }, null, { timeout: 15000 });
    await page.goto(origin + '/cards/' + printing.id); await mounted();
    assert.equal(await surface.getAttribute('data-preview-preset'), 'holo');
    assert.equal(await page.locator('.poke-holo-preview select, .poke-holo-preview figcaption').count(), 0,
      'preview controls and visible explanatory block are removed');
    assert.match(await page.locator('.detail-art > span').innerText(), /Ảnh tham chiếu/);
    const helpId = await rotator.getAttribute('aria-describedby');
    assert.match(await page.locator('[id="' + helpId + '"]').innerText(), /phím mũi tên/);
    assert.equal(await page.locator('[id="' + helpId + '"]').getAttribute('class'), 'sr-only');
    const cardVariant = page.locator('.detail-copy .form-grid select').first();
    await page.waitForFunction(() => document.querySelector('.detail-price-section')?.textContent.includes('100.000'));
    assert.equal(await surface.locator('.card__shine').count(), 1);
    assert.equal(await surface.locator('.card__glare').count(), 1);
    await cardVariant.selectOption('reverse-holo');
    await page.waitForFunction(() => document.querySelector('.poke-holo')?.dataset.previewPreset === 'reverse');
    await cardVariant.selectOption('normal');
    await page.waitForFunction(() => document.querySelector('.poke-holo')?.dataset.previewPreset === 'neutral');
    await cardVariant.selectOption('holo');
    await page.waitForFunction(() => document.querySelector('.poke-holo')?.dataset.previewPreset === 'holo'
      && document.querySelector('.detail-price-section')?.textContent.includes('100.000'));
    const originalPrice = await page.locator('.detail-price-section').innerText(), originalQuotes = priceRequests.length;

    await rotator.hover({ position: { x: 35, y: 80 } });
    await page.waitForFunction(() => Math.abs(parseFloat(document.querySelector('.poke-holo').style.getPropertyValue('--rotate-x'))) > 1);
    assert.ok((await state()).opacity > 0, 'pointer animates original glare variables');
    assert.notEqual(await surface.locator('.card__shine').evaluate(element => getComputedStyle(element).backgroundImage), 'none');
    assert.equal(await cardVariant.inputValue(), 'holo');
    assert.equal(await page.locator('.detail-price-section').innerText(), originalPrice);
    assert.equal(priceRequests.length, originalQuotes, 'card interaction never requests or changes prices');
    fs.mkdirSync('.impeccable/review', { recursive: true });
    await page.locator('.detail-art').screenshot({ path: '.impeccable/review/poke-holo-effect.png' });
    await page.mouse.move(0, 0); await settled();
    assert.deepEqual(await state(), { rotate: 0, opacity: 0 });
    await rotator.focus(); await rotator.press('ArrowRight');
    await page.waitForFunction(() => parseFloat(document.querySelector('.poke-holo').style.getPropertyValue('--rotate-x')) < -1);
    assert.equal(await rotator.evaluate(element => getComputedStyle(element).outlineStyle), 'solid');
    await rotator.press('Escape'); await settled();
    assert.deepEqual(await state(), { rotate: 0, opacity: 0 });

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => document.querySelector('.poke-holo').classList.contains('reduced-motion'));
    await rotator.hover({ position: { x: 20, y: 20 } }); await rotator.press('ArrowLeft');
    assert.deepEqual(await state(), { rotate: 0, opacity: 0 });
    assert.equal(await surface.locator('.card__shine').evaluate(element => getComputedStyle(element).display), 'none');
    assert.equal(await rotator.evaluate(element => getComputedStyle(element).transform), 'none');
    assert.equal(await page.evaluate(() => window.__holoFrames.size), 0);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.waitForFunction(() => !document.querySelector('.poke-holo').classList.contains('reduced-motion'));

    fs.mkdirSync('.impeccable/review', { recursive: true });
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.mouse.move(0, 0); await settled();
      await surface.scrollIntoViewIfNeeded();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no page overflow at ' + width);
      assert.equal(await page.getByText('Hiệu ứng xem trước', { exact: true }).count(), 0, 'preview menu stays removed at ' + width);
      const art = await surface.locator('img').boundingBox(), bounds = await rotator.boundingBox();
      assert.ok(Math.abs(art.width - bounds.width) < 1 && Math.abs(art.height - bounds.height) < 2,
        'reference art fills the optical layers at ' + width);
      if ([1440, 768, 390].includes(width)) await page.screenshot({ path: '.impeccable/review/poke-holo-' + width + '.png', fullPage: true });
    }
    assert.equal(await rotator.evaluate(element => getComputedStyle(element).touchAction), 'pan-y');
    const touch = (type, x, y, id = 1) => rotator.dispatchEvent(type, {
      pointerType: 'touch', pointerId: id, isPrimary: id === 1, clientX: x, clientY: y, bubbles: true,
    });
    let box = await rotator.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    await touch('pointerdown', x, y); await touch('pointermove', x + 45, y);
    await page.waitForFunction(() => Math.abs(parseFloat(document.querySelector('.poke-holo').style.getPropertyValue('--rotate-x'))) > 1);
    await touch('pointercancel', x + 45, y); await settled();
    assert.deepEqual(await state(), { rotate: 0, opacity: 0 });
    box = await rotator.boundingBox(); x = box.x + box.width / 2; y = box.y + box.height / 2;
    await touch('pointerdown', x, y); await touch('pointermove', x, y + 45);
    await settled(); assert.deepEqual(await state(), { rotate: 0, opacity: 0 }, 'vertical scrolling does not tilt');
    await touch('pointerdown', x, y); await touch('pointermove', x + 45, y);
    await page.waitForFunction(() => Math.abs(parseFloat(document.querySelector('.poke-holo').style.getPropertyValue('--rotate-x'))) > 1);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.deepEqual(await state(), { rotate: 0, opacity: 0 });
    assert.equal(await page.evaluate(() => window.__holoFrames.size), 0, 'hidden page releases pending animation');
    await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
    await page.locator('.sale-row').click(); await page.locator('.seller-info').waitFor();
    assert.equal(await surface.count(), 0, 'listing retains static seller image');
    assert.equal(await page.locator('link[data-poke-holo]').count(), 0, 'unmount removes vendor stylesheet');
    assert.equal(await page.evaluate(() => window.__holoFrames.size), 0, 'unmount cancels animation');
    assert.equal(await page.locator('.detail-art img').getAttribute('src'), printing.image);

    for (const route of ['/', '/market', '/saved', '/sell', '/scan', '/cart', '/account']) {
      await page.goto(origin + route);
      await page.locator('#main').waitFor();
      assert.equal(await surface.count(), 0, 'no effect on ' + route);
      assert.equal(await page.locator('link[data-poke-holo]').count(), 0, 'no effect stylesheet on ' + route);
    }
    const geometryCases = [];
    for (const [rarity, category, expected, coverage] of [
      ['Rare Holo', 'pokemon', 'holo', 'artwork'],
      ['Holo Rare', 'pokemon', 'holo', 'artwork'],
      ['Illustration Rare', 'pokemon', 'gallery-holo', 'border'],
      ['Art Rare (AR)', 'pokemon', 'gallery-holo', 'border'],
      ['Character Rare (CHR)', 'pokemon', 'gallery-holo', 'border'],
      ['Special Illustration Rare', 'pokemon', 'full-art', 'whole'],
      ['Special Illustration Rare', 'trainer', 'trainer', 'whole'],
      ['Special Art Rare (SAR)', 'pokemon', 'full-art', 'whole'],
      ['Rare Holo V Full Art', 'pokemon', 'full-art', 'whole'],
      ['Rare Holo V Full Art', 'trainer', 'trainer', 'whole'],
      ...['Ultra Rare', 'Rare Ultra', 'Secret Rare', 'Hyper Rare', 'Promo', ''].map(rarity => [rarity, 'pokemon', 'neutral', 'neutral']),
    ]) {
      fixture = { ...printing, name: 'Full-art regression fixture ex', rarity, category };
      await page.goto(origin + '/cards/' + printing.id); await mounted();
      assert.equal(await cardVariant.inputValue(), 'holo', 'regression must exercise the generic Holo variant');
      assert.equal(await surface.getAttribute('data-preview-preset'), expected, rarity + ' selects its own layout');
      const geometry = await surface.locator('.card__shine').evaluate(element => {
        const style = getComputedStyle(element);
        return { clipPath: style.clipPath, backgroundImage: style.backgroundImage };
      });
      if (coverage === 'artwork') assert.match(geometry.clipPath, /^inset\(9\.85% 8% 52\.85%/, 'regular Holo keeps its artwork window');
      else if (coverage === 'border') assert.match(geometry.clipPath, /^inset\(2\.8% 4%/, rarity + ' covers the illustration card');
      else assert.equal(geometry.clipPath, 'none', rarity + ' cannot inherit an ordinary artwork rectangle');
      if (coverage === 'neutral') assert.equal(geometry.backgroundImage, 'none', 'ambiguous foil adds no invented shine');
      else assert.notEqual(geometry.backgroundImage, 'none');
      geometryCases.push({ rarity, category, preset: expected, clipPath: geometry.clipPath });
    }
    imageFile = 'data/card-image-cache/473d67356443dfce37867abd69cfe4bd.webp';
    assert.ok(fs.existsSync(imageFile), 'cached AZ’s Tranquility full-art reference is available');
    fixture = { ...printing, id: 'cc-international-chaos-rising:120:en', name: "AZ's Tranquility", number: '120', total: 86,
      set_id: 'cc-international-chaos-rising', set_name: 'Chaos Rising', rarity: 'Special Illustration Rare', category: 'trainer',
      source: 'UI fixture · CardCorpus artwork' };
    await page.goto(origin + '/cards/' + encodeURIComponent(fixture.id)); await mounted();
    assert.equal(await surface.getAttribute('data-preview-preset'), 'trainer');
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await rotator.hover({ position: { x: 35, y: 80 } });
      await page.waitForFunction(() => parseFloat(document.querySelector('.poke-holo').style.getPropertyValue('--card-opacity')) > .8);
      assert.equal(await surface.locator('.card__shine').evaluate(element => getComputedStyle(element).clipPath), 'none');
      await page.screenshot({ path: '.impeccable/review/poke-holo-full-art-' + width + '.png', fullPage: true });
    }
    broken = true;
    await page.goto(origin + '/cards/' + printing.id);
    await page.locator('.poke-holo-preview .missing-art').waitFor();
    assert.equal(await surface.count(), 0, 'failed image has a usable fallback');
    assert.equal(await page.evaluate(() => window.__holoFrames.size), 0);
    assert.ok(vendorRequests.includes('/vendor/poke-holo/poke-holo.css'));
    assert.deepEqual(errors, []);
    fs.writeFileSync('reports/browser-poke-holo.json', JSON.stringify({
      source: 'Built React 18 UI, intercepted HTTP catalog/price fixtures, real local reference image, Chromium synthetic pointer/touch; no physical foil/device evaluation',
      previewControlsRemoved: true, referenceCaptionRetained: true, screenReaderHelpRetained: true,
      automaticGeometryCases: geometryCases, fullArtArtwork: "AZ's Tranquility · Chaos Rising #120 · cached CardCorpus reference",
      previewDoesNotChangePrintingOrPrice: true, variantUpdatesAutomaticPreset: true, pointerAndKeyboard: true, reducedMotion: true,
      synthesizedTouchHorizontalAndVertical: true, pointerCancelRecovery: true, hiddenAndUnmountCleanup: true,
      listingImageUnchanged: true, otherRoutesWithoutEffect: true, imageFailureFallback: true,
      responsiveWidths: [1440, 1024, 768, 390, 320], errors,
    }, null, 2) + '\n');
    console.log('Poke-Holo browser passed: full-art/illustration/regular/unknown automatic geometry, preview controls removed, price isolation, route/input/reduced-motion/cleanup, image failure and responsive detail.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
