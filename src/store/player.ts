import { create } from 'zustand'

export type AudioProofStatus = 'idle' | 'running' | 'passed' | 'failed'
export type RepeatMode = 'off' | 'all' | 'one'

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
  shuffle: boolean
  repeatMode: RepeatMode
  shuffleBag: number[]
  shuffleFuture: number[]
  setQueue: (songs: QueueSong[]) => void
  addToQueue: (song: QueueSong) => void
  clearQueue: () => void
  playAt: (index: number) => void
  toggleShuffle: () => void
  cycleRepeatMode: () => void
  next: () => void
  previous: () => void
  setIsPlaying: (isPlaying: boolean) => void
  audioProofStatus: AudioProofStatus
  elapsedSeconds: number
  error: string | null
  setAudioProof: (status: AudioProofStatus, elapsedSeconds?: number, error?: string | null) => void
}

type NavigationState = Pick<
  PlayerState,
  'queue' | 'currentIndex' | 'shuffle' | 'repeatMode' | 'shuffleBag'
>

function shuffledIndexes(length: number, excludedIndex: number): number[] {
  const indexes = Array.from({ length }, (_, index) => index)
    .filter((index) => index !== excludedIndex)
  for (let index = indexes.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1))
    const currentIndex = indexes[index]
    indexes[index] = indexes[swapIndex]
    indexes[swapIndex] = currentIndex
  }
  return indexes
}

export function peekNextIndex(state: NavigationState): number {
  const { queue, currentIndex, shuffle, repeatMode, shuffleBag } = state
  if (queue.length === 0 || currentIndex < 0 || currentIndex >= queue.length) return -1

  if (shuffle) {
    const nextInBag = shuffleBag.find(
      (index) => index >= 0 && index < queue.length && index !== currentIndex,
    )
    if (nextInBag !== undefined) return nextInBag
    if (repeatMode !== 'all') return -1
    if (queue.length === 1) return currentIndex
    return (currentIndex + 1) % queue.length
  }

  if (currentIndex + 1 < queue.length) return currentIndex + 1
  return repeatMode === 'all' ? 0 : -1
}

export const usePlayerStore = create<PlayerState>((set) => ({
  queue: [],
  currentIndex: -1,
  isPlaying: false,
  shuffle: false,
  repeatMode: 'off',
  shuffleBag: [],
  shuffleFuture: [],
  setQueue: (queue) => set((state) => ({
    queue,
    currentIndex: queue.length > 0 ? 0 : -1,
    shuffleBag: state.shuffle ? shuffledIndexes(queue.length, queue.length > 0 ? 0 : -1) : [],
    shuffleFuture: [],
  })),
  addToQueue: (song) => set((state) => {
    const queue = [...state.queue, song]
    const currentIndex = state.currentIndex === -1 ? 0 : state.currentIndex
    const addedIndex = queue.length - 1
    const shuffleBag = [...state.shuffleBag]
    if (state.shuffle && addedIndex !== currentIndex) {
      const insertionIndex = Math.floor(Math.random() * (shuffleBag.length + 1))
      shuffleBag.splice(insertionIndex, 0, addedIndex)
    }
    return { queue, currentIndex, shuffleBag }
  }),
  clearQueue: () => set({
    queue: [],
    currentIndex: -1,
    isPlaying: false,
    shuffleBag: [],
    shuffleFuture: [],
  }),
  playAt: (currentIndex) => set((state) => {
    if (!state.queue[currentIndex]) {
      return { currentIndex: -1, shuffleBag: [], shuffleFuture: [] }
    }
    return {
      currentIndex,
      shuffleBag: state.shuffle ? shuffledIndexes(state.queue.length, currentIndex) : [],
      shuffleFuture: [],
    }
  }),
  toggleShuffle: () => set((state) => {
    const shuffle = !state.shuffle
    return {
      shuffle,
      shuffleBag: shuffle
        ? shuffledIndexes(state.queue.length, state.currentIndex)
        : [],
      shuffleFuture: [],
    }
  }),
  cycleRepeatMode: () => set((state) => ({
    repeatMode: state.repeatMode === 'off'
      ? 'all'
      : state.repeatMode === 'all' ? 'one' : 'off',
  })),
  next: () => set((state) => {
    const currentIndex = peekNextIndex(state)
    if (currentIndex < 0) return {}

    if (!state.shuffle) return { currentIndex }

    const shuffleBag = state.shuffleBag.filter(
      (index) => index !== currentIndex && index !== state.currentIndex,
    )
    if (shuffleBag.length === 0 && state.repeatMode === 'all' && state.queue.length > 1) {
      return {
        currentIndex,
        shuffleBag: shuffledIndexes(state.queue.length, currentIndex),
        shuffleFuture: state.currentIndex === currentIndex
          ? state.shuffleFuture
          : [...state.shuffleFuture, state.currentIndex].slice(-state.queue.length),
      }
    }
    return {
      currentIndex,
      shuffleBag,
      shuffleFuture: state.currentIndex === currentIndex
        ? state.shuffleFuture
        : [...state.shuffleFuture, state.currentIndex].slice(-state.queue.length),
    }
  }),
  previous: () => set((state) => {
    if (state.queue.length === 0 || state.currentIndex < 0) return {}

    if (!state.shuffle) {
      return {
        currentIndex: (state.currentIndex - 1 + state.queue.length) % state.queue.length,
      }
    }

    const previousIndex = state.shuffleFuture.length > 0
      ? state.shuffleFuture[state.shuffleFuture.length - 1]
      : (state.currentIndex - 1 + state.queue.length) % state.queue.length
    if (previousIndex === state.currentIndex) return {}
    return {
      currentIndex: previousIndex,
      shuffleBag: [
        state.currentIndex,
        ...state.shuffleBag.filter((index) => index !== state.currentIndex && index !== previousIndex),
      ],
      shuffleFuture: state.shuffleFuture.length > 0
        ? state.shuffleFuture.slice(0, -1)
        : state.shuffleFuture,
    }
  }),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  audioProofStatus: 'idle',
  elapsedSeconds: 0,
  error: null,
  setAudioProof: (audioProofStatus, elapsedSeconds = 0, error = null) =>
    set({ audioProofStatus, elapsedSeconds, error }),
}))
