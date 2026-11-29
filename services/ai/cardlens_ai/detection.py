"""Verified card checkpoints; YOLO weights are shared, trackers are session-local."""
import gc
import hashlib
import json
import logging
import os
import re
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace
import cv2
import numpy as np
from PIL import Image
from .recognition_config import DEFAULT_POLICY, RecognitionPolicy

log = logging.getLogger(__name__)
DATA = Path(os.getenv("DATA_DIR", "data")).resolve()
model_lock = threading.Lock()
_gpu_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="pkmlens-gpu")
_gpu_tid = None
_model = None
_loaded = None
_pose_model = None
_pose_loaded = None


def run_on_gpu(fn, *args, **kwargs):
    """Pin CUDA inference to one persistent OS thread to avoid Windows per-thread cuDNN init stalls."""
    if threading.get_ident() == _gpu_tid:
        return fn(*args, **kwargs)
    def _wrapped():
        global _gpu_tid
        _gpu_tid = threading.get_ident()
        return fn(*args, **kwargs)
    return _gpu_executor.submit(_wrapped).result()


def registry():
    path = DATA / "models/detectors.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"active": None, "models": []}


def resolve_model(model_id=None):
    data = registry()
    selected = model_id or data["active"]
    info = next((m for m in data["models"] if m["id"] == selected), None)
    if not info or not info.get("validation_passed") or info.get("classes") != ["pokemon_card"]:
        raise ValueError("card_detector_not_activated")
    path = Path(info["checkpoint"]).resolve()
    if not path.is_relative_to(DATA) or not path.is_file():
        raise ValueError("detector_checkpoint_missing")
    return info, path


def pose_registry():
    path = DATA / "models/pose-detectors.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"active": None, "models": []}


def resolve_pose_model(model_id=None, verify_checksum=True):
    data = pose_registry()
    selected = model_id or data.get("active")
    info = next((m for m in data.get("models", []) if m.get("id") == selected), None)
    if (not selected or not info or info.get("validation_passed") is not True or info.get("task") != "pose"
            or info.get("classes") != ["pokemon_card"]
            or info.get("keypoints") != ["TL", "TR", "BR", "BL"]):
        raise ValueError("pose_detector_not_activated")
    path = Path(info.get("checkpoint", "")).resolve()
    if not path.is_relative_to(DATA) or not path.is_file():
        raise ValueError("pose_detector_checkpoint_missing")
    if verify_checksum and hashlib.sha256(path.read_bytes()).hexdigest() != info.get("sha256"):
        raise ValueError("pose_detector_checksum_mismatch")
    return info, path


def public_model_metadata(info):
    """Only fixed schema and typed scalar fields may cross the browser boundary."""
    model_id = info.get("id")
    if not isinstance(model_id, str) or not re.fullmatch(r"[A-Za-z0-9_.-]{1,128}", model_id):
        raise ValueError("invalid_detector_id")
    value = {"id": model_id, "classes": ["pokemon_card"],
             "validation_passed": info.get("validation_passed") is True,
             "real_photo_validated": info.get("real_photo_validated") is True}
    label = info.get("model")
    value["model"] = label if isinstance(label, str) and re.fullmatch(r"[A-Za-z0-9_.-]{1,128}", label) else model_id
    if info.get("task") == "pose":
        value.update(task="pose", keypoints=["TL", "TR", "BR", "BL"])
    return value


def verified_pose_metadata():
    """Readiness is lazy: activation verifies architecture; boundaries verify metadata/hash."""
    try:
        info, _ = resolve_pose_model()
        model = public_model_metadata(info)
        return {"pose_ready": True, "pose_active": model["id"], "pose_models": [model]}
    except (ValueError, OSError, KeyError, TypeError, AttributeError):
        return {"pose_ready": False, "pose_active": None, "pose_models": []}


def _verify_pose_schema(model):
    arch = getattr(model, "model", model)
    names = getattr(model, "names", None)
    names = list(names.values()) if isinstance(names, dict) else names
    task = getattr(arch, "task", None)
    if task is None:
        task = getattr(arch, "args", {}).get("task")
    if (task != "pose" or getattr(model, "task", None) != "pose" or names != ["pokemon_card"]
            or getattr(arch, "kpt_shape", None) not in ([4, 3], (4, 3))):
        raise ValueError("not_a_four_corner_pokemon_pose_model")
    return {"task": "pose", "classes": ["pokemon_card"], "keypoints": ["TL", "TR", "BR", "BL"]}


def verify_pose_checkpoint(path):
    """Inspect a local checkpoint without changing either shared inference cache."""
    from ultralytics import YOLO
    path = Path(path).resolve()
    if not path.is_file() or path.suffix.lower() != ".pt":
        raise ValueError("pose_detector_checkpoint_missing")
    try:
        return _verify_pose_schema(YOLO(str(path), task="pose"))
    except Exception as exc:
        raise ValueError("not_a_four_corner_pokemon_pose_model") from exc


def _numpy(value):
    if hasattr(value, "detach"):
        value = value.detach().cpu().numpy()
    return np.asarray(value, dtype=np.float32)


def detect_pose(image, model_id=None, confidence=.45, size=480):
    global _pose_model, _pose_loaded
    import torch
    from ultralytics import YOLO
    info, path = resolve_pose_model(model_id, verify_checksum=False)
    device = os.getenv("DETECTOR_DEVICE", "auto")
    device = "0" if device == "auto" and torch.cuda.is_available() else "cpu" if device == "auto" else device
    if device != "cpu" and not torch.cuda.is_available():
        device = "cpu"
    stat = path.stat()
    signature = (info["id"], str(path), info.get("sha256"), device,
                 stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns)
    def _run():
        global _pose_model, _pose_loaded
        with model_lock:
            if _pose_loaded != signature:
                # Hash only on load or a changed file boundary, never on an unchanged frame.
                if hashlib.sha256(path.read_bytes()).hexdigest() != info.get("sha256"):
                    raise ValueError("pose_detector_checksum_mismatch")
                model = YOLO(str(path), task="pose")
                _verify_pose_schema(model)
                _pose_model, _pose_loaded = model, signature
                log.info("pose_detector_loaded id=%s device=%s", info["id"], device)
            return _pose_model.predict(image, conf=max(.1, confidence * .5), imgsz=size,
                                       device=device, quantize=16 if device != "cpu" else None, max_det=24, verbose=False)[0]
    result = run_on_gpu(_run) if device != "cpu" else _run()
    boxes = result.boxes
    xyxy = _numpy(boxes.xyxy).reshape(-1, 4)
    rows = np.concatenate((xyxy, _numpy(boxes.conf).reshape(-1, 1),
                           _numpy(boxes.cls).reshape(-1, 1)), axis=1)
    # Keep original row indices: ByteTrack's final column indexes this full set.
    corners = np.full((len(rows), 4, 3), np.nan, dtype=np.float32)
    keypoints = getattr(result, "keypoints", None)
    if keypoints is not None:
        points = _numpy(keypoints.xy)
        confidence_values = getattr(keypoints, "conf", None)
        if points.shape == corners[..., :2].shape and confidence_values is not None:
            scores = _numpy(confidence_values)
            if scores.shape == (len(rows), 4):
                w, h = image.size
                valid = (np.isfinite(scores) & (scores >= DEFAULT_POLICY.pose_min_keypoint_confidence)
                         & (scores <= 1) & np.isfinite(points).all(axis=2)
                         & (points[..., 0] >= -w*.02) & (points[..., 0] <= w*1.02)
                         & (points[..., 1] >= -h*.02) & (points[..., 1] <= h*1.02))
                corners[..., :2][valid] = np.clip(points[valid], 0, [w-.001, h-.001])
                corners[..., 2][valid] = scores[valid]
    invalid = (~np.isfinite(rows).all(axis=1) | (rows[:, 2] <= rows[:, 0])
               | (rows[:, 3] <= rows[:, 1]) | (rows[:, 4] < 0) | (rows[:, 4] > 1) | (rows[:, 5] != 0))
    rows[invalid] = 0
    corners[invalid] = np.nan
    return rows, corners, info


def validate_pose_corners(corners, width, height, policy=DEFAULT_POLICY):
    points = np.ascontiguousarray(corners, dtype=np.float32)
    if points.shape != (4, 2) or not np.isfinite(points).all():
        raise ValueError("invalid_pose_corners_or_confidence")
    if (points < 0).any() or (points[:, 0] >= width).any() or (points[:, 1] >= height).any():
        raise ValueError("corners_outside_image")
    # Keep the pose model's semantic first corner and repair winding/crossed edges.
    centered = points - points.mean(axis=0)
    order = np.argsort(np.arctan2(centered[:, 1], centered[:, 0]))
    start = int(np.argmin(order))
    if not cv2.isContourConvex(points) or cv2.contourArea(points, oriented=True) <= 0:
        ring = points[order]
        edge = np.linalg.norm(np.roll(ring, -1, axis=0)-ring, axis=1)
        short = 0 if edge[0]+edge[2] <= edge[1]+edge[3] else 1
        start = min((short, short+2), key=lambda i: (ring[i,1]+ring[(i+1)%4,1], ring[i,0]))
    points = points[np.roll(order, -start)]
    if not cv2.isContourConvex(points) or abs(cv2.contourArea(points)) < width * height * policy.pose_min_area_ratio:
        raise ValueError("corners_not_convex_or_too_small")
    if np.min(np.linalg.norm(np.roll(points, -1, axis=0) - points, axis=1)) < policy.pose_min_edge_pixels:
        raise ValueError("pose_edge_too_small")
    return points


def rectify_corners(image, corners, policy=DEFAULT_POLICY):
    points = validate_pose_corners(corners, image.width, image.height, policy)
    target = np.float32([[0, 0], [503, 0], [503, 703], [0, 703]])
    flat = cv2.warpPerspective(np.asarray(image), cv2.getPerspectiveTransform(points, target), (504, 704))
    return Image.fromarray(flat), points.tolist()


def normalize_corners(corners, width, height):
    if width <= 0 or height <= 0:
        raise ValueError("invalid_image_dimensions")
    points = np.asarray(corners, dtype=np.float32)
    if points.shape != (4, 2) or not np.isfinite(points).all():
        raise ValueError("invalid_corners")
    return (points / np.array([width, height], dtype=np.float32)).tolist()


def detect(image, model_id=None, confidence=.45, size=480):
    global _model, _loaded
    import torch
    from ultralytics import YOLO
    info, path = resolve_model(model_id)
    device = os.getenv("DETECTOR_DEVICE", "auto")
    device = "0" if device == "auto" and torch.cuda.is_available() else "cpu" if device == "auto" else device
    if device != "cpu" and not torch.cuda.is_available():
        device = "cpu"
    signature = (info["sha256"], device)
    def _run():
        global _model, _loaded
        with model_lock:
            if _loaded != signature:
                if hashlib.sha256(path.read_bytes()).hexdigest() != info["sha256"]:
                    raise ValueError("detector_checksum_mismatch")
                model = YOLO(str(path))
                if list(model.names.values()) != ["pokemon_card"]:
                    raise ValueError("not_a_card_trained_model")
                _model, _loaded = model, signature
                log.info("detector_loaded id=%s device=%s", info["id"], device)
            result = _model.predict(image, conf=max(.1, confidence * .5), imgsz=size, device=device,
                                    quantize=16 if device != "cpu" else None, max_det=24, verbose=False)[0]
            return result.boxes.cpu().numpy(), info
    return run_on_gpu(_run) if device != "cpu" else _run()


def tracker_input(rows, image_shape):
    from ultralytics.engine.results import Boxes
    boxes = rows.cpu().numpy() if isinstance(rows, Boxes) else None
    values = boxes.data if boxes is not None else np.asarray(rows, dtype=np.float32)
    if values.size == 0:
        values = values.reshape(0, 6)
    if values.ndim != 2 or values.shape[1] != 6 or not np.isfinite(values).all():
        raise ValueError("invalid_tracker_detections")
    return boxes if boxes is not None else Boxes(values, image_shape)


def new_tracker(confidence=.45):
    from ultralytics.trackers.byte_tracker import BYTETracker
    return BYTETracker(SimpleNamespace(track_high_thresh=confidence, track_low_thresh=.1,
                       new_track_thresh=confidence, track_buffer=12, match_thresh=.7, fuse_score=True))


def unload():
    global _model, _loaded, _pose_model, _pose_loaded, _last_pose_frame
    import torch
    with model_lock:
        _model = _loaded = _pose_model = _pose_loaded = _last_pose_frame = None
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()


_last_pose_frame = None


def bbox_pose_corners(image, box):
    global _last_pose_frame
    try:
        cached = _last_pose_frame
        if cached is not None and cached[0] is image:
            rows, corners = cached[1], cached[2]
        else:
            rows, corners, _ = detect_pose(image, confidence=.25, size=480)
            _last_pose_frame = (image, rows, corners)
        if not len(rows):
            return None
        x1, y1, x2, y2 = box
        cx, cy = (x1 + x2) * .5, (y1 + y2) * .5
        diag = max(32.0, float(np.hypot(x2 - x1, y2 - y1)))
        best_idx, best_dist = None, (diag * .65) ** 2
        for idx, row in enumerate(rows):
            if not np.isfinite(corners[idx, :, :2]).all(axis=1).any():
                continue
            rcx, rcy = (row[0] + row[2]) * .5, (row[1] + row[3]) * .5
            dist = (rcx - cx) ** 2 + (rcy - cy) ** 2
            overlap = max(0,min(x2,row[2])-max(x1,row[0]))*max(0,min(y2,row[3])-max(y1,row[1]))
            union = (x2-x1)*(y2-y1)+(row[2]-row[0])*(row[3]-row[1])-overlap
            if overlap > .45*union and dist < best_dist:
                best_idx, best_dist = idx, dist
        if best_idx is None:
            return None
        return corners[best_idx]
    except Exception:
        return None


def rectify(image, box):
    """Contour correction inside a detected box; uncertain contours use a labeled bbox fallback."""
    x1, y1, x2, y2 = [int(v) for v in box]
    width, height = image.size
    x1, y1, x2, y2 = max(0,x1-4), max(0,y1-4), min(width,x2+4), min(height,y2+4)
    if x2-x1 < 32 or y2-y1 < 32:
        raise ValueError("card_too_small")
    crop = image.crop((x1,y1,x2,y2))
    gray = cv2.cvtColor(np.array(crop), cv2.COLOR_RGB2GRAY)
    edges = cv2.Canny(cv2.GaussianBlur(gray,(5,5),0),40,120)
    contours,_ = cv2.findContours(edges,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    boundary = None
    correction = 'contour'
    for contour in sorted(contours,key=cv2.contourArea,reverse=True)[:5]:
        if cv2.contourArea(contour) < gray.size*.4:
            continue
        polygon = cv2.approxPolyDP(contour,.025*cv2.arcLength(contour,True),True).reshape(-1,2)
        if len(polygon)==4 and cv2.isContourConvex(polygon):
            correction = 'contour'
            boundary = polygon
            break
        if boundary is None:
            rectangle = cv2.boxPoints(cv2.minAreaRect(contour))
            if (rectangle >= 0).all() and (rectangle < [crop.width,crop.height]).all():
                boundary = rectangle
                correction = 'min_area_rect'
    if boundary is not None:
        quad = boundary
        center=quad.mean(0)
        quad=quad[np.argsort(np.arctan2(quad[:,1]-center[1],quad[:,0]-center[0]))].astype(np.float32)
        quad=np.roll(quad,-int(np.argmin(quad.sum(1))),axis=0)
        if np.linalg.norm(quad[1]-quad[0]) > np.linalg.norm(quad[2]-quad[1]):
            quad=np.roll(quad,-1,axis=0)
        target=np.float32([[0,0],[503,0],[503,703],[0,703]])
        flat=cv2.warpPerspective(np.array(crop),cv2.getPerspectiveTransform(quad,target),(504,704))
        return Image.fromarray(flat), (quad + [x1, y1]).tolist(), correction
    quad = [[x1, y1], [x2-1, y1], [x2-1, y2-1], [x1, y2-1]]
    if crop.width > crop.height:
        quad = quad[1:] + quad[:1]
        crop=crop.rotate(90,expand=True)
    return crop.resize((504,704)), quad, "bbox_fallback"


def rectify_pose(image: Image.Image, box: list[float] | np.ndarray,
                 corners: list[list[float]] | np.ndarray, policy: RecognitionPolicy = DEFAULT_POLICY, *, image_tracked: bool = False
                 ) -> tuple[Image.Image, list[list[float]], str]:
    """Prefer a closed, visible card border over unsupported pose keypoints."""
    points = validate_pose_corners(corners, image.width, image.height, policy)
    lo = np.maximum(0, np.floor(np.asarray(box[:2])-4)).astype(int)
    hi = np.minimum(image.size, np.ceil(np.asarray(box[2:])+4)).astype(int)
    if (hi-lo < 32).any():
        flat, ordered = rectify_corners(image, points, policy)
        return flat, ordered, 'yolo26_pose'
    gray = cv2.cvtColor(np.asarray(image)[lo[1]:hi[1],lo[0]:hi[0]], cv2.COLOR_RGB2GRAY)
    edges = cv2.Canny(cv2.GaussianBlur(gray,(5,5),0),40,120)
    radius = max(1,min(6,round(float(np.linalg.norm(hi-lo))*.01)))
    nearby = cv2.dilate(edges,np.ones((2*radius+1,2*radius+1),dtype=np.uint8))

    def support(quad: np.ndarray) -> float:
        sides = []
        for a,b in zip(quad,np.roll(quad,-1,axis=0)):
            pixels = np.rint(np.linspace(a,b,48)[2:-2]-lo).astype(int)
            valid = ((pixels >= 0) & (pixels < hi-lo)).all(axis=1)
            sides.append(float(np.count_nonzero(nearby[pixels[valid,1],pixels[valid,0]])/len(pixels)))
        return min(sides)

    closed = cv2.morphologyEx(edges,cv2.MORPH_CLOSE,np.ones((3,3),dtype=np.uint8))
    contours,_ = cv2.findContours(closed,cv2.RETR_LIST,cv2.CHAIN_APPROX_SIMPLE)
    boundary = None
    for contour in sorted(contours,key=cv2.contourArea,reverse=True)[:20]:
        if cv2.contourArea(contour)<gray.size*.4:
            continue
        for epsilon in (.01,.02,.03):
            quad = cv2.approxPolyDP(contour,epsilon*cv2.arcLength(contour,True),True).reshape(-1,2)
            if len(quad)!=4 or not cv2.isContourConvex(quad):
                continue
            try:
                quad = validate_pose_corners(np.float32(quad+lo),image.width,image.height,policy)
            except ValueError:
                continue
            if support(quad)<.9:
                continue
            if boundary is None or cv2.contourArea(quad)>cv2.contourArea(boundary):
                boundary=quad
    if boundary is not None:
        disagreement = min(np.linalg.norm(np.roll(boundary,i,axis=0)-points,axis=1).max() for i in range(4))
        if disagreement > 2:
            lengths=np.linalg.norm(np.roll(boundary,-1,axis=0)-boundary,axis=1)
            short=0 if lengths[0]+lengths[2]<=lengths[1]+lengths[3] else 1
            start=min((short,short+2),key=lambda i:boundary[i,1]+boundary[(i+1)%4,1])
            flat,ordered=rectify_corners(image,np.roll(boundary,-start,axis=0),policy)
            kind='pose_edge_refined' if not image_tracked and disagreement<=.05*np.linalg.norm(hi-lo) else 'contour'
            return flat,ordered,kind
    if not image_tracked and np.count_nonzero(edges) and support(points)<.7:
        return rectify(image,box)
    flat, ordered = rectify_corners(image, points, policy)
    return flat, ordered, 'image_flow' if image_tracked else 'yolo26_pose'


def follow_corners(previous: Image.Image, current: Image.Image,
                   corners: list[list[float]] | np.ndarray) -> np.ndarray | None:
    """Follow a known card plane only with consistent forward/backward image matches."""
    if previous.size != current.size:
        return None
    scale = min(1.,640/max(current.size))
    size = tuple(max(1,round(value*scale)) for value in current.size)
    before = cv2.cvtColor(np.asarray(previous.resize(size)),cv2.COLOR_RGB2GRAY)
    after = cv2.cvtColor(np.asarray(current.resize(size)),cv2.COLOR_RGB2GRAY)
    quad = np.float32(corners)*scale
    mask = np.zeros(before.shape,dtype=np.uint8)
    cv2.fillConvexPoly(mask,np.rint(quad).astype(int),255)
    mask = cv2.erode(mask,np.ones((7,7),dtype=np.uint8))
    points = cv2.goodFeaturesToTrack(before,40,.02,6,mask=mask)
    if points is None or len(points)<8:
        return None
    moved,valid,_ = cv2.calcOpticalFlowPyrLK(before,after,points,None,winSize=(21,21),maxLevel=3)
    if moved is None:
        return None
    returned,back_valid,_ = cv2.calcOpticalFlowPyrLK(after,before,moved,None,winSize=(21,21),maxLevel=3)
    if returned is None:
        return None
    keep = (valid.ravel()>0)&(back_valid.ravel()>0)&(np.linalg.norm(returned-points,axis=2).ravel()<=1.5)
    keep &= np.isfinite(moved).all(axis=(1,2))
    if keep.sum()<max(8,len(points)*.6):
        return None
    transform,inliers = cv2.findHomography(points[keep],moved[keep],cv2.RANSAC,2.5)
    if transform is None or inliers is None or np.count_nonzero(inliers)<max(8,keep.sum()*.75):
        return None
    predicted = cv2.perspectiveTransform(quad[None],transform)[0]/scale
    dimensions = np.float32(current.size)
    if (predicted < -dimensions*.02).any() or (predicted > dimensions*1.02).any():
        return None
    predicted = np.clip(predicted,0,dimensions-.001)
    try:
        predicted = validate_pose_corners(predicted,current.width,current.height)
    except ValueError:
        return None
    ratio = cv2.contourArea(predicted)/max(cv2.contourArea(np.float32(corners)),1)
    if not .7<=ratio<=1.4 or np.linalg.norm(predicted-np.float32(corners),axis=1).max() > .3*np.hypot(*current.size):
        return None
    return predicted


def quality(image, policy=DEFAULT_POLICY):
    gray=cv2.cvtColor(np.array(image),cv2.COLOR_RGB2GRAY)
    sharp=float(cv2.Laplacian(gray,cv2.CV_64F).var())
    brightness=float(gray.mean())
    glare=float(np.mean(gray>250))
    reasons=[]
    if sharp<policy.min_sharpness: reasons.append("blurred")
    if brightness<policy.min_brightness: reasons.append("too_dark")
    if glare>policy.max_glare: reasons.append("glare")
    highlights = []
    for cell in range(9):
        row, col = divmod(cell,3)
        tile = gray[row*gray.shape[0]//3:(row+1)*gray.shape[0]//3,
                    col*gray.shape[1]//3:(col+1)*gray.shape[1]//3]
        clipped = float(np.mean(tile>250))
        if clipped >= .35 and float(tile.mean()) >= 240 and float(tile.std()) < 18:
            highlights.append((clipped,cell))
    highlights = [cell for _,cell in sorted(highlights,reverse=True)[:2]]
    return {"highlight_regions":highlights,"sharpness":round(sharp,2),"brightness":round(brightness,2),"glare":round(glare,3),
            "usable":not reasons,"reasons":reasons}
