import { useQuery } from '@tanstack/react-query'
import { apiClient } from '../../../api/client'

/**
 * The optional voices the bench can speak in. The list is empty unless the
 * server has an ElevenLabs key and at least one voice configured, and the
 * setup form shows no choice then. A failed request reads the same way: the
 * hearing runs on the standard voice.
 */
export function useBenchVoices() {
  return useQuery({
    queryKey: ['bench-voices'],
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/api/bench-voices')
      if (error || !data) throw new Error('Could not load bench voices')
      return data.voices
    },
    staleTime: 5 * 60_000,
  })
}
