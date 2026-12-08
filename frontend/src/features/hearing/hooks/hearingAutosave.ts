export interface HearingAutosave {
  schedule: () => void
  cancel: () => void
}

export function createHearingAutosave(
  persist: () => Promise<void>,
  delayMs = 5_000,
): HearingAutosave {
  let timer: ReturnType<typeof setTimeout> | null = null

  return {
    schedule: () => {
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        void persist()
      }, delayMs)
    },
    cancel: () => {
      if (timer !== null) clearTimeout(timer)
      timer = null
    },
  }
}
