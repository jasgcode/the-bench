import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type WorkspaceMode = 'hearing' | 'research' | 'judge-search' | 'socratic'
export type Theme = 'system' | 'light' | 'dark'

interface UIState {
  sidebarOpen: boolean
  toggleSidebar: () => void
  setSidebarOpen: (open: boolean) => void

  workspaceMode: WorkspaceMode
  setWorkspaceMode: (mode: WorkspaceMode) => void

  theme: Theme
  setTheme: (theme: Theme) => void

  /** Show the judge's spoken questions as captions over the hearing stage. */
  captionsEnabled: boolean
  setCaptionsEnabled: (enabled: boolean) => void
}

export const useUIStore = create<UIState>()(
  persist(
    (set) => ({
      sidebarOpen: true,
      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
      setSidebarOpen: (open) => set({ sidebarOpen: open }),

      workspaceMode: 'hearing',
      setWorkspaceMode: (mode) => set({ workspaceMode: mode }),

      theme: 'system',
      setTheme: (theme) => set({ theme }),

      captionsEnabled: false,
      setCaptionsEnabled: (enabled) => set({ captionsEnabled: enabled }),
    }),
    {
      name: 'bench-ui',
      // Persist the theme and captions, which are preferences; sidebar state
      // and workspace mode are session-scoped.
      partialize: (s) => ({ theme: s.theme, captionsEnabled: s.captionsEnabled }),
    },
  ),
)
