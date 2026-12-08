import { createFileRoute } from '@tanstack/react-router'
import { WorkspaceShell } from '../components/shared/WorkspaceShell'
import { SettingsView } from '../features/settings/SettingsView'

export const Route = createFileRoute('/settings')({
  component: SettingsRoute,
})

function SettingsRoute() {
  return (
    <WorkspaceShell>
      <SettingsView />
    </WorkspaceShell>
  )
}
