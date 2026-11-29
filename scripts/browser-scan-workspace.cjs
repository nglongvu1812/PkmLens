const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync}=require('node:child_process');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

// UI contract only: intercepted identities are not recognition-accuracy evidence.
(async () => {
  const browser = await playwright.chromium.launch({ headless: true,
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
      '--use-file-for-fake-video-capture=' + path.resolve('data/evaluation/centering-base1-synthetic.y4m')] });
  const card = { id:'scan-ui-a', name:'Alakazam', number:'1', set_name:'Base Set', set_id:'base1', language:'en',
    image:'/scan-ui-card.webp', variants:[], source:'UI fixture',
    reference_price:{amount_vnd:123000,variant:'normal',condition:'NM',source:'UI fixture',source_at:'2026-11-20',price_stale:true} };
  const other = {...card,id:'scan-ui-b',name:'Mewtwo',number:'10',reference_price:null};
  const track = (id, value=card, extra={}) => ({track_id:id,generation:'ui-generation',confidence:.94,
    box:[.34,.2,.66,.8],quadrilateral:[[.34,.2],[.66,.2],[.66,.8],[.34,.8]],
    corner_sources:['detected','detected','detected','detected'],corner_confidences:[.94,.94,.94,.94],
    candidates:[{card_id:value.id,card:value,similarity:.94}],status:'confirmed',votes:2,
    quality:{usable:true,reasons:[]},...extra});
  const errors=[], records=[], commands=[];
  try {
    const context=await browser.newContext({permissions:['camera'],viewport:{width:1440,height:1000}});
    await context.addInitScript(() => {
      window.__scanRequests=[];
      const getMedia=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia=options => {window.__scanRequests.push(options);return getMedia(options);};
    });
    const page=await context.newPage();
    page.on('pageerror',e => errors.push(e.message));
    await page.route('**/api/v1/**',route => {
      const url=new URL(route.request().url()), pathname=url.pathname;
      if(pathname.endsWith('/scan/record')) {
        records.push(route.request().postDataJSON());
        return route.fulfill({json:{quote:null,variant:null,added_to_collection:false}});
      }
      return route.fulfill({json:pathname.endsWith('/live/status') ? {active:'fixture',models:[{id:'fixture'}]}
        : pathname.endsWith('/me') ? {registered:false,role:'visitor'}
        : pathname.endsWith('/session') ? {} : pathname.endsWith('/prices/batch') ? [] : {items:[]}});
    });
    await page.route('**/scan-ui-card.webp',route => route.fulfill({path:path.resolve('data/gallery/base1-1.webp')}));
    let wire, stamp, current=[], paused=false, frames=0;
    const send=value => wire.send(JSON.stringify({...stamp,...value}));
    const frame=() => {frames++;send({type:'frame',tracks:current,timing_ms:{detect_track:1},suggested_interval_ms:80});};
    await page.routeWebSocket('**/api/v1/ws/scan',ws => {
      wire=ws;
      ws.onMessage(message => {
        if(typeof message!=='string') {if(!paused) frame();return;}
        const command=JSON.parse(message);commands.push(command.type);
        if(command.type==='configure') { stamp={configuration_id:command.configuration_id,configuration_revision:1};send({type:'configured',pose_model:null}); }
        if(command.type==='pause') paused=true;
        if(command.type==='resume') paused=false;
      });
    });
    const count=n => page.waitForFunction(n => document.querySelectorAll('.session-cards>div').length===n,n).catch(async error => {
      console.error(JSON.stringify({expected:n,rows:await page.locator('.session-cards>div').allTextContents(),
        commands,records,current,geometry:await page.locator('.camera-viewport').boundingBox()}));
      throw error;
    });
    const next=values => {current=values;frame();};
    await page.goto('http://127.0.0.1:5173/scan');
    assert.equal(await page.locator('#scan-mode').inputValue(),'continuous');
    await page.locator('.camera-start').click();
    await page.getByText('Đang quét',{exact:true}).waitFor();
    next([track('unknown',card,{status:'unknown'})]);
    await page.waitForTimeout(200);await count(0);
    assert.equal(await page.locator('.scan-price-pill').count(),0);
    next([track('one')]);await count(1);
    await page.locator('.scan-price-pill strong').getByText(/123/).waitFor();
    assert.equal(await page.locator('dialog[open]').count(),0);
    assert.equal(await page.locator('.tracking-corner').count(),4);
    assert.match(await page.locator('.scan-added-toast').innerText(),/Alakazam/);
    assert.equal(records.length,1);
    const before=frames;await page.waitForTimeout(350);assert.ok(frames>before);
    await count(1);assert.equal(records.length,1);
    next([track('two')]);
    await page.locator('.scan-duplicate-count').waitFor();await count(1);
    await page.locator('.scan-session-summary').click();
    await page.waitForFunction(() => document.querySelector('.viewing-session'));
    assert.ok(commands.includes('pause'));
    const held=frames;await page.waitForTimeout(350);assert.ok(frames<=held+1);
    await page.locator('.session-duplicates').getByRole('button',{name:'Bỏ qua',exact:true}).click();
    await page.locator('.scan-review-top').getByRole('button',{name:'Quét tiếp',exact:true}).click();
    assert.ok(commands.includes('resume'));
    await page.locator('.scan-added-toast').getByRole('button',{name:'Thêm bản nữa',exact:true}).click();await count(2);
    assert.equal(records.length,2);
    await page.locator('.scan-added-toast').getByRole('button',{name:'Hoàn tác',exact:true}).click();await count(1);
    assert.equal(await page.locator('.session-cards>div').count(),1);
    const portrait=JSON.parse(execFileSync(path.resolve('.venv/Scripts/python.exe'),['-c',
      'import io,json,base64; from PIL import Image; im=Image.open("data/gallery/base1-1.webp").convert("RGB"); out=io.BytesIO(); im.save(out,format="JPEG"); print(json.dumps({"image":"data:image/jpeg;base64,"+base64.b64encode(out.getvalue()).decode(),"width":im.width,"height":im.height}))'],{encoding:'utf8'}));
    current=current.map(value=>({...value,evidence_sequence:1}));frame();
    send({type:'identity',track_id:current[0].track_id,generation:current[0].generation,status:'confirmed',votes:2,
      candidates:current[0].candidates,evidence:{...portrait,sequence:1,card_id:card.id,sharpness:50,
        quadrilateral:[[.1,.1],[.9,.1],[.9,.9],[.1,.9]],corner_sources:['detected','detected','detected','detected'],
        corner_confidences:[.95,.95,.95,.95],centering:{status:'waiting_confirmation'},measurement_scope:'single_frame'}});
    await page.locator('.recognition-panel .capture-image img').waitFor();
    const shots=[];
    fs.mkdirSync('.impeccable/review',{recursive:true});
    for(const width of [1440,1024,768,390,320]) {
      await page.setViewportSize({width,height:width<500?844:1000});
      await page.locator('.scanner-heading').scrollIntoViewIfNeeded();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth));
      const summary=await page.locator('.scan-session-summary').boundingBox();
      assert.ok(summary.width<=width && summary.height>=44);
      if(width>1000) {
        const camera=await page.locator('.camera-section').boundingBox();
        const review=await page.locator('.scan-session').boundingBox();
        if(width===1440) {
          const right=await page.locator('.recognition-column').boundingBox();
          assert.ok(right.height>camera.height,'fixture must reproduce a taller right-hand panel');
        }
        assert.ok(Math.abs(review.x-camera.x)<1 && Math.abs(review.width-camera.width)<1);
        assert.ok(review.y-(camera.y+camera.height)>=0 && review.y-(camera.y+camera.height)<=28,
          'review must follow the camera even when the right panel is tall');
      }
      if(width<500) {
        const stage=await page.locator('.camera-stage').boundingBox();
        const source=await page.locator('.camera-viewport').boundingBox();
        const nav=await page.locator('.mobile-nav').boundingBox();
        assert.ok(Math.abs(stage.y)<1 && Math.abs(stage.x)<1);
        assert.ok(Math.abs(stage.width-width)<1 && Math.abs(stage.y+stage.height-nav.y)<1,
          'camera must fill the web area above navigation');
        assert.ok(source.width>=stage.width-1 && source.height>=stage.height-1,
          'source must cover the camera without letterbox bars');
        const video=await page.locator('video').boundingBox();
        assert.ok(Math.abs(source.width-video.width)<1 && Math.abs(source.height-video.height)<1);
        const polygon=await page.locator('.tracking-quadrilaterals polygon').evaluate(el=>{
          const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};
        });
        assert.ok(Math.abs(polygon.x-(source.x+.34*source.width))<2);
        assert.ok(Math.abs(polygon.y-(source.y+.2*source.height))<2);
        assert.ok(Math.abs(polygon.width-.32*source.width)<2,
          'tracking must use the same cropped source plane as the video');
      }
      await page.screenshot({path:'.impeccable/review/scan-workspace-'+width+'.png',fullPage:width>1000});
      shots.push(width);
    }
    await page.locator('.scan-session-summary').click();
    const sessionRow=page.locator('.session-cards>div').first();
    await sessionRow.locator('.session-row-price strong').getByText(/123/).waitFor();
    assert.ok((await sessionRow.boundingBox()).height<=150,'closed review row must stay compact at 320px');
    assert.equal(await sessionRow.locator('.session-row-details').getAttribute('open'),null);
    await page.screenshot({path:'.impeccable/review/scan-workspace-review-320.png'});
    await page.locator('.session-edit').click();
    await page.locator('.recognition-column').waitFor();
    await page.waitForFunction(()=>document.activeElement?.classList.contains('recognition-column'));
    await page.getByRole('heading',{name:'Sửa thẻ trong phiên'}).waitFor();
    const contrast=await page.locator('.recognition-panel label').first().evaluate(label => {
      const luminance=color => color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>v/255)
        .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
      const a=luminance(getComputedStyle(label).color), b=luminance(getComputedStyle(label.closest('aside')).backgroundColor);
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    });
    assert.ok(contrast>=4.5);
    await page.screenshot({path:'.impeccable/review/scan-workspace-edit-320.png'});
    await page.locator('.recognition-panel').getByRole('button',{name:'Xong',exact:true}).click();
    await page.locator('.scan-review-top').getByRole('button',{name:'Quét tiếp',exact:true}).click();
    next([track('edge',other,{box:[.01,.2,.08,.8],quadrilateral:[[.01,.2],[.08,.2],[.08,.8],[.01,.8]]})]);
    await page.waitForTimeout(250);await count(1);
    assert.equal(await page.locator('.scan-duplicate-count').count(),0);
    next([track('edge',other)]);await count(2);
    await page.locator('.scan-added-toast').getByRole('button',{name:'Hoàn tác',exact:true}).click();await count(1);
    next([track('no-price',other)]);await count(2);
    await page.locator('.scan-price-pill strong').getByText('Chưa có giá',{exact:true}).waitFor();
    await page.locator('.scan-added-toast').getByRole('button',{name:'Hoàn tác',exact:true}).click();await count(1);
    next([]);await page.locator('#scan-mode').selectOption('single');next([track('single',other)]);
    await page.getByRole('dialog',{name:'Kiểm tra lá thẻ'}).waitFor();
    await page.getByRole('dialog').getByRole('button',{name:'Bỏ qua',exact:true}).click();
    await page.locator('.stop-camera').click();
    assert.equal(await page.locator('video').evaluate(v=>v.srcObject),null);
    await page.setViewportSize({width:390,height:844});
    current=[];await page.reload();
    await page.locator('.camera-start').waitFor();
    await page.screenshot({path:'.impeccable/review/scan-workspace-empty-390.png'});
    await page.locator('.camera-start').click();
    await page.getByText('Đang quét',{exact:true}).waitFor();
    const capture=await page.evaluate(()=>window.__scanRequests[0].video);
    assert.equal(capture.width.ideal,720);assert.equal(capture.height.ideal,1280);
    for(const height of [667,932]) {
      await page.setViewportSize({width:390,height});
      const stage=await page.locator('.camera-stage').boundingBox(), nav=await page.locator('.mobile-nav').boundingBox();
      assert.ok(Math.abs(stage.y+stage.height-nav.y)<1,'camera follows browser height changes');
      const plane=await page.locator('.camera-viewport').boundingBox();
      assert.ok(plane.height>=stage.height-1 && plane.width>=stage.width-1);
    }
    await page.setViewportSize({width:390,height:844});
    await page.getByRole('button',{name:'Cài đặt camera',exact:true}).click();
    await page.locator('#scan-source').waitFor();
    await page.getByLabel('Hiện debug và số đo phiên').waitFor();
    await page.screenshot({path:'.impeccable/review/scan-workspace-settings-390.png'});
    await page.getByRole('button',{name:'Cài đặt camera',exact:true}).click();
    await page.locator('.stop-camera').click();
    assert.deepEqual(errors,[]);
    const report={source:'UI fixtures with fake camera; not recognition accuracy',continuousDefault:true,
      automaticAdd:true,noRepeatPerFrame:true,ambiguousNotAdded:true,duplicateQueue:true,explicitCopy:true,
      undo:true,priceOverlay:true,missingPrice:true,reviewPauses:true,reviewResumes:true,singleOptional:true,
      portraitCameraRequest:true,fullMobileCamera:true,coverSourceGeometry:true,offscreenNotAdded:true,dynamicHeight:true,desktopReviewBelowCamera:true,
      reviewEditorFocus:true,labelContrast:contrast,sizes:shots,cleanup:true,errors};
    fs.writeFileSync('reports/browser-scan-workspace.json',JSON.stringify(report,null,2));
    console.log(JSON.stringify(report));
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
