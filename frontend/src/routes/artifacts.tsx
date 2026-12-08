import { createFileRoute } from '@tanstack/react-router'
import { WorkspaceShell } from '../components/shared/WorkspaceShell'
import { ArtifactsView } from '../features/artifacts/ArtifactsView'

export const Route = createFileRoute('/artifacts')({
  component: ArtifactsRoute,
})

function ArtifactsRoute() {
  return (
    <WorkspaceShell>
      <ArtifactsView />
    </WorkspaceShell>
  )
}
