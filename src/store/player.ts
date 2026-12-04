import { create } from 'zustand'

export type AudioProofStatus = 'idle' | 'running' | 'passed' | 'failed'

export interface QueueSong {
  id: number
  path: string
  title: string
  artist: string
  album: string
  duration_seconds: number
}

interface PlayerState {
  queue: QueueSong[]
  currentIndex: number
  isPlaying: boolean
  setQueue: (songs: QueueSong[]) => void
  addToQueue: (song: QueueSong) => void
  clearQueue: () => void
  playAt: (index: number) => void
  next: () => void
  previous: () => void
  setIsPlaying: (isPlaying: boolean) => void
  audioProofStatus: AudioProofStatus
  elapsedSeconds: number
  error: string | null
  setAudioProof: (status: AudioProofStatus, elapsedSeconds?: number, error?: string | null) => void
}

export const usePlayerStore = create<PlayerState>((set) => ({
  queue: [],
  currentIndex: -1,
  isPlaying: false,
  setQueue: (queue) => set({ queue, currentIndex: queue.length > 0 ? 0 : -1 }),
  addToQueue: (song) => set((state) => {
    const queue = [...state.queue, song]
    return { queue, currentIndex: state.currentIndex === -1 ? 0 : state.currentIndex }
  }),
  clearQueue: () => set({ queue: [], currentIndex: -1, isPlaying: false }),
  playAt: (currentIndex) => set((state) => ({
    currentIndex: state.queue[currentIndex] ? currentIndex : -1,
  })),
  next: () => set((state) => ({
    currentIndex: state.queue.length === 0
      ? -1
      : (state.currentIndex + 1) % state.queue.length,
  })),
  previous: () => set((state) => ({
    currentIndex: state.queue.length === 0
      ? -1
      : (state.currentIndex - 1 + state.queue.length) % state.queue.length,
  })),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  audioProofStatus: 'idle',
  elapsedSeconds: 0,
  error: null,
  setAudioProof: (audioProofStatus, elapsedSeconds = 0, error = null) =>
    set({ audioProofStatus, elapsedSeconds, error }),
}))
