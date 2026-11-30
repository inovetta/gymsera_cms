import { io, Socket } from 'socket.io-client'
import { apiUrl } from '../api-url'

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
 * Events that say a host changed something an admin reviews: a document upload, a submission, a
 * status change (NEW-317). The backend has no dedicated event yet; this is the name the CMS listens
 * for on the admin's `user:{id}` room. Until the backend emits it, every notification an admin
 * receives (e.g. `tenant_submitted_review`) also counts as a change, and the review pages refetch
 * every 20 s while visible, so they stay current either way.
 */
export const ADMIN_REVIEW_EVENTS = ['admin_review_changed'] as const

export interface RealtimeHandlers {
  onNotification: () => void
  /** Something an admin reviews may have changed. */
  onReviewChange: () => void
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

  // A notification (or a reconnect, after which pushes may have been missed) also means the
  // review pages should ask again.
  const onAny = () => {
    onNotification()
    onReviewChange()
  }

  for (const event of NOTIFICATION_EVENTS) socket.on(event, onAny)
  for (const event of ADMIN_REVIEW_EVENTS) socket.on(event, onReviewChange)
  socket.io.on('reconnect', onAny)
  // A refused handshake (expired token) is not fatal: the polls keep the pages honest.
  socket.on('connect_error', () => undefined)

  return {
    disconnect: () => {
      for (const event of NOTIFICATION_EVENTS) socket.off(event, onAny)
      for (const event of ADMIN_REVIEW_EVENTS) socket.off(event, onReviewChange)
      socket.disconnect()
    },
  }
}
