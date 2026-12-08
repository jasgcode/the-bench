import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { JudgeFacePicker } from './JudgeFacePicker'

describe('JudgeFacePicker', () => {
  it('reports the face counsel picks', () => {
    const onChange = vi.fn()
    render(<JudgeFacePicker value="judge-1" onChange={onChange} />)

    fireEvent.click(screen.getByRole('radio', { name: /^Justice Kowalski:/ }))
    expect(onChange).toHaveBeenCalledWith('judge-5')
  })
})
