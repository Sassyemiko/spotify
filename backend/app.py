import asyncio
import hmac
import logging
import os
import re
import sqlite3
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException, Request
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
BACKEND_PORT = int(os.environ.get("LOCAL_MUSIC_PORT", "8000"))
database = LibraryDatabase(DATA_DIR / "library.sqlite3")

app = FastAPI(title="Local Music Library")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "file://"],
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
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

class PlaylistRequest(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    description: str = Field(default="", max_length=300)

class PlaylistSongRequest(BaseModel):
    song_id: int = Field(gt=0)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/shutdown")
async def shutdown(request: Request):
    expected_token = os.environ.get("LOCAL_MUSIC_SHUTDOWN_TOKEN")
    supplied_token = request.headers.get("x-local-music-shutdown-token", "")
    if not expected_token or not hmac.compare_digest(supplied_token, expected_token):
        raise HTTPException(status_code=403, detail="Invalid shutdown token")

    server = getattr(request.app.state, "uvicorn_server", None)
    if server is None:
        raise HTTPException(status_code=503, detail="Server is not running")

    asyncio.get_running_loop().call_later(0.2, setattr, server, "should_exit", True)
    return {"status": "stopping"}


@app.get("/songs")
def songs():
    all_songs = database.list_songs()
    available_songs = [song for song in all_songs if Path(song["path"]).is_file()]
    return {
        "songs": available_songs,
        "unavailable_count": len(all_songs) - len(available_songs),
    }

@app.get("/playlists")
def playlists():
    return {"playlists": database.list_playlists()}

@app.post("/playlists")
def create_playlist(request: PlaylistRequest):
    name = request.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Playlist name cannot be empty")
    try:
        playlist_id = database.create_playlist(name, request.description)
    except sqlite3.IntegrityError as error:
        raise HTTPException(status_code=409, detail="A playlist with that name already exists") from error
    return {"playlist": database.get_playlist(playlist_id)}

@app.patch("/playlists/{playlist_id}")
def update_playlist(playlist_id: int, request: PlaylistRequest):
    name = request.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Playlist name cannot be empty")
    try:
        updated = database.update_playlist(playlist_id, name, request.description)
    except sqlite3.IntegrityError as error:
        raise HTTPException(status_code=409, detail="A playlist with that name already exists") from error
    if not updated:
        raise HTTPException(status_code=404, detail="Playlist not found")
    return {"playlist": database.get_playlist(playlist_id)}

@app.delete("/playlists/{playlist_id}")
def delete_playlist(playlist_id: int):
    if not database.delete_playlist(playlist_id):
        raise HTTPException(status_code=404, detail="Playlist not found")
    return {"status": "ok"}

@app.post("/playlists/{playlist_id}/songs")
def add_playlist_song(playlist_id: int, request: PlaylistSongRequest):
    try:
        database.add_song_to_playlist(playlist_id, request.song_id)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    return {"playlist": database.get_playlist(playlist_id)}

@app.delete("/playlists/{playlist_id}/songs/{song_id}")
def remove_playlist_song(playlist_id: int, song_id: int):
    try:
        removed = database.remove_song_from_playlist(playlist_id, song_id)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    if not removed:
        raise HTTPException(status_code=404, detail="Song is not in this playlist")
    return {"playlist": database.get_playlist(playlist_id)}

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
    songs = database.list_available_songs()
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
    songs = database.list_available_songs()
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
def audio(song_id: int, request: Request):
    song = database.get_song(song_id)
    if not song:
        raise HTTPException(status_code=404, detail="Song not found")

    path = Path(song["path"])
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Audio file is missing")
    response = FileResponse(path)
    if request.headers.get("origin") == "null":
        response.headers["Access-Control-Allow-Origin"] = "null"
        response.headers["Vary"] = "Origin"
    return response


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
    title, artist = lrclib_lookup_metadata(song)
    if not title or not artist:
        return None

    params = {"track_name": title, "artist_name": artist}
    album = str(song.get("album") or "").strip()
    if album and album.casefold() != "unknown album":
        params["album_name"] = album
    duration = song.get("duration_seconds") or 0
    if duration > 0:
        params["duration"] = str(round(duration))

    async with httpx.AsyncClient(timeout=8.0) as client:
        response = await client.get("https://lrclib.net/api/get", params=params)
        if response.status_code == 200:
            data = response.json()
            lyrics = {
                "syncedLyrics": data.get("syncedLyrics"),
                "plainLyrics": data.get("plainLyrics"),
            }
            if lyrics["syncedLyrics"] or lyrics["plainLyrics"]:
                return lyrics

        response = await client.get(
            "https://lrclib.net/api/search",
            params={"q": f"{title} {artist}"},
        )
        if response.status_code != 200:
            return None
        data = response.json()
        match = select_lrclib_result(data, title, artist, duration)
        if not match:
            return None
        return {
            "syncedLyrics": match.get("syncedLyrics"),
            "plainLyrics": match.get("plainLyrics"),
        }


def lrclib_lookup_metadata(song: dict) -> tuple[str, str]:
    title = str(song.get("title") or "").strip()
    artist = str(song.get("artist") or "").strip()
    album = str(song.get("album") or "").strip()
    video_title = re.match(
        r"""^\s*['"“](.+?)['"”]\s+Lyric Video by\s+(.+?)\s*$""",
        title,
        re.IGNORECASE,
    )
    if video_title:
        title = video_title.group(1).strip()
        artist = video_title.group(2).strip()
        if album and artist.casefold().endswith(album.casefold()):
            artist = artist[:-len(album)].rstrip(" -–—|")
    return title, artist


def select_lrclib_result(
    results: object,
    title: str,
    artist: str,
    duration: float,
) -> dict | None:
    if not isinstance(results, list):
        return None

    normalized_title = normalize_lrclib_text(title)
    normalized_artist = normalize_lrclib_text(artist)
    for result in results:
        if not isinstance(result, dict):
            continue
        result_title = normalize_lrclib_text(str(result.get("trackName") or ""))
        result_artist = normalize_lrclib_text(str(result.get("artistName") or ""))
        if result_artist != normalized_artist:
            continue
        if result_title != normalized_title and not result_title.startswith(normalized_title + " from "):
            continue
        result_duration = result.get("duration")
        if duration > 0 and isinstance(result_duration, (int, float)):
            if abs(result_duration - duration) > max(10, duration * 0.05):
                continue
        if result.get("syncedLyrics") or result.get("plainLyrics"):
            return result
    return None


def normalize_lrclib_text(value: str) -> str:
    return " ".join(re.sub(r"[^a-z0-9]+", " ", value.casefold()).split())


@app.get("/lyrics/{song_id}")
async def lyrics(song_id: int):
    song = database.get_song(song_id)
    if not song:
        raise HTTPException(status_code=404, detail="Song not found")

    cached = database.get_lyrics(song_id)
    if cached and cached["source"] != "none":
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
    duplicates_removed = database.remove_duplicate_songs()
    all_songs = database.list_songs()
    available_songs = [song for song in all_songs if Path(song["path"]).is_file()]
    return {
        "found": len(found),
        "saved": saved,
        "duplicates_removed": duplicates_removed,
        "unavailable_count": len(all_songs) - len(available_songs),
        "songs": available_songs,
    }


if __name__ == "__main__":
    server = uvicorn.Server(
        uvicorn.Config(app, host="127.0.0.1", port=BACKEND_PORT, log_level="info")
    )
    app.state.uvicorn_server = server
    server.run()
