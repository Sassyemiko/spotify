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
