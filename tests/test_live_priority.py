"""Scheduling contracts use stub frames; these are not camera-accuracy measurements."""
import asyncio
import importlib

import numpy as np
import pytest
from PIL import Image

from cardlens_ai.recognition_config import RecognitionPolicy
from test_pose_live_integration import identity, live_runtime

live_module=importlib.import_module('cardlens_ai.live')


def card(ident, x=.5, y=.5, *, confidence=.9, usable=True, width=.16, height=.3):
    state=live_module.TrackState(usable=usable,recognition_waiting_at=100)
    item={'track_id':str(ident),'generation':state.generation,
          'box':[x-width/2,y-height/2,x+width/2,y+height/2],
          'confidence':confidence,'quality':{'usable':usable,'sharpness':100}}
    return item,state


def rank(cards, previous=None, now=100):
    output=[item for item,_ in cards]
    tracks={int(item['track_id']):state for item,state in cards}
    ordered,priority=live_module.prioritize_recognition(output,tracks,previous,.45,now)
    return [int(item['track_id']) for item in ordered],priority


@pytest.mark.parametrize('cards,expected',[
    ([card(1)], [1]),
    ([card(1,.12,.15),card(2)], [2,1]),
    ([card(1,.1),card(2,.9),card(3),card(4,.5,.1)], [3,1,2,4]),
    ([card(1,.1,confidence=.99),card(2,confidence=.6)], [2,1]),
    ([card(1,.05,.1),card(2,.8,.8)], [2,1]),
],ids=['single-center','center-and-corner','center-and-many-edges','strong-edge','no-center'])
def test_center_distance_ranks_all_eligible_cards(cards,expected):
    ordered,priority=rank(cards)
    assert ordered == expected and priority == expected[0]


def test_near_ties_keep_incumbent_until_new_card_is_clearly_closer():
    cards=[card(1,.55),card(2,.54)]
    assert rank(cards,previous=1)[1] == 1
    cards[1][0]['box']=[.42,.35,.58,.65]
    assert rank(cards,previous=1)[1] == 2


@pytest.mark.parametrize('rejected',[
    {'confidence':.2},{'usable':False},{'width':.01,'height':.01},
],ids=['low-confidence-center','blurred-center','tiny-center'])
def test_ineligible_center_falls_back_without_removing_its_detection(rejected):
    cards=[card(1,**rejected),card(2,.85)]
    assert rank(cards) == ([2],2)
    assert [item['track_id'] for item,_ in cards] == ['1','2']


def test_continuous_movement_switches_focus_with_hysteresis():
    previous=None
    selected=[]
    for x1,x2 in [(.4,.7),(.47,.54),(.46,.51),(.3,.5)]:
        _,previous=rank([card(1,x1),card(2,x2)],previous)
        selected.append(previous)
    assert selected == [1,1,1,2]


def test_many_moving_cards_keep_center_focus_and_aged_edges_get_service():
    cards=[card(1),*[card(ident,.05+.9*ident/24,.1) for ident in range(2,25)]]
    for _,state in cards:
        state.recognition_waiting_at=103
    cards[-1][1].recognition_waiting_at=100
    ordered,priority=rank(cards,previous=1,now=104)
    assert ordered[0] == 24 and priority == 1 and set(ordered) == set(range(1,25))
    for item,_ in cards[1:]:
        item['box']=[item['box'][0]+.01,item['box'][1],item['box'][2]+.01,item['box'][3]]
    assert rank(cards,previous=1,now=104.1)[1] == 1


def test_lost_center_and_replaced_generation_are_not_recognized_from_old_output():
    cards=[card(1),card(2,.8)]
    cards[0][1].usable=False
    assert rank(cards,previous=1) == ([2],2)
    cards[0][1].usable=True
    cards[0][1].generation='replacement'
    assert rank(cards,previous=1) == ([2],2)


def test_confirmed_center_is_cached_and_next_card_gets_focus():
    cards=[card(1),card(2,.8)]
    cards[0][1].status='confirmed'
    assert rank(cards,previous=1) == ([2],2)
    state=cards[0][1]
    state.reset()
    assert state.recognition_waiting_at == 0


def test_wait_age_survives_best_crop_refresh_but_resets_when_work_starts():
    state=live_module.TrackState()
    image=Image.new('RGB',(20,28))
    signature=np.zeros(63,dtype=np.uint8)
    state.offer_frame(image,signature,100,100)
    state.offer_frame(image,signature,90,103)
    assert state.recognition_waiting_at == 100 and state.best_frame.captured_at == 103
    assert state.take_best_frame(104) is not None and state.recognition_waiting_at == 0


@pytest.mark.asyncio
async def test_latest_frame_focus_wins_queued_work_and_all_24_tracks_are_served(live_runtime,monkeypatch):
    gate=asyncio.Semaphore(0)
    monkeypatch.setattr(live_module,'recognition_gate',gate)
    recognized=[]
    def tracked(tracker,boxes,image):
        rows=[]
        for ident in range(1,25):
            center=100 if ident == image.getpixel((0,0))[0] else 20+ident*6
            rows.append([center-8,60,center+8,140,ident,.9,0,ident-1])
        return np.float32(rows)
    def crop(image,box,corners,policy):
        # Recover this row's ID by its stable order, independent of moving coordinates.
        ident=cropped[0]%24+1;cropped[0]+=1
        flat=Image.new('RGB',(20,28),(ident,0,0))
        return flat,None,{'usable':True,'sharpness':100,'reasons':[]},np.zeros(63,dtype=np.uint8),'bbox_fallback'
    cropped=[0]
    monkeypatch.setattr(live_module,'track_frame',tracked)
    monkeypatch.setattr(live_module,'prepare_crop',crop)
    monkeypatch.setattr(live_module,'recognize',lambda image: recognized.append(image.getpixel((0,0))[0]) or identity())
    ws=live_runtime
    task=asyncio.create_task(live_module.live(ws))
    try:
        await ws.message('ready')
        ws.frame(1)
        first=await ws.message('frame')
        assert first['priority_track_id'] == '1' and len(first['tracks']) == 24
        ws.frame(24)
        second=await ws.message('frame')
        assert second['priority_track_id'] == '24' and len(second['tracks']) == 24
        gate.release()
        identities=[await ws.message('identity') for _ in range(24)]
        assert recognized[0] == 24 and len(recognized) == 24 and set(recognized) == set(range(1,25))
        assert {message['track_id'] for message in identities} == {str(i) for i in range(1,25)}
        assert all(message['status']=='confirmed' for message in identities)
    finally:
        ws.disconnect()
        await asyncio.wait_for(task,5)
