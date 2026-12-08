import { useQuery } from '@tanstack/react-query'
import { apiClient } from '../../../api/client'

/**
 * The bench settings, their options, and the named benches counsel can pick
 * at setup. If this fails the form hides the settings and the hearing runs
 * without them.
 */
export function useJudgeInstructionCatalog() {
  return useQuery({
    queryKey: ['judge-instructions'],
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/api/judge-instructions')
      if (error || !data) throw new Error('Could not load judge instructions')
      return data
    },
    staleTime: 5 * 60_000,
  })
}
