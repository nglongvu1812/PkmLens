"""Latest-frame WS inference with independent bounded recognition work."""
import asyncio
from itertools import permutations
import json
import logging
import math
import os
import secrets
import time
from dataclasses import dataclass, field
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from PIL import Image, ImageOps
import cv2
import numpy as np
from .imaging import decode, phash
from .identity import effective_margin, can_confirm_immediately, _reliable
from .detection import (detect, detect_pose, new_tracker, rectify, rectify_pose, follow_corners, quality,
                        registry, verified_pose_metadata, normalize_corners, tracker_input,
                        validate_pose_corners, bbox_pose_corners, unload)
from .recognition_config import DEFAULT_POLICY
from .live_feedback import camera_guidance, capture_context, capture_evidence
from .centering import measure as measure_centering, score_borders, project_measurement, geometry, DEFAULT_CENTERING_POLICY

router=APIRouter()
log=logging.getLogger(__name__)
MAX_FRAME=1_500_000
active_sessions=0
recognition_gate=asyncio.Semaphore(2)


def put_latest(queue, value):
    if queue.full():
        queue.get_nowait()
    queue.put_nowait(value)


def configured_pose_model(config, active):
    model_id=config.get('pose_model') or None
    if config.get('use_pose') and (not model_id or model_id!=active):
        raise ValueError('pose_detector_not_active')
    return model_id if config.get('use_pose') else None


def validated_settings(config):
    """Validate client values before changing the accepted session configuration."""
    request_id=config.get('configuration_id')
    if request_id is not None and (type(request_id) is not int or not 0<=request_id<=2**53-1):
        raise ValueError('invalid_config')
    try:
        conf=float(config.get('confidence',.45))
        size=float(config.get('size',480))
    except (ValueError,TypeError,OverflowError) as exc:
        raise ValueError('invalid_config') from exc
    if (isinstance(config.get('confidence'),bool) or not math.isfinite(conf) or not .1<=conf<=.95
            or isinstance(config.get('size'),bool) or size not in (320,480,640)
            or type(config.get('use_pose',False)) is not bool):
        raise ValueError('invalid_config')
    for name in ('model','pose_model'):
        value=config.get(name)
        if value is not None and (not isinstance(value,str) or len(value)>128):
            raise ValueError('invalid_config')
    return dict(confidence=conf,size=int(size),model=config.get('model') or None,
                pose_model=config.get('pose_model') or None),request_id


@dataclass
class BestFrame:
    image: object
    signature: object
    sharpness: float
    captured_at: float
    context: dict | None = None


@dataclass
class TrackState:
    generation: str = field(default_factory=lambda:secrets.token_hex(6))
    signature: object = None
    identity_signature: object = None
    identity_revision: int = 0
    candidates: list = field(default_factory=list)
    last_card: str | None = None
    votes: int = 0
    status: str = "reading"
    last_recognized: float = 0
    recognition_started: float = 0
    recognition_waiting_at: float = 0
    seen: float = 0
    visible_at: float = 0
    best_quality: float = 0
    pending: bool = False
    usable: bool = False
    ocr: dict = field(default_factory=dict)
    best_frame: BestFrame | None = None
    evidence_best: BestFrame | None = None
    evidence: dict | None = None
    evidence_card_id: str | None = None
    evidence_disabled: bool = False
    smoothed_corners: object = None
    appearance: np.ndarray | None = None
    footer: np.ndarray | None = None
    appearance_reference: np.ndarray | None = None
    orientation_deg: int | None = None
    corner_box: np.ndarray | None = None
    corner_observed_at: np.ndarray | None = None
    centering: dict = field(default_factory=lambda: {'status': 'waiting_confirmation'})
    centering_samples: list = field(default_factory=list)
    centering_seen: float = 0
    corner_sources: list[str] = field(default_factory=list)
    corner_confidences: list[float] = field(default_factory=list)
    motion_corners: object = None
    motion_sequence: int = 0

    def reset(self, *, keep_geometry=False, same_card=False):
        self.identity_revision += 1
        self.centering = {'status': 'waiting_confirmation'}
        self.centering_samples.clear()
        self.centering_seen = 0
        self.evidence_best = None
        if not same_card:
            self.evidence = None
            self.evidence_card_id = None
            self.evidence_disabled = False
            self.generation=secrets.token_hex(6)
        self.appearance=None; self.footer=None; self.appearance_reference=None; self.orientation_deg=None
        self.signature=None; self.identity_signature=None
        self.candidates=[]; self.votes=0; self.last_card=None; self.status="reading"
        self.last_recognized=0; self.recognition_started=0; self.recognition_waiting_at=0; self.best_quality=0; self.ocr={}
        self.best_frame=None; self.pending=False; self.usable=False
        if keep_geometry:
            return
        self.motion_corners = None; self.motion_sequence = 0
        self.smoothed_corners=None; self.corner_box=None; self.corner_observed_at=None
        self.corner_sources=[]; self.corner_confidences=[]

    def observe(self, signature, now, policy=DEFAULT_POLICY, *, image=None):
        thumbnail = np.asarray(image.resize((32,44)), dtype=np.int16) if image is not None else None
        footer = None
        if image is not None:
            footer = np.asarray(image.crop((0,image.height*.92,image.width,image.height)).resize((128,16)).convert('L'),
                                dtype=np.int16)
        cached = self.status == 'confirmed' or self.votes >= policy.consensus_frames
        different_pixels = False
        if thumbnail is not None and self.appearance is not None:
            delta = np.abs(thumbnail-self.appearance)
            footer_change = np.abs(footer-self.footer).reshape(2,8,16,8).mean(axis=(1,3))
            different_pixels = delta.mean() > 17 or delta[-7:].mean() > 20 or footer_change.max() > 42
        anchor=self.identity_signature if self.identity_signature is not None else self.signature
        hash_changed = False
        limit = policy.cache_max_hash_distance if cached else policy.card_change_ratio*len(anchor) if anchor is not None else 0
        if anchor is not None and signature is not None:
            if np.shape(signature) != np.shape(anchor):
                hash_changed = True
            else:
                distance = np.count_nonzero(signature != anchor)
                hash_changed = distance > limit
        if (image is not None and self.appearance_reference is not None and (different_pixels or hash_changed)
                and np.shape(signature) == np.shape(anchor) and now-self.seen <= policy.signature_timeout_seconds
                and self.registered_appearance_matches(image,anchor,limit)):
            different_pixels = hash_changed = False
        changed = anchor is not None and (different_pixels or hash_changed or now-self.seen > policy.signature_timeout_seconds)
        if changed:
            self.reset(keep_geometry=True)
        elif cached and now-self.last_recognized >= policy.identity_cache_seconds:
            self.reset(keep_geometry=True, same_card=True)
        if self.appearance is None:
            self.appearance, self.footer = thumbnail, footer
            self.appearance_reference = np.asarray(image.resize((128,176))) if image is not None else None
        # A generation has a fixed anchor; rolling comparisons hide gradual card changes.
        if self.signature is None and signature is not None:
            self.signature=np.array(signature,copy=True)
        self.seen=now
        return changed

    def registered_appearance_matches(self, image: Image.Image, signature: np.ndarray, hash_limit: float) -> bool:
        """Small crop jitter must not look like replacing a tracked card."""
        reference=self.appearance_reference
        pixels=np.asarray(image.resize((128,176)))
        try:
            score,matrix=cv2.findTransformECC(cv2.cvtColor(reference,cv2.COLOR_RGB2GRAY),
                cv2.cvtColor(pixels,cv2.COLOR_RGB2GRAY),np.eye(3,dtype=np.float32),cv2.MOTION_HOMOGRAPHY,
                (cv2.TERM_CRITERIA_EPS|cv2.TERM_CRITERIA_COUNT,40,.0001),None,3)
            bounds=np.float32([[[0,0],[127,0],[127,175],[0,175]]])
            moved=cv2.perspectiveTransform(bounds,matrix)
            if (not math.isfinite(score) or score < .95 or not np.isfinite(moved).all()
                    or np.linalg.norm(moved-bounds,axis=2).max() > .1*math.hypot(128,176)):
                return False
            scale=np.diag([image.width/128,image.height/176,1.]).astype(np.float32)
            matrix=scale@matrix@np.linalg.inv(scale)
            aligned=Image.fromarray(cv2.warpPerspective(np.asarray(image),matrix,image.size,
                flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP,borderMode=cv2.BORDER_REPLICATE))
        except cv2.error:
            return False
        delta=np.abs(np.asarray(aligned.resize((32,44)),dtype=np.int16)-self.appearance)
        footer=np.asarray(aligned.crop((0,aligned.height*.92,aligned.width,aligned.height)).resize((128,16)).convert('L'),dtype=np.int16)
        footer_change=np.abs(footer-self.footer).reshape(2,8,16,8).mean(axis=(1,3))
        return (delta.mean() <= 17 and delta[-7:].mean() <= 20 and footer_change.max() <= 42
                and np.count_nonzero(phash(aligned)!=signature) <= hash_limit)

    def should_recognize(self, now, sharpness, policy=DEFAULT_POLICY):
        if self.status == 'confirmed' or self.votes >= policy.consensus_frames:
            return False
        return (now-self.recognition_started>policy.recognition_interval_seconds
                or sharpness>self.best_quality*policy.best_frame_improvement_ratio
                or now-self.last_recognized>policy.unconfirmed_refresh_seconds)

    def offer_frame(self, image, signature, sharpness, now, policy=DEFAULT_POLICY, context=None):
        if self.status == 'confirmed' or self.votes >= policy.consensus_frames:
            return
        previous=self.best_frame
        if not self.recognition_waiting_at:
            self.recognition_waiting_at=now
        if (previous is None or now-previous.captured_at>policy.best_frame_max_age_seconds
                or sharpness>=previous.sharpness):
            captured = capture_context(*context) if context is not None and not self.evidence_disabled else None
            self.best_frame=BestFrame(image,np.array(signature,copy=True),sharpness,now,captured)

    def take_best_frame(self, now, policy=DEFAULT_POLICY):
        best=self.best_frame
        self.best_frame=None
        self.recognition_waiting_at=0
        return best if best is not None and now-best.captured_at<=policy.best_frame_max_age_seconds else None

    def smooth_corners(self, corners, width, height, now, policy=DEFAULT_POLICY, box=None):
        raw = np.asarray(corners, dtype=np.float32)
        points = raw[:, :2].copy()
        scores = raw[:, 2].copy() if raw.shape == (4, 3) else np.ones(4)
        valid = np.isfinite(points).all(axis=1)
        prior = self.smoothed_corners
        bounds = np.asarray(box, dtype=np.float32) if box is not None else None
        observed = self.corner_observed_at
        if prior is not None and now - max(observed) <= policy.signature_timeout_seconds:
            if bounds is not None and self.corner_box is not None:
                old = self.corner_box
                prior = bounds[:2] + (prior-old[:2])*(bounds[2:]-bounds[:2])/np.maximum(old[2:]-old[:2],1)
        else:
            prior = None
        sources = np.full(4, 'detected', dtype=object)
        timestamps = np.full(4, now, dtype=float)
        if valid.all():
            ordered = validate_pose_corners(points, width, height, policy)
            if prior is not None:
                ordered = min((np.roll(ordered, i, axis=0) for i in range(4)),
                              key=lambda candidate: np.linalg.norm(candidate-prior))
            order = np.linalg.norm(ordered[:, None]-points, axis=2).argmin(axis=1)
            points, scores = ordered, scores[order]
        else:
            if prior is not None:
                # Match the visible points before filling gaps, even if raw slots changed.
                slots = min(permutations(range(4), int(valid.sum())),
                            key=lambda ids: np.linalg.norm(points[valid]-prior[list(ids)]))
                missing = np.ones(4, dtype=bool)
                missing[list(slots)] = False
                merged = prior.copy()
                merged[list(slots)] = points[valid]
                confidence = np.zeros(4)
                confidence[list(slots)] = scores[valid]
                points, scores, valid = merged, confidence, ~missing
                fresh = missing & (now-observed < policy.signature_timeout_seconds)
                sources[fresh] = 'predicted'
                scores[fresh] = .45*(1-(now-observed[fresh])/policy.signature_timeout_seconds)
                timestamps[missing] = observed[missing]
                missing &= ~fresh
            else:
                missing = ~valid
                timestamps[missing] = -np.inf
            if missing.any():
                if valid.sum() != 3:
                    raise ValueError("insufficient_pose_corners")
                i = int(np.flatnonzero(missing)[0])
                points[i] = points[(i-1)%4] + points[(i+1)%4] - points[(i+2)%4]
                sources[i], scores[i] = 'interpolated', .35
            ordered = validate_pose_corners(points, width, height, policy)
            order = np.linalg.norm(ordered[:, None]-points, axis=2).argmin(axis=1)
            points, scores, sources, timestamps = ordered, scores[order], sources[order], timestamps[order]
        if prior is not None:
            jump = np.linalg.norm(points-prior, axis=1).max()/np.hypot(width,height)
            alpha = max(policy.pose_corner_smoothing_alpha, min(1., jump/policy.pose_max_corner_jump_ratio))
            points = validate_pose_corners(alpha*points+(1-alpha)*prior,width,height,policy)
        self.smoothed_corners, self.corner_box = points.copy(), bounds
        self.corner_observed_at = timestamps
        self.corner_sources, self.corner_confidences = sources.tolist(), scores.tolist()
        return points

    def update_centering(self, measurement: dict) -> None:
        self.centering = measurement
        if measurement['status'] != 'measured':
            self.centering_samples.clear()
            return
        self.centering_samples = [*self.centering_samples[-2:], measurement]
        if len(self.centering_samples) < 3:
            self.centering = {k: v for k, v in measurement.items() if k in (
                'confidence', 'unit', 'coordinate_space', 'physical_calibration', 'roll_deg', 'perspective_skew_ratio')}
            self.centering['status'] = 'measuring'
            return
        keys = ('left_px', 'right_px', 'top_px', 'bottom_px')
        borders = [float(np.median([m[k] for m in self.centering_samples])) for k in keys]
        self.centering = {**measurement, **dict(zip(keys, borders)), **score_borders(borders),
                          'confidence': min(m['confidence'] for m in self.centering_samples)}

    def accept(self, result, policy=DEFAULT_POLICY, signature=None):
        candidates=result["candidates"]
        previous_ocr=dict(self.ocr)
        self.candidates=candidates; self.ocr={k:v for k,v in result["ocr"].items() if k!='crop'}
        if not candidates:
            self.status="unknown"; self.votes=0; self.last_card=None; self.identity_signature=None; return
        best=candidates[0]
        margin=best['similarity']-(candidates[1]['similarity'] if len(candidates)>1 else 0)
        if result.get('margin_score')=='fusion_score':margin=result.get('margin')
        check_margin=(effective_margin(candidates,policy.min_margin)
                      if len(candidates)>1 and isinstance(margin,(int,float)) and math.isfinite(margin) and margin<policy.min_margin
                      else margin)
        evidence=best.get('evidence',{})
        number_unread=(self.ocr.get('number') is None
                       or ('number_confidence' in self.ocr and not _reliable(self.ocr,'number')))
        has_evidence=(evidence.get('number_match') is True
                      or (evidence.get('number_match') is None and number_unread
                          and (evidence.get('name_match') is True or best['similarity']>=max(policy.min_similarity,.68))))
        eligible=(result.get('status','needs_confirmation')=='needs_confirmation'
                  and best['similarity']>=policy.min_similarity
                  and isinstance(margin,(int,float)) and math.isfinite(margin)
                  and isinstance(check_margin,(int,float)) and math.isfinite(check_margin) and check_margin>=policy.min_margin
                  and has_evidence
                  and all(evidence.get(key) is not False for key in
                          ('number_match','total_match','name_match','set_code_match','language_match')))
        same_card=best['card_id']==self.last_card
        if eligible and same_card and self.ocr.get('number') is None and previous_ocr.get('number') is not None:
            self.ocr['number']=previous_ocr['number']
            if self.ocr.get('total') is None and previous_ocr.get('total') is not None:
                self.ocr['total']=previous_ocr['total']
        self.votes=self.votes+1 if eligible and same_card else 1 if eligible else 0
        self.last_card=best['card_id'] if eligible else None
        confirmed = eligible and (self.votes >= policy.consensus_frames or can_confirm_immediately(result, policy))
        self.status='confirmed' if confirmed else 'unknown' if not eligible else 'stabilizing'
        if confirmed:
            anchor=signature if signature is not None else self.signature
            self.identity_signature=np.array(anchor,copy=True) if anchor is not None else None
            self.best_frame=None
        else:self.identity_signature=None


def prioritize_recognition(output: list[dict], tracks: dict[int, TrackState], previous: int | None,
                           confidence: float, now: float, policy=DEFAULT_POLICY) -> tuple[list[dict], int | None]:
    """Keep center focus stable while aging waiting crops so edge cards get service."""
    eligible=[]
    for item in output:
        ident=int(item['track_id']);state=tracks.get(ident)
        x1,y1,x2,y2=item['box']
        if (state is None or state.generation != item['generation'] or not state.usable or not item['quality']['usable']
                or item['confidence'] < confidence or (x2-x1)*(y2-y1) < policy.pose_min_area_ratio
                or state.status == 'confirmed' or state.votes >= policy.consensus_frames):
            continue
        distance=math.hypot(x1+x2-1,y1+y2-1)
        eligible.append((item,state,distance))
    if not eligible:
        return [],None
    nearest=min(eligible,key=lambda entry:(entry[2],-entry[0]['confidence'],-entry[0]['quality'].get('sharpness',0),int(entry[0]['track_id'])))
    incumbent=next((entry for entry in eligible if int(entry[0]['track_id'])==previous),None)
    hysteresis=.06
    if incumbent is not None and incumbent[2] <= nearest[2]+hysteresis:
        nearest=incumbent
    priority=int(nearest[0]['track_id'])
    def rank(entry):
        item,state,distance=entry
        wait=max(0,now-state.recognition_waiting_at) if state.recognition_waiting_at else 0
        return (distance-(hysteresis if int(item['track_id'])==priority else 0)-wait/policy.best_frame_max_age_seconds,
                state.votes,state.last_recognized,-item['confidence'],-item['quality'].get('sharpness',0),int(item['track_id']))
    return [entry[0] for entry in sorted(eligible,key=rank)],priority


def prepare_crop(image, box, corners, policy=DEFAULT_POLICY, image_tracked=False):
    if corners is not None:
        flat,ordered,correction=rectify_pose(image,box,corners,policy,image_tracked=image_tracked)
    else:
        flat,ordered,correction=rectify(image,box)
    q=quality(flat,policy)
    return flat,ordered,q,phash(flat) if q['usable'] else None,correction


def decode_frame(raw):
    image=decode(raw)
    if image.width*image.height>1920*1080:
        raise ValueError('frame_resolution_limit')
    return image


def track_frame(tracker, boxes, image: Image.Image) -> np.ndarray:
    detections = tracker_input(boxes,(image.height,image.width))
    tracked = tracker.update(detections,np.asarray(image)[:,:,::-1])
    if len(tracked):
        indices = tracked[:,-1]
        if (not np.isfinite(indices).all() or (indices != np.floor(indices)).any()
                or (indices < 0).any() or (indices >= len(detections)).any()):
            raise ValueError('invalid_tracker_detection_index')
        # Keep Kalman association IDs, but crop and draw the actual observed frame.
        tracked = tracked.copy()
        tracked[:,:4] = detections.xyxy[indices.astype(int)]
    return tracked


async def run_thread(function, *args):
    """Cancellation cannot release a recognition slot while its thread still runs."""
    worker=asyncio.create_task(asyncio.to_thread(function,*args))
    try:
        return await asyncio.shield(worker)
    except asyncio.CancelledError:
        while not worker.done():
            try:
                await asyncio.shield(worker)
            except asyncio.CancelledError:
                continue
            except Exception:
                break
        # Retrieve exceptions from discarded work without ever applying its result.
        if worker.done() and not worker.cancelled():
            worker.exception()
        raise


def detect_full_card(image, model_id=None, confidence=.45, size=480):
    """Detect tightly-cropped full-bleed single card images where edge-to-edge pose fails."""
    w, h = image.width, image.height
    if w < 180 or h < 240 or not (0.62 <= (w / h) <= 0.82):
        return None
    try:
        border = int(max(w, h) * 0.35)
        padded = ImageOps.expand(image, border=border, fill=(32, 32, 32))
        boxes, info = detect(padded, model_id, confidence, size)
        raw = boxes.data if hasattr(boxes, 'data') else np.asarray(boxes, dtype=np.float32)
        rows = np.asarray(raw, dtype=np.float32).reshape(-1, 6) if len(raw) else np.zeros((0, 6), dtype=np.float32)
    except Exception:
        return None
    valid = [r for r in rows if float(r[4]) >= max(0.55, confidence)]
    if len(valid) != 1:
        return None
    x1, y1, x2, y2, conf, _ = [float(v) for v in valid[0]]
    ox1 = max(0.0, x1 - border)
    oy1 = max(0.0, y1 - border)
    ox2 = min(float(w), x2 - border)
    oy2 = min(float(h), y2 - border)
    if (ox2 - ox1) / w < 0.82 or (oy2 - oy1) / h < 0.82:
        return None
    out_rows = np.array([[ox1, oy1, ox2, oy2, conf, 0.0]], dtype=np.float32)
    return out_rows, None, info


def recognize(image, orientation=None):
    from .pipeline import identify
    if orientation == 180:
        image = image.transpose(Image.Transpose.ROTATE_180)
    result = identify(image, encode_images=False, check_rotation=orientation is None)
    if orientation is not None:
        result['orientation_deg'] = orientation
    return result


@router.websocket('/v1/live')
async def live(ws:WebSocket):
    global active_sessions
    key=os.getenv('AI_INTERNAL_KEY','')
    if not key or not secrets.compare_digest(ws.headers.get('x-cardlens-key',''),key):
        await ws.close(code=1008);return
    if active_sessions>=2:
        await ws.close(code=1013);return
    active_sessions+=1
    try:
        await ws.accept()
    except BaseException:
        active_sessions-=1
        raise
    queue=asyncio.Queue(maxsize=1);send_lock=asyncio.Lock();tasks=set();tracks={};workers=[]
    published_output=[];priority_track_id=None
    policy=DEFAULT_POLICY
    sequence=0;configuration_revision=0;configuration_id=None;epoch=0;paused=False
    settings={'confidence':.45,'size':480,'model':None,'pose_model':None}

    async def send(payload, work_epoch=None):
        async with send_lock:
            if work_epoch is not None and work_epoch!=epoch:return
            if payload['type']=='frame':
                # Recognition can finish while another card is being cropped in a worker.
                for item in payload['tracks']:
                    state=tracks.get(int(item['track_id']))
                    if state is not None and state.generation==item['generation'] and item['quality']['usable']:
                        item.update(status=state.status,candidates=state.candidates,votes=state.votes,ocr=state.ocr,centering=state.centering,
                                    evidence_sequence=state.evidence['sequence'] if state.evidence and state.status == 'confirmed' else None)
            elif payload['type']=='identity':
                state=tracks.get(int(payload['track_id']))
                if (state is None or state.generation!=payload['generation'] or not state.usable
                        or state.identity_revision != payload.pop('_identity_revision')):return
            await ws.send_json(payload)

    def current(track_id, state, generation, work_epoch, identity_revision):
        return (work_epoch==epoch and tracks.get(track_id) is state
                and state.generation==generation and state.usable and state.identity_revision==identity_revision)

    def recognition_ready(state):
        return (not state.pending and state.best_frame is not None
                and state.should_recognize(time.monotonic(),state.best_frame.sharpness,policy))

    def schedule_recognitions(work_epoch, revision, request_id):
        if work_epoch!=epoch:return
        prioritized,_=prioritize_recognition(published_output,tracks,priority_track_id,settings['confidence'],time.monotonic(),policy)
        for item in prioritized:
            if len(tasks)>=2:break
            if not recognition_ready(tracks[int(item['track_id'])]):continue
            task=asyncio.create_task(recognition(work_epoch,revision,request_id))
            tasks.add(task)
            def done(task):
                tasks.discard(task)
                schedule_recognitions(work_epoch,revision,request_id)
            task.add_done_callback(done)

    async def recognition(work_epoch, revision, request_id):
        state=None;track_id=None;generation=None;identity_revision=None
        try:
            async with recognition_gate:
                if work_epoch!=epoch:return
                prioritized,_=prioritize_recognition(published_output,tracks,priority_track_id,settings['confidence'],time.monotonic(),policy)
                item=next((item for item in prioritized if recognition_ready(tracks[int(item['track_id'])])),None)
                if item is None:return
                track_id=int(item['track_id']);state=tracks[track_id]
                generation=state.generation;identity_revision=state.identity_revision;state.pending=True
                best=state.take_best_frame(time.monotonic(),policy)
                if best is None or not state.should_recognize(time.monotonic(),best.sharpness,policy):return
                state.recognition_started=time.monotonic()
                if state.orientation_deg is None:
                    result=await run_thread(recognize,best.image)
                else:
                    result=await run_thread(recognize,best.image,state.orientation_deg)
            if not current(track_id,state,generation,work_epoch,identity_revision):return
            state.accept(result,policy,signature=best.signature)
            if not state.votes:
                state.evidence_best = None
            if state.votes and not state.evidence_disabled:
                if state.evidence_card_id != state.last_card:
                    state.evidence_card_id = state.last_card
                    state.evidence_best = None
                    state.evidence = None
                if best.context and (state.evidence_best is None or best.sharpness > state.evidence_best.sharpness):
                    state.evidence_best = best
            if state.status == 'confirmed' and state.evidence_best is not None and not state.evidence_disabled:
                chosen = state.evidence_best
                if state.evidence is None or chosen.sharpness > state.evidence['sharpness']:
                    evidence = None
                    try:
                        evidence = await run_thread(capture_evidence,chosen.context,chosen.sharpness,state.last_card)
                    except Exception:
                        log.exception('live_capture_failed track=%s',track_id)
                    if not current(track_id,state,generation,work_epoch,identity_revision):return
                    if not state.evidence_disabled and evidence is not None:
                        state.evidence = evidence
                state.evidence_best = None
            if state.status == 'confirmed':
                state.centering = {'status': 'measuring'}
            state.orientation_deg = result.get('orientation_deg') if state.votes and not any(
                src != 'detected' for src in state.corner_sources) else None
            state.best_quality=max(state.best_quality,best.sharpness)
            state.last_recognized=time.monotonic()
            await send({'type':'identity','configuration_revision':revision,'configuration_id':request_id,
                        'track_id':str(track_id),'generation':generation,'_identity_revision':identity_revision,
                        'status':state.status,'candidates':state.candidates,'ocr':state.ocr,'centering':state.centering,'evidence':state.evidence if state.status == 'confirmed' else None,'votes':state.votes,'consensus_required':policy.consensus_frames,
                        'timing_ms':result.get('timing_ms',{})},work_epoch)
        except Exception:
            log.exception('live_recognition_failed track=%s',track_id)
            if state is not None and current(track_id,state,generation,work_epoch,identity_revision):state.status='unknown'
        finally:
            if state is not None and state.generation==generation and state.identity_revision==identity_revision:
                state.pending=False

    async def receive():
        nonlocal paused,tracker,sequence,settings,configuration_revision,configuration_id,epoch,published_output,priority_track_id
        while True:
            message=await ws.receive()
            if message['type']=='websocket.disconnect':raise WebSocketDisconnect()
            if message.get('bytes') is not None:
                data=message['bytes']
                if len(data)>MAX_FRAME:await ws.close(code=1009);return
                if paused:continue
                sequence+=1;put_latest(queue,(epoch,sequence,data,time.monotonic()))
            elif message.get('text'):
                try:
                    config=json.loads(message['text'])
                    if not isinstance(config,dict):raise ValueError('invalid_config')
                except (ValueError,TypeError):
                    await send({'type':'error','code':'invalid_config','detail':'invalid_config',
                                'configuration_id':None,'configuration_revision':configuration_revision})
                    continue
                if config.get('type')=='pause':paused=True
                elif config.get('type')=='resume':paused=False
                elif config.get('type')=='clear_evidence':
                    for state in tracks.values():
                        state.evidence_disabled = True
                        state.evidence = None
                        state.evidence_best = None
                        if state.best_frame is not None:
                            state.best_frame.context = None
                elif config.get('type')=='configure':
                    attempted_id=config.get('configuration_id')
                    if type(attempted_id) is not int or not 0<=attempted_id<=2**53-1:attempted_id=None
                    try:
                        new_settings,request_id=validated_settings(config)
                        # Fence pending work during boundary I/O, but preserve valid state on rejection.
                        epoch+=1
                        while not queue.empty():queue.get_nowait()
                        for task in list(tasks):task.cancel()
                        pose=await run_thread(verified_pose_metadata)
                        new_settings['pose_model']=configured_pose_model(config,pose['pose_active'])
                        new_session_tracker=new_tracker(new_settings['confidence'])
                    except ValueError as exc:
                        code='pose_detector_not_active' if str(exc)=='pose_detector_not_active' else 'invalid_config'
                        await send({'type':'error','code':code,'detail':code,
                                    'configuration_id':attempted_id,'configuration_revision':configuration_revision})
                        continue
                    configuration_revision+=1;configuration_id=request_id
                    settings=new_settings;tracker=new_session_tracker
                    for state in tracks.values():state.reset()
                    tracks.clear()
                    published_output=[];priority_track_id=None
                    while not queue.empty():queue.get_nowait()
                    await send({'type':'configured','configuration_revision':configuration_revision,
                                'configuration_id':configuration_id,'pose_model':settings['pose_model'],'tracks':[]},epoch)

    async def process():
        nonlocal published_output,priority_track_id
        previous_frame = None
        while True:
            work_epoch,seq,raw,received=await queue.get()
            revision=configuration_revision;request_id=configuration_id
            frame_settings=settings.copy();frame_tracker=tracker
            if work_epoch!=epoch:continue
            try:
                dequeued=time.monotonic()
                started=time.perf_counter()
                image=await run_thread(decode_frame,raw)
                detect_start=time.perf_counter()
                if work_epoch!=epoch:continue
                full=None
                if frame_settings['pose_model']:
                    boxes,corners,info=await run_thread(detect_pose,image,frame_settings['pose_model'],frame_settings['confidence'],frame_settings['size'])
                else:
                    boxes,info=await run_thread(detect,image,frame_settings['model'],frame_settings['confidence'],frame_settings['size'])
                    corners=None
                if not len(boxes):
                    full=await run_thread(detect_full_card,image,frame_settings['model'],frame_settings['confidence'],frame_settings['size'])
                    if full is not None:
                        boxes,corners,_=full
                if work_epoch!=epoch:continue
                tracked=await run_thread(track_frame,frame_tracker,boxes,image)
                if work_epoch!=epoch:continue
                crop_start=time.perf_counter()
                output=[];now=time.monotonic()
                visible={int(row[4]) for row in tracked[:24]}
                for ident,state in tracks.items():
                    if ident not in visible and state.usable:
                        state.usable=False
                for row in tracked[:24]:
                    x1,y1,x2,y2,track_id,score,_,detection_index=row.tolist();track_id=int(track_id)
                    state=tracks.setdefault(track_id,TrackState())
                    if state.visible_at and now-state.visible_at > policy.signature_timeout_seconds:
                        state.reset()
                    state.visible_at=now
                    box = [x1,y1,x2,y2]
                    correction='bbox'
                    ordered_corners=None
                    sources, confidences = [], []
                    try:
                        observation = None
                        if corners is not None and full is None:
                            index=int(detection_index)
                            if index!=detection_index or not 0<=index<len(corners):
                                raise ValueError('invalid_pose_detection_index')
                            observation = corners[index]
                        elif full is None and min(x2-x1,y2-y1) > .74*max(x2-x1,y2-y1):
                            observation = await run_thread(bbox_pose_corners,image,box)
                        followed = False
                        observed_agrees = False
                        if (frame_settings['pose_model'] and previous_frame is not None and previous_frame[0]==work_epoch
                                and now-previous_frame[3]<=.5 and state.motion_sequence==previous_frame[1]
                                and state.motion_corners is not None):
                            predicted = await run_thread(follow_corners,previous_frame[2],image,state.motion_corners)
                            if predicted is not None and observation is not None and np.isfinite(observation[:,:2]).all():
                                try:
                                    observed=validate_pose_corners(observation[:,:2],image.width,image.height,policy)
                                    gap=min(np.linalg.norm(np.roll(observed,i,axis=0)-predicted,axis=1).max() for i in range(4))
                                    if gap <= .05*np.linalg.norm(np.float32(box[2:])-box[:2]):
                                        observed_agrees=True
                                except ValueError:
                                    pass
                            if predicted is not None:
                                lo,hi = predicted.min(axis=0),predicted.max(axis=0)
                                overlap = np.maximum(0,np.minimum(hi,box[2:])-np.maximum(lo,box[:2])).prod()
                                if overlap >= .8*np.maximum(hi-lo,1).prod():
                                    if not observed_agrees:
                                        observation = np.column_stack((predicted,np.full(4,.45)))
                                    followed = True
                        smoothed = None
                        if observation is not None or state.smoothed_corners is not None:
                            if observation is None:
                                observation = np.full((4,3),np.nan)
                            try:
                                if followed:
                                    # Image flow already maps this frame; another bbox EMA would reintroduce lag.
                                    smoothed=predicted
                                    sources=['detected' if observed_agrees else 'predicted']*4
                                    confidence=.45
                                    if observed_agrees:
                                        confidence=float(np.min(observation[:,2])) if observation.shape==(4,3) else 1.
                                    confidences=[confidence]*4
                                    state.smoothed_corners=predicted.copy();state.corner_box=np.float32(box)
                                    state.corner_observed_at=np.full(4,now)
                                    state.corner_sources,state.corner_confidences=sources.copy(),confidences.copy()
                                else:
                                    smoothed=state.smooth_corners(observation,image.width,image.height,now,policy,box)
                                    sources, confidences = state.corner_sources, state.corner_confidences
                            except ValueError:
                                pass  # Still expose the low-confidence crop boundary.
                        if followed:
                            flat,ordered_corners,q,signature,correction=await run_thread(prepare_crop,image,box,smoothed,policy,True)
                            if observed_agrees and correction=='image_flow':
                                correction='pose_edge_refined'
                        else:
                            flat,ordered_corners,q,signature,correction=await run_thread(prepare_crop,image,box,smoothed,policy)
                        if ordered_corners is not None and (not sources or correction not in ('yolo26_pose','pose_edge_refined','image_flow')):
                            sources = ['fallback_estimated']*4
                            confidences = [.30 if correction=='contour' else .15]*4
                            if smoothed is not None and correction == 'contour':
                                state.smoothed_corners = np.float32(ordered_corners)
                                state.corner_sources, state.corner_confidences = sources.copy(), confidences.copy()
                        if correction=='pose_edge_refined':
                            state.smoothed_corners=np.float32(ordered_corners)
                        if work_epoch!=epoch:break
                        if q['usable']:
                            state.observe(signature,now,policy,image=flat)
                            if ordered_corners is not None:
                                state.motion_corners = np.float32(ordered_corners)
                                state.motion_sequence = seq
                        state.usable=q['usable']
                        if q['usable']:
                            state.offer_frame(flat,signature,q['sharpness'],received,policy,
                                              context=(image,ordered_corners,sources,confidences,seq) if ordered_corners is not None else None)
                        status=state.status if q['usable'] else 'quality'
                    except (ValueError,IndexError) as exc:
                        state.usable=False;state.best_frame=None
                        q={'usable':False,'reasons':[str(exc)]}
                        status='reject';correction='pose_rejected' if corners is not None else 'crop_rejected'
                    if ordered_corners is None:
                        ordered_corners = [[x1,y1],[x2,y1],[x2,y2],[x1,y2]]
                        ordered_corners = np.clip(ordered_corners, [0,0], [image.width-1,image.height-1])
                        sources, confidences = ['fallback_estimated']*4, [.1]*4
                    if state.status == 'confirmed' and state.usable:
                        # Inference stays independent from the preview, and each measurement uses this frame's corners.
                        if (now-state.centering_seen >= .2 or any(src != 'detected' for src in sources)
                                or min(confidences,default=0) < DEFAULT_CENTERING_POLICY.min_confidence
                                or geometry(np.asarray(ordered_corners,dtype=np.float32))['perspective_skew_ratio']
                                   > DEFAULT_CENTERING_POLICY.max_skew_ratio):
                            revision_before = state.identity_revision
                            measurement = await run_thread(measure_centering,image,ordered_corners,sources,confidences)
                            if work_epoch != epoch:
                                break
                            if state.identity_revision == revision_before and state.status == 'confirmed':
                                state.update_centering(measurement)
                                state.centering_seen = now
                        state.centering = project_measurement(state.centering,ordered_corners,image.width,image.height)
                    else:
                        state.centering = {'status': 'waiting_confirmation'}
                        state.centering_samples.clear()
                    guidance = camera_guidance(q,ordered_corners,sources,image.width,image.height,state.status == 'confirmed')
                    output.append({'track_id':str(track_id),'generation':state.generation,
                        'box':[x1/image.width,y1/image.height,x2/image.width,y2/image.height],
                        'quadrilateral':normalize_corners(ordered_corners,image.width,image.height) if ordered_corners is not None else None,
                        'corner_sources':sources,'corner_confidences':confidences,
                        'quadrilateral_confidence':min(confidences,default=0.),
                        'corners_uncertain':not sources or any(s!='detected' for s in sources),
                        'evidence_sequence':state.evidence['sequence'] if state.evidence and state.status == 'confirmed' else None,
                        'guidance':guidance,'centering':state.centering,'confidence':score,'status':status,'quality':q,'correction':correction,
                        'candidates':state.candidates if q['usable'] else [],'votes':state.votes if q['usable'] else 0,
                        'consensus_required':policy.consensus_frames})
                if work_epoch!=epoch:continue
                for ident,state in list(tracks.items()):
                    if state.best_frame is not None and now-state.best_frame.captured_at>policy.best_frame_max_age_seconds:
                        state.best_frame=None
                    if now-state.visible_at>8 and not state.pending:del tracks[ident]
                elapsed=(time.perf_counter()-started)*1000
                _,priority_track_id=prioritize_recognition(output,tracks,priority_track_id,frame_settings['confidence'],time.monotonic(),policy)
                await send({'type':'frame','configuration_revision':revision,'configuration_id':request_id,
                            'sequence':seq,'width':image.width,'height':image.height,'tracks':output,
                            'priority_track_id':str(priority_track_id) if priority_track_id is not None else None,
                            'timing_ms':{'detect_track':round((crop_start-detect_start)*1000,2),
                                         'crop_rectify':round((time.perf_counter()-crop_start)*1000,2),
                                         'total':round(elapsed,2),'queue':round(max(0,dequeued-received)*1000,2)},
                            'model':info['id'],'pose_model':info['id'] if frame_settings['pose_model'] else None,
                            'experimental':not info.get('real_photo_validated',False),
                            'suggested_interval_ms':max(33,min(1000,round(elapsed)))},work_epoch)
                # Publish track generations before their identity events can reach the browser.
                if work_epoch!=epoch:continue
                previous_frame = (work_epoch,seq,image,now)
                published_output=output
                schedule_recognitions(work_epoch,revision,request_id)
            except (ValueError,FileNotFoundError) as exc:
                await send({'type':'error','detail':str(exc),'configuration_revision':revision,'configuration_id':request_id},work_epoch)
            except Exception:
                log.exception('live_detection_failed')
                await send({'type':'error','detail':'detection_failed','configuration_revision':revision,'configuration_id':request_id},work_epoch)
    try:
        pose=await run_thread(verified_pose_metadata)
        tracker=new_tracker()
        bbox_registry=registry()
        await send({'type':'ready','configuration_revision':configuration_revision,'configuration_id':configuration_id,
                    'registry':{'active':bbox_registry['active'],'pose_active':pose['pose_active']}})
        workers=[asyncio.create_task(receive()),asyncio.create_task(process())]
        done,_=await asyncio.wait(workers,return_when=asyncio.FIRST_COMPLETED)
        for task in done:task.result()
    except (WebSocketDisconnect,ValueError,json.JSONDecodeError):pass
    except Exception:
        log.exception('live_session_failed')
    finally:
        epoch+=1
        for state in tracks.values():state.reset()
        for task in workers+list(tasks):task.cancel()
        await asyncio.gather(*workers,*tasks,return_exceptions=True)
        tracks.clear();active_sessions-=1
        if not active_sessions and os.getenv('PKMLENS_UNLOAD_ON_CLOSE')=='1':await run_thread(unload)
        log.info('live_session_closed remaining=%d',active_sessions)
