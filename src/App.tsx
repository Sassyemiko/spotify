import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { runCrossfadeProof, type CrossfadeProof } from './audio/runCrossfadeProof'
import { usePlayerStore } from './store/player'

const TEST_DURATION_SECONDS = 6
const artists = [
  { name: 'Travis Scott', plays: '4.4M plays', initials: 'TS', color: 'cover-blue' },
  { name: 'Billie Eilish', plays: '2.0M plays', initials: 'BE', color: 'cover-rose' },
  { name: 'This Girl', plays: '1.8M plays', initials: 'TG', color: 'cover-teal' },
  { name: 'Kanye', plays: '1.5M plays', initials: 'K', color: 'cover-orange' },
  { name: 'Nicki Minaj', plays: '1.2M plays', initials: 'NM', color: 'cover-sand' },
  { name: 'Starboy', plays: '1.0M plays', initials: 'SB', color: 'cover-red' },
]
const tracks = [
  { title: 'Havana', artist: 'Camila Cabello', length: '3:45', initials: 'H', color: 'cover-orange' },
  { title: 'Jesus Is King', artist: 'Kanye West', length: '3:45', initials: 'J', color: 'cover-sand' },
  { title: 'Closer', artist: 'The Chainsmokers', length: '3:45', initials: 'C', color: 'cover-rose' },
  { title: 'Lean On', artist: 'Major Lazer, DJ Snake', length: '3:45', initials: 'L', color: 'cover-violet' },
]
const releases = [
  { title: 'The Times', artist: 'Bob Dylan', initials: 'BD', color: 'cover-sand' },
  { title: 'The Goat', artist: 'Polo G', initials: 'PG', color: 'cover-rose' },
  { title: 'Tiger & Roses', artist: 'Lilac Bloom', initials: 'LR', color: 'cover-violet' },
  { title: 'Spectrum', artist: 'Wolfchild', initials: 'SP', color: 'cover-teal' },
  { title: 'Violet', artist: 'Fendi Gyal', initials: 'V', color: 'cover-orange' },
  { title: 'Privacy', artist: 'Cardi B', initials: 'P', color: 'cover-blue' },
]

type View = 'home' | 'artist' | 'folder'

function App() {
  const [view, setView] = useState<View>('home')
  const [activeArtist, setActiveArtist] = useState('Hannah Wants')
  const [search, setSearch] = useState('')
  const { audioProofStatus, elapsedSeconds, error, setAudioProof } = usePlayerStore()
  const isStartingRef = useRef(false)
  const proofRef = useRef<CrossfadeProof | null>(null)
  const timerRef = useRef<number | null>(null)

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current)
    proofRef.current?.stop()
  }, [])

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
    setActiveArtist(name)
    setView('artist')
  }

  const filteredTracks = tracks.filter((track) =>
    `${track.title} ${track.artist}`.toLowerCase().includes(search.toLowerCase()),
  )

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <button className="brand" onClick={() => setView('home')} aria-label="Groovy home">
          <span className="brand-mark">♪</span> Groovy<span className="brand-dot">.</span>
        </button>

        <nav className="side-nav" aria-label="Main navigation">
          <NavGroup title="Menu">
            <NavItem icon="⌂" label="Explore" active={view === 'home'} onClick={() => setView('home')} />
            <NavItem icon="◈" label="Genres" onClick={() => setView('home')} />
            <NavItem icon="▣" label="Albums" onClick={() => setView('home')} />
            <NavItem icon="♙" label="Artists" active={view === 'artist'} onClick={() => showArtist('Hannah Wants')} />
            <NavItem icon="◉" label="Radio" onClick={() => setView('home')} />
          </NavGroup>
          <NavGroup title="Library">
            <NavItem icon="◷" label="Recent" onClick={() => setView('folder')} />
            <NavItem icon="▤" label="Albums" onClick={() => setView('folder')} />
            <NavItem icon="♡" label="Favorites" onClick={() => setView('folder')} />
            <NavItem icon="▰" label="Local" active={view === 'folder'} onClick={() => setView('folder')} />
          </NavGroup>
          <NavGroup title="Playlist">
            <NavItem icon="＋" label="Create New" onClick={() => setView('folder')} />
            <NavItem icon="♫" label="Design Flow" onClick={() => setView('folder')} />
            <NavItem icon="♫" label="Best of 2020" onClick={() => setView('folder')} />
            <NavItem icon="♫" label="Nirvana Jams" onClick={() => setView('folder')} />
          </NavGroup>
        </nav>

        <button className="sidebar-now-playing" onClick={() => showArtist('Travis Scott')}>
          <Cover initials="TS" color="cover-blue" small />
          <span><strong>Goosebumps</strong><small>Travis Scott</small></span>
          <span className="playing-bars" aria-label="Now playing"><i /><i /><i /></span>
        </button>
      </aside>

      <section className="main-panel">
        <header className="topbar">
          <div className="top-tabs">
            <button className={view === 'home' ? 'top-tab active' : 'top-tab'} onClick={() => setView('home')}>Music</button>
            <button className="top-tab" onClick={() => setView('folder')}>Podcast</button>
            <button className="top-tab" onClick={() => setView('folder')}>Live</button>
          </div>
          <label className="search-box">
            <span>⌕</span>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Type here to search" />
            <kbd>⌘ K</kbd>
          </label>
          <div className="top-actions">
            <button className="icon-button notification-button" aria-label="Notifications">♧<i /></button>
            <button className="icon-button" aria-label="Settings">⚙</button>
            <button className="profile-button"><span className="profile-avatar">D</span><span>Dave Cooper</span><b>⌄</b></button>
          </div>
        </header>

        <div className="content-scroll">
          {view === 'home' ? (
            <HomeView onArtistClick={showArtist} filteredTracks={filteredTracks} />
          ) : (
            <CollectionView
              artistName={view === 'artist' ? activeArtist : 'Your Local Library'}
              isFolder={view === 'folder'}
              onArtistClick={showArtist}
            />
          )}
        </div>

        <PlayerBar
          audioProofStatus={audioProofStatus}
          elapsedSeconds={elapsedSeconds}
          error={error}
          onRunTest={startAudioTest}
        />
      </section>
    </main>
  )
}

function HomeView({
  onArtistClick,
  filteredTracks,
}: {
  onArtistClick: (artist: string) => void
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
            <button className="round-button" aria-label="Add to favorites">♡</button>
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
                {[
                  ['Dance', 'Beat', 'genre-blue'], ['Electro', 'Pop', 'genre-sand'],
                  ['Alternative', 'Indie', 'genre-orange'], ['Hip', 'Hop', 'genre-teal'],
                  ['Classical', 'Period', 'genre-rose'], ['Hip Hop', 'Rap', 'genre-violet'],
                ].map(([first, second, color]) => (
                  <button className={`genre-tile ${color}`} key={`${first}-${second}`}><span>{first}</span><b>{second}</b></button>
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
                    <button className="row-more" aria-label={`More about ${track.title}`}>•••</button>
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
  onRunTest,
}: {
  audioProofStatus: 'idle' | 'running' | 'passed' | 'failed'
  elapsedSeconds: number
  error: string | null
  onRunTest: () => void
}) {
  return (
    <footer className="bottom-player">
      <div className="bottom-track">
        <Cover initials="BE" color="cover-purple" small />
        <span><strong>Butterfly Effect</strong><small>Travis Scott</small></span>
        <button className="bottom-heart" aria-label="Like track">♡</button>
      </div>
      <div className="playback-center">
        <div className="playback-buttons">
          <button aria-label="Shuffle">⤨</button><button aria-label="Previous">◀◀</button>
          <button className="bottom-play" aria-label="Play">▶</button>
          <button aria-label="Next">▶▶</button><button aria-label="Repeat">⤻</button>
        </div>
        <div className="bottom-timeline"><small>2:45</small><div className="scrubber-line"><i /></div><small>1:02</small></div>
      </div>
      <div className="player-tools">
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
        <button aria-label="Lyrics">▤</button><button aria-label="Queue">☷</button><span className="volume-icon">◖</span>
        <div className="volume-line"><i /></div>
      </div>
    </footer>
  )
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
