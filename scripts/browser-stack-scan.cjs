const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

// Built UI, intercepted API/WS and Chrome fake camera. This checks session behavior, not AI accuracy.
const origin = 'http://127.0.0.1:5173';
const root = path.resolve('dist');
const card = { id: 'stack-a', name: 'Alakazam', number: '1', set_id: 'base1', set_name: 'Base Set',
  language: 'en', rarity: 'Rare', image: '/fixture.webp', source: 'UI fixture',
  variants: [{ id: 'normal', label: 'Normal' }, { id: 'reverse-holo', label: 'Reverse Holo' }], reference_price: null };
const other = { ...card, id: 'stack-b', name: 'Charizard', number: '4' };
const track = (id, printing = card, overrides = {}) => ({
  track_id: id, generation: 'stack-fixture', box: [.2,.1,.7,.9], confidence: .95,
  status: 'confirmed', votes: 2, consensus_required: 2, quality: { usable: true, reasons: [] },
  candidates: [{ card_id: printing.id, card: printing, similarity: .94 }], ...overrides,
});
(async () => {
  const browser = await playwright.chromium.launch({ headless: true,
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    const context = await browser.newContext({ permissions: ['camera'], acceptDownloads: true, viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    const errors = [], records = [];
    let holdPrices = false;
    const heldPrices = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.__stack = { contexts: [], beeps: 0, streams: [] };
      const Base = window.AudioContext;
      window.AudioContext = class extends Base {
        constructor(...args) {
          super(...args); window.__stack.contexts.push(this);
          const create = this.createOscillator.bind(this);
          this.createOscillator = () => {
            const oscillator = create(), start = oscillator.start.bind(oscillator);
            oscillator.start = (...values) => { window.__stack.beeps++; start(...values); };
            return oscillator;
          };
        }
      };
      const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async options => {
        const stream = await getMedia(options); window.__stack.streams.push(stream); return stream;
      };
    });
    await page.route(origin + '/**', async route => {
      const request = route.request(), pathname = new URL(request.url()).pathname;
      if (pathname.startsWith('/api/v1/')) {
        if (pathname === '/api/v1/scan/record') {
          records.push(request.postDataJSON());
          const reply = () => route.fulfill({ json: { variant: 'normal', variant_label: 'Normal',
            quote: { amount_vnd: 123000, source: 'UI fixture' }, added_to_collection: false } });
          if (holdPrices) { heldPrices.push(reply); return; }
          return reply();
        }
        return route.fulfill({ json: pathname.endsWith('/live/status')
          ? { active: 'fixture', models: [{ id: 'fixture', model: 'UI fixture' }] }
          : pathname.endsWith('/me') ? { registered: false, display_name: null, role: 'visitor' }
          : pathname.endsWith('/session') ? {}
          : pathname.endsWith('/prices/batch') ? [] : { items: [other] } });
      }
      if (pathname === '/fixture.webp') return route.fulfill({ path: path.resolve('data/gallery/base1-1.webp') });
      const target = pathname === '/scan' ? path.join(root, 'index.html') : path.resolve(root, '.' + pathname);
      if (target.startsWith(root + path.sep) && fs.existsSync(target) && fs.statSync(target).isFile()) return route.fulfill({ path: target });
      return route.fulfill({ status: 404 });
    });
    let wire, stamp, current = [], frames = 0;
    const send = payload => wire.send(JSON.stringify({ ...stamp, ...payload }));
    const sendFrame = () => { frames++; send({ type: 'frame', tracks: current, timing_ms: { detect_track: 1 }, suggested_interval_ms: 80 }); };
    await page.routeWebSocket('**/api/v1/ws/scan', ws => {
      wire = ws;
      ws.onMessage(message => {
        if (typeof message !== 'string') { sendFrame(); return; }
        const request = JSON.parse(message);
        if (request.type === 'configure') {
          stamp = { configuration_id: request.configuration_id, configuration_revision: 1 };
          send({ type: 'configured', pose_model: null });
        }
      });
    });
    const entries = page.locator('.session-cards>div');
    const duplicates = page.locator('.session-duplicates>div');
    const panel = page.locator('.recognition-panel');
    const count = async (n, pending = 0) => {
      await page.waitForFunction(([n,p]) => document.querySelectorAll('.session-cards>div').length === n
        && document.querySelectorAll('.session-duplicates>div').length === p, [n,pending]).catch(async error => {
          error.message += '\n' + JSON.stringify({ expected: [n,pending], rows: await entries.allTextContents(),
            pending: await duplicates.allTextContents(), mode: await page.locator('#scan-mode').inputValue(), records });
          throw error;
        });
    };
    const next = tracks => { current = tracks; sendFrame(); };
    const repeat = async () => { const before = frames;
      await new Promise((resolve,reject) => {
        const deadline = Date.now() + 5000;
        const check = () => frames >= before + 3 ? resolve() : Date.now() > deadline ? reject(Error('No continuous frames')) : setTimeout(check, 30);
        check();
      });
    };
    await page.goto(origin + '/scan');
    await page.locator('#scan-mode').selectOption('continuous');
    await page.locator('.camera-start').click();
    await page.getByText('Đang quét', { exact: true }).waitFor();
    next([track('unknown', card, { status: 'unknown' }), track('blurred', other, { quality: { usable: false, reasons: ['blur'] } })]);
    await repeat(); await count(0);
    assert.equal(records.length, 0);
    next([track('1')]); await count(1);
    await page.waitForFunction(() => window.__stack.beeps === 1);
    await repeat(); await count(1);
    assert.equal(records.length, 1);
    assert.equal(await page.evaluate(() => window.__stack.beeps), 1, 'no repeated notification per frame');
    // Reappearing printing with a new track is pending, not counted or recorded.
    next([track('2')]); await count(1,1); await repeat();
    assert.equal(records.length, 1);
    assert.equal(await page.evaluate(() => window.__stack.beeps), 1);
    await page.getByRole('button', { name: 'Bỏ qua', exact: true }).click();
    await count(1); await repeat(); await count(1);
    await page.getByRole('button', { name: 'Hoàn tác thao tác cuối' }).click(); await count(0);
    await repeat(); await count(0);
    // Restore by explicit confirmation; continuous frames cannot undo a deliberate removal.
    await panel.getByRole('button', { name: 'Xác nhận và lưu vào phiên' }).click(); await count(1);
    await repeat();
    next([track('3')]); await count(1,1);
    await page.locator('.session-duplicates').getByRole('button', { name: 'Thêm bản nữa', exact: true }).click();
    await count(2);
    await page.waitForFunction(() => window.__stack.beeps === 3);
    assert.match(await page.locator('.scan-session h2').innerText(), /2 lá/);
    assert.match(await page.locator('.scan-session').innerText(), /1 bản in đã định danh/);
    // Muting applies to subsequent automatic additions.
    await page.getByLabel('Âm báo khi thêm thẻ').uncheck();
    next([track('4', other), track('5'), track('6')]); await count(3,2);
    await repeat();
    assert.equal(await page.evaluate(() => window.__stack.beeps), 3);
    assert.equal(records.length, 4);
    assert.match(await page.locator('.scan-session').innerText(), /2 bản in đã định danh/);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      if (width === 390) await page.locator('.scan-session-summary').click();
      await page.locator('.session-duplicates').scrollIntoViewIfNeeded();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const bounds = await page.locator('.session-duplicates').getByRole('button', { name: 'Thêm bản nữa', exact: true }).first().boundingBox();
      assert.ok(bounds.height >= 44);
      fs.mkdirSync('.impeccable/review', { recursive: true });
      await page.screenshot({ path: '.impeccable/review/stack-scan-' + width + '.png' });
      if (width === 390) await page.locator('.scan-review-top').getByRole('button', { name: 'Quét tiếp', exact: true }).click();
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    // Clear photos also reaches the pending duplicate queue.
    const pendingTrack = current[1];
    send({ type: 'identity', track_id: pendingTrack.track_id, generation: pendingTrack.generation,
      status: 'confirmed', candidates: pendingTrack.candidates, votes: 2, evidence: {
        image: 'data:image/jpeg;base64,' + fs.readFileSync('data/evaluation/camera-scene.jpg').toString('base64'),
        sequence: 1, width: 576, height: 432, card_id: card.id, sharpness: 50,
        quadrilateral: [[.1,.1],[.9,.1],[.9,.9],[.1,.9]],
        corner_sources: ['detected','detected','detected','detected'], corner_confidences: [1,1,1,1],
        measurement_scope: 'single_frame', centering: { status: 'uncertain_corners' },
      } });
    await page.getByRole('button', { name: 'Xóa ảnh phiên', exact: true }).click();
    // Pending choices survive stopping; stop closes media and audio.
    await page.getByRole('button', { name: 'Dừng camera', exact: true }).click();
    await count(3,2);
    await page.waitForFunction(() => window.__stack.contexts.every(c => c.state === 'closed')
      && window.__stack.streams.every(s => s.getTracks().every(t => t.readyState === 'ended')));
    await page.locator('.session-duplicates').getByRole('button', { name: 'Thêm bản nữa', exact: true }).first().click(); await count(4,1);
    await page.getByRole('button', { name: 'Bỏ qua', exact: true }).click(); await count(4);
    assert.equal(await page.locator('.capture-review').count(), 0);
    // Correction works after the live track has gone; it replaces exactly one entry.
    await entries.first().getByRole('button', { name: 'Sửa bản in', exact: true }).click();
    await panel.getByRole('heading', { name: 'Sửa thẻ trong phiên' }).waitFor();
    await panel.locator('.printing-correction summary').click();
    await panel.getByLabel('Tìm bản in khác trong catalog').fill('Charizard');
    await panel.locator('.manual-matches button').click();
    await count(4);
    assert.match(await entries.first().innerText(), /Charizard/);
    assert.match(await entries.nth(1).innerText(), /Alakazam/);
    await page.getByRole('button', { name: 'Hoàn tác thao tác cuối' }).click();
    await panel.getByRole('heading', { name: 'Alakazam', exact: true }).waitFor();
    await panel.locator('.printing-correction summary').click();
    await panel.getByLabel('Tìm bản in khác trong catalog').fill('Charizard');
    await panel.locator('.manual-matches button').click();
    await panel.getByLabel('Biến thể bản in', { exact: true }).selectOption('reverse-holo');
    await panel.getByRole('button', { name: 'Cập nhật thẻ trong phiên' }).click();
    await entries.first().locator('.session-row-details>summary').click();
    assert.match(await entries.first().innerText(), /Reverse Holo/);
    await panel.getByRole('button', { name: 'Xong', exact: true }).click();
    await entries.first().getByRole('button', { name: 'Sửa bản in', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.recognition-panel select')?.value === 'reverse-holo');
    await panel.getByRole('button', { name: 'Xong', exact: true }).click();
    // Undo/delete counts and CSV retain one physical copy per row.
    await entries.last().getByRole('button', { name: /Xóa .* khỏi phiên/ }).click(); await count(3);
    await page.getByRole('button', { name: 'Hoàn tác thao tác cuối' }).click(); await count(4);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Xuất CSV' }).click();
    const csv = fs.readFileSync(await (await download).path(), 'utf8');
    assert.equal(csv.trim().split('\n').length, 5);
    assert.match(csv, /reverse-holo/);
    // A delayed quote must not overwrite a correction/undo after the same card/variant was restored.
    holdPrices = true;
    current = [];
    await page.locator('.camera-start').click();
    await page.getByText('Đang quét', { exact: true }).waitFor();
    next([track('7', { ...card, id: 'stack-c', name: 'Delayed quote' })]); await count(5);
    await entries.last().getByRole('button', { name: 'Sửa bản in' }).click();
    await panel.getByLabel('Biến thể bản in', { exact: true }).selectOption('reverse-holo');
    await panel.getByRole('button', { name: 'Cập nhật thẻ trong phiên' }).click();
    await page.getByRole('button', { name: 'Hoàn tác thao tác cuối' }).click();
    await page.waitForFunction(() => document.querySelector('.recognition-panel select')?.value === '');
    await Promise.all(heldPrices.splice(0).map(reply => reply()));
    await repeat();
    assert.doesNotMatch(await entries.last().innerText(), /123.000/);
    await page.getByRole('button', { name: 'Dừng camera', exact: true }).click();

    await page.reload();
    await page.locator('#scan-mode').selectOption('continuous');
    await page.waitForFunction(() => !document.querySelector('.camera-start')?.disabled);
    await page.evaluate(() => { window.AudioContext = class { constructor() { throw Error('Audio blocked fixture'); } }; });
    await page.locator('.camera-start').click();
    await count(1);
    await page.getByText('Trình duyệt chưa phát được âm. Vẫn có thông báo bằng chữ.').waitFor();
    await page.getByRole('button', { name: 'Dừng camera', exact: true }).click();
    assert.deepEqual(errors, []);
    fs.writeFileSync('reports/browser-stack-scan.json', JSON.stringify({
      source: 'Built UI with intercepted HTTP/WS and fake camera; no AI inference or physical-camera evaluation',
      unknownAndQualityAbstention: true, explicitUndoNotReadded: true, repeatedFrames: true, duplicateSkip: true, duplicateAdd: true, simultaneousDuplicates: true,
      mutedAudio: true, blockedAudioFallback: true, pendingCapturesCleared: true, audioAndCameraCleanup: true, reviewAfterStop: true, printingCorrection: true,
      variantRestored: true, undo: true, csv: true, staleQuoteFence: true, desktopMobile: true, errors,
    }, null, 2) + '\n');
    console.log('Stack scan UI passed: count, duplicates, audio/mute/cleanup, correction after stop, undo/CSV, stale quotes, desktop/mobile.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
