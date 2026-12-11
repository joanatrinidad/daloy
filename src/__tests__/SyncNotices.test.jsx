// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CopyLocalBoard, LoadingScreen, OfflineScreen, SaveError } from '../SyncNotices'
import { candy, midnight } from './fixtures'

afterEach(cleanup)

describe('LoadingScreen', () => {
  it('says the projects are loading', () => {
    render(<LoadingScreen />)
    expect(screen.getByRole('status').textContent).toMatch('Loading your projects')
  })
})

describe('OfflineScreen', () => {
  it('shows the reason and tries again when asked', async () => {
    const onRetry = vi.fn()
    render(<OfflineScreen reason="Something went wrong on the server" onRetry={onRetry} />)
    expect(screen.getByRole('heading').textContent).toBe('Something went wrong on the server')
    expect(screen.getByRole('alert').textContent).toMatch('npm run dev')
    await userEvent.setup().click(screen.getByRole('button', { name: /try again/i }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it("says it can't reach the server when there is no reason", () => {
    render(<OfflineScreen onRetry={() => {}} />)
    expect(screen.getByRole('heading').textContent).toBe("Can't reach the server")
  })
})

describe('SaveError', () => {
  it('shows the message until dismissed', async () => {
    const onDismiss = vi.fn()
    render(<SaveError message="Couldn't save your change: Card not found." onDismiss={onDismiss} />)
    expect(screen.getByRole('alert').textContent).toMatch('Card not found')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(onDismiss).toHaveBeenCalledOnce()
  })
})

describe('CopyLocalBoard', () => {
  it('counts the projects and cards and offers both choices', async () => {
    const onCopy = vi.fn()
    const onSkip = vi.fn()
    render(<CopyLocalBoard board={{ projects: [midnight(), candy()] }} onCopy={onCopy} onSkip={onSkip} />)
    const banner = screen.getByRole('region', { name: 'Board saved in this browser' })
    expect(banner.textContent).toMatch('2 projects, 4 cards')
    expect(banner.textContent).toMatch('replaces the projects on the server')

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Copy to server' }))
    expect(onCopy).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: "Keep the server's" }))
    expect(onSkip).toHaveBeenCalledOnce()
  })

  it('uses the singular for one project and one card, and copes with a project without cards', () => {
    const one = { ...candy() }
    const empty = { ...midnight(), cards: undefined }
    const { rerender } = render(<CopyLocalBoard board={{ projects: [one] }} onCopy={() => {}} onSkip={() => {}} />)
    expect(screen.getByRole('region').textContent).toMatch('1 project, 1 card.')
    rerender(<CopyLocalBoard board={{ projects: [empty] }} onCopy={() => {}} onSkip={() => {}} />)
    expect(screen.getByRole('region').textContent).toMatch('1 project, 0 cards.')
  })
})
