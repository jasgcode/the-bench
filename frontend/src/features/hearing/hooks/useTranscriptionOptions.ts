import { useQuery } from '@tanstack/react-query'
import { apiClient } from '../../../api/client'

/**
 * Whether counsel may choose ElevenLabs Scribe to transcribe their speech.
 * False unless the server holds an ElevenLabs key; a failed request reads the
 * same way, and the hearing uses the standard transcriber.
 */
export function useTranscriptionOptions() {
  return useQuery({
    queryKey: ['transcription-options'],
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/api/hearing/transcription-options')
      if (error || !data) throw new Error('Could not load transcription options')
      return data
    },
    staleTime: 5 * 60_000,
  })
}
