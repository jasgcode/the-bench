import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CourtGuide } from '../../../api/hooks/useCourtGuides'
import { CourtPicker } from './CourtPicker'

const court = (
  id: string,
  name: string,
  salutation: string,
  origin: CourtGuide['origin'] = 'default',
): CourtGuide => ({
  id,
  origin,
  draft: true,
  reviewed_by: '',
  updated_at: '',
  name,
  introduce: 'required',
  salutation,
  introduction: `Introductions in ${name}`,
  rebuttal: `Rebuttal in ${name}`,
  bench_title: `Titles in ${name}`,
  presiding: `Presiding in ${name}`,
  avoid: ['first names'],
  clock: `Clock in ${name}`,
  rebuttal_conduct: '',
  sources: [],
})

const mocks = vi.hoisted(() => ({
  courts: [] as CourtGuide[],
  save: vi.fn(),
  add: vi.fn(),
  reset: vi.fn(),
}))

vi.mock('../../../api/hooks/useCourtGuides', () => ({
  useCourtGuides: () => ({
    isError: false,
    data: {
      default: 'federal_court_of_appeals',
      courts: mocks.courts,
      max_custom_courts: 20,
      customizations_available: true,
    },
  }),
  useSaveCourtGuide: () => ({ mutateAsync: mocks.save, isPending: false }),
  useAddCourtGuide: () => ({ mutateAsync: mocks.add, isPending: false }),
  useResetCourtGuide: () => ({ mutateAsync: mocks.reset, isPending: false }),
}))

beforeEach(() => {
  mocks.courts = [
    court(
      'us_supreme_court',
      'Supreme Court of the United States',
      'Mr. Chief Justice, and may it please the Court.',
    ),
    court('federal_court_of_appeals', 'U.S. Court of Appeals', 'May it please the Court.'),
  ]
  mocks.save.mockReset()
  mocks.add.mockReset()
  mocks.reset.mockReset()
})

describe('CourtPicker', () => {
  it('starts on the default court and shows its protocol as a draft', () => {
    render(<CourtPicker value={undefined} onChange={vi.fn()} />)

    expect(screen.getByRole('combobox', { name: 'Court' })).toHaveValue('federal_court_of_appeals')
    expect(screen.getByText('May it please the Court.')).toBeInTheDocument()
    expect(screen.getByText('Draft guide')).toBeInTheDocument()
  })

  it('reports the court counsel picks', async () => {
    const onChange = vi.fn()
    render(<CourtPicker value={undefined} onChange={onChange} />)

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Court' }),
      'us_supreme_court',
    )

    expect(onChange).toHaveBeenCalledWith('us_supreme_court')
  })

  it('marks a court counsel customized as their version', () => {
    mocks.courts[1] = court(
      'federal_court_of_appeals',
      'Ninth Circuit',
      'Good morning.',
      'customized',
    )
    render(<CourtPicker value="federal_court_of_appeals" onChange={vi.fn()} />)

    expect(screen.getByText('Your version')).toBeInTheDocument()
    expect(screen.queryByText('Draft guide')).not.toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Ninth Circuit (your version)' })).toBeInTheDocument()
  })

  it('edits the selected court, prefilled, and saves counsel’s version', async () => {
    mocks.save.mockResolvedValue({ id: 'us_supreme_court' })
    const onChange = vi.fn()
    render(<CourtPicker value="us_supreme_court" onChange={onChange} />)

    await userEvent.click(screen.getByRole('button', { name: 'Edit court rules' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit court rules' })
    expect(within(dialog).getByText(/AI-written draft that no lawyer has reviewed/)).toBeVisible()
    const salutation = within(dialog).getByLabelText('Opening salutation, word for word')
    expect(salutation).toHaveValue('Mr. Chief Justice, and may it please the Court.')
    // A shipped court the user has not changed has nothing to reset.
    expect(within(dialog).queryByRole('button', { name: 'Reset to default' })).toBeNull()

    await userEvent.clear(salutation)
    await userEvent.type(salutation, 'Madam Chief Justice, and may it please the Court.')
    await userEvent.selectOptions(
      within(dialog).getByLabelText(/Introducing yourself/),
      'Counsel must give their name and party',
    )
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save my version' }))

    expect(mocks.save).toHaveBeenCalledWith({
      courtId: 'us_supreme_court',
      fields: expect.objectContaining({
        salutation: 'Madam Chief Justice, and may it please the Court.',
        introduce: 'required',
        avoid: ['first names'],
        sources: [],
      }),
    })
    expect(onChange).toHaveBeenCalledWith('us_supreme_court')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('refuses an empty required field before calling the server', async () => {
    render(<CourtPicker value="us_supreme_court" onChange={vi.fn()} />)

    await userEvent.click(screen.getByRole('button', { name: 'Edit court rules' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.clear(within(dialog).getByLabelText('Opening salutation, word for word'))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save my version' }))

    expect(await within(dialog).findByText('Required')).toBeInTheDocument()
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it('resets a customized court to the default', async () => {
    mocks.courts[0] = court('us_supreme_court', 'My SCOTUS', 'Hi.', 'customized')
    mocks.reset.mockResolvedValue(undefined)
    const onChange = vi.fn()
    render(<CourtPicker value="us_supreme_court" onChange={onChange} />)

    await userEvent.click(screen.getByRole('button', { name: 'Edit court rules' }))
    await userEvent.click(screen.getByRole('button', { name: 'Reset to default' }))

    expect(mocks.reset).toHaveBeenCalledWith('us_supreme_court')
    expect(onChange).toHaveBeenCalledWith('us_supreme_court')
  })

  it('adds a court of counsel’s own and selects it', async () => {
    mocks.add.mockResolvedValue({ id: 'custom_0123456789ab' })
    const onChange = vi.fn()
    render(<CourtPicker value={undefined} onChange={onChange} />)

    await userEvent.click(screen.getByRole('button', { name: 'Add a court' }))
    const dialog = screen.getByRole('dialog', { name: 'Add a court' })
    await userEvent.type(within(dialog).getByLabelText('Court name'), 'Supreme Court of Texas')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add court' }))

    expect(mocks.add).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Supreme Court of Texas',
        salutation: 'May it please the Court.',
      }),
    )
    expect(onChange).toHaveBeenCalledWith('custom_0123456789ab')
  })

  it('shows the server’s refusal and keeps the editor open', async () => {
    mocks.save.mockRejectedValue(new Error('Your court rules could not be saved right now.'))
    render(<CourtPicker value="us_supreme_court" onChange={vi.fn()} />)

    await userEvent.click(screen.getByRole('button', { name: 'Edit court rules' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save my version' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved right now')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})
