import asyncio
import base64
import io
import json

import numpy as np
import pytest
from PIL import Image

from cardlens_ai.detection import quality
from cardlens_ai.live_feedback import camera_guidance, capture_context, capture_evidence
from cardlens_ai.live import TrackState
from cardlens_ai.recognition_config import RecognitionPolicy
from test_pose_live_integration import live_module, live_runtime


def test_bright_region_is_located_on_the_correct_part_of_the_card():
    image = Image.new('RGB',(300,420),(120,120,120))
    image.paste((255,255,255),(200,0,300,140))
    q = quality(image)
    assert q['highlight_regions'] == [2]
    corners = [[100,100],[400,100],[400,520],[100,520]]
    hint = camera_guidance(q,corners,['detected']*4,600,700,False)
    assert hint['code'] == 'bright_region' and hint['region'] == 2
    region = np.asarray(hint['regions'][0])*[600,700]
    assert np.allclose(region,[[300,100],[400,100],[400,240],[300,240]])
    # Rotated physical card corners must still name the screen-local bright position.
    rotated = camera_guidance(q,np.roll(corners,2,axis=0),['detected']*4,600,700,False)
    assert rotated['region'] == 6


@pytest.mark.parametrize('q,corners,sources,code',[
    ({'reasons':['too_dark']},[[0,0],[300,0],[300,420],[0,420]],['detected']*4,'too_dark'),
    ({'reasons':[]},[[0,0],[50,0],[50,70],[0,70]],['detected']*4,'too_small'),
    ({'reasons':['blurred']},[[0,0],[300,0],[300,420],[0,420]],['detected']*4,'blurred'),
    ({'reasons':[]},[[0,0],[300,0],[300,420],[0,420]],['predicted']*4,'corners_uncertain'),
    ({'reasons':[]},[[0,0],[200,0],[300,420],[0,420]],['detected']*4,'too_tilted'),
])
def test_guidance_is_based_on_current_quality_and_geometry(q,corners,sources,code):
    assert camera_guidance(q,corners,sources,640,720,False)['code'] == code


def test_capture_is_bounded_and_geometry_belongs_to_its_own_frame():
    image = Image.new('RGB',(1800,1000),(100,120,130))
    corners = [[300,50],[900,60],[920,950],[310,940]]
    context = capture_context(image,corners,['predicted']*4,[.4]*4,77)
    assert max(context['image'].size) <= 576
    proof = capture_evidence(context,123,'card:7')
    assert proof['sequence'] == 77 and proof['card_id'] == 'card:7'
    with Image.open(io.BytesIO(base64.b64decode(proof['image'].split(',')[1]))) as decoded:
        assert decoded.size == (proof['width'],proof['height'])
    assert proof['centering']['status'] == 'uncertain_corners'
    assert 'score_100' not in proof['centering'] and len(proof['image']) < 300_000
    points = np.asarray(proof['quadrilateral'])
    assert points.shape == (4,2) and (points >= 0).all() and (points <= 1).all()


@pytest.mark.asyncio
async def test_confirmed_capture_uses_sharpest_agreeing_frame_and_clear_cannot_republish(live_runtime,monkeypatch):
    ws = live_runtime
    monkeypatch.setattr(live_module,'DEFAULT_POLICY',RecognitionPolicy(consensus_frames=2))
    original_crop = live_module.prepare_crop
    def crop(image,box,corners,policy):
        flat,_,q,signature,correction = original_crop(image,box,corners,policy)
        q['sharpness'] = 100 if image.getpixel((0,0))[0] == 1 else 10
        return flat,[[10,10],[90,10],[90,150],[10,150]],q,signature,correction
    monkeypatch.setattr(live_module,'prepare_crop',crop)
    task = asyncio.create_task(live_module.live(ws))
    try:
        await ws.message('ready')
        ws.frame(1)
        await ws.message('frame')
        first = await ws.message('identity')
        assert first['status'] == 'stabilizing' and first['evidence'] is None
        await asyncio.sleep(.3)
        ws.frame(2)
        await ws.message('frame')
        accepted = await ws.message('identity')
        assert accepted['status'] == 'confirmed' and accepted['evidence']['sequence'] == 1
        assert accepted['evidence']['sharpness'] == 100
        ws.incoming.put_nowait({'type':'websocket.receive','text':json.dumps({'type':'clear_evidence'})})
        ws.frame(3)
        cleared = await ws.message('frame')
        assert cleared['tracks'][0]['evidence_sequence'] is None
    finally:
        ws.disconnect()
        await asyncio.wait_for(task,5)


def test_snapshot_references_are_released_on_new_track_reset():
    state = TrackState(evidence={'sequence':1},evidence_disabled=True)
    state.reset(same_card=True)
    assert state.evidence_disabled and state.evidence is not None
    state.reset()
    assert not state.evidence_disabled and state.evidence is None and state.evidence_best is None


@pytest.mark.asyncio
async def test_clear_during_capture_worker_discards_image_before_identity(live_runtime,monkeypatch):
    import threading
    entered, release = threading.Event(), threading.Event()
    original = live_module.prepare_crop
    def crop(image,box,corners,policy):
        flat,_,q,signature,correction = original(image,box,corners,policy)
        return flat,[[10,10],[90,10],[90,150],[10,150]],q,signature,correction
    monkeypatch.setattr(live_module,'prepare_crop',crop)
    def delayed(context,sharpness,card_id):
        entered.set()
        assert release.wait(5)
        return capture_evidence(context,sharpness,card_id)
    monkeypatch.setattr(live_module,'capture_evidence',delayed)
    ws = live_runtime
    task = asyncio.create_task(live_module.live(ws))
    try:
        await ws.message('ready')
        ws.frame(1)
        await ws.message('frame')
        assert await asyncio.to_thread(entered.wait,5)
        ws.incoming.put_nowait({'type':'websocket.receive','text':json.dumps({'type':'clear_evidence'})})
        ws.frame(2)
        await ws.message('frame')
        release.set()
        result = await ws.message('identity')
        assert result['status'] == 'confirmed' and result['evidence'] is None
    finally:
        release.set()
        ws.disconnect()
        await asyncio.wait_for(task,5)


@pytest.mark.asyncio
async def test_capture_error_preserves_confirmed_identity(live_runtime,monkeypatch):
    original = live_module.prepare_crop
    def crop(image,box,corners,policy):
        flat,_,q,signature,correction = original(image,box,corners,policy)
        return flat,[[10,10],[90,10],[90,150],[10,150]],q,signature,correction
    def fail(*args):
        raise OSError('encoding unavailable')
    monkeypatch.setattr(live_module,'prepare_crop',crop)
    monkeypatch.setattr(live_module,'capture_evidence',fail)
    ws = live_runtime
    task = asyncio.create_task(live_module.live(ws))
    try:
        await ws.message('ready')
        ws.frame(1)
        await ws.message('frame')
        result = await ws.message('identity')
        assert result['status'] == 'confirmed' and result['evidence'] is None
        assert result['candidates'][0]['card_id'] == 'set:7:en'
    finally:
        ws.disconnect()
        await asyncio.wait_for(task,5)
