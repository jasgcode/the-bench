import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { PreSessionAnalysisPanel } from './PreSessionAnalysisPanel'

const PLAINTIFF = {
  summary: 'The petitioner says Doe is not one of "the people".',
  parties: ['Daniel Welles (Petitioner)'],
  claims: [],
  citedCases: [],
  argumentBullets: [],
  strengths: ['Historical tradition of disarming lawbreakers'],
  weaknesses: [],
}

const DEFENSE = {
  summary: 'The respondent relies on Verdugo-Urquidez.',
  parties: ['John Doe (Respondent)'],
  claims: [],
  citedCases: [],
  argumentBullets: [],
  strengths: [],
  weaknesses: ['Bruen strains the analogical fit'],
}

describe('PreSessionAnalysisPanel', () => {
  it('shows one side at a time and switches between them', () => {
    render(
      <PreSessionAnalysisPanel
        plaintiff={PLAINTIFF}
        defense={DEFENSE}
        canStart
        onStartWithoutAnalysis={vi.fn()}
      />,
    )

    // Both summaries side by side made each one a half-width column; only the
    // selected side renders now.
    expect(screen.getByText(/not one of "the people"/)).toBeInTheDocument()
    expect(screen.queryByText(/Verdugo-Urquidez/)).toBeNull()

    fireEvent.click(screen.getByRole('tab', { name: /Appellee/ }))

    expect(screen.getByText(/Verdugo-Urquidez/)).toBeInTheDocument()
    expect(screen.queryByText(/not one of "the people"/)).toBeNull()
  })
})
