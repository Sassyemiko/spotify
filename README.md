# Local Music Player

The Electron desktop app plays queued local songs sequentially, without overlapping.

## Run locally

```powershell
npm install
python -m pip install -r backend\requirements.txt
npm run dev
```

Choose a music folder to scan it into SQLite. Home, Artist, Genre, search, and playlist views use your scanned songs instead of demo tracks; an empty library prompts you to add a folder. Saved folders are rescanned every time the app opens, so newly added songs are picked up automatically. Scans consolidate entries with the same case-insensitive title and artist; the original audio files are never deleted. User playlists and their ordered song IDs are stored in SQLite and persist across app restarts. In the packaged desktop app, the bundled backend starts automatically. Selecting a song queues the rest of its current library view for autoplay. The next queued song starts after the current track ends; it is preloaded to minimize the gap. Use **Add** for queue entries, the previous/next buttons for skips, the playback range for seeking, and the volume slider to adjust playback.

Use the shuffle and repeat buttons beside the playback controls to randomize queue order or cycle through repeat-off, repeat-all, and repeat-one. Created playlists are saved in the local database and remain available after scans and app restarts.

The player remembers the current queue and song position across app restarts. It resumes playback automatically if the app was closed while playing, and restores a paused song at its saved position otherwise.

The home-page player shares its seek position with the bottom player and displays the current synced lyric when available. Lyrics are checked beside the song first, then fetched from LRCLIB; lyric-video style titles are normalized for lookup.

Play starts and listened time are saved to SQLite. Open **Year Wrapped** to browse annual totals and top songs, artists, and genres.

Play-history stats are local to the library database. Wrapped reports yearly play starts, accumulated listening minutes, and the five most-played songs, artists, and tagged genres.

## AI playlists

Install the optional local AI dependencies:

```powershell
python -m pip install -r backend\requirements-ai.txt
```

The first prompt downloads the `sentence-transformers/all-MiniLM-L6-v2` model. Prompts and song tags are embedded locally, and recommendations are selected only from the SQLite library. SQLite uses sqlite-vec when available and falls back to NumPy cosine search.

Blend uses the same cached song embeddings to average a local taste profile. Export the profile JSON and share it with a friend; import their JSON file to compare cosine similarity. Profile files contain a model identifier, vector, and counts—not song names or file paths. The displayed score scales positive cosine similarity from 0 to 100. Both profiles must use the same embedding model. This offline flow does not need a Postgres server.

## Build and package for Windows

```powershell
npm run build
python -m pip install -r backend\requirements-build.txt
npm run package:win
```

Python is required only on the build machine; the installed app starts the bundled backend without requiring a Python installation. The package command builds the backend into a single executable and includes it in the Windows NSIS installer at `release/Local Music Setup 0.1.10.exe`. After publishing that file, point the website's desktop download button at its hosted URL.
