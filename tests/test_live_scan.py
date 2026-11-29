import asyncio
import json
from collections import OrderedDict
from contextlib import asynccontextmanager
import pytest
from sqlalchemy import event
from cardlens_core import live_scan
from cardlens_core.catalog import now, save_card
from cardlens_core.db import Card, Session, engine
from test_flow import FIXTURE


def test_live_summaries_reuse_catalog_reads_and_expire_without_prices(monkeypatch):
    save_card(FIXTURE,now())
    clock=[10.0]
    monkeypatch.setattr(live_scan,'monotonic',lambda:clock[0])
    cache=OrderedDict()
    reads=[]

    def record_query(conn,cursor,statement,parameters,context,executemany):
        reads.append(statement)

    event.listen(engine,'before_cursor_execute',record_query)
    try:
        def frame():
            return {'tracks':[{'candidates':[{'card_id':'fixture:007:en'},{'card_id':'missing'}]},
                              {'candidates':[{'card_id':'fixture:007:en'}]}]}

        first=frame()
        live_scan.hydrate_candidates(first,cache)
        assert len(reads)==1
        summary=first['tracks'][0]['candidates'][0]['card']
        assert summary['name']==FIXTURE['name'] and summary['reference_price'] is None
        assert first['tracks'][0]['candidates'][1]['card'] is None
        assert first['tracks'][1]['candidates'][0]['card']==summary
        live_scan.hydrate_candidates({'candidates':[{'card_id':'fixture:007:en'}]},cache)
        live_scan.hydrate_candidates(frame(),cache)
        assert len(reads)==1
        with Session.begin() as db:
            db.get(Card,'fixture:007:en').name='Updated catalog name'
        reads.clear()
        clock[0]+=5
        refreshed=frame()
        live_scan.hydrate_candidates(refreshed,cache)
        assert len(reads)==1
        assert refreshed['tracks'][0]['candidates'][0]['card']['name']=='Updated catalog name'
    finally:
        event.remove(engine,'before_cursor_execute',record_query)


def test_live_summary_cache_is_bounded_and_keeps_recent_candidates(monkeypatch):
    lookups=[]

    class Database:
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def scalars(self,statement):
            lookups.append(statement)
            return []

    monkeypatch.setattr(live_scan,'Session',Database)
    cache=OrderedDict()
    for index in range(256):
        live_scan.hydrate_candidates({'candidates':[{'card_id':str(index)}]},cache)
    live_scan.hydrate_candidates({'candidates':[{'card_id':'0'}]},cache)
    live_scan.hydrate_candidates({'candidates':[{'card_id':'256'}]},cache)
    assert len(cache)==256 and '0' in cache and '1' not in cache
    assert len(lookups)==257
    live_scan.hydrate_candidates({'type':'configured'},cache)
    assert len(lookups)==257


@pytest.mark.asyncio
@pytest.mark.parametrize('control',['pause','resume','clear_evidence'])
@pytest.mark.parametrize('already_forwarding',[False,True])
async def test_gateway_preserves_frame_reply_before_controls_and_drops_frame_on_reconfigure(monkeypatch,control,already_forwarding):
    import websockets.asyncio.client

    sent=[]
    started=asyncio.Event()
    finish=asyncio.Event()
    command=json.dumps({'type':control})
    configure=json.dumps({'type':'configure','configuration_id':2})
    messages=iter([{'type':'websocket.receive','bytes':b'waiting-jpeg'},
                   {'type':'websocket.receive','text':command},
                   {'type':'websocket.receive','bytes':b'obsolete-jpeg'},
                   {'type':'websocket.receive','text':configure},
                   {'type':'websocket.disconnect'}])

    class Socket:
        headers={'origin':'http://127.0.0.1:5173'}
        async def accept(self):pass
        async def close(self,**kwargs):pass
        async def send_json(self,value):raise AssertionError(value)
        async def receive(self):
            message=next(messages)
            if already_forwarding and message.get('text')==command:
                await started.wait()
                finish.set()
            return message

    class Upstream:
        async def send(self,value):
            sent.append(('start',value))
            if value==b'waiting-jpeg' and already_forwarding:
                started.set()
                await finish.wait()
            await asyncio.sleep(0)
            sent.append(('end',value))
        def __aiter__(self):return self
        async def __anext__(self):
            await asyncio.Event().wait()

    @asynccontextmanager
    async def connected(*args,**kwargs):yield Upstream()

    monkeypatch.setenv('AI_INTERNAL_KEY','test-internal-key')
    monkeypatch.setenv('WEB_ORIGIN','http://127.0.0.1:5173')
    monkeypatch.setattr(live_scan,'owner',lambda ws:'test-owner')
    monkeypatch.setattr(websockets.asyncio.client,'connect',connected)
    await asyncio.wait_for(live_scan.scan(Socket()),1)
    assert sent==[(event,value) for value in (b'waiting-jpeg',command,configure) for event in ('start','end')]
