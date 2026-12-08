import { createFileRoute } from '@tanstack/react-router'
import { WorkspaceShell } from '../components/shared/WorkspaceShell'
import { HearingView } from '../features/hearing/HearingView'
import { JudgeSearchView } from '../features/judge-search/JudgeSearchView'
import { ResearchView } from '../features/research/ResearchView'
import { useUIStore } from '../stores/uiStore'

export const Route = createFileRoute('/hearing/$id')({
  component: HearingRoute,
})

function HearingRoute() {
  const { id } = Route.useParams()
  const mode = useUIStore((s) => s.workspaceMode)

  return (
    <WorkspaceShell>
      {mode === 'research' ? (
        <ResearchView key={id} id={id} />
      ) : mode === 'judge-search' ? (
        <JudgeSearchView key={id} id={id} />
      ) : (
        <HearingView key={id} id={id} />
      )}
    </WorkspaceShell>
  )
}
