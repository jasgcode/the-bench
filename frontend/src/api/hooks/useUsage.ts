import { useQuery } from '@tanstack/react-query'
import { apiClient } from '../client'
import { waitForAccessToken } from '../../lib/auth-token'

export function useUsage(enabled = true) {
  return useQuery({
    queryKey: ['usage'],
    queryFn: async () => {
      // On a fresh reload this query can race AuthBootstrap: the sidebar mounts
      // before the WorkOS token is captured, and the first request goes out
      // unauthenticated. Wait for the token, and retry once on a 401 in case
      // the token expired mid-session and AuthKit is mid-refresh.
      await waitForAccessToken()
      const first = await apiClient.GET('/api/usage')
      let { data, error } = first
      if (first.response?.status === 401) {
        await waitForAccessToken()
        ;({ data, error } = await apiClient.GET('/api/usage'))
      }
      if (error) throw error
      return data
    },
    enabled,
  })
}
