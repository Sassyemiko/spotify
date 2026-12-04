import os
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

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


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/songs")
def songs():
    return {"songs": database.list_songs()}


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
