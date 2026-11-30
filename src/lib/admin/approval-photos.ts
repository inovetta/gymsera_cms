import type { ApprovalPhoto } from '@/types'

/** One picture in the approve dialog, however many places of the application use it. */
export interface UniqueApprovalPhoto {
  /** The URL shown (the first occurrence). */
  url: string
  /** Every role the picture has, in the server's order: e.g. ['cover', 'gallery']. */
  kinds: ApprovalPhoto['kind'][]
  /**
   * Every occurrence's URL as the server sent it. The server's remove takes one occurrence per call
   * (cover first, then the gallery), so Remove sends one call per entry.
   */
  occurrences: string[]
}

/** The same file with or without a cache-busting query or a fragment. */
const sameFile = (url: string) => url.trim().split('#')[0].split('?')[0]

/**
 * The approval photo list without repeats (NEW-318). The host's cover is usually its first photo, and
 * `GET /admin/organizations/:id` lists the cover and the gallery separately
 * (approval-photos.service.js `listApprovalPhotos`), so the same picture showed twice.
 */
export function uniqueApprovalPhotos(photos: readonly ApprovalPhoto[]): UniqueApprovalPhoto[] {
  const byFile = new Map<string, UniqueApprovalPhoto>()
  for (const photo of photos) {
    if (!photo?.url) continue
    const key = sameFile(photo.url)
    const existing = byFile.get(key)
    if (existing) {
      if (!existing.kinds.includes(photo.kind)) existing.kinds.push(photo.kind)
      existing.occurrences.push(photo.url)
    } else {
      byFile.set(key, { url: photo.url, kinds: [photo.kind], occurrences: [photo.url] })
    }
  }
  return Array.from(byFile.values())
}
