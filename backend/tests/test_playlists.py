from fastapi.testclient import TestClient

import app as library_app
from database import LibraryDatabase


def test_playlist_api_persists_ordered_library_song_ids(tmp_path, monkeypatch):
    database_path = tmp_path / "library.sqlite3"
    database = LibraryDatabase(database_path)
    database.upsert_songs([
        {
            "path": str(tmp_path / "first" / "same-title.wav"),
            "title": "Same title",
            "artist": "First artist",
            "album": "First album",
            "genre": "Jazz",
            "duration_seconds": 120,
            "modified_at": 1,
            "file_size": 100,
        },
        {
            "path": str(tmp_path / "second" / "same-title.wav"),
            "title": "Same title",
            "artist": "Second artist",
            "album": "Second album",
            "genre": "Rock",
            "duration_seconds": 180,
            "modified_at": 2,
            "file_size": 200,
        },
    ])
    song_ids = {
        song["artist"]: song["id"]
        for song in database.list_songs()
    }
    monkeypatch.setattr(library_app, "database", database)
    client = TestClient(library_app.app)

    created = client.post(
        "/playlists",
        json={"name": "Road songs", "description": "A real library playlist"},
    )
    assert created.status_code == 200
    playlist_id = created.json()["playlist"]["id"]

    assert client.post(
        f"/playlists/{playlist_id}/songs",
        json={"song_id": song_ids["Second artist"]},
    ).status_code == 200
    assert client.post(
        f"/playlists/{playlist_id}/songs",
        json={"song_id": song_ids["First artist"]},
    ).status_code == 200
    assert client.post(
        f"/playlists/{playlist_id}/songs",
        json={"song_id": song_ids["Second artist"]},
    ).status_code == 200

    playlists = client.get("/playlists").json()["playlists"]
    assert [song["id"] for song in playlists[0]["songs"]] == [
        song_ids["Second artist"],
        song_ids["First artist"],
    ]
    assert [song["artist"] for song in playlists[0]["songs"]] == [
        "Second artist",
        "First artist",
    ]

    reopened = LibraryDatabase(database_path)
    assert reopened.get_playlist(playlist_id)["name"] == "Road songs"
    assert len(reopened.get_playlist(playlist_id)["songs"]) == 2

    updated = client.patch(
        f"/playlists/{playlist_id}",
        json={"name": "Road favorites", "description": "Updated"},
    )
    assert updated.status_code == 200
    assert updated.json()["playlist"]["description"] == "Updated"

    assert client.delete(
        f"/playlists/{playlist_id}/songs/{song_ids['Second artist']}"
    ).status_code == 200
    assert [song["id"] for song in client.get("/playlists").json()["playlists"][0]["songs"]] == [
        song_ids["First artist"],
    ]


def test_created_playlists_survive_library_rescan(tmp_path, monkeypatch):
    music_folder = tmp_path / "music"
    music_folder.mkdir()
    audio_path = music_folder / "keep-me.wav"
    audio_path.write_bytes(b"RIFF")
    database = LibraryDatabase(tmp_path / "library.sqlite3")
    database.upsert_songs([
        {
            "path": str(audio_path),
            "title": "Keep me",
            "artist": "Local",
            "album": "Album",
            "genre": "Pop",
            "duration_seconds": 12,
            "modified_at": 1,
            "file_size": 4,
        },
    ])
    playlist_id = database.create_playlist("Road trip")
    song_id = database.list_songs()[0]["id"]
    database.add_song_to_playlist(playlist_id, song_id)
    monkeypatch.setattr(library_app, "database", database)
    monkeypatch.setattr(library_app, "scan_folder", lambda _folder: [])
    client = TestClient(library_app.app)

    scanned = client.post("/library/scan", json={"folder": str(music_folder)})
    assert scanned.status_code == 200

    playlists = client.get("/playlists").json()["playlists"]
    assert playlists[0]["name"] == "Road trip"
    assert playlists[0]["id"] == playlist_id
    assert [song["id"] for song in playlists[0]["songs"]] == [song_id]


def test_empty_created_playlist_survives_scan_and_database_reopen(tmp_path, monkeypatch):
    database_path = tmp_path / "library.sqlite3"
    database = LibraryDatabase(database_path)
    music_folder = tmp_path / "music"
    music_folder.mkdir()
    monkeypatch.setattr(library_app, "database", database)
    monkeypatch.setattr(library_app, "scan_folder", lambda _folder: [])
    client = TestClient(library_app.app)

    created = client.post("/playlists", json={"name": "Keep this playlist"})
    assert created.status_code == 200
    playlist_id = created.json()["playlist"]["id"]

    scanned = client.post("/library/scan", json={"folder": str(music_folder)})
    assert scanned.status_code == 200

    reopened = LibraryDatabase(database_path)
    monkeypatch.setattr(library_app, "database", reopened)
    playlists = client.get("/playlists").json()["playlists"]
    assert playlists == [{
        "id": playlist_id,
        "name": "Keep this playlist",
        "description": "",
        "songs": [],
    }]
