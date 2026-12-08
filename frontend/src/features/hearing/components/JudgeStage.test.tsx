import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { JudgeStage } from './JudgeStage'

const cue = { tone: 'idle' as const, label: 'Ready', time: null }

function stage(props: Partial<Parameters<typeof JudgeStage>[0]> = {}) {
  return render(
    <JudgeStage
      avatar={<div />}
      cue={cue}
      caption=""
      captionsEnabled
      onToggleCaptions={() => {}}
      {...props}
    />,
  )
}

describe('JudgeStage', () => {
  it('keeps the nameplate while a caption is showing', () => {
    stage({ nameplate: 'Justice Okafor', caption: 'Counsel, what is your best case?' })
    expect(screen.getByTestId('judge-caption')).toBeInTheDocument()
    expect(screen.getByTestId('judge-nameplate')).toHaveTextContent('Justice Okafor')
  })

  it('shows no plate when the face has no name', () => {
    stage()
    expect(screen.queryByTestId('judge-nameplate')).not.toBeInTheDocument()
  })
})
