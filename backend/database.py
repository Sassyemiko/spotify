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
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS play_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    song_id INTEGER NOT NULL,
                    started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    listened_seconds REAL NOT NULL DEFAULT 0,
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

    def record_play(self, song_id: int, started_at: str | None = None) -> int:
        with self.connect() as connection:
            if started_at is None:
                cursor = connection.execute(
                    "INSERT INTO play_history (song_id) VALUES (?)",
                    (song_id,),
                )
            else:
                cursor = connection.execute(
                    "INSERT INTO play_history (song_id, started_at) VALUES (?, ?)",
                    (song_id, started_at),
                )
            return int(cursor.lastrowid)

    def update_play_duration(self, play_id: int, listened_seconds: float) -> bool:
        with self.connect() as connection:
            cursor = connection.execute(
                """
                UPDATE play_history
                SET listened_seconds = MAX(listened_seconds, ?)
                WHERE id = ?
                """,
                (max(0.0, listened_seconds), play_id),
            )
            return cursor.rowcount > 0

    def get_wrapped(self, year: int) -> dict:
        year_value = str(year)
        with self.connect() as connection:
            totals = connection.execute(
                """
                SELECT COUNT(*) AS total_plays,
                       COALESCE(SUM(listened_seconds), 0) AS total_seconds
                FROM play_history
                WHERE strftime('%Y', started_at) = ?
                """,
                (year_value,),
            ).fetchone()
            top_songs = connection.execute(
                """
                SELECT s.id, s.title, s.artist, COUNT(*) AS plays
                FROM play_history h
                JOIN songs s ON s.id = h.song_id
                WHERE strftime('%Y', h.started_at) = ?
                GROUP BY s.id
                ORDER BY plays DESC, s.title COLLATE NOCASE
                LIMIT 5
                """,
                (year_value,),
            ).fetchall()
            top_artists = connection.execute(
                """
                SELECT s.artist, COUNT(*) AS plays
                FROM play_history h
                JOIN songs s ON s.id = h.song_id
                WHERE strftime('%Y', h.started_at) = ?
                GROUP BY s.artist COLLATE NOCASE
                ORDER BY plays DESC, s.artist COLLATE NOCASE
                LIMIT 5
                """,
                (year_value,),
            ).fetchall()
            top_genres = connection.execute(
                """
                SELECT s.genre, COUNT(*) AS plays
                FROM play_history h
                JOIN songs s ON s.id = h.song_id
                WHERE strftime('%Y', h.started_at) = ?
                  AND s.genre IS NOT NULL
                  AND s.genre != ''
                  AND s.genre != 'Unknown'
                GROUP BY s.genre COLLATE NOCASE
                ORDER BY plays DESC, s.genre COLLATE NOCASE
                LIMIT 5
                """,
                (year_value,),
            ).fetchall()

        return {
            "year": year,
            "total_plays": totals["total_plays"],
            "total_minutes": round(totals["total_seconds"] / 60, 1),
            "top_songs": [dict(row) for row in top_songs],
            "top_artists": [dict(row) for row in top_artists],
            "top_genres": [dict(row) for row in top_genres],
        }
