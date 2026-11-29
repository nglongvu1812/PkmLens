"""Frame-local camera feedback and bounded, memory-only capture evidence."""
import base64
import io

import cv2
import numpy as np
from PIL import Image

from .centering import DEFAULT_CENTERING_POLICY, geometry, measure


def camera_guidance(quality: dict, corners, sources: list[str], width: int, height: int,
                    confirmed: bool) -> dict:
    points = np.float32(corners)
    reasons = quality.get('reasons', [])
    result = {'code': 'confirmed' if confirmed else 'steady', 'regions': []}
    if 'too_dark' in reasons:
        result['code'] = 'too_dark'
    elif quality.get('highlight_regions'):
        cells = quality['highlight_regions']
        transform = cv2.getPerspectiveTransform(np.float32([[0,0],[1,0],[1,1],[0,1]]), points)
        regions = []
        for cell in cells:
            row, col = divmod(cell, 3)
            tile = np.float32([[col/3,row/3],[(col+1)/3,row/3],
                               [(col+1)/3,(row+1)/3],[col/3,(row+1)/3]])
            region = cv2.perspectiveTransform(tile[None],transform)[0]/[width,height]
            regions.append(region.tolist())
        center = np.mean(regions[0],axis=0)*[width,height]
        position = np.clip((center-points.min(axis=0))/np.maximum(np.ptp(points,axis=0),1),0,.999)
        col, row = (position*3).astype(int)
        result.update(code='bright_region', region=int(row*3+col), regions=regions)
    elif not confirmed and np.linalg.norm(np.roll(points,-1,axis=0)-points,axis=1).min() < 120:
        result['code'] = 'too_small'
    elif 'blurred' in reasons:
        result['code'] = 'blurred'
    elif len(sources) != 4 or any(s != 'detected' for s in sources):
        result['code'] = 'corners_uncertain'
    elif geometry(points)['perspective_skew_ratio'] > DEFAULT_CENTERING_POLICY.max_skew_ratio:
        result['code'] = 'too_tilted'
    return result


def capture_context(image: Image.Image, corners, sources: list[str], confidences: list[float],
                    sequence: int) -> dict:
    points = np.asarray(corners,dtype=np.float32)
    margin = max(6., float(np.linalg.norm(np.ptp(points,axis=0))*.04))
    lo = np.maximum([0,0],np.floor(points.min(axis=0)-margin)).astype(int)
    hi = np.minimum(image.size,np.ceil(points.max(axis=0)+margin+1)).astype(int)
    crop = image.crop((*lo,*hi))
    normalized = (points-lo)/(hi-lo)
    crop.thumbnail((576,576),Image.Resampling.BILINEAR)
    return {'image':crop,'quadrilateral':normalized.tolist(), 'corner_sources':list(sources),
            'corner_confidences':list(confidences),'sequence':sequence}


def capture_evidence(context: dict, sharpness: float, card_id: str) -> dict:
    image = context['image']
    points = np.float32(context['quadrilateral'])*image.size
    measurement = measure(image,points,context['corner_sources'],context['corner_confidences'])
    # A frozen image has one sample, so its overlay carries no stabilized centering score.
    measurement = {k:v for k,v in measurement.items() if k not in ('score_100','reference_grade')}
    stream = io.BytesIO()
    image.save(stream,format='JPEG',quality=78)
    return {**{k:v for k,v in context.items() if k != 'image'},
            'image':'data:image/jpeg;base64,'+base64.b64encode(stream.getvalue()).decode('ascii'),
            'width':image.width,'height':image.height,'sharpness':sharpness,'card_id':card_id,
            'measurement_scope':'single_frame','centering':measurement}
