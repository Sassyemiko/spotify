import sqlite3
import logging
from pathlib import Path
from typing import Iterable

import numpy as np


logger = logging.getLogger(__name__)

class LibraryDatabase:
    def __init__(self, db_path: Path):
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.initialize()

    def connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.db_path)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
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
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS song_embeddings (
                    song_id INTEGER NOT NULL,
                    model_name TEXT NOT NULL,
                    content_hash TEXT NOT NULL,
                    dimensions INTEGER NOT NULL,
                    vector BLOB NOT NULL,
                    indexed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY(song_id, model_name),
                    FOREIGN KEY(song_id) REFERENCES songs(id) ON DELETE CASCADE
                )
                """
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS playlists (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
                    description TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS playlist_songs (
                    playlist_id INTEGER NOT NULL,
                    song_id INTEGER NOT NULL,
                    position INTEGER NOT NULL,
                    PRIMARY KEY (playlist_id, song_id),
                    UNIQUE (playlist_id, position),
                    FOREIGN KEY(playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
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

    def remove_duplicate_songs(self) -> int:
        with self.connect() as connection:
            rows = connection.execute(
                "SELECT id, path, title, artist FROM songs ORDER BY id"
            ).fetchall()
            canonical_by_tags: dict[tuple[str, str], tuple[int, bool]] = {}
            removed = 0

            for row in rows:
                title = " ".join((row["title"] or "").split()).casefold()
                artist = " ".join((row["artist"] or "").split()).casefold()
                if not title or not artist:
                    continue

                key = (title, artist)
                available = Path(row["path"]).is_file()
                canonical = canonical_by_tags.get(key)
                if canonical is None:
                    canonical_by_tags[key] = (row["id"], available)
                    continue

                canonical_id, canonical_available = canonical
                if available and not canonical_available:
                    self._merge_duplicate_song(connection, row["id"], canonical_id)
                    canonical_by_tags[key] = (row["id"], True)
                else:
                    self._merge_duplicate_song(connection, canonical_id, row["id"])
                removed += 1

            return removed

    def _merge_duplicate_song(
        self,
        connection: sqlite3.Connection,
        canonical_id: int,
        duplicate_id: int,
    ) -> None:
        duplicate_playlists = connection.execute(
            """
            SELECT playlist_id FROM playlist_songs
            WHERE song_id = ?
            ORDER BY position
            """,
            (duplicate_id,),
        ).fetchall()
        for row in duplicate_playlists:
            playlist_id = row["playlist_id"]
            already_in_playlist = connection.execute(
                """
                SELECT 1 FROM playlist_songs
                WHERE playlist_id = ? AND song_id = ?
                """,
                (playlist_id, canonical_id),
            ).fetchone()
            if already_in_playlist:
                continue
            position = connection.execute(
                """
                SELECT COALESCE(MAX(position), -1) + 1
                FROM playlist_songs
                WHERE playlist_id = ?
                """,
                (playlist_id,),
            ).fetchone()[0]
            connection.execute(
                """
                INSERT INTO playlist_songs (playlist_id, song_id, position)
                VALUES (?, ?, ?)
                """,
                (playlist_id, canonical_id, position),
            )

        connection.execute(
            "UPDATE play_history SET song_id = ? WHERE song_id = ?",
            (canonical_id, duplicate_id),
        )

        canonical_lyrics = connection.execute(
            "SELECT 1 FROM lyrics_cache WHERE song_id = ?", (canonical_id,)
        ).fetchone()
        if canonical_lyrics:
            connection.execute("DELETE FROM lyrics_cache WHERE song_id = ?", (duplicate_id,))
        else:
            connection.execute(
                "UPDATE lyrics_cache SET song_id = ? WHERE song_id = ?",
                (canonical_id, duplicate_id),
            )

        duplicate_embeddings = connection.execute(
            """
            SELECT model_name FROM song_embeddings
            WHERE song_id = ?
            """,
            (duplicate_id,),
        ).fetchall()
        for row in duplicate_embeddings:
            canonical_embedding = connection.execute(
                """
                SELECT 1 FROM song_embeddings
                WHERE song_id = ? AND model_name = ?
                """,
                (canonical_id, row["model_name"]),
            ).fetchone()
            if canonical_embedding:
                connection.execute(
                    """
                    DELETE FROM song_embeddings
                    WHERE song_id = ? AND model_name = ?
                    """,
                    (duplicate_id, row["model_name"]),
                )
            else:
                connection.execute(
                    """
                    UPDATE song_embeddings SET song_id = ?
                    WHERE song_id = ? AND model_name = ?
                    """,
                    (canonical_id, duplicate_id, row["model_name"]),
                )

        connection.execute("DELETE FROM songs WHERE id = ?", (duplicate_id,))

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

    def list_available_songs(self) -> list[dict]:
        return [
            song for song in self.list_songs()
            if Path(song["path"]).is_file()
        ]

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

    def list_playlists(self) -> list[dict]:
        with self.connect() as connection:
            rows = connection.execute(
                """
                SELECT p.id AS playlist_id, p.name, p.description,
                       ps.position, s.id, s.path, s.title, s.artist, s.album,
                       s.genre, s.duration_seconds
                FROM playlists p
                LEFT JOIN playlist_songs ps ON ps.playlist_id = p.id
                LEFT JOIN songs s ON s.id = ps.song_id
                ORDER BY p.name COLLATE NOCASE, ps.position
                """
            ).fetchall()

        playlists: dict[int, dict] = {}
        for row in rows:
            playlist_id = row["playlist_id"]
            playlist = playlists.setdefault(
                playlist_id,
                {
                    "id": playlist_id,
                    "name": row["name"],
                    "description": row["description"],
                    "songs": [],
                },
            )
            if row["id"] is not None:
                playlist["songs"].append({
                    "id": row["id"],
                    "path": row["path"],
                    "title": row["title"],
                    "artist": row["artist"],
                    "album": row["album"],
                    "genre": row["genre"],
                    "duration_seconds": row["duration_seconds"],
                })
        return list(playlists.values())

    def get_playlist(self, playlist_id: int) -> dict | None:
        return next(
            (playlist for playlist in self.list_playlists() if playlist["id"] == playlist_id),
            None,
        )

    def create_playlist(self, name: str, description: str = "") -> int:
        with self.connect() as connection:
            cursor = connection.execute(
                "INSERT INTO playlists (name, description) VALUES (?, ?)",
                (name.strip(), description.strip()),
            )
            return int(cursor.lastrowid)

    def update_playlist(self, playlist_id: int, name: str, description: str) -> bool:
        with self.connect() as connection:
            cursor = connection.execute(
                """
                UPDATE playlists
                SET name = ?, description = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (name.strip(), description.strip(), playlist_id),
            )
            return cursor.rowcount > 0

    def delete_playlist(self, playlist_id: int) -> bool:
        with self.connect() as connection:
            cursor = connection.execute("DELETE FROM playlists WHERE id = ?", (playlist_id,))
            return cursor.rowcount > 0

    def add_song_to_playlist(self, playlist_id: int, song_id: int) -> bool:
        with self.connect() as connection:
            if not connection.execute(
                "SELECT 1 FROM playlists WHERE id = ?", (playlist_id,)
            ).fetchone():
                raise LookupError("Playlist not found")
            if not connection.execute(
                "SELECT 1 FROM songs WHERE id = ?", (song_id,)
            ).fetchone():
                raise LookupError("Song not found")

            existing = connection.execute(
                """
                SELECT 1 FROM playlist_songs
                WHERE playlist_id = ? AND song_id = ?
                """,
                (playlist_id, song_id),
            ).fetchone()
            if existing:
                return False

            position = connection.execute(
                """
                SELECT COALESCE(MAX(position), -1) + 1
                FROM playlist_songs
                WHERE playlist_id = ?
                """,
                (playlist_id,),
            ).fetchone()[0]
            connection.execute(
                """
                INSERT INTO playlist_songs (playlist_id, song_id, position)
                VALUES (?, ?, ?)
                """,
                (playlist_id, song_id, position),
            )
            return True

    def remove_song_from_playlist(self, playlist_id: int, song_id: int) -> bool:
        with self.connect() as connection:
            if not connection.execute(
                "SELECT 1 FROM playlists WHERE id = ?", (playlist_id,)
            ).fetchone():
                raise LookupError("Playlist not found")
            cursor = connection.execute(
                """
                DELETE FROM playlist_songs
                WHERE playlist_id = ? AND song_id = ?
                """,
                (playlist_id, song_id),
            )
            return cursor.rowcount > 0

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

    def get_song_embeddings(self, model_name: str) -> dict[int, dict]:
        with self.connect() as connection:
            rows = connection.execute(
                """
                SELECT song_id, content_hash, dimensions, vector
                FROM song_embeddings
                WHERE model_name = ?
                """,
                (model_name,),
            ).fetchall()
            return {row["song_id"]: dict(row) for row in rows}

    def save_song_embeddings(
        self,
        model_name: str,
        embeddings: Iterable[dict],
    ) -> None:
        with self.connect() as connection:
            connection.executemany(
                """
                INSERT INTO song_embeddings (
                    song_id, model_name, content_hash, dimensions, vector
                )
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(song_id, model_name) DO UPDATE SET
                    content_hash = excluded.content_hash,
                    dimensions = excluded.dimensions,
                    vector = excluded.vector,
                    indexed_at = CURRENT_TIMESTAMP
                """,
                [
                    (
                        item["song_id"],
                        model_name,
                        item["content_hash"],
                        item["dimensions"],
                        item["vector"],
                    )
                    for item in embeddings
                ],
            )

    def search_song_embeddings(
        self,
        model_name: str,
        query_vector: np.ndarray,
        limit: int,
    ) -> tuple[list[dict], str]:
        with self.connect() as connection:
            rows = connection.execute(
                """
                SELECT e.song_id, e.vector, s.title, s.artist, s.album,
                       s.genre, s.path, s.duration_seconds
                FROM song_embeddings e
                JOIN songs s ON s.id = e.song_id
                WHERE e.model_name = ?
                """,
                (model_name,),
            ).fetchall()
            if not rows:
                return [], "none"

            dimension = int(query_vector.shape[0])
            if any(row["vector"] is None or row["vector"] == b"" for row in rows):
                raise ValueError("A stored song embedding is empty.")
            if any(row["song_id"] is None for row in rows):
                raise ValueError("A stored song embedding has no song.")

            try:
                results = self._search_with_sqlite_vec(
                    connection,
                    model_name,
                    query_vector,
                    rows,
                    limit,
                )
                return results, "sqlite-vec"
            except Exception as error:
                logger.info("Using NumPy cosine search because sqlite-vec is unavailable: %s", error)

            return self._search_with_numpy(query_vector, rows, limit), "numpy"

    @staticmethod
    def _search_with_numpy(
        query_vector: np.ndarray,
        rows: list[sqlite3.Row],
        limit: int,
    ) -> list[dict]:
        matrix = np.stack([
            np.frombuffer(row["vector"], dtype=np.float32)
            for row in rows
        ])
        if matrix.shape[1] != query_vector.shape[0]:
            raise ValueError("Stored embedding dimensions do not match the query.")
        matrix_norms = np.linalg.norm(matrix, axis=1)
        if np.any(matrix_norms == 0):
            raise ValueError("A stored song embedding is empty.")
        similarities = (matrix @ query_vector) / matrix_norms
        indices = np.argsort(-similarities)[:limit]
        return [
            {
                **{key: row[key] for key in (
                    "song_id", "title", "artist", "album", "genre",
                    "path", "duration_seconds",
                )},
                "similarity": float(similarities[index]),
            }
            for index in indices
            for row in (rows[int(index)],)
        ]

    @staticmethod
    def _search_with_sqlite_vec(
        connection: sqlite3.Connection,
        model_name: str,
        query_vector: np.ndarray,
        rows: list[sqlite3.Row],
        limit: int,
    ) -> list[dict]:
        import sqlite_vec

        dimension = int(query_vector.shape[0])
        table_name = f"song_vectors_{dimension}"
        connection.enable_load_extension(True)
        try:
            sqlite_vec.load(connection)
        finally:
            connection.enable_load_extension(False)

        connection.execute(
            f"""
            CREATE VIRTUAL TABLE IF NOT EXISTS {table_name}
            USING vec0(song_id INTEGER PRIMARY KEY, embedding float[{dimension}])
            """
        )
        connection.execute(f"DELETE FROM {table_name}")
        connection.executemany(
            f"INSERT INTO {table_name} (song_id, embedding) VALUES (?, ?)",
            [
                (
                    row["song_id"],
                    sqlite_vec.serialize_float32(
                        np.frombuffer(row["vector"], dtype=np.float32).tolist()
                    ),
                )
                for row in rows
            ],
        )

        matches = connection.execute(
            f"""
            SELECT song_id, distance
            FROM {table_name}
            WHERE embedding MATCH ? AND k = ?
            ORDER BY distance
            """,
            (
                sqlite_vec.serialize_float32(query_vector.tolist()),
                limit,
            ),
        ).fetchall()
        songs = {row["song_id"]: row for row in rows}
        return [
            {
                **{key: songs[match["song_id"]][key] for key in (
                    "song_id", "title", "artist", "album", "genre",
                    "path", "duration_seconds",
                )},
                "similarity": max(-1.0, min(1.0, 1 - (match["distance"] ** 2 / 2))),
            }
            for match in matches
            if match["song_id"] in songs
        ]
