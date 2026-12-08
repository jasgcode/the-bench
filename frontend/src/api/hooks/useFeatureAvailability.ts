import { useQuery } from '@tanstack/react-query'
import { apiClient } from '../client'

export function useFeatureAvailability() {
  return useQuery({
    queryKey: ['features'],
    queryFn: async () => {
      const { data, error } = await apiClient.GET('/api/features')
      if (error) throw error
      return data
    },
  })
}
