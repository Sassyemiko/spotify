import sqlite3
from pathlib import Path
from typing import Iterable


class LibraryDatabase:
    def __init__(self, db_path: Path):
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.initialize()

    def connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.db_path)
        connection.row_factory = sqlite3.Row
        return connection

    def initialize(self) -> None:
        with self.connect() as connection:
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS songs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    path TEXT,
                    title TEXT,
                    artist TEXT,
                    album TEXT,
                    genre TEXT,
                    duration_seconds REAL,
                    modified_at REAL,
                    file_size INTEGER,
                    scanned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE(path)
                )
                """
            )

    def upsert_songs(self, songs: Iterable[dict]) -> int:
        with self.connect() as connection:
            count = 0
            for song in songs:
                connection.execute(
                    """
                    INSERT INTO songs (
                        path, title, artist, album, genre, duration_seconds,
                        modified_at, file_size
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(path) DO UPDATE SET
                        title = excluded.title,
                        artist = excluded.artist,
                        album = excluded.album,
                        genre = excluded.genre,
                        duration_seconds = excluded.duration_seconds,
                        modified_at = excluded.modified_at,
                        file_size = excluded.file_size,
                        scanned_at = CURRENT_TIMESTAMP
                    """,
                    (
                        song["path"],
                        song["title"],
                        song["artist"],
                        song["album"],
                        song["genre"],
                        song["duration_seconds"],
                        song["modified_at"],
                        song["file_size"],
                    ),
                )
                count += 1
        return count

    def list_songs(self) -> list[dict]:
        with self.connect() as connection:
            rows = connection.execute(
                """
                SELECT id, path, title, artist, album, genre,
                       duration_seconds, modified_at, file_size, scanned_at
                FROM songs
                ORDER BY artist COLLATE NOCASE, title COLLATE NOCASE
                """
            ).fetchall()
            return [dict(row) for row in rows]
