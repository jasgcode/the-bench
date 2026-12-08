import { createFileRoute } from '@tanstack/react-router'
import { useEffect } from 'react'
import { WorkspaceShell } from '../components/shared/WorkspaceShell'
import { SocraticView } from '../features/socratic/SocraticView'
import { useUIStore } from '../stores/uiStore'

export const Route = createFileRoute('/socratic/$id')({
  component: SocraticRoute,
})

function SocraticRoute() {
  const { id } = Route.useParams()
  const setWorkspaceMode = useUIStore((state) => state.setWorkspaceMode)

  useEffect(() => {
    setWorkspaceMode('socratic')
  }, [setWorkspaceMode])

  return (
    <WorkspaceShell>
      <SocraticView key={id} id={id} />
    </WorkspaceShell>
  )
}
