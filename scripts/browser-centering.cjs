const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

(async () => {
  const fixture = path.resolve('data/evaluation/centering-base1-synthetic.y4m');
  const python = process.env.PYTHON_EXECUTABLE || path.resolve('.venv/Scripts/python.exe');
  const generator = [
    'from pathlib import Path',
    'import cv2,numpy as np',
    'from PIL import Image',
    'card=Image.open("data/gallery/base1-1.webp").convert("RGB").resize((300,420))',
    'frame=Image.new("RGB",(960,720),(80,90,80))',
    'frame.paste(card,(330,150))',
    'yuv=cv2.cvtColor(np.asarray(frame),cv2.COLOR_RGB2YUV_I420).tobytes()',
    'header=bytes("YUV4MPEG2 W960 H720 F10:1 Ip A1:1 C420jpeg"+chr(10),"ascii")',
    'Path("data/evaluation/centering-base1-synthetic.y4m").write_bytes(header+(b"FRAME"+bytes([10])+yuv)*10)',
  ].join('\n');
  execFileSync(python,['-c',generator],{stdio:'pipe'});
  const browser = await playwright.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
      '--use-file-for-fake-video-capture=' + fixture],
  });
  const events = [], errors = [];
  try {
    const context = await browser.newContext({permissions:['camera'],viewport:{width:1440,height:1000}});
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('websocket', ws => ws.on('framereceived', e => {
      try { events.push(JSON.parse(e.payload)); } catch {}
    }));
    await page.goto('http://127.0.0.1:5173/scan');
    await page.locator('#scan-mode').selectOption('continuous');
    await page.waitForFunction(() => !document.querySelector('.camera-start')?.disabled);
    await page.locator('.camera-start').click();
    await page.locator('.recognition-status.confirmed').waitFor({timeout:90000});
    await page.locator('.recognition-panel .centering-score').waitFor({timeout:30000});
    const frames = events.filter(e => e.type === 'frame');
    const measured = frames.flatMap(e => e.tracks).filter(t => t.centering?.status === 'measured');
    assert.ok(measured.length);
    const track = measured[0];
    assert.equal(track.candidates[0].card.name,'Alakazam');
    assert.equal(track.centering.unit,'relative_ratio');
    assert.equal(track.centering.physical_calibration,false);
    assert.equal(track.centering.guides.length,4);
    assert.ok(track.centering.confidence >= .9);
    for (const frame of frames) for (const t of frame.tracks) {
      if (t.centering?.status !== 'measured') assert.equal(t.centering?.score_100,undefined);
    }
    assert.ok(frames.some(e => e.tracks.some(t => t.centering?.status === 'measuring')));
    assert.equal(await page.locator('.centering-guide').count(),4);
    await page.locator('.recognition-panel .capture-review summary').waitFor();
    assert.equal(await page.locator('.recognition-panel .capture-image img').isVisible(),true);
    assert.equal(await page.locator('.recognition-panel .capture-image circle').count(),4);
    assert.match(await page.locator('.recognition-panel .capture-image img').getAttribute('src'),/^data:image\/jpeg;base64,/);
    await page.locator('.session-row-details>summary').first().click();
    await page.locator('.session-cards .centering-score').waitFor();
    assert.equal(await page.locator('.session-cards>div').count(),1);
    for (const width of [1440,390]) {
      await page.setViewportSize({width,height:1000});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({path:'.impeccable/review/centering-'+width+'.png',fullPage:true});
      if (width === 390) {
        await page.locator('.scan-search-button').click();
        await page.locator('.recognition-panel .centering-score').scrollIntoViewIfNeeded();
        await page.screenshot({path:'.impeccable/review/centering-panel-390.png',fullPage:true});
      }
    }
    await page.locator('.scan-close-details').click();
    await page.locator('.stop-camera').click();
    assert.equal(await page.locator('video').evaluate(v => v.srcObject),null);
    await page.locator('.scan-session-summary').click();
    await page.locator('.session-capture .capture-review summary').click();
    assert.equal(await page.locator('.session-capture .capture-image img').count(),1);
    await page.getByRole('button',{name:'Xóa ảnh phiên',exact:true}).click();
    assert.equal(await page.locator('.capture-review').count(),0);
    assert.deepEqual(errors,[]);
    const report = {source:'Local reference on procedural background via fake camera and real YOLO Pose',
      physicalCamera:false,identity:track.candidates[0].card_id,measurement:track.centering,
      fourGuides:true,sessionSaved:true,captureReviewed:true,captureCleared:true,mobile:true,cleanup:true,errors};
    fs.writeFileSync('reports/browser-centering.json',JSON.stringify(report,null,2));
    console.log(JSON.stringify(report));
  } catch (error) {
    console.error(JSON.stringify(events.filter(e => e.type === 'identity').map(e => ({
      generation:e.generation,status:e.status,votes:e.votes,card:e.candidates?.[0]?.card_id,
      centering:e.centering?.status,ocr:e.ocr,
    }))));
    console.error(JSON.stringify(events.filter(e => e.type === 'frame').slice(0,15).map(e => ({
      sequence:e.sequence,tracks:e.tracks.map(t => ({generation:t.generation,status:t.status,
        correction:t.correction,corners:t.quadrilateral,centering:t.centering?.status})),
    }))));
    console.error(JSON.stringify(events.filter(e => e.type === 'frame').slice(-1)));
    throw error;
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
