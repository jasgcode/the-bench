import { useQuery } from '@tanstack/react-query'
import { apiClient } from '../client'

/**
 * Backend auth config: the WorkOS client id (single source of truth) plus the
 * operator kill-switch state. While WorkOS is marked unavailable the sign-in
 * screens lead with the temporary shared password instead of a dead button.
 * Remove the workosAvailable branch with the rest of the temp auth.
 */
export function useAuthConfig() {
  return useQuery({
    queryKey: ['auth-config'],
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/api/auth/config')
      if (error) throw error
      // Tolerant until `bun run gen:api` picks up the new `workosAvailable`
      // field from the regenerated OpenAPI schema.
      return data as typeof data & { workosAvailable?: boolean }
    },
    staleTime: 60_000,
  })
}
