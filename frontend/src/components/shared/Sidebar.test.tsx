import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { ModeToggle } from './Sidebar'

describe('ModeToggle', () => {
  it('offers Socratic as a fourth selectable workspace', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(<ModeToggle open mode="hearing" onChange={onChange} />)

    expect(screen.getAllByRole('tab')).toHaveLength(4)
    await user.click(screen.getByRole('tab', { name: 'Socratic' }))
    expect(onChange).toHaveBeenCalledWith('socratic')
  })
})
