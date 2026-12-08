import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Markdown } from './Markdown'

describe('Markdown', () => {
  it('does not render raw script tags from untrusted content', () => {
    const { container } = render(
      <Markdown>{'before <script>window.__pwned = true</script> after'}</Markdown>,
    )

    expect(container.querySelector('script')).toBeNull()
  })
})
