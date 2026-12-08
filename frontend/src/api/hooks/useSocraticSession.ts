import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '../client'

export function useSocraticSession(id: string, enabled = true) {
  return useQuery({
    queryKey: ['session', id],
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/api/sessions/{session_id}', {
        params: { path: { session_id: id } },
      })
      if (error || !data) throw new Error('Could not load the Socratic session')
      return data
    },
    enabled,
  })
}

export function useSaveSocraticSession(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (content: Record<string, unknown>) => {
      const { data, error } = await apiClient.PATCH('/api/sessions/{session_id}', {
        params: { path: { session_id: id } },
        body: { content },
      })
      if (error || !data) throw new Error('Could not save the Socratic session')
      return data
    },
    onSuccess: (data) => queryClient.setQueryData(['session', id], data),
  })
}
