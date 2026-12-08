import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { cleanBody } from '../utils'
import { ModelOutput } from './ModelOutput'

describe('cleanBody', () => {
  it('unwraps a fenced ```json block around the whole answer', () => {
    expect(cleanBody('```json\n{"a": 1}\n```')).toBe('{"a": 1}')
  })

  it('strips a leftover <think> block', () => {
    expect(cleanBody('<think>secret</think>The answer.')).toBe('The answer.')
  })

  it('leaves plain prose untouched', () => {
    expect(cleanBody('Just prose.')).toBe('Just prose.')
  })
})

describe('ModelOutput', () => {
  it('shows a reasoning disclosure only when reasoning is present', () => {
    render(<ModelOutput body="The answer." reasoning="Because reasons." model="demo-engine" />)
    expect(screen.getByText(/Model reasoning/i)).toBeInTheDocument()
  })

  it('omits the disclosure when reasoning is empty', () => {
    render(<ModelOutput body="The answer." reasoning="" />)
    expect(screen.queryByText(/Model reasoning/i)).toBeNull()
  })
})
