import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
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
  const [historyMessage, setHistoryMessage] = useState('')
  const [wrappedYear, setWrappedYear] = useState(new Date().getFullYear())
  const [wrappedStats, setWrappedStats] = useState<WrappedStats | null>(null)
  const [wrappedSlide, setWrappedSlide] = useState(0)
  const [isLoadingWrapped, setIsLoadingWrapped] = useState(true)
  const playSessionRef = useRef<{ startedAt: number; playId: Promise<number | null> } | null>(null)
  const [aiPrompt, setAiPrompt] = useState('')
  const [aiSongs, setAiSongs] = useState<RecommendedSong[]>([])
  const [aiError, setAiError] = useState('')
  const [aiSearchMethod, setAiSearchMethod] = useState('')
  const [isGeneratingPlaylist, setIsGeneratingPlaylist] = useState(false)
  const [tasteProfileName, setTasteProfileName] = useState('My taste')
  const [localTasteProfile, setLocalTasteProfile] = useState<TasteProfile | null>(null)
  const [friendTasteProfile, setFriendTasteProfile] = useState<TasteProfile | null>(null)
  const [isBuildingTasteProfile, setIsBuildingTasteProfile] = useState(false)
  const [blendError, setBlendError] = useState('')

  useEffect(() => {
    void loadSongs()
    return () => {
      finishPlayHistory()
      if (timerRef.current !== null) window.clearInterval(timerRef.current)
      proofRef.current?.stop()
    }
  }, [])

  useEffect(() => {
    let active = true
    setIsLoadingWrapped(true)
    void fetch(`http://127.0.0.1:8000/wrapped/${wrappedYear}`)
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load Year Wrapped.')
        return (await response.json()) as WrappedStats
      })
      .then((stats) => {
        if (active) setWrappedStats(stats)
      })
      .catch(() => {
        if (active) setWrappedStats(null)
      })
      .finally(() => {
        if (active) setIsLoadingWrapped(false)
      })
    return () => {
      active = false
    }
  }, [wrappedYear])

  function startPlayHistory() {
    if (!currentSong || playSessionRef.current) return
    const songId = currentSong.id
    const playId = fetch('http://127.0.0.1:8000/history/play', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ song_id: songId }),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Play history request failed')
        const data = (await response.json()) as { play_id: number }
        return data.play_id
      })
      .catch(() => {
        setHistoryMessage('Listening history could not be saved.')
        return null
      })
    playSessionRef.current = { startedAt: performance.now(), playId }
    setHistoryMessage('')
  }

  function finishPlayHistory() {
    const session = playSessionRef.current
    if (!session) return
    playSessionRef.current = null
    const listenedSeconds = Math.max(0, (performance.now() - session.startedAt) / 1000)
    void session.playId
      .then((playId) => {
        if (playId === null) return
        return fetch(`http://127.0.0.1:8000/history/${playId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ listened_seconds: listenedSeconds }),
          keepalive: true,
        }).then((response) => {
          if (!response.ok) throw new Error('Could not update play duration')
        })
      })
      .catch(() => setHistoryMessage('Listening time could not be saved.'))
  }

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

  async function generateAIPlaylist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isGeneratingPlaylist) return

    setIsGeneratingPlaylist(true)
    setAiError('')
    try {
      const response = await fetch('http://127.0.0.1:8000/playlists/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: aiPrompt, limit: 20 }),
      })
      const data = (await response.json()) as AIPlaylistResponse
      if (!response.ok) throw new Error(data.detail || 'Could not generate a playlist.')
      setAiSongs(data.songs)
      setAiSearchMethod(data.vector_search)
      if (data.songs.length === 0) setAiError('Scan some music into your library first.')
    } catch (cause) {
      setAiSongs([])
      setAiError(cause instanceof Error ? cause.message : 'Could not generate a playlist.')
    } finally {
      setIsGeneratingPlaylist(false)
    }
  }

  async function buildTasteProfile() {
    setIsBuildingTasteProfile(true)
    setBlendError('')
    try {
      const response = await fetch('http://127.0.0.1:8000/blend/profile', { method: 'POST' })
      const data = (await response.json()) as TasteProfileResponse
      if (!response.ok) throw new Error(data.detail || 'Could not build your taste profile.')
      setLocalTasteProfile(parseTasteProfile(data))
    } catch (cause) {
      setBlendError(cause instanceof Error ? cause.message : 'Could not build your taste profile.')
    } finally {
      setIsBuildingTasteProfile(false)
    }
  }

  function downloadTasteProfile() {
    if (!localTasteProfile) return
    const profile = {
      ...localTasteProfile,
      profile_name: tasteProfileName.trim() || 'My taste',
      created_at: new Date().toISOString(),
    }
    const blob = new Blob([JSON.stringify(profile, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${profile.profile_name.replace(/[^a-z0-9_-]+/gi, '-')}-taste-profile.json`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function importTasteProfile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return

    try {
      if (file.size > 1_000_000) throw new Error('Taste profile file is too large.')
      const parsed: unknown = JSON.parse(await file.text())
      setFriendTasteProfile(parseTasteProfile(parsed))
      setBlendError('')
    } catch (cause) {
      setFriendTasteProfile(null)
      setBlendError(cause instanceof Error ? cause.message : 'This is not a valid taste profile.')
    } finally {
      event.target.value = ''
    }
  }

  const tasteMatchScore = calculateTasteMatch(localTasteProfile, friendTasteProfile)
  const tasteProfileMismatch = Boolean(
    localTasteProfile && friendTasteProfile
    && (localTasteProfile.model !== friendTasteProfile.model
      || localTasteProfile.dimensions !== friendTasteProfile.dimensions),
  )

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
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-lime-300">Personalized discovery</p>
              <h2 className="mt-2 text-2xl font-semibold">AI playlist</h2>
              <p className="mt-2 max-w-xl text-sm leading-6 text-zinc-400">
                Describe a mood, activity, or sound. Recommendations are matched against tags in your local library only.
              </p>
            </div>
            {aiSearchMethod && (
              <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-zinc-500">
                Search: {aiSearchMethod}
              </span>
            )}
          </div>

          <form onSubmit={generateAIPlaylist} className="mt-6 flex flex-col gap-3 sm:flex-row">
            <input
              aria-label="Describe your playlist"
              value={aiPrompt}
              onChange={(event) => setAiPrompt(event.target.value)}
              minLength={3}
              maxLength={500}
              placeholder="e.g. mellow acoustic songs for a rainy evening"
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white outline-none placeholder:text-zinc-600 focus:border-lime-300/50"
            />
            <button
              type="submit"
              disabled={isGeneratingPlaylist || aiPrompt.trim().length < 3}
              className="rounded-xl bg-lime-300 px-5 py-3 text-sm font-semibold text-zinc-950 transition hover:bg-lime-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isGeneratingPlaylist ? 'Finding songs…' : 'Generate'}
            </button>
          </form>

          {aiError && <p role="status" className="mt-4 text-sm text-amber-300">{aiError}</p>}
          {aiSongs.length > 0 && (
            <div className="mt-6">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-zinc-400">{aiSongs.length} matches from your library</p>
                <button
                  type="button"
                  onClick={() => setQueue(aiSongs)}
                  className="rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/[0.06]"
                >
                  Play playlist
                </button>
              </div>
              <div className="grid max-h-72 gap-2 overflow-y-auto">
                {aiSongs.map((song) => (
                  <div
                    key={song.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 rounded-xl bg-black/20 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{song.title}</p>
                      <p className="truncate text-xs text-zinc-500">{song.artist} · {song.album}</p>
                    </div>
                    <span className="text-xs tabular-nums text-zinc-500">{song.similarity.toFixed(2)}</span>
                    <button
                      type="button"
                      onClick={() => addToQueue(song)}
                      className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-400 hover:text-white"
                    >
                      Add
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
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
            onPlay={() => {
              setIsPlaying(true)
              startPlayHistory()
            }}
            onPause={() => {
              setIsPlaying(false)
              finishPlayHistory()
            }}
            onTimeUpdate={(event) => setPlaybackSeconds(event.currentTarget.currentTime)}
            onLoadedMetadata={(event) => setPlaybackDuration(event.currentTarget.duration || currentSong?.duration_seconds || 0)}
            onEnded={() => {
              finishPlayHistory()
              next()
            }}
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
          {historyMessage && <p role="status" className="mt-3 text-center text-xs text-amber-300">{historyMessage}</p>}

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

        <section className="mb-10 overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-violet-950/70 via-zinc-900 to-lime-950/50 p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-lime-300">Your listening year</p>
              <h2 className="mt-2 text-3xl font-semibold">Year Wrapped</h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous year"
                onClick={() => {
                  setWrappedYear((year) => year - 1)
                  setWrappedSlide(0)
                }}
                className="control-button"
              >
                ‹
              </button>
              <span className="min-w-12 text-center text-sm font-medium">{wrappedYear}</span>
              <button
                type="button"
                aria-label="Next year"
                disabled={wrappedYear >= new Date().getFullYear()}
                onClick={() => {
                  setWrappedYear((year) => Math.min(year + 1, new Date().getFullYear()))
                  setWrappedSlide(0)
                }}
                className="control-button"
              >
                ›
              </button>
            </div>
          </div>

          {isLoadingWrapped ? (
            <p className="py-16 text-center text-sm text-zinc-400">Gathering your listening stats…</p>
          ) : !wrappedStats || wrappedStats.total_plays === 0 ? (
            <div className="py-12 text-center">
              <p className="text-lg font-medium">Your year is just getting started.</p>
              <p className="mt-2 text-sm text-zinc-400">Play music and your top tracks, artists, minutes, and genres will show up here.</p>
            </div>
          ) : (
            <>
              <div className="relative mt-8 min-h-64">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={`${wrappedYear}-${wrappedSlide}`}
                    initial={{ opacity: 0, x: 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -24 }}
                    transition={{ duration: 0.25 }}
                    className="flex min-h-64 flex-col justify-center"
                  >
                    {wrappedSlide === 0 && (
                      <div>
                        <p className="text-sm text-zinc-400">In {wrappedYear}, you played music</p>
                        <p className="mt-2 text-6xl font-bold tracking-tight text-lime-300">{wrappedStats.total_plays.toLocaleString()}</p>
                        <p className="mt-2 text-xl">times</p>
                        <p className="mt-6 text-sm text-zinc-400">That adds up to {wrappedStats.total_minutes.toLocaleString()} minutes of listening.</p>
                      </div>
                    )}
                    {wrappedSlide === 1 && (
                      <WrappedList title="Your most-played songs" rows={wrappedStats.top_songs.map((item) => ({
                        title: item.title,
                        subtitle: item.artist,
                        plays: item.plays,
                      }))} />
                    )}
                    {wrappedSlide === 2 && (
                      <WrappedList title="Artists in heavy rotation" rows={wrappedStats.top_artists.map((item) => ({
                        title: item.artist,
                        subtitle: 'artist',
                        plays: item.plays,
                      }))} />
                    )}
                    {wrappedSlide === 3 && (
                      <WrappedList title="Your top genres" rows={wrappedStats.top_genres.map((item) => ({
                        title: item.genre,
                        subtitle: 'genre',
                        plays: item.plays,
                      }))} />
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-4">
                <button
                  type="button"
                  onClick={() => setWrappedSlide((slide) => (slide + 3) % 4)}
                  className="text-sm text-zinc-400 hover:text-white"
                >
                  Previous
                </button>
                <span className="text-xs tabular-nums text-zinc-500">{wrappedSlide + 1} / 4</span>
                <button
                  type="button"
                  onClick={() => setWrappedSlide((slide) => (slide + 1) % 4)}
                  className="text-sm font-medium text-lime-300 hover:text-lime-200"
                >
                  Next
                </button>
              </div>
            </>
          )}
        </section>

        <section className="mb-10 rounded-3xl border border-white/10 bg-gradient-to-br from-lime-950/50 via-zinc-900 to-cyan-950/40 p-6 sm:p-8">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-lime-300">Your music, compared</p>
            <h2 className="mt-2 text-3xl font-semibold">Blend</h2>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-zinc-400">
              Build a taste vector from your library, export it, and compare it with a friend’s file. The profile shares no song names or paths; no account or server is used.
            </p>
            <p className="mt-2 text-xs text-zinc-500">
              Score is cosine similarity scaled from 0 to 100. Both profiles need the same embedding model.
            </p>
          </div>

          <div className="mt-6 grid gap-6 md:grid-cols-2">
            <div className="rounded-2xl bg-black/20 p-5">
              <label htmlFor="taste-profile-name" className="text-sm font-medium">Profile name</label>
              <input
                id="taste-profile-name"
                value={tasteProfileName}
                onChange={(event) => setTasteProfileName(event.target.value)}
                maxLength={60}
                className="mt-2 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-lime-300/50"
              />
              <button
                type="button"
                onClick={buildTasteProfile}
                disabled={isBuildingTasteProfile || songs.length === 0}
                className="mt-4 w-full rounded-xl bg-lime-300 px-4 py-3 text-sm font-semibold text-zinc-950 hover:bg-lime-200 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isBuildingTasteProfile ? 'Building your profile…' : 'Build my taste profile'}
              </button>
              {localTasteProfile && (
                <div className="mt-4">
                  <p className="text-xs text-zinc-400">
                    Profile built from {localTasteProfile.song_count} library songs.
                  </p>
                  <button
                    type="button"
                    onClick={downloadTasteProfile}
                    className="mt-3 rounded-lg border border-white/15 px-3 py-2 text-xs font-medium hover:bg-white/[0.06]"
                  >
                    Export profile file
                  </button>
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-black/20 p-5">
              <p className="text-sm font-medium">Compare with a friend</p>
              <label className="mt-4 inline-flex cursor-pointer rounded-lg border border-white/15 px-3 py-2 text-xs font-medium hover:bg-white/[0.06]">
                Import taste profile
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={importTasteProfile}
                  className="sr-only"
                />
              </label>
              {friendTasteProfile && (
                <p className="mt-3 text-xs text-zinc-400">
                  Imported {friendTasteProfile.profile_name || 'friend’s profile'} · {friendTasteProfile.song_count} songs
                </p>
              )}
              {tasteProfileMismatch ? (
                <p role="status" className="mt-4 text-sm text-amber-300">
                  These profiles use different embedding models and can’t be compared.
                </p>
              ) : tasteMatchScore !== null ? (
                <div className="mt-4 flex items-end gap-2">
                  <span className="text-5xl font-bold tracking-tight text-lime-300">{tasteMatchScore}</span>
                  <span className="pb-1 text-sm text-zinc-400">/ 100 taste match</span>
                </div>
              ) : (
                <p className="mt-4 text-xs leading-5 text-zinc-500">
                  Build your profile and import a friend’s JSON profile to see your match score.
                </p>
              )}
            </div>
          </div>
          {blendError && <p role="status" className="mt-4 text-sm text-amber-300">{blendError}</p>}
        </section>

        <footer className="border-t border-white/10 py-5 text-xs text-zinc-600">
          Stage 8 of 8 · Blend and taste match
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

function WrappedList({
  title,
  rows,
}: {
  title: string
  rows: { title: string; subtitle: string; plays: number }[]
}) {
  return (
    <div>
      <h3 className="mb-5 text-2xl font-semibold">{title}</h3>
      {rows.length > 0 ? (
        <ol className="grid gap-2">
          {rows.map((row, index) => (
            <li
              key={`${row.title}-${index}`}
              className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-black/20 px-4 py-3"
            >
              <span className="text-sm font-semibold text-lime-300">{index + 1}</span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{row.title}</span>
                <span className="block truncate text-xs text-zinc-500">{row.subtitle}</span>
              </span>
              <span className="text-xs tabular-nums text-zinc-400">{row.plays} plays</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-zinc-400">No listening data for this list yet.</p>
      )}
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

interface RecommendedSong extends LibrarySong {
  similarity: number
}

interface TasteProfile {
  format: 'local-music-taste-profile'
  format_version: 1
  model: string
  dimensions: number
  song_count: number
  vector: number[]
  profile_name?: string
  created_at?: string
}

interface TasteProfileResponse extends Partial<TasteProfile> {
  detail?: string
}

interface AIPlaylistResponse {
  detail?: string
  model?: string
  vector_search: string
  songs: RecommendedSong[]
}

interface WrappedStats {
  year: number
  total_plays: number
  total_minutes: number
  top_songs: { id: number; title: string; artist: string; plays: number }[]
  top_artists: { artist: string; plays: number }[]
  top_genres: { genre: string; plays: number }[]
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

function parseTasteProfile(value: unknown): TasteProfile {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('This is not a valid taste profile.')
  }
  const profile = value as Record<string, unknown>
  const dimensions = profile.dimensions
  const songCount = profile.song_count
  const rawVector = profile.vector
  if (
    profile.format !== 'local-music-taste-profile'
    || profile.format_version !== 1
    || typeof profile.model !== 'string'
    || typeof dimensions !== 'number'
    || !Number.isInteger(dimensions)
    || dimensions < 1
    || dimensions > 4096
    || typeof songCount !== 'number'
    || !Number.isInteger(songCount)
    || songCount < 1
    || !Array.isArray(rawVector)
    || rawVector.length !== dimensions
  ) {
    throw new Error('This is not a supported taste profile.')
  }
  const vector = rawVector.filter(
    (item): item is number => typeof item === 'number' && Number.isFinite(item),
  )
  if (vector.length !== rawVector.length || vector.every((item) => item === 0)) {
    throw new Error('Taste profile contains an invalid vector.')
  }
  return {
    format: 'local-music-taste-profile',
    format_version: 1,
    model: profile.model,
    dimensions,
    song_count: songCount,
    vector,
    ...(typeof profile.profile_name === 'string' ? { profile_name: profile.profile_name } : {}),
    ...(typeof profile.created_at === 'string' ? { created_at: profile.created_at } : {}),
  }
}

function calculateTasteMatch(
  first: TasteProfile | null,
  second: TasteProfile | null,
): number | null {
  if (
    !first
    || !second
    || first.model !== second.model
    || first.dimensions !== second.dimensions
    || first.vector.length !== second.vector.length
  ) {
    return null
  }
  const dot = first.vector.reduce((sum, value, index) => sum + value * second.vector[index], 0)
  const firstNorm = Math.sqrt(first.vector.reduce((sum, value) => sum + value * value, 0))
  const secondNorm = Math.sqrt(second.vector.reduce((sum, value) => sum + value * value, 0))
  if (firstNorm === 0 || secondNorm === 0) return null
  const cosine = dot / (firstNorm * secondNorm)
  return Math.round(Math.max(0, Math.min(1, cosine)) * 100)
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
