import asyncio
import wave
from pathlib import Path

from fastapi.testclient import TestClient

import app as library_app
from database import LibraryDatabase
from scanner import scan_folder
from app import find_adjacent_lrc, lrclib_lookup_metadata, select_lrclib_result


def test_scan_rejects_missing_folder(tmp_path: Path):
    missing = tmp_path / "missing"
    try:
        scan_folder(str(missing))
    except ValueError as error:
        assert "does not exist" in str(error)
    else:
        raise AssertionError("Expected missing folder to be rejected")


def test_scan_ignores_non_audio_files(tmp_path: Path):
    (tmp_path / "notes.txt").write_text("not music", encoding="utf-8")
    assert scan_folder(str(tmp_path)) == []


def test_library_scan_api_saves_supported_audio(tmp_path: Path, monkeypatch):
    music_folder = tmp_path / "music"
    music_folder.mkdir()
    audio_path = music_folder / "sample.wav"
    with wave.open(str(audio_path), "wb") as audio_file:
        audio_file.setnchannels(1)
        audio_file.setsampwidth(2)
        audio_file.setframerate(8000)
        audio_file.writeframes(bytes(16000))

    database = LibraryDatabase(tmp_path / "library.sqlite3")
    monkeypatch.setattr(library_app, "database", database)
    response = TestClient(library_app.app).post(
        "/library/scan",
        json={"folder": str(music_folder)},
    )

    assert response.status_code == 200
    result = response.json()
    assert result["found"] == 1
    assert result["saved"] == 1
    assert result["duplicates_removed"] == 0
    assert result["songs"][0]["title"] == "sample"
    assert result["songs"][0]["path"] == str(audio_path.resolve())
    audio_response = TestClient(library_app.app).get(
        f"/audio/{result['songs'][0]['id']}",
        headers={"Origin": "null"},
    )
    assert audio_response.status_code == 200
    assert audio_response.content == audio_path.read_bytes()
    assert audio_response.headers["access-control-allow-origin"] == "null"


def test_scan_removes_existing_duplicate_library_entries(tmp_path: Path, monkeypatch):
    database = LibraryDatabase(tmp_path / "library.sqlite3")
    available_copy = tmp_path / "two.mp3"
    available_copy.write_bytes(b"available audio")
    database.upsert_songs([
        {
            "path": str(tmp_path / "one.mp3"),
            "title": "Same song",
            "artist": "Same artist",
            "album": "Album one",
            "genre": "Pop",
            "duration_seconds": 200,
            "modified_at": 1,
            "file_size": 100,
        },
        {
            "path": str(available_copy),
            "title": "same SONG",
            "artist": "same artist",
            "album": "Album two",
            "genre": "Pop",
            "duration_seconds": 200,
            "modified_at": 2,
            "file_size": 110,
        },
    ])
    monkeypatch.setattr(library_app, "database", database)
    monkeypatch.setattr(library_app, "scan_folder", lambda _folder: [])

    response = TestClient(library_app.app).post(
        "/library/scan",
        json={"folder": str(tmp_path)},
    )

    assert response.status_code == 200
    assert response.json()["duplicates_removed"] == 1
    assert len(response.json()["songs"]) == 1
    assert response.json()["songs"][0]["path"] == str(available_copy)


def test_songs_api_excludes_missing_files_and_reports_count(tmp_path: Path, monkeypatch):
    available_file = tmp_path / "available.wav"
    available_file.write_bytes(b"local audio")
    database = LibraryDatabase(tmp_path / "library.sqlite3")
    database.upsert_songs([
        {
            "path": str(available_file),
            "title": "Available song",
            "artist": "Artist",
            "album": "Album",
            "genre": "Pop",
            "duration_seconds": 100,
            "modified_at": 1,
            "file_size": 11,
        },
        {
            "path": str(tmp_path / "missing.wav"),
            "title": "Missing song",
            "artist": "Artist",
            "album": "Album",
            "genre": "Pop",
            "duration_seconds": 100,
            "modified_at": 2,
            "file_size": 12,
        },
    ])
    monkeypatch.setattr(library_app, "database", database)

    response = TestClient(library_app.app).get("/songs")

    assert response.status_code == 200
    assert [song["title"] for song in response.json()["songs"]] == ["Available song"]
    assert response.json()["unavailable_count"] == 1


def test_adjacent_lrc_takes_precedence(tmp_path: Path):
    song = tmp_path / "track.mp3"
    song.write_bytes(b"")
    lrc = tmp_path / "track.lrc"
    lrc.write_text("[00:01.00]Local lyrics", encoding="utf-8")

    assert find_adjacent_lrc(song) == "[00:01.00]Local lyrics"


def test_lrclib_lookup_cleans_lyric_video_metadata():
    title, artist = lrclib_lookup_metadata({
        "title": "'Taking Everything' Lyric Video by Busta Rhymes  THE BAD GUYS 2",
        "artist": "Unknown Artist",
        "album": "THE BAD GUYS 2",
    })

    assert title == "Taking Everything"
    assert artist == "Busta Rhymes"


def test_lrclib_search_matches_artist_and_clean_title():
    result = select_lrclib_result(
        [
            {
                "trackName": "Taking Everything (from The Bad Guys 2)",
                "artistName": "Busta Rhymes",
                "duration": 202,
                "syncedLyrics": "[00:00.60]Yeah, yeah",
                "plainLyrics": "Yeah, yeah",
            },
            {
                "trackName": "Taking Everything",
                "artistName": "Different Artist",
                "duration": 202,
                "syncedLyrics": "[00:00.60]Wrong song",
            },
        ],
        "Taking Everything",
        "Busta Rhymes",
        0,
    )

    assert result is not None
    assert result["artistName"] == "Busta Rhymes"


def test_fetch_lrclib_falls_back_to_search_for_cleaned_title(monkeypatch):
    calls = []

    class FakeResponse:
        def __init__(self, status_code, payload):
            self.status_code = status_code
            self.payload = payload

        def json(self):
            return self.payload

    class FakeAsyncClient:
        def __init__(self, timeout):
            assert timeout == 8.0

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def get(self, url, params):
            calls.append((url, params))
            if url.endswith("/get"):
                return FakeResponse(404, {})
            return FakeResponse(200, [{
                "trackName": "Taking Everything (from The Bad Guys 2)",
                "artistName": "Busta Rhymes",
                "duration": 202,
                "syncedLyrics": "[00:00.60]Yeah, yeah",
                "plainLyrics": None,
            }])

    monkeypatch.setattr(library_app.httpx, "AsyncClient", FakeAsyncClient)
    result = asyncio.run(library_app.fetch_lrclib({
        "title": "'Taking Everything' Lyric Video by Busta Rhymes  THE BAD GUYS 2",
        "artist": "Unknown Artist",
        "album": "THE BAD GUYS 2",
        "duration_seconds": 0,
    }))

    assert result == {
        "syncedLyrics": "[00:00.60]Yeah, yeah",
        "plainLyrics": None,
    }
    assert calls[-1][1] == {"q": "Taking Everything Busta Rhymes"}


def test_lyrics_endpoint_retries_cached_no_lyrics_result(tmp_path: Path, monkeypatch):
    database = LibraryDatabase(tmp_path / "library.sqlite3")
    database.upsert_songs([{
        "path": str(tmp_path / "track.mp3"),
        "title": "Taking Everything",
        "artist": "Busta Rhymes",
        "album": "The Bad Guys 2",
        "genre": "Hip-Hop",
        "duration_seconds": 0,
        "modified_at": 1,
        "file_size": 1,
    }])
    song_id = database.list_songs()[0]["id"]
    database.cache_lyrics(song_id, None, None, "none")
    monkeypatch.setattr(library_app, "database", database)

    async def fetch_lyrics(_song):
        return {"syncedLyrics": "[00:00.60]Yeah, yeah", "plainLyrics": None}

    monkeypatch.setattr(library_app, "fetch_lrclib", fetch_lyrics)
    response = TestClient(library_app.app).get(f"/lyrics/{song_id}")

    assert response.status_code == 200
    assert response.json()["source"] == "lrclib"
    assert response.json()["synced_lyrics"] == "[00:00.60]Yeah, yeah"
