# Local Music Player

The first milestone is an Electron desktop shell with a React, TypeScript, Vite, and Tailwind renderer. It includes a six-second Web Audio crossfade proof using two generated tones; it does not need music files or network access.

## Run locally

```powershell
npm install
python -m pip install -r backend\requirements.txt
npm run dev
```

In the app, select **Run 6-second audio test**. Song 2 starts at 2.25 seconds and crossfades with Song 1 until 3.75 seconds. The test reports success after the six-second audio timeline finishes.

Choose a music folder to populate SQLite, then select a song to start playback. Use **Add** for queue entries, the previous/next buttons for skips, and the playback range for seeking.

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
npm run package:win
```

The Windows NSIS installer is written to `release/Local Music Setup 0.1.0.exe`. After publishing that file, point the website's desktop download button at its hosted URL.
