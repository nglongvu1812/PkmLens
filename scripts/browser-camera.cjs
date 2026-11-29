const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const usePose = process.env.CAMERA_POSE !== '0';
let playwright;
try { playwright = require('playwright'); }
catch { playwright = require(process.env.PLAYWRIGHT_MODULE || 'D:/Project/CardLens/node_modules/playwright'); }

(async () => {
  const browser = await playwright.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: [
      '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
      '--use-file-for-fake-video-capture=' + path.resolve(process.env.CAMERA_FIXTURE || 'data/evaluation/camera.y4m'),
    ],
  });
  try {
    const context = await browser.newContext({ permissions: ['camera'], viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    const errors = [], frames = [], identities = [];
    let started = 0, firstTrackAt = null, firstNameAt = null, firstConfirmedAt = null;
    page.on('websocket', ws => ws.on('framereceived', event => {
      try {
        const value = JSON.parse(event.payload);
        if (value.type === 'frame') frames.push(value);
        if (value.type === 'identity') identities.push(value);
        const observed = Date.now(), tracks = value.type === 'frame' ? value.tracks : value.type === 'identity' ? [value] : [];
        if (value.type === 'frame' && tracks.length && firstTrackAt == null) firstTrackAt = observed;
        if (tracks.some(track => track.candidates?.[0]?.card) && firstNameAt == null) firstNameAt = observed;
        if (tracks.some(track => track.status === 'confirmed') && firstConfirmedAt == null) firstConfirmedAt = observed;
      } catch {}
    }));
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:5173/scan');
    await page.locator('#scan-mode').selectOption('continuous');
    await page.waitForFunction(() => !document.querySelector('.camera-start')?.disabled);
    await page.getByRole('button', { name: 'Cài đặt camera', exact: true }).click();
    const toggle = page.getByLabel('Pose keypoint quadrilateral (experimental)', { exact: true });
    assert.equal(await toggle.isChecked(), true);
    await toggle.setChecked(usePose);
    started = Date.now();
    await page.getByRole('button', { name: 'Bật camera để bắt đầu' }).click();
    await page.locator('.tracking-box').first().waitFor({ timeout: 30000 });
    try {
      await page.locator('.recognition-status.confirmed').waitFor({ timeout: Number(process.env.CAMERA_CONFIRM_TIMEOUT || 60000) });
    } catch (error) {
      const compact = track => ({ track_id: track.track_id, generation: track.generation, status: track.status,
        votes: track.votes, quality: track.quality, box: track.box, corner_sources: track.corner_sources,
        candidates: track.candidates?.slice(0, 2).map(candidate => ({ card_id: candidate.card_id,
          name: candidate.card?.name, similarity: candidate.similarity, evidence: candidate.evidence })) });
      fs.writeFileSync('reports/browser-camera-failure.json', JSON.stringify({ fixture: process.env.CAMERA_FIXTURE,
        frames: frames.slice(-20).map(frame => ({ sequence: frame.sequence, timing_ms: frame.timing_ms, tracks: frame.tracks.map(compact) })),
        identities: identities.map(compact), errors }, null, 2));
      await page.screenshot({ path: '.impeccable/review/camera-failure.png', fullPage: true });
      throw error;
    }
    const confirmationMs = Date.now() - started;
    await page.locator('.tracking-quadrilaterals circle').first().waitFor();
    assert.equal(await page.locator('.tracking-quadrilaterals g').first().locator('circle').count(), 4);
    assert.ok(frames.some(frame => frame.tracks.some(track => track.corner_confidences?.length === 4)));
    if (usePose) {
      assert.ok(frames.some(frame => frame.pose_model));
    }
    assert.equal(await page.locator('.recognition-panel>h3').innerText(), 'Charizard ex');
    const evidence = await page.locator('.recognition-evidence').innerText();
    assert.ok(evidence.includes('223'));
    await page.waitForFunction(() => document.querySelectorAll('.session-cards>div').length === 1);
    assert.equal(await page.locator('.candidate-options>button').first().isVisible(), false);
    await page.screenshot({path: '.impeccable/review/stage3-confirmed-' + (usePose ? 'pose' : 'bbox') + '.png', fullPage:true});
    await page.locator('.printing-correction summary').click();
    await page.locator('.candidate-options>button').nth(1).click();
    assert.equal(await page.locator('.recognition-status').innerText(), 'Bản in do bạn chọn');
    await page.locator('.candidate-options>button').first().click();
    await page.getByLabel('Tìm bản in khác trong catalog').fill('Blastoise');
    await page.locator('.manual-matches button').first().waitFor();
    const correctedName = await page.locator('.manual-matches button b').first().innerText();
    await page.locator('.manual-matches button').first().click();
    assert.equal(await page.locator('.recognition-panel>h3').innerText(), correctedName);
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('.recognition-panel>h3').innerText(), correctedName);
    assert.match(await page.locator('.session-cards').innerText(), new RegExp(correctedName));
    assert.equal(await page.locator('.session-cards>div').count(), 1);
    await page.locator('.candidate-options>button').first().click();
    await page.getByRole('button', { name: /Xác nhận và lưu vào phiên|Cập nhật thẻ trong phiên/ }).click();
    assert.equal(await page.locator('.session-cards>div').count(), 1);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: '.impeccable/review/live-camera' + (usePose ? '-pose' : '') + '.png', fullPage: true });
    const preview = await page.locator('.camera-topline').innerText();
    await page.getByRole('button', { name: 'Tạm dừng quét', exact: true }).click();
    await page.getByRole('button', { name: 'Tiếp tục quét', exact: true }).click();
    await page.getByRole('button', { name: 'Dừng camera', exact: true }).click();
    assert.equal(await page.locator('video').evaluate(video => video.srcObject === null), true);
    const dataset = 'data/datasets/cards-synthetic-v2';
    const scene = 'test-00002';
    const truth = fs.readFileSync(path.join(dataset, 'manifest.jsonl'), 'utf8').trim().split(/\r?\n/)
      .map(line => JSON.parse(line)).find(row => row.sample_id === scene).objects;
    await page.locator('#scan-source').selectOption('image');
    await page.locator('#scan-source-file').setInputFiles(path.join(dataset, 'images/test', scene + '.jpg'));
    const startIndex = frames.length;
    await page.locator('.camera-start').click();
    await page.waitForFunction(n => document.querySelectorAll('.tracking-quadrilaterals g').length === n, truth.length);
    await page.locator('.tracking-quadrilaterals g.recognized').nth(truth.length-1).waitFor({timeout: 90000});
    const tilted = frames.slice(startIndex).filter(frame => frame.tracks.length === truth.length);
    assert.ok(tilted.length >= 2);
    for (const { corners } of truth) {
      const keys = tilted.map(frame => {
        const matched = frame.tracks.find(track => corners.every(([x,y]) => track.quadrilateral.some(
          ([u,v]) => Math.hypot(x/frame.width-u, y/frame.height-v) < .05)));
        assert.ok(matched, 'Each tilted card outline must cover its four labeled corners');
        assert.equal(matched.corner_sources.length, 4);
        for (const [i, source] of matched.corner_sources.entries()) {
          if (source !== 'detected') assert.ok(matched.corner_confidences[i] < .5);
        }
        return matched.track_id;
      });
      assert.equal(new Set(keys).size, 1);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.equal(await page.locator('.tracking-quadrilaterals g').count(), truth.length);
    await page.screenshot({ path: '.impeccable/review/live-corners-mobile-' + (usePose ? 'pose' : 'bbox') + '.png', fullPage: true });
    await page.locator('.stop-camera').click();
    assert.deepEqual(errors, []);
    const durations = frames.slice(0, startIndex).map(frame => frame.timing_ms.detect_track).sort((a, b) => a - b);
    const percentile = p => durations[Math.max(0, Math.ceil(durations.length * p) - 1)];
    const report = {
      source: 'synthetic scene through fake camera; real YOLO inference', physicalCamera: false,
      fixture: process.env.CAMERA_FIXTURE || 'data/evaluation/camera.y4m',
      detector: usePose ? 'pose' : 'bbox', identity: 'Charizard ex, Obsidian Flames #223',
      verifiedConfirmation: identities.some(event => event.status === 'confirmed'),
      confirmationVotes: identities.find(event => event.status === 'confirmed')?.votes,
      confirmationMs, firstTrackMs: firstTrackAt == null ? null : firstTrackAt-started,
      firstNameMs: firstNameAt == null ? null : firstNameAt-started,
      nameToConfirmationMs: firstNameAt == null || firstConfirmedAt == null ? null : firstConfirmedAt-firstNameAt,
      firstIdentityTimingMs: identities[0]?.timing_ms ?? null,
      frames: startIndex, preview, tiltedFrames: tilted.length, tiltedCards: truth.length,
      processingMs: { p50: percentile(.5), p95: percentile(.95), includesColdStart: true },
      pauseResume: true, stoppedMedia: true, errors,
    };
    fs.writeFileSync(process.env.CAMERA_REPORT || 'reports/browser-camera-' + (usePose ? 'pose' : 'bbox') + '.json', JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
