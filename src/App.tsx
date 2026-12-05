import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type SyntheticEvent } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AudioDeckController } from './audio/AudioDeckController'
import { peekNextIndex, usePlayerStore, type RepeatMode, type QueueSong } from './store/player'

const coverColors = ['cover-blue', 'cover-rose', 'cover-teal', 'cover-orange', 'cover-sand', 'cover-violet']
const genreColors = ['genre-blue', 'genre-sand', 'genre-orange', 'genre-teal', 'genre-rose', 'genre-violet']

interface LibrarySong {
  id: number
  path: string
  title: string
  artist: string
  album: string
  genre?: string
  duration_seconds: number
}

interface Track extends LibrarySong {
  title: string
  artist: string
  length: string
  initials: string
  color: string
  genre: string
}

interface GenreOption {
  name: string
  color: string
  count: number
}

interface Playlist {
  id: number
  name: string
  description: string
  songs: LibrarySong[]
}

type View = 'home' | 'artist' | 'folder' | 'genres' | 'recent' | 'favorites' | 'playlist' | 'ai' | 'wrapped' | 'blend'

interface RecommendedSong extends LibrarySong {
  similarity: number
}

interface AIPlaylistResponse {
  detail?: string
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

interface LyricsResult {
  synced_lyrics: string | null
  plain_lyrics: string | null
  source: string
}

interface LyricLine {
  time: number
  text: string
}

interface MusicFolderSettings {
  folders: string[]
  setupPrompted: boolean
  error: string | null
}

const MUSIC_FOLDER_SETTINGS_KEY = 'groovy.music-folders'
const PLAYBACK_STATE_KEY = 'groovy.playback-state'

interface SavedPlaybackState {
  queue: QueueSong[]
  currentIndex: number
  positionSeconds: number
  wasPlaying: boolean
  lastSong: QueueSong | null
}

interface PendingPlaybackRestore {
  songId: number
  positionSeconds: number
  wasPlaying: boolean
}

function isQueueSong(value: unknown): value is QueueSong {
  if (!value || typeof value !== 'object') return false
  const song = value as Record<string, unknown>
  return typeof song.id === 'number'
    && Number.isInteger(song.id)
    && typeof song.path === 'string'
    && typeof song.title === 'string'
    && typeof song.artist === 'string'
    && typeof song.album === 'string'
    && typeof song.duration_seconds === 'number'
    && Number.isFinite(song.duration_seconds)
}

function readSavedPlaybackState(): SavedPlaybackState | null {
  const serialized = window.localStorage.getItem(PLAYBACK_STATE_KEY)
  if (!serialized) return null

  const value: unknown = JSON.parse(serialized)
  if (!value || typeof value !== 'object') return null
  const saved = value as Record<string, unknown>
  if (
    !Array.isArray(saved.queue)
    || !saved.queue.every(isQueueSong)
    || !Number.isInteger(saved.currentIndex)
    || (saved.currentIndex as number) < -1
    || (saved.currentIndex as number) >= saved.queue.length && saved.queue.length > 0
    || typeof saved.positionSeconds !== 'number'
    || !Number.isFinite(saved.positionSeconds)
    || saved.positionSeconds < 0
    || typeof saved.wasPlaying !== 'boolean'
    || saved.lastSong !== null && !isQueueSong(saved.lastSong)
  ) {
    return null
  }

  return {
    queue: saved.queue,
    currentIndex: saved.currentIndex as number,
    positionSeconds: saved.positionSeconds,
    wasPlaying: saved.wasPlaying,
    lastSong: saved.lastSong,
  }
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function loadMusicFolderSettings(): MusicFolderSettings {
  try {
    const saved = window.localStorage.getItem(MUSIC_FOLDER_SETTINGS_KEY)
    if (!saved) return { folders: [], setupPrompted: false, error: null }

    const parsed: unknown = JSON.parse(saved)
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !('folders' in parsed) ||
      !isStringArray(parsed.folders) ||
      !('setupPrompted' in parsed) ||
      typeof parsed.setupPrompted !== 'boolean'
    ) {
      throw new Error('Saved music-folder settings have an unexpected format.')
    }

    return { folders: parsed.folders, setupPrompted: parsed.setupPrompted, error: null }
  } catch {
    return {
      folders: [],
      setupPrompted: true,
      error: 'Saved music folders could not be loaded. Add your folders again.',
    }
  }
}

function App() {
  const [view, setView] = useState<View>('home')
  const [activeArtist, setActiveArtist] = useState('')
  const [selectedGenre, setSelectedGenre] = useState<string | null>(null)
  const [favoriteTitles, setFavoriteTitles] = useState<string[]>([])
  const [recentTitles, setRecentTitles] = useState<string[]>([])
  const [playlists, setPlaylists] = useState<Playlist[]>([])
  const [playlistMessage, setPlaylistMessage] = useState('')
  const [selectedPlaylist, setSelectedPlaylist] = useState('')
  const [isCreatePlaylistOpen, setIsCreatePlaylistOpen] = useState(false)
  const [playlistDraft, setPlaylistDraft] = useState('')
  const [search, setSearch] = useState('')
  const [musicFolderSettings, setMusicFolderSettings] = useState(loadMusicFolderSettings)
  const [isChoosingFolder, setIsChoosingFolder] = useState(false)
  const [librarySongs, setLibrarySongs] = useState<LibrarySong[]>([])
  const [libraryMessage, setLibraryMessage] = useState('Loading your local library…')
  const [isScanningFolder, setIsScanningFolder] = useState(false)
  const [historyMessage, setHistoryMessage] = useState('')
  const [playbackSeconds, setPlaybackSeconds] = useState(0)
  const [playbackDuration, setPlaybackDuration] = useState(0)
  const [isPlaybackRestored, setIsPlaybackRestored] = useState(false)
  const [volume, setVolume] = useState(0.65)
  const [lyrics, setLyrics] = useState<LyricsResult | null>(null)
  const [isLoadingLyrics, setIsLoadingLyrics] = useState(false)
  const [isLyricsOpen, setIsLyricsOpen] = useState(false)
  const [isQueueOpen, setIsQueueOpen] = useState(false)
  const [wrappedYear, setWrappedYear] = useState(new Date().getFullYear())
  const [wrappedStats, setWrappedStats] = useState<WrappedStats | null>(null)
  const [wrappedSlide, setWrappedSlide] = useState(0)
  const [isLoadingWrapped, setIsLoadingWrapped] = useState(false)
  const [wrappedError, setWrappedError] = useState('')
  const [aiPrompt, setAiPrompt] = useState('')
  const [aiSongs, setAiSongs] = useState<RecommendedSong[]>([])
  const [aiError, setAiError] = useState('')
  const [aiSavedPlaylistName, setAiSavedPlaylistName] = useState('')
  const [aiSearchMethod, setAiSearchMethod] = useState('')
  const [isGeneratingPlaylist, setIsGeneratingPlaylist] = useState(false)
  const [tasteProfileName, setTasteProfileName] = useState('My taste')
  const [localTasteProfile, setLocalTasteProfile] = useState<TasteProfile | null>(null)
  const [friendTasteProfile, setFriendTasteProfile] = useState<TasteProfile | null>(null)
  const [isBuildingTasteProfile, setIsBuildingTasteProfile] = useState(false)
  const [blendError, setBlendError] = useState('')
  const searchInputRef = useRef<HTMLInputElement>(null)
  const isChoosingFolderRef = useRef(false)
  const audioRef = useRef<HTMLAudioElement>(null)
  const secondAudioRef = useRef<HTMLAudioElement>(null)
  const audioControllerRef = useRef<AudioDeckController | null>(null)
  const failedPlaybackSongIdsRef = useRef(new Set<number>())
  const playSessionRef = useRef<{ startedAt: number; playId: Promise<number | null> } | null>(null)
  const lastPlayedSongRef = useRef<QueueSong | null>(null)
  const playbackSecondsRef = useRef(0)
  const lastPlaybackSaveAtRef = useRef(0)
  const pendingPlaybackRestoreRef = useRef<PendingPlaybackRestore | null>(null)
  const isPlaybackRestoredRef = useRef(false)
  const isAppUnloadingRef = useRef(false)
  const storageErrorShownRef = useRef(false)
  const {
    queue,
    currentIndex,
    isPlaying,
    shuffle,
    repeatMode,
    shuffleBag,
    shuffleFuture,
    setQueue,
    addToQueue,
    clearQueue,
    playAt,
    toggleShuffle,
    cycleRepeatMode,
    next,
    previous,
    setIsPlaying,
  } = usePlayerStore()
  const currentSong = currentIndex >= 0 ? queue[currentIndex] : null

  function getAudioController(): AudioDeckController | null {
    if (audioControllerRef.current) return audioControllerRef.current
    const firstDeck = audioRef.current
    const secondDeck = secondAudioRef.current
    if (!firstDeck || !secondDeck) return null

    try {
      audioControllerRef.current = new AudioDeckController([firstDeck, secondDeck])
      return audioControllerRef.current
    } catch (cause) {
      setHistoryMessage(cause instanceof Error ? `Web Audio could not start: ${cause.message}` : 'Web Audio could not start.')
      return null
    }
  }

  function getActiveAudio(): HTMLAudioElement | null {
    return audioControllerRef.current?.activeAudio ?? audioRef.current
  }

  function getSongAudioUrl(song: QueueSong): string {
    return `http://127.0.0.1:8000/audio/${song.id}`
  }

  function persistPlaybackState(force = false) {
    if (!isPlaybackRestoredRef.current || pendingPlaybackRestoreRef.current) return
    const now = Date.now()
    if (!force && now - lastPlaybackSaveAtRef.current < 1000) return

    const player = usePlayerStore.getState()
    const activeSong = player.queue[player.currentIndex] ?? null
    const lastSong = activeSong ?? lastPlayedSongRef.current
    if (!lastSong) return

    const audio = getActiveAudio()
    const audioMatchesSong = Boolean(
      activeSong && audio?.getAttribute('src') === getSongAudioUrl(activeSong),
    )
    const positionSeconds = activeSong
      ? audioMatchesSong && audio && Number.isFinite(audio.currentTime)
        ? audio.currentTime
        : audioMatchesSong ? playbackSecondsRef.current : 0
      : playbackSecondsRef.current
    const saved: SavedPlaybackState = {
      queue: player.queue,
      currentIndex: activeSong ? player.currentIndex : -1,
      positionSeconds: Math.max(0, positionSeconds),
      wasPlaying: Boolean(activeSong && player.isPlaying),
      lastSong,
    }

    try {
      window.localStorage.setItem(PLAYBACK_STATE_KEY, JSON.stringify(saved))
      lastPlaybackSaveAtRef.current = now
      storageErrorShownRef.current = false
    } catch {
      if (!storageErrorShownRef.current) {
        setHistoryMessage('Playback position could not be saved in this app profile.')
        storageErrorShownRef.current = true
      }
    }
  }

  function restorePendingPlayback(audio: HTMLAudioElement, song: QueueSong): boolean {
    const pending = pendingPlaybackRestoreRef.current
    if (!pending || pending.songId !== song.id) return false

    const duration = audio.duration
    const restoredSeconds = Number.isFinite(duration) && duration > 0
      ? Math.min(pending.positionSeconds, duration)
      : pending.positionSeconds
    audio.currentTime = restoredSeconds
    playbackSecondsRef.current = restoredSeconds
    setPlaybackSeconds(restoredSeconds)
    if (Number.isFinite(duration) && duration > 0) setPlaybackDuration(duration)
    pendingPlaybackRestoreRef.current = null

    if (pending.wasPlaying) {
      const controller = audioControllerRef.current
      void (controller ? controller.playActive() : audio.play()).catch((cause) => {
        handlePlaybackStartFailure(song, audio, cause)
      })
    } else {
      audioControllerRef.current?.pause()
      audio.pause()
      setIsPlaying(false)
    }
    persistPlaybackState(true)
    return true
  }

  async function loadPlaylists(): Promise<void> {
    const response = await fetch('http://127.0.0.1:8000/playlists')
    const data = (await response.json()) as { detail?: string; playlists?: Playlist[] }
    if (!response.ok) throw new Error(data.detail || 'Could not load your playlists.')
    if (!Array.isArray(data.playlists)) throw new Error('The library returned an invalid playlist list.')
    setPlaylists(data.playlists)
  }

  function uniquePlaylistName(baseName: string): string {
    const base = baseName.trim() || 'AI playlist'
    const taken = new Set(playlists.map((playlist) => playlist.name.toLowerCase()))
    if (!taken.has(base.toLowerCase())) return base
    let suffix = 2
    while (taken.has(`${base} ${suffix}`.toLowerCase())) suffix += 1
    return `${base} ${suffix}`
  }

  async function persistPlaylistSongs(playlistId: number, songs: LibrarySong[]): Promise<void> {
    for (const song of songs) {
      const response = await fetch(`http://127.0.0.1:8000/playlists/${playlistId}/songs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ song_id: song.id }),
      })
      if (!response.ok && response.status !== 409) {
        const data = (await response.json()) as { detail?: string }
        throw new Error(data.detail || 'Could not save songs to this playlist.')
      }
    }
  }

  useEffect(() => {
    let cancelled = false

    async function initializeLibrary() {
      const songs = await loadLibrarySongs()
      if (cancelled) return

      try {
        const saved = readSavedPlaybackState()
        if (saved) {
          const byId = new Map(songs?.map((song) => [song.id, song]) ?? [])
          const byPath = new Map(songs?.map((song) => [song.path.toLowerCase(), song]) ?? [])
          const restoredEntries = saved.queue
            .map((song, originalIndex) => ({
              song: byId.get(song.id) ?? byPath.get(song.path.toLowerCase()),
              originalIndex,
            }))
            .filter((entry): entry is { song: LibrarySong; originalIndex: number } => Boolean(entry.song))
          let restoredQueue: QueueSong[] = restoredEntries.map((entry) => entry.song)
          let restoredIndex = restoredEntries.findIndex((entry) => entry.originalIndex === saved.currentIndex)
          const savedLastSong = saved.lastSong
            ? byId.get(saved.lastSong.id) ?? byPath.get(saved.lastSong.path.toLowerCase()) ?? saved.lastSong
            : null
          let restoredSeconds = saved.positionSeconds
          let shouldResume = saved.wasPlaying

          if (restoredIndex < 0 && savedLastSong) {
            const hadCurrentTrack = saved.currentIndex >= 0
            restoredQueue = [savedLastSong]
            restoredIndex = 0
            restoredSeconds = hadCurrentTrack ? 0 : saved.positionSeconds
            shouldResume = false
          } else if (restoredIndex < 0 && restoredQueue.length > 0) {
            restoredIndex = 0
            restoredSeconds = 0
            shouldResume = false
          }

          if (restoredIndex >= 0) {
            const restoredSong = restoredQueue[restoredIndex]
            lastPlayedSongRef.current = restoredSong
            playbackSecondsRef.current = restoredSeconds
            setPlaybackSeconds(restoredSeconds)
            pendingPlaybackRestoreRef.current = {
              songId: restoredSong.id,
              positionSeconds: restoredSeconds,
              wasPlaying: shouldResume,
            }
            setQueue(restoredQueue)
            playAt(restoredIndex)
          } else if (savedLastSong) {
            lastPlayedSongRef.current = savedLastSong
            setQueue([savedLastSong])
            playAt(0)
          }
        }
      } catch {
        setHistoryMessage('The last playback session could not be restored.')
      }
      isPlaybackRestoredRef.current = true
      setIsPlaybackRestored(true)

      for (const folder of musicFolderSettings.folders) {
        if (cancelled) return
        await scanMusicFolder(folder)
      }

      try {
        await loadPlaylists()
      } catch (cause) {
        if (!cancelled) {
          setPlaylistMessage(cause instanceof Error ? cause.message : 'Could not load your playlists.')
        }
      }
    }

    void initializeLibrary()
    void loadPlaylists().catch((cause) => {
      setPlaylistMessage(cause instanceof Error ? cause.message : 'Could not load your playlists.')
    })
    return () => {
      cancelled = true
      finishPlayHistory()
      audioControllerRef.current?.dispose()
    }
  }, [])

  useEffect(() => {
    function saveBeforeUnload() {
      isAppUnloadingRef.current = true
      persistPlaybackState(true)
    }

    window.addEventListener('beforeunload', saveBeforeUnload)
    window.addEventListener('pagehide', saveBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', saveBeforeUnload)
      window.removeEventListener('pagehide', saveBeforeUnload)
    }
  }, [])

  useEffect(() => {
    if (!isPlaybackRestored || isAppUnloadingRef.current) return
    if (currentSong) lastPlayedSongRef.current = currentSong
    persistPlaybackState(true)
  }, [isPlaybackRestored, queue, currentIndex, currentSong?.id, isPlaying])

  useEffect(() => {
    if (!isPlaybackRestored) return
    if (!currentSong) {
      audioControllerRef.current?.pause()
      audioRef.current?.pause()
      setIsPlaying(false)
      return
    }

    const audio = getActiveAudio()
    if (!audio) return
    const controller = getAudioController()
    const sourceChanged = controller
      ? controller.setCurrentSource(getSongAudioUrl(currentSong))
      : audio.getAttribute('src') !== getSongAudioUrl(currentSong)
    if (!controller && sourceChanged) {
      audio.src = getSongAudioUrl(currentSong)
      audio.load()
    }
    const upcomingIndex = peekNextIndex(usePlayerStore.getState())
    const nextSong = upcomingIndex >= 0 ? queue[upcomingIndex] : null
    controller?.preloadNext(nextSong && nextSong.id !== currentSong.id ? getSongAudioUrl(nextSong) : null)
    const currentSeconds = sourceChanged ? 0 : audio.currentTime
    playbackSecondsRef.current = Number.isFinite(currentSeconds) ? currentSeconds : 0
    setPlaybackSeconds(playbackSecondsRef.current)
    const mediaDuration = audio.duration
    const songDuration = currentSong.duration_seconds
    setPlaybackDuration(
      !sourceChanged && Number.isFinite(mediaDuration) && mediaDuration > 0
        ? mediaDuration
        : Number.isFinite(songDuration) && songDuration > 0 ? songDuration : 0,
    )

    const pendingRestore = pendingPlaybackRestoreRef.current
    if (pendingRestore?.songId === currentSong.id) {
      if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) {
        restorePendingPlayback(audio, currentSong)
      } else {
        const onMetadata = () => restorePendingPlayback(audio, currentSong)
        audio.addEventListener('loadedmetadata', onMetadata, { once: true })
        return () => audio.removeEventListener('loadedmetadata', onMetadata)
      }
      return
    }

    void (controller ? controller.playActive() : audio.play()).catch((cause) => {
      handlePlaybackStartFailure(currentSong, audio, cause)
    })
  }, [currentIndex, currentSong?.id, isPlaybackRestored, setIsPlaying])

  useEffect(() => {
    if (!currentSong) return
    const controller = audioControllerRef.current
    if (!controller) return
    const upcomingIndex = peekNextIndex(usePlayerStore.getState())
    const nextSong = upcomingIndex >= 0 ? queue[upcomingIndex] : null
    controller.preloadNext(nextSong && nextSong.id !== currentSong.id ? getSongAudioUrl(nextSong) : null)
  }, [currentIndex, currentSong?.id, queue, shuffle, repeatMode, shuffleBag, shuffleFuture])

  useEffect(() => {
    for (const audio of [audioRef.current, secondAudioRef.current]) {
      if (audio) audio.volume = volume
    }
  }, [volume])

  useEffect(() => {
    if (!currentSong) {
      setLyrics(null)
      return
    }

    let active = true
    setLyrics(null)
    setIsLoadingLyrics(true)
    void fetch(`http://127.0.0.1:8000/lyrics/${currentSong.id}`)
      .then(async (response) => {
        if (!response.ok) throw new Error('Lyrics unavailable')
        return (await response.json()) as LyricsResult
      })
      .then((result) => {
        if (active) setLyrics(result)
      })
      .catch(() => {
        if (active) setLyrics(null)
      })
      .finally(() => {
        if (active) setIsLoadingLyrics(false)
      })
    return () => {
      active = false
    }
  }, [currentSong?.id])

  useEffect(() => {
    if (view !== 'wrapped') return
    let active = true
    setIsLoadingWrapped(true)
    setWrappedError('')
    void fetch(`http://127.0.0.1:8000/wrapped/${wrappedYear}`)
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load Year Wrapped.')
        return (await response.json()) as WrappedStats
      })
      .then((stats) => {
        if (active) setWrappedStats(stats)
      })
      .catch((cause) => {
        if (active) {
          setWrappedStats(null)
          setWrappedError(cause instanceof Error ? cause.message : 'Could not load Year Wrapped.')
        }
      })
      .finally(() => {
        if (active) setIsLoadingWrapped(false)
      })
    return () => {
      active = false
    }
  }, [view, wrappedYear])

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchInputRef.current?.focus()
      }
    }

    window.addEventListener('keydown', focusSearch)
    return () => window.removeEventListener('keydown', focusSearch)
  }, [])

  async function loadLibrarySongs(): Promise<LibrarySong[] | null> {
    try {
      const response = await fetch('http://127.0.0.1:8000/songs')
      if (!response.ok) throw new Error('Could not read the song library.')
      const data = (await response.json()) as { songs: LibrarySong[]; unavailable_count?: number }
      if (!Array.isArray(data.songs)) throw new Error('The library returned an invalid song list.')
      setLibrarySongs(data.songs)
      const unavailableCount = data.unavailable_count ?? 0
      const unavailableMessage = unavailableCount > 0
        ? ` · ${unavailableCount} saved tracks are missing; rescan their folders`
        : ''
      setLibraryMessage(`${data.songs.length} songs in your library${unavailableMessage}`)
      return data.songs
    } catch {
      setLibraryMessage('Library backend is not running.')
      return null
    }
  }

  async function scanMusicFolder(folder: string) {
    setIsScanningFolder(true)
    setLibraryMessage(`Scanning ${folder}…`)
    try {
      const response = await fetch('http://127.0.0.1:8000/library/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder }),
      })
      const data = (await response.json()) as {
        detail?: string
        found?: number
        duplicates_removed?: number
        unavailable_count?: number
        songs?: LibrarySong[]
      }
      if (!response.ok) throw new Error(data.detail || 'Could not scan this folder.')
      if (!data.songs || data.found === undefined) throw new Error('The library returned an invalid scan result.')
      setLibrarySongs(data.songs)
      const duplicatesRemoved = data.duplicates_removed ?? 0
      const duplicateMessage = duplicatesRemoved === 1
        ? ' · removed 1 duplicate'
        : duplicatesRemoved > 1
          ? ` · removed ${duplicatesRemoved} duplicates`
          : ''
      const unavailableCount = data.unavailable_count ?? 0
      const unavailableMessage = unavailableCount > 0
        ? ` · ${unavailableCount} saved tracks are missing; rescan their folders`
        : ''
      setLibraryMessage(`Scanned ${data.found} music files in this folder${duplicateMessage}${unavailableMessage}`)
      await loadPlaylists().catch(() => undefined)
    } catch (cause) {
      setLibraryMessage(cause instanceof Error ? cause.message : 'Could not scan this folder.')
    } finally {
      setIsScanningFolder(false)
    }
  }

  function startPlayHistory(song: QueueSong | null = currentSong) {
    if (!song || playSessionRef.current) return
    const songId = song.id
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
    setHistoryMessage((message) => message.startsWith('Skipped ') ? message : '')
    setRecentTitles((current) => [song.title, ...current.filter((title) => title !== song.title)].slice(0, 20))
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

  async function togglePlayback() {
    const audio = getActiveAudio()
    if (!audio || !currentSong) return
    if (audio.paused) {
      try {
        const controller = getAudioController()
        failedPlaybackSongIdsRef.current.delete(currentSong.id)
        await (controller ? controller.playActive() : audio.play())
      } catch (cause) {
        handlePlaybackStartFailure(currentSong, audio, cause)
      }
    } else {
      const controller = audioControllerRef.current
      if (controller) controller.pause()
      else audio.pause()
    }
  }

  function skipToNext() {
    failedPlaybackSongIdsRef.current.clear()
    setHistoryMessage('')
    next()
  }

  function skipToPrevious() {
    failedPlaybackSongIdsRef.current.clear()
    setHistoryMessage('')
    previous()
  }

  function startQueue(songs: LibrarySong[]) {
    failedPlaybackSongIdsRef.current.clear()
    setHistoryMessage('')
    setQueue(songs)
  }

  function playFromList(songs: LibrarySong[], selectedSong: LibrarySong) {
    const selectedIndex = songs.findIndex((song) => song.id === selectedSong.id)
    const queue = selectedIndex < 0
      ? [selectedSong, ...songs]
      : [...songs.slice(selectedIndex), ...songs.slice(0, selectedIndex)]
    startQueue(queue)
  }

  function playQueueAt(index: number) {
    const song = queue[index]
    if (song) failedPlaybackSongIdsRef.current.delete(song.id)
    setHistoryMessage('')
    playAt(index)
  }

  function handlePlaybackStartFailure(song: QueueSong, audio: HTMLAudioElement, cause: unknown) {
    const state = usePlayerStore.getState()
    if (state.queue[state.currentIndex]?.id !== song.id) return

    const message = getAudioPlaybackStartError(cause, audio)
    setIsPlaying(false)
    finishPlayHistory()
    const isMediaFailure = Boolean(audio.error)
      || (cause instanceof DOMException && cause.name === 'NotSupportedError')
    if (!isMediaFailure) {
      setHistoryMessage(message)
      return
    }

    failedPlaybackSongIdsRef.current.add(song.id)
    for (let offset = 1; offset < state.queue.length; offset += 1) {
      const candidateIndex = (state.currentIndex + offset) % state.queue.length
      const candidate = state.queue[candidateIndex]
      if (failedPlaybackSongIdsRef.current.has(candidate.id)) continue

      setHistoryMessage(`Skipped ${song.title}: ${message}`)
      playAt(candidateIndex)
      return
    }

    setHistoryMessage(`No playable tracks remain in the queue. ${message}`)
  }

  function handleAudioTimeUpdate(event: SyntheticEvent<HTMLAudioElement>) {
    const audio = event.currentTarget
    const controller = audioControllerRef.current
    if (controller && !controller.isActive(audio)) return
    if (!Number.isFinite(audio.currentTime)) return
    playbackSecondsRef.current = audio.currentTime
    setPlaybackSeconds(audio.currentTime)
    persistPlaybackState()
  }

  async function generateAIPlaylist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isGeneratingPlaylist) return

    setIsGeneratingPlaylist(true)
    setAiError('')
    setAiSavedPlaylistName('')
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
      if (data.songs.length === 0) {
        setAiError('Scan some music into your library first.')
        return
      }

      const name = uniquePlaylistName(aiPrompt.trim())
      const created = await fetch('http://127.0.0.1:8000/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description: `AI playlist: ${aiPrompt.trim()}` }),
      })
      const createdData = (await created.json()) as { detail?: string; playlist?: Playlist }
      if (!created.ok || !createdData.playlist) {
        throw new Error(createdData.detail || 'Could not save this playlist.')
      }
      await persistPlaylistSongs(createdData.playlist.id, data.songs)
      await loadPlaylists()
      setSelectedPlaylist(name)
      setAiSavedPlaylistName(name)
    } catch (cause) {
      setAiSongs([])
      setAiSavedPlaylistName('')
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

  function showArtist(name: string) {
    setSearch('')
    setActiveArtist(name)
    setView('artist')
  }

  function navigateTo(nextView: View) {
    setSearch('')
    setView(nextView)
  }

  function saveMusicFolderSettings(folders: string[], setupPrompted: boolean): boolean {
    try {
      window.localStorage.setItem(
        MUSIC_FOLDER_SETTINGS_KEY,
        JSON.stringify({ folders, setupPrompted }),
      )
      setMusicFolderSettings({ folders, setupPrompted, error: null })
      return true
    } catch {
      setMusicFolderSettings({
        folders,
        setupPrompted,
        error: 'Could not save music folders. Check this app’s local storage and try again.',
      })
      return false
    }
  }

  async function addMusicFolder(isInitialPrompt = false) {
    if (isChoosingFolderRef.current) return
    isChoosingFolderRef.current = true
    setIsChoosingFolder(true)

    if (isInitialPrompt) {
      saveMusicFolderSettings(musicFolderSettings.folders, true)
    }

    try {
      if (!window.electronAPI) {
        setMusicFolderSettings((current) => ({
          ...current,
          error: 'Choosing music folders is available in the desktop app.',
        }))
        return
      }

      const selectedFolder = await window.electronAPI.chooseMusicFolder()
      if (!selectedFolder) return

      const normalizePath = (folder: string) => folder.replace(/[\\/]+$/, '').toLowerCase()
      if (musicFolderSettings.folders.some((folder) => normalizePath(folder) === normalizePath(selectedFolder))) {
        setMusicFolderSettings((current) => ({
          ...current,
          error: 'That music folder is already in your library.',
        }))
        return
      }

      if (saveMusicFolderSettings([...musicFolderSettings.folders, selectedFolder], true)) {
        await scanMusicFolder(selectedFolder)
      }
    } catch (cause) {
      setMusicFolderSettings((current) => ({
        ...current,
        error: cause instanceof Error ? `Could not choose a music folder: ${cause.message}` : 'Could not choose a music folder.',
      }))
    } finally {
      isChoosingFolderRef.current = false
      setIsChoosingFolder(false)
    }
  }

  function openLocalLibrary() {
    navigateTo('folder')
    if (!musicFolderSettings.setupPrompted && musicFolderSettings.folders.length === 0) {
      void addMusicFolder(true)
    }
  }

  function removeMusicFolder(folderToRemove: string) {
    const folders = musicFolderSettings.folders.filter((folder) => folder !== folderToRemove)
    saveMusicFolderSettings(folders, true)
  }

  async function addTrackToPlaylist(track: Track) {
    const playlist = playlists.find((item) => item.name === selectedPlaylist)
    if (!playlist) return

    try {
      const response = await fetch(`http://127.0.0.1:8000/playlists/${playlist.id}/songs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ song_id: track.id }),
      })
      const data = (await response.json()) as { detail?: string }
      if (!response.ok) throw new Error(data.detail || 'Could not add this song to the playlist.')
      await loadPlaylists()
      setPlaylistMessage('')
    } catch (cause) {
      setPlaylistMessage(cause instanceof Error ? cause.message : 'Could not add this song to the playlist.')
    }
  }

  async function removeTrackFromPlaylist(track: Track) {
    const playlist = playlists.find((item) => item.name === selectedPlaylist)
    if (!playlist) return

    try {
      const response = await fetch(
        `http://127.0.0.1:8000/playlists/${playlist.id}/songs/${track.id}`,
        { method: 'DELETE' },
      )
      const data = (await response.json()) as { detail?: string }
      if (!response.ok) throw new Error(data.detail || 'Could not remove this song from the playlist.')
      await loadPlaylists()
      setPlaylistMessage('')
    } catch (cause) {
      setPlaylistMessage(cause instanceof Error ? cause.message : 'Could not remove this song from the playlist.')
    }
  }

  async function savePlaylistDetails(name: string, description: string): Promise<string | null> {
    const playlist = playlists.find((item) => item.name === selectedPlaylist)
    const trimmedName = name.trim()
    if (!trimmedName) return 'Enter a playlist name.'
    if (!playlist) return 'This playlist is no longer available.'

    const duplicate = playlists.some(
      (playlist) =>
        playlist.name.toLowerCase() === trimmedName.toLowerCase() &&
        playlist.name !== selectedPlaylist,
    )
    if (duplicate) return 'A playlist with that name already exists.'

    try {
      const response = await fetch(`http://127.0.0.1:8000/playlists/${playlist.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmedName, description: description.trim() }),
      })
      const data = (await response.json()) as { detail?: string }
      if (!response.ok) throw new Error(data.detail || 'Could not save playlist details.')
      await loadPlaylists()
      setSelectedPlaylist(trimmedName)
      setPlaylistMessage('')
      return null
    } catch (cause) {
      return cause instanceof Error ? cause.message : 'Could not save playlist details.'
    }
  }

  function toggleFavorite(title: string) {
    setFavoriteTitles((current) =>
      current.includes(title) ? current.filter((item) => item !== title) : [...current, title],
    )
  }

  async function createPlaylist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = playlistDraft.trim()
    if (!name) return

    const existing = playlists.find((playlist) => playlist.name.toLowerCase() === name.toLowerCase())
    if (existing) {
      setSelectedPlaylist(existing.name)
      setSearch('')
      setView('playlist')
      setPlaylistDraft('')
      setIsCreatePlaylistOpen(false)
      return
    }

    try {
      const response = await fetch('http://127.0.0.1:8000/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description: '' }),
      })
      const data = (await response.json()) as { detail?: string; playlist?: Playlist }
      if (!response.ok) throw new Error(data.detail || 'Could not create this playlist.')
      const createdPlaylist = data.playlist
      if (!createdPlaylist) throw new Error('The library did not return the created playlist.')
      setPlaylists((current) => current.some((playlist) => playlist.id === createdPlaylist.id)
        ? current
        : [...current, createdPlaylist])
      setSelectedPlaylist(createdPlaylist.name)
      setSearch('')
      setView('playlist')
      setPlaylistDraft('')
      setIsCreatePlaylistOpen(false)
      setPlaylistMessage('')
    } catch (cause) {
      setPlaylistMessage(cause instanceof Error ? cause.message : 'Could not create this playlist.')
    }
  }

  function openCreatePlaylist() {
    setSearch('')
    setPlaylistDraft('')
    setIsCreatePlaylistOpen(true)
  }

  const libraryTracks = librarySongs.map(toTrack)
  const libraryGenres = getGenreOptions(libraryTracks)
  const availablePlaylistTracks = libraryTracks
  const normalizedSearch = search.trim().toLowerCase()
  const searchResults = availablePlaylistTracks.filter((track) =>
    `${track.title} ${track.artist} ${track.genre}`.toLowerCase().includes(normalizedSearch),
  )
  const favoriteTracks = libraryTracks.filter((track) => favoriteTitles.includes(track.title))
  const recentTracks = recentTitles
    .map((title) => availablePlaylistTracks.find((track) => track.title === title))
    .filter((track): track is Track => track !== undefined)
  const selectedGenreTracks = selectedGenre
    ? libraryTracks.filter((track) => track.genre === selectedGenre)
    : libraryTracks
  const activeArtistTracks = libraryTracks.filter((track) => track.artist === activeArtist)
  const activePlaylist = playlists.find((playlist) => playlist.name === selectedPlaylist)
  const tasteMatchScore = calculateTasteMatch(localTasteProfile, friendTasteProfile)
  const tasteProfileMismatch = Boolean(
    localTasteProfile && friendTasteProfile
    && (localTasteProfile.model !== friendTasteProfile.model
      || localTasteProfile.dimensions !== friendTasteProfile.dimensions),
  )

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <button className="brand" onClick={() => navigateTo('home')} aria-label="Groovy home">
          <span className="brand-mark">♪</span> Groovy<span className="brand-dot">.</span>
        </button>

        <nav className="side-nav" aria-label="Main navigation">
          <NavGroup title="Menu">
            <NavItem icon="◈" label="Genres" active={view === 'genres'} onClick={() => {
              setSelectedGenre(null)
              navigateTo('genres')
            }} />
            <NavItem
              icon="♙"
              label="Artists"
              active={view === 'artist'}
              onClick={() => libraryTracks[0] ? showArtist(libraryTracks[0].artist) : openLocalLibrary()}
            />
          </NavGroup>
          <NavGroup title="Library">
            <NavItem icon="◷" label="Recent" active={view === 'recent'} onClick={() => navigateTo('recent')} />
            <NavItem icon="♡" label="Favorites" active={view === 'favorites'} onClick={() => navigateTo('favorites')} />
            <NavItem icon="▰" label="Local" active={view === 'folder'} onClick={openLocalLibrary} />
          </NavGroup>
          <NavGroup title="Playlist">
            <NavItem icon="＋" label="Create playlist" onClick={openCreatePlaylist} />
            {playlists.map((playlist) => (
              <NavItem
                icon="♫"
                label={playlist.name}
                key={playlist.id}
                active={view === 'playlist' && selectedPlaylist === playlist.name}
                onClick={() => {
                  setSelectedPlaylist(playlist.name)
                  navigateTo('playlist')
                }}
              />
            ))}
          </NavGroup>
          <NavGroup title="Discover">
            <NavItem icon="✦" label="AI Playlists" active={view === 'ai'} onClick={() => navigateTo('ai')} />
            <NavItem icon="◷" label="Year Wrapped" active={view === 'wrapped'} onClick={() => navigateTo('wrapped')} />
            <NavItem icon="◎" label="Blend" active={view === 'blend'} onClick={() => navigateTo('blend')} />
          </NavGroup>
        </nav>

      </aside>

      <section className="main-panel">
        <header className="topbar">
          <div className="top-tabs">
            <button className={view === 'home' ? 'top-tab active' : 'top-tab'} onClick={() => navigateTo('home')}>Music</button>
          </div>
          <label className="search-box">
            <span>⌕</span>
            <input
              ref={searchInputRef}
              type="search"
              aria-label="Search songs and artists"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search songs and artists"
            />
            <kbd>Ctrl K</kbd>
          </label>
          <div className="top-actions">
            <button className="profile-button"><span className="profile-avatar">D</span><span>Dave Cooper</span><b>⌄</b></button>
          </div>
        </header>

        <div className="content-scroll">
          {normalizedSearch ? (
            <TrackCollection
              title="Search results"
              tracks={searchResults}
              emptyMessage={`No songs, artists, or genres match "${search.trim()}".`}
              favoriteTitles={favoriteTitles}
              onToggleFavorite={toggleFavorite}
            />
          ) : view === 'home' ? (
            <HomeView
              tracks={libraryTracks}
              genres={libraryGenres}
              libraryMessage={libraryMessage}
              isScanningFolder={isScanningFolder}
              currentSongId={currentSong?.id}
              isPlaying={isPlaying}
              playbackSeconds={playbackSeconds}
              playbackDuration={playbackDuration}
              lyrics={lyrics}
              isLoadingLyrics={isLoadingLyrics}
              onOpenLocalLibrary={openLocalLibrary}
              onOpenLyrics={() => setIsLyricsOpen(true)}
              onTogglePlayback={() => void togglePlayback()}
              onSeek={(seconds) => {
                const audio = getActiveAudio()
                if (!audio || !Number.isFinite(seconds)) return
                audio.currentTime = seconds
                playbackSecondsRef.current = seconds
                setPlaybackSeconds(seconds)
                persistPlaybackState(true)
              }}
              onPlayTrack={(song) => playFromList(libraryTracks, song)}
              onNext={skipToNext}
              onPrevious={skipToPrevious}
              onArtistClick={showArtist}
              onGenreClick={(genre) => {
                setSelectedGenre(genre)
                setView('genres')
              }}
              onToggleFavorite={toggleFavorite}
              favoriteTitles={favoriteTitles}
            />
          ) : view === 'artist' ? (
            <CollectionView
              artistName={activeArtist}
              tracks={activeArtistTracks}
              onPlayTrack={(song) => playFromList(activeArtistTracks, song)}
              favoriteTitles={favoriteTitles}
              onToggleFavorite={toggleFavorite}
            />
          ) : view === 'folder' ? (
            <LocalLibraryView
              folders={musicFolderSettings.folders}
              error={musicFolderSettings.error}
              isChoosingFolder={isChoosingFolder}
              songs={librarySongs}
              libraryMessage={libraryMessage}
              isScanningFolder={isScanningFolder}
              onAddFolder={() => void addMusicFolder()}
              onRemoveFolder={removeMusicFolder}
              onScanFolder={scanMusicFolder}
              onPlaySong={(song) => playFromList(libraryTracks, song)}
              onAddToQueue={addToQueue}
              favoriteTitles={favoriteTitles}
              onToggleFavorite={toggleFavorite}
            />
          ) : view === 'genres' ? (
            <GenresView
              selectedGenre={selectedGenre}
              tracks={selectedGenreTracks}
              genres={libraryGenres}
              onSelectGenre={setSelectedGenre}
              onToggleFavorite={toggleFavorite}
              favoriteTitles={favoriteTitles}
            />
          ) : view === 'recent' ? (
            <TrackCollection title="Recently played" tracks={recentTracks} emptyMessage="Tracks you play will show up here." />
          ) : view === 'favorites' ? (
            <TrackCollection
              title="Your favorites"
              tracks={favoriteTracks}
              emptyMessage="No favorites yet. Add a song with the heart button."
              favoriteTitles={favoriteTitles}
              onToggleFavorite={toggleFavorite}
            />
          ) : view === 'playlist' && activePlaylist ? (
            <PlaylistView
              playlist={activePlaylist}
              tracks={availablePlaylistTracks}
              message={playlistMessage}
              onPlayTrack={(song) => playFromList(
                activePlaylist.songs.map(toTrack),
                song,
              )}
              onPlayPlaylist={() => startQueue(activePlaylist.songs)}
              onAddTrack={addTrackToPlaylist}
              onRemoveTrack={removeTrackFromPlaylist}
              onSaveDetails={savePlaylistDetails}
            />
          ) : view === 'ai' ? (
            <AIPlaylistView
              prompt={aiPrompt}
              songs={aiSongs}
              error={aiError}
              savedPlaylistName={aiSavedPlaylistName}
              searchMethod={aiSearchMethod}
              isGenerating={isGeneratingPlaylist}
              onPromptChange={setAiPrompt}
              onSubmit={generateAIPlaylist}
              onPlayPlaylist={() => startQueue(aiSongs)}
              onAddSong={addToQueue}
            />
          ) : view === 'wrapped' ? (
            <WrappedView
              year={wrappedYear}
              stats={wrappedStats}
              slide={wrappedSlide}
              isLoading={isLoadingWrapped}
              error={wrappedError}
              onYearChange={(year) => {
                setWrappedYear(year)
                setWrappedSlide(0)
              }}
              onSlideChange={setWrappedSlide}
            />
          ) : view === 'blend' ? (
            <BlendView
              songsCount={librarySongs.length}
              profileName={tasteProfileName}
              localProfile={localTasteProfile}
              friendProfile={friendTasteProfile}
              score={tasteMatchScore}
              mismatch={tasteProfileMismatch}
              isBuilding={isBuildingTasteProfile}
              error={blendError}
              onNameChange={setTasteProfileName}
              onBuild={buildTasteProfile}
              onExport={downloadTasteProfile}
              onImport={importTasteProfile}
            />
          ) : null}
        </div>

        {[audioRef, secondAudioRef].map((audioDeckRef, index) => (
          <audio
            key={index}
            ref={audioDeckRef}
            preload="auto"
            hidden
            onPlay={(event) => {
              const controller = audioControllerRef.current
              if (controller && !controller.isActive(event.currentTarget)) return
              setIsPlaying(true)
              startPlayHistory(currentSong)
              persistPlaybackState(true)
            }}
            onPause={(event) => {
              const controller = audioControllerRef.current
              if (controller && !controller.isActive(event.currentTarget)) return
              if (isAppUnloadingRef.current) {
                finishPlayHistory()
                return
              }
              setIsPlaying(false)
              finishPlayHistory()
              persistPlaybackState(true)
            }}
            onTimeUpdate={handleAudioTimeUpdate}
            onLoadedMetadata={(event) => {
              const controller = audioControllerRef.current
              if (controller && !controller.isActive(event.currentTarget)) return
              const mediaDuration = event.currentTarget.duration
              const songDuration = currentSong?.duration_seconds ?? 0
              setPlaybackDuration(
                Number.isFinite(mediaDuration) && mediaDuration > 0
                  ? mediaDuration
                  : Number.isFinite(songDuration) && songDuration > 0 ? songDuration : 0,
              )
              if (currentSong) restorePendingPlayback(event.currentTarget, currentSong)
            }}
            onEnded={(event) => {
              const controller = audioControllerRef.current
              if (controller && !controller.isActive(event.currentTarget)) return
              finishPlayHistory()
              if (repeatMode === 'one') {
                event.currentTarget.currentTime = 0
                void (controller ? controller.playActive() : event.currentTarget.play()).catch((cause) => {
                  if (currentSong) handlePlaybackStartFailure(currentSong, event.currentTarget, cause)
                })
                return
              }
              const upcomingIndex = peekNextIndex(usePlayerStore.getState())
              const nextSong = upcomingIndex >= 0 ? queue[upcomingIndex] : null
              if (nextSong && nextSong.id !== currentSong?.id) {
                controller?.activatePreloadedNext(getSongAudioUrl(nextSong))
              } else {
                setIsPlaying(false)
                playbackSecondsRef.current = event.currentTarget.currentTime
                setPlaybackSeconds(event.currentTarget.currentTime)
                persistPlaybackState(true)
              }
              next()
            }}
            onError={(event) => {
              const controller = audioControllerRef.current
              if (!currentSong || (controller && !controller.isActive(event.currentTarget))) return
              if (pendingPlaybackRestoreRef.current?.songId === currentSong.id) {
                pendingPlaybackRestoreRef.current = null
              }
              handlePlaybackStartFailure(
                currentSong,
                event.currentTarget,
                new Error('The audio stream failed to load.'),
              )
            }}
          />
        ))}
        <PlayerBar
          historyMessage={historyMessage}
          currentSong={currentSong}
          isPlaying={isPlaying}
          shuffle={shuffle}
          repeatMode={repeatMode}
          playbackSeconds={playbackSeconds}
          playbackDuration={playbackDuration}
          volume={volume}
          onTogglePlayback={() => void togglePlayback()}
          onPrevious={skipToPrevious}
          onNext={skipToNext}
          onToggleShuffle={toggleShuffle}
          onCycleRepeat={cycleRepeatMode}
          onVolumeChange={setVolume}
          onOpenQueue={() => setIsQueueOpen(true)}
          onOpenLyrics={() => setIsLyricsOpen(true)}
          onSeek={(seconds) => {
            const audio = getActiveAudio()
            if (!audio) return
            audio.currentTime = seconds
            playbackSecondsRef.current = seconds
            setPlaybackSeconds(seconds)
            persistPlaybackState(true)
          }}
        />
        {isQueueOpen && (
          <QueueDialog
            queue={queue}
            currentIndex={currentIndex}
            onPlayAt={playQueueAt}
            onClear={() => {
              clearQueue()
              setIsQueueOpen(false)
            }}
            onClose={() => setIsQueueOpen(false)}
          />
        )}
        {isLyricsOpen && (
          <LyricsDialog
            songTitle={currentSong?.title ?? 'Lyrics'}
            lyrics={lyrics}
            isLoading={isLoadingLyrics}
            playbackSeconds={playbackSeconds}
            onSeek={(seconds) => {
              const audio = getActiveAudio()
              if (!audio) return
              audio.currentTime = seconds
              playbackSecondsRef.current = seconds
              setPlaybackSeconds(seconds)
              persistPlaybackState(true)
            }}
            onClose={() => setIsLyricsOpen(false)}
          />
        )}
        {isCreatePlaylistOpen && (
          <div className="dialog-backdrop" onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIsCreatePlaylistOpen(false)
          }}>
            <form className="playlist-dialog" onSubmit={createPlaylist} aria-labelledby="playlist-dialog-title">
              <button
                type="button"
                className="dialog-close"
                aria-label="Close create playlist dialog"
                onClick={() => setIsCreatePlaylistOpen(false)}
              >
                ×
              </button>
              <span className="dialog-kicker">Your library</span>
              <h2 id="playlist-dialog-title">Create a playlist</h2>
              <p>Give your playlist a name to get started.</p>
              <label htmlFor="playlist-name">Playlist name</label>
              <input
                id="playlist-name"
                value={playlistDraft}
                onChange={(event) => setPlaylistDraft(event.target.value)}
                maxLength={60}
                autoFocus
                required
              />
              {playlistMessage && <p className="dialog-error" role="alert">{playlistMessage}</p>}
              <div className="dialog-actions">
                <button type="button" className="dialog-cancel" onClick={() => setIsCreatePlaylistOpen(false)}>Cancel</button>
                <button type="submit" className="dialog-submit">Create playlist</button>
              </div>
            </form>
          </div>
        )}
      </section>
    </main>
  )
}

function HomeView({
  tracks,
  genres,
  libraryMessage,
  isScanningFolder,
  currentSongId,
  isPlaying,
  playbackSeconds,
  playbackDuration,
  lyrics,
  isLoadingLyrics,
  onOpenLocalLibrary,
  onOpenLyrics,
  onTogglePlayback,
  onSeek,
  onPlayTrack,
  onNext,
  onPrevious,
  onArtistClick,
  onGenreClick,
  onToggleFavorite,
  favoriteTitles,
}: {
  tracks: Track[]
  genres: GenreOption[]
  libraryMessage: string
  isScanningFolder: boolean
  currentSongId?: number
  isPlaying: boolean
  playbackSeconds: number
  playbackDuration: number
  lyrics: LyricsResult | null
  isLoadingLyrics: boolean
  onOpenLocalLibrary: () => void
  onOpenLyrics: () => void
  onTogglePlayback: () => void
  onSeek: (seconds: number) => void
  onPlayTrack: (song: LibrarySong) => void
  onNext: () => void
  onPrevious: () => void
  onArtistClick: (artist: string) => void
  onGenreClick: (genre: string) => void
  onToggleFavorite: (title: string) => void
  favoriteTitles: string[]
}) {
  const featuredTrack = tracks.find((track) => track.id === currentSongId) ?? tracks[0]
  const artistGroups = new Map<string, Track[]>()
  for (const track of tracks) {
    const songs = artistGroups.get(track.artist) ?? []
    songs.push(track)
    artistGroups.set(track.artist, songs)
  }

  if (!featuredTrack) {
    return (
      <motion.div className="library-page home-dashboard" key="home" initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }}>
        <div className="library-page-heading">
          <span className="eyebrow"><i /> Your music library</span>
          <h1>Your music, in one place</h1>
          <p>Music on this screen comes from folders in your local library.</p>
        </div>
        <div className="empty-library">
          <span className="empty-library-icon">♫</span>
          <h2>{isScanningFolder ? 'Scanning your music' : 'No songs in your library yet'}</h2>
          <p>{libraryMessage || 'Add a music folder to see your songs, artists, and genres here.'}</p>
          <button className="primary-button" onClick={onOpenLocalLibrary}>
            Add a music folder
          </button>
        </div>
      </motion.div>
    )
  }

  const artistEntries = [...artistGroups.entries()].slice(0, 6)
  const playerTrack = featuredTrack
  const isCurrentTrack = currentSongId === playerTrack.id
  const currentSeconds = isCurrentTrack && Number.isFinite(playbackSeconds) ? playbackSeconds : 0
  const fallbackDuration = Number.isFinite(playerTrack.duration_seconds) && playerTrack.duration_seconds > 0
    ? playerTrack.duration_seconds
    : 0
  const duration = isCurrentTrack && Number.isFinite(playbackDuration) && playbackDuration > 0
    ? playbackDuration
    : fallbackDuration
  const progress = duration > 0 ? Math.min(100, (currentSeconds / duration) * 100) : 0
  const lyricLines = parseLyrics(lyrics?.synced_lyrics || '')
  const activeLyricIndex = lyricLines.reduce(
    (active, line, index) => line.time <= currentSeconds ? index : active,
    -1,
  )
  const activeLyric = lyricLines[activeLyricIndex]?.text

  return (
    <motion.div className="dashboard home-dashboard" key="home" initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }}>
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow"><i /> From your library</span>
          <h1>{featuredTrack.title}</h1>
          <div className="hero-meta">
            <button onClick={() => onArtistClick(featuredTrack.artist)}>{featuredTrack.artist}</button>
            <span>{featuredTrack.album || 'Album not tagged'}</span>
          </div>
          <div className="hero-actions">
            <button className="primary-button" onClick={() => onPlayTrack(featuredTrack)}>Listen Now <span>▶</span></button>
            <button
              className="round-button"
              aria-label={favoriteTitles.includes(featuredTrack.title) ? 'Remove from favorites' : 'Add to favorites'}
              aria-pressed={favoriteTitles.includes(featuredTrack.title)}
              onClick={() => onToggleFavorite(featuredTrack.title)}
            >
              {favoriteTitles.includes(featuredTrack.title) ? '♥' : '♡'}
            </button>
          </div>
        </div>
        <div className="hero-portrait" aria-hidden="true">
          <div className="portrait-halo" />
          <div className="portrait-silhouette"><span /></div>
          <div className="portrait-shade" />
        </div>
      </section>

      <section className="home-content-grid">
        <div className="home-left-column">
          <Panel title="Artists in your library" action="See all">
            <div className="artist-strip">
              {artistEntries.map(([artist, songs]) => (
                <button className="artist-card" key={artist} onClick={() => onArtistClick(artist)}>
                  <Cover initials={songs[0].initials} color={songs[0].color} />
                  <strong>{artist}</strong>
                  <small>{songs.length} {songs.length === 1 ? 'song' : 'songs'}</small>
                </button>
              ))}
            </div>
          </Panel>
          <div className="home-bottom-grid">
            <Panel title="Genres" action="See all">
              <div className="genre-grid">
                {genres.slice(0, 6).map((genre) => (
                  <button className={`genre-tile ${genre.color}`} key={genre.name} onClick={() => onGenreClick(genre.name)}>
                    <span>{genre.name}</span>
                  </button>
                ))}
                {genres.length === 0 && <p className="empty-search">No genre tags found in your library</p>}
              </div>
            </Panel>
            <Panel title="Your songs" action="See all">
              <div className="chart-list">
                {tracks.slice(0, 6).map((track, index) => (
                  <div className="chart-row" key={track.id}>
                    <span className="rank">{String(index + 1).padStart(2, '0')}</span>
                    <Cover initials={track.initials} color={track.color} small />
                    <span className="chart-track"><strong>{track.title}</strong><small>{track.artist}</small></span>
                    <small className="track-duration">{track.length}</small>
                    <button className="tiny-play" aria-label={`Play ${track.title}`} onClick={() => onPlayTrack(track)}>▶</button>
                    <button
                      className={`row-more ${favoriteTitles.includes(track.title) ? 'is-favorite' : ''}`}
                      aria-label={favoriteTitles.includes(track.title) ? `Remove ${track.title} from favorites` : `Add ${track.title} to favorites`}
                      aria-pressed={favoriteTitles.includes(track.title)}
                      onClick={() => onToggleFavorite(track.title)}
                    >
                      {favoriteTitles.includes(track.title) ? '♥' : '♡'}
                    </button>
                  </div>
                ))}
              </div>
            </Panel>
          </div>
        </div>
        <aside className="featured-player">
          <div className="panel-heading"><h2>In your library</h2><button className="subtle-icon" aria-label="Music library">♫</button></div>
          <Cover initials={playerTrack.initials} color={playerTrack.color} large />
          <div className="featured-track-title">{playerTrack.title}</div>
          <button className="featured-artist" onClick={() => onArtistClick(playerTrack.artist)}>{playerTrack.artist}</button>
          <span className="album-year">{playerTrack.album || 'Album not tagged'}</span>
          <div className="scrubber">
            <span>{formatDuration(currentSeconds)}</span>
            <input
              className="featured-playback-range"
              aria-label="Featured playback position"
              type="range"
              min="0"
              max={duration || 1}
              step="0.1"
              value={Math.min(currentSeconds, duration || 1)}
              disabled={!isCurrentTrack || duration <= 0}
              style={{ background: `linear-gradient(to right, #ececf0 0%, #ececf0 ${progress}%, #54545e ${progress}%, #54545e 100%)` }}
              onChange={(event) => onSeek(Number(event.target.value))}
            />
            <span>{duration > 0 ? formatDuration(duration) : '--:--'}</span>
          </div>
          <div className="featured-lyric-row">
            <span>
              {!isCurrentTrack
                ? 'Play a song to see lyrics'
                : isLoadingLyrics
                  ? 'Loading lyrics…'
                  : activeLyric
                    || (lyrics?.plain_lyrics ? lyrics.plain_lyrics.split('\n')[0] : '')
                    || (lyrics?.source === 'none' ? 'No lyrics found' : 'Lyrics unavailable')}
            </span>
            <button type="button" onClick={onOpenLyrics} disabled={!currentSongId}>Lyrics</button>
          </div>
          <div className="featured-controls">
            <button aria-label="Previous" onClick={onPrevious}>◀◀</button>
            <button
              className="play-large"
              aria-label={isCurrentTrack && isPlaying ? 'Pause' : 'Play song'}
              onClick={isCurrentTrack ? onTogglePlayback : () => onPlayTrack(playerTrack)}
            >
              {isCurrentTrack && isPlaying ? 'Ⅱ' : '▶'}
            </button>
            <button aria-label="Next" onClick={onNext}>▶▶</button>
          </div>
        </aside>
      </section>
    </motion.div>
  )
}

function GenresView({
  selectedGenre,
  tracks: genreTracks,
  genres,
  onSelectGenre,
  onToggleFavorite,
  favoriteTitles,
}: {
  selectedGenre: string | null
  tracks: Track[]
  genres: GenreOption[]
  onSelectGenre: (genre: string | null) => void
  onToggleFavorite: (title: string) => void
  favoriteTitles: string[]
}) {
  if (selectedGenre) {
    return (
      <div className="library-page">
        <button className="back-link" onClick={() => onSelectGenre(null)}>← All genres</button>
        <TrackCollection
          title={`${selectedGenre} tracks`}
          tracks={genreTracks}
          emptyMessage={`No ${selectedGenre} tracks in this preview yet.`}
          favoriteTitles={favoriteTitles}
          onToggleFavorite={onToggleFavorite}
        />
      </div>
    )
  }

  return (
    <div className="library-page">
      <div className="library-page-heading">
        <span className="eyebrow"><i /> Browse your music</span>
        <h1>Genres</h1>
        <p>Browse genres found in your music folder.</p>
      </div>
      {genres.length === 0 ? (
        <div className="empty-library">
          <span className="empty-library-icon">♫</span>
          <h2>No tagged genres</h2>
          <p>Genre details from your local songs will appear here when available.</p>
        </div>
      ) : (
        <div className="genre-browser-grid">
          {genres.map((genre) => (
            <button
              className={`genre-browser-card ${genre.color}`}
              key={genre.name}
              onClick={() => onSelectGenre(genre.name)}
            >
              <span className="genre-card-icon">♫</span>
              <strong>{genre.name}</strong>
              <small>{genre.count} {genre.count === 1 ? 'track' : 'tracks'}</small>
              <span className="genre-card-arrow">→</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function LocalLibraryView({
  folders,
  error,
  isChoosingFolder,
  songs,
  libraryMessage,
  isScanningFolder,
  onAddFolder,
  onRemoveFolder,
  onScanFolder,
  onPlaySong,
  onAddToQueue,
  favoriteTitles,
  onToggleFavorite,
}: {
  folders: string[]
  error: string | null
  isChoosingFolder: boolean
  songs: LibrarySong[]
  libraryMessage: string
  isScanningFolder: boolean
  onAddFolder: () => void
  onRemoveFolder: (folder: string) => void
  onScanFolder: (folder: string) => void
  onPlaySong: (song: LibrarySong) => void
  onAddToQueue: (song: LibrarySong) => void
  favoriteTitles: string[]
  onToggleFavorite: (title: string) => void
}) {
  return (
    <div className="library-page">
      <div className="library-page-heading">
        <span className="eyebrow"><i /> Your music collection</span>
        <h1>Local music</h1>
        <p>Choose the folders where your music is stored.</p>
      </div>
      <section className="local-folders-panel" aria-labelledby="local-folders-title">
        <div className="local-folders-heading">
          <div>
            <h2 id="local-folders-title">Music folders</h2>
            <p>{folders.length} {folders.length === 1 ? 'folder' : 'folders'} added</p>
          </div>
          <button className="local-folder-add" onClick={onAddFolder} disabled={isChoosingFolder}>
            {isChoosingFolder ? 'Choosing…' : '+ Add folder'}
          </button>
        </div>
        {error && <p className="local-folder-error" role="alert">{error}</p>}
        {folders.length === 0 ? (
          <div className="local-folders-empty">
            <span className="empty-library-icon">▰</span>
            <h3>No music folders added</h3>
            <p>Add a folder to set up your local music library. You can add more or remove folders here later.</p>
          </div>
        ) : (
          <ul className="local-folder-list">
            {folders.map((folder) => (
              <li className="local-folder-row" key={folder}>
                <span className="local-folder-icon">▰</span>
                <span className="local-folder-path" title={folder}>{folder}</span>
                <button
                  className="local-folder-scan"
                  disabled={isScanningFolder}
                  onClick={() => onScanFolder(folder)}
                >
                  {isScanningFolder ? 'Scanning…' : 'Scan'}
                </button>
                <button
                  className="local-folder-remove"
                  onClick={() => onRemoveFolder(folder)}
                  aria-label={`Remove ${folder} from music folders`}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="local-folder-note">Folder paths are saved on this device. Removing a path does not delete files.</p>
        <p className="local-library-status" role="status">{libraryMessage}</p>
      </section>
      {songs.length > 0 && (
        <section className="local-library-songs">
          <div className="local-library-songs-heading">
            <h2>Your songs</h2>
            <span>{songs.length} tracks</span>
          </div>
          <div className="library-track-list">
            {songs.map((song, index) => {
              const track = toTrack(song)
              const isFavorite = favoriteTitles.includes(song.title)
              return (
                <div className="library-track-row" key={song.id}>
                  <span className="rank">{String(index + 1).padStart(2, '0')}</span>
                  <Cover initials={track.initials} color={track.color} small />
                  <button className="library-track-details local-song-play" onClick={() => onPlaySong(song)}>
                    <strong>{song.title}</strong>
                    <small>{song.artist} · {song.album}</small>
                  </button>
                  <small className="track-duration">{formatDuration(song.duration_seconds)}</small>
                  <button className="row-play" aria-label={`Add ${song.title} to queue`} onClick={() => onAddToQueue(song)}>＋</button>
                  <button
                    className={`row-more ${isFavorite ? 'is-favorite' : ''}`}
                    aria-label={isFavorite ? `Remove ${song.title} from favorites` : `Add ${song.title} to favorites`}
                    aria-pressed={isFavorite}
                    onClick={() => onToggleFavorite(song.title)}
                  >
                    {isFavorite ? '♥' : '♡'}
                  </button>
                </div>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}

function TrackCollection({
  title,
  tracks: collectionTracks,
  emptyMessage,
  favoriteTitles = [],
  onToggleFavorite,
}: {
  title: string
  tracks: Track[]
  emptyMessage: string
  favoriteTitles?: string[]
  onToggleFavorite?: (title: string) => void
}) {
  return (
    <div className="library-page">
      <div className="library-page-heading">
        <span className="eyebrow"><i /> Your library</span>
        <h1>{title}</h1>
      </div>
      {collectionTracks.length === 0 ? (
        <div className="empty-library">
          <span className="empty-library-icon">{title === 'Recently played' ? '◷' : '♫'}</span>
          <h2>{title === 'Recently played' ? 'Nothing played yet' : 'No songs here yet'}</h2>
          <p>{emptyMessage}</p>
        </div>
      ) : (
        <div className="library-track-list">
          {collectionTracks.map((track, index) => {
            const isFavorite = favoriteTitles.includes(track.title)
            return (
              <div className="library-track-row" key={track.title}>
                <span className="rank">{String(index + 1).padStart(2, '0')}</span>
                <Cover initials={track.initials} color={track.color} small />
                <span className="library-track-details">
                  <strong>{track.title}</strong>
                  <small>{track.artist} · {track.genre}</small>
                </span>
                <small className="track-duration">{track.length}</small>
                {onToggleFavorite && (
                  <button
                    className={`row-more ${isFavorite ? 'is-favorite' : ''}`}
                    aria-label={isFavorite ? `Remove ${track.title} from favorites` : `Add ${track.title} to favorites`}
                    aria-pressed={isFavorite}
                    onClick={() => onToggleFavorite(track.title)}
                  >
                    {isFavorite ? '♥' : '♡'}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function PlaylistView({
  playlist,
  tracks,
  message,
  onPlayTrack,
  onPlayPlaylist,
  onAddTrack,
  onRemoveTrack,
  onSaveDetails,
}: {
  playlist: Playlist
  tracks: Track[]
  message: string
  onPlayTrack: (song: LibrarySong) => void
  onPlayPlaylist: () => void
  onAddTrack: (track: Track) => void
  onRemoveTrack: (track: Track) => void
  onSaveDetails: (name: string, description: string) => Promise<string | null>
}) {
  const [search, setSearch] = useState('')
  const [showSearchResults, setShowSearchResults] = useState(false)
  const [isDetailsOpen, setIsDetailsOpen] = useState(false)
  const [nameDraft, setNameDraft] = useState(playlist.name)
  const [descriptionDraft, setDescriptionDraft] = useState(playlist.description)
  const [detailsError, setDetailsError] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setNameDraft(playlist.name)
    setDescriptionDraft(playlist.description)
  }, [playlist.name, playlist.description])

  const normalizedSearch = search.trim().toLowerCase()
  const matchingTracks = tracks.filter((track) =>
    `${track.title} ${track.artist} ${track.genre}`.toLowerCase().includes(normalizedSearch),
  )
  const playlistTracks = playlist.songs.map(toTrack)

  async function submitDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const error = await onSaveDetails(nameDraft, descriptionDraft)
    if (error) {
      setDetailsError(error)
      return
    }
    setDetailsError('')
    setIsDetailsOpen(false)
  }

  return (
    <div className="library-page playlist-page">
      <div className="playlist-toolbar">
        <button
          className="playlist-toolbar-button"
          onClick={onPlayPlaylist}
          disabled={playlistTracks.length === 0}
        >
          <span>▶</span> Play
        </button>
        <button
          className="playlist-toolbar-button"
          onClick={() => {
            setShowSearchResults(true)
            searchRef.current?.focus()
          }}
        >
          <span>＋</span> Add
        </button>
        <button
          className="playlist-toolbar-button"
          onClick={() => {
            setNameDraft(playlist.name)
            setDescriptionDraft(playlist.description)
            setDetailsError('')
            setIsDetailsOpen(true)
          }}
        >
          <span>✎</span> Name &amp; details
        </button>
      </div>
      <div className="playlist-content">
        <span className="eyebrow"><i /> Playlist · {playlist.name}</span>
        <h1>Let&apos;s find something for your playlist</h1>
        {playlist.description && <p className="playlist-description">{playlist.description}</p>}
        {message && <p className="feature-error" role="status">{message}</p>}
        <label className="playlist-search">
          <span>⌕</span>
          <input
            ref={searchRef}
            type="search"
            aria-label="Search songs or episodes to add"
            placeholder="Search for songs or episodes"
            value={search}
            onFocus={() => setShowSearchResults(true)}
            onChange={(event) => {
              setSearch(event.target.value)
              setShowSearchResults(true)
            }}
          />
        </label>
        {showSearchResults && (
          <div className="playlist-search-results" aria-live="polite">
            {matchingTracks.length > 0 ? matchingTracks.map((track) => {
              const isAdded = playlist.songs.some((song) => song.id === track.id)
              return (
                <div className="playlist-search-result" key={track.id}>
                  <Cover initials={track.initials} color={track.color} small />
                  <span className="library-track-details">
                    <strong>{track.title}</strong>
                    <small>{track.artist} · {track.genre}</small>
                  </span>
                  <button
                    className="playlist-track-action"
                    disabled={isAdded}
                    onClick={() => onAddTrack(track)}
                  >
                    {isAdded ? 'Added' : 'Add'}
                  </button>
                </div>
              )
            }) : (
              <p className="playlist-no-results">No matching songs in your library.</p>
            )}
          </div>
        )}
        {playlistTracks.length > 0 && (
          <section className="playlist-songs">
            <h2>In this playlist <span>{playlistTracks.length} songs</span></h2>
            <div className="library-track-list">
              {playlistTracks.map((track, index) => (
                <div className="library-track-row" key={track.id}>
                  <span className="rank">{String(index + 1).padStart(2, '0')}</span>
                  <Cover initials={track.initials} color={track.color} small />
                  <button className="library-track-details local-song-play" onClick={() => onPlayTrack(track)}>
                    <strong>{track.title}</strong>
                    <small>{track.artist} · {track.genre}</small>
                  </button>
                  <small className="track-duration">{track.length}</small>
                  <button
                    className="playlist-track-remove"
                    aria-label={`Remove ${track.title} from playlist`}
                    onClick={() => onRemoveTrack(track)}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
      {isDetailsOpen && (
        <div className="dialog-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setIsDetailsOpen(false)
        }}>
          <form className="playlist-dialog" onSubmit={submitDetails} aria-labelledby="playlist-details-title">
            <button
              type="button"
              className="dialog-close"
              aria-label="Close playlist details"
              onClick={() => setIsDetailsOpen(false)}
            >
              ×
            </button>
            <span className="dialog-kicker">Playlist</span>
            <h2 id="playlist-details-title">Name &amp; details</h2>
            <p>Change your playlist name or add a description.</p>
            <label htmlFor="playlist-details-name">Name</label>
            <input
              id="playlist-details-name"
              value={nameDraft}
              onChange={(event) => setNameDraft(event.target.value)}
              maxLength={60}
              autoFocus
              required
            />
            <label htmlFor="playlist-details-description">Description</label>
            <textarea
              id="playlist-details-description"
              value={descriptionDraft}
              onChange={(event) => setDescriptionDraft(event.target.value)}
              maxLength={300}
              rows={3}
            />
            {detailsError && <p className="dialog-error" role="alert">{detailsError}</p>}
            <div className="dialog-actions">
              <button type="button" className="dialog-cancel" onClick={() => setIsDetailsOpen(false)}>Cancel</button>
              <button type="submit" className="dialog-submit">Save</button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}

function AIPlaylistView({
  prompt,
  songs,
  error,
  savedPlaylistName,
  searchMethod,
  isGenerating,
  onPromptChange,
  onSubmit,
  onPlayPlaylist,
  onAddSong,
}: {
  prompt: string
  songs: RecommendedSong[]
  error: string
  savedPlaylistName: string
  searchMethod: string
  isGenerating: boolean
  onPromptChange: (prompt: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onPlayPlaylist: () => void
  onAddSong: (song: QueueSong) => void
}) {
  return (
    <div className="library-page feature-page">
      <div className="library-page-heading">
        <span className="eyebrow"><i /> Personalized discovery</span>
        <h1>AI playlists</h1>
        <p>Describe a mood, activity, or sound. Recommendations come only from your local library.</p>
      </div>
      <section className="feature-panel">
        {searchMethod && <span className="feature-method">Search: {searchMethod}</span>}
        <form className="ai-playlist-form" onSubmit={onSubmit}>
          <input
            aria-label="Describe your playlist"
            value={prompt}
            onChange={(event) => onPromptChange(event.target.value)}
            minLength={3}
            maxLength={500}
            placeholder="e.g. mellow acoustic songs for a rainy evening"
          />
          <button type="submit" disabled={isGenerating || prompt.trim().length < 3}>
            {isGenerating ? 'Finding songs…' : 'Generate'}
          </button>
        </form>
        {error && <p className="feature-error" role="status">{error}</p>}
        {savedPlaylistName && (
          <p className="feature-method" role="status">Saved as “{savedPlaylistName}” in your playlists.</p>
        )}
        {songs.length > 0 && (
          <div className="feature-results">
            <div className="feature-results-heading">
              <span>{songs.length} matches from your library</span>
              <button onClick={onPlayPlaylist}>Play playlist</button>
            </div>
            {songs.map((song) => (
              <div className="feature-result-row" key={song.id}>
                <span className="feature-song-details">
                  <strong>{song.title}</strong>
                  <small>{song.artist} · {song.album}</small>
                </span>
                <span className="feature-similarity">{song.similarity.toFixed(2)}</span>
                <button onClick={() => onAddSong(song)}>Add</button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function WrappedView({
  year,
  stats,
  slide,
  isLoading,
  error,
  onYearChange,
  onSlideChange,
}: {
  year: number
  stats: WrappedStats | null
  slide: number
  isLoading: boolean
  error: string
  onYearChange: (year: number) => void
  onSlideChange: (slide: number) => void
}) {
  const maxYear = new Date().getFullYear()
  const slides = [
    { title: 'Your most-played songs', rows: stats?.top_songs.map((item) => ({ title: item.title, subtitle: item.artist, plays: item.plays })) ?? [] },
    { title: 'Artists in heavy rotation', rows: stats?.top_artists.map((item) => ({ title: item.artist, subtitle: 'artist', plays: item.plays })) ?? [] },
    { title: 'Your top genres', rows: stats?.top_genres.map((item) => ({ title: item.genre, subtitle: 'genre', plays: item.plays })) ?? [] },
  ]

  return (
    <div className="library-page feature-page">
      <div className="library-page-heading wrapped-heading">
        <div>
          <span className="eyebrow"><i /> Your listening year</span>
          <h1>Year Wrapped</h1>
        </div>
        <div className="wrapped-year-picker">
          <button aria-label="Previous year" onClick={() => onYearChange(year - 1)}>‹</button>
          <strong>{year}</strong>
          <button aria-label="Next year" disabled={year >= maxYear} onClick={() => onYearChange(Math.min(year + 1, maxYear))}>›</button>
        </div>
      </div>
      <section className="wrapped-panel">
        {isLoading ? (
          <p className="feature-empty">Gathering your listening stats…</p>
        ) : error ? (
          <p className="feature-error" role="alert">{error}</p>
        ) : !stats || stats.total_plays === 0 ? (
          <div className="feature-empty">
            <h2>Your year is just getting started.</h2>
            <p>Play music and your top tracks, artists, minutes, and genres will show up here.</p>
          </div>
        ) : (
          <>
            <div className="wrapped-slide">
              <AnimatePresence mode="wait">
                <motion.div
                  key={`${year}-${slide}`}
                  initial={{ opacity: 0, x: 24 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -24 }}
                  transition={{ duration: 0.25 }}
                >
                  {slide === 0 ? (
                    <div className="wrapped-total">
                      <p>In {year}, you played music</p>
                      <strong>{stats.total_plays.toLocaleString()}</strong>
                      <span>times</span>
                      <p>That adds up to {stats.total_minutes.toLocaleString()} minutes of listening.</p>
                    </div>
                  ) : (
                    <WrappedList title={slides[slide - 1].title} rows={slides[slide - 1].rows} />
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
            <div className="wrapped-pagination">
              <button onClick={() => onSlideChange((slide + 3) % 4)}>Previous</button>
              <span>{slide + 1} / 4</span>
              <button onClick={() => onSlideChange((slide + 1) % 4)}>Next</button>
            </div>
          </>
        )}
      </section>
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
      <h2 className="wrapped-list-title">{title}</h2>
      {rows.length ? (
        <ol className="wrapped-list">
          {rows.map((row, index) => (
            <li key={`${row.title}-${index}`}>
              <span className="wrapped-rank">{index + 1}</span>
              <span className="wrapped-list-details"><strong>{row.title}</strong><small>{row.subtitle}</small></span>
              <span className="wrapped-play-count">{row.plays} plays</span>
            </li>
          ))}
        </ol>
      ) : <p className="feature-empty">No listening data for this list yet.</p>}
    </div>
  )
}

function BlendView({
  songsCount,
  profileName,
  localProfile,
  friendProfile,
  score,
  mismatch,
  isBuilding,
  error,
  onNameChange,
  onBuild,
  onExport,
  onImport,
}: {
  songsCount: number
  profileName: string
  localProfile: TasteProfile | null
  friendProfile: TasteProfile | null
  score: number | null
  mismatch: boolean
  isBuilding: boolean
  error: string
  onNameChange: (name: string) => void
  onBuild: () => void
  onExport: () => void
  onImport: (event: ChangeEvent<HTMLInputElement>) => void
}) {
  return (
    <div className="library-page feature-page">
      <div className="library-page-heading">
        <span className="eyebrow"><i /> Your music, compared</span>
        <h1>Blend</h1>
        <p>Compare your music taste with a friend using local profiles. No song names or paths are shared.</p>
      </div>
      <div className="blend-grid">
        <section className="feature-panel">
          <label className="feature-field-label" htmlFor="taste-profile-name">Profile name</label>
          <input
            id="taste-profile-name"
            className="feature-text-input"
            value={profileName}
            onChange={(event) => onNameChange(event.target.value)}
            maxLength={60}
          />
          <button className="feature-primary-button" onClick={onBuild} disabled={isBuilding || songsCount === 0}>
            {isBuilding ? 'Building your profile…' : 'Build my taste profile'}
          </button>
          {songsCount === 0 && <p className="feature-help">Scan music into your library first.</p>}
          {localProfile && (
            <div className="blend-profile-summary">
              <p>Profile built from {localProfile.song_count} library songs.</p>
              <button onClick={onExport}>Export profile file</button>
            </div>
          )}
        </section>
        <section className="feature-panel">
          <h2>Compare with a friend</h2>
          <label className="blend-import-button">
            Import taste profile
            <input type="file" accept=".json,application/json" onChange={onImport} />
          </label>
          {friendProfile && <p className="feature-help">Imported {friendProfile.profile_name || 'friend’s profile'} · {friendProfile.song_count} songs</p>}
          {mismatch ? (
            <p className="feature-error" role="status">These profiles use different embedding models and can’t be compared.</p>
          ) : score !== null ? (
            <p className="blend-score"><strong>{score}</strong><span>/ 100 taste match</span></p>
          ) : (
            <p className="feature-help">Build your profile and import a friend’s JSON profile to see your match score.</p>
          )}
        </section>
      </div>
      {error && <p className="feature-error" role="alert">{error}</p>}
      <p className="blend-disclaimer">Both profiles must use the same embedding model. This offline flow does not need a server account.</p>
    </div>
  )
}

function QueueDialog({
  queue,
  currentIndex,
  onPlayAt,
  onClear,
  onClose,
}: {
  queue: QueueSong[]
  currentIndex: number
  onPlayAt: (index: number) => void
  onClear: () => void
  onClose: () => void
}) {
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="playlist-dialog queue-dialog" aria-labelledby="queue-title">
        <button className="dialog-close" aria-label="Close queue" onClick={onClose}>×</button>
        <span className="dialog-kicker">Player</span>
        <h2 id="queue-title">Queue</h2>
        {queue.length === 0 ? <p>Your queue is empty.</p> : (
          <div className="queue-list">
            {queue.map((song, index) => (
              <button
                className={`queue-row ${currentIndex === index ? 'active' : ''}`}
                key={`${song.id}-${index}`}
                onClick={() => {
                  onPlayAt(index)
                  onClose()
                }}
              >
                <span>{String(index + 1).padStart(2, '0')}</span>
                <span><strong>{song.title}</strong><small>{song.artist}</small></span>
              </button>
            ))}
          </div>
        )}
        {queue.length > 0 && <div className="dialog-actions"><button className="dialog-cancel" onClick={onClear}>Clear queue</button></div>}
      </section>
    </div>
  )
}

function LyricsDialog({
  songTitle,
  lyrics,
  isLoading,
  playbackSeconds,
  onSeek,
  onClose,
}: {
  songTitle: string
  lyrics: LyricsResult | null
  isLoading: boolean
  playbackSeconds: number
  onSeek: (seconds: number) => void
  onClose: () => void
}) {
  const lines = parseLyrics(lyrics?.synced_lyrics || '')
  const activeLine = lines.reduce((current, line, index) => line.time <= playbackSeconds ? index : current, -1)
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="playlist-dialog lyrics-dialog" aria-labelledby="lyrics-title">
        <button className="dialog-close" aria-label="Close lyrics" onClick={onClose}>×</button>
        <span className="dialog-kicker">{lyrics?.source === 'local-lrc' ? 'Local .lrc' : lyrics?.source === 'lrclib' ? 'LRCLIB' : 'Lyrics'}</span>
        <h2 id="lyrics-title">{songTitle}</h2>
        {isLoading ? <p>Loading lyrics…</p> : lines.length > 0 ? (
          <div className="lyrics-lines">
            {lines.map((line, index) => (
              <button className={index === activeLine ? 'active' : ''} key={`${line.time}-${index}`} onClick={() => onSeek(line.time)}>
                {line.text}
              </button>
            ))}
          </div>
        ) : lyrics?.plain_lyrics ? (
          <p className="plain-lyrics">{lyrics.plain_lyrics}</p>
        ) : (
          <p>{lyrics?.source === 'none' ? 'No lyrics found for this song.' : 'Queue a song to view lyrics.'}</p>
        )}
      </section>
    </div>
  )
}

function CollectionView({
  artistName,
  tracks,
  onPlayTrack,
  favoriteTitles,
  onToggleFavorite,
}: {
  artistName: string
  tracks: Track[]
  onPlayTrack: (song: LibrarySong) => void
  favoriteTitles: string[]
  onToggleFavorite: (title: string) => void
}) {
  const albumGroups = new Map<string, Track[]>()
  for (const track of tracks) {
    const album = track.album && track.album !== 'Unknown Album' ? track.album : 'Unsorted'
    const songs = albumGroups.get(album) ?? []
    songs.push(track)
    albumGroups.set(album, songs)
  }
  const albums = [...albumGroups.entries()]
  const genres = getGenreOptions(tracks)

  return (
    <motion.div className="dashboard collection-dashboard" key={artistName} initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }}>
      <section className="collection-hero">
        <div className="collection-copy">
          <span className="eyebrow"><i /> Artist in your library</span>
          <h1>{artistName || 'Your artists'}</h1>
          <span className="collection-artist">{tracks.length} {tracks.length === 1 ? 'song' : 'songs'}</span>
          <div className="collection-meta"><span>Local music</span></div>
          <div className="collection-actions">
            <button className="play-inline" aria-label={`Play ${artistName}`} disabled={!tracks[0]} onClick={() => tracks[0] && onPlayTrack(tracks[0])}>▶</button>
            {tracks[0] && (
              <button
                aria-label={favoriteTitles.includes(tracks[0].title) ? 'Remove first song from favorites' : 'Favorite first song'}
                onClick={() => onToggleFavorite(tracks[0].title)}
              >
                {favoriteTitles.includes(tracks[0].title) ? '♥' : '♡'}
              </button>
            )}
          </div>
        </div>
        <div className="collection-portrait" aria-hidden="true">
          <div className="collection-light" />
          <div className="collection-face"><span /></div>
          <div className="collection-fade" />
        </div>
      </section>

      <section className="collection-grid">
        <Panel title="Albums" action="In your library" className="trending-panel">
          <div className="release-strip">
            {albums.length > 0 ? albums.map(([album, songs]) => (
              <button className="release-card" key={album} onClick={() => onPlayTrack(songs[0])}>
                <Cover initials={songs[0].initials} color={songs[0].color} />
                <strong>{album}</strong><small>{songs.length} {songs.length === 1 ? 'song' : 'songs'}</small>
              </button>
            )) : <p className="empty-search">No songs for this artist yet.</p>}
          </div>
        </Panel>
        <Panel title="Songs" action={`${tracks.length} total`} className="new-releases-panel">
          <div className="release-list">
            {tracks.slice(0, 6).map((track) => (
              <button className="release-row" key={track.id} onClick={() => onPlayTrack(track)}>
                <Cover initials={track.initials} color={track.color} small />
                <span className="release-info"><strong>{track.title}</strong><small>{track.album}</small></span>
                <small className="release-plays">{track.length}</small>
                <span className="release-heart">{favoriteTitles.includes(track.title) ? '♥' : '♫'}</span>
              </button>
            ))}
            {tracks.length === 0 && <p className="empty-search">No matching songs in your library.</p>}
          </div>
        </Panel>
        <Panel title="Genres" action={`${genres.length} tagged`} className="top-charts-panel">
          <div className="ranked-albums">
            {genres.map((genre, index) => (
              <div className="ranked-album" key={genre.name}>
                <strong className="big-rank">{String(index + 1).padStart(2, '0')}</strong>
                <span className={`genre-card-icon ${genre.color}`}>♫</span>
                <span><b>{genre.name}</b><small>{genre.count} {genre.count === 1 ? 'track' : 'tracks'}</small></span>
              </div>
            ))}
            {genres.length === 0 && <p className="empty-search">No genre tags found.</p>}
          </div>
        </Panel>
        <Panel title="All songs" action={`${tracks.length} total`} className="track-chart-panel">
          <div className="collection-track-list">
            {tracks.map((track, index) => (
              <div className="collection-track-row" key={track.id}>
                <span className="rank">{String(index + 1).padStart(2, '0')}</span>
                <Cover initials={track.initials} color={track.color} small />
                <span className="collection-track-info"><strong>{track.title}</strong><small>{track.artist}</small></span>
                <small className="track-genre">{track.genre}</small>
                <small className="track-duration">{track.length}</small>
                <button className="row-play" aria-label={`Play ${track.title}`} onClick={() => onPlayTrack(track)}>▶</button>
                <button
                  className={`row-more ${favoriteTitles.includes(track.title) ? 'is-favorite' : ''}`}
                  aria-label={favoriteTitles.includes(track.title) ? `Remove ${track.title} from favorites` : `Add ${track.title} to favorites`}
                  onClick={() => onToggleFavorite(track.title)}
                >
                  {favoriteTitles.includes(track.title) ? '♥' : '♡'}
                </button>
              </div>
            ))}
            {tracks.length === 0 && <p className="empty-search">No matching songs in your library.</p>}
          </div>
        </Panel>
      </section>
    </motion.div>
  )
}

function PlayerBar({
  historyMessage,
  currentSong,
  isPlaying,
  shuffle,
  repeatMode,
  playbackSeconds,
  playbackDuration,
  volume,
  onTogglePlayback,
  onPrevious,
  onNext,
  onToggleShuffle,
  onCycleRepeat,
  onVolumeChange,
  onOpenQueue,
  onOpenLyrics,
  onSeek,
}: {
  historyMessage: string
  currentSong: QueueSong | null
  isPlaying: boolean
  shuffle: boolean
  repeatMode: RepeatMode
  playbackSeconds: number
  playbackDuration: number
  volume: number
  onTogglePlayback: () => void
  onPrevious: () => void
  onNext: () => void
  onToggleShuffle: () => void
  onCycleRepeat: () => void
  onVolumeChange: (volume: number) => void
  onOpenQueue: () => void
  onOpenLyrics: () => void
  onSeek: (seconds: number) => void
}) {
  const progress = playbackDuration > 0 ? Math.min(100, (playbackSeconds / playbackDuration) * 100) : 0
  return (
    <footer className="bottom-player">
      <div className="bottom-track">
        <Cover initials={currentSong ? toTrack(currentSong).initials : '♪'} color={currentSong ? toTrack(currentSong).color : 'cover-purple'} small />
        <span><strong>{currentSong?.title || 'Nothing queued'}</strong><small>{currentSong?.artist || 'Choose a song from Local'}</small></span>
      </div>
      <div className="playback-center">
        <div className="playback-buttons">
          <button
            className={`playback-mode${shuffle ? ' is-on' : ''}`}
            aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
            aria-pressed={shuffle}
            onClick={onToggleShuffle}
          >
            <ShuffleIcon />
          </button>
          <button aria-label="Previous" onClick={onPrevious} disabled={!currentSong}>◀◀</button>
          <button className="bottom-play" aria-label={isPlaying ? 'Pause' : 'Play'} onClick={onTogglePlayback} disabled={!currentSong}>{isPlaying ? 'Ⅱ' : '▶'}</button>
          <button aria-label="Next" onClick={onNext} disabled={!currentSong}>▶▶</button>
          <button
            className={`playback-mode${repeatMode !== 'off' ? ' is-on' : ''}`}
            aria-label={
              repeatMode === 'off'
                ? 'Enable repeat'
                : repeatMode === 'all'
                  ? 'Repeat one song'
                  : 'Disable repeat'
            }
            aria-pressed={repeatMode !== 'off'}
            onClick={onCycleRepeat}
          >
            <RepeatIcon one={repeatMode === 'one'} />
          </button>
        </div>
        <div className="bottom-timeline">
          <small>{formatDuration(playbackSeconds)}</small>
          <input
            className="playback-range"
            aria-label="Playback position"
            type="range"
            min="0"
            max={playbackDuration || 1}
            step="0.1"
            value={Math.min(playbackSeconds, playbackDuration || 1)}
            disabled={!currentSong}
            style={{ background: `linear-gradient(to right, #ececf0 0%, #ececf0 ${progress}%, #54545e ${progress}%, #54545e 100%)` }}
            onChange={(event) => onSeek(Number(event.target.value))}
          />
          <small>{playbackDuration > 0 ? formatDuration(playbackDuration) : '--:--'}</small>
        </div>
      </div>
      <div className="player-tools">
        {historyMessage && <span className="audio-error" title={historyMessage}>{historyMessage}</span>}
        <button aria-label="Lyrics" onClick={onOpenLyrics} disabled={!currentSong}>▤</button>
        <button aria-label="Queue" onClick={onOpenQueue}>☷</button><span className="volume-icon">◖</span>
        <input
          className="volume-line"
          type="range"
          aria-label="Volume"
          min="0"
          max="1"
          step="0.01"
          value={volume}
          style={{
            background: `linear-gradient(to right, #dedee2 0%, #dedee2 ${volume * 100}%, #50505a ${volume * 100}%, #50505a 100%)`,
          }}
          onChange={(event) => onVolumeChange(Number(event.currentTarget.value))}
        />
      </div>
    </footer>
  )
}

function toTrack(song: LibrarySong): Track {
  const initials = song.title
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase() || '♪'
  const colorIndex = song.title.charCodeAt(0) % coverColors.length
  return {
    ...song,
    length: formatDuration(song.duration_seconds),
    initials,
    color: coverColors[colorIndex],
    genre: song.genre || 'Unknown',
  }
}

function getGenreOptions(tracks: Track[]): GenreOption[] {
  const counts = new Map<string, number>()
  for (const track of tracks) {
    if (track.genre === 'Unknown') continue
    counts.set(track.genre, (counts.get(track.genre) ?? 0) + 1)
  }

  return [...counts.entries()]
    .sort((first, second) => second[1] - first[1] || first[0].localeCompare(second[0]))
    .map(([name, count], index) => ({
      name,
      count,
      color: genreColors[index % genreColors.length],
    }))
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return '--:--'
  const rounded = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(rounded / 60)
  return `${minutes}:${String(rounded % 60).padStart(2, '0')}`
}

function getAudioPlaybackError(error: MediaError | null): string {
  switch (error?.code) {
    case 1:
      return 'Playback was interrupted.'
    case 2:
      return 'The audio file could not be reached. It may have been moved or removed.'
    case 3:
      return 'The audio file could not be decoded; it may be damaged or use an unsupported codec.'
    case 4:
      return 'This audio format is not supported by the player.'
    default:
      return 'Playback failed. Check this audio file.'
  }
}

function getAudioPlaybackStartError(error: unknown, audio: HTMLAudioElement | null): string {
  if (audio?.error) return getAudioPlaybackError(audio.error)
  if (error instanceof DOMException) {
    if (error.name === 'NotSupportedError') return 'This audio format is not supported by the player.'
    if (error.name === 'NotAllowedError') return 'Playback was blocked. Press Play to try again.'
    if (error.name === 'AbortError') return 'Playback was interrupted before the song could start.'
  }
  if (error instanceof Error) return `Playback could not start: ${error.message}`
  return 'Playback could not start. Check that the file still exists and is supported.'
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
    .sort((first, second) => first.time - second.time)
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

function calculateTasteMatch(first: TasteProfile | null, second: TasteProfile | null): number | null {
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
  return Math.round(Math.max(0, Math.min(1, dot / (firstNorm * secondNorm))) * 100)
}

function Panel({
  title,
  action,
  className = '',
  children,
}: {
  title: string
  action?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <section className={`panel ${className}`}>
      <div className="panel-heading"><h2>{title}</h2>{action && <button className="panel-action">{action}</button>}</div>
      {children}
    </section>
  )
}

function NavGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="nav-group"><h2>{title}</h2>{children}</div>
}

function NavItem({
  icon,
  label,
  active = false,
  onClick,
}: {
  icon: string
  label: string
  active?: boolean
  onClick: () => void
}) {
  return <button className={`nav-item ${active ? 'active' : ''}`} onClick={onClick}><span>{icon}</span>{label}</button>
}

function Cover({
  initials,
  color,
  small = false,
  large = false,
}: {
  initials: string
  color: string
  small?: boolean
  large?: boolean
}) {
  return <span className={`cover ${color} ${small ? 'cover-small' : ''} ${large ? 'cover-large' : ''}`} aria-hidden="true"><b>{initials}</b><i /></span>
}

function ShuffleIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path
        fill="currentColor"
        d="M13.151.922a.75.75 0 1 0-1.06 1.06L13.109 3H11.16a5 5 0 0 0-4.502 2.5 3 3 0 0 1 .259.547 6.5 6.5 0 0 1 5.059-2.547h1.95l-1.018 1.018a.75.75 0 0 0 1.06 1.06L15.98 3.89a.75.75 0 0 0 0-1.06zM2.5 3h1.627a5 5 0 0 1 3.236 1.2.75.75 0 0 0 .954-1.158A6.5 6.5 0 0 0 4.127 1.5H2.5a.75.75 0 0 0 0 1.5m10.609 10H11.16a5 5 0 0 1-4.502-2.5 3 3 0 0 0 .259-.547 6.5 6.5 0 0 0 5.059 2.547h1.95l-1.018-1.018a.75.75 0 1 1 1.06-1.06l2.829 2.828a.75.75 0 0 1 0 1.06L13.151 15.078a.75.75 0 1 1-1.06-1.06L13.109 13zM2.5 13h1.627a5 5 0 0 0 3.236-1.2.75.75 0 1 1 .954 1.158A6.5 6.5 0 0 1 4.127 14.5H2.5a.75.75 0 0 1 0-1.5"
      />
    </svg>
  )
}

function RepeatIcon({ one }: { one: boolean }) {
  return (
    <span className="repeat-icon">
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
        <path
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
          d="M17 2l4 4-4 4M3 12V8a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 12v4a4 4 0 0 1-4 4H3"
        />
      </svg>
      {one && <span className="repeat-one">1</span>}
    </span>
  )
}

export default App
