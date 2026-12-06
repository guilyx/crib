"""Request guard for a server that holds private data and listens on the local network.

Crib binds 0.0.0.0 so a phone on the same Wi-Fi can open it, and it has no accounts. Two attacks
matter for a server like that, and neither needs the attacker to be on the network:

* **Cross-site requests.** Any web page the user visits can send requests to
  ``http://localhost:8787``. A form post or a ``fetch`` with ``mode: 'no-cors'`` reaches the
  server even when CORS forbids reading the answer, so CORS alone does not stop
  ``DELETE /api/houses/<id>``. Browsers attach ``Origin`` (and ``Sec-Fetch-Site``) to such
  requests: a state-changing request whose origin is not the server itself is refused.
* **DNS rebinding.** A page on ``evil.example`` re-points its own name at 127.0.0.1, which makes
  its requests same-origin. The ``Host`` header still says ``evil.example``: only hosts that name
  this machine (``localhost``, an IP literal, ``*.local``) or that are listed in
  ``CRIB_ALLOWED_HOSTS`` are served.
"""
from __future__ import annotations

import ipaddress
import os
from collections.abc import Iterable
from urllib.parse import urlsplit

from starlette.types import ASGIApp, Receive, Scope, Send

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def _hostname(host_header: str) -> str:
    """``example.com:8787`` → ``example.com``; ``[::1]:8787`` → ``::1``."""
    h = host_header.strip().lower()
    if h.startswith("["):
        return h[1:h.find("]")] if "]" in h else h[1:]
    return h.rsplit(":", 1)[0] if h.count(":") == 1 else h


def _is_ip(host: str) -> bool:
    try:
        ipaddress.ip_address(host)
    except ValueError:
        return False
    return True


def allowed_host(host_header: str, extra: Iterable[str] = ()) -> bool:
    host = _hostname(host_header)
    if not host:
        return False
    extra = {e.strip().lower() for e in extra if e.strip()}
    if "*" in extra or host in extra:
        return True
    return (host == "localhost" or host.endswith(".localhost") or host.endswith(".local")
            or _is_ip(host))


def same_origin(origin: str, host_header: str) -> bool:
    """True when ``origin`` (scheme://host[:port]) designates the server reached via ``host_header``."""
    if origin == "null":
        return False
    o = urlsplit(origin)
    if not o.hostname:
        return False
    port = o.port or (443 if o.scheme == "https" else 80)
    h = host_header.strip().lower()
    hp = urlsplit(f"//{h}")
    host_port = hp.port or port  # a Host without a port is the scheme's default port
    return o.hostname.lower() == (hp.hostname or "") and port == host_port


class LocalGuard:
    """Pure ASGI middleware (no per-request body buffering, works for uploads and streams)."""

    def __init__(self, app: ASGIApp, allowed_hosts: Iterable[str] | None = None) -> None:
        self.app = app
        env = os.environ.get("CRIB_ALLOWED_HOSTS", "")
        self.extra = [*(allowed_hosts or ()), *env.split(",")]

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return
        socket = scope["type"] == "websocket"
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope["headers"]}
        host = headers.get("host", "")
        if not allowed_host(host, self.extra):
            await (_refuse(receive, send) if socket else _deny(send, f"host {host!r} not allowed (set CRIB_ALLOWED_HOSTS to serve it)"))
            return
        # a WebSocket is not covered by CORS at all: any page could open one to localhost and
        # read along, so its origin is checked like a write's
        if socket or scope["method"] not in SAFE_METHODS:
            origin = headers.get("origin")
            if headers.get("sec-fetch-site") == "cross-site" or (origin is not None and not same_origin(origin, host)):
                await (_refuse(receive, send) if socket else _deny(send, "cross-origin request refused"))
                return
        await self.app(scope, receive, send)


async def _refuse(receive: Receive, send: Send) -> None:
    """Turn a WebSocket handshake down; the browser sees a 403."""
    await receive()  # websocket.connect
    await send({"type": "websocket.close", "code": 1008})


async def _deny(send: Send, reason: str) -> None:
    body = ('{"detail":' + _json_str(reason) + "}").encode()
    await send({"type": "http.response.start", "status": 403,
                "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]})
    await send({"type": "http.response.body", "body": body})


def _json_str(s: str) -> str:
    import json
    return json.dumps(s)
