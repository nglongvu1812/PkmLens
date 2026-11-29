export type MotionFrame = { pixels: Uint8Array; width: number; height: number; time: number };
export type MotionMatrix = [number, number, number, number, number, number];
export const IDENTITY_MOTION: MotionMatrix = [1, 0, 0, 1, 0, 0];
export const MAX_MOTION_AGE_MS = 500;

export function sampleMotionFrame(source: CanvasImageSource, width: number, height: number, canvas: HTMLCanvasElement): MotionFrame | null {
  const scale = Math.min(1, 320 / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(source, 0, 0, w, h);
  const data = context.getImageData(0, 0, w, h).data, pixels = new Uint8Array(w * h);
  for (let i = 0; i < pixels.length; i++) pixels[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8;
  return { pixels, width: w, height: h, time: performance.now() };
}

export function movePoint([x, y]: number[], [a, b, c, d, e, f]: MotionMatrix): number[] {
  return [a * x + c * y + e, b * x + d * y + f];
}

export function composeMotion(next: MotionMatrix, previous: MotionMatrix): MotionMatrix {
  const [a, b, c, d, e, f] = next, [g, h, i, j, k, l] = previous;
  return [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
}

function patchError(previous: MotionFrame, current: MotionFrame, x: number, y: number, dx: number, dy: number, step = 1): number {
  const w = previous.width;
  const border = 3 * step;
  if (x < border || x >= w-border || y < border || y >= previous.height-border
      || x + dx < border || x + dx >= w-border || y + dy < border || y + dy >= previous.height-border) return Infinity;
  let error = 0;
  for (let py = -3; py <= 3; py++) for (let px = -3; px <= 3; px++)
    error += Math.abs(previous.pixels[(y + py*step) * w + x + px*step] - current.pixels[(y + dy + py*step) * w + x + dx + px*step]);
  return error / 49;
}

/** Image motion only: identity, confidence and centering measurements always come from the server. */
export function estimateCardMotion(previous: MotionFrame, current: MotionFrame, polygon: number[][]): MotionMatrix | null {
  if (previous.width !== current.width || previous.height !== current.height || current.time - previous.time > 120 || polygon.length !== 4) return null;
  const { width: w, height: h } = previous;
  const features: { x: number; y: number; texture: number }[] = [];
  for (const u of [.25, .5, .75]) for (const v of [.25, .5, .75]) {
    const x = Math.round(((1-u)*(1-v)*polygon[0][0] + u*(1-v)*polygon[1][0] + u*v*polygon[2][0] + (1-u)*v*polygon[3][0]) * w);
    const y = Math.round(((1-u)*(1-v)*polygon[0][1] + u*(1-v)*polygon[1][1] + u*v*polygon[2][1] + (1-u)*v*polygon[3][1]) * h);
    if (x < 4 || y < 4 || x >= w - 4 || y >= h - 4) continue;
    let texture = 0;
    for (let py = -2; py <= 2; py++) for (let px = -2; px <= 2; px++) {
      const index = (y + py) * w + x + px;
      texture += Math.abs(previous.pixels[index] - previous.pixels[index + 1]) + Math.abs(previous.pixels[index] - previous.pixels[index + w]);
    }
    if (texture > 200) features.push({ x, y, texture });
  }
  const strongest = features.sort((a, b) => b.texture - a.texture).slice(0, 7);
  if (strongest.length < 3) return null;
  const errorAt = (dx: number, dy: number, step = 1) => {
    const errors = strongest.map(({ x, y }) => patchError(previous, current, x, y, dx, dy, step)).sort((a, b) => a-b);
    return errors[Math.floor(errors.length / 2)];
  };
  let seedX = 0, seedY = 0, seedError = errorAt(0, 0);
  if (seedError > 1) {
    // Shared image motion keeps small aliased artwork patches from jumping to unrelated features.
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const candidate = errorAt(dx, dy);
      if (candidate < seedError) { seedError = candidate; seedX = dx; seedY = dy; }
    }
    if (seedError > 1) {
      // Wider patch support avoids locking onto repeated artwork during a hand shake.
      const context: number[][] = [];
      for (const u of [-.03,.02,.25,.5,.75,.98,1.03]) for (const v of [-.03,.02,.25,.5,.75,.98,1.03]) {
        const x = Math.round(((1-u)*(1-v)*polygon[0][0]+u*(1-v)*polygon[1][0]+u*v*polygon[2][0]+(1-u)*v*polygon[3][0])*w);
        const y = Math.round(((1-u)*(1-v)*polygon[0][1]+u*(1-v)*polygon[1][1]+u*v*polygon[2][1]+(1-u)*v*polygon[3][1])*h);
        if (x >= 0 && x < w && y >= 0 && y < h) context.push([x,y]);
      }
      let coarseX = 0, coarseY = 0, coarseError = Infinity;
      for (let dy = -24; dy <= 24; dy += 4) for (let dx = -24; dx <= 24; dx += 4) {
        let outlineError = 0, count = 0;
        for (const [x,y] of context) {
          if (x+dx < 0 || x+dx >= w || y+dy < 0 || y+dy >= h) continue;
          outlineError += Math.abs(previous.pixels[y*w+x]-current.pixels[(y+dy)*w+x+dx]); count++;
        }
        const candidate = count >= context.length/2 ? errorAt(dx, dy, 2) + outlineError/count : Infinity;
        if (candidate < coarseError) { coarseError = candidate; coarseX = dx; coarseY = dy; }
      }
      for (let dy = coarseY-3; dy <= coarseY+3; dy++) for (let dx = coarseX-3; dx <= coarseX+3; dx++) {
        const candidate = errorAt(dx, dy);
        if (candidate < seedError) { seedError = candidate; seedX = dx; seedY = dy; }
      }
    }
  }
  const matches: { x: number; y: number; dx: number; dy: number }[] = [];
  for (const { x, y } of strongest) {
    let dx = seedX, dy = seedY, error = patchError(previous, current, x, y, dx, dy);
    if (error > 1) {
      for (let cy = seedY - 2; cy <= seedY + 2; cy++) for (let cx = seedX - 2; cx <= seedX + 2; cx++) {
        const candidate = patchError(previous, current, x, y, cx, cy);
        if (candidate < error) { error = candidate; dx = cx; dy = cy; }
      }
    }
    if (error <= 20) matches.push({ x, y, dx, dy });
  }
  if (matches.length < 3) return null;
  const median = (values: number[]) => values.sort((a, b) => a-b)[Math.floor(values.length / 2)];
  const mx = median(matches.map(point => point.dx)), my = median(matches.map(point => point.dy));
  const agreeing = matches.filter(point => Math.hypot(point.dx-mx, point.dy-my) <= 3);
  if (agreeing.length < 3) return null;
  const mean = (get: (point: typeof agreeing[number]) => number) => agreeing.reduce((sum, point) => sum + get(point), 0) / agreeing.length;
  const x = mean(point => point.x), y = mean(point => point.y), tx = mean(point => point.x + point.dx), ty = mean(point => point.y + point.dy);
  // shortcut: similarity motion cannot model abrupt perspective changes; add homography only if physical-camera tests require it.
  let numeratorA = 0, numeratorB = 0, denominator = 0;
  for (const point of agreeing) {
    const px = point.x-x, py = point.y-y, qx = point.x+point.dx-tx, qy = point.y+point.dy-ty;
    numeratorA += px*qx + py*qy; numeratorB += px*qy - py*qx; denominator += px*px + py*py;
  }
  if (denominator < 20) return null;
  const a = numeratorA / denominator, b = numeratorB / denominator, scale = Math.hypot(a, b);
  if (scale < .94 || scale > 1.06 || Math.abs(b) > .08) return null;
  return [a, b*w/h, -b*h/w, a, (tx-a*x+b*y)/w, (ty-b*x-a*y)/h];
}
