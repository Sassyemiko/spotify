import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { runCrossfadeProof, type CrossfadeProof } from './audio/runCrossfadeProof'
import { usePlayerStore, type QueueSong } from './store/player'

const TEST_DURATION_SECONDS = 6
const artists = [
  { name: 'Travis Scott', plays: '4.4M plays', initials: 'TS', color: 'cover-blue' },
  { name: 'Billie Eilish', plays: '2.0M plays', initials: 'BE', color: 'cover-rose' },
  { name: 'This Girl', plays: '1.8M plays', initials: 'TG', color: 'cover-teal' },
  { name: 'Kanye', plays: '1.5M plays', initials: 'K', color: 'cover-orange' },
  { name: 'Nicki Minaj', plays: '1.2M plays', initials: 'NM', color: 'cover-sand' },
  { name: 'Starboy', plays: '1.0M plays', initials: 'SB', color: 'cover-red' },
]
interface Track {
  title: string
  artist: string
  length: string
  initials: string
  color: string
  genre: string
}

interface Playlist {
  name: string
  description: string
  trackTitles: string[]
}

const featuredTrack: Track = {
  title: 'In My Feelings',
  artist: 'Camila Cabello',
  length: '3:42',
  initials: 'IM',
  color: 'cover-orange',
  genre: 'Pop',
}
const tracks: Track[] = [
  { title: 'Havana', artist: 'Camila Cabello', length: '3:45', initials: 'H', color: 'cover-orange', genre: 'Pop' },
  { title: 'Jesus Is King', artist: 'Kanye West', length: '3:45', initials: 'J', color: 'cover-sand', genre: 'Hip Hop' },
  { title: 'Closer', artist: 'The Chainsmokers', length: '3:45', initials: 'C', color: 'cover-rose', genre: 'Electronic' },
  { title: 'Lean On', artist: 'Major Lazer, DJ Snake', length: '3:45', initials: 'L', color: 'cover-violet', genre: 'Dance' },
]
const allTracks = [featuredTrack, ...tracks]
const genres = [
  { name: 'Dance', color: 'genre-blue' },
  { name: 'Electronic', color: 'genre-sand' },
  { name: 'Alternative', color: 'genre-orange' },
  { name: 'Hip Hop', color: 'genre-teal' },
  { name: 'Classical', color: 'genre-rose' },
  { name: 'Pop', color: 'genre-violet' },
]
const releases = [
  { title: 'The Times', artist: 'Bob Dylan', initials: 'BD', color: 'cover-sand' },
  { title: 'The Goat', artist: 'Polo G', initials: 'PG', color: 'cover-rose' },
  { title: 'Tiger & Roses', artist: 'Lilac Bloom', initials: 'LR', color: 'cover-violet' },
  { title: 'Spectrum', artist: 'Wolfchild', initials: 'SP', color: 'cover-teal' },
  { title: 'Violet', artist: 'Fendi Gyal', initials: 'V', color: 'cover-orange' },
  { title: 'Privacy', artist: 'Cardi B', initials: 'P', color: 'cover-blue' },
]

type View = 'home' | 'artist' | 'folder' | 'genres' | 'recent' | 'favorites' | 'playlist' | 'ai' | 'wrapped' | 'blend'

interface LibrarySong {
  id: number
  path: string
  title: string
  artist: string
  album: string
  genre?: string
  duration_seconds: number
}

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
  const [activeArtist, setActiveArtist] = useState('Hannah Wants')
  const [selectedGenre, setSelectedGenre] = useState<string | null>(null)
  const [favoriteTitles, setFavoriteTitles] = useState<string[]>([])
  const [recentTitles, setRecentTitles] = useState<string[]>([])
  const [playlists, setPlaylists] = useState<Playlist[]>([])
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
  const playSessionRef = useRef<{ startedAt: number; playId: Promise<number | null> } | null>(null)
  const {
    audioProofStatus,
    elapsedSeconds,
    error,
    setAudioProof,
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
  const isStartingRef = useRef(false)
  const proofRef = useRef<CrossfadeProof | null>(null)
  const timerRef = useRef<number | null>(null)
  const currentSong = currentIndex >= 0 ? queue[currentIndex] : null

  useEffect(() => {
    void loadLibrarySongs()
    return () => {
      finishPlayHistory()
      if (timerRef.current !== null) window.clearInterval(timerRef.current)
      proofRef.current?.stop()
    }
  }, [])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    if (!currentSong) {
      audio.pause()
      setIsPlaying(false)
      return
    }

    setPlaybackSeconds(0)
    setPlaybackDuration(currentSong.duration_seconds)
    void audio.play().catch(() => {
      setIsPlaying(false)
      setHistoryMessage('Could not play this song. Check that the library backend is running.')
    })
  }, [currentIndex, currentSong?.id, setIsPlaying])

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

  async function loadLibrarySongs() {
    try {
      const response = await fetch('http://127.0.0.1:8000/songs')
      if (!response.ok) throw new Error('Could not read the song library.')
      const data = (await response.json()) as { songs: LibrarySong[] }
      setLibrarySongs(data.songs)
      setLibraryMessage(`${data.songs.length} songs in your library`)
    } catch {
      setLibraryMessage('Library backend is not running.')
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
      const data = (await response.json()) as { detail?: string; found?: number; songs?: LibrarySong[] }
      if (!response.ok) throw new Error(data.detail || 'Could not scan this folder.')
      if (!data.songs || data.found === undefined) throw new Error('The library returned an invalid scan result.')
      setLibrarySongs(data.songs)
      setLibraryMessage(`Scanned ${data.found} music files in this folder`)
    } catch (cause) {
      setLibraryMessage(cause instanceof Error ? cause.message : 'Could not scan this folder.')
    } finally {
      setIsScanningFolder(false)
    }
  }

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
    setRecentTitles((current) => [currentSong.title, ...current.filter((title) => title !== currentSong.title)].slice(0, 20))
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
    const audio = audioRef.current
    if (!audio || !currentSong) return
    if (audio.paused) {
      try {
        await audio.play()
      } catch {
        setHistoryMessage('Could not start playback. Check the audio file and library backend.')
      }
    } else {
      audio.pause()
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

  async function startAudioTest() {
    if (isStartingRef.current || audioProofStatus === 'running') return

    isStartingRef.current = true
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
      setAudioProof('failed', 0, cause instanceof Error ? cause.message : 'Unable to start the Web Audio test.')
    } finally {
      isStartingRef.current = false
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

      saveMusicFolderSettings([...musicFolderSettings.folders, selectedFolder], true)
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

  function addTrackToPlaylist(title: string) {
    setPlaylists((current) => current.map((playlist) =>
      playlist.name === selectedPlaylist && !playlist.trackTitles.includes(title)
        ? { ...playlist, trackTitles: [...playlist.trackTitles, title] }
        : playlist,
    ))
  }

  function removeTrackFromPlaylist(title: string) {
    setPlaylists((current) => current.map((playlist) =>
      playlist.name === selectedPlaylist
        ? { ...playlist, trackTitles: playlist.trackTitles.filter((trackTitle) => trackTitle !== title) }
        : playlist,
    ))
  }

  function savePlaylistDetails(name: string, description: string): string | null {
    const trimmedName = name.trim()
    if (!trimmedName) return 'Enter a playlist name.'

    const duplicate = playlists.some(
      (playlist) =>
        playlist.name.toLowerCase() === trimmedName.toLowerCase() &&
        playlist.name !== selectedPlaylist,
    )
    if (duplicate) return 'A playlist with that name already exists.'

    setPlaylists((current) => current.map((playlist) =>
      playlist.name === selectedPlaylist
        ? { ...playlist, name: trimmedName, description: description.trim() }
        : playlist,
    ))
    setSelectedPlaylist(trimmedName)
    return null
  }

  function toggleFavorite(title: string) {
    setFavoriteTitles((current) =>
      current.includes(title) ? current.filter((item) => item !== title) : [...current, title],
    )
  }

  function createPlaylist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = playlistDraft.trim()
    if (!name) return

    const existing = playlists.find((playlist) => playlist.name.toLowerCase() === name.toLowerCase())
    const playlist = existing?.name ?? name
    if (!existing) {
      setPlaylists((current) => [...current, { name, description: '', trackTitles: [] }])
    }
    setSelectedPlaylist(playlist)
    setSearch('')
    setView('playlist')
    setPlaylistDraft('')
    setIsCreatePlaylistOpen(false)
  }

  function openCreatePlaylist() {
    setSearch('')
    setPlaylistDraft('')
    setIsCreatePlaylistOpen(true)
  }

  const filteredTracks = tracks.filter((track) =>
    `${track.title} ${track.artist}`.toLowerCase().includes(search.toLowerCase()),
  )
  const savedLibraryTracks = librarySongs.map(toTrack)
  const availablePlaylistTracks = [
    ...allTracks,
    ...savedLibraryTracks.filter((track) => !allTracks.some((demo) => demo.title === track.title)),
  ]
  const normalizedSearch = search.trim().toLowerCase()
  const searchResults = availablePlaylistTracks.filter((track) =>
    `${track.title} ${track.artist} ${track.genre}`.toLowerCase().includes(normalizedSearch),
  )
  const favoriteTracks = allTracks.filter((track) => favoriteTitles.includes(track.title))
  const favoriteLibraryTracks = savedLibraryTracks.filter((track) => favoriteTitles.includes(track.title))
  const recentTracks = recentTitles
    .map((title) => availablePlaylistTracks.find((track) => track.title === title))
    .filter((track): track is Track => track !== undefined)
  const allFavoriteTracks = [
    ...favoriteTracks,
    ...favoriteLibraryTracks.filter((track) => !favoriteTracks.some((demo) => demo.title === track.title)),
  ]
  const selectedGenreTracks = allTracks.filter((track) => track.genre === selectedGenre)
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
            <NavItem icon="♙" label="Artists" active={view === 'artist'} onClick={() => showArtist('Hannah Wants')} />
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
                key={playlist.name}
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
              onArtistClick={showArtist}
              onGenreClick={(genre) => {
                setSelectedGenre(genre)
                setView('genres')
              }}
              onToggleFavorite={toggleFavorite}
              favoriteTitles={favoriteTitles}
              filteredTracks={filteredTracks}
            />
          ) : view === 'artist' ? (
            <CollectionView
              artistName={activeArtist}
              isFolder={false}
              onArtistClick={showArtist}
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
              onPlaySong={(song) => setQueue([song])}
              onAddToQueue={addToQueue}
              favoriteTitles={favoriteTitles}
              onToggleFavorite={toggleFavorite}
            />
          ) : view === 'genres' ? (
            <GenresView
              selectedGenre={selectedGenre}
              tracks={selectedGenreTracks}
              onSelectGenre={setSelectedGenre}
              onToggleFavorite={toggleFavorite}
              favoriteTitles={favoriteTitles}
            />
          ) : view === 'recent' ? (
            <TrackCollection title="Recently played" tracks={recentTracks} emptyMessage="Tracks you play will show up here." />
          ) : view === 'favorites' ? (
            <TrackCollection
              title="Your favorites"
              tracks={allFavoriteTracks}
              emptyMessage="No favorites yet. Add a song with the heart button."
              favoriteTitles={favoriteTitles}
              onToggleFavorite={toggleFavorite}
            />
          ) : view === 'playlist' && activePlaylist ? (
            <PlaylistView
              playlist={activePlaylist}
              tracks={availablePlaylistTracks}
              onAddTrack={addTrackToPlaylist}
              onRemoveTrack={removeTrackFromPlaylist}
              onSaveDetails={savePlaylistDetails}
            />
          ) : view === 'ai' ? (
            <AIPlaylistView
              prompt={aiPrompt}
              songs={aiSongs}
              error={aiError}
              searchMethod={aiSearchMethod}
              isGenerating={isGeneratingPlaylist}
              onPromptChange={setAiPrompt}
              onSubmit={generateAIPlaylist}
              onPlayPlaylist={() => setQueue(aiSongs)}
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
        <PlayerBar
          audioProofStatus={audioProofStatus}
          elapsedSeconds={elapsedSeconds}
          error={error}
          historyMessage={historyMessage}
          onRunTest={startAudioTest}
          currentSong={currentSong}
          isPlaying={isPlaying}
          playbackSeconds={playbackSeconds}
          playbackDuration={playbackDuration}
          onTogglePlayback={() => void togglePlayback()}
          onPrevious={previous}
          onNext={next}
          onOpenQueue={() => setIsQueueOpen(true)}
          onOpenLyrics={() => setIsLyricsOpen(true)}
          onSeek={(seconds) => {
            if (!audioRef.current) return
            audioRef.current.currentTime = seconds
            setPlaybackSeconds(seconds)
          }}
        />
        {isQueueOpen && (
          <QueueDialog
            queue={queue}
            currentIndex={currentIndex}
            onPlayAt={(index) => playAt(index)}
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
              if (!audioRef.current) return
              audioRef.current.currentTime = seconds
              setPlaybackSeconds(seconds)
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
  onArtistClick,
  onGenreClick,
  onToggleFavorite,
  favoriteTitles,
  filteredTracks,
}: {
  onArtistClick: (artist: string) => void
  onGenreClick: (genre: string) => void
  onToggleFavorite: (title: string) => void
  favoriteTitles: string[]
  filteredTracks: typeof tracks
}) {
  return (
    <motion.div className="dashboard home-dashboard" key="home" initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }}>
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow"><i /> Trending new hits</span>
          <h1>In My Feelings</h1>
          <div className="hero-meta"><button onClick={() => onArtistClick('Camila Cabello')}>Camila Cabello</button><span>63 Million Plays</span></div>
          <div className="hero-actions">
            <button className="primary-button">Listen Now <span>▶</span></button>
            <button
              className="round-button"
              aria-label={favoriteTitles.includes(featuredTrack.title) ? 'Remove from favorites' : 'Add to favorites'}
              aria-pressed={favoriteTitles.includes(featuredTrack.title)}
              onClick={() => onToggleFavorite(featuredTrack.title)}
            >
              {favoriteTitles.includes(featuredTrack.title) ? '♥' : '♡'}
            </button>
          </div>
          <div className="hero-dots"><i className="selected" /><i /><i /><i /></div>
        </div>
        <div className="hero-portrait" aria-hidden="true">
          <div className="portrait-halo" />
          <div className="portrait-silhouette"><span /></div>
          <div className="portrait-shade" />
        </div>
        <div className="hero-edge-controls"><span>⋮</span><span>⌄</span><span>⌃</span></div>
      </section>

      <section className="home-content-grid">
        <div className="home-left-column">
          <Panel title="Top Artists" action="See all">
            <div className="artist-strip">
              {artists.map((artist) => (
                <button className="artist-card" key={artist.name} onClick={() => onArtistClick(artist.name)}>
                  <Cover initials={artist.initials} color={artist.color} />
                  <strong>{artist.name}</strong><small>{artist.plays}</small>
                </button>
              ))}
            </div>
          </Panel>
          <div className="home-bottom-grid">
            <Panel title="Genres" action="See all">
              <div className="genre-grid">
                {genres.map((genre) => (
                  <button className={`genre-tile ${genre.color}`} key={genre.name} onClick={() => onGenreClick(genre.name)}>
                  <span>{genre.name}</span>
                  </button>
                ))}
              </div>
            </Panel>
            <Panel title="Top Charts" action="See all">
              <div className="chart-list">
                {filteredTracks.map((track, index) => (
                  <div className="chart-row" key={track.title}>
                    <span className="rank">{String(index + 1).padStart(2, '0')}</span>
                    <Cover initials={track.initials} color={track.color} small />
                    <span className="chart-track"><strong>{track.title}</strong><small>{track.artist}</small></span>
                    <small className="track-duration">{track.length}</small>
                    <button className="tiny-play" aria-label={`Play ${track.title}`}>▶</button>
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
                {filteredTracks.length === 0 && <p className="empty-search">No matching tracks</p>}
              </div>
            </Panel>
          </div>
        </div>
        <aside className="featured-player">
          <div className="panel-heading"><h2>Player</h2><button className="subtle-icon" aria-label="More player options">♫</button></div>
          <Cover initials="BE" color="cover-purple" large />
          <div className="featured-track-title">Butterfly Effect</div>
          <button className="featured-artist" onClick={() => onArtistClick('Travis Scott')}>Travis Scott</button>
          <span className="album-year">Birds in the Trap Sing McKnight · 2020</span>
          <div className="scrubber"><span>2:45</span><div><i /></div><span>1:02</span></div>
          <div className="featured-controls">
            <button aria-label="Shuffle">⤨</button><button aria-label="Previous">◀◀</button>
            <button className="play-large" aria-label="Play">▶</button>
            <button aria-label="Next">▶▶</button><button aria-label="Repeat">⤻</button>
          </div>
          <button className="lyrics-link">⌄ <span>Lyrics</span></button>
        </aside>
      </section>
    </motion.div>
  )
}

function GenresView({
  selectedGenre,
  tracks: genreTracks,
  onSelectGenre,
  onToggleFavorite,
  favoriteTitles,
}: {
  selectedGenre: string | null
  tracks: Track[]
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
        <p>Choose a genre to browse its tracks.</p>
      </div>
      <div className="genre-browser-grid">
        {genres.map((genre) => (
          <button
            className={`genre-browser-card ${genre.color}`}
            key={genre.name}
            onClick={() => onSelectGenre(genre.name)}
          >
            <span className="genre-card-icon">♫</span>
            <strong>{genre.name}</strong>
            <small>{allTracks.filter((track) => track.genre === genre.name).length} tracks</small>
            <span className="genre-card-arrow">→</span>
          </button>
        ))}
      </div>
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
  onAddTrack,
  onRemoveTrack,
  onSaveDetails,
}: {
  playlist: Playlist
  tracks: Track[]
  onAddTrack: (title: string) => void
  onRemoveTrack: (title: string) => void
  onSaveDetails: (name: string, description: string) => string | null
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
  const playlistTracks = playlist.trackTitles
    .map((title) => tracks.find((track) => track.title === title))
    .filter((track): track is Track => track !== undefined)

  function submitDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const error = onSaveDetails(nameDraft, descriptionDraft)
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
              const isAdded = playlist.trackTitles.includes(track.title)
              return (
                <div className="playlist-search-result" key={track.title}>
                  <Cover initials={track.initials} color={track.color} small />
                  <span className="library-track-details">
                    <strong>{track.title}</strong>
                    <small>{track.artist} · {track.genre}</small>
                  </span>
                  <button
                    className="playlist-track-action"
                    disabled={isAdded}
                    onClick={() => onAddTrack(track.title)}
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
                <div className="library-track-row" key={track.title}>
                  <span className="rank">{String(index + 1).padStart(2, '0')}</span>
                  <Cover initials={track.initials} color={track.color} small />
                  <span className="library-track-details">
                    <strong>{track.title}</strong>
                    <small>{track.artist} · {track.genre}</small>
                  </span>
                  <small className="track-duration">{track.length}</small>
                  <button
                    className="playlist-track-remove"
                    aria-label={`Remove ${track.title} from playlist`}
                    onClick={() => onRemoveTrack(track.title)}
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
  isFolder,
  onArtistClick,
}: {
  artistName: string
  isFolder: boolean
  onArtistClick: (artist: string) => void
}) {
  return (
    <motion.div className="dashboard collection-dashboard" key={`${artistName}-${isFolder}`} initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }}>
      <section className="collection-hero">
        <div className="collection-copy">
          <span className="eyebrow"><i /> {isFolder ? 'Your music collection' : 'Trending new hits'}</span>
          <h1>{isFolder ? 'Your Library' : 'In For The Kill'}</h1>
          <button className="collection-artist" onClick={() => onArtistClick(isFolder ? 'Hannah Wants' : artistName)}>
            {isFolder ? 'Local folder · 128 tracks' : artistName}
          </button>
          <div className="collection-meta"><span>▶ &nbsp;171.1M plays</span></div>
          <div className="collection-actions"><button className="play-inline" aria-label="Play collection">▶</button><button aria-label="Favorite collection">♡</button></div>
        </div>
        <div className="collection-portrait" aria-hidden="true">
          <div className="collection-light" />
          <div className="collection-face"><span /></div>
          <div className="collection-fade" />
        </div>
      </section>

      <section className="collection-grid">
        <Panel title="Trending Charts" action="See all" className="trending-panel">
          <div className="release-strip">
            {[
              ['Beginnings', 'Don Wesch', 'BW', 'cover-sand'],
              ['Rob Dylan', 'The Times', 'RD', 'cover-rose'],
              ['Sailor Dance', 'Sailor Dance', 'SD', 'cover-blue'],
              ['Starboy', 'The Weeknd', 'SB', 'cover-orange'],
              ['Spectrum', 'Wolfchild', 'SP', 'cover-teal'],
              ['Tiger Blossom', 'DJ 77', 'TB', 'cover-violet'],
              ['The Goat', 'Polo G', 'G', 'cover-red'],
            ].map(([title, artist, initials, color]) => (
              <button className="release-card" key={title} onClick={() => onArtistClick(artist)}>
                <Cover initials={initials} color={color} />
                <strong>{title}</strong><small>{artist}</small>
              </button>
            ))}
          </div>
        </Panel>
        <Panel title="New releases" action="See all" className="new-releases-panel">
          <div className="release-list">
            {releases.map((release, index) => (
              <button className="release-row" key={release.title} onClick={() => onArtistClick(release.artist)}>
                <Cover initials={release.initials} color={release.color} small />
                <span className="release-info"><strong>{release.title}</strong><small>{release.artist}</small></span>
                <small className="release-plays">{(3.2 - index * 0.31).toFixed(2)}M</small>
                <span className="release-heart">♡</span>
              </button>
            ))}
          </div>
        </Panel>
        <Panel title="Top Charts" action="See all" className="top-charts-panel">
          <div className="ranked-albums">
            {[
              ['Starboy', 'The Weeknd', 'SB', 'cover-orange', '1'],
              ['The Goat', 'Polo G', 'G', 'cover-rose', '2'],
              ['Privacy', 'Cardi B', 'P', 'cover-blue', '3'],
            ].map(([title, artist, initials, color, rank]) => (
              <button className="ranked-album" key={title} onClick={() => onArtistClick(artist)}>
                <strong className="big-rank">{rank}<sup>↗</sup></strong>
                <Cover initials={initials} color={color} />
                <span><b>{title}</b><small>{artist}</small><i>★★★★★</i></span>
              </button>
            ))}
          </div>
        </Panel>
        <Panel title="Trending Charts" action="See all" className="track-chart-panel">
          <div className="collection-track-list">
            {[
              ['Spectrum', 'Wolfchild', 'House', '02:45', 'SP', 'cover-teal'],
              ['Bicon', 'Enrico', 'Pop', '02:15', 'B', 'cover-blue'],
              ['Folk', 'Royal Gums', 'Indie', '03:05', 'F', 'cover-sand'],
              ['Hajime', 'Miyagi', 'Pop', '02:50', 'H', 'cover-violet'],
              ['The Smiths', 'The Queen Is Dead', 'Rock', '02:40', 'S', 'cover-rose'],
            ].map(([title, artist, genre, duration, initials, color], index) => (
              <div className="collection-track-row" key={title}>
                <span className="rank">{String(index + 1).padStart(2, '0')}</span>
                <Cover initials={initials} color={color} small />
                <span className="collection-track-info"><strong>{title}</strong><small>{artist}</small></span>
                <small className="track-genre">{genre}</small>
                <small className="track-duration">{duration}</small>
                <button className="row-play" aria-label={`Play ${title}`}>▶</button>
                <button className="row-more" aria-label={`More about ${title}`}>♡</button>
              </div>
            ))}
          </div>
        </Panel>
      </section>
    </motion.div>
  )
}

function PlayerBar({
  audioProofStatus,
  elapsedSeconds,
  error,
  historyMessage,
  onRunTest,
  currentSong,
  isPlaying,
  playbackSeconds,
  playbackDuration,
  onTogglePlayback,
  onPrevious,
  onNext,
  onOpenQueue,
  onOpenLyrics,
  onSeek,
}: {
  audioProofStatus: 'idle' | 'running' | 'passed' | 'failed'
  elapsedSeconds: number
  error: string | null
  historyMessage: string
  onRunTest: () => void
  currentSong: QueueSong | null
  isPlaying: boolean
  playbackSeconds: number
  playbackDuration: number
  onTogglePlayback: () => void
  onPrevious: () => void
  onNext: () => void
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
          <button aria-label="Previous" onClick={onPrevious} disabled={!currentSong}>◀◀</button>
          <button className="bottom-play" aria-label={isPlaying ? 'Pause' : 'Play'} onClick={onTogglePlayback} disabled={!currentSong}>{isPlaying ? 'Ⅱ' : '▶'}</button>
          <button aria-label="Next" onClick={onNext} disabled={!currentSong}>▶▶</button>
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
          <small>{formatDuration(playbackDuration)}</small>
        </div>
      </div>
      <div className="player-tools">
        {historyMessage && <span className="audio-error" title={historyMessage}>History error</span>}
        {error && <span className="audio-error" title={error}>Audio error</span>}
        <button
          className={`audio-test-button ${audioProofStatus}`}
          onClick={onRunTest}
          disabled={audioProofStatus === 'running'}
          title={error ?? 'Run the six-second Web Audio crossfade test'}
        >
          <span>{audioProofStatus === 'running' ? `${elapsedSeconds.toFixed(0)}s` : '6s'}</span>
          {audioProofStatus === 'running' ? 'Testing' : audioProofStatus === 'passed' ? 'Audio passed' : audioProofStatus === 'failed' ? 'Retry audio test' : 'Audio test'}
        </button>
        <button aria-label="Lyrics" onClick={onOpenLyrics} disabled={!currentSong}>▤</button>
        <button aria-label="Queue" onClick={onOpenQueue}>☷</button><span className="volume-icon">◖</span>
        <div className="volume-line"><i /></div>
      </div>
    </footer>
  )
}

function toTrack(song: LibrarySong): Track {
  const colors = ['cover-blue', 'cover-rose', 'cover-teal', 'cover-orange', 'cover-sand', 'cover-violet']
  const initials = song.title
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase() || '♪'
  const colorIndex = song.title.charCodeAt(0) % colors.length
  return {
    title: song.title,
    artist: song.artist,
    length: formatDuration(song.duration_seconds),
    initials,
    color: colors[colorIndex],
    genre: song.genre || 'Unknown',
  }
}

function formatDuration(seconds: number): string {
  const rounded = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(rounded / 60)
  return `${minutes}:${String(rounded % 60).padStart(2, '0')}`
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

export default App
