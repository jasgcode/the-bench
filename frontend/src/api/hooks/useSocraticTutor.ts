import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { components } from '../types'
import { apiClient } from '../client'

type SocraticExchange = components['schemas']['SocraticExchangeRequest']
type SocraticFocus = components['schemas']['SocraticRespondRequest']['focus']

export interface SocraticTutorInput {
  topic: string
  focus: SocraticFocus
  acknowledgedPolicy: boolean
  exchanges: SocraticExchange[]
}

export function useSocraticTutor() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: SocraticTutorInput) => {
      const { data, error } = await apiClient.POST('/api/socratic/respond', {
        body: {
          topic: input.topic,
          focus: input.focus,
          acknowledged_policy: input.acknowledgedPolicy,
          exchanges: input.exchanges,
        },
      })
      if (error || !data) throw new Error('The Socratic tutor could not respond')
      return data
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['usage'] }),
  })
}
