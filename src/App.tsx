import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { runCrossfadeProof, type CrossfadeProof } from './audio/runCrossfadeProof'
import { usePlayerStore } from './store/player'

const TEST_DURATION_SECONDS = 6

function App() {
  const { audioProofStatus, elapsedSeconds, error, setAudioProof } = usePlayerStore()
  const {
    queue,
    currentIndex,
    isPlaying,
    setQueue,
    addToQueue,
    clearQueue,
    playAt,
    next,
    previous,
    setIsPlaying,
  } = usePlayerStore()
  const [isStarting, setIsStarting] = useState(false)
  const [songs, setSongs] = useState<LibrarySong[]>([])
  const [libraryMessage, setLibraryMessage] = useState('No library folder scanned yet.')
  const [isScanning, setIsScanning] = useState(false)
  const proofRef = useRef<CrossfadeProof | null>(null)
  const timerRef = useRef<number | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [playbackSeconds, setPlaybackSeconds] = useState(0)
  const [playbackDuration, setPlaybackDuration] = useState(0)
  const [lyrics, setLyrics] = useState<LyricsResult | null>(null)
  const [isLoadingLyrics, setIsLoadingLyrics] = useState(false)

  useEffect(() => {
    void loadSongs()
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current)
      proofRef.current?.stop()
    }
  }, [])

  async function loadSongs() {
    try {
      const response = await fetch('http://127.0.0.1:8000/songs')
      if (!response.ok) throw new Error('Could not read the song library.')
      const data = (await response.json()) as { songs: LibrarySong[] }
      setSongs(data.songs)
      if (data.songs.length > 0) setLibraryMessage(`${data.songs.length} songs in your library`)
    } catch {
      setLibraryMessage('Library backend is not running.')
    }
  }

    const currentSong = currentIndex >= 0 ? queue[currentIndex] : null

    async function playQueueFrom(index: number) {
      playAt(index)
    }

    async function togglePlayback() {
      const audio = audioRef.current
      if (!audio) return
      if (audio.paused) {
        await audio.play()
      } else {
        audio.pause()
      }
    }

    useEffect(() => {
      const audio = audioRef.current
      if (!audio || !currentSong) return
      setPlaybackSeconds(0)
      setPlaybackDuration(currentSong.duration_seconds)
      void audio.play().catch(() => setIsPlaying(false))
    }, [currentIndex, currentSong?.id])

    useEffect(() => {
      if (!currentSong) {
        setLyrics(null)
        return
      }

      setLyrics(null)
      setIsLoadingLyrics(true)
      void fetch(`http://127.0.0.1:8000/lyrics/${currentSong.id}`)
        .then(async (response) => {
          if (!response.ok) throw new Error('Lyrics unavailable')
          return (await response.json()) as LyricsResult
        })
        .then(setLyrics)
        .catch(() => setLyrics(null))
        .finally(() => setIsLoadingLyrics(false))
    }, [currentSong?.id])

  const lyricLines = parseLyrics(lyrics?.synced_lyrics || '')
  const activeLyricIndex = lyricLines.reduce(
    (activeIndex, line, index) =>
      line.time <= playbackSeconds ? index : activeIndex,
    -1,
  )

  async function chooseAndScanFolder() {
    if (!window.electronAPI) {
      setLibraryMessage('Folder selection is available in the Electron app.')
      return
    }

    const folder = await window.electronAPI.chooseMusicFolder()
    if (!folder) return

    setIsScanning(true)
    setLibraryMessage('Scanning folder…')
    try {
      const response = await fetch('http://127.0.0.1:8000/library/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder }),
      })
      if (!response.ok) {
        const data = (await response.json()) as { detail?: string }
        throw new Error(data.detail || 'Could not scan the folder.')
      }
      const data = (await response.json()) as { found: number; songs: LibrarySong[] }
      setSongs(data.songs)
      setLibraryMessage(`Scanned ${data.found} music files in the selected folder`)
    } catch (cause) {
      setLibraryMessage(cause instanceof Error ? cause.message : 'Could not scan the folder.')
    } finally {
      setIsScanning(false)
    }
  }

  async function startProof() {
    if (isStarting || audioProofStatus === 'running') return

    setIsStarting(true)
    setAudioProof('idle')

    try {
      const proof = await runCrossfadeProof()
      proofRef.current = proof
      setAudioProof('running')

      timerRef.current = window.setInterval(() => {
        const elapsed = Math.min(proof.context.currentTime - proof.startedAt, TEST_DURATION_SECONDS)
        if (elapsed >= TEST_DURATION_SECONDS) {
          if (timerRef.current !== null) window.clearInterval(timerRef.current)
          timerRef.current = null
          proofRef.current = null
          void proof.context.close()
          setAudioProof('passed', TEST_DURATION_SECONDS)
          return
        }
        setAudioProof('running', Math.max(0, elapsed))
      }, 50)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Unable to start the Web Audio test.'
      setAudioProof('failed', 0, message)
    } finally {
      setIsStarting(false)
    }
  }

  const progress = (elapsedSeconds / TEST_DURATION_SECONDS) * 100

  return (
    <main className="min-h-screen px-6 py-10 sm:px-10">
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between border-b border-white/10 pb-6">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-lime-300 text-xl font-black text-zinc-950">
              ♪
            </div>
            <div>
              <p className="font-semibold tracking-tight">Local Music</p>
              <p className="text-xs text-zinc-500">A local-first music player</p>
            </div>
          </div>
          <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-zinc-400">
            Desktop preview
          </span>
        </header>

        <section className="grid gap-12 py-16 md:grid-cols-[1.05fr_0.95fr] md:items-center">
          <div>
            <p className="mb-4 text-sm font-medium uppercase tracking-[0.2em] text-lime-300">
              First milestone
            </p>
            <h1 className="max-w-xl text-5xl font-semibold leading-[1.08] tracking-tight sm:text-6xl">
              Your music.
              <br />
              <span className="text-zinc-500">Your desktop.</span>
            </h1>
            <p className="mt-6 max-w-lg text-base leading-7 text-zinc-400">
              The desktop shell is ready. Before adding library features, verify that Web Audio can
              play two tracks with a smooth, gapless crossfade.
            </p>
            <div className="mt-8 flex flex-wrap gap-3 text-xs text-zinc-400">
              <span className="rounded-full bg-white/[0.06] px-3 py-2">Electron</span>
              <span className="rounded-full bg-white/[0.06] px-3 py-2">React + TypeScript</span>
              <span className="rounded-full bg-white/[0.06] px-3 py-2">Web Audio API</span>
            </div>
          </div>

          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            aria-labelledby="audio-test-heading"
            className="rounded-3xl border border-white/10 bg-white/[0.035] p-6 shadow-2xl shadow-black/20 sm:p-8"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium uppercase tracking-[0.16em] text-zinc-500">
                  Audio validation
                </p>
                <h2 id="audio-test-heading" className="mt-2 text-2xl font-semibold">
                  Two-song crossfade
                </h2>
              </div>
              <span
                role="status"
                className={`mt-1 rounded-full px-3 py-1 text-xs font-medium ${
                  audioProofStatus === 'passed'
                    ? 'bg-lime-300/10 text-lime-300'
                    : audioProofStatus === 'failed'
                      ? 'bg-red-400/10 text-red-300'
                      : audioProofStatus === 'running'
                        ? 'bg-sky-300/10 text-sky-300'
                        : 'bg-white/10 text-zinc-400'
                }`}
              >
                {audioProofStatus === 'passed'
                  ? 'Passed'
                  : audioProofStatus === 'failed'
                    ? 'Failed'
                    : audioProofStatus === 'running'
                      ? 'Playing'
                      : 'Ready'}
              </span>
            </div>

            <div className="my-8 space-y-3">
              <Track label="Song 1 · 220 Hz test tone" color="bg-violet-300" />
              <Track label="Song 2 · 330 Hz test tone" color="bg-lime-300" />
            </div>

            <div
              className="h-1.5 overflow-hidden rounded-full bg-white/10"
              role="progressbar"
              aria-label="Audio test progress"
              aria-valuenow={Math.round(elapsedSeconds * 10) / 10}
              aria-valuemin={0}
              aria-valuemax={TEST_DURATION_SECONDS}
            >
              <div
                className="h-full rounded-full bg-lime-300 transition-[width] duration-100"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="mt-2 flex justify-between text-xs tabular-nums text-zinc-500">
              <span>{elapsedSeconds.toFixed(1)} sec</span>
              <span>6 sec</span>
            </div>

            <div className="mt-6 rounded-2xl bg-black/20 p-4 text-sm leading-6 text-zinc-400">
              Song 2 starts at 2.25 sec and fades in as Song 1 fades out. Both are generated tones;
              no music files or network access are needed.
            </div>
            {error && <p className="mt-4 text-sm text-red-300">{error}</p>}

            <button
              type="button"
              onClick={startProof}
              disabled={isStarting || audioProofStatus === 'running'}
              className="mt-6 w-full rounded-xl bg-lime-300 px-5 py-3.5 font-semibold text-zinc-950 transition hover:bg-lime-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isStarting
                ? 'Starting audio…'
                : audioProofStatus === 'running'
                  ? 'Crossfade in progress…'
                  : audioProofStatus === 'passed'
                    ? 'Run the test again'
                    : 'Run 6-second audio test'}
            </button>
          </motion.section>
        </section>

        <section className="mb-10 rounded-3xl border border-white/10 bg-white/[0.035] p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-zinc-500">
                Local library
              </p>
              <h2 className="mt-2 text-2xl font-semibold">Folder scan and SQLite</h2>
              <p className="mt-2 text-sm text-zinc-400">{libraryMessage}</p>
            </div>
            <button
              type="button"
              onClick={chooseAndScanFolder}
              disabled={isScanning}
              className="rounded-xl border border-white/15 px-4 py-3 text-sm font-semibold transition hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isScanning ? 'Scanning…' : 'Choose music folder'}
            </button>
          </div>

          {songs.length > 0 && (
            <div className="mt-6 grid max-h-56 gap-2 overflow-y-auto">
              {songs.slice(0, 20).map((song) => (
                <div
                  key={song.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded-xl bg-black/20 px-4 py-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setQueue([song])
                      void playQueueFrom(0)
                    }}
                    className="min-w-0 text-left"
                  >
                    <p className="truncate text-sm font-medium">{song.title}</p>
                    <p className="truncate text-xs text-zinc-500">{song.artist} · {song.album}</p>
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => addToQueue(song)}
                      className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-400 hover:text-white"
                    >
                      Add
                    </button>
                    <span className="text-xs tabular-nums text-zinc-500">
                      {formatDuration(song.duration_seconds)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="mb-10 rounded-3xl border border-white/10 bg-white/[0.035] p-6 sm:p-8">
          <audio
            ref={audioRef}
            src={currentSong ? `http://127.0.0.1:8000/audio/${currentSong.id}` : undefined}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onTimeUpdate={(event) => setPlaybackSeconds(event.currentTarget.currentTime)}
            onLoadedMetadata={(event) => setPlaybackDuration(event.currentTarget.duration || currentSong?.duration_seconds || 0)}
            onEnded={() => next()}
          />

          <div className="flex flex-wrap items-center justify-between gap-5">
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-zinc-500">Now playing</p>
              <p className="mt-2 truncate text-xl font-semibold">{currentSong?.title || 'Nothing queued'}</p>
              <p className="mt-1 truncate text-sm text-zinc-500">{currentSong?.artist || 'Choose a song from your library'}</p>
            </div>
            <button
              type="button"
              onClick={clearQueue}
              disabled={queue.length === 0}
              className="text-xs text-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              Clear queue
            </button>
          </div>

          <input
            aria-label="Playback position"
            type="range"
            min="0"
            max={playbackDuration || 1}
            step="0.1"
            value={Math.min(playbackSeconds, playbackDuration || 1)}
            onChange={(event) => {
              const seconds = Number(event.target.value)
              if (audioRef.current) {
                audioRef.current.currentTime = seconds
                setPlaybackSeconds(seconds)
              }
            }}
            className="mt-6 w-full accent-lime-300"
          />
          <div className="mt-2 flex justify-between text-xs tabular-nums text-zinc-500">
            <span>{formatDuration(playbackSeconds)}</span>
            <span>{formatDuration(playbackDuration)}</span>
          </div>

          <div className="mt-5 flex items-center justify-center gap-3">
            <button type="button" onClick={previous} disabled={queue.length === 0} className="control-button" aria-label="Previous song">|‹</button>
            <button type="button" onClick={togglePlayback} disabled={!currentSong} className="grid h-12 w-12 place-items-center rounded-full bg-lime-300 text-zinc-950" aria-label={isPlaying ? 'Pause' : 'Play'}>
              {isPlaying ? 'Ⅱ' : '▶'}
            </button>
            <button type="button" onClick={next} disabled={queue.length === 0} className="control-button" aria-label="Next song">›|</button>
          </div>

          <div className="mt-6 border-t border-white/10 pt-5">
            <div className="mb-3 flex items-center justify-between gap-4">
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-zinc-500">Synced lyrics</p>
              {lyrics?.source && lyrics.source !== 'none' && (
                <span className="text-xs text-zinc-600">
                  {lyrics.source === 'local-lrc' ? 'Local .lrc' : 'LRCLIB'}
                </span>
              )}
            </div>
            {isLoadingLyrics ? (
              <p className="py-6 text-center text-sm text-zinc-500">Loading lyrics…</p>
            ) : lyricLines.length > 0 ? (
              <div className="max-h-52 overflow-y-auto px-2 text-center">
                {lyricLines.map((line, index) => (
                  <button
                    type="button"
                    key={`${line.time}-${index}`}
                    onClick={() => {
                      if (audioRef.current) {
                        audioRef.current.currentTime = line.time
                        setPlaybackSeconds(line.time)
                      }
                    }}
                    className={`block w-full py-1.5 transition ${index === activeLyricIndex ? 'text-base font-semibold text-lime-300' : 'text-sm text-zinc-500'}`}
                  >
                    {line.text}
                  </button>
                ))}
              </div>
            ) : lyrics?.plain_lyrics ? (
              <p className="max-h-52 overflow-y-auto whitespace-pre-line text-center text-sm leading-7 text-zinc-400">
                {lyrics.plain_lyrics}
              </p>
            ) : (
              <p className="py-6 text-center text-sm text-zinc-500">
                {currentSong ? 'No lyrics found for this song.' : 'Queue a song to view lyrics.'}
              </p>
            )}
          </div>

          {queue.length > 0 && (
            <div className="mt-6 border-t border-white/10 pt-5">
              <p className="mb-3 text-xs font-medium uppercase tracking-[0.16em] text-zinc-500">
                Queue · {queue.length}
              </p>
              <div className="grid max-h-44 gap-2 overflow-y-auto">
                {queue.map((song, index) => (
                  <button
                    type="button"
                    key={`${song.id}-${index}`}
                    onClick={() => void playQueueFrom(index)}
                    className={`grid grid-cols-[auto_1fr] items-center gap-3 rounded-xl px-3 py-2 text-left ${index === currentIndex ? 'bg-lime-300/10 text-lime-300' : 'bg-black/20 text-zinc-300'}`}
                  >
                    <span className="text-xs tabular-nums">{index + 1}</span>
                    <span className="truncate text-sm">{song.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        <footer className="border-t border-white/10 py-5 text-xs text-zinc-600">
          Stage 4 of 8 · Synced lyrics
        </footer>
      </div>
    </main>
  )
}

function Track({ label, color }: { label: string; color: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-black/20 px-4 py-3">
      <span className={`h-2.5 w-2.5 rounded-full ${color}`} />
      <span className="text-sm text-zinc-300">{label}</span>
    </div>
  )
}

interface LibrarySong {
  id: number
  path: string
  title: string
  artist: string
  album: string
  duration_seconds: number
}

interface LyricsResult {
  synced_lyrics: string | null
  plain_lyrics: string | null
  source: string
}

interface LyricLine {
  time: number
  text: string
}

function parseLyrics(content: string): LyricLine[] {
  const timestamp = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\](.*)$/

  return content
    .split(/\r?\n/)
    .map((line) => {
      const match = line.match(timestamp)
      if (!match) return null
      const minutes = Number(match[1])
      const seconds = Number(match[2])
      const fraction = Number((match[3] || '0').padEnd(3, '0'))
      const text = match[4].trim()
      if (!text) return null
      return { time: minutes * 60 + seconds + fraction / 1000, text }
    })
    .filter((line): line is LyricLine => line !== null)
    .sort((a, b) => a.time - b.time)
}

function formatDuration(seconds: number) {
  const rounded = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(rounded / 60)
  return `${minutes}:${String(rounded % 60).padStart(2, '0')}`
}

export default App
