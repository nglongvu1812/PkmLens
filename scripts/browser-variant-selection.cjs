const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let playwright;
try { playwright = require('playwright'); }
catch { playwright = require(process.env.PLAYWRIGHT_MODULE || 'D:/Project/CardLens/node_modules/playwright'); }

// Built UI + intercepted HTTP/WebSocket fixtures only; no app processes or AI inference.
const origin = 'http://127.0.0.1:5173';
const root = path.resolve(__dirname, '../dist');
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABIAAAAYCAIAAAB4NzpmAAAAJElEQVR4nGN4dmUnGYiBIm37vBSIRKPaRrWNahvVhlsbnUouAKp9uCcE68OxAAAAAElFTkSuQmCC', 'base64');
const normal = { id: 'normal', label: 'Normal' };
const reverse = { id: 'reverse-holo', label: 'Reverse Holo' };
const printing = {
  id: 'fixture-charizard', name: 'Charizard ex fixture', number: '12', set_id: 'fixture-set', set_name: 'Fixture set',
  language: 'en', rarity: 'Rare', image: '/fixture.png', source: 'UI fixture', variants: [normal, reverse], reference_price: null,
};
const corrected = { ...printing, id: 'fixture-pikachu', name: 'Pikachu fixture', number: '25', variants: [reverse] };
const candidates = [printing, corrected].map(card => ({ card_id: card.id, card, similarity: .8, variant: 'normal', evidence: { variant_verified: false } }));

(async () => {
  assert.ok(fs.existsSync(path.join(root, 'index.html')), 'Run npm run build first');
  const browser = await playwright.chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  try {
    const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1440, height: 1000 } });
    const errors = [], prices = [];
    let holdPrices=false;
    const pendingPrices=[];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    const responses = {
      '/api/v1/session': {},
      '/api/v1/me': { registered: false, display_name: null, role: 'visitor' },
      '/api/v1/live/status': { models: [{ id: 'fixture-bbox', model: 'Offline UI fixture' }], active: 'fixture-bbox' },
    };
    await page.route(origin + '/**', route => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      if (Object.hasOwn(responses, pathname)) return route.fulfill({ json: responses[pathname] });
      if (pathname === '/api/v1/prices/batch') {
        prices.push(...request.postDataJSON().items);
        if(holdPrices) {pendingPrices.push(route);return;}
        return route.fulfill({ json: [] });
      }
      if (pathname === '/fixture.png') return route.fulfill({ body: image, contentType: 'image/png' });
      const file = pathname === '/scan' ? path.join(root, 'index.html') : path.resolve(root, '.' + pathname);
      if (file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ path: file });
      return route.fulfill({ status: 404 });
    });
    let sendFrame;
    await page.routeWebSocket('**/api/v1/ws/scan', ws => {
      ws.onMessage(message => {
        if (typeof message !== 'string') return;
        const request = JSON.parse(message);
        if (request.type !== 'configure') return;
        const send = payload => ws.send(JSON.stringify({ configuration_id: request.configuration_id, configuration_revision: 1, ...payload }));
        sendFrame = votes => send({
          type: 'frame', timing_ms: { detect_track: 1 }, suggested_interval_ms: 250,
          tracks: [1, 2].map(id => ({
            track_id: String(id), generation: 'offline-ui', box: [.1, .1, .8, .8], confidence: .9,
            status: votes === 3 ? 'confirmed' : 'stabilizing', candidates,
            quality: { usable: true, reasons: [] }, votes, consensus_required: 3,
          })),
        });
        send({ type: 'configured', pose_model: null });
        sendFrame(2);
      });
    });

    await page.goto(origin + '/scan');
    await page.locator('#scan-mode').selectOption('continuous');
    await page.getByLabel('Nguồn quét').selectOption('image');
    await page.locator('#scan-source-file').setInputFiles({ name: 'offline-fixture.png', mimeType: 'image/png', buffer: image });
    await page.getByRole('button', { name: 'Quét ảnh đã chọn', exact: true }).click();
    const panel = page.locator('.recognition-panel');
    const variant = panel.getByRole('combobox', { name: 'Biến thể bản in', exact: true });
    const save = panel.getByRole('button', { name: /Xác nhận và lưu vào phiên|Cập nhật thẻ trong phiên/ });
    const sell = panel.getByRole('link', { name: 'Đăng bán lá thẻ này', exact: true });
    await variant.waitFor();
    assert.deepEqual(await variant.locator('option').allTextContents(), ['Chọn biến thể / chưa xác minh', 'Normal', 'Reverse Holo']);
    assert.equal(await variant.inputValue(), '', 'do not assume the first catalog or server-supplied variant');
    assert.equal(await save.isDisabled(), true, 'two votes are not enough to save the AI result');
    await variant.selectOption(reverse.id);
    assert.equal(await save.isDisabled(), true);
    assert.deepEqual(prices, [], 'no price while the printing is ineligible');
    assert.equal(await sell.getAttribute('href'), '/sell?card=fixture-charizard');
    const quote = page.waitForResponse('**/api/v1/prices/batch');
    sendFrame(3);
    await quote;
    await panel.getByText('Chưa có giá', { exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelector('.scan-price-pill'));
    assert.deepEqual(prices.map(item=>item.variant).sort(), ['normal',reverse.id].sort());
    assert.equal(await variant.inputValue(), reverse.id, 'read-only reference quote cannot change the chosen physical variant');
    await save.click();
    const entries = page.locator('.session-cards > div');
    await entries.first().locator('.session-row-details>summary').click();
    assert.match(await entries.first().innerText(), /Reverse Holo/);
    await page.getByRole('button', { name: 'Hoàn tác thao tác cuối', exact: true }).click();
    assert.equal(await entries.count(), 0);
    await save.click();

    await panel.getByRole('button', { name: '#2 Charizard ex fixture', exact: true }).click();
    assert.equal(await variant.inputValue(), '', 'another track of the same printing does not inherit the choice');
    const restoredQuote = page.waitForResponse('**/api/v1/prices/batch');
    await panel.getByRole('button', { name: '#1 Charizard ex fixture', exact: true }).click();
    await restoredQuote;
    assert.equal(await variant.inputValue(), reverse.id, 'switching back restores this track\'s saved user choice');
    await variant.selectOption('');
    assert.equal(await variant.inputValue(), '', 'the saved variant can be cleared explicitly');
    const requote = page.waitForResponse('**/api/v1/prices/batch');
    await variant.selectOption(reverse.id);
    await requote;
    await panel.locator('.printing-correction summary').click();
    await panel.getByRole('button', { name: /Pikachu fixture/ }).click();
    assert.equal(await variant.inputValue(), '', 'manual correction clears even a variant ID common to both printings');
    assert.equal(await sell.getAttribute('href'), '/sell?card=fixture-pikachu');
    await save.click();
    if (await entries.last().locator('.session-row-details').getAttribute('open') === null) {
      await entries.last().locator('.session-row-details>summary').click();
    }
    assert.match(await entries.last().innerText(), /Chưa xác minh/);
    assert.match(await entries.last().innerText(), /Ảnh tĩnh lặp/);
    await page.locator('.scan-price-pill').getByText(/Pikachu fixture/).waitFor();
    assert.ok(prices.filter(item=>item.card_id===printing.id && item.variant===reverse.id).length>=3);
    assert.deepEqual(prices.filter(item=>item.card_id!==printing.id || item.variant!==reverse.id), [
      {card_id:printing.id,variant:normal.id,condition:'NM'},
      {card_id:corrected.id,variant:reverse.id,condition:'NM'},
    ]);

    const pendingDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Xuất CSV', exact: true }).click();
    const csv = fs.readFileSync(await (await pendingDownload).path(), 'utf8');
    assert.deepEqual(csv.replace(/^\uFEFF/, '').split('\n'), [
      'card_id,name,set,number,status,source,evidence,variant_id,variant_label,variant_source,variant_verified',
      '"fixture-pikachu","Pikachu fixture","Fixture set","25","user_confirmed","image","still_image_repeated","","Chưa xác minh","","false"',
    ]);
    // Save before its price returns: the resolved panel quote must update row and total without another click.
    holdPrices=true;
    await variant.selectOption(reverse.id);await save.click();
    const rowPrice=entries.last().locator('.session-row-price strong');
    const resolvePrices=async amount=>{
      for(let i=0;i<30;i++) {
        await Promise.all(pendingPrices.splice(0).map(route=>route.fulfill({json:[{
          amount_vnd:amount,variant:reverse.id,condition:'NM',source:'UI price sync fixture',source_at:'2026-11-28',
        }]}).catch(()=>{})));
        await page.waitForTimeout(50);
        if((await rowPrice.innerText()).includes(String(amount===0?'0': '772')))return;
      }
    };
    await resolvePrices(772352);
    await rowPrice.getByText(/772.352/).waitFor();
    await panel.locator('.recognition-price').getByText(/772.352/).waitFor();
    await page.locator('.scan-review-totals').getByText(/772.352/).waitFor();
    await page.screenshot({path:'.impeccable/review/session-price-sync.png',fullPage:true});
    await variant.selectOption('');await save.click();
    assert.match(await rowPrice.innerText(),/Chưa có giá/,'clearing variant must clear its quote');
    await variant.selectOption(reverse.id);await save.click();await resolvePrices(0);
    await rowPrice.getByText('0 ₫',{exact:true}).waitFor();
    assert.match(await page.locator('.scan-review-totals').innerText(),/1\/1 lá có dữ liệu giá/);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      if (width === 390) await page.locator('.scan-search-button').click();
      assert.ok(await variant.isVisible());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `horizontal overflow at ${width}px`);
    }
    assert.deepEqual(errors, []);
    fs.writeFileSync('reports/browser-session-price-sync.json',JSON.stringify({
      source:'Built UI with intercepted prices; not market-price evidence',
      savedBeforeQuote:true,rowAndTotalMatchPanel:true,quoteArrivalNeedsNoSecondSave:true,
      variantClearRemovesPrice:true,zeroCountsAsPriced:true,variantSelectionPreserved:true,errors,
    },null,2));
    console.log('Offline browser fixture passed: selection, printing/track reset, price gating, save/undo, CSV, desktop/mobile. No AI inference.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
