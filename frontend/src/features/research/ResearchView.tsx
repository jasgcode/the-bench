import { useFeatureAvailability } from '../../api/hooks/useFeatureAvailability'
import { UnderConstruction } from '../../components/shared/UnderConstruction'
import { useHistoryStore } from '../../stores/historyStore'
import { ResearchActiveView } from './components/ResearchActiveView'
import { ResearchInitView } from './components/ResearchInitView'

interface ResearchViewProps {
  id: string
}

export function ResearchView({ id }: ResearchViewProps) {
  const entry = useHistoryStore((s) => s.byMode.research.find((e) => e.id === id))
  const features = useFeatureAvailability()
  const researchStatus = features.data?.research.status ?? 'under_construction'

  if (researchStatus !== 'available') {
    return <UnderConstruction title="Research is under construction" label="Research" />
  }

  if (entry && entry.started === false) {
    return <ResearchInitView id={id} />
  }

  return <ResearchActiveView id={id} />
}
