import { useMutation } from '@tanstack/react-query'
import { apiClient } from '../../api/client'
import type { components } from '../../api/types'
import { waitForAccessToken } from '../../lib/auth-token'

export type FeedbackCategory = components['schemas']['FeedbackRequest']['category']

export interface FeedbackInput {
  category: FeedbackCategory
  message: string
  context?: components['schemas']['FeedbackContextRequest']
}

export function useFeedbackSubmit() {
  return useMutation({
    mutationFn: async (input: FeedbackInput) => {
      // Same fresh-reload race as useUsage: the token may not be captured yet
      // when the sidebar first mounts, so wait for it before the POST.
      await waitForAccessToken()
      const { data, error, response } = await apiClient.POST('/api/feedback', {
        body: input,
      })
      if (error || !data) {
        throw new Error(`Feedback could not be stored (${response?.status ?? 'network error'})`)
      }
      return data
    },
  })
}
