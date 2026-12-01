import type { ApprovalPhoto } from '@/types'

/** One picture in the approve dialog. */
export interface UniqueApprovalPhoto {
  /** The URL shown and sent to Remove (the first occurrence). */
  url: string
  /** Every role the picture has, in the server's order (one today: the server lists a photo once). */
  kinds: ApprovalPhoto['kind'][]
}

/** The same file with or without a cache-busting query or a fragment. */
const sameFile = (url: string) => url.trim().split('#')[0].split('?')[0]

/**
 * The approval photo list, each picture once (NEW-335). The server lists the cover once now, in its
 * place among the photos with `kind: "cover"` (contract v2 A4 K2); an older server listed the cover
 * and the same first photo separately. Grouping by file keeps the dialog right with either.
 */
export function uniqueApprovalPhotos(photos: readonly ApprovalPhoto[]): UniqueApprovalPhoto[] {
  const byFile = new Map<string, UniqueApprovalPhoto>()
  for (const photo of photos) {
    if (!photo?.url) continue
    const key = sameFile(photo.url)
    const existing = byFile.get(key)
    if (existing) {
      if (!existing.kinds.includes(photo.kind)) existing.kinds.push(photo.kind)
    } else {
      byFile.set(key, { url: photo.url, kinds: [photo.kind] })
    }
  }
  return Array.from(byFile.values())
}
