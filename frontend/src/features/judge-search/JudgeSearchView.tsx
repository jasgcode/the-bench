import { useFeatureAvailability } from '../../api/hooks/useFeatureAvailability'
import { UnderConstruction } from '../../components/shared/UnderConstruction'
import { useHistoryStore } from '../../stores/historyStore'
import { JudgeSearchActiveView } from './components/JudgeSearchActiveView'
import { JudgeSearchInitView } from './components/JudgeSearchInitView'

interface JudgeSearchViewProps {
  id: string
}

export function JudgeSearchView({ id }: JudgeSearchViewProps) {
  const entry = useHistoryStore((s) => s.byMode['judge-search'].find((e) => e.id === id))
  const features = useFeatureAvailability()
  const judgeSearchStatus = features.data?.judge_search.status ?? 'under_construction'

  if (judgeSearchStatus !== 'available') {
    return <UnderConstruction title="Judge search is under construction" label="Judge Search" />
  }

  if (entry && entry.started === false) {
    return <JudgeSearchInitView id={id} />
  }

  return <JudgeSearchActiveView id={id} />
}
