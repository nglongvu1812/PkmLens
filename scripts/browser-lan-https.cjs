const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const http = require('node:http');
const { X509Certificate, createHash } = require('node:crypto');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.LAN_HTTPS_ORIGIN || 'https://192.168.1.119:5443';
const httpOrigin = process.env.LAN_HTTP_ORIGIN || 'http://192.168.1.119:5173';
const ca = fs.readFileSync('data/lan/tls/pkmlens-local-ca.pem');
function request(url, options = {}) {
  return new Promise((resolve, reject) => {
    const transport = url.startsWith('https:') ? https : http;
    const req = transport.request(url, { ca, timeout: 15000, ...options }, response => {
      const parts = [], certificate = response.socket?.getPeerCertificate?.().raw;
      response.on('data', chunk => parts.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers,
        body: Buffer.concat(parts), certificate }));
    });
    req.on('timeout', () => req.destroy(Error('Request timeout')));
    req.on('error', reject); req.end();
  });
}
(async () => {
  const root = await request(origin);
  assert.equal(root.status, 200); // CA and IP SAN verified by Node, without ignoring TLS errors.
  const publicCA = fs.readFileSync('data/lan/tls/pkmlens-local-ca.cer');
  for (const base of [origin, httpOrigin]) {
    const certificate = await request(base + '/pkmlens-local-ca.cer');
    assert.equal(certificate.status, 200);
    assert.deepEqual(certificate.body, publicCA);
    for (const suffix of [
      '/data/lan/tls/server.pfx', '/data/lan/tls/server-password.txt?raw',
      '/@fs/' + path.resolve('data/lan/tls/server.pfx').replaceAll('\\','/'),
      '/data/LAN/TLS/server-password.txt',
    ]) assert.equal((await request(base + suffix)).status, 403, 'deny private material: ' + suffix);
  }
  const rejected = await request(origin + '/api/v1/session', { method: 'POST', headers: { Origin: 'https://outside.invalid' } });
  assert.equal(rejected.status, 403);
  const x509 = new X509Certificate(root.certificate);
  const spki = createHash('sha256').update(x509.publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
  // Pin only this leaf in an isolated test browser; do not change system trust or disable TLS globally.
  const browser = await playwright.chromium.launch({ headless: true,
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--ignore-certificate-errors-spki-list=' + spki, '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + path.resolve('data/evaluation/camera.y4m')] });
  try {
    const context = await browser.newContext({ permissions: ['camera'], viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage(), errors = [], identities = [], sockets = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('websocket', ws => {
      if (!ws.url().includes('/api/v1/ws/scan')) return;
      sockets.push(ws.url());
      ws.on('framereceived', e => { try { const v = JSON.parse(e.payload); if (v.type === 'identity') identities.push(v); } catch {} });
    });
    await page.goto(origin + '/scan');
    await page.locator('#scan-mode').selectOption('continuous');
    assert.equal(await page.evaluate(() => isSecureContext && typeof navigator.mediaDevices?.getUserMedia === 'function'), true);
    await page.waitForFunction(() => !document.querySelector('.camera-start')?.disabled);
    const cookies = await context.cookies(origin);
    assert.ok(cookies.some(c => c.name === 'pkmlens_session' && c.secure && c.httpOnly));
    await page.locator('.camera-start').click();
    await page.locator('.recognition-status.confirmed').waitFor({ timeout: 90000 });
    await page.waitForFunction(() => document.querySelectorAll('.session-cards>div').length === 1);
    assert.ok(sockets.length && sockets.every(url => url.startsWith(origin.replace('https:', 'wss:'))));
    assert.ok(identities.some(v => v.status === 'confirmed'));
    await page.getByRole('button', { name: 'Dừng camera', exact: true }).click();
    assert.equal(await page.locator('video').evaluate(v => v.srcObject), null);
    assert.deepEqual(errors, []);
    fs.writeFileSync('reports/lan-https.json', JSON.stringify({
      origin, caVerified: true, ipSanVerified: true, publicCertificateDownload: true,
      privateFilesDenied: true, unexpectedOriginDenied: true, secureHttpOnlyCookie: true,
      secureContext: true, wss: true, confirmed: true, sessionSaved: true, mediaReleased: true,
      source: 'Real YOLO through HTTPS/WSS with synthetic Chrome camera; temporary leaf SPKI pin for test only',
      physicalPhoneTested: false, systemRootStoreChanged: false, errors,
    }, null, 2) + '\n');
    console.log('HTTPS LAN passed: CA/IP SAN, public CA download, private-file denial, origins, secure cookie, WSS, real YOLO synthetic camera, cleanup.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
