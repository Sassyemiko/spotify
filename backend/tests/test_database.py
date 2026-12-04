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
