import os
from pathlib import Path
from mutagen import File


AUDIO_EXTENSIONS = {
    ".aac",
    ".aif",
    ".aiff",
    ".flac",
    ".m4a",
    ".mp3",
    ".oga",
    ".ogg",
    ".opus",
    ".wav",
    ".wma",
}


def first_tag(tags: object, names: tuple[str, ...]) -> str | None:
    if tags is None:
        return None
    for name in names:
        try:
            value = tags.get(name)
        except AttributeError:
            continue
        if value:
            return str(value[0]) if isinstance(value, list) else str(value)
    return None


def read_song(path: Path) -> dict:
    metadata = File(path, easy=True)
    tags = metadata.tags if metadata else None

    title = first_tag(tags, ("title",))
    artist = first_tag(tags, ("artist", "albumartist"))
    album = first_tag(tags, ("album",))
    genre = first_tag(tags, ("genre",))
    duration = float(metadata.info.length) if metadata and getattr(metadata, "info", None) else 0.0
    stat = path.stat()

    return {
        "path": str(path.resolve()),
        "title": title or path.stem,
        "artist": artist or "Unknown Artist",
        "album": album or "Unknown Album",
        "genre": genre or "Unknown",
        "duration_seconds": round(duration, 2),
        "modified_at": stat.st_mtime,
        "file_size": stat.st_size,
    }


def scan_folder(folder: str) -> list[dict]:
    root = Path(folder).expanduser()
    if not root.exists() or not root.is_dir():
        raise ValueError("Folder does not exist or is not a directory")

    songs: list[dict] = []
    for directory, _, filenames in os.walk(root):
        for filename in filenames:
            path = Path(directory) / filename
            if path.suffix.lower() not in AUDIO_EXTENSIONS:
                continue
            try:
                songs.append(read_song(path))
            except Exception:
                continue
    return songs
