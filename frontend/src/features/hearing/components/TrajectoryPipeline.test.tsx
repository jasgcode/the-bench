import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { advancePipeline, initialPipeline } from '../pipeline'
import type { HearingPipeline } from '../types'
import { TrajectoryPipeline } from './TrajectoryPipeline'

function ready(): HearingPipeline {
  return advancePipeline(initialPipeline(), { type: 'done' })
}

describe('TrajectoryPipeline', () => {
  it('shows a collapsed summary strip once ready, reopenable on click', () => {
    render(<TrajectoryPipeline pipeline={ready()} agenda={[]} />)

    expect(screen.getByText(/Trajectory generated/i)).toBeInTheDocument()
    expect(screen.queryByText('Search')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /expand/i }))

    expect(screen.getByText('Search')).toBeInTheDocument()
  })
})
