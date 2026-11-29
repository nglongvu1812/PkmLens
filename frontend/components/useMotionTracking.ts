import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { ScanTrack } from './RecognitionPanel';
import { composeMotion, estimateCardMotion, IDENTITY_MOTION, MAX_MOTION_AGE_MS, movePoint, sampleMotionFrame, type MotionFrame, type MotionMatrix } from './trackMotion';

export type MotionAnchor = { tracks: ScanTrack[]; frame: MotionFrame | null; receivedAt: number };
type MotionTrack = { track: ScanTrack; polygon: number[][]; matrix: MotionMatrix; frame: MotionFrame | null; time: number; lost: boolean; updates: number };

function cardPolygon(track: ScanTrack): number[][] {
  const [x1, y1, x2, y2] = track.box;
  return track.quadrilateral?.length === 4 ? track.quadrilateral : [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
}

export default function useMotionTracking(viewport: RefObject<HTMLDivElement>, video: RefObject<HTMLVideoElement>, active: boolean,
  paused: boolean, tracks: ScanTrack[], anchor: RefObject<MotionAnchor | null>) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const captureCanvas = useRef<HTMLCanvasElement | null>(null);
  const history = useRef<MotionFrame[]>([]);
  const motion = useRef(new Map<string, MotionTrack>());
  const lastAnchor = useRef<MotionAnchor | null>(null);
  const nodes = useRef<(HTMLElement | SVGElement)[]>([]);

  const reset = useCallback(() => {
    history.current = []; motion.current.clear(); lastAnchor.current = null;
    for (const node of nodes.current) { node.style.visibility = 'hidden'; node.dataset.motionState = 'lost'; }
    if (canvas.current) canvas.current.width = canvas.current.height = 0;
    if (captureCanvas.current) captureCanvas.current.width = captureCanvas.current.height = 0;
  }, []);

  const capture = useCallback((source: HTMLCanvasElement): MotionFrame | null => {
    if (!captureCanvas.current) captureCanvas.current = document.createElement('canvas');
    try { return sampleMotionFrame(source, source.width, source.height, captureCanvas.current); }
    catch { return null; }
  }, []);

  const advance = useCallback((entry: MotionTrack, frame: MotionFrame) => {
    // Retry from the last good image after blur; the matcher still enforces its 120 ms gap limit.
    if (!entry.frame || frame.time <= entry.frame.time) return;
    const delta = estimateCardMotion(entry.frame, frame, entry.polygon);
    if (!delta) { entry.lost = true; return; }
    entry.lost = false;
    entry.matrix = composeMotion(delta, entry.matrix);
    entry.polygon = entry.polygon.map(point => movePoint(point, delta));
    entry.frame = frame; entry.updates++;
  }, []);

  const paint = useCallback(() => {
    const now = performance.now();
    for (const node of nodes.current) {
      const entry = motion.current.get(node.dataset.motionTrack || '');
      const visible = !!entry && !entry.lost && now - entry.time <= MAX_MOTION_AGE_MS;
      node.style.visibility = visible ? '' : 'hidden';
      node.dataset.motionState = !visible ? 'lost' : entry.updates ? 'flow' : 'detected';
      if (!entry || !visible) continue;
      node.dataset.motionUpdates = String(entry.updates);
      if (node instanceof SVGElement) {
        const [a, b, c, d, e, f] = entry.matrix;
        node.setAttribute('transform', `matrix(${a} ${b} ${c} ${d} ${e*1000} ${f*1000})`);
      } else {
        const points = entry.polygon, xs = points.map(point => point[0]), ys = points.map(point => point[1]);
        const left = Math.min(...xs), top = Math.min(...ys), width = Math.max(...xs)-left, height = Math.max(...ys)-top;
        node.style.left = `${left*100}%`; node.style.top = `${top*100}%`;
        node.style.width = `${width*100}%`; node.style.height = `${height*100}%`;
        const label = node.firstElementChild as HTMLElement | null;
        if (label && entry.track.quadrilateral?.length === 4 && width > 0 && height > 0) {
          label.style.left = `${((points[0][0]+points[1][0])/2-left)*100/width}%`;
          label.style.top = `${((points[0][1]+points[1][1])/2-top)*100/height}%`;
        }
      }
    }
  }, []);

  useLayoutEffect(() => {
    nodes.current = [...(viewport.current?.querySelectorAll<HTMLElement | SVGElement>('[data-motion-track]') || [])];
    if (!active) return;
    const liveKeys = new Set(tracks.map(track => track.track_id + ':' + track.generation));
    for (const key of motion.current.keys()) if (!liveKeys.has(key)) motion.current.delete(key);
    const incoming = anchor.current;
    if (incoming && incoming !== lastAnchor.current) {
      lastAnchor.current = incoming; motion.current.clear();
      for (const track of incoming.tracks) {
        const entry: MotionTrack = { track, polygon: cardPolygon(track), matrix: [...IDENTITY_MOTION], frame: incoming.frame,
          time: incoming.frame?.time ?? incoming.receivedAt, lost: false, updates: 0 };
        for (const frame of history.current) advance(entry, frame);
        motion.current.set(track.track_id + ':' + track.generation, entry);
      }
    }
    if (paused) for (const node of nodes.current) node.style.visibility = 'hidden';
    else paint();
  });

  useEffect(() => {
    if (!active || paused) { reset(); return; }
    const media = video.current;
    if (!media) return;
    let stopped = false, callback = 0, fallback = 0, lastTime = -1;
    const tick = () => {
      if (stopped) return;
      if (media.readyState >= 2 && !media.paused && !media.ended && media.currentTime !== lastTime) {
        lastTime = media.currentTime;
        if (!canvas.current) canvas.current = document.createElement('canvas');
        try {
          const frame = sampleMotionFrame(media, media.videoWidth, media.videoHeight, canvas.current);
          if (frame) {
            history.current = [...history.current.filter(item => frame.time - item.time <= MAX_MOTION_AGE_MS), frame];
            for (const entry of motion.current.values()) advance(entry, frame);
          }
        } catch { for (const entry of motion.current.values()) entry.lost = true; }
      }
      paint();
      if (typeof media.requestVideoFrameCallback === 'function') callback = media.requestVideoFrameCallback(tick);
      else fallback = requestAnimationFrame(tick);
    };
    tick();
    const expiry = setInterval(paint, 100);
    return () => {
      stopped = true; if (callback) media.cancelVideoFrameCallback(callback); cancelAnimationFrame(fallback); clearInterval(expiry); reset();
    };
  }, [active, paused, video, advance, paint, reset]);

  return { capture, reset };
}
