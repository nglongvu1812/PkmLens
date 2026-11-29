"""Conservative border geometry in normalized pixels. No physical calibration."""
from dataclasses import dataclass
import math

import cv2
import numpy as np
from PIL import Image

from .detection import validate_pose_corners

WIDTH, HEIGHT = 630, 880


@dataclass(frozen=True)
class CenteringPolicy:
    min_confidence: float = .90
    min_edge_support: float = .85
    max_band_std: float = 10.
    max_skew_ratio: float = .12

    def __post_init__(self):
        values = (self.min_confidence, self.min_edge_support, self.max_band_std, self.max_skew_ratio)
        if (not all(math.isfinite(v) for v in values) or not 0 < self.min_confidence <= 1
                or not 0 < self.min_edge_support <= 1 or self.max_band_std <= 0
                or not 0 < self.max_skew_ratio < 1):
            raise ValueError('invalid_centering_policy')


DEFAULT_CENTERING_POLICY = CenteringPolicy()


def geometry(points: np.ndarray) -> dict:
    edges = np.roll(points, -1, axis=0) - points
    lengths = np.linalg.norm(edges, axis=1)
    opposite = max(abs(lengths[0]-lengths[2])/max(lengths[0], lengths[2]),
                   abs(lengths[1]-lengths[3])/max(lengths[1], lengths[3]))
    cosines = np.abs(np.sum(edges*np.roll(edges, -1, axis=0), axis=1)
                     / (lengths*np.roll(lengths, -1)))
    aspect = (lengths[0]+lengths[2])/(lengths[1]+lengths[3]) / (63/88)
    # Foreshortening indicator only. Camera intrinsics are required for physical tilt.
    skew = max(opposite, float(cosines.max()), 1-min(aspect, 1/aspect))
    return {'roll_deg': round(math.degrees(math.atan2(edges[0, 1], edges[0, 0])), 2),
            'perspective_skew_ratio': round(float(skew), 4)}


def _border(side: np.ndarray, policy: CenteringPolicy) -> tuple | None:
    """Fit the first coherent boundary beyond a uniform outer band."""
    height, depth = side.shape[:2]
    start, stop = max(6, round(depth*.015)), round(depth*.14)
    rows = np.arange(round(height*.12), round(height*.88))
    gradient = np.linalg.norm(side[:, 2:stop+10]-side[:, :stop+8], axis=2)*.5
    profile = np.median(gradient[rows], axis=0)
    peaks = [i for i in range(start, stop)
             if profile[i] >= 6 and profile[i] >= profile[i-1] and profile[i] >= profile[i+1]]
    if not peaks:
        return None
    peak = peaks[0]
    lo, hi = peak-4, peak+5
    positions = gradient[rows, lo:hi].argmax(axis=1)+lo+1
    strengths = gradient[rows, positions-1]
    keep = strengths >= 6
    if keep.mean() < policy.min_edge_support:
        return None
    slope, intercept = np.polyfit(rows[keep], positions[keep], 1)
    residual = np.abs(positions-(slope*rows+intercept))
    support = float(np.mean(keep & (residual <= 2.5)))
    band = side[rows, 3:max(4, peak-3)]
    band_std = float(np.std(band.reshape(-1, 3), axis=0).mean())
    if support < policy.min_edge_support or band_std > policy.max_band_std:
        return None
    confidence = min(support, max(0., 1-band_std/(4*policy.max_band_std)))
    return float(slope), float(intercept), confidence, band.mean(axis=(0, 1))


def score_borders(borders: list[float]) -> dict:
    left, right, top, bottom = borders
    horizontal = 100*left/(left+right)
    vertical = 100*top/(top+bottom)
    worst = max(horizontal, 100-horizontal, vertical, 100-vertical)
    # Linear geometric balance score. Reference bands are inclusive at 55/60/65/70.
    score = max(0., 100-2*(worst-50))
    grade = max(1, 10-max(0, math.ceil((round(worst, 6)-55)/5)))
    return {'left_pct': round(horizontal, 1), 'right_pct': round(100-horizontal, 1),
            'top_pct': round(vertical, 1), 'bottom_pct': round(100-vertical, 1),
            'score_100': round(score, 1), 'reference_grade': grade}


def _outer_edges(image: np.ndarray, pose: np.ndarray) -> tuple:
    """Refine four observed corners only when all four nearby image edges are visible."""
    diagonal = np.linalg.norm(np.ptp(pose, axis=0))
    lo = np.maximum(0, np.floor(pose.min(axis=0)-diagonal*.06)).astype(int)
    hi = np.minimum([image.shape[1], image.shape[0]], np.ceil(pose.max(axis=0)+diagonal*.06)).astype(int)
    gray = cv2.cvtColor(image[lo[1]:hi[1], lo[0]:hi[0]], cv2.COLOR_RGB2GRAY)
    edges = cv2.Canny(cv2.GaussianBlur(gray,(3,3),0),30,90)
    contours, _ = cv2.findContours(edges,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    nearby = cv2.dilate(edges,np.ones((3,3),dtype='uint8'))
    for contour in sorted(contours,key=cv2.contourArea,reverse=True):
        quad = cv2.approxPolyDP(contour,.01*cv2.arcLength(contour,True),True).reshape(-1,2)
        if len(quad) != 4 or not cv2.isContourConvex(quad):
            continue
        area = cv2.contourArea(quad)
        if not .8*cv2.contourArea(pose) <= area <= 1.25*cv2.contourArea(pose):
            continue
        try:
            quad = validate_pose_corners(np.float32(quad+lo),image.shape[1],image.shape[0])
        except ValueError:
            continue
        quad = min((np.roll(quad,i,axis=0) for i in range(4)),key=lambda q: np.linalg.norm(q-pose))
        if np.linalg.norm(quad-pose,axis=1).max() > .05*diagonal:
            continue
        support = []
        for a,b in zip(quad,np.roll(quad,-1,axis=0)):
            samples = np.linspace(a,b,max(8,round(np.linalg.norm(a-b))))-lo
            pixels = np.rint(samples).astype(int)
            support.append(float(np.mean(nearby[pixels[:,1],pixels[:,0]] > 0)))
        if min(support) >= .95:
            return quad, min(support)
    return pose, None


def project_measurement(value: dict, corners, width: int, height: int) -> dict:
    if value.get('status') != 'measured':
        return value
    inner = np.float32(value['inner_template'])
    outer = np.float32([[0,0],[1,0],[1,1],[0,1]])
    transform = cv2.getPerspectiveTransform(outer, np.float32(corners))
    def project(values):
        points = cv2.perspectiveTransform(np.float32(values).reshape(1,-1,2), transform)[0]
        return (points/[width,height]).tolist()
    refined_outer = np.float32(value.get('outer_template',outer))
    outer_mid, inner_mid = (refined_outer+np.roll(refined_outer,-1,axis=0))/2, (inner+np.roll(inner,-1,axis=0))/2
    return {**value, 'inner_quadrilateral': project(inner),
            'guides': [project([a,b]) for a,b in zip(outer_mid,inner_mid)]}


def measure(image: Image.Image, corners, sources: list[str], confidences: list[float],
            policy: CenteringPolicy = DEFAULT_CENTERING_POLICY) -> dict:
    result = {'status': 'uncertain_corners', 'confidence': 0., 'unit': 'relative_ratio',
              'coordinate_space': 'normalized_pixels', 'physical_calibration': False}
    try:
        points = validate_pose_corners(corners, image.width, image.height)
    except (TypeError, ValueError):
        return result
    scores = np.asarray(confidences, dtype=float)
    if (scores.shape != (4,) or not np.isfinite(scores).all() or (scores < 0).any()
            or (scores > 1).any() or len(sources) != 4
            or any(s not in ('detected', 'interpolated', 'predicted', 'fallback_estimated') for s in sources)):
        return result
    caps = {'detected': 1., 'interpolated': .35, 'predicted': .45, 'fallback_estimated': .30}
    corner_confidence = min(
        min(float(c), caps[s]) for c, s in zip(scores, sources))
    result.update(geometry(points), confidence=round(corner_confidence, 3))
    if corner_confidence < policy.min_confidence:
        return result
    result['corner_confidence'] = result['confidence']
    result['confidence'] = 0.
    if result['perspective_skew_ratio'] > policy.max_skew_ratio:
        return {**result, 'status': 'too_tilted'}
    target = np.float32([[0, 0], [WIDTH-1, 0], [WIDTH-1, HEIGHT-1], [0, HEIGHT-1]])
    pose_matrix = cv2.getPerspectiveTransform(points,target)
    pixels = np.asarray(image.convert('RGB'))
    points, edge_support = _outer_edges(pixels,points)
    if edge_support is not None:
        result.update(localization='pose_guided_visible_edges',outer_edge_support=edge_support)
    else:
        result['localization'] = 'pose_corners'
    matrix = cv2.getPerspectiveTransform(points, target)
    flat = cv2.warpPerspective(pixels, matrix, (WIDTH, HEIGHT))
    lab = cv2.cvtColor(cv2.GaussianBlur(flat, (3, 3), 0), cv2.COLOR_RGB2LAB).astype(np.float32)
    sides = (lab, lab[:, ::-1], lab.transpose(1, 0, 2), lab.transpose(1, 0, 2)[:, ::-1])
    fitted = [_border(side, policy) for side in sides]
    result['status'] = 'borderless_or_uncertain'
    if any(line is None for line in fitted):
        return result
    confidence = min(corner_confidence, edge_support if edge_support is not None else 1.,
                     *(line[2] for line in fitted))
    result['confidence'] = round(confidence, 3)
    colors = np.stack([line[3] for line in fitted])
    if confidence < policy.min_confidence or np.linalg.norm(colors-colors.mean(axis=0), axis=1).max() > 30:
        return result
    left, right, top, bottom = fitted
    lines = [(left[0], left[1]), (-right[0], WIDTH-1-right[1]),
             (top[0], top[1]), (-bottom[0], HEIGHT-1-bottom[1])]
    inner = []
    for xline, yline in ((lines[0], lines[2]), (lines[1], lines[2]),
                         (lines[1], lines[3]), (lines[0], lines[3])):
        a, b = xline
        c, d = yline
        inner.append(np.linalg.solve([[1, -a], [-c, 1]], [b, d]))
    inner = np.float32(inner)
    if not cv2.isContourConvex(inner) or (inner < 0).any() or (inner > [WIDTH-1, HEIGHT-1]).any():
        return result
    borders = [left[0]*(HEIGHT-1)/2+left[1], right[0]*(HEIGHT-1)/2+right[1],
               top[0]*(WIDTH-1)/2+top[1], bottom[0]*(WIDTH-1)/2+bottom[1]]
    angles = [sign*math.degrees(math.atan(line[0])) for sign, line in zip((-1, 1, 1, -1), fitted)]
    if max(angles)-min(angles) > 3:
        return result
    outer_mid = (target+np.roll(target, -1, axis=0))/2
    inner_mid = (inner+np.roll(inner, -1, axis=0))/2
    inverse = np.linalg.inv(matrix)
    def normalized(values):
        projected = cv2.perspectiveTransform(np.float32(values).reshape(1, -1, 2), inverse)[0]
        return (projected/[image.width, image.height]).tolist()
    original_space = pose_matrix @ inverse
    def template(values):
        return (cv2.perspectiveTransform(np.float32(values).reshape(1,-1,2),original_space)[0]
                /[WIDTH-1,HEIGHT-1]).tolist()
    return {**result, 'status': 'measured', **dict(zip(('left_px', 'right_px', 'top_px', 'bottom_px'),
                                                       [round(float(v), 2) for v in borders])),
            **score_borders(borders), 'inner_skew_deg': round(float(np.mean(angles)), 2),
            'inner_template': template(inner), 'outer_template': template(target),
            'inner_quadrilateral': normalized(inner),
            'guides': [normalized([a, b]) for a, b in zip(outer_mid, inner_mid)]}
