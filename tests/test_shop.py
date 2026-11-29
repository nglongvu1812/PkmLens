from fastapi.testclient import TestClient
from cardlens_core.main import app
from cardlens_core.catalog import now, save_card
from test_flow import FIXTURE
import pytest
from types import SimpleNamespace


@pytest.mark.parametrize('metadata,expected', [
    ({'original': {'cardType': 'trainer'}}, 'trainer'),
    ({'category': 'Pokemon'}, 'Pokemon'),
    ({'supertype': 'Trainer'}, 'Trainer'),
    ({'original': None}, ''),
    ({'original': 'legacy metadata'}, ''),
    ({}, ''),
])
def test_card_summary_preserves_source_category(metadata, expected):
    from cardlens_core.shop import card_summary
    card = SimpleNamespace(id='fixture', name='Fixture', number='1', set_id='fixture',
                           language='en', details=metadata)
    assert card_summary(card)['category'] == expected


@pytest.mark.parametrize('sort,expected', [
    ('price-down', ['priced:3004', 'priced:2004', 'priced:0003']),
    ('price-up', ['priced:0003', 'priced:2004', 'priced:3004']),
])
def test_catalog_price_sort_paginates_large_catalog_with_missing_prices(sort, expected, monkeypatch):
    from cardlens_core import shop
    from cardlens_core.db import Card, Fx, Mapping, Price, Session

    with Session.begin() as db:
        db.add_all(Card(id=f'priced:{number:04}', provider_id=f'priced-{number:04}',
                        set_id='priced', number=str(number), language='en', name=f'Card {number:04}',
                        image='', details={'variants': {'normal': True, 'reverse': True}})
                   for number in range(3005))
        db.flush()
        db.add(Fx(id='fx', source_at='1795737600', fetched_at=now(), source='fixture',
                  rates={'USD': '1', 'VND': '25000'}))
        for number, amount, variant, status in [(3, 10, 'normal', 'matched'),
                                                (2004, 20, 'normal', 'matched'),
                                                (3004, 500, 'normal', 'matched'),
                                                (1, 9000, 'normal', 'unmatched'),
                                                (2, 8000, 'reverse', 'matched')]:
            db.add(Mapping(id=f'map-{number}', card_id=f'priced:{number:04}', provider='tcgplayer',
                           provider_id=str(number), variant=variant, status=status))
            db.add(Price(id=f'price-{number}', card_id=f'priced:{number:04}', variant=variant,
                         source='TCGdex/tcgplayer', source_at='2026-11-27T00:00:00Z', fetched_at=now(),
                         currency='USD', amount=str(amount), evidence={'mapping_status': status}))

    quoted = []
    quote_payload = shop.quote_payload
    def quote(*args):
        quoted.append(args[1].id)
        return quote_payload(*args)
    monkeypatch.setattr(shop, 'quote_payload', quote)
    client = TestClient(app)
    response = client.get('/api/v1/shop/catalog', params={'sort': sort, 'limit': 24})
    response.raise_for_status()
    first = response.json()
    assert first['total'] == 3005
    assert len(first['items']) == 24
    assert [card['id'] for card in first['items'][:3]] == expected
    assert first['items'][0]['reference_price']['amount_vnd'] == (12500000 if sort == 'price-down' else 250000)
    assert all(card['reference_price']['amount_vnd'] is None for card in first['items'][3:])
    assert len(quoted) < 30, 'only stored-price candidates and the requested page need quote hydration'
    second = client.get('/api/v1/shop/catalog', params={'sort': sort, 'offset': 24, 'limit': 24}).json()
    assert len(second['items']) == 24
    assert not {card['id'] for card in first['items']} & {card['id'] for card in second['items']}
    crossing = client.get('/api/v1/shop/catalog', params={'sort': sort, 'offset': 2, 'limit': 2}).json()
    assert [card['id'] for card in crossing['items']] == [expected[-1], 'priced:0000']
    final = client.get('/api/v1/shop/catalog', params={'sort': sort, 'offset': 3000, 'limit': 24}).json()
    assert len(final['items']) == 5 and final['total'] == 3005
    filtered = client.get('/api/v1/shop/catalog', params={'sort': sort, 'q': 'Card 3004', 'limit': 2}).json()
    assert filtered['total'] == 1 and filtered['items'][0]['id'] == 'priced:3004'


def test_catalog_browse_and_batch_quotes_keep_variants_explicit():
    save_card(FIXTURE, now())
    client = TestClient(app)
    client.post('/api/v1/session').raise_for_status()
    response = client.get('/api/v1/shop/catalog?q=Test&limit=12')
    assert response.status_code == 200
    body = response.json()
    assert body['total'] == 1
    assert body['items'][0]['id'] == 'fixture:007:en'
    quotes = client.post('/api/v1/prices/batch', json={'items': [
        {'card_id': 'fixture:007:en', 'variant': 'normal-unlimited', 'condition': 'NM'},
        {'card_id': 'fixture:007:en', 'variant': 'not-a-variant', 'condition': 'NM'},
    ]})
    assert quotes.status_code == 422
    assert client.get('/api/v1/shop/cards/fixture:007:en').json()['card']['number'] == '007'


def test_catalog_price_sort_keeps_unpriced_cards_without_fx_and_empty_results():
    save_card(FIXTURE, now())
    client = TestClient(app)
    response = client.get('/api/v1/shop/catalog?sort=price-down')
    response.raise_for_status()
    result = response.json()
    assert result['total'] == 1 and len(result['items']) == 1
    assert result['items'][0]['reference_price']['reason'] == 'missing_fx'
    assert client.get('/api/v1/shop/catalog?sort=price-up&set_id=missing').json()['items'] == []


def test_scan_record_persists_scan_and_live_online_price(monkeypatch):
    from cardlens_core import live_price
    from cardlens_core.db import Fx, Session
    save_card({**FIXTURE, "id": "fixture-live-9", "localId": "9", "name": "Livechu", "variants_detailed": [{"variantId": "normal", "type": "normal"}]}, now())
    with Session.begin() as db:
        db.merge(Fx(id="fx-test", source_at="1999999999", fetched_at=now(), source="test-fx", rates={"USD": "1", "VND": "25000"}))

    class FakeResp:
        def __init__(self, payload):
            self.status_code = 200
            self._payload = payload
        def json(self):
            return self._payload

    class FakeClient:
        def __init__(self, *a, **kw): pass
        def __enter__(self): return self
        def __exit__(self, *a): pass
        def get(self, url, params=None):
            if url.endswith('/cards'):
                return FakeResp([{'id': 'sv03-9', 'localId': '9', 'name': 'Livechu'}])
            return FakeResp({
                'id': 'sv03-9', 'localId': '9', 'name': 'Livechu',
                'set': {'name': 'Fixture'},
                'pricing': {'tcgplayer': {'unit': 'USD', 'updated': now(), 'normal': {'productId': 12345, 'marketPrice': 4.0, 'lowPrice': 3.0, 'highPrice': 6.0}}},
            })

    monkeypatch.setenv("PKMLENS_LIVE_PRICE_FETCH", "1")
    monkeypatch.setattr(live_price.httpx, "Client", FakeClient)
    live_price._recent_attempts.clear()

    client = TestClient(app)
    client.post('/api/v1/session').raise_for_status()
    recorded = client.post('/api/v1/scan/record', json={'card_id': 'fixture:9:en', 'similarity': 0.88, 'source': 'camera', 'auto_added': True})
    assert recorded.status_code == 200
    payload = recorded.json()
    assert payload['price_fetched'] is True
    assert payload['quote']['amount_vnd'] == 100000
    assert payload['quote']['source'] == 'TCGdex/tcgplayer'
