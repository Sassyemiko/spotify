export class AudioDeckController {
  private activeIndex = 0

  constructor(private readonly decks: [HTMLAudioElement, HTMLAudioElement]) {}

  get activeAudio(): HTMLAudioElement {
    return this.decks[this.activeIndex]
  }

  get standbyAudio(): HTMLAudioElement {
    return this.decks[1 - this.activeIndex]
  }

  isActive(audio: HTMLAudioElement): boolean {
    return audio === this.activeAudio
  }

  setCurrentSource(source: string): boolean {
    const active = this.activeAudio
    this.standbyAudio.pause()
    if (active.getAttribute('src') === source) return false

    active.pause()
    active.src = source
    active.load()
    return true
  }

  preloadNext(source: string | null): void {
    const standby = this.standbyAudio
    if (standby.getAttribute('src') === source) return

    standby.pause()
    if (source) {
      standby.src = source
    } else {
      standby.removeAttribute('src')
    }
    standby.load()
  }

  activatePreloadedNext(source: string): boolean {
    if (
      this.standbyAudio.getAttribute('src') !== source ||
      this.standbyAudio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA
    ) {
      return false
    }

    this.activeAudio.pause()
    this.activeIndex = 1 - this.activeIndex
    return true
  }

  playActive(): Promise<void> {
    return this.activeAudio.play()
  }

  pause(): void {
    this.activeAudio.pause()
    this.standbyAudio.pause()
  }

  dispose(): void {
    this.decks.forEach((deck) => deck.pause())
  }
}
