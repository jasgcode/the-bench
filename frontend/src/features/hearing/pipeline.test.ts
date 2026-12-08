import { describe, expect, it } from 'vitest'
import { advancePipeline, initialPipeline } from './pipeline'
import type { HearingPipeline, PipelineStageId, PipelineStageStatus } from './types'

function status(pipeline: HearingPipeline, id: PipelineStageId): PipelineStageStatus {
  return pipeline.stages.find((s) => s.id === id)!.status
}

function reduce(events: Parameters<typeof advancePipeline>[1][]): HearingPipeline {
  return events.reduce(advancePipeline, initialPipeline())
}

describe('advancePipeline', () => {
  it('marks services done', () => {
    const p = advancePipeline(initialPipeline(), { type: 'services', detail: '4/4' })
    expect(status(p, 'services')).toBe('done')
    expect(p.stages.find((s) => s.id === 'services')!.detail).toBe('4/4')
  })

  it('marks services active immediately when status is active', () => {
    const p = advancePipeline(initialPipeline(), { type: 'services', status: 'active' })
    expect(status(p, 'services')).toBe('active')
  })

  it('activating a later stage marks all prior stages done', () => {
    const p = reduce([{ type: 'issues' }])
    expect(status(p, 'services')).toBe('done')
    expect(status(p, 'parse')).toBe('done')
    expect(status(p, 'issues')).toBe('active')
    expect(status(p, 'agendas')).toBe('pending')
  })

  it('counts agenda lenses against a total', () => {
    const p = reduce([{ type: 'agendas', total: 5 }, { type: 'agenda' }, { type: 'agenda' }])
    expect(status(p, 'agendas')).toBe('active')
    expect(p.stages.find((s) => s.id === 'agendas')!.detail).toBe('lens 2/5')
  })

  it('accumulates MCTS nodes and activates the mcts stage', () => {
    const p = reduce([
      { type: 'mcts' },
      { type: 'node', node: { id: 0, parent: -1, depth: 0, title: 'Case' } },
      { type: 'node', node: { id: 1, parent: 0, depth: 1, title: 'Jurisdiction' } },
    ])
    expect(status(p, 'mcts')).toBe('active')
    expect(p.mctsNodes).toHaveLength(2)
    expect(p.mctsNodes[1]).toEqual({ id: 1, parent: 0, depth: 1, title: 'Jurisdiction' })
  })

  it('done completes every stage and collapses', () => {
    const p = reduce([{ type: 'parse', status: 'active' }, { type: 'done' }])
    expect(p.stages.every((s) => s.status === 'done')).toBe(true)
    expect(p.collapsed).toBe(true)
  })

  it('error marks the active stage as error', () => {
    const p = reduce([{ type: 'issues' }, { type: 'error', message: 'boom' }])
    expect(status(p, 'issues')).toBe('error')
    expect(p.stages.find((s) => s.id === 'issues')!.detail).toBe('boom')
  })
})
