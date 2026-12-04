const TEST_DURATION_SECONDS = 6
const CROSSFADE_START_SECONDS = 2.25
const CROSSFADE_END_SECONDS = 3.75

export interface CrossfadeProof {
  context: AudioContext
  startedAt: number
  finishAt: number
  stop: () => void
}

export async function runCrossfadeProof(): Promise<CrossfadeProof> {
  const context = new AudioContext()

  try {
    await context.resume()

    const startedAt = context.currentTime + 0.05
    const firstGain = context.createGain()
    const secondGain = context.createGain()
    const firstSong = context.createOscillator()
    const secondSong = context.createOscillator()

    firstSong.frequency.value = 220
    secondSong.frequency.value = 330

    firstGain.gain.setValueAtTime(0, startedAt)
    firstGain.gain.linearRampToValueAtTime(0.7, startedAt + 0.1)
    firstGain.gain.setValueAtTime(0.7, startedAt + CROSSFADE_START_SECONDS)
    firstGain.gain.linearRampToValueAtTime(0, startedAt + CROSSFADE_END_SECONDS)

    secondGain.gain.setValueAtTime(0, startedAt + CROSSFADE_START_SECONDS)
    secondGain.gain.linearRampToValueAtTime(0.7, startedAt + CROSSFADE_END_SECONDS)
    secondGain.gain.setValueAtTime(0.7, startedAt + TEST_DURATION_SECONDS - 0.1)
    secondGain.gain.linearRampToValueAtTime(0, startedAt + TEST_DURATION_SECONDS)

    firstSong.connect(firstGain)
    secondSong.connect(secondGain)
    firstGain.connect(context.destination)
    secondGain.connect(context.destination)

    firstSong.start(startedAt)
    firstSong.stop(startedAt + CROSSFADE_END_SECONDS + 0.05)
    secondSong.start(startedAt + CROSSFADE_START_SECONDS)
    secondSong.stop(startedAt + TEST_DURATION_SECONDS + 0.05)

    return {
      context,
      startedAt,
      finishAt: startedAt + TEST_DURATION_SECONDS,
      stop: () => {
        firstSong.stop()
        secondSong.stop()
        void context.close()
      },
    }
  } catch (error) {
    await context.close()
    throw error
  }
}
