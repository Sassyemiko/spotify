import os
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
import httpx

from database import LibraryDatabase
from scanner import scan_folder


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
