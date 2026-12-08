import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '../client'
import type { components } from '../types'

export type CourtGuide = components['schemas']['CourtGuideEntry']
export type CourtGuideFields = components['schemas']['CourtGuideFields']

const QUERY_KEY = ['court-guides'] as const

function errorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'detail' in error) {
    const { detail } = error
    if (typeof detail === 'string') return detail
  }
  return fallback
}

/**
 * Courts a hearing can be argued in: the shipped draft guide from
 * backend/config/court_guides.toml, with the signed-in user's own versions
 * and courts applied. Nobody else's edits appear here.
 */
export function useCourtGuides() {
  return useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/api/court-guides')
      if (error) throw error
      return data
    },
    // Changes only when this user edits it, and edits invalidate.
    staleTime: Infinity,
  })
}

/** Save the user's version of a court (a shipped court or one of theirs). */
export function useSaveCourtGuide() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ courtId, fields }: { courtId: string; fields: CourtGuideFields }) => {
      const { data, error } = await apiClient.PUT('/api/court-guides/{court_id}', {
        params: { path: { court_id: courtId } },
        body: fields,
      })
      if (error || !data) throw new Error(errorMessage(error, 'Your court rules were not saved.'))
      return data
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: QUERY_KEY }),
  })
}

/** Add a court of the user's own. */
export function useAddCourtGuide() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (fields: CourtGuideFields) => {
      const { data, error } = await apiClient.POST('/api/court-guides', { body: fields })
      if (error || !data) throw new Error(errorMessage(error, 'The court was not added.'))
      return data
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: QUERY_KEY }),
  })
}

/** Reset a shipped court to the default, or delete one of the user's own courts. */
export function useResetCourtGuide() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (courtId: string) => {
      const { error } = await apiClient.DELETE('/api/court-guides/{court_id}', {
        params: { path: { court_id: courtId } },
      })
      if (error) throw new Error(errorMessage(error, 'The court rules were not reset.'))
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: QUERY_KEY }),
  })
}
