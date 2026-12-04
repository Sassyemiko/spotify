from pathlib import Path
from datetime import datetime

from database import LibraryDatabase


def test_song_upsert_and_listing(tmp_path: Path):
    database = LibraryDatabase(tmp_path / "library.sqlite3")
    song = {
        "path": str(tmp_path / "track.mp3"),
        "title": "Track",
        "artist": "Artist",
        "album": "Album",
        "genre": "Rock",
        "duration_seconds": 180.25,
        "modified_at": 123.0,
        "file_size": 5000,
    }

    assert database.upsert_songs([song]) == 1
    assert database.list_songs()[0]["title"] == "Track"

    song["title"] = "Updated Track"
    assert database.upsert_songs([song]) == 1
    listed = database.list_songs()
    assert len(listed) == 1
    assert listed[0]["title"] == "Updated Track"
    assert database.get_song(listed[0]["id"])["title"] == "Updated Track"
    assert database.get_lyrics(listed[0]["id"]) is None
    database.cache_lyrics(listed[0]["id"], "[00:01.00]Hello", "Hello", "local-lrc")
    cached = database.get_lyrics(listed[0]["id"])
    assert cached["synced_lyrics"] == "[00:01.00]Hello"
    assert cached["source"] == "local-lrc"


def test_year_wrapped_aggregates_history_by_year(tmp_path: Path):
    database = LibraryDatabase(tmp_path / "library.sqlite3")
    database.upsert_songs([
        {
            "path": str(tmp_path / "track.mp3"),
            "title": "Track",
            "artist": "Artist",
            "album": "Album",
            "genre": "Rock",
            "duration_seconds": 180.0,
            "modified_at": 123.0,
            "file_size": 5000,
        },
        {
            "path": str(tmp_path / "other.mp3"),
            "title": "Other",
            "artist": "Other Artist",
            "album": "Other Album",
            "genre": "Jazz",
            "duration_seconds": 200.0,
            "modified_at": 124.0,
            "file_size": 6000,
        },
    ])
    track_id = database.list_songs()[1]["id"]
    database.record_play(track_id, "2025-03-01 10:00:00")
    play_id = database.record_play(track_id, "2025-04-01 10:00:00")
    database.update_play_duration(play_id, 120)
    database.record_play(track_id, "2024-12-31 23:59:59")

    wrapped = database.get_wrapped(2025)
    assert wrapped["total_plays"] == 2
    assert wrapped["total_minutes"] == 2.0
    assert wrapped["top_songs"][0]["plays"] == 2
    assert wrapped["top_artists"][0]["artist"] == "Other Artist"
    assert wrapped["top_genres"][0]["genre"] == "Jazz"
    assert database.get_wrapped(2023)["total_plays"] == 0


def test_play_duration_only_increases(tmp_path: Path):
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
    year = datetime.now().year
    play_id = database.record_play(song_id, f"{year}-01-01 10:00:00")

    assert database.update_play_duration(play_id, 60)
    assert database.update_play_duration(play_id, 20)
    assert database.get_wrapped(year)["total_minutes"] == 1.0
