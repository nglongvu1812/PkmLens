const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

// Procedural image motion checks only; these do not evaluate recognition or a physical camera.
(async () => {
  const source = fs.readFileSync('frontend/components/trackMotion.ts', 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
  const { estimateCardMotion, composeMotion, movePoint, IDENTITY_MOTION } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
  const width = 320, height = 180;
  const scene = (dx, dy, time, angle = 0, scale = 1) => {
    const pixels = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const px = ((x-122.5-dx)*Math.cos(angle)+(y-95-dy)*Math.sin(angle))/scale+122.5;
      const py = (-(x-122.5-dx)*Math.sin(angle)+(y-95-dy)*Math.cos(angle))/scale+95;
      pixels[y*width+x] = px >= 70 && px < 175 && py >= 24 && py < 166
        ? Math.round(120 + 40*Math.sin(px*.34) + 35*Math.cos(py*.39) + 20*Math.sin((px+py)*.62)) : 35;
    }
    return { pixels, width, height, time };
  };
  const polygon = [[70/width, 24/height], [175/width, 24/height], [175/width, 166/height], [70/width, 166/height]];
  const stationary = estimateCardMotion(scene(0, 0, 0), scene(0, 0, 16.7), polygon);
  assert.ok(stationary && stationary.every((value,index) => Math.abs(value-IDENTITY_MOTION[index]) < 1e-9), 'Identical textured frames stay still');
  let previous = scene(0, 0, 0), moving = polygon, total = IDENTITY_MOTION;
  for (let i = 1; i <= 12; i++) {
    const current = scene(i*2, i, i*16.7);
    const delta = estimateCardMotion(previous, current, moving);
    assert.ok(delta, 'Textured card motion remains observable');
    total = composeMotion(delta, total); moving = moving.map(point => movePoint(point, delta)); previous = current;
  }
  const moved = movePoint(polygon[0], total);
  assert.ok(Math.abs(moved[0] - (70+24)/width) < .004 && Math.abs(moved[1] - (24+12)/height) < .004, 'Tracked geometry follows actual image translation');
  for (const [dx,dy] of [[20,-12],[-24,16],[17,9]]) {
    const delta = estimateCardMotion(scene(0,0,0), scene(dx,dy,33), polygon);
    assert.ok(delta, 'A sudden hand movement remains observable');
    const point = movePoint(polygon[0], delta);
    assert.ok(Math.hypot(point[0]*width-70-dx, point[1]*height-24-dy) < 2,
      'A sudden hand movement must follow the card, not a repeated artwork patch: ' + JSON.stringify({dx,dy,point}));
  }
  const rotation = .04, scale = 1.03;
  const rotated = estimateCardMotion(scene(0, 0, 0), scene(2, 1, 16.7, rotation, scale), polygon);
  assert.ok(rotated, 'Small rotation and scale remain observable');
  for (const point of polygon) {
    const [x,y] = movePoint(point, rotated), px = point[0]*width-122.5, py = point[1]*height-95;
    const expected = [(122.5+2+scale*(px*Math.cos(rotation)-py*Math.sin(rotation)))/width,
      (95+1+scale*(px*Math.sin(rotation)+py*Math.cos(rotation)))/height];
    assert.ok(Math.hypot((x-expected[0])*width, (y-expected[1])*height) < 3, 'Similarity motion follows all card corners within three small-frame pixels');
  }
  assert.equal(estimateCardMotion(previous, { ...previous, time: previous.time + 121 }, moving), null, 'Long video gaps stop propagation');
  assert.equal(estimateCardMotion(previous, { ...previous, width: 160 }, moving), null, 'Resolution changes stop propagation');
  const blank = { pixels: new Uint8Array(width*height).fill(35), width, height, time: previous.time+16.7 };
  assert.equal(estimateCardMotion(previous, blank, moving), null, 'Removed cards cannot keep drifting');
  assert.equal(estimateCardMotion(blank, { ...blank, time: blank.time+16.7 }, polygon), null, 'Textureless images cannot establish motion');
  console.log('Motion helper: translation, rotation, scale, composition, frame gaps, resize, removal and texture checks passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
