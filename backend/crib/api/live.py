"""Live editing: everyone with the same project open sees each other's edits as they happen.

The browser already expresses every edit as a small list of patches (immer), so the server is a
relay: a message from one peer goes, unchanged, to the other peers of the same project. It does
not merge or store anything; plan.json and design.json are still written by the normal saves,
which each peer keeps making. Two people dragging the same chair end on whichever patch arrived
last, which is what they would expect from a shared document.
"""
from __future__ import annotations

import json

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

router = APIRouter()
_rooms: dict[str, set[WebSocket]] = {}
MAX_MESSAGE = 2_000_000  # a pasted floor plan's worth of patches; anything bigger is not an edit


async def _send_all(peers: set[WebSocket], text: str, skip: WebSocket | None = None) -> None:
    for p in list(peers):
        if p is skip:
            continue
        try:
            await p.send_text(text)
        except Exception:  # a peer that went away mid-send
            peers.discard(p)


@router.websocket("/api/houses/{house_id}/live")
async def live(ws: WebSocket, house_id: str) -> None:
    from .main import _house  # same 400/404 rules as every other project route

    try:
        _house(house_id)
    except Exception:
        await ws.close(code=1008)
        return
    await ws.accept()
    peers = _rooms.setdefault(house_id, set())
    peers.add(ws)
    try:
        await _send_all(peers, json.dumps({"type": "peers", "count": len(peers)}))
        while True:
            text = await ws.receive_text()
            if len(text) <= MAX_MESSAGE:
                await _send_all(peers, text, skip=ws)
    except WebSocketDisconnect:
        pass
    finally:
        peers.discard(ws)
        if peers:
            await _send_all(peers, json.dumps({"type": "peers", "count": len(peers)}))
        else:
            _rooms.pop(house_id, None)
