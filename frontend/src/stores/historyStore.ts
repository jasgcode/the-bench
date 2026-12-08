import { create } from 'zustand'
import type { WorkspaceMode } from './uiStore'
import { apiClient } from '../api/client'
import type { components } from '../api/types'

export type HistoryBucket = 'today' | 'yesterday' | 'previous-7-days' | 'previous-30-days' | 'older'

type SessionRecord = components['schemas']['SessionRecord']

export interface HistoryEntry {
  id: string
  title: string
  bucket: HistoryBucket
  pinned: boolean
  /** `false` puts the entry in its initialization state; `true` (or undefined
   *  for legacy seed entries) means the session has been opened. */
  started?: boolean
  /** Submitted topic/search text for research, judge-search, and Socratic
   *  entries. Hearing entries don't have a query. */
  query?: string
}

interface HistoryState {
  byMode: Record<WorkspaceMode, HistoryEntry[]>
  hydrationStatus: 'idle' | 'loading' | 'ready' | 'error'
  /** Load the signed-in user's sessions from the backend. Fired once after auth. */
  hydrate: () => Promise<void>
  clear: () => void
  togglePin: (mode: WorkspaceMode, id: string) => void
  rename: (mode: WorkspaceMode, id: string, title: string) => void
  remove: (mode: WorkspaceMode, id: string) => void
  /** Insert a new entry at the top of the mode's list. */
  prepend: (mode: WorkspaceMode, entry: HistoryEntry) => void
  /** Create and persist a fresh initialization-state entry, returning its id. */
  createDraft: (mode: WorkspaceMode, id?: string) => string
  /** Idempotently create a route-addressed initialization-state entry. */
  ensureDraft: (mode: WorkspaceMode, id: string) => string
  /** Create and persist an entry that opens straight into its session, skipping
   *  setup. A retried hearing is one: its setup is copied, not entered again. */
  createStarted: (mode: WorkspaceMode, title: string) => string
  /** Flip an entry from the initialization state to active. When `query` is
   *  passed (research, judge-search), the title is rewritten to reflect what
   *  the user actually searched. */
  markStarted: (mode: WorkspaceMode, id: string, query?: string) => void
}

function deriveTitleFromQuery(query: string): string {
  const trimmed = query.trim()
  if (trimmed.length <= 60) return trimmed
  return `${trimmed.slice(0, 57)}…`
}

const DRAFT_TITLES: Record<WorkspaceMode, string> = {
  hearing: 'Untitled hearing',
  research: 'Untitled research',
  'judge-search': 'Untitled search',
  socratic: 'Untitled Socratic session',
}

function draftTitle(mode: WorkspaceMode): string {
  return DRAFT_TITLES[mode]
}

function generateSessionId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

const DAY_MS = 86_400_000

function deriveBucket(createdAt: string): HistoryBucket {
  const created = new Date(createdAt)
  if (Number.isNaN(created.getTime())) return 'today'
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.floor((startOf(new Date()) - startOf(created)) / DAY_MS)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days <= 7) return 'previous-7-days'
  if (days <= 30) return 'previous-30-days'
  return 'older'
}

function recordToEntry(rec: SessionRecord): HistoryEntry {
  return {
    id: rec.id,
    title: rec.title,
    bucket: deriveBucket(rec.createdAt),
    pinned: rec.pinned,
    started: rec.started,
    query: rec.query ?? undefined,
  }
}

const EMPTY_HISTORY: Record<WorkspaceMode, HistoryEntry[]> = {
  hearing: [],
  research: [],
  'judge-search': [],
  socratic: [],
}

const pendingWrites = new Map<string, Promise<void>>()
let writeGeneration = 0

function enqueueWrite(id: string, write: () => Promise<void>): void {
  const generation = writeGeneration
  const next = (pendingWrites.get(id) ?? Promise.resolve())
    .catch(() => undefined)
    .then(() => {
      if (generation !== writeGeneration) return undefined
      return write()
    })
    .catch((error: unknown) => console.warn('[history] persistence failed', error))
    .finally(() => {
      if (pendingWrites.get(id) === next) pendingWrites.delete(id)
    })
  pendingWrites.set(id, next)
}

// Persistence is best-effort: the UI updates optimistically while writes are
// serialized per session id so create/patch/delete cannot race each other.
function persistCreate(mode: WorkspaceMode, entry: HistoryEntry): void {
  enqueueWrite(entry.id, async () => {
    const { error } = await apiClient.POST('/api/sessions', {
      body: { id: entry.id, mode, title: entry.title, query: entry.query ?? null },
    })
    if (error) throw error
  })
}

function persistPatch(id: string, patch: components['schemas']['SessionUpdate']): void {
  enqueueWrite(id, async () => {
    const { error } = await apiClient.PATCH('/api/sessions/{session_id}', {
      params: { path: { session_id: id } },
      body: patch,
    })
    if (error) throw error
  })
}

/**
 * Resolves once every queued write for this session has been sent. Content
 * snapshots are PATCHed outside this queue, so one for a session created a
 * moment ago has to wait here or it races the POST and gets a 404.
 */
export function sessionWritesSettled(id: string): Promise<void> {
  return pendingWrites.get(id) ?? Promise.resolve()
}

function persistDelete(id: string): void {
  enqueueWrite(id, async () => {
    const { error } = await apiClient.DELETE('/api/sessions/{session_id}', {
      params: { path: { session_id: id } },
    })
    if (error) throw error
  })
}

function mergeHydratedEntries(
  server: Record<WorkspaceMode, HistoryEntry[]>,
  local: Record<WorkspaceMode, HistoryEntry[]>,
): Record<WorkspaceMode, HistoryEntry[]> {
  return {
    hearing: mergeMode(server.hearing, local.hearing),
    research: mergeMode(server.research, local.research),
    'judge-search': mergeMode(server['judge-search'], local['judge-search']),
    socratic: mergeMode(server.socratic, local.socratic),
  }
}

function mergeMode(server: HistoryEntry[], local: HistoryEntry[]): HistoryEntry[] {
  const seen = new Set(server.map((entry) => entry.id))
  return [...local.filter((entry) => !seen.has(entry.id)), ...server]
}

export const useHistoryStore = create<HistoryState>((set, get) => ({
  byMode: EMPTY_HISTORY,
  hydrationStatus: 'idle',
  hydrate: async () => {
    set({ hydrationStatus: 'loading' })
    try {
      const { data, error } = await apiClient.GET('/api/sessions')
      if (error || !data) {
        set({ hydrationStatus: 'error' })
        return
      }
      const byMode: Record<WorkspaceMode, HistoryEntry[]> = {
        hearing: [],
        research: [],
        'judge-search': [],
        socratic: [],
      }
      for (const rec of data) {
        const mode = rec.mode as WorkspaceMode
        if (byMode[mode]) byMode[mode].push(recordToEntry(rec))
      }
      set((state) => ({
        byMode: mergeHydratedEntries(byMode, state.byMode),
        hydrationStatus: 'ready',
      }))
    } catch {
      set({ hydrationStatus: 'error' })
    }
  },
  clear: () => {
    writeGeneration += 1
    pendingWrites.clear()
    set({ byMode: EMPTY_HISTORY, hydrationStatus: 'idle' })
  },
  togglePin: (mode, id) => {
    const current = get().byMode[mode].find((e) => e.id === id)
    const nextPinned = !(current?.pinned ?? false)
    set((s) => ({
      byMode: {
        ...s.byMode,
        [mode]: s.byMode[mode].map((e) => (e.id === id ? { ...e, pinned: nextPinned } : e)),
      },
    }))
    persistPatch(id, { pinned: nextPinned })
  },
  rename: (mode, id, title) => {
    set((s) => ({
      byMode: {
        ...s.byMode,
        [mode]: s.byMode[mode].map((e) => (e.id === id ? { ...e, title } : e)),
      },
    }))
    persistPatch(id, { title })
  },
  remove: (mode, id) => {
    set((s) => ({
      byMode: {
        ...s.byMode,
        [mode]: s.byMode[mode].filter((e) => e.id !== id),
      },
    }))
    persistDelete(id)
  },
  prepend: (mode, entry) => {
    set((s) => ({
      byMode: {
        ...s.byMode,
        [mode]: [entry, ...s.byMode[mode]],
      },
    }))
    persistCreate(mode, entry)
  },
  createDraft: (mode, requestedId) => {
    let id = requestedId ?? generateSessionId()
    const allIds = new Set(
      Object.values(get().byMode).flatMap((entries) => entries.map((e) => e.id)),
    )
    if (requestedId && allIds.has(requestedId)) return requestedId
    while (allIds.has(id)) id = generateSessionId()
    get().prepend(mode, {
      id,
      title: draftTitle(mode),
      bucket: 'today',
      pinned: false,
      started: false,
    })
    return id
  },
  ensureDraft: (mode, id) => {
    if (get().hydrationStatus !== 'ready') return id
    const exists = Object.values(get().byMode).some((entries) =>
      entries.some((entry) => entry.id === id),
    )
    if (exists) return id
    get().prepend(mode, {
      id,
      title: draftTitle(mode),
      bucket: 'today',
      pinned: false,
      started: false,
    })
    return id
  },
  createStarted: (mode, title) => {
    const allIds = new Set(
      Object.values(get().byMode).flatMap((entries) => entries.map((e) => e.id)),
    )
    let id = generateSessionId()
    while (allIds.has(id)) id = generateSessionId()
    // The create route has no `started` field, so the flag follows as a patch
    // on the same per-session queue.
    get().prepend(mode, { id, title, bucket: 'today', pinned: false, started: true })
    persistPatch(id, { started: true })
    return id
  },
  markStarted: (mode, id, query) => {
    set((s) => ({
      byMode: {
        ...s.byMode,
        [mode]: s.byMode[mode].map((e) => {
          if (e.id !== id) return e
          if (query === undefined) return { ...e, started: true }
          return {
            ...e,
            started: true,
            query,
            title: deriveTitleFromQuery(query),
          }
        }),
      },
    }))
    persistPatch(
      id,
      query === undefined
        ? { started: true }
        : { started: true, query, title: deriveTitleFromQuery(query) },
    )
  },
}))
