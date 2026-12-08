import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { FeedbackModal } from './FeedbackModal'

function renderModal(route: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <FeedbackModal open route={route} onClose={vi.fn()} />
    </QueryClientProvider>,
  )
}

const { postMock, getMock } = vi.hoisted(() => ({
  postMock: vi.fn(),
  getMock: vi.fn(),
}))

vi.mock('../../api/client', () => ({
  apiClient: {
    POST: postMock,
    GET: getMock,
  },
}))

vi.mock('../../lib/auth-token', () => ({
  waitForAccessToken: vi.fn(() => Promise.resolve('token')),
}))

vi.mock('../../stores/uiStore', () => ({
  useUIStore: () => 'hearing',
}))

describe('FeedbackModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // The address now arrives from the backend rather than the bundle. Resolve
    // it by default so the fallback tests exercise the address-present path.
    getMock.mockResolvedValue({
      data: { email: 'maintainer@example.test' },
      error: undefined,
      response: { status: 200 },
    })
  })

  it('submits the chosen category, message, and page context, then confirms', async () => {
    const user = userEvent.setup()
    postMock.mockResolvedValueOnce({
      data: { id: 'feedback_1', createdAt: '2026-08-29T00:00:00Z' },
      error: undefined,
      response: { status: 201 },
    })

    renderModal('/hearing/abc')

    await user.click(screen.getByRole('radio', { name: 'Idea' }))
    await user.type(screen.getByLabelText('Details'), 'The sidebar hides the usage meter')
    await user.click(screen.getByRole('button', { name: 'Send feedback' }))

    expect(postMock).toHaveBeenCalledWith('/api/feedback', {
      body: {
        category: 'idea',
        message: 'The sidebar hides the usage meter',
        context: { route: '/hearing/abc', workspace_mode: 'hearing' },
      },
    })
    expect(await screen.findByText("Thanks — that's logged.")).toBeInTheDocument()
  })

  it('offers the direct email fallback when storage fails', async () => {
    const user = userEvent.setup()
    postMock.mockResolvedValueOnce({
      data: undefined,
      error: { detail: 'store down' },
      response: { status: 502 },
    })

    renderModal('/')

    await user.type(screen.getByLabelText('Details'), 'Something feels slow')
    await user.click(screen.getByRole('button', { name: 'Send feedback' }))

    const fallback = await screen.findByRole('link', { name: 'Email instead' })
    expect(fallback).toHaveAttribute(
      'href',
      `mailto:maintainer@example.test?subject=${encodeURIComponent('[The Bench] Bug feedback')}&body=${encodeURIComponent('Something feels slow\n\n—\nSent from The Bench')}`,
    )
    expect(getMock).toHaveBeenCalledWith('/api/feedback/contact')
  })

  it('hides the email fallback when the backend serves no contact address', async () => {
    const user = userEvent.setup()
    // Deployment left FEEDBACK_CONTACT_EMAIL unset. The store failure must still
    // be reported and retryable — only the optional mailto disappears.
    getMock.mockResolvedValue({
      data: { email: null },
      error: undefined,
      response: { status: 200 },
    })
    postMock.mockResolvedValueOnce({
      data: undefined,
      error: { detail: 'store down' },
      response: { status: 502 },
    })

    renderModal('/')

    await user.type(screen.getByLabelText('Details'), 'Something feels slow')
    await user.click(screen.getByRole('button', { name: 'Send feedback' }))

    expect(await screen.findByText("That didn't get stored just now.")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Email instead' })).not.toBeInTheDocument()
  })
})
