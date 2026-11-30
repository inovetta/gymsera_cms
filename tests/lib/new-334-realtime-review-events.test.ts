import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * NEW-334: the session's one socket tells the admin review pages to ask again. The server's event is
 * `review_queue_updated` to the room `platform_admins` (contract v2 A4 K4), with ids only; a reconnect
 * means "refetch everything". The provisional name `admin_review_changed` is gone, and a bell
 * notification no longer refreshes the review pages (K4 covers every case).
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

const fire = (event: string, payload: unknown = {}) => (handlers.get(event) ?? []).forEach((h) => h(payload))

const UPLOAD = {
  kind: 'BUSINESS', change: 'document_uploaded', organizationId: 'org-1', businessId: 'biz-1',
  documentIds: ['doc-1'], documentType: 'PROOF_OF_PREMISES', at: '2026-11-30T10:00:00Z',
}

beforeEach(() => {
  handlers.clear()
  managerHandlers.clear()
})

describe('NEW-334: review_queue_updated for the admin review pages', () => {
  it('listens for review_queue_updated only, and hands the payload on', async () => {
    const { connectRealtime, ADMIN_REVIEW_EVENTS } = await import('@/lib/realtime/client')
    expect(ADMIN_REVIEW_EVENTS).toEqual(['review_queue_updated'])
    const onNotification = vi.fn()
    const onReviewChange = vi.fn()
    connectRealtime({ onNotification, onReviewChange })

    fire('review_queue_updated', UPLOAD)
    expect(onReviewChange).toHaveBeenCalledWith(UPLOAD)
    expect(onNotification).not.toHaveBeenCalled()

    fire('admin_review_changed')
    expect(onReviewChange).toHaveBeenCalledTimes(1)
  })

  it('a notification refreshes the bell only; a reconnect refreshes the bell and every review page', async () => {
    const { connectRealtime } = await import('@/lib/realtime/client')
    const onNotification = vi.fn()
    const onReviewChange = vi.fn()
    connectRealtime({ onNotification, onReviewChange })

    fire('new_notification')
    expect(onNotification).toHaveBeenCalledTimes(1)
    expect(onReviewChange).not.toHaveBeenCalled()

    managerHandlers.get('reconnect')?.forEach((h) => h())
    expect(onNotification).toHaveBeenCalledTimes(2)
    expect(onReviewChange).toHaveBeenCalledWith(null)
  })

  it('a payload without an organizationId is passed as null (refetch everything)', async () => {
    const { connectRealtime } = await import('@/lib/realtime/client')
    const onReviewChange = vi.fn()
    connectRealtime({ onNotification: vi.fn(), onReviewChange })
    fire('review_queue_updated', { kind: 'BUSINESS' })
    fire('review_queue_updated', undefined)
    expect(onReviewChange.mock.calls).toEqual([[null], [null]])
  })

  it('disconnect removes every listener', async () => {
    const { connectRealtime } = await import('@/lib/realtime/client')
    const onReviewChange = vi.fn()
    const handle = connectRealtime({ onNotification: vi.fn(), onReviewChange })
    handle?.disconnect()
    fire('review_queue_updated', UPLOAD)
    expect(onReviewChange).not.toHaveBeenCalled()
    expect(fakeSocket.disconnect).toHaveBeenCalled()
  })
})
