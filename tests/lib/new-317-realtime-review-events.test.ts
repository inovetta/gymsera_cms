import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * NEW-317: the session's one socket tells the admin review pages to ask again. A dedicated
 * `admin_review_changed` event does it, and so does every notification (a host's submission is
 * `tenant_submitted_review`) and a reconnect (pushes may have been missed).
 */
type Handler = (...args: unknown[]) => void
const handlers = new Map<string, Handler[]>()
const managerHandlers = new Map<string, Handler[]>()
const fakeSocket = {
  on: vi.fn((e: string, h: Handler) => handlers.set(e, [...(handlers.get(e) ?? []), h])),
  off: vi.fn((e: string, h: Handler) => handlers.set(e, (handlers.get(e) ?? []).filter((x) => x !== h))),
  disconnect: vi.fn(),
  io: {
    on: vi.fn((e: string, h: Handler) => managerHandlers.set(e, [...(managerHandlers.get(e) ?? []), h])),
  },
}
vi.mock('socket.io-client', () => ({ io: vi.fn(() => fakeSocket) }))
vi.mock('@/lib/api-url', () => ({ apiUrl: () => 'http://api.test' }))

const fire = (event: string) => (handlers.get(event) ?? []).forEach((h) => h({}))

beforeEach(() => {
  handlers.clear()
  managerHandlers.clear()
})

describe('NEW-317: realtime signals for the admin review pages', () => {
  it('admin_review_changed refreshes the review pages only; a notification refreshes both', async () => {
    const { connectRealtime, ADMIN_REVIEW_EVENTS } = await import('@/lib/realtime/client')
    expect(ADMIN_REVIEW_EVENTS).toContain('admin_review_changed')
    const onNotification = vi.fn()
    const onReviewChange = vi.fn()
    connectRealtime({ onNotification, onReviewChange })

    fire('admin_review_changed')
    expect(onReviewChange).toHaveBeenCalledTimes(1)
    expect(onNotification).not.toHaveBeenCalled()

    fire('new_notification')
    expect(onNotification).toHaveBeenCalledTimes(1)
    expect(onReviewChange).toHaveBeenCalledTimes(2)

    managerHandlers.get('reconnect')?.forEach((h) => h())
    expect(onNotification).toHaveBeenCalledTimes(2)
    expect(onReviewChange).toHaveBeenCalledTimes(3)
  })

  it('disconnect removes every listener', async () => {
    const { connectRealtime } = await import('@/lib/realtime/client')
    const onReviewChange = vi.fn()
    const handle = connectRealtime({ onNotification: vi.fn(), onReviewChange })
    handle?.disconnect()
    fire('admin_review_changed')
    fire('new_notification')
    expect(onReviewChange).not.toHaveBeenCalled()
    expect(fakeSocket.disconnect).toHaveBeenCalled()
  })
})
