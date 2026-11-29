const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

// Built UI with intercepted HTTP/WS and Chrome fake camera; no AI accuracy claim.
const origin = 'http://127.0.0.1:5173';
const root = path.resolve('dist');
const card = (id, name) => ({ id, name, number: id.slice(-1), set_id: 'retained-fixture',
  set_name: 'Retained UI fixture', language: 'en', rarity: 'Rare', image: '/retained-fixture.jpg',
  source: 'UI fixture', variants: [{ id: 'normal', label: 'Normal' }, { id: 'reverse-holo', label: 'Reverse Holo' }],
  reference_price: null });
const a = card('retained-a', 'Retained A'), b = card('retained-b', 'Retained B');
const c = card('retained-c', 'Retained C'), corrected = card('retained-d', 'Corrected retained card');
const track = (id, printing, overrides = {}) => ({ track_id: id, generation: 'retained-generation-1',
  box: [.2, .12, .7, .88], confidence: .94, status: 'confirmed', votes: 2, consensus_required: 2,
  quality: { usable: true, reasons: [] }, candidates: [{ card_id: printing.id, card: printing, similarity: .94 }],
  ...overrides });

(async () => {
  assert.ok(fs.existsSync(path.join(root, 'index.html')), 'run npm run build first');
  const browser = await playwright.chromium.launch({ headless: true,
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    const context = await browser.newContext({ permissions: ['camera'], acceptDownloads: true,
      viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage(), errors = [], records = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.__retainedStreams = [];
      const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async constraints => {
        const stream = await getMedia(constraints); window.__retainedStreams.push(stream); return stream;
      };
    });
    await page.route(origin + '/**', async route => {
      const request = route.request(), pathname = new URL(request.url()).pathname;
      if (pathname.startsWith('/api/v1/')) {
        if (pathname === '/api/v1/scan/record') {
          records.push(request.postDataJSON());
          return route.fulfill({ json: { variant: null, variant_label: 'Chưa xác minh', quote: null } });
        }
        return route.fulfill({ json: pathname.endsWith('/live/status')
          ? { active: 'retained-fixture', models: [{ id: 'retained-fixture', model: 'UI fixture' }] }
          : pathname.endsWith('/me') ? { registered: false, display_name: null, role: 'visitor' }
          : pathname.endsWith('/session') ? {}
          : pathname.endsWith('/prices/batch') ? [] : { items: [corrected] } });
      }
      if (pathname === '/retained-fixture.jpg') return route.fulfill({ path: path.resolve('data/evaluation/camera-scene.jpg') });
      const target = pathname === '/scan' ? path.join(root, 'index.html') : path.resolve(root, '.' + pathname);
      if (target.startsWith(root + path.sep) && fs.existsSync(target) && fs.statSync(target).isFile())
        return route.fulfill({ path: target });
      return route.fulfill({ status: 404 });
    });
    let wire, stamp, current = [], frames = 0, revision = 0, cleared = 0;
    const send = (payload, configuration = stamp) => wire.send(JSON.stringify({ ...configuration, ...payload }));
    const sendFrame = (tracks = current, configuration = stamp, priorityTrackId = null) => send({ type: 'frame', tracks, priority_track_id: priorityTrackId,
      timing_ms: { detect_track: 1 }, suggested_interval_ms: 80 }, configuration);
    await page.routeWebSocket('**/api/v1/ws/scan', ws => {
      wire = ws;
      ws.onMessage(message => {
        if (typeof message !== 'string') { frames++; sendFrame(); return; }
        const request = JSON.parse(message);
        if (request.type === 'clear_evidence') cleared++;
        if (request.type === 'configure') {
          stamp = { configuration_id: request.configuration_id, configuration_revision: ++revision };
          send({ type: 'configured', pose_model: null });
        }
      });
    });
    const panel = page.locator('.recognition-panel'), entries = page.locator('.session-cards>div');
    const expectCard = name => panel.getByRole('heading', { name, exact: true }).waitFor();
    const next = (tracks, priorityTrackId) => { current = tracks; sendFrame(tracks, stamp, priorityTrackId); };
    const repeat = async () => {
      const before = frames, deadline = Date.now() + 5000;
      while (frames < before + 3) {
        assert.ok(Date.now() < deadline, 'camera keeps sending bounded frames');
        await new Promise(resolve => setTimeout(resolve, 30));
      }
    };
    const noLiveBoxes = () => page.waitForFunction(() => document.querySelectorAll('.tracking-box').length === 0);
    const save = () => panel.getByRole('button', { name: /Xác nhận và lưu vào phiên|Cập nhật thẻ trong phiên/ }).click();
    await page.goto(origin + '/scan');
    await page.locator('#scan-mode').selectOption('continuous');
    await page.waitForFunction(() => !document.querySelector('.camera-start')?.disabled);
    await page.getByRole('button', { name: 'Cài đặt camera', exact: true }).click();
    await page.getByLabel('Tự động thêm vào hệ thống & lấy giá online', { exact: true }).uncheck();
    await page.locator('.camera-start').click();
    await page.getByText('Đang quét', { exact: true }).waitFor();

    next([track('unknown', a, { status: 'unknown', candidates: [], ocr: { name: 'Unverified OCR', number: '007' } })]);
    await expectCard('Unverified OCR');
    assert.equal(await panel.getByRole('button', { name: 'Lưu OCR chưa định danh', exact: true }).isVisible(), true);
    assert.equal(await entries.count(), 0);
    next([track('priority-1', a), track('priority-2', b)], 'priority-2'); await expectCard(b.name);
    next([track('pending-1', a, { status: 'stabilizing', votes: 1 }), track('pending-2', b, { status: 'stabilizing', votes: 1 })]);
    await panel.getByRole('button', { name: '#pending-2 ' + b.name, exact: true }).click(); await expectCard(b.name);
    next([track('pending-1', a), track('pending-2', b)]); await repeat(); await expectCard(b.name);
    next([track('1', a)]); await expectCard(a.name);
    next([]); await noLiveBoxes(); await expectCard(a.name);
    assert.match(await panel.innerText(), /Thẻ gần nhất|Kết quả gần nhất/);
    for (const overrides of [
      { status: 'unknown' }, { status: 'stabilizing', votes: 1 },
      { status: 'confirmed', quality: { usable: false, reasons: ['blur'] } },
    ]) {
      next([track('2', b, overrides)]); await repeat(); await expectCard(a.name);
    }
    next([track('2', b)]); await expectCard(b.name);
    next([track('1', a), track('2', b)]); await repeat(); await expectCard(b.name);
    await panel.getByRole('button', { name: '#1 ' + a.name, exact: true }).click(); await expectCard(a.name);
    await panel.getByRole('button', { name: '#2 ' + b.name, exact: true }).click(); await expectCard(b.name);
    const recycled = track('2', c, { generation: 'retained-generation-2' });
    next([recycled]); await expectCard(c.name);

    const captured = { image: 'data:image/jpeg;base64,' + fs.readFileSync('data/evaluation/camera-scene.jpg').toString('base64'),
      sequence: 7, width: 576, height: 432, card_id: c.id, sharpness: 50,
      quadrilateral: [[.1,.1],[.9,.1],[.9,.9],[.1,.9]],
      corner_sources: ['detected','detected','detected','detected'], corner_confidences: [1,1,1,1],
      measurement_scope: 'single_frame', centering: { status: 'uncertain_corners' } };
    recycled.evidence_sequence = captured.sequence;
    const identity = { type: 'identity', track_id: recycled.track_id, generation: recycled.generation,
      status: 'confirmed', candidates: recycled.candidates, votes: 2, evidence: captured };
    send(identity); await panel.locator('.capture-review').waitFor();
    assert.equal(await entries.count(), 0, 'retention does not turn auto-add back on');
    next([]); await noLiveBoxes(); await expectCard(c.name);
    await page.getByRole('button', { name: 'Xóa ảnh phiên', exact: true }).click();
    await repeat();
    assert.equal(await panel.locator('.capture-review').count(), 0);
    assert.equal(cleared, 1);
    send(identity); next([recycled]); send(identity); await repeat();
    assert.equal(await page.locator('.capture-review').count(), 0, 'late evidence cannot restore a cleared retained image');

    next([]); await noLiveBoxes();
    await save(); await page.waitForFunction(() => document.querySelectorAll('.session-cards>div').length === 1);
    assert.match(await entries.first().innerText(), /Retained C/);
    await panel.locator('.printing-correction summary').click();
    await panel.getByLabel('Tìm bản in khác trong catalog', { exact: true }).fill('Corrected');
    await panel.locator('.manual-matches button').click(); await expectCard(corrected.name);
    await panel.getByLabel('Biến thể bản in', { exact: true }).selectOption('reverse-holo');
    await save();
    next([recycled]); await repeat(); await expectCard(corrected.name);
    assert.equal(await panel.getByLabel('Biến thể bản in', { exact: true }).inputValue(), 'reverse-holo');
    assert.equal(await entries.count(), 1, 'old AI printing does not undo the correction or add another row');

    next([track('1', a), recycled]); await repeat();
    await panel.getByRole('button', { name: '#1 ' + a.name, exact: true }).click(); await expectCard(a.name);
    await panel.getByRole('button', { name: '#2 ' + c.name, exact: true }).click(); await expectCard(corrected.name);
    assert.equal(await panel.getByLabel('Biến thể bản in', { exact: true }).inputValue(), 'reverse-holo',
      'returning to a corrected track preserves its saved variant');
    await panel.getByLabel('Biến thể bản in', { exact: true }).selectOption('');
    assert.equal(await panel.getByLabel('Biến thể bản in', { exact: true }).inputValue(), '',
      'a saved variant can still be deliberately cleared');
    await save();
    await panel.getByLabel('Biến thể bản in', { exact: true }).selectOption('reverse-holo'); await save();

    const oldStamp = { ...stamp };
    current = [];
    await page.locator('.camera-settings input[type=range]').fill('0.6');
    await page.waitForFunction(() => document.querySelector('.connection-state')?.textContent.includes('Đang quét'));
    assert.ok(stamp.configuration_id > oldStamp.configuration_id);
    const stale = track('stale', card('stale-id', 'STALE RETAINED RESULT'));
    sendFrame([stale], oldStamp);
    send({ type: 'identity', track_id: 'stale', generation: stale.generation,
      status: 'confirmed', candidates: stale.candidates, votes: 99 }, oldStamp);
    sendFrame([stale], { ...stamp, configuration_revision: stamp.configuration_revision + 20 });
    await repeat(); await expectCard(corrected.name);
    assert.equal(await panel.getByRole('heading', { name: 'STALE RETAINED RESULT', exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Dừng camera', exact: true }).click();
    await noLiveBoxes(); await expectCard(corrected.name);
    await page.waitForFunction(() => window.__retainedStreams.every(stream => stream.getTracks().every(track => track.readyState === 'ended')));
    await page.locator('#scan-source').selectOption('image');
    await expectCard(corrected.name);
    await save();
    assert.doesNotMatch(await entries.first().innerText(), /Ảnh tĩnh lặp/);
    assert.equal(await entries.count(), 1, 'saving an expired retained track updates its original row');
    await entries.first().locator('.session-row-details>summary').click();
    assert.match(await entries.first().innerText(), /Corrected retained card.*Reverse Holo/s);
    assert.equal(records.length, 0, 'retained saving respects the current disabled automatic-price setting');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Xuất CSV', exact: true }).click();
    const csv = fs.readFileSync(await (await download).path(), 'utf8');
    assert.equal(csv.trim().split('\n').length, 2);
    assert.match(csv, /"retained-d".*"camera".*"reverse-holo"/);
    assert.doesNotMatch(csv, /"image"|still_image_repeated/);

    fs.mkdirSync('.impeccable/review', { recursive: true });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      if (width === 390) await page.locator('.scan-search-button').click();
      await panel.evaluate(element => element.scrollIntoView({ block: 'start' }));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no overflow at ' + width);
      assert.equal(await panel.getByRole('heading', { name: corrected.name, exact: true }).isVisible(), true);
      await page.screenshot({ path: '.impeccable/review/recognition-retained-' + width + '.png', fullPage: true });
    }
    assert.deepEqual(errors, []);
    fs.writeFileSync('reports/browser-recognition-retained.json', JSON.stringify({
      source: 'Built UI with intercepted HTTP/WS and Chrome fake camera; no AI inference or physical-camera evaluation',
      initialUnknownPreserved: true, emptyAndUnrecognizedFramesRetainCard: true, confirmedReplacement: true,
      repeatedOlderTrackDoesNotStealResult: true, explicitTrackSelection: true, recycledGeneration: true,
      simultaneousConfirmationKeepsManualSelection: true, simultaneousConfirmationPrefersPriority: true,
      autoAddDisabled: true, retainedCaptureClear: true, clearedCaptureCannotReturn: true,
      staleConfigurationFences: true, stopAndSourceChangeRetention: true, expiredTrackSaveAndCorrection: true,
      correctedVariantSurvivesTrackSelection: true, savedVariantCanBeCleared: true,
      originalSourceInCsv: true, desktopMobile: true, errors,
    }, null, 2) + '\n');
    console.log('Retained recognition UI passed: replacement, expiry, unknown/quality, selection, generation, capture privacy, configuration fences, source, correction, CSV, desktop/mobile.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
