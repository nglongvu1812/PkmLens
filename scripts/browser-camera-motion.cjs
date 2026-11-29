const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

// Synthetic 60-FPS preview with delayed fixture detections; this tests UI tracking, not AI accuracy.
const origin = 'http://127.0.0.1:5173';
const root = path.resolve(process.env.MOTION_DIST || 'dist');
const baseline = process.env.MOTION_BASELINE === '1';
const shake = process.env.MOTION_SHAKE === '1';
(async () => {
  const browser = await playwright.chromium.launch({ headless: true,
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const replies = new Set();
  let closing = false;
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(({ shake }) => {
      const state = window.__motion = { captures: [], samples: [], streams: [], frames: 0, presentedFrames: 0,
        blank: false, x: 200, y: 100, width: 150, height: 210, anchor: 0, stop: false };
      const probe = document.createElement('canvas'); probe.width = 320; probe.height = 240;
      const probeContext = probe.getContext('2d', { willReadFrequently: true });
      const locateCard = source => {
        probeContext.drawImage(source, 0, 0, probe.width, probe.height);
        const data = probeContext.getImageData(0,0,probe.width,probe.height).data;
        let left = probe.width, top = probe.height, right = -1, bottom = -1;
        for (let y = 0; y < probe.height; y++) for (let x = 0; x < probe.width; x++) {
          const i = (y*probe.width+x)*4;
          if (Math.abs(data[i]-82)+Math.abs(data[i+1]-96)+Math.abs(data[i+2]-85) <= 35) continue;
          left = Math.min(left,x); top = Math.min(top,y); right = Math.max(right,x); bottom = Math.max(bottom,y);
        }
        return right < left ? null : [left/probe.width,top/probe.height,(right+1)/probe.width,(bottom+1)/probe.height];
      };
      let lastBox = null;
      const toBlob = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (...args) {
        if (this.width === 640 && this.height === 480) state.captures.push({
          box: lastBox = locateCard(this) || lastBox,
          time: performance.now(),
        });
        return toBlob.apply(this, args);
      };
      navigator.mediaDevices.getUserMedia = async () => {
        const art = new Image(); art.src = '/fixture.webp'; await art.decode();
        const source = document.createElement('canvas'); source.width = 640; source.height = 480;
        const ctx = source.getContext('2d');
        const start = performance.now();
        const draw = now => {
          if (state.stop) return;
          const elapsed = (now - start) / 1000;
          state.x = 220 + 80 * Math.sin(elapsed * 1.8); state.y = 120 + 35 * Math.sin(elapsed * 1.3);
          if (shake) { state.x += Math.floor(elapsed*6)%2 ? 20 : -20; state.y += Math.floor(elapsed*6)%2 ? 10 : -10; }
          ctx.fillStyle = '#526055'; ctx.fillRect(0, 0, 640, 480);
          if (!state.blank) ctx.drawImage(art, state.x, state.y, state.width, state.height);
          state.frames++;
          requestAnimationFrame(draw);
        };
        draw(performance.now());
        const stream = source.captureStream(60); state.streams.push(stream); return stream;
      };
      const sample = () => {
        const box = document.querySelector('.tracking-box');
        const stage = document.querySelector('.camera-viewport');
        if (box && stage) {
          const bounds = box.getBoundingClientRect(), area = stage.getBoundingClientRect();
          const visible = getComputedStyle(box).visibility !== 'hidden' && getComputedStyle(box).display !== 'none';
          const video = document.querySelector('video'), observed = video?.readyState >= 2 ? locateCard(video) : null;
          state.samples.push({ time: performance.now(), anchor: state.anchor,
            left: (bounds.left - area.left) / area.width,
            error: observed ? Math.abs((bounds.left - area.left) / area.width - observed[0]) : null,
            visible, flow: box.dataset.motionState });
        }
        if (!state.stop) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    }, { shake });
    await page.route(origin + '/**', async route => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname.startsWith('/api/v1/')) return route.fulfill({ json: pathname.endsWith('/live/status')
        ? { active: 'fixture', models: [{ id: 'fixture', model: 'UI motion fixture' }] }
        : pathname.endsWith('/me') ? { registered: false, display_name: null, role: 'visitor' }
        : pathname.endsWith('/session') ? {} : pathname.endsWith('/prices/batch') ? [] : { items: [] } });
      if (pathname === '/fixture.webp') return route.fulfill({ path: path.resolve('data/gallery/base1-1.webp') });
      const target = pathname === '/scan' ? path.join(root, 'index.html') : path.resolve(root, '.' + pathname);
      if (target.startsWith(root + path.sep) && fs.existsSync(target) && fs.statSync(target).isFile()) return route.fulfill({ path: target });
      return route.fulfill({ status: 404 });
    });
    let wire, stamp, holding = false, frameCount = 0, revision = 0;
    await page.routeWebSocket('**/api/v1/ws/scan', ws => {
      wire = ws;
      ws.onMessage(async message => {
        if (typeof message === 'string') {
          const request = JSON.parse(message);
          if (request.type === 'configure') {
            stamp = { configuration_id: request.configuration_id, configuration_revision: ++revision };
            ws.send(JSON.stringify({ ...stamp, type: 'configured', pose_model: null }));
          }
          return;
        }
        const capture = await page.evaluate(() => window.__motion.captures.shift());
        if (holding || !capture) return;
        const accepted = { ...stamp };
        const reply = setTimeout(async () => {
          replies.delete(reply);
          if (closing) return;
          try {
          frameCount++;
          await page.evaluate(() => window.__motion.anchor++);
          const [x1, y1, x2, y2] = capture.box;
          ws.send(JSON.stringify({ ...accepted, type: 'frame', sequence: frameCount, width: 640, height: 480,
            timing_ms: { detect_track: 180 }, suggested_interval_ms: 180, tracks: [{
              track_id: '1', generation: 'motion', box: capture.box,
              quadrilateral: [[x1,y1],[x2,y1],[x2,y2],[x1,y2]],
              corner_sources: ['detected','detected','detected','detected'], corner_confidences: [.95,.95,.95,.95],
              confidence: .95, status: 'reading', candidates: [], votes: 0,
              quality: { usable: true, reasons: [] },
            }] }));
          } catch (error) { if (!closing) errors.push(error.message); }
        }, 180);
        replies.add(reply);
      });
    });
    await page.goto(origin + '/scan');
    await page.locator('#scan-mode').selectOption('continuous');
    await page.waitForFunction(() => !document.querySelector('.camera-start')?.disabled);
    await page.locator('.camera-start').click();
    await page.locator('.tracking-box').waitFor({ state: 'attached' });
    await page.evaluate(() => {
      const video = document.querySelector('video');
      const count = () => { window.__motion.presentedFrames++; if (!window.__motion.stop) video.requestVideoFrameCallback(count); };
      video.requestVideoFrameCallback(count);
      window.__motion.samples = [];
    });
    const measuredFrameStart = frameCount;
    await page.waitForTimeout(3200);
    const measured = await page.evaluate(() => ({ samples: window.__motion.samples, previewFrames: window.__motion.presentedFrames }));
    const valid = measured.samples.filter(sample => sample.visible && sample.error != null);
    const motionSteps = valid.filter((sample, index) => index && sample.anchor === valid[index-1].anchor
      && Math.abs(sample.left - valid[index-1].left) > .0003).length;
    const sortedErrors = valid.map(sample => sample.error).sort((a,b) => a-b);
    const p95Error = sortedErrors[Math.max(0, Math.ceil(sortedErrors.length * .95)-1)];
    const report = { source: 'synthetic canvas captureStream(60), delayed fixture detections', physicalCamera: false, shake,
      reference: 'card bounds measured from actual uploaded and presented video pixels', measuredDurationMs: 3200,
      aiAccuracyMeasured: false, previewFrames: measured.previewFrames, detectorFrames: frameCount-measuredFrameStart,
      samples: measured.samples.length, visibleSamples: valid.length, visibleFraction: valid.length / measured.samples.length,
      motionStepsBetweenDetections: motionSteps, p95NormalizedPositionError: p95Error };
    if (shake) {
      await page.waitForFunction(() => document.querySelector('.tracking-box')?.dataset.motionState === 'flow');
      holding = true;
      for (const timer of replies) clearTimeout(timer);
      replies.clear();
      const anchors = await page.evaluate(() => window.__motion.anchor);
      await page.evaluate(() => { window.__motion.blank = true; });
      await page.waitForFunction(() => document.querySelector('.tracking-box')?.dataset.motionState === 'lost', null, { timeout: 2000 });
      await page.evaluate(() => { window.__motion.blank = false; });
      const recoveryStarted = Date.now();
      report.recoveredWithoutDetection = await page.waitForFunction(() => document.querySelector('.tracking-box')?.dataset.motionState === 'flow', null, { timeout: 180 }).then(() => true, () => false);
      report.recoveryMs = Date.now()-recoveryStarted;
      assert.equal(await page.evaluate(() => window.__motion.anchor), anchors, 'Recovery cannot rely on a new detector anchor');
      if (!baseline) assert.ok(report.recoveredWithoutDetection, 'A brief unmatched frame must recover from the last good image');
      holding = false;
      // The held request still needs its reply before another upload can be sent.
      if (stamp) wire.send(JSON.stringify({ ...stamp, type: 'frame', tracks: [], timing_ms: { detect_track: 1 }, suggested_interval_ms: 33 }));
    }
    if (!baseline) {
      if (report.visibleFraction <= .85) console.error('Motion diagnostics:', JSON.stringify(report));
      assert.ok(motionSteps > 30, 'Boxes must follow actual image motion between delayed detections');
      assert.ok(report.visibleFraction > .85, 'Tracking must remain visible for at least 85% of moving preview samples');
      assert.ok(p95Error < .045, 'Tracked box must stay within 4.5% of preview width of the moving card');
      for (const width of [1440,390]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.waitForFunction(() => document.querySelector('.tracking-box')?.dataset.motionState === 'flow');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.screenshot({ path: `.impeccable/review/camera-motion-${width}.png`, fullPage: true });
      }
      await page.evaluate(() => { window.__motion.blank = true; });
      await page.waitForTimeout(120);
      assert.equal(await page.locator('.tracking-box').evaluate(box => getComputedStyle(box).visibility), 'hidden', 'Unmatched preview must hide tracking');
      await page.evaluate(() => { window.__motion.blank = false; });
      await page.waitForFunction(() => document.querySelector('.tracking-box')?.dataset.motionState === 'flow');
      holding = true;
      await page.waitForTimeout(850);
      assert.equal(await page.locator('.tracking-box').evaluate(box => getComputedStyle(box).visibility), 'hidden', 'Stale anchors must expire');
      report.lostFlowHidden = true; report.staleAnchorHidden = true;
      await page.getByRole('button', { name: 'Tạm dừng quét', exact: true }).click();
      await page.getByRole('button', { name: 'Tiếp tục quét', exact: true }).click();
      holding = false;
      await page.getByRole('button', { name: 'Dừng camera', exact: true }).click();
      assert.ok(await page.evaluate(() => window.__motion.streams.every(stream => stream.getTracks().every(track => track.readyState === 'ended'))));
      assert.equal(await page.locator('.tracking-box').count(), 0);
      report.mediaCleanup = true;
    }
    await page.evaluate(() => { window.__motion.stop = true; });
    for (const timer of replies) clearTimeout(timer);
    assert.deepEqual(errors, []);
    fs.writeFileSync(`reports/browser-camera-motion${shake ? '-shake' : ''}${baseline ? '-before' : ''}.json`, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
  } finally { closing = true; for (const timer of replies) clearTimeout(timer); await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
