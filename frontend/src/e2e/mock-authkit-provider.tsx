/* eslint-disable react-refresh/only-export-components */
import { createContext, type ReactNode } from 'react'

export const E2E_USER = {
  id: 'e2e-user',
  email: 'e2e@bench.test',
  firstName: 'E2E',
  lastName: 'Counsel',
  createdAt: '2026-01-01T00:00:00.000Z',
}

export type AuthContextValue = {
  isLoading: boolean
  user: typeof E2E_USER | null
  signIn: () => Promise<void>
  signOut: () => Promise<void>
  getAccessToken: () => Promise<string>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function MockAuthKitProvider({ children }: { children: ReactNode }) {
  const value: AuthContextValue = {
    isLoading: false,
    user: E2E_USER,
    signIn: async () => {},
    signOut: async () => {},
    getAccessToken: async () => 'e2e-access-token',
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function AuthKitProvider({ children }: { clientId: string; children: ReactNode }) {
  return <MockAuthKitProvider>{children}</MockAuthKitProvider>
}
