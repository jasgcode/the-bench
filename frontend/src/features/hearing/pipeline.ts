// Pure reducer for the trajectory-generation pipeline. Kept free of React/network
// so it can be unit-tested by feeding a scripted event sequence. `useHearingSession`
// translates both its imperative setup steps and the backend SSE events into these
// events and folds them with `advancePipeline`.

import type { HearingPipeline, MctsNode, PipelineStage, PipelineStageId } from './types'

const STAGE_ORDER: PipelineStageId[] = ['services', 'parse', 'issues', 'agendas', 'mcts', 'ready']

const STAGE_LABELS: Record<PipelineStageId, string> = {
  services: 'Services checked',
  parse: 'Briefs parsed',
  issues: 'Issues extracted',
  agendas: 'Agendas drafted',
  mcts: 'Search',
  ready: 'Timeline ready',
}

export type PipelineEvent =
  | { type: 'services'; status?: 'active' | 'done'; detail?: string }
  | { type: 'parse'; status: 'active' | 'done'; detail?: string; meta?: Record<string, number> }
  | { type: 'issues'; detail?: string }
  | { type: 'agendas'; total?: number }
  | { type: 'agenda' }
  | { type: 'mcts'; detail?: string }
  | { type: 'node'; node: MctsNode }
  | { type: 'done' }
  | { type: 'error'; message: string }

export function initialPipeline(): HearingPipeline {
  return {
    stages: STAGE_ORDER.map((id) => ({ id, label: STAGE_LABELS[id], status: 'pending' })),
    mctsNodes: [],
    collapsed: false,
  }
}

/** Pipeline state for a restored (review-only) hearing: generation already ran. */
export function restoredPipeline(): HearingPipeline {
  return {
    stages: STAGE_ORDER.map((id) => ({ id, label: STAGE_LABELS[id], status: 'done' })),
    mctsNodes: [],
    collapsed: true,
  }
}

export function advancePipeline(prev: HearingPipeline, event: PipelineEvent): HearingPipeline {
  switch (event.type) {
    case 'services':
      return advanceTo(prev, 'services', event.status ?? 'done', event.detail)
    case 'parse':
      return advanceTo(prev, 'parse', event.status, event.detail, event.meta)
    case 'issues':
      return advanceTo(prev, 'issues', 'active', event.detail)
    case 'agendas':
      return advanceTo(
        prev,
        'agendas',
        'active',
        event.total ? `lens 0/${event.total}` : undefined,
        { lensTotal: event.total ?? 0, lensDone: 0 },
      )
    case 'agenda': {
      const agendas = prev.stages.find((s) => s.id === 'agendas')
      const total = agendas?.meta?.lensTotal ?? 0
      const done = (agendas?.meta?.lensDone ?? 0) + 1
      const detail = total ? `lens ${done}/${total}` : `lens ${done}`
      return advanceTo(prev, 'agendas', 'active', detail, { lensTotal: total, lensDone: done })
    }
    case 'mcts':
      return advanceTo(prev, 'mcts', 'active', event.detail)
    case 'node': {
      const activated = advanceTo(prev, 'mcts', 'active')
      return { ...activated, mctsNodes: [...activated.mctsNodes, event.node] }
    }
    case 'done':
      return {
        ...prev,
        collapsed: true,
        stages: prev.stages.map((s) => ({ ...s, status: 'done' })),
      }
    case 'error':
      return {
        ...prev,
        stages: prev.stages.map((s) =>
          s.status === 'active' ? { ...s, status: 'error', detail: event.message } : s,
        ),
      }
  }
}

// Move the pipeline to `id`: everything before it is implicitly done (a later
// stage means earlier ones finished), the target takes `status`/detail/meta, and
// later stages are left untouched.
function advanceTo(
  prev: HearingPipeline,
  id: PipelineStageId,
  status: PipelineStage['status'],
  detail?: string,
  meta?: Record<string, number>,
): HearingPipeline {
  const idx = STAGE_ORDER.indexOf(id)
  const stages = prev.stages.map((stage): PipelineStage => {
    const stageIdx = STAGE_ORDER.indexOf(stage.id)
    if (stageIdx < idx) {
      return stage.status === 'done' ? stage : { ...stage, status: 'done' }
    }
    if (stageIdx === idx) {
      return {
        ...stage,
        status,
        detail: detail ?? stage.detail,
        meta: meta ?? stage.meta,
      }
    }
    return stage
  })
  return { ...prev, stages }
}
