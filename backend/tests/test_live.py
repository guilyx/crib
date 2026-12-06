"""The live-editing relay: edits reach the other people on the same project, and nobody else."""
from __future__ import annotations

import pytest
from starlette.websockets import WebSocketDisconnect

WS = "ws://localhost:8787"
ORIGIN = {"origin": "http://localhost:8787"}


def test_edits_reach_the_other_peers_only(client):
    with client.websocket_connect(f"{WS}/api/houses/demo/live", headers=ORIGIN) as a:
        assert a.receive_json() == {"type": "peers", "count": 1}
        with client.websocket_connect(f"{WS}/api/houses/demo/live", headers=ORIGIN) as b:
            assert a.receive_json() == {"type": "peers", "count": 2}
            assert b.receive_json() == {"type": "peers", "count": 2}
            a.send_text('{"type":"patch","patches":[1]}')
            assert b.receive_text() == '{"type":"patch","patches":[1]}'
            b.send_text('{"type":"patch","patches":[2]}')
            assert a.receive_text() == '{"type":"patch","patches":[2]}'  # a never gets its own back
        assert a.receive_json() == {"type": "peers", "count": 1}


def test_projects_do_not_hear_each_other(client):
    client.post("/api/houses", json={"name": "other"}, headers=ORIGIN)
    with client.websocket_connect(f"{WS}/api/houses/demo/live", headers=ORIGIN) as a, \
            client.websocket_connect(f"{WS}/api/houses/other/live", headers=ORIGIN) as b:
        assert a.receive_json()["count"] == 1
        assert b.receive_json()["count"] == 1
        a.send_text("hello")
        b.send_text("ping")  # b's only message would be a's if they shared a room
        with client.websocket_connect(f"{WS}/api/houses/demo/live", headers=ORIGIN) as c:
            assert c.receive_json()["count"] == 2
            assert a.receive_json()["count"] == 2


def test_cross_site_pages_cannot_listen_in(client):
    with pytest.raises(WebSocketDisconnect), client.websocket_connect(f"{WS}/api/houses/demo/live", headers={"origin": "https://evil.example"}) as ws:
        ws.receive_text()


def test_unknown_project_is_refused(client):
    with pytest.raises(WebSocketDisconnect), client.websocket_connect(f"{WS}/api/houses/nope/live", headers=ORIGIN) as ws:
        ws.receive_text()
