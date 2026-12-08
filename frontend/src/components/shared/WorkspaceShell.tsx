import type { ReactNode } from 'react'
import { Sidebar } from './Sidebar'
import { RequireAuth } from './RequireAuth'

interface WorkspaceShellProps {
  children: ReactNode
}

export function WorkspaceShell({ children }: WorkspaceShellProps) {
  return (
    <RequireAuth>
      <div className="flex min-h-svh bg-bg text-text">
        <Sidebar />
        {/* Below md the sidebar is a fixed overlay, so the content column has
            to leave room for the 64px collapsed rail itself. */}
        <main className="min-w-0 flex-1 py-6 pr-4 pl-[80px] md:px-8">{children}</main>
      </div>
    </RequireAuth>
  )
}
