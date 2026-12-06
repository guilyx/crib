from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from crib.api.security import allowed_host, same_origin


# --------------------------------------------------------------------------- unit
@pytest.mark.parametrize("host", ["localhost", "localhost:5173", "127.0.0.1:8787", "[::1]:8787",
                                  "192.168.1.20:5173", "laptop.local:8787", "crib.localhost"])
def test_hosts_that_name_this_machine_are_allowed(host):
    assert allowed_host(host)


@pytest.mark.parametrize("host", ["evil.example", "evil.example:8787", "localhost.evil.example", ""])
def test_rebinding_hosts_are_refused(host):
    assert not allowed_host(host)


def test_extra_hosts_from_config():
    assert allowed_host("crib.example:8787", ["crib.example"])
    assert allowed_host("anything", ["*"])


@pytest.mark.parametrize(("origin", "host", "ok"), [
    ("http://localhost:8787", "localhost:8787", True),
    ("http://192.168.1.20:5173", "192.168.1.20:5173", True),
    ("http://localhost", "localhost", True),
    ("https://evil.example", "localhost:8787", False),
    ("http://localhost:5173", "localhost:8787", False),  # another local app is another origin
    ("null", "localhost:8787", False),
])
def test_same_origin(origin, host, ok):
    assert same_origin(origin, host) is ok


# --------------------------------------------------------------------------- http
@pytest.mark.parametrize("path", [
    "/..%2f..%2f..%2f..%2f..%2f..%2fsecret.txt",
    "/%2e%2e/%2e%2e/%2e%2e/%2e%2e/secret.txt",
    "/assets/..%2f..%2f..%2f..%2fsecret.txt",
    "/data/..%2f..%2fsecret.txt",
])
def test_static_routes_do_not_escape_their_directory(client, path):
    r = client.get(path)
    assert "TOP SECRET" not in r.text


def test_spa_serves_index_and_assets(client):
    assert "CRIB" in client.get("/some/client/route").text
    r = client.get("/assets/app-abc123.js")
    assert r.status_code == 200
    assert "immutable" in r.headers["cache-control"]


def test_install_manifest_has_its_mime_type(client):
    r = client.get("/manifest.webmanifest")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("application/manifest+json")


def test_cross_site_delete_is_refused(client, env):
    r = client.delete("/api/houses/demo", headers={"Origin": "https://evil.example"})
    assert r.status_code == 403
    assert (env["house"] / "plan.json").exists()


def test_cross_site_simple_form_post_is_refused(client):
    r = client.post("/api/houses", json={"name": "x"}, headers={"Sec-Fetch-Site": "cross-site"})
    assert r.status_code == 403


def test_no_wildcard_cors(client):
    r = client.options("/api/houses/demo", headers={"Origin": "https://evil.example",
                                                    "Access-Control-Request-Method": "DELETE"})
    assert r.headers.get("access-control-allow-origin") != "*"


def test_dns_rebinding_host_is_refused(env):
    with TestClient(env["app"], base_url="http://evil.example") as c:
        assert c.get("/api/houses").status_code == 403


def test_same_origin_writes_work(client):
    r = client.post("/api/houses", json={"name": "Maison test"}, headers={"Origin": "http://localhost:8787"})
    assert r.status_code == 200
    hid = r.json()["id"]
    assert client.patch(f"/api/houses/{hid}", json={"name": "Renamed"}).json()["name"] == "Renamed"
    assert client.delete(f"/api/houses/{hid}").status_code == 200


@pytest.mark.parametrize("body", [
    {"name": "s", "batches": ["../../.."]},
    {"name": "../x", "batches": ["batch1"]},
    {"name": "s", "batches": ["batch1"], "backend": "rm -rf"},
    {"name": "s", "batches": ["batch1"], "stages": ["ingest", "shell"]},
    {"name": "s", "batches": ["batch1"], "iters": -1},
    {"name": "s", "batches": []},
])
def test_reconstruct_rejects_bad_input(client, body):
    assert client.post("/api/houses/demo/reconstruct", json=body).status_code == 422


def test_job_ids_are_validated(client):
    assert client.get("/api/jobs/a.b").status_code == 400
    assert client.post("/api/jobs/a.b/cancel").status_code == 400


def test_unknown_api_routes_are_json_404s_not_the_spa(client):
    r = client.get("/api/nope")
    assert r.status_code == 404
    assert r.headers["content-type"].startswith("application/json")


def test_design_roundtrip_is_atomic(client, env):
    assert client.get("/api/houses/demo/design").json()["items"] == []
    r = client.put("/api/houses/demo/design", json={"version": 2, "items": [{"id": "a"}]})
    assert r.status_code == 200
    assert client.get("/api/houses/demo/design").json()["items"] == [{"id": "a"}]
    assert not list(env["house"].glob("*.tmp"))  # no temp file left behind


def test_large_json_is_gzipped(client):
    client.put("/api/houses/demo/design", json={"version": 2, "items": [{"id": str(i), "catalog": "sofa"} for i in range(400)]})
    r = client.get("/api/houses/demo/design", headers={"Accept-Encoding": "gzip"})
    assert r.headers.get("content-encoding") == "gzip"


def test_log_tail_reads_only_the_end(env):
    from crib.api.main import _tail
    log = env["tmp"] / "log.txt"
    log.write_text("".join(f"line {i}\n" for i in range(200_000)))
    assert _tail(log, 3) == ["line 199997", "line 199998", "line 199999"]
    assert _tail(log, 0) == []
    short = env["tmp"] / "short.txt"
    short.write_text("a\nb")
    assert _tail(short, 10) == ["a", "b"]


def test_network_lists_reachable_addresses(client, monkeypatch):
    import ipaddress

    from crib.api import main

    monkeypatch.setattr(main, "lan_addresses", lambda: ["192.168.1.20"])
    assert client.get("/api/network").json() == {"addresses": ["192.168.1.20"]}
    monkeypatch.setenv("CRIB_HOST", "127.0.0.1")
    assert client.get("/api/network").json() == {"addresses": []}
    for a in main.lan_addresses():  # the real lookup never offers loopback
        assert not ipaddress.ip_address(a).is_loopback


def test_new_project_names_its_first_level_in_the_app_language(client):
    r = client.post("/api/houses", json={"name": "Home", "levelName": "Ground floor"}, headers={"Origin": "http://localhost:8787"})
    plan = client.get(f"/api/houses/{r.json()['id']}/plan").json()
    assert plan["levels"][0]["name"] == "Ground floor"
    r = client.post("/api/houses", json={"name": "Maison"}, headers={"Origin": "http://localhost:8787"})
    assert client.get(f"/api/houses/{r.json()['id']}/plan").json()["levels"][0]["name"] == "Rez-de-chaussée"


def test_furniture_models_are_stored_under_a_fresh_name_and_served(client):
    glb = b"glTF" + b"\x02\x00\x00\x00" + b"\x00" * 64
    r = client.post("/api/houses/demo/models", files={"file": ("../../evil name.glb", glb, "model/gltf-binary")})
    assert r.status_code == 200
    rel = r.json()["file"]
    assert rel.startswith("models/") and rel.endswith(".glb") and ".." not in rel and " " not in rel
    assert client.get(f"/data/houses/demo/{rel}").content == glb


@pytest.mark.parametrize(("name", "body"), [("chair.obj", b"glTF...."), ("chair.glb", b"<html>"), ("chair.glb", b"")])
def test_only_binary_gltf_is_accepted_as_a_model(client, name, body):
    assert client.post("/api/houses/demo/models", files={"file": (name, body)}).status_code == 400
