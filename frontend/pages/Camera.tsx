import { useCallback, useEffect, useRef, useState, type CSSProperties, type SetStateAction } from 'react';
import { ArrowLeft, Camera, CameraSlash, Check, Crosshair, DownloadSimple, Info, MagnifyingGlass, Pause, Play, Plus, Scan, SlidersHorizontal, SpeakerHigh, X } from '@phosphor-icons/react';
import { api, money, useStore } from '../api';
import type { Candidate, Price, SessionCard } from '../types';
import CenteringResult from '../components/Centering';
import CaptureReview from '../components/CaptureReview';
import CameraGuidance from '../components/CameraGuidance';
import ScanFeedback from '../components/ScanFeedback';
import { CardArt } from '../components/CardTile';
import RecognitionPanel, { type ScanTrack } from '../components/RecognitionPanel';
import useMotionTracking, { type MotionAnchor } from '../components/useMotionTracking';
import type { MotionFrame } from '../components/trackMotion';
import '../components/scanReview.css';
import '../components/scanWorkspace.css';

type Source = 'camera' | 'image' | 'video';
type RecognitionState = {
  tracks: ScanTrack[];
  result?: { track: ScanTrack; source: Source };
  recognized: Map<string, string>;
};
const isRecognized = (track: ScanTrack) => track.status === 'confirmed' && track.quality.usable && !!track.candidates[0]?.card;
type Detector = { id: string; model?: string; real_photo_validated?: boolean };
type LiveStatus = { models: Detector[]; active: string | null; pose_active?: string | null; pose_models?: Detector[] };
type ConfigurationStamp = { configuration_id: number; configuration_revision: number };
type Frame = ConfigurationStamp & { type: 'frame'; tracks: ScanTrack[]; priority_track_id?: string | null; timing_ms: { detect_track: number }; suggested_interval_ms: number; experimental?: boolean };
type Identity = ConfigurationStamp & { type: 'identity'; track_id: string; generation: string; status: string; candidates: Candidate[]; ocr: ScanTrack['ocr']; evidence?: ScanTrack['capture']; centering?: ScanTrack['centering']; votes: number; consensus_required?: number };
type Settings = { model: string; poseModel: string; usePose: boolean; confidence: number };
type Summary = { count: number; p50: number; p95: number; detectorP50: number; detectorP95: number };
const IMAGE_LIMIT = 20 * 1024 * 1024;
const VIDEO_LIMIT = 200 * 1024 * 1024;

function waitForMedia(element: HTMLMediaElement | HTMLImageElement, event: string, signal: AbortSignal, load: () => void) {
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      element.removeEventListener(event, loaded); element.removeEventListener('error', failed);
      signal.removeEventListener('abort', aborted);
      if (error) reject(error); else resolve();
    };
    const loaded = () => finish();
    const failed = () => finish(new Error('Không giải mã được tệp. Chọn ảnh PNG/JPEG/WEBP hoặc video MP4/WebM hỗ trợ trong trình duyệt.'));
    const aborted = () => finish(new DOMException('Cancelled', 'AbortError'));
    const timeout = setTimeout(failed, 15000);
    element.addEventListener(event, loaded, { once: true }); element.addEventListener('error', failed, { once: true });
    signal.addEventListener('abort', aborted, { once: true });
    if (signal.aborted) aborted(); else load();
  });
}

export default function CameraPage() {
  const { ready, saved, toggleSaved } = useStore();
  const video = useRef<HTMLVideoElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const trackingAnchor = useRef<MotionAnchor | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const objectUrl = useRef<string | null>(null);
  const mediaAbort = useRef<AbortController | null>(null);
  const cancelPreviewMeter = useRef<() => void>(() => {});
  const socket = useRef<WebSocket | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const sendInterval = useRef(250);
  const inFlight = useRef<{ configurationId: number; revision: number; started: number | null; motionFrame: MotionFrame | null } | null>(null);
  const requestFrame = useRef<() => void>(() => {});
  const pausedRef = useRef(false);
  const generation = useRef(0);
  const configurationId = useRef(0);
  const configurationRevision = useRef<number | null>(null);
  const configurationStarted = useRef(0);
  const activeSource = useRef<Source | null>(null);
  const settingsRef = useRef<Settings>({ model: '', poseModel: '', usePose: false, confidence: .30 });
  const lastResult = useRef(0);
  const samples = useRef<{ roundtrip: number; detector: number }[]>([]);
  const priceRequests = useRef(new Map<string, number>());
  const hiddenCaptures = useRef(new Set<string>());
  const audio = useRef<AudioContext | null>(null);
  const lastBeep = useRef(0);
  const duplicatePanel = useRef<HTMLDivElement>(null);
  const reviewPanel = useRef<HTMLDivElement>(null);
  const sessionPanel = useRef<HTMLElement>(null);
  const resumeAfterReview = useRef(false);
  const [sessionReview, setSessionReview] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const autoRecorded = useRef<Set<string>>(new Set());
  const selectedTrackKey = useRef('');
  const singleDialog = useRef<HTMLDialogElement>(null);
  const pauseButton = useRef<HTMLButtonElement>(null);
  const reviewedTracks = useRef(new Set<string>());
  const blockedPrinting = useRef<string | null>(null);
  const emptyFrameSince = useRef<number | null>(null);
  const singleSaveId = useRef(0);
  const singleAwaitingFrame = useRef(false);
  const [scanMode, setScanMode] = useState<'single' | 'continuous'>('continuous');
  const [singleResult, setSingleResult] = useState<ScanTrack | null>(null);
  const [source, setSource] = useState<Source>('camera');
  const [file, setFile] = useState<File | null>(null);
  const [hasPreview, setHasPreview] = useState(false);
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [paused, setPaused] = useState(false);
  const [configuring, setConfiguring] = useState(false);
  const [configurationFailed, setConfigurationFailed] = useState(false);
  const [error, setError] = useState('');
  const [recognition, setRecognition] = useState<RecognitionState>(() => ({ tracks: [], recognized: new Map() }));
  const tracks = recognition.tracks;
  const setTracks = useCallback((update: SetStateAction<ScanTrack[]>, recognitionSource?: Source) => {
    if (!recognitionSource) selectedTrackKey.current = '';
    setRecognition(previous => {
      const next = typeof update === 'function' ? update(previous.tracks) : update;
      if (!recognitionSource) return { ...previous, tracks: next, recognized: new Map() };
      const ready = next.filter(isRecognized);
      const newlyRecognized = ready.filter(track => previous.recognized.get(track.track_id + ':' + track.generation) !== track.candidates[0].card_id);
      const recognized = newlyRecognized.length ? new Map(previous.recognized) : previous.recognized;
      for (const track of newlyRecognized) recognized.set(track.track_id + ':' + track.generation, track.candidates[0].card_id);
      const latest = newlyRecognized.find(track => track.track_id + ':' + track.generation === selectedTrackKey.current)
        || newlyRecognized.find(track => track.priority) || newlyRecognized[0] || ready.find(track =>
        track.track_id === previous.result?.track.track_id && track.generation === previous.result.track.generation
        && track.candidates[0].card_id === previous.result.track.candidates[0]?.card_id);
      return { tracks: next, recognized, result: latest ? { track: latest, source: recognitionSource } : previous.result };
    });
  }, []);
  const motionTracking = useMotionTracking(viewport, video, running && source !== 'image', paused, tracks, trackingAnchor);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [device, setDevice] = useState('');
  const [detectors, setDetectors] = useState<Detector[]>([]);
  const [model, setModel] = useState('');
  const [poseModels, setPoseModels] = useState<Detector[]>([]);
  const [poseModel, setPoseModel] = useState('');
  const [usePose, setUsePose] = useState(false);
  const [confidence, setConfidence] = useState(.30);
  const [autoAddCamera, setAutoAddCamera] = useState(true);
  const [autoAddVideo, setAutoAddVideo] = useState(true);
  const [autoAddFile, setAutoAddFile] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [latency, setLatency] = useState<number | null>(null);
  const [roundtrip, setRoundtrip] = useState<number | null>(null);
  const [aiFps, setAiFps] = useState<number | null>(null);
  const [previewFps, setPreviewFps] = useState<number | null>(null);
  const [previewMethod, setPreviewMethod] = useState('unavailable');
  const [videoRatio, setVideoRatio] = useState(4 / 3);
  const [session, setSession] = useState<SessionCard[]>([]);
  const [addedKey, setAddedKey] = useState<string>();
  const [priceTarget, setPriceTarget] = useState<ScanTrack | null>(null);
  const lastPriceCard = useRef('');
  const [duplicates, setDuplicates] = useState<SessionCard[]>([]);
  const [reviewRevision, setReviewRevision] = useState(0);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [soundUnavailable, setSoundUnavailable] = useState(false);
  const [sessionNotice, setSessionNotice] = useState('');
  const [undoSession, setUndoSession] = useState<SessionCard[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [events, setEvents] = useState<{ time: string; text: string }[]>([]);
  const [debug, setDebug] = useState(false);
  const [settings, setSettings] = useState(false);
  const selected = tracks.find(track => track.track_id === selectedId)
    || tracks.find(track => track.priority)
    || tracks.find(track => track.status === 'confirmed')
    || tracks.find(track => track.status === 'stabilizing')
    || tracks[0];
  const result = singleResult || recognition.result?.track || selected;
  const resultSource = recognition.result?.source || source;
  const retainedResult = !!recognition.result && !tracks.some(track => isRecognized(track)
    && track.track_id === result?.track_id && track.generation === result.generation
    && track.candidates[0].card_id === result.candidates[0]?.card_id);
  function selectTrack(id: string) {
    setSelectedId(id);
    const track = tracks.find(value => value.track_id === id);
    selectedTrackKey.current = track ? track.track_id + ':' + track.generation : '';
    if (track && isRecognized(track)) setRecognition(previous => ({ ...previous, result: { track, source } }));
  }
  const confirmedCount = tracks.filter(track => track.status === 'confirmed' && track.candidates[0]?.card).length;
  function isTrackInPreview(track: ScanTrack): boolean {
    const plane = viewport.current?.getBoundingClientRect();
    const clip = viewport.current?.parentElement?.getBoundingClientRect();
    if (!plane?.width || !plane.height || !clip?.width || !clip.height) return false;
    const x = plane.x + (track.box[0] + track.box[2]) * .5 * plane.width;
    const y = plane.y + (track.box[1] + track.box[3]) * .5 * plane.height;
    return x >= clip.left && x <= clip.right && y >= clip.top && y <= clip.bottom;
  }
  const activeDetector = usePose ? poseModels.find(value => value.id === poseModel) : detectors.find(value => value.id === model);
  const poseAvailable = !!poseModel && poseModels.some(value => value.id === poseModel);
  const modelReady = usePose ? poseAvailable : !!model;
  const experiment = !!activeDetector && !activeDetector.real_photo_validated;
  const measurement = (value: number | null) => value == null ? '—' : value.toFixed(1);
  const logEvent = useCallback((text: string) => {
    // Only caller-owned labels/codes enter this bounded log; never media, paths or server payloads.
    setEvents(previous => [...previous.slice(-39), { time: new Date().toLocaleTimeString('vi-VN'), text }]);
  }, []);

  const stop = useCallback((clearPicker = true) => {
    generation.current += 1; activeSource.current = null;
    clearTimeout(timer.current);
    requestFrame.current = () => {}; trackingAnchor.current = null; motionTracking.reset();
    mediaAbort.current?.abort(); mediaAbort.current = null;
    cancelPreviewMeter.current(); cancelPreviewMeter.current = () => {};
    const connection = socket.current;
    socket.current = null; connection?.close();
    stream.current?.getTracks().forEach(track => track.stop()); stream.current = null;
    if (video.current) { video.current.pause(); video.current.srcObject = null; video.current.removeAttribute('src'); video.current.load(); }
    image.current?.removeAttribute('src');
    if (canvas.current) { canvas.current.width = 0; canvas.current.height = 0; }
    if (objectUrl.current) { URL.revokeObjectURL(objectUrl.current); objectUrl.current = null; }
    if (clearPicker && fileInput.current) fileInput.current.value = '';
    configurationRevision.current = null; inFlight.current = null; pausedRef.current = false; lastResult.current = 0;
    autoRecorded.current.clear();
    reviewedTracks.current.clear(); blockedPrinting.current = null; emptyFrameSince.current = null;
    singleAwaitingFrame.current = false;
    setSingleResult(null);
    setAddedKey(undefined); setPriceTarget(null); lastPriceCard.current = '';
    const context = audio.current; audio.current = null;
    if (context) void context.close().catch(() => {});
    setFile(null); setHasPreview(false); setRunning(false); setStarting(false); setPaused(false); setTracks([]); setSelectedId('');
    setConfiguring(false); setConfigurationFailed(false); setAiFps(null); setPreviewFps(null); setPreviewMethod('unavailable');
  }, [motionTracking.reset, setTracks]);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    api<LiveStatus>('/live/status', { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      setDetectors(result.models); setModel(result.active || ''); setPoseModel(result.pose_active || ''); setPoseModels(result.pose_models || []);
      const defaultPose = !!result.pose_active && !!result.pose_models?.some(value => value.id === result.pose_active);
      setUsePose(defaultPose);
      settingsRef.current = { ...settingsRef.current, usePose: defaultPose, model: result.active || '', poseModel: result.pose_active || '' };
      if (!result.active) setError('Chưa có model sẵn sàng. Kiểm tra dịch vụ AI hoặc chọn model trong công cụ train.');
    }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => { controller.abort(); stop(); };
  }, [ready, stop]);

  function measurePreview(v: HTMLVideoElement, currentGeneration: number) {
    let callback = 0, fallback: ReturnType<typeof setInterval> | undefined;
    let lastTime = 0, lastFrames = 0;
    const measure = (now: number, frames: number) => {
      if (!Number.isFinite(frames) || frames <= 0) { lastTime = 0; setPreviewFps(null); return; }
      if (v.paused || v.ended) { lastTime = 0; setPreviewFps(null); return; }
      if (!lastTime || frames < lastFrames) { lastTime = now; lastFrames = frames; return; }
      if (now - lastTime >= 900) {
        setPreviewFps(Math.round((frames - lastFrames) * 10000 / (now - lastTime)) / 10);
        lastTime = now; lastFrames = frames;
      }
    };
    if (typeof v.requestVideoFrameCallback === 'function') {
      setPreviewMethod('requestVideoFrameCallback / presentedFrames');
      const next = (now: number, metadata: VideoFrameCallbackMetadata) => {
        if (generation.current !== currentGeneration) return;
        measure(now, metadata.presentedFrames); callback = v.requestVideoFrameCallback(next);
      };
      callback = v.requestVideoFrameCallback(next);
    } else if (typeof v.getVideoPlaybackQuality === 'function') {
      setPreviewMethod('playbackQuality / total minus dropped frames');
      fallback = setInterval(() => {
        if (generation.current !== currentGeneration) return;
        const quality = v.getVideoPlaybackQuality();
        measure(performance.now(), quality.totalVideoFrames - quality.droppedVideoFrames);
      }, 1000);
    } else { setPreviewMethod('unavailable'); setPreviewFps(null); }
    cancelPreviewMeter.current = () => { if (callback) v.cancelVideoFrameCallback(callback); clearInterval(fallback); };
  }

  function sendConfiguration(ws: WebSocket, next: Settings) {
    reviewedTracks.current.clear(); blockedPrinting.current = null; emptyFrameSince.current = null;
    configurationId.current += 1; configurationRevision.current = null; configurationStarted.current = performance.now();
    inFlight.current = null; lastResult.current = 0;
    trackingAnchor.current = null; motionTracking.reset();
    setTracks([]); setSelectedId(''); setConfiguring(true); setConfigurationFailed(false); setError('');
    setAiFps(null); setLatency(null); setRoundtrip(null); samples.current = []; setSummary(null);
    ws.send(JSON.stringify({ type: 'configure', configuration_id: configurationId.current, model: next.model || null,
      pose_model: next.usePose ? next.poseModel : null, use_pose: next.usePose, confidence: next.confidence, size: next.usePose ? 480 : 640 }));
    logEvent('Configuration requested #' + configurationId.current + ' / ' + (next.usePose ? 'pose' : 'bbox'));
  }

  async function start() {
    const picked = file;
    stop(false); setError(''); setStarting(true); setSummary(null); samples.current = []; sendInterval.current = 250;
    prepareSound();
    const currentGeneration = generation.current; activeSource.current = source;
    const controller = new AbortController(); mediaAbort.current = controller;
    logEvent('Source starting: ' + source);
    try {
      const v = video.current, img = image.current;
      if (!v || !img) throw new Error('Preview unavailable');
      if (source === 'camera') {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera cần localhost hoặc HTTPS.');
        const portrait = window.matchMedia('(max-width: 700px)').matches;
        const media = await navigator.mediaDevices.getUserMedia({ video: {
          deviceId: device ? { exact: device } : undefined, width: { ideal: portrait ? 720 : 1280 }, height: { ideal: portrait ? 1280 : 720 }, facingMode: { ideal: 'environment' },
          frameRate: { ideal: 60 },
        }, audio: false });
        if (currentGeneration !== generation.current) { media.getTracks().forEach(track => track.stop()); return; }
        stream.current = media; v.srcObject = media; await v.play();
        if (currentGeneration !== generation.current) return;
        // Device enumeration must not hold up or revive a stopped camera.
        void navigator.mediaDevices.enumerateDevices().then(values => {
          if (currentGeneration === generation.current) setDevices(values.filter(value => value.kind === 'videoinput'));
        }).catch(() => { if (currentGeneration === generation.current) logEvent('Camera list unavailable'); });
      } else {
        if (!picked) throw new Error('Chọn tệp trước khi quét.');
        setFile(picked); objectUrl.current = URL.createObjectURL(picked);
        const url = objectUrl.current;
        if (source === 'image') {
          await waitForMedia(img, 'load', controller.signal, () => { img.src = url; });
          if (currentGeneration !== generation.current) return;
          if (img.naturalWidth * img.naturalHeight > 40000000) throw new Error('Ảnh vượt giới hạn 40 megapixel. Hãy giảm kích thước.');
        } else {
          await waitForMedia(v, 'loadeddata', controller.signal, () => { v.src = url; v.load(); });
          if (currentGeneration !== generation.current) return;
          await v.play();
        }
      }
      if (currentGeneration !== generation.current) return;
      const width = source === 'image' ? img.naturalWidth : v.videoWidth;
      const height = source === 'image' ? img.naturalHeight : v.videoHeight;
      if (!width || !height) throw new Error('Nguồn không có khung hình hợp lệ.');
      setVideoRatio(width / height); setHasPreview(true);
      if (source !== 'image') measurePreview(v, currentGeneration);
      const defaultWs = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/v1/ws/scan`;
      const envWs = import.meta.env.VITE_WS_URL || (import.meta.env.VITE_API_URL ? import.meta.env.VITE_API_URL.replace(/^http/, 'ws').replace(/\/+$/, '') + '/api/v1/ws/scan' : '');
      const token = localStorage.getItem('pkmlens-session-token') || '';
      const targetWs = envWs ? envWs + (token ? `?token=${encodeURIComponent(token)}` : '') : defaultWs;
      const ws = new WebSocket(targetWs);
      socket.current = ws;
      let connectionError = false;
      ws.onopen = () => {
        if (socket.current !== ws || currentGeneration !== generation.current) return;
        setRunning(true); setStarting(false); sendConfiguration(ws, settingsRef.current);
        const sendFrame = () => {
          if (socket.current !== ws || currentGeneration !== generation.current) return;
          clearTimeout(timer.current);
          const c = canvas.current;
          const revision = configurationRevision.current, id = configurationId.current;
          if (configurationStarted.current && performance.now() - configurationStarted.current > 15000 && revision == null) {
            configurationStarted.current = 0; setConfiguring(false); setConfigurationFailed(true);
            setError('Dịch vụ chưa xác nhận cấu hình. Chọn lại cài đặt hoặc khởi động quét lại.'); logEvent('Configuration acknowledgement timeout');
          }
          if (inFlight.current?.started && performance.now() - inFlight.current.started > 15000) {
            stop(); setError('Không nhận được khung AI sau 15 giây. Hãy thử quét lại.'); logEvent('AI frame timeout'); return;
          }
          const mediaReady = source === 'image' ? img.complete && !!img.naturalWidth : v.readyState >= 2 && !v.ended;
          if (!pausedRef.current && revision != null && !inFlight.current && c && mediaReady
              && ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 500000) {
            const frameWidth = source === 'image' ? img.naturalWidth : v.videoWidth;
            const frameHeight = source === 'image' ? img.naturalHeight : v.videoHeight;
            const scale = Math.min(1, 1280 / Math.max(frameWidth, frameHeight));
            c.width = Math.max(1, Math.round(frameWidth * scale)); c.height = Math.max(1, Math.round(frameHeight * scale));
            const pending = { configurationId: id, revision, started: null as number | null, motionFrame: null as MotionFrame | null };
            inFlight.current = pending;
            try {
              const context = c.getContext('2d');
              if (!context) throw new Error('Canvas unavailable');
              context.drawImage(source === 'image' ? img : v, 0, 0, c.width, c.height);
              if (source !== 'image') pending.motionFrame = motionTracking.capture(c);
              c.toBlob(blob => {
                if (inFlight.current !== pending) return;
                if (blob && socket.current === ws && generation.current === currentGeneration && !pausedRef.current
                    && configurationId.current === id && configurationRevision.current === revision && ws.readyState === WebSocket.OPEN) {
                  pending.started = performance.now(); ws.send(blob);
                } else { inFlight.current = null; if (!blob) logEvent('Frame encode failed'); }
              }, 'image/jpeg', .82);
            } catch {
              stop(); setError('Không mã hóa được khung hình. Hãy chọn nguồn khác.'); logEvent('Frame encode failed'); return;
            }
          }
          timer.current = setTimeout(sendFrame, inFlight.current ? 100 : sendInterval.current);
        };
        requestFrame.current = () => { clearTimeout(timer.current); timer.current = setTimeout(sendFrame, 0); };
        sendFrame();
      };
      ws.onmessage = event => {
        if (socket.current !== ws || currentGeneration !== generation.current) return;
        let value: Frame | Identity | (ConfigurationStamp & { type: 'configured'; pose_model: string | null })
          | { type: 'error'; detail: string; configuration_id?: number; configuration_revision?: number } | { type: 'ready' };
        try { value = JSON.parse(event.data); } catch { logEvent('Invalid AI message'); return; }
        if (value.type === 'ready') return;
        if (value.configuration_id !== configurationId.current) return;
        if (value.type === 'configured') {
          if (!Number.isInteger(value.configuration_revision) || value.configuration_revision < 1
              || (configurationRevision.current != null && value.configuration_revision !== configurationRevision.current)) return;
          const desired = settingsRef.current.usePose ? settingsRef.current.poseModel : null;
          if (value.pose_model !== desired) { configurationStarted.current = 0; setConfiguring(false); setConfigurationFailed(true); setError('Model AI xác nhận không khớp lựa chọn. Hãy chọn lại.'); return; }
          configurationRevision.current = value.configuration_revision; configurationStarted.current = 0;
          setConfiguring(false); setConfigurationFailed(false); connectionError = false; logEvent('Configuration accepted #' + value.configuration_id); requestFrame.current(); return;
        }
        if (value.type === 'error') {
          if (configurationRevision.current != null && value.configuration_revision !== configurationRevision.current) return;
          inFlight.current = null; connectionError = true; setTracks([]); setSelectedId(''); setSingleResult(null);
          trackingAnchor.current = null; motionTracking.reset();
          configurationRevision.current = null; configurationStarted.current = 0; setConfiguring(false); setConfigurationFailed(true);
          const labels: Record<string, string> = {
            pose_detector_not_active: 'Pose chưa sẵn sàng. Tắt pose để dùng model bbox.',
            invalid_config: 'Cấu hình bị từ chối. Hãy chọn lại cài đặt.',
            card_detector_not_activated: 'Chưa có model YOLO được kích hoạt.',
          };
          const code = Object.hasOwn(labels, value.detail) ? value.detail : 'inference_failed';
          setError(labels[code] || 'Máy quét gặp lỗi. Chọn lại cài đặt hoặc thử quét lại.'); logEvent('AI error: ' + code); return;
        }
        if (value.configuration_revision !== configurationRevision.current) return;
        if (pausedRef.current) { if (value.type === 'frame') inFlight.current = null; return; }
        if (value.type === 'frame') {
          singleAwaitingFrame.current = false;
          const pending = inFlight.current; inFlight.current = null;
          const now = performance.now();
          if (value.tracks.length) emptyFrameSince.current = null;
          else {
            emptyFrameSince.current ??= now;
            if (now - emptyFrameSince.current >= 750) {
              reviewedTracks.current.clear(); blockedPrinting.current = null;
            }
          }
          trackingAnchor.current = { tracks: value.tracks, frame: pending?.motionFrame ?? null, receivedAt: now };
          setTracks(previous => value.tracks.map(track => {
            const old = previous.find(item => item.track_id === track.track_id && item.generation === track.generation);
            const key = track.track_id + ':' + track.generation;
            return { ...track, priority: track.track_id === value.priority_track_id, ocr: track.ocr || (track.quality.usable ? old?.ocr : undefined),
              capture: !hiddenCaptures.current.has(key) && old?.capture && old.capture.sequence === track.evidence_sequence ? old.capture : undefined };
          }), source);
          if (lastResult.current) setAiFps(Math.round(10000 / (now - lastResult.current)) / 10);
          lastResult.current = now;
          const detector = value.timing_ms.detect_track;
          setLatency(Number.isFinite(detector) ? detector : null);
          if (pending?.started && pending.configurationId === value.configuration_id && pending.revision === value.configuration_revision && Number.isFinite(detector)) {
            const elapsed = now - pending.started; setRoundtrip(elapsed);
            samples.current = [...samples.current.slice(-599), { roundtrip: elapsed, detector }];
            const times = samples.current.map(item => item.roundtrip).sort((a, b) => a - b);
            const processing = samples.current.map(item => item.detector).sort((a, b) => a - b);
            const percentile = (values: number[], percent: number) => Math.round(values[Math.max(0, Math.ceil(values.length * percent) - 1)]);
            setSummary({ count: times.length, p50: percentile(times, .5), p95: percentile(times, .95), detectorP50: percentile(processing, .5), detectorP95: percentile(processing, .95) });
          }
          sendInterval.current = Math.max(16, Math.min(2000, value.suggested_interval_ms || 200));
          // The detector interval includes time already spent awaiting this frame.
          clearTimeout(timer.current);
          timer.current = setTimeout(() => requestFrame.current(), Math.max(0, sendInterval.current - (pending?.started ? now-pending.started : 0)));
        } else if (value.type === 'identity') {
          setTracks(previous => previous.map(track => track.track_id === value.track_id && track.generation === value.generation
            ? { ...track, candidates: value.candidates, status: value.status, ocr: value.ocr, centering: value.centering, capture: hiddenCaptures.current.has(track.track_id + ':' + track.generation) ? undefined : value.evidence, votes: value.votes, consensus_required: value.consensus_required ?? track.consensus_required } : track), source);
        }
      };
      ws.onerror = () => {
        if (socket.current !== ws) return;
        connectionError = true; stop();
        const isStaticHost = !import.meta.env.VITE_WS_URL && !import.meta.env.VITE_API_URL && location.hostname.includes('vercel.app');
        setError(isStaticHost ? 'Chưa kết nối máy chủ AI Python. Cần cấu hình VITE_API_URL hoặc VITE_WS_URL trên Vercel để quét thẻ.' : 'Chưa kết nối được dịch vụ AI. Kiểm tra máy chủ và thử lại.');
        logEvent('AI socket error');
      };
      ws.onclose = () => {
        if (socket.current !== ws) return;
        stop(); if (!connectionError) setError('Kết nối máy quét đã đóng. Bạn có thể quét lại.'); logEvent('AI socket closed');
      };
    } catch (reason) {
      if (currentGeneration !== generation.current) return;
      const name = (reason as Error).name;
      const message = name === 'NotAllowedError'
        ? 'Camera chưa được cho phép. Cấp quyền camera trong trình duyệt rồi bấm bật lại.'
        : name === 'NotFoundError' ? 'Không tìm thấy camera. Kết nối webcam và thử lại.' : name === 'NotSupportedError' ? 'Trình duyệt không hỗ trợ codec video này. Chọn MP4/WebM khác.' : (reason as Error).message;
      stop(); setError(message); logEvent('Source start failed: ' + source);
    }
  }

  function chooseFile(picked?: File) {
    stop(false); setError('');
    if (!picked) return;
    const extension = picked.name.split('.').pop()?.toLowerCase() || '';
    const types: Record<string, string[]> = source === 'image'
      ? { png: ['image/png'], jpg: ['image/jpeg'], jpeg: ['image/jpeg'], webp: ['image/webp'] }
      : { mp4: ['video/mp4'], webm: ['video/webm'] };
    if (!types[extension] || (picked.type && !types[extension].includes(picked.type))) {
      if (fileInput.current) fileInput.current.value = '';
      setError('Chỉ nhận PNG/JPEG/WEBP cho ảnh, MP4/WebM cho video.'); logEvent('File rejected: unsupported type'); return;
    }
    if (!picked.size || picked.size > (source === 'image' ? IMAGE_LIMIT : VIDEO_LIMIT)) {
      if (fileInput.current) fileInput.current.value = '';
      setError(source === 'image' ? 'Ảnh phải từ 1 byte đến 20 MiB.' : 'Video phải từ 1 byte đến 200 MiB.'); logEvent('File rejected: size limit'); return;
    }
    setFile(picked); logEvent('Local file selected: ' + source);
  }
  function togglePause() {
    const ws = socket.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    pausedRef.current = !pausedRef.current; setPaused(pausedRef.current); lastResult.current = 0; setAiFps(null);
    trackingAnchor.current = null; motionTracking.reset();
    ws.send(JSON.stringify({ type: pausedRef.current ? 'pause' : 'resume' }));
    if (pausedRef.current) {
      // Cancel an encode that has not been sent; an outstanding sent frame remains fenced until received.
      if (inFlight.current?.started == null) inFlight.current = null;
      if (source === 'video') { video.current?.pause(); cancelPreviewMeter.current(); setPreviewFps(null); }
    } else if (source === 'video' && video.current) {
      const currentGeneration = generation.current, media = video.current;
      void media.play().then(() => {
        if (generation.current === currentGeneration && !pausedRef.current) measurePreview(media, currentGeneration);
      }).catch(() => {
        if (generation.current === currentGeneration) { stop(); setError('Không tiếp tục được video. Chọn lại tệp.'); }
      });
    }
    if (!pausedRef.current) requestFrame.current();
    logEvent(pausedRef.current ? 'Inference paused' : 'Inference resumed');
  }

  useEffect(() => {
    if (scanMode !== 'single' || !running || pausedRef.current || configuring || singleResult || singleAwaitingFrame.current) return;
    const eligible = tracks.filter(track => isRecognized(track) && isTrackInPreview(track)
      && track.candidates[0].card_id !== blockedPrinting.current
      && !reviewedTracks.current.has(track.track_id + ':' + track.generation + ':' + track.candidates[0].card_id));
    const track = eligible.find(track => track.track_id === selectedId) || eligible.find(track => track.priority) || eligible[0];
    if (!track) return;
    reviewedTracks.current.add(track.track_id + ':' + track.generation + ':' + track.candidates[0].card_id);
    blockedPrinting.current = track.candidates[0].card_id;
    autoRecorded.current.add(track.track_id + ':' + track.generation);
    setSingleResult(track);
    togglePause();
  }, [tracks, running, scanMode, paused, configuring, singleResult, selectedId]);

  useEffect(() => {
    if (!singleResult) return;
    const dialog = singleDialog.current;
    if (!dialog) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    dialog.querySelector<HTMLElement>('#scan-review-title')?.focus();
    return () => { dialog.close(); document.body.style.overflow = overflow; pauseButton.current?.focus(); };
  }, [singleResult]);

  function finishSingle(card?: SessionCard) {
    if (!singleResult) return;
    if (card) saveCard(card, true);
    else setSessionNotice('Đã bỏ qua lá thẻ. Đưa lá tiếp theo vào khung.');
    singleAwaitingFrame.current = true;
    setSingleResult(null);
    if (pausedRef.current) togglePause();
  }
  function configure(nextModel: string, nextConfidence: number, nextUsePose = usePose) {
    setAddedKey(undefined); setPriceTarget(null); lastPriceCard.current = '';
    const next = { model: nextModel, confidence: nextConfidence, usePose: nextUsePose && poseAvailable, poseModel };
    settingsRef.current = next; setModel(nextModel); setConfidence(nextConfidence); setUsePose(next.usePose); setTracks([]); setSelectedId('');
    if (socket.current?.readyState === WebSocket.OPEN) sendConfiguration(socket.current, next);
  }
  const autoSaveActive = source === 'camera' ? autoAddCamera : source === 'video' ? autoAddVideo : autoAddFile;
  const editingEntry = session.find(item => item.trackKey === editingKey);
  const printingCount = new Set(session.filter(item => item.card_id).map(item => item.card_id)).size;
  const sessionTotalVnd = session.reduce((sum, item) => sum + (item.priceVnd ?? 0), 0);
  const pricedCount = session.filter(item => item.priceVnd != null).length;
  const added = session.find(item => item.trackKey === addedKey);
  const pricedEntry = [...session].reverse().find(item => item.card_id === priceTarget?.candidates[0]?.card_id);
  const panelSavedCard = editingEntry || (result ? [...session].reverse().find(item => (item.sourceTrackKey || item.trackKey) === result.track_id + ':' + result.generation) : undefined);
  const syncPanelPrice = useCallback((key: string, cardId: string, variant: string, quote: Price, revision: number) => {
    if ((priceRequests.current.get(key) ?? 0) !== revision || quote.variant !== variant || quote.condition !== 'NM') return;
    setSession(previous => {
      let changed = false;
      const next = previous.map(item => {
        if (item.trackKey !== key || item.card_id !== cardId || item.variant !== variant || item.priceQuote === quote) return item;
        changed = true;
        return { ...item, priceQuote: quote, priceVnd: quote.amount_vnd, priceSource: quote.source,
          priceState: quote.amount_vnd != null ? 'ready' as const : 'missing' as const };
      });
      return changed ? next : previous;
    });
  }, []);

  useEffect(() => {
    if (!running || scanMode !== 'continuous') return;
    const track = tracks.find(item => isRecognized(item) && isTrackInPreview(item));
    const cardId = track?.candidates[0]?.card_id;
    if (track && cardId && lastPriceCard.current !== cardId) {
      lastPriceCard.current = cardId; setPriceTarget(track);
    }
  }, [tracks, running, scanMode]);

  useEffect(() => {
    if (!editingKey) return;
    reviewPanel.current?.focus();
    reviewPanel.current?.scrollIntoView({ block: 'start' });
  }, [editingKey]);

  function openSession() {
    resumeAfterReview.current = running && !pausedRef.current;
    if (resumeAfterReview.current) togglePause();
    setSessionReview(true);
    requestAnimationFrame(() => { sessionPanel.current?.focus(); sessionPanel.current?.scrollIntoView({ block: 'start' }); });
  }
  function closeSession() {
    setSessionReview(false); setEditingKey(null);
    if (resumeAfterReview.current && running && pausedRef.current) togglePause();
    resumeAfterReview.current = false;
  }
  function addAnotherCopy(entry: SessionCard) {
    const sourceTrackKey = entry.sourceTrackKey || entry.trackKey;
    resolveDuplicate({ ...entry, sourceTrackKey, trackKey: sourceTrackKey + ':copy:' + ++singleSaveId.current }, true);
  }

  function prepareSound(enabled = soundEnabled) {
    if (!enabled) return;
    try {
      const context = audio.current || new AudioContext();
      audio.current = context;
      void context.resume().then(() => {
        if (audio.current === context) setSoundUnavailable(context.state !== 'running');
      }).catch(() => { if (audio.current === context) setSoundUnavailable(true); });
    } catch { setSoundUnavailable(true); }
  }

  function announceAddition(count: number, entry: SessionCard) {
    setAddedKey(entry.trackKey);
    setSessionNotice('Đã thêm ' + count + ' lá. Tổng ' + (session.length + count) + ' lá trong phiên. Đưa lá tiếp theo vào khung.');
    const context = audio.current;
    if (!soundEnabled || !context || context.state !== 'running' || performance.now() - lastBeep.current < 150) return;
    try {
      const oscillator = context.createOscillator(), gain = context.createGain();
      const now = context.currentTime;
      oscillator.frequency.value = 880;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(.035, now + .01);
      gain.gain.exponentialRampToValueAtTime(.001, now + .14);
      oscillator.connect(gain); gain.connect(context.destination);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      oscillator.start(now); oscillator.stop(now + .15);
      lastBeep.current = performance.now();
    } catch { setSoundUnavailable(true); }
  }

  function recordAndFetchPrice(entryKey: string, cardId: string, variant: string | null | undefined, similarity: number | undefined, autoAdded: boolean, entrySource = source) {
    if (!cardId) return;
    const request = (priceRequests.current.get(entryKey) || 0) + 1;
    priceRequests.current.set(entryKey, request);
    setSession(previous => previous.map(item => item.trackKey === entryKey && item.card_id === cardId
      ? { ...item, priceState: 'loading' } : item));
    void api<{ scan_id: string; variant: string; variant_label: string; quote: Price; added_to_collection: boolean }>('/scan/record', {
      method: 'POST',
      body: JSON.stringify({ card_id: cardId, variant: variant || null, condition: 'NM', similarity: similarity ?? null, source: entrySource, auto_added: autoAdded, fetch_price: true }),
    }).then(res => {
      if (priceRequests.current.get(entryKey) !== request) return;
      setSession(previous => previous.map(item => (item.trackKey === entryKey && item.card_id === cardId)
        ? { ...item, variant: item.variant ?? res.variant, variantLabel: item.variant ? item.variantLabel : res.variant_label, priceVnd: res.quote?.amount_vnd ?? item.priceVnd, priceSource: res.quote?.source ?? item.priceSource,
          priceQuote: res.quote?.amount_vnd != null ? res.quote : item.priceQuote,
          priceState: res.quote?.amount_vnd != null || item.priceVnd != null ? 'ready' : 'missing' }
        : item));
      if (res.quote?.amount_vnd != null) logEvent('Fetched live price: ' + money(res.quote.amount_vnd));
    }).catch(() => {
      if (priceRequests.current.get(entryKey) !== request) return;
      setSession(previous => previous.map(item => item.trackKey === entryKey && item.card_id === cardId
        ? { ...item, priceState: 'error' } : item));
    });
  }

  function addConfirmedTracks(readyTracks: ScanTrack[], automatic: boolean) {
    const additions: SessionCard[] = [], repeated: SessionCard[] = [];
    for (const track of readyTracks) {
      const best = track.candidates[0];
      if (track.status !== 'confirmed' || !track.quality.usable || !best?.card) continue;
      if (automatic && !isTrackInPreview(track)) continue;
      const trackKey = track.track_id + ':' + track.generation;
      if ((automatic && autoRecorded.current.has(trackKey)) || session.some(item => item.trackKey === trackKey)
          || duplicates.some(item => item.trackKey === trackKey)) continue;
      autoRecorded.current.add(trackKey);
      const entry: SessionCard = {
        ...best, capture: track.capture, centering: track.centering, variant: null, variantLabel: 'Chưa xác minh',
        source, stillImageRepeated: source === 'image', trackKey, autoAdded: automatic,
        priceVnd: best.card.reference_price?.amount_vnd ?? null, priceSource: best.card.reference_price?.source ?? null,
        priceQuote: best.card.reference_price, priceState: automatic || autoSaveActive ? 'loading' : undefined,
      };
      // shortcut: matching printings cannot identify a physical copy; require a choice before counting another.
      if ([...session, ...additions].some(item => item.card_id === best.card_id)) {
        repeated.push(entry); continue;
      }
      additions.push(entry);
      if (!saved.includes(best.card_id)) toggleSaved(best.card_id);
      if (automatic || autoSaveActive) recordAndFetchPrice(trackKey, best.card_id, null, best.similarity, automatic);
    }
    if (additions.length) {
      setUndoSession(session);
      setSession(previous => [...previous, ...additions]);
      announceAddition(additions.length, additions[additions.length - 1]);
    }
    if (repeated.length) {
      setDuplicates(previous => [...previous, ...repeated]);
      setSessionNotice('Bản in đã có trong phiên. Chọn Bỏ qua hoặc Thêm bản nữa.');
    }
  }

  useEffect(() => {
    if (running && scanMode === 'continuous' && autoSaveActive) addConfirmedTracks(tracks, true);
  }, [tracks, running, scanMode, autoSaveActive, source, saved, toggleSaved, session, duplicates, soundEnabled]);

  useEffect(() => {
    const refreshEvidence = (item: SessionCard) => {
      const track = tracks.find(t => item.trackKey === t.track_id + ':' + t.generation);
      return track?.status === 'confirmed'
        ? { ...item, centering: track.centering || item.centering, capture: hiddenCaptures.current.has(item.trackKey!) ? undefined : track.capture || item.capture } : item;
    };
    setSession(previous => previous.map(refreshEvidence));
    setDuplicates(previous => previous.map(refreshEvidence));
  }, [tracks]);

  function saveCard(card: SessionCard, single = false) {
    const reviewEntry = single ? undefined : editingEntry;
    const sourceTrackKey = result ? result.track_id + ':' + result.generation : undefined;
    const existing = single ? undefined : reviewEntry || (result ? [...session].reverse().find(item => (item.sourceTrackKey || item.trackKey) === sourceTrackKey) : undefined);
    const trackKey = single ? sourceTrackKey + ':single:' + ++singleSaveId.current : existing?.trackKey || sourceTrackKey;
    const entrySource = reviewEntry?.source || resultSource;
    const autoSaveResult = entrySource === 'camera' ? autoAddCamera : entrySource === 'video' ? autoAddVideo : autoAddFile;
    const samePrinting = existing?.card_id === card.card_id && existing?.variant === card.variant;
    const entry: SessionCard = {
      ...card, capture: reviewEntry ? reviewEntry.capture : result?.capture,
      centering: reviewEntry ? reviewEntry.centering : result?.centering,
      source: entrySource, stillImageRepeated: reviewEntry?.stillImageRepeated ?? resultSource === 'image',
      trackKey, sourceTrackKey: single ? sourceTrackKey : existing?.sourceTrackKey, autoAdded: false,
      priceVnd: card.priceVnd ?? (samePrinting ? existing?.priceVnd : null),
      priceSource: card.priceSource ?? (samePrinting ? existing?.priceSource : null),
      priceQuote: card.priceQuote ?? (samePrinting ? existing?.priceQuote : null),
      priceState: autoSaveResult ? 'loading' : undefined,
    };
    if (!reviewEntry && priceTarget && sourceTrackKey === priceTarget.track_id + ':' + priceTarget.generation) {
      setPriceTarget({ ...priceTarget, candidates: [card] });
    }
    setUndoSession(session);
    if (trackKey) {
      autoRecorded.current.add(trackKey);
      priceRequests.current.set(trackKey, (priceRequests.current.get(trackKey) || 0) + 1);
    }
    setSession(previous => {
      const index = trackKey ? previous.findIndex(item => item.trackKey === trackKey) : -1;
      return index < 0 ? [...previous, entry] : previous.map((item, i) => i === index ? entry : item);
    });
    setDuplicates(previous => previous.filter(item => item.trackKey !== trackKey));
    if (card.card_id && !saved.includes(card.card_id)) toggleSaved(card.card_id);
    if (card.card_id && autoSaveResult && trackKey) {
      recordAndFetchPrice(trackKey, card.card_id, card.variant, card.similarity, false, entry.source);
    }
    if (!existing) announceAddition(1, entry);
    else setSessionNotice('Đã cập nhật thẻ trong phiên.');
    logEvent('User confirmed one session card');
  }

  function resolveDuplicate(entry: SessionCard, accept: boolean) {
    setDuplicates(previous => previous.filter(item => item.trackKey !== entry.trackKey));
    if (!accept) { setSessionNotice('Đã bỏ qua bản in lặp. Tiếp tục quét lá tiếp theo.'); return; }
    setUndoSession(session);
    setSession(previous => [...previous, { ...entry, autoAdded: false }]);
    if (!saved.includes(entry.card_id)) toggleSaved(entry.card_id);
    if (entry.trackKey) recordAndFetchPrice(entry.trackKey, entry.card_id, entry.variant, entry.similarity, false, entry.source);
    announceAddition(1, entry);
  }

  function saveAllConfirmed() { addConfirmedTracks(tracks, false); }

  function clearCaptures() {
    if (recognition.result) hiddenCaptures.current.add(recognition.result.track.track_id + ':' + recognition.result.track.generation);
    for (const track of tracks) hiddenCaptures.current.add(track.track_id + ':' + track.generation);
    for (const item of [...session, ...duplicates, ...(undoSession || [])]) {
      const key = item.sourceTrackKey || item.trackKey;
      if (key) hiddenCaptures.current.add(key);
    }
    const remove = (item: SessionCard) => ({ ...item, capture: undefined });
    setSession(previous => previous.map(remove));
    setUndoSession(previous => previous?.map(remove) || null);
    setDuplicates(previous => previous.map(remove));
    setRecognition(previous => ({ ...previous,
      tracks: previous.tracks.map(track => ({ ...track, capture: undefined })),
      result: previous.result ? { ...previous.result, track: { ...previous.result.track, capture: undefined } } : undefined,
    }));
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify({type:'clear_evidence'}));
    logEvent('Temporary capture images cleared');
  }
  function removeCard(index: number) {
    if (session[index].trackKey === addedKey) setAddedKey(undefined);
    const key = session[index].trackKey;
    if (key) priceRequests.current.set(key, (priceRequests.current.get(key) || 0) + 1);
    setUndoSession(session); setSession(session.filter((_, i) => i !== index));
    if (session[index].trackKey === editingKey) setEditingKey(null);
    setSessionNotice('Đã xóa một lá khỏi phiên. Có thể hoàn tác.');
  }
  function undoLast() { if (undoSession) {
    setAddedKey(undefined);
    setReviewRevision(value => value + 1);
    priceRequests.current.forEach((revision, key) => priceRequests.current.set(key, revision + 1)); setSession(undoSession); setUndoSession(null); setSessionNotice('Đã hoàn tác thao tác cuối.'); logEvent('Last session action undone'); } }
  function exportSession() {
    const cell = (value: string) => '"' + (/^(?:[\t\r\n]|\s*[=+\-@])/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"';
    const csv = 'card_id,name,set,number,status,source,evidence,variant_id,variant_label,variant_source,variant_verified\n' + session.map(value => [
      value.card_id, value.card?.name || value.ocrName || '', value.card?.set_name || '',
      value.card?.number || value.ocrNumber || '', value.card_id ? value.autoAdded ? 'auto_confirmed' : 'user_confirmed' : 'unknown_ocr', value.source || 'camera', value.stillImageRepeated ? 'still_image_repeated' : 'user_confirmed_no_accuracy_claim',
      value.variant ?? '', value.variantLabel ?? (value.card_id ? 'Chưa xác minh' : ''), value.variantSource ?? '', 'false',
    ].map(cell).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = 'pkmlens-scan-session.csv'; link.click(); URL.revokeObjectURL(url);
  }

  return <div className={'scan-workspace' + (sessionReview ? ' viewing-session' : '') + (detailsOpen || editingEntry ? ' details-open' : '') + (settings ? ' settings-open' : '') + (source === 'camera' ? ' source-camera' : '')}>
    <p className="scan-announcement" role="status" aria-live="polite" aria-atomic="true">{sessionNotice}</p>
    <div className="page-heading scanner-heading"><div><h1>Quét thẻ</h1>
      <p>Cầm thẻ trước camera, đổi lá khi đã được thêm.</p></div>
      <span className={'connection-state' + (running && !paused && !configuring && !configurationFailed ? ' connected' : '')}><i />
        {starting ? 'Đang mở nguồn' : running ? paused ? 'Tạm dừng' : configuring ? 'Chờ cấu hình' : configurationFailed ? 'Cấu hình lỗi' : 'Đang quét' : 'Sẵn sàng'}</span>
    </div>
    {error && <div role="alert" className="error-state">{error}<button className="icon-button" onClick={() => setError('')} aria-label="Ẩn thông báo"><X size={19} /></button></div>}
    <div className="scanner-layout"><section className="camera-section">
      <div className="camera-source-controls">
        <label htmlFor="scan-mode">Cách quét<select id="scan-mode" value={scanMode} onChange={event => {
          setScanMode(event.target.value as 'single' | 'continuous');
        }}><option value="single">Quét từng lá</option><option value="continuous">Quét liên tục</option></select></label>
        <label htmlFor="scan-source">Nguồn quét<select id="scan-source" value={source} onChange={event => {
          stop(); setSource(event.target.value as Source); setError(''); logEvent('Source changed');
        }}><option value="camera">Camera trực tiếp</option><option value="image">Ảnh cục bộ</option><option value="video">Video cục bộ</option></select></label>
        {source !== 'camera' && <label htmlFor="scan-source-file">{source === 'image' ? 'PNG / JPEG / WEBP · tối đa 20 MiB, 40 MP' : 'MP4 / WebM · tối đa 200 MiB'}
          <input ref={fileInput} id="scan-source-file" type="file" accept={source === 'image' ? '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp' : '.mp4,.webm,video/mp4,video/webm'} onChange={event => chooseFile(event.target.files?.[0])} />
          {file && <small className="camera-file-name">{file.name}</small>}
        </label>}
      </div>
      <div className="camera-stage">
        {running && <>
          <div className="camera-topline"><span><i />{paused ? 'TẠM DỪNG' : source === 'camera' ? 'LIVE CAMERA' : source === 'image' ? 'STILL IMAGE · REPEATED' : 'LOCAL VIDEO'}</span>
            {debug && <span>Preview {source === 'image' ? 'n/a' : measurement(previewFps)} FPS · AI {measurement(aiFps)} updates/s</span>}</div>
          {debug && <div className="camera-debug-overlay">
            <span>Detector + track {measurement(latency)} ms · AI roundtrip {measurement(roundtrip)} ms</span>
            <span>Config #{configurationId.current} / revision {configurationRevision.current ?? '—'} · {usePose ? 'pose' : 'bbox'}</span>
            <span>Preview meter: {source === 'image' ? 'still image; no video FPS' : previewMethod}</span>
          </div>}
          {!tracks.length && <div className="camera-wait" role="status"><Crosshair size={21} />{configuring ? 'Đang chờ AI xác nhận cấu hình' : configurationFailed ? 'Cấu hình chưa sẵn sàng · xem thông báo lỗi' : source === 'camera' ? 'Cầm thẻ rõ cả bốn góc trong khung hình' : 'Đang tìm thẻ trong tệp'}</div>}
        </>}
        <div ref={viewport} className="camera-viewport" style={hasPreview ? { aspectRatio: videoRatio, '--scan-source-ratio': videoRatio } as CSSProperties : undefined}>
          <video ref={video} hidden={source === 'image'} muted playsInline autoPlay onResize={() => {
            const media = video.current;
            if (activeSource.current && media?.videoWidth && media.videoHeight) setVideoRatio(media.videoWidth / media.videoHeight);
          }} onEnded={() => {
            if (activeSource.current === 'video' && video.current?.ended) { stop(); logEvent('Video ended: inference stopped and source released'); }
          }} /><img ref={image} hidden={source !== 'image'} alt="Ảnh cục bộ đang quét" /><canvas ref={canvas} hidden />
          {!running && <div className="camera-placeholder">
            <div className="camera-guide"><Scan size={57} weight="light" /></div>
            <h2>Đưa thẻ lên. Khám phá ngay.</h2><p>{source === 'camera' ? 'Cầm thẻ trước camera, để lộ bốn góc và số thẻ.' : 'Chọn tệp rồi bấm quét để gửi khung hình đến AI.'}<br />Nhận diện xong sẽ thêm vào phiên quét.</p>
            <button className="button camera-start" onClick={start} disabled={starting || !ready || !modelReady || (source !== 'camera' && !file)}>
              <Camera size={21} />{starting ? 'Đang kết nối…' : source === 'camera' ? 'Bật camera để bắt đầu' : source === 'image' ? 'Quét ảnh đã chọn' : 'Quét video đã chọn'}</button>
            <small><CameraSlash size={14} />Ảnh đối chiếu chỉ giữ tạm trong phiên quét.</small>
            {experiment && <p className="camera-experiment-inline"><Info size={15} />{usePose ? 'Model pose thử nghiệm' : 'Model bbox thử nghiệm'} · chưa kiểm chứng camera thật.</p>}
          </div>}
          {running && <>
            {!!selected?.guidance?.regions.length && <svg className="camera-highlight-regions" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
              <g data-motion-track={selected.track_id + ':' + selected.generation}>
              {selected.guidance.regions.map((region,i) => <polygon key={i} points={region.map(([x,y]) => `${x*1000},${y*1000}`).join(' ')} />)}
              </g>
            </svg>}
            <svg className="tracking-quadrilaterals" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
              {tracks.map(track => track.quadrilateral?.length === 4 && <g key={track.track_id + track.generation}
                data-motion-track={track.track_id + ':' + track.generation}
                className={track.status === 'confirmed' ? (track.centering?.status === 'measuring' ? 'measuring' : 'recognized') : undefined}>
                <polygon points={track.quadrilateral.map(([x, y]) => `${x*1000},${y*1000}`).join(' ')}
                  strokeDasharray={track.corners_uncertain ? '6 4' : undefined} />
                {track.quadrilateral.map((point, i, quad) => {
                  const previous = quad[(i + 3) % 4], next = quad[(i + 1) % 4];
                  return <polyline className="tracking-corner" key={'corner' + i} strokeDasharray={track.corners_uncertain ? '5 4' : undefined}
                    points={[[point[0] + (previous[0] - point[0]) * .16, point[1] + (previous[1] - point[1]) * .16], point,
                      [point[0] + (next[0] - point[0]) * .16, point[1] + (next[1] - point[1]) * .16]].map(([x,y]) => `${x*1000},${y*1000}`).join(' ')} />;
                })}
                {track.status === 'confirmed' && track.centering?.status === 'measured' && <>
                  {track.centering.guides?.map((line, i) => <line className="centering-guide" key={'measure'+i}
                    x1={line[0][0]*1000} y1={line[0][1]*1000} x2={line[1][0]*1000} y2={line[1][1]*1000} />)}
                </>}
                {track.quadrilateral.map(([x, y], i) => <circle key={i} cx={x*1000} cy={y*1000} r="5"
                  data-source={track.corner_sources?.[i]} />)}
              </g>)}
            </svg>
            {tracks.map(track => <button key={track.track_id + track.generation}
              data-motion-track={track.track_id + ':' + track.generation}
              aria-label={'Chọn thẻ ' + (track.status === 'confirmed' ? track.candidates[0]?.card?.name : '#' + track.track_id)}
              className={'tracking-box ' + (track.status === 'confirmed' ? 'recognized' : '') + (track.quadrilateral?.length === 4 ? ' has-quad' : '')}
              style={{ left: `${track.box[0] * 100}%`, top: `${track.box[1] * 100}%`, width: `${(track.box[2] - track.box[0]) * 100}%`, height: `${(track.box[3] - track.box[1]) * 100}%` }}
              onClick={() => selectTrack(track.track_id)}>
              <span style={track.quadrilateral?.length === 4 ? {
                left: `${((track.quadrilateral[0][0]+track.quadrilateral[1][0])/2-track.box[0])*100/(track.box[2]-track.box[0])}%`,
                top: `${((track.quadrilateral[0][1]+track.quadrilateral[1][1])/2-track.box[1])*100/(track.box[3]-track.box[1])}%`,
                transform: 'translate(-50%, -100%)'
              } : undefined}>{(track.status === 'confirmed' && track.candidates[0]?.card
                ? `${track.candidates[0].card.name}${track.candidates[0].card.number ? ' #' + track.candidates[0].card.number : ''}`
                : track.status === 'stabilizing' && track.candidates[0]?.card
                ? `${track.candidates[0].card.name}${track.candidates[0].card.number ? ' #' + track.candidates[0].card.number : ''} (${track.votes}/${track.consensus_required ?? 2})`
                : track.candidates[0]?.card && track.candidates[0]?.evidence?.name_match === true
                ? `${track.candidates[0].card.name} · Đang đối chiếu bản in`
                : 'Đang nhận diện…')}{debug && ` · YOLO ${track.confidence.toFixed(2)}`}{track.corners_uncertain && ' · Góc ước lượng'}{track.centering?.status === 'measured' && track.centering.score_100 != null
                  ? ' · Viền ' + track.centering.score_100.toFixed(1) + '/100'
                  : track.centering?.status === 'too_tilted' ? ' · Giữ thẻ phẳng hơn' : ''}</span>
                <i /><i /><i /><i />
            </button>)}
          </>}
        </div>
        <ScanFeedback active={running && scanMode === 'continuous' && !sessionReview && !detailsOpen && !settings}
          target={priceTarget?.candidates[0] ?? null} pricedEntry={pricedEntry} added={added}
          canUndo={!!undoSession} onUndo={undoLast} onCopy={addAnotherCopy} />
        <div className="scan-camera-tray">
          <button className="scan-session-summary" onClick={openSession} aria-label={`Xem lại phiên quét, ${session.length} lá`}>
            <span className="scan-summary-art">{session.slice(-3).map((item, i) => item.card && <CardArt key={item.trackKey || i} src={item.card.image} name="" />)}{!session.length && <Scan size={27} />}</span>
            <span><strong>{session.length} lá thẻ</strong><small>{pricedCount ? money(sessionTotalVnd) + ` · ${pricedCount}/${session.length} lá có giá` : 'Giá tham khảo sẽ hiện khi có dữ liệu'}</small></span>
            <b>Xem lại{!!duplicates.length && <span className="scan-duplicate-count" aria-label={`${duplicates.length} lượt trùng cần kiểm tra`}>{duplicates.length}</span>}</b>
          </button>
        </div>
      </div>
      <div className="camera-bottom"><div><span className="camera-lens-dot" />{running ? `${tracks.length} lá thẻ trong khung${confirmedCount ? ` · ${confirmedCount} đã nhận diện` : ''}` : source === 'camera' ? 'Webcam / camera điện thoại' : source === 'image' ? 'Ảnh cục bộ' : 'Video cục bộ'}</div><div>
        {running && <button ref={pauseButton} className="icon-button" onClick={togglePause} aria-label={paused ? 'Tiếp tục quét' : 'Tạm dừng quét'}>{paused ? <Play size={20} /> : <Pause size={20} />}</button>}
        <button className="icon-button" aria-label="Cài đặt camera" aria-expanded={settings} onClick={() => setSettings(!settings)}><SlidersHorizontal size={21} /></button>
        {(running || starting) && <button className="button stop-camera" onClick={() => { stop(); logEvent('Source stopped by user'); }}><CameraSlash size={18} />{source === 'camera' ? 'Dừng camera' : 'Dừng quét'}</button>}
      </div></div>
      <button className="scan-search-button" onClick={() => { setDetailsOpen(value => !value); requestAnimationFrame(() => reviewPanel.current?.scrollIntoView({ block: 'start' })); }}><MagnifyingGlass size={18} />Tìm thẻ / sửa kết quả</button>
      {running && <div className="camera-stack-progress">
        <strong>{session.length} lá trong phiên</strong><span>{sessionNotice || (scanMode === 'single' ? 'Nhận diện xong sẽ tạm dừng để bạn xem và xác nhận.' : 'Đưa từng lá vào khung và chờ được thêm.')}</span>
        {!!duplicates.length && <button className="button secondary" onClick={() => {
          duplicatePanel.current?.focus(); duplicatePanel.current?.scrollIntoView({ block: 'center' });
        }}>Kiểm tra {duplicates.length} lượt trùng</button>}
      </div>}
      {running && selected && <CameraGuidance feedback={selected.guidance} />}
      {settings && <div className="camera-settings">
        <label>Camera<select value={device} onChange={event => { stop(); setDevice(event.target.value); }}><option value="">Camera mặc định</option>{devices.map(value => <option value={value.deviceId} key={value.deviceId}>{value.label || 'Camera'}</option>)}</select></label>
        <label>Model YOLO<select value={model} onChange={event => configure(event.target.value, confidence)}>{detectors.map(value => <option value={value.id} key={value.id}>{value.model || value.id} {value.real_photo_validated ? '' : '· thử nghiệm'}</option>)}</select></label>
        <label>Ngưỡng phát hiện · {Math.round(confidence * 100)}%<input type="range" min=".2" max=".9" step=".05" value={confidence} onChange={event => configure(model, Number(event.target.value))} /></label>
        {poseAvailable && <label className="camera-pose-toggle"><input type="checkbox" checked={usePose} onChange={event => configure(model, confidence, event.target.checked)} />Pose keypoint quadrilateral (experimental)</label>}
        <label className="camera-pose-toggle"><input type="checkbox" checked={autoSaveActive} onChange={event => source === 'camera' ? setAutoAddCamera(event.target.checked) : source === 'video' ? setAutoAddVideo(event.target.checked) : setAutoAddFile(event.target.checked)} />{scanMode === 'single' ? 'Lấy giá online khi xác nhận lưu' : 'Tự động thêm vào hệ thống & lấy giá online'}</label>
        <label className="camera-pose-toggle"><input type="checkbox" checked={debug} onChange={event => setDebug(event.target.checked)} />Hiện debug và số đo phiên</label>
      </div>}
      {source === 'image' && <p className="camera-source-note">Ảnh tĩnh được gửi lặp để đối chiếu consensus; đây không phải các khung camera thật độc lập. Bạn có thể đối chiếu và sửa bản in.</p>}
      {source !== 'camera' && <p className="camera-source-note">Tệp chỉ đọc trong trình duyệt; khung hình gửi qua kết nối AI đã xác thực, ảnh đối chiếu giữ tạm trong bộ nhớ phiên. Dừng hoặc đổi nguồn sẽ giải phóng tệp gốc; video kết thúc sẽ dừng quét.</p>}
      {debug && <details className="camera-diagnostics" open>
        <summary>Đo cục bộ · phiên quét hiện tại</summary>
        {summary ? <p>{summary.count} mẫu gần nhất (tối đa 600, cùng cấu hình) · AI roundtrip p50 {summary.p50} ms / p95 {summary.p95} ms · detector + track p50 {summary.detectorP50} ms / p95 {summary.detectorP95} ms.</p> : <p>Chưa có mẫu roundtrip AI.</p>}
        <p>Roundtrip: từ lúc gửi JPEG đến kết quả frame; không gộp OCR/identity bất đồng bộ. Preview FPS và detector + track là số đo riêng. Không phải kiểm chứng độ chính xác camera thật.</p>
        <ol aria-label="Sự kiện máy quét gần đây">{events.map((event, index) => <li key={index}><time>{event.time}</time> {event.text}</li>)}</ol>
      </details>}
      <div className="scanner-hints"><span><Check size={16} />Cầm thẻ rõ bốn góc</span><span><Check size={16} />Không che số thẻ</span><span><Check size={16} />Tránh lóa sáng</span></div>
      {experiment && <div className="experimental-note"><Info size={18} /><p>Model {activeDetector?.model || activeDetector?.id} ({usePose ? 'pose' : 'bbox'}) chưa được kiểm chứng bằng ảnh camera thật. Khả năng nhận diện trên camera thật đang được kiểm chứng; bạn luôn có thể đối chiếu và sửa kết quả.</p></div>}
    </section>
      <div ref={reviewPanel} tabIndex={-1} className="recognition-column">
      {detailsOpen && !editingEntry && <button className="button secondary scan-close-details" onClick={() => setDetailsOpen(false)}><ArrowLeft size={18} />Quay lại máy quét</button>}
      {!singleResult && <RecognitionPanel key={editingEntry ? editingEntry.trackKey + ':' + reviewRevision : 'live'} tracks={tracks} reviewCard={editingEntry} onCloseReview={() => setEditingKey(null)} selected={result} retained={retainedResult} onSelect={selectTrack} onSave={saveCard} stillImage={resultSource === 'image'} savedCard={panelSavedCard} onPriceResolved={syncPanelPrice} priceRevision={priceRequests.current.get(panelSavedCard?.trackKey || '') ?? 0} />}
      </div>
    <section ref={sessionPanel} tabIndex={-1} className="scan-session panel">
      <div className="scan-review-top"><button className="icon-button" onClick={sessionReview ? closeSession : () => { window.scrollTo({ top: 0 }); document.querySelector('.app-scroll')?.scrollTo({ top: 0 }); }} aria-label="Quay lại máy quét"><ArrowLeft size={22} /></button><strong>{session.length} lá đã quét</strong><button className="text-button" onClick={sessionReview ? closeSession : openSession}>{sessionReview ? 'Quét tiếp' : 'Xem lại'}</button></div>
      <div><h2>Phiên quét của bạn <span>{session.length} lá</span>{sessionTotalVnd > 0 && <> · <span>{money(sessionTotalVnd)}</span></>}</h2>
      <div className="scan-review-totals"><div><small>Tổng giá tham khảo</small><strong>{pricedCount ? money(sessionTotalVnd) : 'Chưa có giá'}</strong><small>{pricedCount}/{session.length} lá có dữ liệu giá</small></div><div><small>Đã quét</small><strong>{session.length} lá thẻ</strong><small>{printingCount} bản in đã định danh</small></div></div>
      <details className="scan-session-explainer"><summary>Về dữ liệu phiên quét</summary>
      {!!session.length && <p className="scan-priced-note">Giá tham khảo cho {pricedCount}/{session.length} lá · Phiên bản và tình trạng thực tế cần bạn đối chiếu.</p>}
      <p>{printingCount} bản in đã định danh · Mỗi dòng là một lá được chấp nhận. Xuất CSV để giữ danh sách trước khi rời trang.</p>
      <p>{scanMode === 'single' ? 'Xem kết quả rồi chọn Lưu & quét tiếp hoặc Bỏ qua. Đưa thẻ ra khỏi khung một nhịp trước khi quét lại cùng bản in.' : autoSaveActive ? 'Thay từng lá sau khi được thêm. Bản in đã có sẽ chờ bạn quyết định trước khi đếm thêm.' : 'Chỉ những lá thẻ bạn xác nhận mới được lưu vào phiên.'}</p></details></div>
      <div className="session-feedback">
        <label><input type="checkbox" checked={soundEnabled} onChange={event => {
          const enabled = event.target.checked; setSoundEnabled(enabled);
          if (enabled && ready) prepareSound(true);
        }} /><SpeakerHigh size={18} aria-hidden="true" />Âm báo khi thêm thẻ</label>
        {soundEnabled && soundUnavailable && <small>Trình duyệt chưa phát được âm. Vẫn có thông báo bằng chữ.</small>}
        <p>{sessionNotice || 'Sẵn sàng quét từng lá liên tục.'}</p>
      </div>
      {!!duplicates.length && <div ref={duplicatePanel} tabIndex={-1} className="session-duplicates">
        <h3>{duplicates.length} lượt trùng bản in cần kiểm tra</h3>
        <p>Camera chưa phân biệt được cùng lá đưa lại hay một lá khác giống bản in.</p>
        {duplicates.map(entry => <div key={entry.trackKey}>
          <div><strong>{entry.card?.name}</strong><small>{entry.card?.set_name} · #{entry.card?.number}</small></div>
          <button className="button secondary" onClick={() => resolveDuplicate(entry, false)}>Bỏ qua</button>
          <button className="button primary" onClick={() => resolveDuplicate(entry, true)}>Thêm bản nữa</button>
        </div>)}
      </div>}
      <div className="session-actions">
      {confirmedCount > 1 && <button className="button secondary" onClick={saveAllConfirmed}><Check size={18} />Lưu tất cả ({confirmedCount} thẻ)</button>}
      {(recognition.result?.track.capture || session.some(item => item.capture) || duplicates.some(item => item.capture) || tracks.some(track => track.capture) || undoSession?.some(item => item.capture)) &&
        <button className="button secondary" onClick={clearCaptures}>Xóa ảnh phiên</button>}
      <button className="button secondary" disabled={!undoSession} onClick={undoLast}>Hoàn tác thao tác cuối</button>
      <button className="button secondary" disabled={!session.length} onClick={exportSession}><DownloadSimple size={19} />Xuất CSV</button></div>
      {session.length > 0 && <div className="session-cards">{session.map((value, index) => <div key={value.trackKey || index}>
        <div className="session-card-art">{value.card ? <CardArt src={value.card.image} name={value.card.name} /> : <Scan size={35} aria-label="Thẻ chưa định danh" />}</div>
        <span>{index + 1}</span><strong>{value.card?.name || value.ocrName || 'Thẻ chưa định danh'}</strong>
        <div className="session-row-price"><small>Giá tham khảo</small><strong>{value.priceVnd != null ? money(value.priceVnd) : value.priceState === 'loading' ? 'Đang lấy giá…' : value.priceState === 'error' ? 'Chưa tải được' : 'Chưa có giá'}</strong></div>
        <small>{value.card ? `${value.card.set_name} · #${value.card.number} · ${value.card.language?.toUpperCase() || ''}` : `OCR chưa xác minh · ${value.ocrNumber || 'Chưa có số thẻ'}`}{value.stillImageRepeated ? ' · Ảnh tĩnh lặp' : ''}</small>
        <div className="session-row-actions">
        {value.trackKey && <button className="button secondary session-edit" onClick={() => {
          setEditingKey(value.trackKey!);
        }} aria-label="Sửa bản in">Sửa</button>}
        {value.card_id && <button className="button secondary session-copy" aria-label="Thêm bản nữa" title="Thêm bản nữa" onClick={() => addAnotherCopy(value)}><Plus size={16} /></button>}
        <details className="session-row-details"><summary>Chi tiết</summary>
          <p>{value.variantLabel ?? 'Biến thể chưa xác minh'}{value.priceSource ? ` · ${value.priceSource}` : ''}{value.priceQuote?.source_at ? ` · ${value.priceQuote.source_at.slice(0,10)}` : ''}{value.priceQuote?.price_stale ? ' · Giá lưu' : ''}</p>
          <CenteringResult value={value.centering} compact />
          {value.capture && <div className="session-capture"><CaptureReview capture={value.capture} /></div>}
        </details>
        <button className="icon-button" aria-label={'Xóa ' + (value.card?.name || value.ocrName || 'thẻ') + ' khỏi phiên'} onClick={() => removeCard(index)}><X size={16} /></button>
        </div>
      </div>)}</div>}
    </section>
    </div>
    <dialog ref={singleDialog} className="scan-review-dialog" aria-labelledby="scan-review-title"
      onCancel={event => { event.preventDefault(); finishSingle(); }} onKeyDown={event => {
        if (event.key !== 'Tab') return;
        const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button, select, input, summary, a[href]')]
          .filter(node => node.tabIndex >= 0 && node.getClientRects().length && !node.hasAttribute('disabled'));
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement?.id === 'scan-review-title')) {
          event.preventDefault(); last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }}>
      <div className="scan-review-header"><div><h2 id="scan-review-title" tabIndex={-1}>Kiểm tra lá thẻ</h2>
        <p>Đã tạm dừng quét. Xem kết quả trước khi tiếp tục.</p></div>
        <button className="icon-button" aria-label="Bỏ qua và quét tiếp" onClick={() => finishSingle()}><X size={22} /></button>
      </div>
      {singleResult && <RecognitionPanel key={singleResult.track_id + ':' + singleResult.generation} tracks={[]}
        selected={singleResult} onSelect={() => {}} onSave={finishSingle} singleScan stillImage={source === 'image'} />}
      <div className="scan-review-footer"><button className="button secondary" onClick={() => finishSingle()}>Bỏ qua</button>
        <button className="button primary" type="submit" form="single-scan-confirm">Lưu &amp; quét tiếp</button></div>
    </dialog>
  </div>;
}
