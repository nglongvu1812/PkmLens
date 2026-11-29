const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');

// Notification/price lifecycle fixtures, not recognition or market-price evidence.
(async()=>{
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',
      '--use-file-for-fake-video-capture='+path.resolve('data/evaluation/centering-base1-synthetic.y4m')]});
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},permissions:['camera']});
    const errors=[],pending=[];let batches=0;
    page.on('pageerror',e=>errors.push(e.message));
    const quote=amount=>({amount_vnd:amount,variant:'normal',condition:'NM',source:'Delayed UI fixture',source_at:'2026-11-28',price_stale:false});
    const card=(id,price=null)=>({id,name:'Fixture '+id,number:id,set_id:'fixture',set_name:'UI fixture',language:'en',
      image:'/feedback-card.webp',variants:[{id:'normal',label:'Normal'}],reference_price:price});
    const a=card('A'),b=card('B'),c=card('C',quote(0)),d=card('D'),e=card('E'),f=card('F');
    const track=(id,value,shift=0)=>({track_id:id,generation:'feedback',confidence:.95,status:'confirmed',votes:2,
      box:[.34+shift,.2,.66+shift,.8],quadrilateral:[[.34+shift,.2],[.66+shift,.2],[.66+shift,.8],[.34+shift,.8]],
      corner_sources:['detected','detected','detected','detected'],quality:{usable:true,reasons:[]},
      candidates:[{card_id:value.id,card:value,similarity:.95}]});
    await page.route('**/api/v1/**',route=>{
      const url=new URL(route.request().url());
      if(url.pathname.endsWith('/scan/record')) {pending.push({route,body:route.request().postDataJSON()});return;}
      if(url.pathname.endsWith('/prices/batch')) {batches++;return route.fulfill({json:[quote(123000)]});}
      return route.fulfill({json:url.pathname.endsWith('/live/status')?{active:'fixture',models:[{id:'fixture'}]}
        :url.pathname.endsWith('/me')?{role:'visitor',registered:false}:url.pathname.endsWith('/session')?{}:{items:[]}});
    });
    await page.route('**/feedback-card.webp',route=>route.fulfill({path:path.resolve('data/gallery/base1-1.webp')}));
    let wire,stamp,current=[],paused=false;
    const frame=()=>wire.send(JSON.stringify({...stamp,type:'frame',tracks:current,timing_ms:{detect_track:1},suggested_interval_ms:80}));
    const next=value=>{current=value;frame();};
    await page.routeWebSocket('**/api/v1/ws/scan',ws=>{
      wire=ws;ws.onMessage(message=>{
        if(typeof message!=='string') {if(!paused)frame();return;}
        const command=JSON.parse(message);
        if(command.type==='configure') {stamp={configuration_id:command.configuration_id,configuration_revision:1};ws.send(JSON.stringify({...stamp,type:'configured',pose_model:null}));}
        if(command.type==='pause')paused=true;if(command.type==='resume')paused=false;
      });
    });
    const waitRequests=async n=>{for(let i=0;i<100&&pending.length<n;i++)await page.waitForTimeout(20);assert.equal(pending.length,n);};
    const release=(index,value)=>pending[index].route.fulfill({json:{quote:value,variant:'normal',variant_label:'Normal'}});
    await page.goto('http://127.0.0.1:5173/scan');await page.locator('.camera-start').click();
    await page.getByText('Đang quét',{exact:true}).waitFor();next([track('a',a)]);await waitRequests(1);
    const price=page.locator('.scan-price-pill');
    await price.getByText('Đang lấy giá…',{exact:true}).waitFor();
    await page.locator('.scan-added-toast').getByText('Fixture A',{exact:true}).waitFor();
    assert.equal(await price.evaluate(el=>!!el.closest('[data-motion-track]')),false);
    const initial=await price.boundingBox();next([track('a',a,.06)]);await page.waitForTimeout(200);
    const moved=await price.boundingBox();assert.ok(Math.abs(initial.x-moved.x)<1&&Math.abs(initial.y-moved.y)<1);
    await release(0,quote(456000));await price.getByText(/456.000/).waitFor();
    await page.locator('.scan-session-summary').getByText(/456.000/).waitFor();
    assert.match(await page.locator('.session-row-price strong').first().innerText(),/456.000/);
    assert.match(await price.innerText(),/Delayed UI fixture.*2026-11-28/);
    assert.equal(batches,0,'reuse the quote request already made by automatic addition');
    next([track('a-duplicate',a)]);await page.locator('.scan-duplicate-count').getByText('1',{exact:true}).waitFor();
    assert.equal(await page.locator('.scan-duplicate-notice').count(),0);
    await page.mouse.move(1,1);
    fs.mkdirSync('.impeccable/review',{recursive:true});
    await page.screenshot({path:'.impeccable/review/scan-feedback-price-390.png'});
    await page.locator('.scan-added-toast').waitFor({state:'hidden',timeout:6000});
    await price.waitFor({state:'hidden',timeout:6000});
    await page.waitForTimeout(350);assert.equal(await price.count(),0,'identical repeated frames cannot reopen a faded notice');
    await page.screenshot({path:'.impeccable/review/scan-feedback-clear-390.png'});
    await page.locator('.scan-session-summary').click();
    assert.equal(await page.locator('.session-duplicates>div').count(),1);
    await page.locator('.scan-review-top').getByRole('button',{name:'Quét tiếp',exact:true}).click();
    assert.equal(await price.count(),0,'review/resume cannot replay an expired price');
    next([track('b',b)]);await waitRequests(2);await price.getByText('Đang lấy giá…',{exact:true}).waitFor();
    next([track('c',c)]);await waitRequests(3);await price.getByText('0 ₫',{exact:true}).waitFor();
    await release(1,quote(999000));await page.waitForTimeout(150);
    assert.doesNotMatch(await price.innerText(),/999/);assert.match(await price.innerText(),/Fixture C/);
    await release(2,quote(0));
    next([track('d',d)]);await waitRequests(4);await pending[3].route.fulfill({status:503,json:{detail:'UI fixture offline'}});
    await price.getByText('Chưa tải được giá',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Cài đặt camera',exact:true}).click();
    await page.getByLabel('Tự động thêm vào hệ thống & lấy giá online').uncheck();
    await page.getByRole('button',{name:'Cài đặt camera',exact:true}).click();
    next([track('e',e)]);await price.getByText(/123.000/).waitFor();assert.equal(batches,1);assert.equal(pending.length,4);
    await page.getByRole('button',{name:'Cài đặt camera',exact:true}).click();
    await page.getByLabel('Tự động thêm vào hệ thống & lấy giá online').check();
    await page.getByRole('button',{name:'Cài đặt camera',exact:true}).click();
    // E can now enter the session; finish its request before checking stop fences.
    await waitRequests(5);await release(4,quote(123000));
    next([track('f',f)]);await waitRequests(6);await page.locator('.stop-camera').click();
    await release(5,quote(888000));await page.waitForTimeout(200);
    assert.equal(await price.count(),0);assert.equal(await page.locator('.scan-added-toast').count(),0);
    assert.deepEqual(errors,[]);
    const report={source:'HTTP/WS UI fixtures, not recognition or market-price evidence',fixedPrice:true,
      delayedQuoteUpdatesPopupAndSession:true,noExtraAutoPriceRequest:true,priceAndAdditionFade:true,
      frameRepeatsDoNotReopen:true,reviewDoesNotReplay:true,compactDuplicateBadge:true,
      staleQuoteFenced:true,zeroPrice:true,offlineState:true,readOnlyWithoutAutoAdd:true,stopFence:true,errors};
    fs.writeFileSync('reports/browser-scan-feedback.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
