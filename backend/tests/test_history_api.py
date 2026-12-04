from fastapi.testclient import TestClient

import app as library_app
from database import LibraryDatabase


def test_play_history_endpoints_and_wrapped_stats(tmp_path, monkeypatch):
    database = LibraryDatabase(tmp_path / "library.sqlite3")
    database.upsert_songs([{
        "path": str(tmp_path / "track.mp3"),
        "title": "Track",
        "artist": "Artist",
        "album": "Album",
        "genre": "Rock",
        "duration_seconds": 180.0,
        "modified_at": 123.0,
        "file_size": 5000,
    }])
    song_id = database.list_songs()[0]["id"]
    monkeypatch.setattr(library_app, "database", database)
    client = TestClient(library_app.app)

    started = client.post("/history/play", json={"song_id": song_id})
    assert started.status_code == 200
    play_id = started.json()["play_id"]

    updated = client.patch(
        f"/history/{play_id}",
        json={"listened_seconds": 90},
    )
    assert updated.status_code == 200

    wrapped = client.get("/wrapped/2026")
    assert wrapped.status_code == 200
    assert wrapped.json()["total_plays"] == 1
    assert wrapped.json()["total_minutes"] == 1.5
    assert wrapped.json()["top_songs"][0]["title"] == "Track"

    assert client.post("/history/play", json={"song_id": 999}).status_code == 404
    assert client.patch("/history/999", json={"listened_seconds": 10}).status_code == 404
    assert client.patch(f"/history/{play_id}", json={"listened_seconds": -1}).status_code == 422


def test_backend_shutdown_requires_token(monkeypatch):
    monkeypatch.setenv("LOCAL_MUSIC_SHUTDOWN_TOKEN", "test-token")
    client = TestClient(library_app.app)

    response = client.post(
        "/shutdown",
        headers={"x-local-music-shutdown-token": "wrong-token"},
    )

    assert response.status_code == 403
