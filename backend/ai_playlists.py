import hashlib
import os
from functools import lru_cache

import numpy as np


DEFAULT_MODEL = "sentence-transformers/all-MiniLM-L6-v2"
MODEL_NAME = os.environ.get("LOCAL_MUSIC_EMBEDDING_MODEL", DEFAULT_MODEL)


class EmbeddingUnavailableError(RuntimeError):
    pass


@lru_cache(maxsize=2)
def _load_model(model_name: str):
    try:
        from sentence_transformers import SentenceTransformer
    except ImportError as error:
        raise EmbeddingUnavailableError(
            "AI playlists need sentence-transformers. Install backend/requirements-ai.txt "
            "and retry; the embedding model downloads on first use."
        ) from error
    return SentenceTransformer(model_name)


def embed_texts(texts: list[str], model_name: str = MODEL_NAME) -> np.ndarray:
    model = _load_model(model_name)
    vectors = model.encode(
        texts,
        convert_to_numpy=True,
        normalize_embeddings=True,
        show_progress_bar=False,
    )
    return normalize_vectors(vectors)


def normalize_vectors(vectors: object) -> np.ndarray:
    matrix = np.asarray(vectors, dtype=np.float32)
    if matrix.ndim != 2 or matrix.shape[0] == 0 or matrix.shape[1] == 0:
        raise ValueError("The embedding model returned an invalid vector shape.")
    if not np.isfinite(matrix).all():
        raise ValueError("The embedding model returned non-finite vector values.")
    norms = np.linalg.norm(matrix, axis=1, keepdims=True)
    if np.any(norms == 0):
        raise ValueError("The embedding model returned an empty vector.")
    return matrix / norms


def song_embedding_text(song: dict) -> str:
    fields = (
        ("Title", song.get("title")),
        ("Artist", song.get("artist")),
        ("Album", song.get("album")),
        ("Genre", song.get("genre")),
    )
    return "\n".join(
        f"{label}: {value}"
        for label, value in fields
        if value and value != "Unknown"
    )


def ensure_song_embeddings(database, songs: list[dict], model_name: str = MODEL_NAME) -> None:
    texts = {song["id"]: song_embedding_text(song) for song in songs}
    hashes = {
        song_id: hashlib.sha256(text.encode("utf-8")).hexdigest()
        for song_id, text in texts.items()
    }
    cached = database.get_song_embeddings(model_name)
    missing = [
        song for song in songs
        if song["id"] not in cached
        or cached[song["id"]]["content_hash"] != hashes[song["id"]]
    ]
    if not missing:
        return

    vectors = normalize_vectors(
        embed_texts([texts[song["id"]] for song in missing], model_name)
    )
    if vectors.shape[0] != len(missing):
        raise ValueError("The embedding model returned an unexpected number of vectors.")
    database.save_song_embeddings(
        model_name,
        [
            {
                "song_id": song["id"],
                "content_hash": hashes[song["id"]],
                "dimensions": int(vectors.shape[1]),
                "vector": vectors[index].tobytes(),
            }
            for index, song in enumerate(missing)
        ],
    )


def average_taste_vector(vectors: list[bytes]) -> np.ndarray:
    if not vectors:
        raise ValueError("At least one song embedding is required.")
    matrix = np.stack([np.frombuffer(vector, dtype=np.float32) for vector in vectors])
    return normalize_vectors(np.mean(matrix, axis=0, keepdims=True))[0]
