import importlib.util

import numpy as np
import pytest
from fastapi.testclient import TestClient

import ai_playlists
import app as library_app
from ai_playlists import EmbeddingUnavailableError
from database import LibraryDatabase


def add_song(database, root, filename, title, genre):
    song_path = root / filename
    song_path.write_bytes(b"test audio data")
    database.upsert_songs([{
        "path": str(song_path),
        "title": title,
        "artist": "Test Artist",
        "album": "Test Album",
        "genre": genre,
        "duration_seconds": 180.0,
        "modified_at": 123.0,
        "file_size": 5000,
    }])


def test_ai_playlist_matches_only_cached_local_library(tmp_path, monkeypatch):
    database = LibraryDatabase(tmp_path / "library.sqlite3")
    add_song(database, tmp_path, "jazz.mp3", "After Hours", "Jazz")
    add_song(database, tmp_path, "rock.mp3", "Fast Lane", "Rock")
    monkeypatch.setattr(library_app, "database", database)

    encoded_calls = []

    def fake_embed_texts(texts, model_name):
        encoded_calls.append(texts)
        return np.array([
            [1.0, 0.0] if "jazz" in text.lower() else [0.0, 1.0]
            for text in texts
        ], dtype=np.float32)

    def disable_sqlite_vec(*args, **kwargs):
        raise ImportError("sqlite-vec disabled for fallback test")

    monkeypatch.setattr(library_app, "embed_texts", fake_embed_texts)
    monkeypatch.setattr(ai_playlists, "embed_texts", fake_embed_texts)
    monkeypatch.setattr(
        LibraryDatabase,
        "_search_with_sqlite_vec",
        staticmethod(disable_sqlite_vec),
    )
    client = TestClient(library_app.app)

    result = client.post(
        "/playlists/ai",
        json={"prompt": "late night jazz", "limit": 10},
    )
    assert result.status_code == 200
    data = result.json()
    assert data["vector_search"] == "numpy"
    assert len(data["songs"]) == 2
    assert data["songs"][0]["title"] == "After Hours"
    assert data["songs"][0]["similarity"] == 1
    assert {song["id"] for song in data["songs"]} == {
        song["id"] for song in database.list_songs()
    }

    repeated = client.post(
        "/playlists/ai",
        json={"prompt": "late night jazz", "limit": 10},
    )
    assert repeated.status_code == 200
    assert len(encoded_calls) == 3


def test_ai_playlist_reports_missing_model_dependency(tmp_path, monkeypatch):
    database = LibraryDatabase(tmp_path / "library.sqlite3")
    add_song(database, tmp_path, "song.mp3", "Song", "Pop")
    monkeypatch.setattr(library_app, "database", database)

    def unavailable(*args, **kwargs):
        raise EmbeddingUnavailableError("Install the AI dependencies.")

    monkeypatch.setattr(library_app, "embed_texts", unavailable)
    monkeypatch.setattr(ai_playlists, "embed_texts", unavailable)
    response = TestClient(library_app.app).post(
        "/playlists/ai",
        json={"prompt": "upbeat pop"},
    )

    assert response.status_code == 503
    assert response.json()["detail"] == "Install the AI dependencies."


def test_ai_playlist_rejects_short_prompt(tmp_path, monkeypatch):
    database = LibraryDatabase(tmp_path / "library.sqlite3")
    monkeypatch.setattr(library_app, "database", database)

    response = TestClient(library_app.app).post(
        "/playlists/ai",
        json={"prompt": "ok"},
    )
    assert response.status_code == 422


def test_sqlite_vec_ranks_cached_song_vectors(tmp_path):
    if importlib.util.find_spec("sqlite_vec") is None:
        pytest.skip("sqlite-vec is an optional dependency")

    database = LibraryDatabase(tmp_path / "library.sqlite3")
    add_song(database, tmp_path, "jazz.mp3", "After Hours", "Jazz")
    add_song(database, tmp_path, "rock.mp3", "Fast Lane", "Rock")
    songs = database.list_songs()
    vectors = {
        songs[0]["id"]: np.array([1.0, 0.0], dtype=np.float32),
        songs[1]["id"]: np.array([0.0, 1.0], dtype=np.float32),
    }
    database.save_song_embeddings(
        "test-model",
        [
            {
                "song_id": song_id,
                "content_hash": str(song_id),
                "dimensions": 2,
                "vector": vector.tobytes(),
            }
            for song_id, vector in vectors.items()
        ],
    )

    results, method = database.search_song_embeddings(
        "test-model",
        np.array([1.0, 0.0], dtype=np.float32),
        2,
    )
    assert method == "sqlite-vec"
    assert results[0]["song_id"] == songs[0]["id"]
    assert results[0]["similarity"] == pytest.approx(1.0)
