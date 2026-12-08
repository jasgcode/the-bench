import { create } from 'zustand'

interface AudioState {
  muted: boolean
  volume: number
  setMuted: (muted: boolean) => void
  setVolume: (volume: number) => void
}

export const useAudioStore = create<AudioState>((set) => ({
  muted: false,
  volume: 1,
  setMuted: (muted) => set({ muted }),
  setVolume: (volume) => set({ volume: Math.max(0, Math.min(1, volume)) }),
}))
