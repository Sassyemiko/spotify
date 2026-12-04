import numpy as np
import pytest
from fastapi.testclient import TestClient

import ai_playlists
import app as library_app
from ai_playlists import average_taste_vector
from database import LibraryDatabase


def test_blend_profile_averages_local_library_embeddings(tmp_path, monkeypatch):
    database = LibraryDatabase(tmp_path / "library.sqlite3")
    (tmp_path / "jazz.mp3").write_bytes(b"jazz audio")
    (tmp_path / "rock.mp3").write_bytes(b"rock audio")
    database.upsert_songs([
        {
            "path": str(tmp_path / "jazz.mp3"),
            "title": "After Hours",
            "artist": "Artist",
            "album": "Album",
            "genre": "Jazz",
            "duration_seconds": 180.0,
            "modified_at": 123.0,
            "file_size": 5000,
        },
        {
            "path": str(tmp_path / "rock.mp3"),
            "title": "Fast Lane",
            "artist": "Artist",
            "album": "Album",
            "genre": "Rock",
            "duration_seconds": 180.0,
            "modified_at": 123.0,
            "file_size": 5000,
        },
    ])
    monkeypatch.setattr(library_app, "database", database)
    encoded_calls = []

    def fake_embed_texts(texts, model_name):
        encoded_calls.append(texts)
        return np.array([
            [1.0, 0.0] if "Jazz" in text else [0.0, 1.0]
            for text in texts
        ], dtype=np.float32)

    monkeypatch.setattr(ai_playlists, "embed_texts", fake_embed_texts)
    client = TestClient(library_app.app)

    response = client.post("/blend/profile")
    assert response.status_code == 200
    profile = response.json()
    assert profile["format"] == "local-music-taste-profile"
    assert profile["format_version"] == 1
    assert profile["song_count"] == 2
    assert profile["dimensions"] == 2
    assert profile["vector"] == pytest.approx([2**-0.5, 2**-0.5])
    assert "path" not in profile
    assert len(encoded_calls) == 1

    assert client.post("/blend/profile").json()["vector"] == pytest.approx(profile["vector"])
    assert len(encoded_calls) == 1


def test_blend_profile_requires_a_scanned_library(tmp_path, monkeypatch):
    monkeypatch.setattr(
        library_app,
        "database",
        LibraryDatabase(tmp_path / "library.sqlite3"),
    )
    response = TestClient(library_app.app).post("/blend/profile")
    assert response.status_code == 400


def test_average_taste_vector_rejects_empty_input():
    with pytest.raises(ValueError, match="At least one"):
        average_taste_vector([])
