import { create } from 'zustand'

export type AudioProofStatus = 'idle' | 'running' | 'passed' | 'failed'

interface PlayerState {
  queue: string[]
  audioProofStatus: AudioProofStatus
  elapsedSeconds: number
  error: string | null
  setAudioProof: (status: AudioProofStatus, elapsedSeconds?: number, error?: string | null) => void
}

export const usePlayerStore = create<PlayerState>((set) => ({
  queue: [],
  audioProofStatus: 'idle',
  elapsedSeconds: 0,
  error: null,
  setAudioProof: (audioProofStatus, elapsedSeconds = 0, error = null) =>
    set({ audioProofStatus, elapsedSeconds, error }),
}))
