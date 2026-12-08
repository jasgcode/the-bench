import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createRouter } from '@tanstack/react-router'
import { AuthKitProvider } from '@workos-inc/authkit-react'
import '@fontsource-variable/public-sans'
import './styles/globals.css'
import { routeTree } from './routeTree.gen'
import { UserStateBootstrap } from './components/shared/UserStateBootstrap'
import { AuthBootstrap } from './components/shared/AuthBootstrap'
import { AuthConfigGate } from './components/shared/AuthConfigGate'
import { recoverExpiredAuthSession } from './lib/auth-recovery'
import { installBenchTestApi } from './e2e/benchTestApi'

const e2eAuthBypass = import.meta.env.VITE_E2E_AUTH_BYPASS === 'true'
if (e2eAuthBypass) {
  installBenchTestApi()
}

const queryClient = new QueryClient()

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: 'intent',
  scrollRestoration: true,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthConfigGate>
        {(clientId) => (
          <AuthKitProvider clientId={clientId} onRefreshFailure={recoverExpiredAuthSession}>
            <AuthBootstrap />
            <UserStateBootstrap />
            <RouterProvider router={router} />
          </AuthKitProvider>
        )}
      </AuthConfigGate>
    </QueryClientProvider>
  </StrictMode>,
)
