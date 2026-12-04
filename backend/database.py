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
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS lyrics_cache (
                    song_id INTEGER PRIMARY KEY,
                    synced_lyrics TEXT,
                    plain_lyrics TEXT,
                    source TEXT NOT NULL,
                    fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(song_id) REFERENCES songs(id) ON DELETE CASCADE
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

    def get_song(self, song_id: int) -> dict | None:
        with self.connect() as connection:
            row = connection.execute(
                """
                SELECT id, path, title, artist, album, genre,
                       duration_seconds, modified_at, file_size, scanned_at
                FROM songs
                WHERE id = ?
                """,
                (song_id,),
            ).fetchone()
            return dict(row) if row else None

    def get_lyrics(self, song_id: int) -> dict | None:
        with self.connect() as connection:
            row = connection.execute(
                """
                SELECT song_id, synced_lyrics, plain_lyrics, source, fetched_at
                FROM lyrics_cache
                WHERE song_id = ?
                """,
                (song_id,),
            ).fetchone()
            return dict(row) if row else None

    def cache_lyrics(
        self,
        song_id: int,
        synced_lyrics: str | None,
        plain_lyrics: str | None,
        source: str,
    ) -> None:
        with self.connect() as connection:
            connection.execute(
                """
                INSERT INTO lyrics_cache (
                    song_id, synced_lyrics, plain_lyrics, source
                )
                VALUES (?, ?, ?, ?)
                ON CONFLICT(song_id) DO UPDATE SET
                    synced_lyrics = excluded.synced_lyrics,
                    plain_lyrics = excluded.plain_lyrics,
                    source = excluded.source,
                    fetched_at = CURRENT_TIMESTAMP
                """,
                (song_id, synced_lyrics, plain_lyrics, source),
            )
