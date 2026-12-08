import { useQuery } from '@tanstack/react-query'
import { apiClient } from '../../api/client'
import { waitForAccessToken } from '../../lib/auth-token'

/**
 * The maintainer address for the "email it directly" fallback.
 *
 * Fetched rather than inlined: a `VITE_` value is baked into the public JS
 * bundle at build time, where address harvesters read it. Behind auth it is not
 * secret — a signed-in tester can read it off the network tab — but anonymous
 * scraping is the actual threat, and this closes it.
 *
 * Fetched when the modal *opens*, not when a submit fails. The mailto exists
 * precisely as an escape hatch for a failing `POST /api/feedback`, so resolving
 * the address at failure time would break it in the one case it is for. Opening
 * the modal is the last moment the API is reliably reachable, so the address is
 * already in hand by the time anything goes wrong.
 */
export function useFeedbackContact(enabled = true) {
  return useQuery({
    queryKey: ['feedback-contact'],
    queryFn: async () => {
      // Same fresh-reload race as useUsage: the token may not be captured yet.
      await waitForAccessToken()
      const first = await apiClient.GET('/api/feedback/contact')
      let { data, error } = first
      if (first.response?.status === 401) {
        await waitForAccessToken()
        ;({ data, error } = await apiClient.GET('/api/feedback/contact'))
      }
      if (error) throw error
      return data
    },
    enabled,
    // The address is deployment configuration, not session state: it cannot
    // change while the tab is open, so never refetch it once resolved.
    staleTime: Infinity,
    gcTime: Infinity,
    // A missing address only hides an optional fallback; the first-party POST
    // is unaffected. Failing quietly beats retrying against a struggling API.
    retry: false,
  })
}
