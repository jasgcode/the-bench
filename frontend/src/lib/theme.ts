import { useEffect } from 'react'
import { useUIStore, type Theme } from '../stores/uiStore'

export type ResolvedTheme = 'light' | 'dark'

export function resolveTheme(theme: Theme): ResolvedTheme {
  if (theme === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return theme
}

/** Mount once near the root. Applies the user's theme preference to
 *  <html data-theme="...">, and re-applies if the system preference
 *  changes while in 'system' mode. */
export function useApplyTheme() {
  const theme = useUIStore((s) => s.theme)

  useEffect(() => {
    const root = document.documentElement
    function apply() {
      root.dataset.theme = resolveTheme(theme)
    }
    apply()

    if (theme !== 'system') return

    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [theme])
}
