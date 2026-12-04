from pathlib import Path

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
