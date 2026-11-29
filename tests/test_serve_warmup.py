import json

import pytest

from scripts.serve import warm_live_scan


@pytest.mark.parametrize("pose", [None, "pose-fixture"])
def test_startup_warms_actual_live_configuration_and_releases_socket(monkeypatch, pose):
    import websockets.sync.client

    sent = []
    closed = []
    messages = iter([{"type": "ready", "registry": {"active": "bbox-fixture", "pose_active": pose}},
                     {"type": "configured"}, {"type": "frame", "tracks": []}, {"type": "identity"}])

    class Socket:
        def __enter__(self): return self
        def __exit__(self, *args): closed.append(True)
        def recv(self, timeout):
            assert 0 < timeout <= 15
            return json.dumps(next(messages))
        def send(self, value): sent.append(value)

    def connect(url, **kwargs):
        assert url == "ws://127.0.0.1:8101/v1/live"
        assert kwargs["additional_headers"] == {"x-cardlens-key": "test-key"}
        return Socket()

    monkeypatch.setattr(websockets.sync.client, "connect", connect)
    warm_live_scan(b"fixture-jpeg", "test-key")
    config = json.loads(sent[0])
    assert config["model"] == "bbox-fixture" and config["pose_model"] == pose
    assert config["use_pose"] is bool(pose) and config["size"] == (480 if pose else 640)
    assert sent[1:] == [b"fixture-jpeg"] and closed == [True]


def test_failed_live_warmup_closes_socket_without_waiting_for_an_identity(monkeypatch):
    import websockets.sync.client

    closed = []
    class Socket:
        def __enter__(self): return self
        def __exit__(self, *args): closed.append(True)
        def recv(self, timeout): return json.dumps({"type": "error"})

    monkeypatch.setattr(websockets.sync.client, "connect", lambda *args, **kwargs: Socket())
    with pytest.raises(ValueError, match="live_warmup_not_ready"):
        warm_live_scan(b"fixture-jpeg", "test-key")
    assert closed == [True]
