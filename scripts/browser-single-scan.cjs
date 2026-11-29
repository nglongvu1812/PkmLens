const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

// Built UI, intercepted API/WS and Chrome fake camera; no recognition accuracy claim.
const origin = 'http://127.0.0.1:5173', root = path.resolve('dist');
const card = { id: 'single-a', name: 'Alakazam', number: '1', set_id: 'base1', set_name: 'Base Set', language: 'en',
  rarity: 'Rare', image: '/single-fixture.webp', source: 'UI fixture',
  variants: [{ id: 'normal', label: 'Normal' }, { id: 'reverse-holo', label: 'Reverse Holo' }],
  reference_price: { amount_vnd: 123000, variant: 'normal', condition: 'NM', source: 'UI fixture', source_at: '2026-11-20', price_stale: true } };
const other = { ...card, id: 'single-b', name: 'Mewtwo', number: '10', reference_price: null };
const corrected = { ...card, id: 'single-c', name: 'Nidoking', number: '11' };
const track = (id, printing = card, extra = {}) => ({ track_id: id, generation: 'single-generation',
  box: [.2,.1,.7,.9], confidence: .94, status: 'confirmed', votes: 2, consensus_required: 2,
  quality: { usable: true, reasons: [] }, candidates: [{ card_id: printing.id, card: printing, similarity: .94 }], ...extra });

(async () => {
  const browser = await playwright.chromium.launch({ headless: true,
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    const context = await browser.newContext({ permissions: ['camera'], viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage(), errors = [], records = [], commands = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.__singleStreams = [];
      const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async options => {
        const stream = await getMedia(options); window.__singleStreams.push(stream); return stream;
      };
    });
    await page.route(origin + '/**', async route => {
      const request = route.request(), pathname = new URL(request.url()).pathname;
      if (pathname.startsWith('/api/v1/')) {
        if (pathname.endsWith('/scan/record')) {
          records.push(request.postDataJSON());
          return route.fulfill({ json: { quote: null, variant: null, added_to_collection: false } });
        }
        if (pathname.endsWith('/prices/batch')) return route.fulfill({ json:
          request.postDataJSON().items[0].card_id === 'single-quote'
            ? [{ ...card.reference_price, amount_vnd: 456000 }] : [] });
        return route.fulfill({ json: pathname.endsWith('/live/status') ? { active: 'fixture', models: [{ id: 'fixture' }] }
          : pathname.endsWith('/me') ? { registered: false, role: 'visitor' }
          : pathname.endsWith('/session') ? {} : pathname.endsWith('/prices/batch') ? [] : { items: [corrected] } });
      }
      if (pathname === '/single-fixture.webp') return route.fulfill({ path: path.resolve('data/gallery/base1-1.webp') });
      const target = pathname === '/scan' ? path.join(root, 'index.html') : path.resolve(root, '.' + pathname);
      if (target.startsWith(root + path.sep) && fs.existsSync(target) && fs.statSync(target).isFile()) return route.fulfill({ path: target });
      return route.fulfill({ status: 404 });
    });
    let wire, stamp, current = [], frames = 0, paused = false;
    const send = value => wire.send(JSON.stringify({ ...stamp, ...value }));
    const frame = () => { frames++; send({ type: 'frame', tracks: current, suggested_interval_ms: 60, timing_ms: { detect_track: 1 } }); };
    await page.routeWebSocket('**/api/v1/ws/scan', ws => {
      wire = ws;
      ws.onMessage(message => {
        if (typeof message !== 'string') { if (!paused) frame(); return; }
        const command = JSON.parse(message); commands.push(command.type);
        if (command.type === 'configure') {
          paused = false; stamp = { configuration_id: command.configuration_id, configuration_revision: 1 };
          send({ type: 'configured', pose_model: null });
        }
        if (command.type === 'pause') paused = true;
        if (command.type === 'resume') paused = false;
      });
    });
    const dialog = page.getByRole('dialog', { name: 'Kiểm tra lá thẻ' });
    const entries = page.locator('.session-cards>div');
    const count = n => page.waitForFunction(n => document.querySelectorAll('.session-cards>div').length === n, n);
    const next = values => { current = values; frame(); };
    const settle = () => page.waitForTimeout(250);
    await page.goto(origin + '/scan');
    assert.equal(await page.locator('#scan-mode').inputValue(), 'continuous');
    await page.locator('#scan-mode').selectOption('single');
    await page.locator('.camera-start').click();
    await page.getByText('Đang quét', { exact: true }).waitFor();
    next([track('unknown', card, { status: 'unknown' }), track('blur', card, { quality: { usable: false, reasons: ['blur'] } })]);
    await settle(); assert.equal(await dialog.count(), 0); await count(0);
    const tentative=track('tentative',card,{status:'unknown',votes:0});
    tentative.candidates[0].evidence={name_match:true};
    next([tentative]);
    await page.getByRole('button', { name: 'Chọn thẻ #tentative' }).getByText(/Đang đối chiếu bản in/).waitFor();
    assert.equal(await dialog.count(),0); assert.equal(records.length,0,'A recognized name alone cannot confirm a printing');
    next([track('1')]); await dialog.waitFor();
    assert.match(await dialog.innerText(), /123.000/);
    assert.match(await dialog.innerText(), /UI fixture/);
    assert.match(await dialog.innerText(), /Giá\/tỷ giá bản lưu/);
    assert.match(await dialog.innerText(), /Biến thể thẻ chưa xác minh/);
    assert.equal(records.length, 0, 'opening the popup cannot save or record a scan');
    const beforeFrames = frames;
    const beforePreview = await page.locator('video').evaluate(video => video.currentTime);
    await settle();
    assert.equal(frames, beforeFrames, 'inference stops while reviewing');
    assert.ok(await page.locator('video').evaluate(video => video.currentTime) > beforePreview, 'camera stream stays warm');
    assert.ok(await page.evaluate(() => window.__singleStreams.every(s => s.getTracks().every(t => t.readyState === 'live'))));
    for (let i = 0; i < 16; i++) {
      await page.keyboard.press('Tab');
      assert.ok(await dialog.evaluate(node => node.contains(document.activeElement)), 'focus stays in modal');
    }
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: width < 400 ? 740 : 1000 });
      await dialog.getByRole('button', { name: 'Lưu & quét tiếp' }).scrollIntoViewIfNeeded();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const bounds = await dialog.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1);
      const saveBounds = await dialog.getByRole('button', { name: 'Lưu & quét tiếp' }).boundingBox();
      assert.ok(saveBounds.height >= 44, JSON.stringify({ width, bounds: saveBounds, style: await dialog.getByRole('button', { name: 'Lưu & quét tiếp' }).evaluate(node => ({ minHeight: getComputedStyle(node).minHeight, transform: getComputedStyle(node).transform })) }));
      fs.mkdirSync('.impeccable/review', { recursive: true });
      await page.screenshot({ path: '.impeccable/review/single-scan-' + width + '.png' });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    // Late results cannot replace the frozen review.
    next([track('late', other)]); await settle();
    assert.match(await dialog.innerText(), /Alakazam/);
    current = [track('1')];
    await dialog.getByRole('button', { name: 'Lưu & quét tiếp' }).click();
    await dialog.waitFor({ state: 'hidden' }); await count(1); await settle();
    assert.equal(records.length, 1); assert.equal(records[0].auto_added, false);
    assert.match(await entries.first().innerText(), /123.000/);
    assert.ok(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Tạm dừng quét'));
    // A fresh generation of the same printing still cannot reopen until the card is removed.
    next([track('churn')]); await settle(); assert.equal(await dialog.count(), 0);
    next([]); await page.waitForTimeout(900); next([]); await settle();
    next([track('1')]); await dialog.waitFor();
    await dialog.getByRole('button', { name: 'Lưu & quét tiếp' }).click();
    await count(2); await settle(); assert.equal(records.length, 2, 'an explicit second copy is a separate session row');
    next([track('2', other)]); await dialog.waitFor();
    await dialog.locator('.recognition-price').getByText('Chưa có giá', { exact: true }).waitFor();
    await dialog.getByRole('button', { name: 'Bỏ qua', exact: true }).click();
    await settle(); await count(2); assert.equal(records.length, 2);
    next([track('2', other)]); await settle(); assert.equal(await dialog.count(), 0);
    // Correction remains a draft until Save; missing variant price cannot block it.
    next([track('3')]); await dialog.waitFor();
    await dialog.locator('.printing-correction summary').click();
    await dialog.getByLabel('Tìm bản in khác trong catalog').fill('Nidoking');
    await dialog.getByLabel('Tìm bản in khác trong catalog').press('Enter');
    await settle(); assert.equal(records.length, 2, 'search Enter cannot confirm a draft');
    await dialog.locator('.manual-matches button').click();
    await count(2); assert.equal(records.length, 2);
    await dialog.getByLabel('Biến thể bản in').selectOption('reverse-holo');
    await dialog.locator('.recognition-price').getByText('Chưa có giá', { exact: true }).waitFor();
    await dialog.getByRole('button', { name: 'Lưu & quét tiếp' }).click(); await count(3); await settle();
    assert.equal(records[2].card_id, corrected.id); assert.equal(records[2].variant, 'reverse-holo');
    assert.match(await entries.last().innerText(), /Nidoking/);
    // Escape skips and resumes, with no write.
    next([track('4', other)]); await dialog.waitFor(); await page.keyboard.press('Escape');
    await settle(); await count(3); assert.equal(records.length, 3);
    // Scanner summaries omit reference quotes; fetch a read-only quote without selecting a variant or recording a scan.
    next([track('quote', { ...other, id: 'single-quote' })]); await dialog.waitFor();
    await dialog.locator('.recognition-price').getByText(/456.000/).waitFor();
    assert.equal(await dialog.getByLabel('Biến thể bản in').inputValue(), '');
    assert.match(await dialog.locator('.recognition-price').innerText(), /Biến thể thẻ chưa xác minh/);
    assert.equal(records.length, 3);
    await dialog.getByRole('button', { name: 'Bỏ qua', exact: true }).click(); await settle();
    await page.locator('#scan-mode').selectOption('continuous');
    next([track('5', corrected)]); await count(3); // Existing printing goes to the old duplicate queue.
    await page.locator('.session-duplicates').getByRole('button', { name: 'Thêm bản nữa', exact: true }).click(); await count(4);
    assert.equal(await dialog.count(), 0);
    await page.locator('#scan-mode').selectOption('single');
    next([track('6')]); await dialog.waitFor();
    wire.close();
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => window.__singleStreams.every(s => s.getTracks().every(t => t.readyState === 'ended')));
    assert.equal(await page.evaluate(() => document.body.style.overflow), '');
    assert.deepEqual(errors, []);
    fs.writeFileSync('reports/browser-single-scan.json', JSON.stringify({ physicalCamera: false,
      source: 'Built UI with mocked API/WS and fake camera; not AI accuracy evidence',
      singleOptional: true, pauseResume: commands, focusTrap: true, responsiveWidths: [1440,768,390,320],
      explicitSave: true, noRepeatOnTrackChurn: true, sameTrackSecondCopy: true, correctionDraft: true,
      noPriceFallback: true, continuousDuplicates: true, socketCleanup: true, errors }, null, 2));
    console.log('Single-card scan UI passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
