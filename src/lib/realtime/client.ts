import { io, Socket } from 'socket.io-client'
import { apiUrl } from '../api-url'
import { parseReviewQueueUpdate, type ReviewQueueUpdate } from './admin-review-bus'

/**
 * One realtime connection for the CMS (spec §9.2). The server computes the rooms from the
 * token: the client never names one (RT-04), and the token travels in the `auth` payload, not
 * the query string. The token is read again on every (re)connect so a refreshed access token is
 * picked up without reloading the page.
 */

const API_ORIGIN = apiUrl()

/** Events the server emits to `user:{id}` when it writes a notification (notifications.service.js). */
export const NOTIFICATION_EVENTS = ['new_notification', 'notification'] as const

/**
 * The server's event for administrators (contract v2 A4 K4, NEW-334): a socket signed in as a platform
 * administrator is in the room `platform_admins`, which receives `review_queue_updated` when a host
 * submits or uploads a document and when an admin decides. The payload has ids only.
 */
export const ADMIN_REVIEW_EVENTS = ['review_queue_updated'] as const

export interface RealtimeHandlers {
  /** `payload` is the notification as emitted; absent after a reconnect. */
  onNotification: (payload?: unknown) => void
  /** Something an admin reviews changed: the K4 payload, or `null` for "refetch everything". */
  onReviewChange: (update: ReviewQueueUpdate | null) => void
}

export interface RealtimeHandle {
  disconnect: () => void
}

export function connectRealtime({ onNotification, onReviewChange }: RealtimeHandlers): RealtimeHandle | null {
  if (typeof window === 'undefined') return null
  let socket: Socket
  try {
    socket = io(API_ORIGIN, {
      auth: (cb) => cb({ token: localStorage.getItem('gymsera_access_token') ?? '' }),
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 30000,
      randomizationFactor: 0.5,
    })
  } catch {
    return null
  }

  const onReview = (payload: unknown) => onReviewChange(parseReviewQueueUpdate(payload))
  // After a drop, pushes may have been missed: the bell and every review page ask again.
  const onPush = (payload: unknown) => onNotification(payload)
  const onReconnect = () => {
    onNotification()
    onReviewChange(null)
  }

  for (const event of NOTIFICATION_EVENTS) socket.on(event, onPush)
  for (const event of ADMIN_REVIEW_EVENTS) socket.on(event, onReview)
  socket.io.on('reconnect', onReconnect)
  // A refused handshake (expired token) is not fatal: the polls keep the pages honest.
  socket.on('connect_error', () => undefined)

  return {
    disconnect: () => {
      for (const event of NOTIFICATION_EVENTS) socket.off(event, onPush)
      for (const event of ADMIN_REVIEW_EVENTS) socket.off(event, onReview)
      socket.disconnect()
    },
  }
}
