const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async () => {
  const browser = await playwright.chromium.launch({ headless: true,
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: [
      '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
      '--use-file-for-fake-video-capture=' + path.resolve('data/evaluation/camera.y4m')] });
  try {
    const context = await browser.newContext({ permissions: ['camera'], viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage(), errors = [], commands = [];
    let frames = 0, records = 0;
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (r.url().includes('/scan/record')) records++; });
    page.on('websocket', ws => {
      ws.on('framesent', e => { if (typeof e.payload === 'string') { try { commands.push(JSON.parse(e.payload).type); } catch {} } });
      ws.on('framereceived', e => { try { if (JSON.parse(e.payload).type === 'frame') frames++; } catch {} });
    });
    await page.goto('http://127.0.0.1:5173/scan');
    await page.locator('#scan-mode').selectOption('single');
    await page.waitForFunction(() => !document.querySelector('.camera-start')?.disabled, null, { timeout: 60000 });
    assert.equal(await page.locator('#scan-mode').inputValue(), 'single');
    const started = Date.now();
    await page.locator('.camera-start').click();
    const dialog = page.getByRole('dialog', { name: 'Kiểm tra lá thẻ' });
    await dialog.waitFor({ timeout: 60000 });
    const openedMs = Date.now() - started;
    assert.match(await dialog.innerText(), /Charizard ex/);
    assert.match(await dialog.innerText(), /223/);
    const priceText = await dialog.locator('.recognition-price').innerText();
    const before = frames;
    await page.waitForTimeout(16000);
    assert.ok(frames <= before + 1, 'no continuing AI frames behind popup');
    assert.equal(records, 0, 'no scan persisted before confirmation');
    await page.screenshot({ path: '.impeccable/review/single-scan-live-1440.png' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: '.impeccable/review/single-scan-live-390.png' });
    await dialog.getByRole('button', { name: 'Bỏ qua', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.connection-state')?.textContent.includes('Đang quét'));
    await page.waitForTimeout(1200);
    assert.equal(await dialog.count(), 0, 'same physical scene cannot reopen popup');
    assert.equal(records, 0);
    await page.getByRole('button', { name: 'Dừng camera', exact: true }).click();
    assert.ok(await page.locator('video').evaluate(v => !v.srcObject));
    assert.deepEqual(errors, []);
    fs.writeFileSync('reports/browser-single-scan-live.json', JSON.stringify({ physicalCamera: false,
      source: 'Real local YOLO/matcher/OCR with Chrome synthetic Y4M camera fixture',
      identity: 'Charizard ex #223', openedMs, priceText, commands, frames,
      explicitReviewPause: true, skipResumesWithoutRepeat: true, noScanRecord: records === 0,
      mediaCleanup: true, errors }, null, 2));
    console.log('Real YOLO single-card popup passed:', openedMs, 'ms');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
