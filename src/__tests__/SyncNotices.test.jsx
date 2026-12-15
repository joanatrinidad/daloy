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
    expect(screen.getByRole('status').textContent).toMatch('Nilo-load ang iyong mga proyekto')
  })
})

describe('OfflineScreen', () => {
  it('shows the reason and tries again when asked', async () => {
    const onRetry = vi.fn()
    render(<OfflineScreen reason="Nagkaproblema sa server" onRetry={onRetry} />)
    expect(screen.getByRole('heading').textContent).toBe('Nagkaproblema sa server')
    expect(screen.getByRole('alert').textContent).toMatch('npm run dev')
    await userEvent.setup().click(screen.getByRole('button', { name: /subukang muli/i }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it("says it can't reach the server when there is no reason", () => {
    render(<OfflineScreen onRetry={() => {}} />)
    expect(screen.getByRole('heading').textContent).toBe("Hindi maabot ang server")
  })
})

describe('SaveError', () => {
  it('shows the message until dismissed', async () => {
    const onDismiss = vi.fn()
    render(<SaveError message="Hindi na-save ang iyong pagbabago: Hindi nahanap ang card." onDismiss={onDismiss} />)
    expect(screen.getByRole('alert').textContent).toMatch('Hindi nahanap ang card')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Isara' }))
    expect(onDismiss).toHaveBeenCalledOnce()
  })
})

describe('CopyLocalBoard', () => {
  it('counts the projects and cards and offers both choices', async () => {
    const onCopy = vi.fn()
    const onSkip = vi.fn()
    render(<CopyLocalBoard board={{ projects: [midnight(), candy()] }} onCopy={onCopy} onSkip={onSkip} />)
    const banner = screen.getByRole('region', { name: 'Board na naka-save sa browser na ito' })
    expect(banner.textContent).toMatch('2 proyekto, 4 card')
    expect(banner.textContent).toMatch('Papalitan nito ang mga proyekto sa iyong account')

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Kopyahin sa aking account' }))
    expect(onCopy).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'Huwag na, salamat' }))
    expect(onSkip).toHaveBeenCalledOnce()
  })

  it('counts one project and one card, and copes with a project without cards', () => {
    const one = { ...candy() }
    const empty = { ...midnight(), cards: undefined }
    const { rerender } = render(<CopyLocalBoard board={{ projects: [one] }} onCopy={() => {}} onSkip={() => {}} />)
    expect(screen.getByRole('region').textContent).toMatch('1 proyekto, 1 card.')
    rerender(<CopyLocalBoard board={{ projects: [empty] }} onCopy={() => {}} onSkip={() => {}} />)
    expect(screen.getByRole('region').textContent).toMatch('1 proyekto, 0 card.')
  })
})
