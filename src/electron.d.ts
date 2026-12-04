interface ElectronAPI {
  chooseMusicFolder(): Promise<string | null>
}

interface Window {
  electronAPI?: ElectronAPI
}
