import { useContext } from 'react'
import { AuthContext, type AuthContextValue } from './mock-authkit-provider'

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('MockAuthKitProvider is missing')
  }
  return context
}
