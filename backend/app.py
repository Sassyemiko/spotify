import logging
import os
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
import httpx

from ai_playlists import (
    MODEL_NAME,
    EmbeddingUnavailableError,
    average_taste_vector,
    ensure_song_embeddings,
    embed_texts,
    normalize_vectors,
)
from database import LibraryDatabase
from scanner import scan_folder


logger = logging.getLogger(__name__)
DATA_DIR = Path(os.environ.get("LOCAL_MUSIC_DATA", Path.home() / ".local-music"))
database = LibraryDatabase(DATA_DIR / "library.sqlite3")

app = FastAPI(title="Local Music Library")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "file://"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


class ScanRequest(BaseModel):
    folder: str


class PlayRequest(BaseModel):
    song_id: int


class PlayDurationRequest(BaseModel):
    listened_seconds: float = Field(ge=0)


class AIPlaylistRequest(BaseModel):
    prompt: str = Field(min_length=3, max_length=500)
    limit: int = Field(default=20, ge=1, le=50)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/songs")
def songs():
    return {"songs": database.list_songs()}


@app.post("/history/play")
def record_play(request: PlayRequest):
    if not database.get_song(request.song_id):
        raise HTTPException(status_code=404, detail="Song not found")
    return {"play_id": database.record_play(request.song_id)}


@app.patch("/history/{play_id}")
def update_play_duration(play_id: int, request: PlayDurationRequest):
    if not database.update_play_duration(play_id, request.listened_seconds):
        raise HTTPException(status_code=404, detail="Play record not found")
    return {"status": "ok"}


@app.get("/wrapped/{year}")
def wrapped(year: int):
    if year < 1900 or year > 9999:
        raise HTTPException(status_code=400, detail="Year must be between 1900 and 9999")
    return database.get_wrapped(year)


@app.post("/playlists/ai")
def ai_playlist(request: AIPlaylistRequest):
    songs = database.list_songs()
    if not songs:
        return {
            "prompt": request.prompt,
            "model": MODEL_NAME,
            "vector_search": "none",
            "songs": [],
        }

    try:
        ensure_song_embeddings(database, songs, MODEL_NAME)
        query_vector = normalize_vectors(embed_texts([request.prompt], MODEL_NAME))[0]
        results, search_method = database.search_song_embeddings(
            MODEL_NAME,
            query_vector,
            min(request.limit, len(songs)),
        )
    except EmbeddingUnavailableError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except Exception as error:
        logger.exception("AI playlist generation failed")
        raise HTTPException(
            status_code=500,
            detail=f"AI playlist generation failed: {error}",
        ) from error

    return {
        "prompt": request.prompt,
        "model": MODEL_NAME,
        "vector_search": search_method,
        "songs": [
            {**song, "id": song["song_id"]}
            for song in results
        ],
    }


@app.post("/blend/profile")
def blend_profile():
    songs = database.list_songs()
    if not songs:
        raise HTTPException(status_code=400, detail="Scan music into your library first.")

    try:
        ensure_song_embeddings(database, songs, MODEL_NAME)
        embeddings = database.get_song_embeddings(MODEL_NAME)
        vectors = [
            embeddings[song["id"]]["vector"]
            for song in songs
            if song["id"] in embeddings
        ]
        if len(vectors) != len(songs):
            raise ValueError("Could not build embeddings for every song in the library.")
        taste_vector = average_taste_vector(vectors)
    except EmbeddingUnavailableError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except Exception as error:
        logger.exception("Could not build a taste profile")
        raise HTTPException(
            status_code=500,
            detail=f"Could not build a taste profile: {error}",
        ) from error

    return {
        "format": "local-music-taste-profile",
        "format_version": 1,
        "model": MODEL_NAME,
        "dimensions": int(taste_vector.shape[0]),
        "song_count": len(songs),
        "vector": taste_vector.tolist(),
    }


@app.get("/audio/{song_id}")
def audio(song_id: int):
    song = database.get_song(song_id)
    if not song:
        raise HTTPException(status_code=404, detail="Song not found")

    path = Path(song["path"])
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Audio file is missing")
    return FileResponse(path)


def find_adjacent_lrc(song_path: Path) -> str | None:
    for candidate in (
        song_path.with_suffix(".lrc"),
        song_path.with_name(f"{song_path.stem}.lrc"),
    ):
        if candidate.is_file():
            try:
                return candidate.read_text(encoding="utf-8")
            except UnicodeDecodeError:
                return candidate.read_text(encoding="utf-8-sig")
    return None


async def fetch_lrclib(song: dict) -> dict | None:
    params = {
        "track_name": song["title"],
        "artist_name": song["artist"],
        "album_name": song["album"],
        "duration": str(round(song["duration_seconds"] or 0)),
    }
    async with httpx.AsyncClient(timeout=8.0) as client:
        response = await client.get("https://lrclib.net/api/get", params=params)
        if response.status_code != 200:
            return None
        data = response.json()
        return {
            "syncedLyrics": data.get("syncedLyrics"),
            "plainLyrics": data.get("plainLyrics"),
        }


@app.get("/lyrics/{song_id}")
async def lyrics(song_id: int):
    song = database.get_song(song_id)
    if not song:
        raise HTTPException(status_code=404, detail="Song not found")

    cached = database.get_lyrics(song_id)
    if cached:
        return cached

    adjacent = find_adjacent_lrc(Path(song["path"]))
    if adjacent:
        database.cache_lyrics(song_id, adjacent, None, "local-lrc")
        return database.get_lyrics(song_id)

    try:
        remote = await fetch_lrclib(song)
    except httpx.HTTPError:
        remote = None

    if remote:
        database.cache_lyrics(
            song_id,
            remote["syncedLyrics"],
            remote["plainLyrics"],
            "lrclib",
        )
        return database.get_lyrics(song_id)

    database.cache_lyrics(song_id, None, None, "none")
    return database.get_lyrics(song_id)


@app.post("/library/scan")
def scan(request: ScanRequest):
    try:
        found = scan_folder(request.folder)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error

    saved = database.upsert_songs(found)
    return {"found": len(found), "saved": saved, "songs": database.list_songs()}


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000, log_level="info")
