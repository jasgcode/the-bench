import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { BriefsSection } from './BriefsSection'
import { GeneratedBriefCard } from './GeneratedBriefCard'
import { getAlphaHearingEntryPolicy } from '../hearingEntryPolicy'
import { generatedBriefFile, generatedBriefOf } from '../generatedBrief'
import type { HearingDocumentResult } from '../hooks/useHearingSession'

function renderBriefs(overrides: Partial<Parameters<typeof BriefsSection>[0]> = {}) {
  const props = {
    plaintiff: null,
    defense: null,
    onPlaintiff: vi.fn(),
    onDefense: vi.fn(),
    includeBriefAnalysis: true,
    onIncludeBriefAnalysisChange: vi.fn(),
    generateOpposingBrief: false,
    onGenerateOpposingBriefChange: vi.fn(),
    userRole: 'appellant' as const,
    onUserRoleChange: vi.fn(),
    ...overrides,
  }
  render(<BriefsSection {...props} />)
  return props
}

const DRAFT: HearingDocumentResult = {
  filename: 'ai-generated-appellee-brief.txt',
  pages: 4,
  model: 'large',
  extractedText: 'QUESTION PRESENTED\nWhether the search was reasonable.',
  suggestedTitle: '',
  modelOutput: '',
  structuredBrief: null,
  aiGenerated: true,
}

describe('one-brief setup', () => {
  it('offers the option to generate the other side', () => {
    const props = renderBriefs()

    const toggle = screen.getByRole('checkbox', { name: /only have my brief/i })
    fireEvent.click(toggle)

    expect(props.onGenerateOpposingBriefChange).toHaveBeenCalledWith(true)
    expect(screen.getByText("Appellant's brief")).toBeInTheDocument()
  })

  it("asks only for counsel's brief and marks the other as AI-generated", () => {
    renderBriefs({ generateOpposingBrief: true, userRole: 'appellee' })

    expect(screen.getByText('Your brief · Appellee')).toBeInTheDocument()
    expect(screen.getByText("Appellant's brief")).toBeInTheDocument()
    expect(screen.getByText('AI-generated')).toBeInTheDocument()
    // The two-slot upload (its "Appellee's brief" target) is gone.
    expect(screen.queryByText("Appellee's brief")).not.toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Appellee' })).toBeChecked()
  })

  it('lets counsel switch which side they argue from the briefs step', () => {
    const props = renderBriefs({ generateOpposingBrief: true })

    fireEvent.click(screen.getByRole('radio', { name: 'Appellee' }))

    expect(props.onUserRoleChange).toHaveBeenCalledWith('appellee')
  })

  it("requires only counsel's own brief when the other side is drafted", () => {
    const base = { acceptedAlphaPolicy: true, isPending: false, generateOpposingBrief: true }

    expect(
      getAlphaHearingEntryPolicy({
        ...base,
        hasPlaintiffBrief: true,
        hasDefenseBrief: false,
        userRole: 'appellant',
      }),
    ).toEqual({ kind: 'ready' })
    expect(
      getAlphaHearingEntryPolicy({
        ...base,
        hasPlaintiffBrief: true,
        hasDefenseBrief: false,
        userRole: 'appellee',
      }),
    ).toEqual({ kind: 'blocked', missing: ['your brief'] })
    expect(
      getAlphaHearingEntryPolicy({
        ...base,
        generateOpposingBrief: false,
        hasPlaintiffBrief: true,
        hasDefenseBrief: false,
      }),
    ).toEqual({ kind: 'blocked', missing: ["appellee's brief"] })
  })
})

describe('the generated brief', () => {
  it('is labelled AI-generated and readable in place', () => {
    render(<GeneratedBriefCard document={DRAFT} role="appellee" />)

    const card = screen.getByRole('region', { name: /ai-generated appellee brief/i })
    expect(within(card).getByText('AI-generated')).toBeInTheDocument()
    expect(within(card).queryByText(/Whether the search was reasonable/)).not.toBeInTheDocument()

    fireEvent.click(within(card).getByRole('button', { name: /read brief/i }))

    expect(within(card).getByText(/Whether the search was reasonable/)).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: /download/i })).toBeInTheDocument()
  })

  it('says so when a restored hearing kept no text', () => {
    render(<GeneratedBriefCard document={{ ...DRAFT, extractedText: '' }} role="appellee" />)

    expect(screen.getByText(/not kept with this saved hearing/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /download/i })).not.toBeInTheDocument()
  })

  it('downloads with the AI-generated label on the first line', () => {
    const file = generatedBriefFile(DRAFT, 'appellee')

    expect(file.filename).toBe('ai-generated-appellee-brief.txt')
    expect(file.contents.split('\n')[0]).toBe('AI-GENERATED APPELLEE BRIEF')
    expect(file.contents).toContain('Whether the search was reasonable.')
  })

  it('is found in whichever slot it was seated', () => {
    expect(generatedBriefOf({ plaintiff: null, defense: DRAFT })?.role).toBe('appellee')
    expect(generatedBriefOf({ plaintiff: DRAFT, defense: null })?.role).toBe('appellant')
    expect(generatedBriefOf({ plaintiff: { ...DRAFT, aiGenerated: false }, defense: null })).toBe(
      null,
    )
  })
})
